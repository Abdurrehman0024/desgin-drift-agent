#!/usr/bin/env node
// Feedback loop, write side. Only ever writes to state/<target>/.
//   approve.mjs <target> <ID> --reason "..." [--as exception|rule] [--by name] [--run runId]
//   approve.mjs <target> --retire <fingerprint|ruleId>
//   approve.mjs <target> --list
import path from 'node:path';
import { fail, parseArgs, readJson, resolveRun, stateDir, writeJson } from './lib/common.mjs';

const { positional, flags } = parseArgs(process.argv.slice(2));
const [name, id] = positional;
if (!name) fail('usage: node scripts/approve.mjs <target> <ID> --reason "..." [--as exception|rule]');

const exPath = path.join(stateDir(name), 'exceptions.json');
const rulePath = path.join(stateDir(name), 'rules.json');
const exceptions = readJson(exPath, []);
const rules = readJson(rulePath, []);

if (flags.list) {
  console.log(JSON.stringify({ exceptions, rules }, null, 2));
  process.exit(0);
}

if (flags.retire) {
  const key = String(flags.retire);
  const ex = exceptions.filter((e) => e.fingerprint !== key);
  const ru = rules.filter((r) => r.id !== key);
  if (ex.length === exceptions.length && ru.length === rules.length) fail(`nothing found for ${key}`);
  writeJson(exPath, ex);
  writeJson(rulePath, ru);
  console.log(`retired ${key}`);
  process.exit(0);
}

if (!id) fail('finding ID required (e.g. C004)');
if (!flags.reason || flags.reason === true) fail('--reason is required: approvals must say why the drift is intentional');

const { runId, dir } = resolveRun(name, flags.run);
const findings = readJson(path.join(dir, 'findings.json'));
const all = [...findings.confirmed, ...findings.needsHuman, ...findings.unverified, ...(findings.dismissed || [])];
const f = all.find((x) => x.id === id);
if (!f) fail(`${id} is not in run ${runId}`);

const meta = { reason: flags.reason, approvedBy: flags.by && flags.by !== true ? flags.by : 'unknown', approvedAt: new Date().toISOString(), runId, findingId: id };

if ((flags.as || 'exception') === 'rule') {
  // A rule ignores this kind of drift on this component/property whatever the values.
  const rule = { id: `R${String(rules.length + 1).padStart(3, '0')}`, match: { kind: f.kind, component: f.component ?? '*', variant: f.variant ?? '*', property: f.property, mode: f.mode ?? 'default' }, ...meta };
  writeJson(rulePath, [...rules, rule]);
  console.log(`added rule ${rule.id}: ${JSON.stringify(rule.match)} (edit state/${name}/rules.json to widen with *)`);
} else {
  if (exceptions.some((e) => e.fingerprint === f.fingerprint)) fail(`${id} is already approved`);
  const ex = { fingerprint: f.fingerprint, key: f.key, figma: f.figma?.normalized ?? null, code: f.code?.normalized ?? null, ...meta };
  writeJson(exPath, [...exceptions, ex]);
  console.log(`approved ${id} as exception ${f.fingerprint}; it resurfaces if either value changes`);
}
