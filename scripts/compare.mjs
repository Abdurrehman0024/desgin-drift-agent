#!/usr/bin/env node
// Deterministic diff of Figma vs code. Inputs in the run folder:
//   figma-tokens.json    (written by the agent from get_variable_defs)
//   code-tokens.json     (extract-code-tokens.mjs)
//   component-props.json (written by the agent: paired Figma/code values per component)
//   hardcoded.json       (extract-code-tokens.mjs)
// Output: candidates.json. Nothing here is a confirmed finding yet.
// Usage: node scripts/compare.mjs <target> [runId|latest]
import path from 'node:path';
import { fail, loadTarget, parseArgs, readJson, resolveRun, writeJson } from './lib/common.mjs';
import { parseColor, deltaE } from './lib/color.mjs';
import { fingerprintOf, keyOf } from './lib/findings.mjs';
import { compareValues, severityOf } from './lib/values.mjs';

const { positional } = parseArgs(process.argv.slice(2));
const [name, runArg] = positional;
if (!name) fail('usage: node scripts/compare.mjs <target> [runId]');
const target = loadTarget(name);
const { dir } = resolveRun(name, runArg);
const tol = target.tolerances;

const normMode = (m) => {
  const s = String(m || '').trim().toLowerCase();
  if (!s || ['light', 'default', 'base', 'mode 1', 'value', 'desktop'].includes(s)) return 'default';
  if (s.includes('dark')) return 'dark';
  return /mobile|phone/.test(s) ? 'mobile' : s;
};

function normName(n) {
  let s = String(n).trim().toLowerCase().replace(/^--/, '').replace(/[/\s._]+/g, '-').replace(/[^a-z0-9-]/g, '').replace(/-+/g, '-').replace(/^-|-$/g, '');
  for (const p of target.tokens.stripPrefixes) if (s.startsWith(p)) { s = s.slice(p.length); break; }
  return s;
}

// Figma typography variables arrive as one composite string; split them.
function expandFigmaToken(t) {
  const m = String(t.value).match(/^Font\((.*)\)$/s);
  if (!m) return [t];
  const fields = Object.fromEntries([...m[1].matchAll(/(\w+):\s*("[^"]*"|[^,]+)/g)].map(([, k, v]) => [k.toLowerCase(), v.replace(/"/g, '').trim()]));
  const out = [];
  const add = (suffix, value) => value != null && out.push({ ...t, name: `${t.name}/${suffix}`, value, textStyle: t.name, part: suffix });
  add('family', fields.family);
  add('size', fields.size);
  add('weight', fields.weight ?? fields.style);
  add('line-height', fields.lineheight);
  add('letter-spacing', fields.letterspacing);
  return out;
}

function loadFigmaTokens() {
  const raw = readJson(path.join(dir, 'figma-tokens.json'), { tokens: [] });
  const list = Array.isArray(raw) ? raw : Array.isArray(raw.tokens) ? raw.tokens
    : Object.entries(raw.tokens || raw).flatMap(([name, v]) =>
        v && typeof v === 'object' ? Object.entries(v).map(([mode, value]) => ({ name, value, mode })) : [{ name, value: v }]);
  return list.flatMap(expandFigmaToken).map((t) => ({ ...t, mode: normMode(t.mode) }));
}

const candidates = [];
const compared = new Set();
const push =(c) => candidates.push({ ...c, key: keyOf(c), fingerprint: fingerprintOf(c) });

// 1. Tokens
const figmaTokens = loadFigmaTokens();
const codeTokens = readJson(path.join(dir, 'code-tokens.json')).tokens;
const index = new Map();
const byName = new Map();
for (const t of codeTokens) {
  for (const [map, k] of [[index, normName(t.name)], [byName, t.name]]) {
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(t);
  }
}

const cssVarOf = (n) => String(n).match(/^var\(\s*(--[\w-]+)\s*\)$/)?.[1] ?? (String(n).startsWith('--') ? String(n) : null);
const styleSlug = (s) => String(s).toLowerCase().replace(/^var\(\s*--|\)$/g, '').replace(/[/\s._]+/g, '-');
const rawNorm = (n) => String(n).toLowerCase().replace(/^var\(\s*|\s*\)$/g, '').replace(/^--/, '').replace(/[/\s._]+/g, '-');

// Exact names first (nameMap, a var(--x) name, the text-style pattern); the
// prefix-stripped fuzzy match is the last resort.
function lookup(ft) {
  const pattern = ft.part && target.tokens.textStyle?.[ft.part];
  const exact = target.tokens.nameMap[ft.name] ?? cssVarOf(ft.name) ?? (pattern ? pattern.replace('{style}', styleSlug(ft.textStyle)) : null);
  if (exact && byName.has(exact)) return { all: byName.get(exact), ambiguous: null };
  const fuzzy = index.get(normName(exact ?? ft.name)) || [];
  const names = [...new Set(fuzzy.map((t) => t.name))];
  if (names.length <= 1) return { all: fuzzy, ambiguous: null };
  // Stripping prefixes can collide distinct variables (--border-focus vs --color-border-focus).
  const want = rawNorm(exact ?? ft.name);
  const best = names.find((n) => rawNorm(n) === want);
  if (best) return { all: byName.get(best), ambiguous: null };
  // An alias pair (--color-primary: var(--primary)) is one token: use the source variable.
  const sources = names.filter((n) => !byName.get(n).some((t) => t.aliasOf && names.includes(t.aliasOf)));
  return sources.length === 1 ? { all: byName.get(sources[0]), ambiguous: null } : { all: fuzzy, ambiguous: names };
}

