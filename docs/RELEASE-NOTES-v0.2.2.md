# v0.2.2 — badge auto-detection

The OpenSpec tab now shows its count without ever opening the panel.

## Fixed

- The badge was only populated by the panel's own mount: a fresh session, a workspace or machine
  switch, and a `workspace.files` invalidation with the panel closed all left it empty until the
  user clicked **OpenSpec** once.
- `getOpenSpecBadge()` stays synchronous and I/O-free: it reads the per-workspace index cache and,
  when that entry is cold or expired, schedules one background detection instead of returning
  nothing.
- Detection runs at most once per workspace per 30-second window and asks the host for a workspace
  render (`host.requestRender()`) only when the displayed value changes — no polling, no file
  watcher.
- `onInvalidate` refreshes the cached index even when no panel is mounted, so invalidations update
  the badge with the panel closed; bursts collapse into one deferred read.
- `0` is shown for a project with no active change, no badge for a workspace without an
  `openspec/` project, and an unreadable project is no longer indistinguishable from a cold cache.
- Leaving a workspace closes its runtime but keeps the index cache, which is the badge's data
  source; detail, document and validation caches are still dropped.

## Packaging note

Badge auto-detection first ran in production under package version `0.2.1`, which had already been
published to npm without it. `0.2.2` carries the identical `dist/pi-web-plugin.js`
(SHA256 `2bf86526…`) and differs only in `package.json`.

## Verification

- 214 Node tests pass, including 13 badge regressions (11 of them fail on the previous source);
  `dist/` is byte-identical to `src/`.
- Real Pi Web 1.202611.7 catalog/loader contract; four-file npm allowlist unchanged
  (`LICENSE`, `README.md`, `package.json`, `dist/pi-web-plugin.js`).
- Production check in a throwaway headless profile: project with 0 active changes → badge `0`,
  project with 9 → badge `9`, OpenSpec panel never mounted, no session-mutating request.
- Deployed on pi-hub through the PUCP bundle as `1796472782-b6cc9ff329-a9823b0d1f2f`
  (rollback: `1796471935-ed0ed19051-1c916cd97cff`).
- npm: `pi-openspec-status-web@0.2.2` is `latest`; the downloaded registry tarball SHA256
  `ad6193fe…` equals the deployed candidate and its module equals the served production bytes.

## Scope

Still read-only and browser-only: no workspace writes, no CLI execution, no runtime dependencies.
The structural check remains a local subset, not `openspec validate`.
