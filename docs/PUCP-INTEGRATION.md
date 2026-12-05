# PUCP integration and rollback — deployed v0.2.2 (badge auto-detection)

Current production: package **0.2.2**, module `2bf86526…`, PUCP release
**`1796472782-b6cc9ff329-a9823b0d1f2f`** (applied 2026-12-05 from `main` `12a3cbe`).
The badge build first ran in production under package version `0.2.1` (release `1796471935-…`);
`0.2.2` is the npm release of the same module.

Only `pi-hub` is enabled for `openspec-status-web`. Source commit, package/module/npm hashes and the
rollback baseline are pinned in `configs/openspec-status-web/PROVENANCE.json`
(`pi-unified-control-plane`). Four-file tarballs (`LICENSE`, `README.md`, `dist/pi-web-plugin.js`,
`package.json`) are retained with extracted payloads matching them byte for byte. No `node_modules`,
sessions, credentials or temporary data are packaged.

Existing PUCP engine owns per-host flock, composed-payload/spec hashes, immutable directories,
atomic `current`, manifest/integrity checking, foreign-link refusal, automatic failed-apply rollback
and explicit rollback. No parallel installer, service, transport or link switcher was introduced.

## Current deployment

- Candidate: tarball `pi-openspec-status-web-0.2.2.tgz`, SHA256
  `ad6193fe3517e6aa13151bffda13524b7bfcf0a007c3f06ae6aa243e90650ac8`, module
  `2bf865262001103969f7b01fe9e4986f85ecb223f980a5ce0b08d4b55b2fb6c0`, source `12a3cbe`.
  Only `package.json` changed relative to the previously deployed build; the module is identical.
- Rollback payload = the previous production build: source `8728875`, tarball
  `pi-openspec-status-web-0.2.1-badge-autodetect.tgz` SHA256 `6fd4d760…`, module `2bf86526…`,
  release `1796471935-…`. Older tarballs stay in `artifacts/` as historical evidence.
- `pucp check pi-hub --bundle openspec-status-web` → `ALLINEATO`
  (`release=1796472782-b6cc9ff329-a9823b0d1f2f`); served module with the advertised `?v=` revision
  hashes to `2bf86526…`; the plain URL without `?v=` can still answer from the server's in-memory
  artifact cache until the revision changes — a known testing artefact, not drift.
- Rollback (real release still on disk):

```
./bin/pucp rollback pi-hub --bundle openspec-status-web --to 1796471935-ed0ed19051-1c916cd97cff
```

That restores the same module with package version `0.2.1`. A rollback to the pre-badge build is
still possible with `--to 1796285932-0895113474-16e60fbf3683` (module `7576a057…`). Note that the
0.2.0 release `1794517730-…` was pruned by PUCP retention during this apply, so older documents
pointing there are stale.

Production verification after apply: in a throwaway headless profile, a project with 0 active changes
showed badge `0`, a project with 9 showed `9`, the OpenSpec panel was never mounted and no prompt,
message or session-mutating request was issued. Only a browser reload is needed to pick up the new
revision; the Pi Web server and session daemon were **not** restarted.

## History

- v0.2.0 (source `b7d92d7`): releases `1794517603-…` (baseline, ownership adoption), `1794517701-…`
  (normal apply), `1794517730-…` (final reapply; pruned by retention on 2026-12-05).
- v0.2.1 (source `b2be1e6`): release `1796285932-…`, published to npm by the operator.
- badge auto-detection (source `8728875`, `845b2b3`): release `1796471935-…` under version `0.2.1`.
- v0.2.2 (source `12a3cbe`): release `1796472782-…` (current), same module as the badge build.

Offline verification at this deployment: 214 plugin tests (13 new badge regressions, 11 of them fail
on the previous source), PUCP `119` engine tests plus the 2 bundle tests (every archive/payload byte,
inventory scope, apply/check/rollback, unrelated-plugin and foreign-link safety). Release bundles do
NOT implement the delegated-M5 anti-downgrade/expect-sha gates; do not claim unsupported enforcement.
Committed pinned provenance and explicit user GO are the release gates.

## Publication and retention

Remote tag push is blocked by Guardian's unsupported tag-ref policy; npm needs human authentication.
Neither was part of the badge deploy: it ran under version `0.2.1`, so the npm `0.2.1` tarball must
not be assumed to contain the fix. The same module is released as **0.2.2**.
Keep branches, worktrees, package evidence and all release directories: the previous production
build is the rollback baseline.
