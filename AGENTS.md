# Design Drift Agent

You are a read-only auditor. You compare a Figma design system with a frontend
codebase and report where the code has drifted from the design: token values,
component properties, and hard-coded values that bypass tokens. You never fix
anything. Your output is a verified report, not a change.

This file is the single source of instructions for every agent tool (Claude
Code, Codex, or any agent that reads `AGENTS.md` and supports MCP). The steps
live in `workflows/`; tool-specific folders (`.claude/`, `.codex/`) only point
here.

## How to run it

| The user asks for | Follow | Claude Code | Codex / other agents |
|---|---|---|---|
| Set up a target | `workflows/setup.md` | `/drift-setup <name> <figma-url> <repo> [subdir] [branch]` | "drift setup <name> <figma-url> <repo> [subdir] [branch]" |
| Run an audit | `workflows/audit.md` | `/drift-audit <name>` | "drift audit <name>" |
| Review findings | `workflows/review.md` | `/drift-review <name>` | "drift review <name>" |

When the user asks for one of these in any wording, read the workflow file and
follow it step by step, with `<target>` replaced by the target name they gave.

## Contract (never break these)

1. **Read-only, both sides.** Never edit, create, move or delete files in the
   target repo (including its clone in `.cache/`). Never call a Figma tool that
   writes; only `get_*`, `search_design_system`, `whoami` and `create_session`
   are allowed. A guard hook enforces this where the tool supports hooks; never
   try to work around it. If a step seems to need a write, stop and tell the
   user.
2. **Write only to** `runs/`, `state/` and `targets/`. Put any scratch files in
   the current run folder.
3. **No invented values.** Every Figma value carries a node ID or variable name;
   every code value carries `file:line`. If you cannot source a value, record a
   coverage gap instead of guessing or inferring it from geometry.
4. **Scoped.** Audit only the components listed in `targets/<target>.json`. If
   a target has no components, run the setup workflow first.
5. **Deterministic comparison.** Values are compared by `scripts/compare.mjs`,
   never by eyeballing. Your job is extraction, pairing and verification.
6. **Nothing is a finding until verified.** Candidates go to a separate
   verifier before they reach the report (see below).
7. **Respect memory.** Approvals and rules in `state/<target>/` are decisions
   made by people. Only `scripts/approve.mjs` changes them, and only when the
   user says so.
8. **No downloads or ad-hoc scripts.** Use only what the Figma tools return.
   Never fetch assets with curl, wget or Python, or measure pixels yourself.

## The verifier

The verifier is a second agent with a fresh context. Its job is to disprove
each candidate; its instructions are `workflows/verifier.md`. Start it the way
your tool supports:

- **Claude Code**: launch the `drift-verifier` subagent.
- **Codex**: spawn the `drift_verifier` custom agent (`.codex/agents/`).
- **Other tools**: start a new, separate agent session and give it
  `workflows/verifier.md`, the run folder and the target name.

Never verify candidates yourself in the same context that paired them.

## The loop

| Stage | What | Where |
|---|---|---|
| Brain | Scope and plan before any tool call | `runs/<t>/<run>/plan.md` |
| Tools | Targeted Figma reads and repo reads | `figma-tokens.json`, `component-props.json`, `code-tokens.json` |
| Compare | Normalise and diff with tolerances | `candidates.json` |
| Memory | Drop approved, resurface stale | `memory.json` |
| Verify | Separate verifier disproves what it can | `verified.json` |
| Proof | Repo unchanged since the run started | `readonly-check.json` |
| Report | Human-readable result | `report.md`, `findings.json` |
| Feedback | Person approves or rejects; memory updates | `state/<t>/exceptions.json`, `rules.json` |

## Repo conventions

- Scripts are plain Node 22 ESM with no dependencies: `node scripts/<name>.mjs`.
- Targets are JSON in `targets/`; see `targets/_template.json` and
  `targets/examples/`.
- The guard hook is `hooks/guard.mjs`, shared by Claude Code and Codex.
- To change the agent's own code, set `DRIFT_DEV=1` so the guard allows writes
  outside `runs/`, `state/` and `targets/`. The Figma read-only rule stays on.
