#!/usr/bin/env node
// Merge candidates + memory + verifier verdicts into report.md and findings.json,
// and update per-target history (first-seen tracking, dismissal stats).
// Usage: node scripts/render-report.mjs <target> [runId|latest]
import fs from 'node:fs';
import path from 'node:path';
import { fail, parseArgs, readJson, resolveRun, stateDir, writeJson } from './lib/common.mjs';

const { positional } = parseArgs(process.argv.slice(2));
const [name, runArg] = positional;
if (!name) fail('usage: node scripts/render-report.mjs <target> [runId]');
const { runId, dir, run } = resolveRun(name, runArg);

const { candidates } = readJson(path.join(dir, 'candidates.json'));
const memory = readJson(path.join(dir, 'memory.json'));
const verified = readJson(path.join(dir, 'verified.json'), { verdicts: [], gaps: [] });
const readonly = readJson(path.join(dir, 'readonly-check.json'), null);
const historyPath = path.join(stateDir(name), 'history.json');
const history = readJson(historyPath, { runs: [], seen: {} });

const byId = new Map(candidates.map((c) => [c.id, c]));
const verdicts = new Map((verified.verdicts || []).map((v) => [v.id, v]));
const staleById = new Map(memory.stale.map((s) => [s.id, s]));

const confirmed = [], needsHuman = [], dismissed = [], unverified = [];
for (const id of memory.active) {
  const c = byId.get(id);
  const v = verdicts.get(id);
  const item = { ...c, verdict: v ?? null, stale: staleById.get(id) ?? null, firstSeen: history.seen[c.fingerprint]?.firstSeen ?? runId };
  if (!v) unverified.push(item);
  else if (v.verdict === 'confirmed') confirmed.push(item);
  else if (v.verdict === 'dismissed') dismissed.push(item);
  else needsHuman.push(item);
}

const SEV = { high: 0, medium: 1, review: 2, low: 3 };
const bySeverity = (a, b) => (SEV[a.severity] ?? 9) - (SEV[b.severity] ?? 9) || String(a.component).localeCompare(String(b.component));
[confirmed, needsHuman, unverified].forEach((l) => l.sort(bySeverity));

// History: what is new vs persisting, and which dismissal reasons keep recurring.
for (const c of [...confirmed, ...needsHuman]) {
  const s = history.seen[c.fingerprint] ?? { firstSeen: runId };
  history.seen[c.fingerprint] = { ...s, lastSeen: runId, key: c.key };
}
const dismissReasons = {};
for (const d of dismissed) {
  const k = `${d.verdict.reason}|${d.kind}|${d.property}`;
  dismissReasons[k] = (dismissReasons[k] || 0) + 1;
}
history.runs = history.runs.filter((r) => r.runId !== runId);
history.runs.push({
  runId, at: new Date().toISOString(),
  counts: { candidates: candidates.length, suppressed: memory.suppressed.length, dismissed: dismissed.length, confirmed: confirmed.length, needsHuman: needsHuman.length, unverified: unverified.length },
  dismissReasons,
});
writeJson(historyPath, history);

// Recurring false alarms across recent runs become rule suggestions.
const recent = history.runs.slice(-5);
const recurring = {};
for (const r of recent) for (const [k, n] of Object.entries(r.dismissReasons || {})) recurring[k] = (recurring[k] || 0) + n;
const suggestions = Object.entries(recurring).filter(([, n]) => n >= 3).sort((a, b) => b[1] - a[1]).slice(0, 5);

// ---- Markdown ----
const esc = (s) => String(s ?? '-').replace(/\|/g, '\\|').replace(/\n/g, ' ');
const figmaCell = (c) => (c.figma ? `${esc(c.figma.normalized)}<br><sub>${esc(c.figma.nodeId ? `node ${c.figma.nodeId}` : c.figma.variable ?? c.figma.source)}</sub>` : '-');
const codeCell = (c) => (c.code ? `${esc(c.code.normalized)}<br><sub>${esc(c.code.file ? `${c.code.file}${c.code.line ? `:${c.code.line}` : ''}` : c.code.variable)}</sub>` : '-');
const what = (c) => `${c.component ? `**${esc(c.component)}**${c.variant ? ` (${esc(c.variant)})` : ''} ` : ''}${esc(c.kind === 'hardcoded-value' ? c.code.value : c.property)}${c.mode && c.mode !== 'default' ? ` _[${c.mode}]_` : ''}`;

