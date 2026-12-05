# Changelog

## 0.2.2 — 2026-12-05 badge auto-detection

The OpenSpec tab badge is now populated outside the panel lifecycle, so it is correct without
ever opening the panel.

- `getOpenSpecBadge()` stays synchronous and I/O-free: it reads the per-workspace index cache
  and, when that entry is cold or expired, schedules one background detection instead of
  returning an empty badge.
- Detection runs once per workspace per 30-second window while PI WEB is rendering that
  workspace, and calls `host.requestRender()` only when the displayed value changes. No
  polling, no file watcher, no extra reads while the value is known.
- `onInvalidate` now refreshes the cached index even when no panel is mounted, so a
  `workspace.files` invalidation updates the badge with the panel closed; bursts collapse into
  one deferred read.
- `0` is shown for a project with no active change, no badge for a workspace without an
  `openspec/` project, and an unreadable project is no longer indistinguishable from a cold
  cache.
- Leaving a workspace closes its runtime but keeps the index cache, which is the badge's data
  source; detail, document and validation caches are still dropped.

The build ran in production under package version `0.2.1` (PUCP release
`1796471935-ed0ed19051-1c916cd97cff`, module `2bf86526…`), so the npm `0.2.1` tarball does not
contain it: `0.2.2` is the first npm release with badge auto-detection, byte-identical module.

Published to npm on 2026-12-05 (`latest`): tarball SHA256
`ad6193fe3517e6aa13151bffda13524b7bfcf0a007c3f06ae6aa243e90650ac8`, integrity
`sha512-lJjK8o/du6a2wKlY7v1Ms4+nJV8YVkM3hZsC7DRslNaggQdYU2oTicaajc5qhiDS2BgsM3icZPOYQWGl7MmZmw==`,
registry shasum `ca44d1119223ec811d985ff972dc28870af8a3a6`. Deployed on pi-hub as PUCP release
`1796472782-b6cc9ff329-a9823b0d1f2f`.

## 0.2.1 — 2026-12-03 review hardening

Ports the independent review fixes without dropping 0.2.0 features:

- Response ordering is shared by initial loads and forced reloads; an obsolete initial index
  response can no longer replace newer data.
- A same-workspace context replacement during a reload no longer skips refreshing the open
  detail/document.
- Degraded reads are retried even when file metadata is unchanged; persistent failures back
  off (2/4/8 intervals) and manual refresh or new changes bypass the delay. The stamp now
  distinguishes `Data read incomplete` from a failed metadata probe.
- Incomplete empty spec listings stay `unknown` in the index as well as the detail, and
  unknown document tabs are labelled `?` instead of `absent`.
- Symlink spec files are read through the host API; a symlink-only spec directory no longer
  looks empty.
- Spec selection is stored by path (legacy numeric bookmarks migrate automatically) and a
  failed detail/spec listing no longer erases it.
- Reconnecting the same element resumes an invalidated detail/document.
- Late structural results update only badges/notes, preserving tab focus and document nodes.
- Structural checks: nameless requirements, bodies hidden under subheadings, case-insensitive
  `Requirement:`, ATX closing markers, level-4 scenario headings and fenced example
  operations now follow the 1.17.0 reader; inline triple backticks no longer open a fence.

## 0.2.0 — 2026-11-12

- Retains all PR #5 read-only hardening, polling and CLI-alignment fixes.
- Loaded-name search, task/artifact filters, deterministic sorting and scoped summary.
- Filterable, collapsible tasks; lazy archive browsing; cooperative batch diagnostics.
- Bounded workspace scheduling, queue-inclusive timeouts, operation deadlines and shared cancellation.
- Stable focus/caret/scroll during asynchronous refresh and bounded/coalesced polling.
- Independent follow-up: retain newly owned runtimes above 32 workspaces; recognize indented
  `skip_specs: false`; render controls after skeleton creation; archive-aware empty text.

PR #5 and #6 merged sequentially with merge commits after explicit user approval.
178 regression tests pass, plus isolated real Pi Web shell GUI and independent review.
See docs/RELEASE.md for release provenance, packaging and rollback procedure.

## 0.1.0

Existing npm release; not equivalent to the unpublished PR #5 or workspace-experience branch.