let matched = 0;
const conflictsSeen = new Set();
for (const ft of figmaTokens) {
  const { all, ambiguous } = lookup(ft);
  const k = all[0]?.name ?? normName(ft.name);
  const defs = all.filter((t) => t.mode === ft.mode);
  for (const kind of ['token-value', 'token-missing', 'token-missing-mode', 'code-conflict', 'token-ambiguous']) {
    compared.add(keyOf({ kind, property: ft.name, mode: ft.mode }));
  }
  const figmaSide = { value: ft.value, normalized: String(ft.value), source: ft.nodeId ? `figma node ${ft.nodeId}` : 'figma variables', variable: ft.name };

  if (!defs.length) {
    push({
      kind: all.length ? 'token-missing-mode' : 'token-missing',
      component: null, property: ft.name, mode: ft.mode,
      figma: figmaSide, code: null,
      severity: all.length ? 'medium' : 'low',
      note: all.length ? `code defines this token only for: ${[...new Set(all.map((t) => t.mode))].join(', ')}` : 'no CSS variable with a matching name',
    });
    continue;
  }
  matched++;

  if (ambiguous) {
    push({
      kind: 'token-ambiguous', component: null, property: ft.name, mode: ft.mode,
      figma: figmaSide, code: { value: ambiguous.join(' | '), normalized: ambiguous.join(' | ') },
      severity: 'review', note: 'several CSS variables match this name once prefixes are stripped; add a nameMap entry',
    });
    continue;
  }

  // A conflict is one variable defined twice in a mode, not two variables sharing a stripped name.
  const distinct = [...new Set(defs.map((d) => d.resolved))];
  if (distinct.length > 1 && !conflictsSeen.has(`${k}|${ft.mode}`)) {
    conflictsSeen.add(`${k}|${ft.mode}`);
    push({
      kind: 'code-conflict', component: null, property: ft.name, mode: ft.mode,
      figma: figmaSide,
      code: { value: distinct.join(' | '), normalized: distinct.join(' | '), file: defs.map((d) => `${d.file}:${d.line}`).join(', ') },
      severity: 'medium', note: `${k} is defined more than once in this mode with different values`,
    });
  }

  const def = defs[defs.length - 1];
  const cmp = compareValues(ft.name, ft.value, def.resolved, tol);
  if (cmp.equal === true) continue;
  push({
    kind: 'token-value', component: null, property: ft.name, mode: ft.mode,
    figma: { ...figmaSide, normalized: String(cmp.figma) },
    code: { value: def.raw, resolved: def.resolved, normalized: String(cmp.code), variable: def.name, aliasOf: def.aliasOf, file: def.file, line: def.line, context: def.context },
    compare: cmp, severity: severityOf(cmp, 'token-value'), note: cmp.note,
  });
}

// 2. Component properties (paired by the agent, compared here)
const props = readJson(path.join(dir, 'component-props.json'), { pairs: [] });
for (const p of props.pairs || props) {
  compared.add(keyOf({ kind: 'component-prop', component: p.component, variant: p.variant ?? null, property: p.property, mode: normMode(p.mode) }));
  const cmp = compareValues(p.property, p.figma?.value, p.code?.value, tol);
  if (cmp.equal === true) continue;
  push({
    kind: 'component-prop', component: p.component, variant: p.variant ?? null, property: p.property, mode: normMode(p.mode),
    figma: { ...p.figma, normalized: String(cmp.figma) },
    code: { ...p.code, normalized: String(cmp.code) },
    compare: cmp, severity: severityOf(cmp, 'component-prop'), note: cmp.note ?? p.note,
  });
}

// 3. Hard-coded values in scoped components
const colorTokens = codeTokens.map((t) => ({ t, c: parseColor(t.resolved) })).filter((x) => x.c);
const { occurrences = [], missingFiles = [] } = readJson(path.join(dir, 'hardcoded.json'), {});
for (const h of occurrences) {
  const col = parseColor(h.value);
  const nearest = col
    ? colorTokens.map((x) => ({ name: x.t.name, mode: x.t.mode, d: deltaE(col, x.c) })).sort((a, b) => a.d - b.d)[0]
    : null;
  const matchesToken = nearest && nearest.d <= tol.colorDeltaE;
  push({
    kind: 'hardcoded-value', component: h.component, property: `${h.category}:${h.file}`, mode: 'default',
    figma: null,
    code: { value: h.match, normalized: h.value.toLowerCase(), file: h.file, line: h.line, snippet: h.snippet },
    severity: col && !matchesToken ? 'medium' : 'low',
    note: matchesToken ? `equals token ${nearest.name}; use the token instead`
      : col ? `off-palette colour (nearest token ${nearest?.name ?? 'none'}, ΔE ${nearest ? nearest.d.toFixed(1) : '-'})`
      : 'arbitrary value bypasses the spacing/radius scale',
  });
}

candidates.forEach((c, i) => { c.id = `C${String(i + 1).padStart(3, '0')}`; });
// comparedKeys lets memory tell "drift fixed" apart from "not checked this run".
writeJson(path.join(dir, 'candidates.json'), { generatedAt: new Date().toISOString(), candidates, comparedKeys: [...compared] });

const byKind = candidates.reduce((a, c) => ({ ...a, [c.kind]: (a[c.kind] || 0) + 1 }), {});
console.log(JSON.stringify({
  figmaTokens: figmaTokens.length, matchedTokens: matched, componentPairs: (props.pairs || props).length,
  candidates: candidates.length, byKind, missingComponentFiles: missingFiles,
}, null, 2));
