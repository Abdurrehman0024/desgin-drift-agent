---
description: Run one read-only design drift audit for a target
argument-hint: <target-name>
---

Run a design drift audit for target `$ARGUMENTS`. Follow the stages in order.
Do not skip verification or the read-only check. Keep the user posted with one
short line per stage.

## 0. Load

Read `targets/$ARGUMENTS.json`. If it does not exist, or `components` is empty,
stop and tell the user to run `/drift-setup $ARGUMENTS` first.

## 1. Prepare

```
node scripts/prepare-target.mjs $ARGUMENTS
```

Note `runId`, `runDir`, `repoBase` and `figma.fileKey` from the output. If the
repo is a local folder outside this project and reads are refused, tell the
user to restart with `claude --add-dir "<repoBase>"`.

If it fails because git needs a sign-in, stop and show the user the
`git ls-remote` command it prints. Use `--offline` (audit the cached clone)
only if the user explicitly asks, and say in the reply that the code may be
behind the remote.

## 2. Brain: plan before calling tools

Write `<runDir>/plan.md` (under 40 lines):
- Components in scope, with their Figma node IDs and code paths.
- Properties to check for each: colours (fill, text, border), radius, padding,
  gap, height, typography (family, size, weight, line height), shadow. Drop the
  ones that do not apply to that component.
- Variants and states to pair (e.g. Button: default, secondary, disabled). Pair
  at most 3 variants per component unless the target config says otherwise.
- Out of scope: everything not listed, plus animation, responsive breakpoints
  and copy.
- Known memory: the number of entries in `state/$ARGUMENTS/exceptions.json` and
  `rules.json` (if present).
- Risks you expect, for example no Figma variables, dark mode present, or
  variant names that differ between Figma and code.

## 3. Tools: Figma (read-only, targeted)

1. `create_session` with the fileKey and the task "read-only design drift audit".
2. `get_variable_defs` on the file's root or design-system page node gives the
   tokens. If variables are not available (no access, no variables), record a
   gap and continue with component values only.
3. For each component: `get_metadata` on its node finds the variant children,
   then `get_design_context` on each variant you planned to pair. Use
   `get_screenshot` only as evidence for a confirmed finding, not as a source of
   values. Stay within `budget.figmaCallsPerComponent` calls per component.
4. Use only what the Figma tools return. Never download assets or screenshots
   (curl, wget, Python) or measure pixels with ad-hoc scripts. If a value
   (such as a stroke's inside/outside alignment) is not in the tool output,
   record it as a coverage gap and move on.

Write `<runDir>/figma-tokens.json` as:
```json
{ "tokens": [ { "name": "color/primary", "value": "#FF5A1F", "mode": "light", "nodeId": "1:2" } ] }
```
Use one entry per variable per mode. Keep Figma's variable names exactly as
returned.

## 4. Tools: code (read-only)

```
node scripts/extract-code-tokens.mjs $ARGUMENTS
```

Then read each component's `codePaths`. For every planned property, work out
the value the code really renders: follow class names (Tailwind, cva variants,
CSS modules) to the token or literal, and use `code-tokens.json` to resolve
token names. Write `<runDir>/component-props.json`:
```json
{ "pairs": [ {
  "component": "Button", "variant": "primary", "property": "background-color", "mode": "default",
  "figma": { "value": "#FF5A1F", "nodeId": "12:34" },
  "code":  { "value": "#FF5B20", "file": "src/components/ui/button.tsx", "line": 18, "via": "bg-primary -> --color-primary" }
} ] }
```
Rules for pairing:
- Pair like with like: same variant, same state, same mode. If a variant exists
  on only one side, add a pair with the missing side's `value` set to null and a
  `note`.
- Record the resolved value, not the class name. Keep the chain in `via`.
- If you cannot resolve a value, leave it out and list it as a gap in plan.md.

## 5. Compare

```
node scripts/compare.mjs $ARGUMENTS
```

## 6. Memory

```
node scripts/apply-memory.mjs $ARGUMENTS
```

## 7. Verify

If `memory.json` has any `active` IDs, launch the `drift-verifier` subagent with
the runDir and the target name. It re-checks each active candidate against fresh
Figma reads and the code, then writes `<runDir>/verified.json`. Do not verify
candidates yourself in this context; the point is a second opinion that does not
share your assumptions. If there are no active candidates, write
`{"verdicts": [], "gaps": []}` to `verified.json`, adding gaps from plan.md.

## 8. Read-only proof

```
node scripts/verify-readonly.mjs $ARGUMENTS
```

If it fails, say so at the top of your reply. Do not hide or explain it away.
(It can also fail when someone edits the repo during the run; say that too.)

## 9. Report

```
node scripts/render-report.mjs $ARGUMENTS
```

Reply with:
- The read-only check result.
- Counts: candidates, suppressed, false alarms caught, confirmed, needs human.
- The top 5 confirmed findings in one line each (`ID component property: Figma
  X vs code Y, file:line`).
- Any stale approvals.
- A link to `report.md`, and the line "Run `/drift-review $ARGUMENTS` to approve
  or reject findings."
