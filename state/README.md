# state/

Memory that persists across runs, one folder per target. Commit it: these are
team decisions.

- `exceptions.json`: approved drifts, pinned to exact values by fingerprint.
  An exception resurfaces as "stale" when either value changes.
- `rules.json`: pattern approvals (kind/component/property/mode, `*` allowed).
- `history.json`: per-run counts, first-seen tracking, and false-alarm reasons
  used to suggest new rules.

Change it only through `node scripts/approve.mjs`.
