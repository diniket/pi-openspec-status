# PUCP integration and rollback — v0.2.2 (badge auto-detection)

Current production: module `2bf86526…`, PUCP release
**`1796471935-ed0ed19051-1c916cd97cff`** (deployed 2026-12-05 from `fix/badge-autodetect`).
That build ran in production under package version `0.2.1`; it is released to npm as **0.2.2**
(same module, same four-file allowlist).

Only `pi-hub` is enabled for `openspec-status-web`. Source commit, package/module/npm hashes and the
rollback baseline are pinned in `configs/openspec-status-web/PROVENANCE.json`
(`pi-unified-control-plane`). Four-file tarballs (`LICENSE`, `README.md`, `dist/pi-web-plugin.js`,
`package.json`) are retained with extracted payloads matching them byte for byte. No `node_modules`,
sessions, credentials or temporary data are packaged.

Existing PUCP engine owns per-host flock, composed-payload/spec hashes, immutable directories,
atomic `current`, manifest/integrity checking, foreign-link refusal, automatic failed-apply rollback
and explicit rollback. No parallel installer, service, transport or link switcher was introduced.

## Current deployment

- Candidate: tarball `pi-openspec-status-web-0.2.1-badge-autodetect.tgz`, SHA256
  `6fd4d7604c7288ce297978d6e9a388411558d45011b6fc94501cfb0d3429f463`, module
  `2bf865262001103969f7b01fe9e4986f85ecb223f980a5ce0b08d4b55b2fb6c0`, source `8728875`
  (`fix/badge-autodetect`). Deployed while the package version still read `0.2.1`; the npm
  release of the same module is `0.2.2`.
- Rollback payload = the build previously in production: source `b2be1e6`, tarball
  `pi-openspec-status-web-0.2.1.tgz` SHA256 `59860c07…`, module `7576a057…`. Its tarball was copied
  byte-identical into `artifacts/rollback/`; the older `artifacts/candidate/pi-openspec-status-web-0.2.1.tgz`
  is left untouched as historical evidence, and the new tarball has a distinct name.
- `pucp check pi-hub --bundle openspec-status-web` → `ALLINEATO`
  (`release=1796471935-ed0ed19051-1c916cd97cff`); served module with the advertised `?v=` revision
  hashes to `2bf86526…`; the plain URL without `?v=` can still answer from the server's in-memory
  artifact cache until the revision changes — a known testing artefact, not drift.
- Rollback (real, tested release still on disk):

```
./bin/pucp rollback pi-hub --bundle openspec-status-web --to 1796285932-0895113474-16e60fbf3683
```

That restores module `7576a057…` (the 0.2.1 without badge auto-detection). The release directory was
verified byte-identical before and after this deployment; no release was removed or rewritten.

Production verification after apply: in a throwaway headless profile, a project with 0 active changes
showed badge `0`, a project with 9 showed `9`, the OpenSpec panel was never mounted and no prompt,
message or session-mutating request was issued. Only a browser reload is needed to pick up the new
revision; the Pi Web server and session daemon were **not** restarted.

## History

- v0.2.0 (source `b7d92d7`): releases `1794517603-…` (baseline, ownership adoption), `1794517701-…`
  (normal apply), `1794517730-…` (final reapply after a verified real rollback).
- v0.2.1 (source `b2be1e6`): release `1796285932-…`, published to npm by the operator.
- badge auto-detection (source `8728875`, `845b2b3`): release `1796471935-…` (current), released
  to npm as `0.2.2`.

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
