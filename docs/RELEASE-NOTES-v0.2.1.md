# v0.2.1 — review hardening

Patch release on the 0.2.x line. It ports the fixes found by an independent review of the
0.1.0 branch and keeps every 0.2.0 feature: archive browsing, loaded-name search,
task/artifact filters and deterministic sorting, cooperative batch diagnostics, request
timeouts and bounded concurrency, and focus/scroll preservation.

## Fixed

- **Response ordering**: initial loads and forced reloads share one sequence, so an obsolete
  initial index response can no longer overwrite newer data (previously 100% → 0% task
  counts with no further file change).
- **Same-workspace context replacement**: a reload still in flight now refreshes index,
  open detail and document together instead of leaving an old document under fresh counts.
- **Retries after degraded reads**: a probe that succeeds but is followed by a failed index
  read is retried even when file metadata is unchanged; repeated incomplete reads back off
  to 2, 4 and then 8 intervals, while manual refresh and new file changes stay immediate.
  The stamp distinguishes `Data read incomplete` from `Update check failed`.
- **Unknown vs absent**: an incomplete empty spec listing stays `unknown` in the index as
  well as the detail, and unknown document tabs show `?` instead of a tooltip claiming
  `absent`.
- **Symlink specs**: `spec.md` entries reported as `symlink` are listed and read through the
  host API; containment remains the host's responsibility.
- **Stable spec selection**: `os-spec` stores the workspace-relative path (legacy numeric
  bookmarks migrate automatically), and a failed detail/specs listing no longer rewrites it
  to the first file.
- **Remount**: reconnecting the same element resumes a detail/document invalidated at
  disconnect instead of staying on `Loading…`.
- **Focus stability**: late structural results update only the validity badge and notes, so
  tabs, document nodes and keyboard focus survive.
- **Structural checks** aligned with the OpenSpec 1.17.0 reader: nameless requirements are
  invalid, text under a subheading cannot supply a missing normative body, the
  `Requirement:` prefix is case-insensitive, ATX closing markers are stripped, any level-4
  heading counts as a scenario, and fenced example operations do not force `unverified`.
- **Inline backticks**: a line such as `` ```npm test``` `` no longer opens a code fence that
  silently hid pending tasks or real delta headers.

## Verification

- 201 Node tests pass, including 23 new review regressions that fail on the unpatched
  source; `dist/` is byte-identical to `src/`.
- Real Pi Web 1.202611.2 catalog/loader contract; OpenSpec CLI 1.17.0 comparison; npm package
  allowlist unchanged (LICENSE, README.md, package.json, dist/pi-web-plugin.js).
- Deployed on pi-hub through the PUCP release bundle as
  `1796285932-0895113474-16e60fbf3683`; served module bytes match the package, with 0.2.0
  retained as the rollback baseline.

## Scope

Still a read-only local panel: no workspace writes, no CLI execution. The structural check is
not `openspec validate`. Proposal presence and the textual `Why`/`What Changes` checks remain
additional panel rules searched on raw text, not the CLI's fence-aware proposal parser.
