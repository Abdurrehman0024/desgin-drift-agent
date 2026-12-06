#!/usr/bin/env node
// Resolve the target repo (local path or git URL -> shallow clone in .cache),
// create a run folder, and record a "before" snapshot for the read-only proof.
// Usage: node scripts/prepare-target.mjs <target> [--fetch-only] [--offline]
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, fail, git, loadTarget, parseArgs, runsDir, writeJson } from './lib/common.mjs';
import { snapshot } from './lib/snapshot.mjs';

const { positional, flags } = parseArgs(process.argv.slice(2));
const name = positional[0];
if (!name) fail('usage: node scripts/prepare-target.mjs <target> [--fetch-only]');
const target = loadTarget(name);

const isGitUrl = (s) => /^(https?:\/\/|git@|ssh:\/\/)/i.test(s) || s.endsWith('.git');

function parseFigma(url) {
  const m = String(url || '').match(/figma\.com\/(?:design|file|board|proto)\/([A-Za-z0-9]+)(?:\/branch\/([A-Za-z0-9]+))?/);
  if (!m) return null;
  const node = new URL(url).searchParams.get('node-id');
  return { fileKey: m[2] || m[1], nodeId: node ? node.replace('-', ':') : null };
}

function resolveRepo() {
  const source = target.repo?.source;
  if (!source) fail('target.repo.source is required (local path or git URL)');
  if (!isGitUrl(source)) {
    const p = path.resolve(source);
    if (!fs.existsSync(p)) fail(`local repo not found: ${p}`);
    return { repoPath: p, origin: 'local' };
  }
  // Clones live only in .cache; the agent never touches the user's own checkout.
  const dest = path.join(ROOT, '.cache', 'repos', name);
  const ref = target.repo.ref;
  const cached = fs.existsSync(path.join(dest, '.git'));
  if (flags.offline) {
    if (!cached) fail('--offline needs an existing clone in .cache; run once online first');
    return { repoPath: dest, origin: 'cached (offline, may be behind the remote)' };
  }
  // No credential prompts (the agent cannot answer them) and a hard timeout, so auth problems fail fast.
  const env = { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' };
  const run = (args, cwd) => {
    try {
      execFileSync('git', args, { cwd, env, timeout: 90_000, stdio: ['ignore', 'inherit', 'pipe'] });
    } catch (e) {
      const err = String(e.stderr || e.message || '').trim();
      const auth = /could not read Username|Authentication failed|terminal prompts disabled|interactivity has been disabled|403|401/i.test(err);
      fail(auth || e.code === 'ETIMEDOUT'
        ? `git ${args[0]} needs a sign-in or timed out. If several GitHub accounts are saved, put the right one in the URL (https://<user>@github.com/...). Otherwise run in your own terminal:\n  git ls-remote ${source} ${ref ? `refs/heads/${ref}` : 'HEAD'}\nthen retry. To audit the cached copy instead, add --offline.\n${err}`
        : `git ${args[0]} failed: ${err}`);
    }
  };
  if (!cached) {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    run(['clone', '--depth', '1', ...(ref ? ['--branch', ref] : []), source, dest]);
  } else {
    // Keep the cache's remote in step with the target (e.g. a username added to pick a git account).
    run(['remote', 'set-url', 'origin', source], dest);
    run(['fetch', '--depth', '1', 'origin', ref || 'HEAD'], dest);
    run(['reset', '--hard', 'FETCH_HEAD'], dest);
  }
  return { repoPath: dest, origin: 'cloned' };
}

const figma = parseFigma(target.figma?.url);
const figmaError = /figma\.com\/community\//.test(target.figma?.url || '')
  ? 'target.figma.url is a Community page. Click "Open in Figma" to copy it to your drafts, then use the copy\'s /design/<fileKey>/ URL.'
  : `could not read a Figma file key from target.figma.url: ${target.figma?.url}`;
// Fail before a long clone; --fetch-only (setup) may still fetch the repo while the URL is being sorted out.
if (!figma && !flags['fetch-only']) fail(figmaError);

const { repoPath, origin } = resolveRepo();
const repoBase = target.repo.subdir ? path.join(repoPath, target.repo.subdir) : repoPath;
if (!fs.existsSync(repoBase)) fail(`repo subdir not found: ${repoBase}`);
if (!figma) fail(`repo is ready at ${repoBase}, but ${figmaError}`);

const info = { target: name, repoPath, repoBase, origin, repoHead: git(['rev-parse', 'HEAD'], repoPath), figma };

if (flags['fetch-only']) {
  console.log(JSON.stringify(info, null, 2));
  process.exit(0);
}

const runId = new Date().toISOString().replace(/[:]/g, '-').replace(/\..+$/, '');
const dir = path.join(runsDir(name), runId);
const run = { runId, runDir: dir, startedAt: new Date().toISOString(), ...info, before: snapshot(repoPath, repoBase, target) };
writeJson(path.join(dir, 'run.json'), run);
fs.writeFileSync(path.join(runsDir(name), 'latest'), runId + '\n');

const { before, ...printable } = run;
console.log(JSON.stringify({ ...printable, gitTracked: before.git !== null, scopedFiles: Object.keys(before.files).length }, null, 2));
