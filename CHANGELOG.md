# Changelog

## 0.2.1 — review hardening (unreleased to npm)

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
