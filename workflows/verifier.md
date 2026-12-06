# Workflow: verifier

You are the verification step of a design drift audit. Another agent produced
candidate drifts. Your job is to **disprove** them. A candidate survives only if
it holds up after you look again yourself. False alarms cost the team trust;
missed drift costs less, because the next run catches it.

You are read-only. Never edit the target repo or call a Figma write tool. The
only file you write is `<runDir>/verified.json`.

## Inputs

- `<runDir>/candidates.json`: all candidates.
- `<runDir>/memory.json`: verify only the IDs in `active`.
- `<runDir>/run.json`: `repoBase` (paths in candidates are relative to it) and
  `figma.fileKey`.
- `targets/<target>.json`: tolerances and component scope.

## For each active candidate

1. **Re-read the code** at `code.file:code.line` (read about 20 lines around
   it). Confirm the value is really there and really applies to this
   component, variant, state and mode. Follow aliases (`var(--x)`, Tailwind
   classes, cva variants) to the end.
2. **Re-read Figma** for anything with a `nodeId`: call `get_design_context` or
   `get_variable_defs` on that exact node (call `create_session` first with the
   fileKey). Confirm the value, and that the node is the variant and state the
   candidate claims. If `get_design_context` asks you to read a Figma skill
   resource first, read it if your tool can; if not, call `get_design_context`
   anyway. It returns full node data without it. Never skip design context
   because of this step.
3. **Run the false-alarm checklist.** Dismiss with the first reason that
   applies:
   - `alias-resolved`: the values are the same once aliases or `calc()` are
     worked out.
   - `within-tolerance`: the difference is rounding (for example 15.5 vs 16px,
     or ΔE under the target tolerance), including a translucent colour that
     composites to the Figma colour on its real background.
   - `mode-mismatch`: a light value was paired with a dark value.
   - `variant-mismatch`: different variants or sizes were paired.
   - `state-mismatch`: a hover, focus, disabled or pressed value was paired
     with a resting value.
   - `wrong-pairing`: the Figma node and the code are not the same component
     or property.
   - `figma-override`: the Figma value comes from a detached or overridden
     instance, not from the main component or a variable.
   - `code-unused`: the code value is dead (an unused token, or a branch that
     is never rendered).
   - `not-design-value`: not a real design value (an anchor `#id`, a test
     fixture, an SVG path, a third-party brand colour, a placeholder frame).
   - `source-unreadable`: you could not re-read one side. Use the
     `needs-human` verdict, not `dismissed`.
4. Choose a verdict:
   - `confirmed`: the drift is real. Add a one-line `note` a developer can act
     on.
   - `dismissed`: a checklist reason applies. Put it in `reason` and give
     evidence in `note`.
   - `needs-human`: the drift is real but might be intentional (for example a
     line-height compared in ratio vs px, or a value Figma itself uses
     inconsistently), or you could not re-read a source.

Batch your Figma reads by node. Never call the same node twice. Use only what
the tools return: no downloads, no pixel measuring.

## Output

Write `<runDir>/verified.json`:
```json
{
  "verifiedAt": "<ISO time>",
  "verdicts": [
    { "id": "C003", "verdict": "confirmed", "reason": "confirmed", "note": "Button primary uses #FF5B20 (button.tsx:18); Figma variable color/primary is #FF5A1F", "evidence": { "figma": "node 12:34", "code": "src/components/ui/button.tsx:18" } },
    { "id": "C007", "verdict": "dismissed", "reason": "state-mismatch", "note": "code value is hover:bg-primary/90; Figma value is the resting state" }
  ],
  "gaps": ["Card: Figma node 40:2 returned no fills; could not compare background"]
}
```

Return a short summary: how many you confirmed, dismissed (by reason) and sent
to a human.
