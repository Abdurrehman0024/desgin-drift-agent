// Shared helpers: paths, JSON IO, target loading, git, file walking.
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

export const DEFAULTS = {
  tolerances: { colorDeltaE: 2, alpha: 0.02, px: 0.5, ratio: 0.02, remBase: 16 },
  tokens: {
    paths: ['.'],
    extensions: ['.css', '.scss'],
    stripPrefixes: ['color-', 'colors-'],
    nameMap: {},
  },
  components: [],
  budget: { figmaCallsPerComponent: 4 },
};

const IGNORED_DIRS = new Set([
  'node_modules', '.git', 'dist', 'build', 'coverage', '.next', '.turbo',
  'storybook-static', '.cache', 'out', '.vercel', '.netlify',
]);

export function fail(msg) {
  console.error(`error: ${msg}`);
  process.exit(1);
}

export function readJson(p, fallback) {
  if (!fs.existsSync(p)) {
    if (fallback !== undefined) return fallback;
    fail(`missing file: ${p}`);
  }
  try {
    return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch (e) {
    fail(`invalid JSON in ${p}: ${e.message}`);
  }
}

export function writeJson(p, data) {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(data, null, 2) + '\n');
}

export function assertName(name) {
  if (!name || !/^[a-z0-9][a-z0-9_-]*$/i.test(name)) fail(`invalid target name: "${name}"`);
  return name;
}

export function loadTarget(name) {
  assertName(name);
  const t = readJson(path.join(ROOT, 'targets', `${name}.json`));
  return {
    ...DEFAULTS,
    ...t,
    tolerances: { ...DEFAULTS.tolerances, ...(t.tolerances || {}) },
    tokens: { ...DEFAULTS.tokens, ...(t.tokens || {}) },
    budget: { ...DEFAULTS.budget, ...(t.budget || {}) },
    components: t.components || [],
  };
}

export const stateDir = (name) => path.join(ROOT, 'state', assertName(name));
export const runsDir = (name) => path.join(ROOT, 'runs', assertName(name));

export function resolveRun(name, runId) {
  let id = runId;
  if (!id || id === 'latest') {
    const pointer = path.join(runsDir(name), 'latest');
    if (!fs.existsSync(pointer)) fail(`no runs yet for target "${name}"`);
    id = fs.readFileSync(pointer, 'utf8').trim();
  }
  const dir = path.join(runsDir(name), id);
  if (!fs.existsSync(dir)) fail(`run not found: ${dir}`);
  return { runId: id, dir, run: readJson(path.join(dir, 'run.json')) };
}

export function sha1(s) {
  return crypto.createHash('sha1').update(s).digest('hex');
}

export function git(args, cwd) {
  try {
    return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  } catch {
    return null;
  }
}

export function walk(dir, exts) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  // tokens.paths may name a single file, e.g. "app/globals.css".
  if (fs.statSync(dir).isFile()) return exts.includes(path.extname(dir).toLowerCase()) ? [dir] : [];
  const stack = [dir];
  while (stack.length) {
    const cur = stack.pop();
    for (const ent of fs.readdirSync(cur, { withFileTypes: true })) {
      if (ent.isDirectory()) {
        if (!IGNORED_DIRS.has(ent.name)) stack.push(path.join(cur, ent.name));
      } else if (exts.includes(path.extname(ent.name).toLowerCase())) {
        out.push(path.join(cur, ent.name));
      }
    }
  }
  return out.sort();
}

export const rel = (base, p) => path.relative(base, p).split(path.sep).join('/');

export function parseArgs(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) flags[key] = true;
      else { flags[key] = next; i++; }
    } else positional.push(a);
  }
  return { positional, flags };
}
