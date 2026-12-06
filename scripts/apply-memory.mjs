#!/usr/bin/env node
// Feedback loop, read side: split candidates using what past runs learned.
//   suppressed  - exact fingerprint approved before, or matched by a pattern rule
//   stale       - approved before, but a value has since moved (re-surfaced)
//   retirable   - approved exception with no matching drift any more
//   active      - everything else; goes to verification
// Usage: node scripts/apply-memory.mjs <target> [runId|latest]
import path from 'node:path';
import { fail, parseArgs, readJson, resolveRun, stateDir, writeJson } from './lib/common.mjs';
import { ruleMatches } from './lib/findings.mjs';

const { positional } = parseArgs(process.argv.slice(2));
const [name, runArg] = positional;
if (!name) fail('usage: node scripts/apply-memory.mjs <target> [runId]');
const { dir } = resolveRun(name, runArg);

const { candidates, comparedKeys } = readJson(path.join(dir, 'candidates.json'));
// Older runs have no comparedKeys; treat everything as checked there.
const compared = comparedKeys ? new Set(comparedKeys) : null;
const exceptions = readJson(path.join(stateDir(name), 'exceptions.json'), []);
const rules = readJson(path.join(stateDir(name), 'rules.json'), []);

const byFp = new Map(exceptions.map((e) => [e.fingerprint, e]));
const byKey = new Map(exceptions.map((e) => [e.key, e]));

const out = { active: [], suppressed: [], stale: [], retirable: [], notChecked: [] };
const liveKeys = new Set(candidates.map((c) => c.key));

for (const c of candidates) {
  const exact = byFp.get(c.fingerprint);
  if (exact) { out.suppressed.push({ id: c.id, by: 'exception', fingerprint: c.fingerprint, reason: exact.reason }); continue; }
  const rule = rules.find((r) => ruleMatches(r, c));
  if (rule) { out.suppressed.push({ id: c.id, by: 'rule', rule: rule.id, reason: rule.reason }); continue; }
  const moved = byKey.get(c.key);
  if (moved) {
    out.stale.push({ id: c.id, exception: moved.fingerprint, approved: { figma: moved.figma, code: moved.code }, now: { figma: c.figma?.normalized ?? null, code: c.code?.normalized ?? null } });
  }
  out.active.push(c.id);
}
for (const e of exceptions) {
  if (liveKeys.has(e.key)) continue;
  // Retirable only if this run compared the property and found no drift; hard-coded scans always cover their files.
  const checked = !compared || compared.has(e.key) || e.key.startsWith('hardcoded-value|');
  out[checked ? 'retirable' : 'notChecked'].push({ fingerprint: e.fingerprint, key: e.key, reason: e.reason });
}

writeJson(path.join(dir, 'memory.json'), out);
console.log(JSON.stringify({
  candidates: candidates.length, active: out.active.length, suppressed: out.suppressed.length,
  staleExceptions: out.stale.length, retirableExceptions: out.retirable.length, exceptionsNotChecked: out.notChecked.length,
  knownExceptions: exceptions.length, knownRules: rules.length,
}, null, 2));
