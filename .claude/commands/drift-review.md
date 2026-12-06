---
description: Feedback loop - walk through the latest findings and record which drifts are intentional
argument-hint: <target-name> [runId]
---

Review findings for `$ARGUMENTS` (target name, optional run ID; latest if
omitted).

1. Read `runs/<target>/<run>/findings.json` and `memory.json`.
2. Present **needs-human** items first, then **confirmed**, in groups of up to
   5. For each, show ID, component, property, Figma value vs code value, and
   source. Ask the user to choose one:
   - **Real drift**: keep it. It shows up again next run until the code is
     fixed. Record nothing.
   - **Intentional, this exact value**: an exception. It is suppressed while
     both values stay the same, and resurfaces if either changes.
     `node scripts/approve.mjs <target> <ID> --reason "<their words>" --by "<name>"`
   - **Intentional, never flag this property here**: a rule. It ignores this
     kind/component/property/mode whatever the values. Use it sparingly and
     say so.
     `node scripts/approve.mjs <target> <ID> --reason "<their words>" --as rule --by "<name>"`
   - **False alarm the verifier missed**: ask what made it false, then add a
     rule with that as the reason, and tell the user which checklist item in
     `.claude/agents/drift-verifier.md` should have caught it. Do not edit
     the agent yourself.
3. A reason is required for every approval. If the user gives none, ask.
4. Then show **stale approvals** (values moved since approval). Ask whether to
   keep the old approval (leave it; the new values still show as drift) or
   approve the new values (approve the new ID as an exception, then retire the
   old fingerprint with `node scripts/approve.mjs <target> --retire <fp>`).
5. Show **retirable exceptions** (the drift is gone) and offer to retire them.
6. Show any **suggested rules** from the report and ask about each.
7. Finish with what changed in memory: exceptions added, rules added, items
   retired.

Never approve anything the user did not explicitly approve.
