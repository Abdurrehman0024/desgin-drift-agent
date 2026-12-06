# Design Drift Agent

A read-only coding agent that compares a Figma design system with a frontend
codebase and tells you where they have drifted apart. It runs in
[Claude Code](https://claude.com/claude-code) and in
[OpenAI Codex](https://developers.openai.com/codex/cli/), and its instructions
work with any agent that reads `AGENTS.md` and supports MCP.

It finds three kinds of drift:

- **Token values**: a Figma variable differs from the CSS variable of the same
  name, a token is missing from the code, or a mode (such as dark) is missing.
- **Component properties**: a component's colours, radius, padding or
  typography differ from its Figma counterpart, variant by variant.
- **Hard-coded values**: raw colours and arbitrary values in components that
  bypass the token system.

It never changes your code or your Figma file. Every finding cites its
sources (a Figma node ID and a `file:line`), a second AI checks each one before
it reaches the report, and the agent remembers which differences your team has
accepted, so later runs only show what is new.

```
/drift-setup  acme https://www.figma.com/design/<fileKey>/Design-System https://github.com/acme/web.git
/drift-audit  acme
/drift-review acme
```

In Codex, ask in plain words instead: "drift setup acme …", "drift audit
acme", "drift review acme".

## Contents

- [Requirements](#requirements)
- [Install](#install)
- [Try it on a public example](#try-it-on-a-public-example)
- [Use it on your own project](#use-it-on-your-own-project)
- [Commands](#commands)
- [Reading the report](#reading-the-report)
- [How it works](#how-it-works)
- [Target configuration](#target-configuration)
- [Safety](#safety)
- [Troubleshooting](#troubleshooting)
- [Limitations](#limitations)

## Requirements

| | |
|---|---|
| An agent | Claude Code (CLI or VS Code extension) **or** the Codex CLI |
| Node.js | 22 or newer (the scripts have no dependencies, nothing to install) |
| git | For cloning the repo you audit |
| A Figma account | It must have **edit access** to the file you audit (Figma's MCP server requires it). The agent itself only reads. |

The repo you audit can be a public or private git URL, or a folder on your
machine. Private repos work if `git clone` works in your terminal.

## Install

```
git clone https://github.com/Abdurrehman0024/desgin-drift-agent.git
cd desgin-drift-agent
node scripts/selftest.mjs      # optional: checks the comparison logic
```

### With Claude Code

1. Run `claude` in the folder.
2. When asked, **trust the folder** (this loads the commands and the safety
   hook) and **approve the `figma` MCP server** from `.mcp.json`.
3. Connect Figma: run `/mcp`, choose **figma**, and sign in with the Figma
   account that can edit your design file.

If you already have a Figma MCP server in Claude Code (for example the
claude.ai Figma connector), the agent uses that one; any server whose name
contains "figma" works.

### With Codex

1. Add Figma's MCP server (this is Figma's documented Codex setup) and sign in
   when prompted:

   ```
   codex mcp add figma --url https://mcp.figma.com/mcp
   ```

2. Start Codex in the folder with network access for git (Codex's sandbox
   blocks network by default):

   ```
   codex --sandbox workspace-write -c sandbox_workspace_write.network_access=true
   ```

3. When asked, trust the project, then run `/hooks` and **trust the
   drift-guard hook** from `.codex/hooks.json`. Codex skips hooks until you
   trust them, and without it the strongest safety layer is off.
4. Ask in plain words: "drift setup …", "drift audit <name>", "drift review
   <name>". Codex reads `AGENTS.md` and follows the matching file in
   `workflows/`. The verifier runs as the `drift_verifier` custom agent from
   `.codex/agents/`.

Codex support is new: the hook, verifier agent and workflows follow Codex's
documented formats, but they have not yet had a full real-world run. Please
open an issue if anything misbehaves.

### With another agent

Any agent that reads `AGENTS.md` and can call MCP tools can follow
`workflows/*.md`. Connect Figma's server (`https://mcp.figma.com/mcp`), ask it
to run the audit workflow, and have it run the verifier as a separate session
with `workflows/verifier.md`. Without hook support you lose the guard, but the
before-and-after proof still tells you if anything changed.

## Try it on a public example

The repo ships a ready-made target for the open-source
[shadcn/ui](https://github.com/shadcn-ui/ui) code and the free
[Obra shadcn/ui Figma kit](https://www.figma.com/community/file/1514746685758799870).

1. Open the Figma Community page and click **Open in Figma**, signed in to the
   account you connected in step 3. This copies the kit into your drafts.
2. Copy the example and paste your copy's URL into it:

   ```
   cp targets/examples/shadcn.json targets/shadcn.json
   ```

   Replace the `figma.url` value with your copy's `https://www.figma.com/design/...` URL.
3. Run `/drift-audit shadcn` in Claude Code, or ask Codex to "drift audit shadcn".

Figma usually keeps node IDs when a file is duplicated. If the audit cannot
find a component, run `/drift-setup shadcn <your-copy-url> https://github.com/shadcn-ui/ui.git apps/v4 main`
to rediscover them.

## Use it on your own project

```
/drift-setup <name> <figma-url> <repo-url-or-path> [subfolder] [branch]
```

For example:

```
/drift-setup acme https://www.figma.com/design/AbC123/Acme-DS https://github.com/acme/web.git apps/web main
```

Setup checks Figma access, clones the repo, looks at both sides, and proposes
**4 to 6 core components** to audit (Button, Input, Card and so on), with their
Figma node IDs, code files, token files and any name mappings. Read the
proposal carefully before you confirm it: most bad audits start with a wrong
pairing. Then run `/drift-audit <name>`.

You can keep as many targets as you like. Each has its own settings, memory
and history, and you pick one by name.

## Commands

| Claude Code | Codex / other agents | When | What it does |
|---|---|---|---|
| `/drift-setup <name> <figma-url> <repo> [subdir] [branch]` | "drift setup …" | Once per project | Saves a target, checks access, proposes the components to audit |
| `/drift-audit <name>` | "drift audit <name>" | Whenever you want a check | Runs the full loop and writes a report |
| `/drift-review <name>` | "drift review <name>" | After an audit | Walks you through findings; your answers become memory |

The verifier is a separate agent that the audit starts on its own. You never
run it directly.

All three tools share one set of instructions: `AGENTS.md` and
`workflows/*.md`. The `.claude/` and `.codex/` folders only point to them, so
behaviour stays the same whichever tool you use.

## Reading the report

Each audit writes `runs/<name>/<run-id>/report.md`. The summary is a funnel:

| Row | Meaning |
|---|---|
| Candidates from the comparison | Every value where Figma and code differ beyond tolerance. Suspects, not verdicts. |
| Suppressed by memory | Candidates you approved before |
| False alarms caught | Candidates the verifier disproved, each with a reason |
| **Confirmed drift** | Proven real. Fix these in code or in Figma. |
| Needs a human decision | Real, but possibly intentional, or not fully provable. You decide. |

The report also lists, for every finding, the Figma value with its node ID, the
code value with its `file:line`, the size of the difference and whether it is
new. It ends with **memory** (what was suppressed, approvals that went stale)
and **coverage gaps**: what could not be measured, so nobody mistakes silence
for "all fine".

### Your decisions in `/drift-review`

| Answer | Saved | Next run |
|---|---|---|
| Real drift | Nothing | Flagged again until it is fixed |
| Intentional, this value | An exception pinned to both values, with your reason | Hidden; comes back as a **stale approval** if either value changes |
| Intentional, never flag | A rule for that component, variant and property | Ignored whatever the values. Use sparingly. |

## How it works

```
/drift-audit <name>
 1 PREPARE   clone or fetch the repo into .cache; fingerprint it        run.json
 2 PLAN      Claude writes the plan before any tool call                plan.md
 3 FIGMA     read-only Figma MCP calls, within a per-component budget   figma-tokens.json
 4 CODE      script extracts CSS variables per mode; Claude pairs
             each Figma value with the code that renders it             code-tokens.json, component-props.json
 5 COMPARE   script normalises and compares with tolerances             candidates.json
 6 MEMORY    script applies past approvals and rules                    memory.json
 7 VERIFY    a fresh subagent tries to disprove each candidate          verified.json
 8 PROOF     repo fingerprinted again and compared with step 1          readonly-check.json
 9 REPORT    everything merged; history updated                         report.md
/drift-review <name>  →  state/<name>/exceptions.json, rules.json  →  read at step 6 next time
```

**Claude extracts, scripts compare.** Claude does the parts that need
judgement: planning, reading Figma, following a class like `bg-primary` to its
value, and pairing values with their sources. Plain Node scripts decide whether
two values differ, so the same input always gives the same verdict.

The comparison understands hex, rgb, hsl, oklch and shadcn-style HSL channels
(compared by perceptual distance, ΔE), rem and px, weight names and numbers,
line heights in % or ratios, font stacks, CSS alias chains, and separate light,
dark and breakpoint modes. When a fair comparison is impossible it says
"review" instead of guessing.

**The verifier** starts with a fresh context, re-reads the code and the Figma
node for each candidate, and dismisses it with the first reason that applies:
`alias-resolved`, `within-tolerance`, `mode-mismatch`, `variant-mismatch`,
`state-mismatch`, `wrong-pairing`, `figma-override`, `code-unused` or
`not-design-value`. Only candidates that survive become findings.

**Memory** identifies each finding by what differs (kind, component, variant,
property, mode) and by exactly how (both values). An approval only hides the
exact values it was given, so it cannot hide new drift, and an approval for a
property that was not measured in a run is kept, not retired.

## Target configuration

Targets live in `targets/<name>.json`. `/drift-setup` writes them; you can also
copy `targets/_template.json`.

| Field | Meaning |
|---|---|
| `figma.url` | A `https://www.figma.com/design/<fileKey>/...` link (not a Community link) |
| `repo.source` | A git URL or a local folder |
| `repo.ref`, `repo.subdir` | Branch, and the folder inside a monorepo |
| `tokens.paths` | Folders or single files holding token CSS. Point at one file if a folder mixes themes. |
| `tokens.stripPrefixes` | Prefixes removed before matching names (e.g. `color-`) |
| `tokens.nameMap` | Explicit Figma name → CSS variable mappings |
| `tokens.textStyle` | A pattern for splitting Figma text styles into CSS variables (defaults suit Tailwind v4) |
| `tolerances` | `colorDeltaE`, `alpha`, `px`, `ratio`, `remBase` |
| `budget.figmaCallsPerComponent` | Caps Figma MCP calls, which count against your Figma plan |
| `components[]` | `name`, `figmaNodeId`, `codePaths`, optional `variants` |

### What stays on your machine

| Folder | Contents | In git? |
|---|---|---|
| `targets/` | Your targets | Ignored, except the template and examples |
| `state/<name>/` | Approvals, rules, run history | Ignored |
| `runs/` | Every run's plan, evidence and report | Ignored |
| `.cache/` | Read-only clones of audited repos | Ignored |

To share approvals with your team, use a private fork and remove the
`targets/*.json` and `state/*/` lines from `.gitignore`.

## Safety

The audit is read-only in four independent layers:

1. **Instructions**: `AGENTS.md` forbids writes outside `runs/`, `state/` and
   `targets/`, downloads, and unsourced values.
2. **Permissions or sandbox**: in Claude Code, `.claude/settings.json` denies
   Figma write tools and git writes. In Codex, the `workspace-write` sandbox
   keeps writes inside the folder and makes `.codex/` read-only.
3. **Guard hook**: `hooks/guard.mjs`, run by both Claude Code and Codex, checks
   every tool call, including the verifier's. Figma tools must be on a
   read-only allowlist; file writes (including Codex `apply_patch` edits) must
   land in the allowed folders; repo-changing git, deletes, downloads and
   redirects to other paths are blocked.
4. **Proof**: the repo is fingerprinted (git HEAD, git status, a hash of every
   scoped file) before and after each run. The result is printed at the top of
   every report.

Remote repos are cloned into `.cache/`, so your own working copy is never used.
To change the agent's own code, start Claude with `DRIFT_DEV=1`; the Figma
read-only rule stays on.

## Troubleshooting

| Symptom | Cause and fix |
|---|---|
| `claude` is not recognised | The installer's folder is not on PATH. On Windows add `%USERPROFILE%\.local\bin`, then open a new terminal. |
| "Community page" or "could not read a Figma file key" | Community links cannot be read. Click **Open in Figma** to copy the file, then use the copy's `/design/` URL. |
| "You don't have edit access to this file" | The connected Figma account cannot edit the file. Copy it while signed in to that account, share it with that account as an editor, or reconnect `/mcp` with the right account. |
| git fetch fails with "could not read Username" or hangs | Usually several GitHub accounts saved in your credential manager, so git shows an account picker the agent cannot answer. Put the account in the URL (`https://<user>@github.com/...`) or keep one account. Run `git ls-remote <url>` in your own terminal to check access. Add `--offline` to audit the cached copy on purpose. |
| Codex: git clone or fetch fails with a network error | Codex's sandbox blocks network by default. Start it with `-c sandbox_workspace_write.network_access=true`, or approve the request when Codex asks. |
| Codex: the guard never blocks anything | Codex skips hooks until you trust them. Run `/hooks` and trust the drift-guard hook. |
| A harmless command was blocked by `[drift-guard]` | The guard errs on the side of blocking. The agent will switch to an allowed approach; if a block is clearly wrong, open an issue. |
| Many findings that are really style differences | The repo ships several styles or themes and the wrong one was paired. Re-run `/drift-setup` and match the style the Figma file draws. |

## Limitations

- **Figma MCP does not expose everything.** Stroke alignment, colours inside
  SVG icons and unnamed variable modes cannot be read; the agent records them
  as coverage gaps instead of guessing.
- **`calc()` and transparency** are not yet evaluated by the comparison script.
  The verifier usually catches the resulting false alarms, but they add noise.
- **Tailwind v3 `tailwind.config.js` themes** are read by Claude, not parsed
  by a script.
- **A shared CSS file** used by several components can produce duplicate
  hard-coded findings.
- The agent needs a person to decide what is intentional. That is by design.

## License

MIT. See [LICENSE](LICENSE).
