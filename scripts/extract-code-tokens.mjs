#!/usr/bin/env node
// Read-only scan of the target repo: CSS custom properties (with modes and
// resolved aliases) and hard-coded values inside the scoped component files.
// Usage: node scripts/extract-code-tokens.mjs <target> [runId|latest]
import fs from 'node:fs';
import path from 'node:path';
import { fail, loadTarget, parseArgs, rel, resolveRun, walk, writeJson } from './lib/common.mjs';
import { parseCssVars, resolveVars } from './lib/css.mjs';

const { positional } = parseArgs(process.argv.slice(2));
const [name, runArg] = positional;
if (!name) fail('usage: node scripts/extract-code-tokens.mjs <target> [runId]');
const target = loadTarget(name);
const { dir, run } = resolveRun(name, runArg);
const base = run.repoBase;

// 1. Token definitions
const cssFiles = target.tokens.paths.flatMap((p) => walk(path.join(base, p), target.tokens.extensions));
const tokens = resolveVars(cssFiles.flatMap((f) => parseCssVars(fs.readFileSync(f, 'utf8'), rel(base, f))));

// 2. Hard-coded values in scoped component files
const ARBITRARY = /\b[a-z][\w:/-]*-\[(#[0-9a-f]{3,8}|-?\d*\.?\d+(?:px|rem)|(?:rgba?|hsla?|oklch)\([^\]]*\))\]/gi;
const HEX = /(?<![\w&/-])#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b/gi;
const COLOR_FN = /\b(?:rgba?|hsla?|oklch)\([^)]*\)/gi;

const hardcoded = [];
const missingFiles = [];
for (const comp of target.components) {
  for (const p of comp.codePaths || []) {
    const abs = path.join(base, p);
    if (!fs.existsSync(abs)) { missingFiles.push({ component: comp.name, path: p }); continue; }
    fs.readFileSync(abs, 'utf8').split(/\r?\n/).forEach((text, i) => {
      if (/^\s*(\/\/|\*|\/\*|import\b)/.test(text)) return;
      const spans = [];
      for (const m of text.matchAll(ARBITRARY)) {
        spans.push([m.index, m.index + m[0].length]);
        hardcoded.push({ component: comp.name, file: p, line: i + 1, match: m[0], value: m[1], category: 'arbitrary-class', snippet: text.trim().slice(0, 160) });
      }
      const inSpan = (idx) => spans.some(([a, b]) => idx >= a && idx < b);
      for (const re of [HEX, COLOR_FN]) {
        for (const m of text.matchAll(re)) {
          if (inSpan(m.index) || m[0].includes('var(')) continue;
          hardcoded.push({ component: comp.name, file: p, line: i + 1, match: m[0], value: m[0], category: 'raw-color', snippet: text.trim().slice(0, 160) });
        }
      }
    });
  }
}

writeJson(path.join(dir, 'code-tokens.json'), { files: cssFiles.map((f) => rel(base, f)), tokens });
writeJson(path.join(dir, 'hardcoded.json'), { occurrences: hardcoded, missingFiles });

const modes = [...new Set(tokens.map((t) => t.mode))];
console.log(JSON.stringify({
  cssFiles: cssFiles.length,
  tokens: tokens.length,
  modes,
  unresolved: tokens.filter((t) => t.resolved.includes('var(')).length,
  hardcoded: hardcoded.length,
  missingComponentFiles: missingFiles,
  warning: cssFiles.length > 200 ? 'many CSS files scanned; narrow tokens.paths in the target config' : undefined,
}, null, 2));
