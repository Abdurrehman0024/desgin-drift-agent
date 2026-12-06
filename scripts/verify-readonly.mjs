#!/usr/bin/env node
// Proof of non-destructiveness: compare the repo now against the "before"
// snapshot taken by prepare-target. Exits 1 if anything changed.
// Usage: node scripts/verify-readonly.mjs <target> [runId|latest]
import path from 'node:path';
import { fail, loadTarget, parseArgs, resolveRun, writeJson } from './lib/common.mjs';
import { snapshot } from './lib/snapshot.mjs';

const { positional } = parseArgs(process.argv.slice(2));
const [name, runArg] = positional;
if (!name) fail('usage: node scripts/verify-readonly.mjs <target> [runId]');
const target = loadTarget(name);
const { dir, run } = resolveRun(name, runArg);

const before = run.before;
const after = snapshot(run.repoPath, run.repoBase, target);
const problems = [];

if (before.git && after.git) {
  if (before.git.head !== after.git.head) problems.push(`git HEAD moved: ${before.git.head} -> ${after.git.head}`);
  if (before.git.status !== after.git.status) problems.push('git status changed during the run');
}
for (const [f, h] of Object.entries(before.files)) {
  if (!(f in after.files)) problems.push(`file removed: ${f}`);
  else if (after.files[f] !== h) problems.push(`file changed: ${f}`);
}
for (const f of Object.keys(after.files)) if (!(f in before.files)) problems.push(`file added: ${f}`);

const result = {
  passed: problems.length === 0,
  checkedAt: after.takenAt,
  filesChecked: Object.keys(before.files).length,
  gitChecked: Boolean(before.git),
  problems,
};
writeJson(path.join(dir, 'readonly-check.json'), result);
console.log(JSON.stringify(result, null, 2));
if (!result.passed) process.exit(1);
