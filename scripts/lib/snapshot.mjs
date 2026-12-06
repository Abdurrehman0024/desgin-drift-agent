// Fingerprint of the target repo: git HEAD + status (if git) and a hash of every
// scoped component and token file (works for non-git folders too).
import fs from 'node:fs';
import path from 'node:path';
import { git, rel, sha1, walk } from './common.mjs';

export function snapshot(repoPath, repoBase, target) {
  const files = {};
  const add = (abs) => {
    if (fs.existsSync(abs) && fs.statSync(abs).isFile()) files[rel(repoBase, abs)] = sha1(fs.readFileSync(abs));
  };
  for (const c of target.components) for (const p of c.codePaths || []) add(path.join(repoBase, p));
  for (const p of target.tokens.paths) for (const f of walk(path.join(repoBase, p), target.tokens.extensions)) add(f);

  const head = git(['rev-parse', 'HEAD'], repoPath);
  return {
    takenAt: new Date().toISOString(),
    git: head ? { head, status: git(['status', '--porcelain'], repoPath) } : null,
    files,
  };
}
