#!/usr/bin/env node
// PreToolUse guard shared by Claude Code (.claude/settings.json) and Codex
// (.codex/hooks.json). Exit 2 blocks the tool call and shows the reason to the agent.
//  - Figma: allowlist of read tools only (any server whose name contains "figma").
//  - File writes: only inside runs/, state/, targets/ of this project.
//  - Shell: blocks repo-mutating git, package installs, deletes and redirects
//    outside the allowed folders. node scripts/* is trusted (they write only there).
// Set DRIFT_DEV=1 to edit the agent's own code; the Figma guard always stays on.
import os from 'node:os';
import path from 'node:path';

const chunks = [];
for await (const c of process.stdin) chunks.push(c);
let input;
try { input = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { process.exit(0); }

const tool = input.tool_name || '';
const ti = input.tool_input || {};
const root = path.resolve(process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd());
const block = (msg) => { process.stderr.write(`[drift-guard] ${msg}\n`); process.exit(2); };

const FIGMA_READ = new Set(['search_design_system', 'whoami', 'create_session']);
if (tool.startsWith('mcp__') && /figma/i.test(tool)) {
  const op = tool.split('__').pop();
  if (op.startsWith('get_') || FIGMA_READ.has(op)) process.exit(0);
  block(`Figma is read-only for this agent; "${op}" is not an allowed read tool.`);
}

if (process.env.DRIFT_DEV === '1') process.exit(0);

// Claude's own temp scratchpad is outside every repo, so scratch files may go there.
const WRITABLE = [...['runs', 'state', 'targets'].map((d) => path.join(root, d)), path.join(os.tmpdir(), 'claude')];
const isWritable = (p) => {
  const abs = path.resolve(root, p);
  return WRITABLE.some((w) => abs === w || abs.startsWith(w + path.sep));
};

if (['Write', 'Edit', 'MultiEdit', 'NotebookEdit'].includes(tool)) {
  const p = ti.file_path || ti.notebook_path;
  if (!p || !isWritable(p)) block(`writes are limited to runs/, state/ and targets/; refused: ${p}`);
  process.exit(0);
}

// Codex edits files through apply_patch; the touched paths are in the patch headers.
if (tool === 'apply_patch') {
  const patch = String(ti.command ?? ti.input ?? ti.patch ?? '');
  const paths = [...patch.matchAll(/^\*\*\* (?:Add|Update|Delete) File: (.+)$|^\*\*\* Move to: (.+)$/gm)].map((m) => (m[1] ?? m[2]).trim());
  if (!paths.length) block('could not read the file paths in this patch, so it was refused');
  for (const p of paths) if (!isWritable(p)) block(`writes are limited to runs/, state/ and targets/; refused: ${p}`);
  process.exit(0);
}

if (['Bash', 'PowerShell', 'exec_command', 'shell', 'local_shell'].includes(tool)) {
  const raw = ti.command ?? ti.cmd ?? '';
  const cmd = Array.isArray(raw) ? raw.join(' ') : String(raw);
  if (/^\s*node\s+["']?scripts[\\/][\w-]+\.mjs/.test(cmd) && !/[;&|`]|\$\(/.test(cmd)) process.exit(0);

  const dangerous = [
    [/\bgit\b[^|;&]*\b(push|commit|reset|checkout|switch|clean|rebase|merge|stash|restore|rm|mv|apply|am|cherry-pick|revert|tag|init|pull)\b/i, 'git command that changes a repo'],
    [/\b(npm|pnpm|yarn|bun)\s+(i|install|add|remove|uninstall|update|up|run|exec|dlx|x)\b|\bnpx\b/i, 'package manager command'],
    [/\b(rm|rmdir|del|erase|mv|move|cp|copy|chmod|chown|truncate|tee)\b/i, 'file-mutating shell command'],
    [/\b(Remove-Item|Move-Item|Copy-Item|Rename-Item|Set-Content|Add-Content|Out-File|New-Item|Clear-Content)\b/i, 'file-mutating PowerShell cmdlet'],
    [/\bsed\b[^|]*\s-i\b|\bperl\b[^|]*\s-i\b/i, 'in-place edit'],
    // Downloads hang on auth-gated Figma asset links and bypass the "values come from tools" rule.
    [/\b(curl|wget|Invoke-WebRequest|Invoke-RestMethod|iwr|irm)\b|\bpython\d?\s+-c\b/i, 'download or ad-hoc script (use Figma tool output, or record a coverage gap)'],
  ];
  for (const [re, label] of dangerous) if (re.test(cmd)) block(`${label} is not allowed during an audit: ${cmd.slice(0, 120)}`);

  // A ">" inside quotes or an arrow ("=>", "->") is not a shell redirect.
  const unquoted = cmd.replace(/'[^']*'|"(?:\\.|[^"\\])*"/g, '""');
  for (const m of unquoted.matchAll(/(?:^|[^>&0-9=-])>{1,2}\s*["']?([^\s"'&|;]+)/g)) {
    const target = m[1];
    if (target === '/dev/null' || target === '$null' || /^&\d$/.test(target)) continue;
    if (!isWritable(target)) block(`redirect outside runs/, state/, targets/ refused: ${target}`);
  }
}

process.exit(0);