function table(items, withVerdict = true) {
  if (!items.length) return '_None._\n';
  const rows = items.map((c) => {
    const status = c.stale ? 'approval went stale' : c.firstSeen === runId ? 'new' : `since ${c.firstSeen}`;
    const note = withVerdict ? (c.verdict?.reason === 'confirmed' ? c.verdict?.note : c.verdict?.note || c.verdict?.reason) : c.note;
    return `| ${c.id} | ${c.severity} | ${esc(c.kind)} | ${what(c)} | ${figmaCell(c)} | ${codeCell(c)} | ${esc(c.compare?.delta ?? '')} | ${status} | ${esc(note ?? c.note)} |`;
  });
  return ['| ID | Sev | Kind | What | Figma | Code | Δ | Status | Note |', '|---|---|---|---|---|---|---|---|---|', ...rows].join('\n') + '\n';
}

const ro = readonly
  ? readonly.passed ? `PASSED: ${readonly.filesChecked} scoped files${readonly.gitChecked ? ' + git HEAD/status' : ''} unchanged` : `**FAILED**: ${readonly.problems.join('; ')}`
  : '**not run** (run verify-readonly.mjs before rendering)';

const md = `# Design drift report: ${name}

| | |
|---|---|
| Run | \`${runId}\` |
| Figma file | \`${run.figma.fileKey}\` |
| Repo | \`${run.repoBase}\` (${run.origin}${run.repoHead ? ` @ ${run.repoHead.slice(0, 10)}` : ', not git'}) |
| Read-only check | ${ro} |

## Summary

| Stage | Count |
|---|---|
| Candidates from deterministic diff | ${candidates.length} |
| Suppressed by memory (approved exceptions / rules) | ${memory.suppressed.length} |
| Dismissed by verification (false alarms caught) | ${dismissed.length} |
| **Confirmed drift** | **${confirmed.length}** |
| Needs a human decision | ${needsHuman.length} |
| Not verified | ${unverified.length} |

## Confirmed drift

${table(confirmed)}
## Needs a human decision

${table(needsHuman)}
${unverified.length ? `## Not verified\n\nThe verifier returned no verdict for these. Treat as unconfirmed.\n\n${table(unverified, false)}\n` : ''}## False alarms caught by verification

${dismissed.length ? dismissed.map((d) => `- ${d.id} ${what(d)}: **${d.verdict.reason}**. ${esc(d.verdict.note ?? '')}`).join('\n') : '_None._'}

## Memory

- Suppressed this run: ${memory.suppressed.length ? memory.suppressed.map((s) => `${s.id} (${s.by}: ${esc(s.reason)})`).join(', ') : 'none'}
- Approvals that went stale (values moved since approval): ${memory.stale.length ? memory.stale.map((s) => `${s.id} (approved ${esc(s.approved.figma)} / ${esc(s.approved.code)}, now ${esc(s.now.figma)} / ${esc(s.now.code)})`).join('; ') : 'none'}
- Exceptions that can be retired (compared this run, drift gone): ${memory.retirable.length ? memory.retirable.map((r) => `\`${r.fingerprint}\` ${esc(r.key)}`).join(', ') : 'none'}
- Exceptions not checked this run (kept; see coverage gaps): ${memory.notChecked?.length ? memory.notChecked.map((r) => `\`${r.fingerprint}\` ${esc(r.key)}`).join(', ') : 'none'}
${suggestions.length ? `\n**Suggested rules** (the same false alarm recurred in recent runs):\n\n${suggestions.map(([k, n]) => `- ${n}x \`${k}\``).join('\n')}\n` : ''}
## Coverage gaps

${(verified.gaps || []).length ? verified.gaps.map((g) => `- ${esc(g)}`).join('\n') : '_None reported._'}

## Next step

Review with \`/drift-review ${name}\`, or approve directly:

\`\`\`
node scripts/approve.mjs ${name} <ID> --reason "why this is intentional" [--as rule]
\`\`\`
`;

fs.writeFileSync(path.join(dir, 'report.md'), md);
writeJson(path.join(dir, 'findings.json'), { runId, confirmed, needsHuman, unverified, dismissed });
console.log(JSON.stringify({ report: path.join(dir, 'report.md'), confirmed: confirmed.length, needsHuman: needsHuman.length, dismissed: dismissed.length, unverified: unverified.length, readonly: readonly?.passed ?? null }, null, 2));
