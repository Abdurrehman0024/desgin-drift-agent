@AGENTS.md

## Claude Code specifics

- Commands: `/drift-setup`, `/drift-audit`, `/drift-review` (in
  `.claude/commands/`). Each one points to its file in `workflows/`.
- The verifier is the `drift-verifier` subagent (`.claude/agents/`).
- The guard runs from `.claude/settings.json` as a PreToolUse hook. Claude's own
  temp scratchpad is also writable for throwaway files.
- For a local repo outside this folder, start Claude with
  `claude --add-dir "<path>"`.
