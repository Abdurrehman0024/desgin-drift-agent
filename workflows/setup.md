# Workflow: setup

Set up an audit target from the user's input: name, Figma URL, repo as a local
path or git URL, optional subdir, optional branch.

Everything here is read-only except writing `targets/<name>.json`.

## 1. Create the target file

If `targets/<name>.json` already exists, read it and only fill in what is
missing. If `targets/examples/<name>.json` exists, start from it. Otherwise
copy the shape of `targets/_template.json`. Fill in `name`, `figma.url`,
`repo.source`, `repo.subdir` and `repo.ref` (the branch; leave it out for the
repo's default). Leave `components` empty for a new target.

If the Figma URL is a Community link (`figma.com/community/...`), stop and ask
the user to click **Open in Figma** and send the copy's `/design/` URL.

## 2. Fetch the repo (no run yet)

```
node scripts/prepare-target.mjs <name> --fetch-only
```

For a git URL this makes a shallow clone in `.cache/repos/<name>` using the
user's own git credentials (private repos work if `git clone` works in their
terminal). For a local path outside this project, if reads are refused, ask the
user to give your tool access to that folder.

## 3. Discover the Figma side (read-only)

1. `whoami` checks access. If the file cannot be read, stop and explain: the
   Figma account connected to the MCP server must be able to edit the file.
   For a Community file, the user duplicates it to their drafts first and uses
   that URL.
2. `create_session` with the fileKey.
3. `get_metadata` on the URL's node (or the root page) lists component sets and
   components. Use `search_design_system` for core names you do not see
   (button, input, card, badge, dialog, select, checkbox). Ignore results from
   other libraries the account can see; take node IDs only from this file.
4. `get_variable_defs` checks whether variables exist, and which modes.

## 4. Discover the code side (read-only)

- Search the repo for component files (`**/components/**`, `**/ui/**`,
  `*.tsx|*.vue|*.svelte`) and token sources (`*.css` containing `--`,
  `@theme`, `tailwind.config.*`).
- Note how styling works (Tailwind, CSS modules, styled-components, cva).
  This tells the audit how to resolve values.
- Check whether the repo ships several styles or themes of the same component
  (for example `style-*.css`, `themes/`, per-brand folders). If it does, match
  the one the Figma file draws (often in component names, like "Button - Nova")
  and say which you chose. Pairing a different style reports style differences
  as drift.
- Prefer token sources that hold one theme. Point `tokens.paths` at a single
  file when a folder mixes the base theme with alternative themes.

## 5. Propose a scope

Propose **4 to 6 core components** that exist on both sides. Prefer the most
reused: Button, Input, Card, Badge/Pill, Dialog/Modal, Select. Show a table of
component, Figma node ID, code path(s) and match confidence. List the
components found on only one side separately; they are a finding in themselves.

Also propose `tokens.paths` (only the folders or files holding token CSS) and
any `tokens.nameMap` or `tokens.stripPrefixes` entries needed where Figma and
code names differ (for example `brand/orange` to `--brand-orange`). Map only
names you have actually seen in Figma.

Ask the user to confirm or edit. Then write `components`, `tokens.paths`,
`tokens.nameMap` and `tokens.stripPrefixes` into `targets/<name>.json`.

## 6. Finish

Tell the user the target is ready and how to audit it: "drift audit <name>"
(`/drift-audit <name>` in Claude Code).
