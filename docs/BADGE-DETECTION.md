# Workspace tab badge — automatic detection

Developed on `fix/badge-autodetect` (fix `6b8fcc8`, evidence `8728875`, measurements `845b2b3`) and
deployed on `pi-hub` as PUCP release `1796471935-ed0ed19051-1c916cd97cff`. That deployment ran under
package version `0.2.1`, so the npm `0.2.1` tarball never contained this fix: the same module is
released as **0.2.2**. Previous production module `7576a057…` is kept as the verified rollback
release `1796285932-0895113474-16e60fbf3683`.

## The defect

`badge(context)` is a synchronous callback the host uses to draw the count next to the **OpenSpec**
tab, which is visible while the panel itself is closed. The plugin only read a per-workspace cache
that was populated by the *panel* (`connectedCallback` → `loadOpenSpecState`), and
`onInvalidate` only refreshed mounted panels. Consequences:

- a fresh session showed no badge until the user clicked **OpenSpec** once;
- switching workspace or machine showed no badge for the new workspace until the same click;
- a `workspace.files` invalidation with the panel closed changed nothing;
- "no OpenSpec project" and "OpenSpec project with no active change" were indistinguishable (both
  empty), and an unreadable project looked the same as a cold cache.

## Host contract (verified, not assumed)

Installed `@jmfederico/pi-web@1.202611.7`, `dist/plugin-api.d.ts`:

```ts
badge?: (context: WorkspacePanelContextV5) => string | number | TemplateResult | undefined;
invalidationResources?: readonly WorkspaceResource[];               // only "workspace.files"
onInvalidate?: (context: WorkspacePanelContextV5, invalidation?: WorkspaceInvalidation) => void | Promise<void>;
export interface WorkspaceHost { requestRender(): void; }          // on WorkspaceContext/panel context
export type WorkspaceInvalidationReason = "manual" | "mutation" | "agent-activity";
```

Verified in the shipped client (`dist/client/assets/main-*.js`):

- `visibleWorkspacePanels()` builds the tab list and evaluates `badge?.(context)`; `renderWorkspacePanel()`
  passes that list to `<workspace-panel>`, which draws the tab badge (`renderBadge`, so `0` is
  rendered as `"0"`, `undefined` as no badge).
- `createWorkspaceHost()` returns `{ requestRender: () => this.invalidateWorkspaceSurface() }`;
  `workspaceSurfaceRevision` is part of `workspaceSurfaceInputs()`, so requesting a render
  re-evaluates `badge()` for the displayed workspace.
- `invalidateWorkspaceResources()` iterates **all** registered workspace panels and calls
  `onInvalidate` for those declaring `workspace.files` — the callback is a contribution-level hook,
  not a panel-instance hook.

No host patch, no DOM access outside the plugin's own shadow roots, no dependency.

## Implementation

One new section in `src/pi-web-plugin.js` (*Rilevamento indipendente dal pannello*), plus five small
integration points:

| Point | Change |
| --- | --- |
| `getOpenSpecBadge(context)` | reads the cache, records the displayed value, queues a detection when the entry is cold/expired; still synchronous and I/O-free |
| detector (`scheduleDetection`/`detectOpenSpec`/`publishBadge`) | runs the read outside the panel, one per workspace per TTL window, and calls `host.requestRender()` once when the displayed value changes |
| `onInvalidate` | `handleWorkspaceInvalidation`: refresh mounted panels as before; with none mounted, refresh the cache (bursts collapse into one deferred read, never lost) |
| panel `_renderState` | notifies the shared badge when it applies a state (active view only) |
| `releaseWorkspace` | closes the runtime but keeps the **index** cache — it is the badge's data source; detail/document/validation caches are still dropped |

Reused, not duplicated: `loadOpenSpecState` (cache, `ACTIVE_TTL_MS` 30 s, 16-workspace bound, in-flight
coalescing), `clearWorkspaceCaches`, the workspace runtime/scheduler, `FORCE_MIN_INTERVAL_MS`.
The detector joins the shared runtime as one extra `owner` for the duration of its read, so a panel
unmounting mid-read does not abort it and two consumers never duplicate the same read.

States and values: no `openspec/` → no badge; project without active changes → `0`; N active
changes → `N`; read error / not yet loaded → no badge (unknown is not "absent"; the panel states the
error explicitly). No render is requested unless the displayed value changes, which is what prevents
render loops.

Bounds: no timers, no polling, no watcher. At most one detector read per workspace per 30 s, skipped
while the document is hidden, started on a macrotask so `badge()` never performs I/O inside the
host's render. Maps are capped at 64 entries; deferred reads are `unref`'d timers.

## Automated regression tests

`test/badge-detection.js` (13 tests, part of `npm test`), all with a counting render host and a
per-path request recorder:

1. cold cache: synchronous `undefined`, then the count and exactly one render request;
2. project present without active changes → `0`;
3. no OpenSpec project → no badge **and** no useless render;
4. read error → no number (unknown ≠ zero);
5. incomplete context (no machine/files) → no reads at all;
6. host without `requestRender` → badge still populated, no errors;
7. 20 badge evaluations → one index read;
8. `workspace.files` with the panel closed → cache re-read, badge updated, one extra render;
9. synchronous burst of 5 invalidations → one immediate read + one deferred read, not five;
10. panel mounted → badge and panel share one read; invalidation is served by the panel, no duplicate;
11. closing the panel keeps the badge (no re-read, no extra render);
12. two workspaces keep independent badges, returning to a fresh one rides the cache;
13. same `workspace.id` on another machine → separate cache and badge.

Proof that they detect the old behaviour: the same file run against `main` (`git archive main`) fails
11 of 13 (the two that pass are the error-state and incomplete-context cases, correct on both).

## Initial latency (measured, not optimised)

The first measurement in this work quoted "7.7 s until the badge". That number was an artefact of the
test harness: it waited a fixed 5.5 s for the app and another 1.2 s before clicking. Re-measured with
`performance.now()`-style bookkeeping and a 20 ms sampling loop (sampling only in the harness):

| Segment | 0 active change | 8 active changes |
| --- | --- | --- |
| app boot (no workspace yet) → `data-pi-web-loading` removed | 184–340 ms | 184–340 ms |
| project click → **OpenSpec tab rendered** (PI WEB lifecycle) | 245 ms | 252–285 ms |
| tab rendered → **badge visible** (plugin read + one render) | 92 ms | 135–136 ms |
| whole click → badge | 337 ms | 388–441 ms |
| return to a workspace already in cache | 49 ms, 0 requests | 49 ms, 0 requests |

So the dominant term is PI WEB's own workspace surface (~250 ms after selecting a project), not the
plugin. The plugin's share is the index read the panel needs anyway: `openspec/` + `openspec/changes/`
plus per change up to three listings, six in flight (`REQUEST_LIMITS.concurrency`), ≈6 ms per change.
Production check after deployment: app ready in 321 ms; on the first selected workspace the tab strip
and badge were already there when the 150 ms sampler first looked, both with 0 and with 9 changes.

No optimisation was applied on purpose. The only real candidate would be publishing a provisional
count right after the `openspec/changes` listing (about 2 of 26 requests, ≈100 ms of ≈390 ms) at the
cost of a second badge path that could disagree with the panel's index. That is the kind of extra
divergence-prone machinery this plugin avoids; the current numbers come from concurrency and caching
that already exist, with no polling and no workaround.

## Deployment (2026-12-05)

- Source: branch `fix/badge-autodetect` (fix `6b8fcc8`, docs `8728875`, measurements `845b2b3`);
  first deployed under package version `0.2.1` (release `1796471935-…`), then shipped as `0.2.2`
  (release `1796472782-…`, same module, only `package.json` changed).
- PUCP candidate: tarball `pi-openspec-status-web-0.2.1-badge-autodetect.tgz`, SHA256
  `6fd4d7604c7288ce297978d6e9a388411558d45011b6fc94501cfb0d3429f463`, module
  `2bf865262001103969f7b01fe9e4986f85ecb223f980a5ce0b08d4b55b2fb6c0`, same four-file allowlist.
- Rollback pinned to the previously deployed build (`b2be1e6`, tarball SHA256 `59860c07…`, module
  `7576a057…`); its tarball is byte-identical, its release directory is still on disk.
- `pucp apply pi-hub --bundle openspec-status-web` → release `1796471935-ed0ed19051-1c916cd97cff`;
  `pucp check` = `ALLINEATO`; served module (with the advertised `?v=` revision) = `2bf86526…`.
  Rollback: `./bin/pucp rollback pi-hub --bundle openspec-status-web --to 1796285932-0895113474-16e60fbf3683`.
- Production verification in a throwaway headless profile, read-only: project with **0** active
  changes → badge `0`; project with **9** → badge `9`; OpenSpec panel never mounted; no prompt,
  message or session-mutating request. Browser reload is enough to pick up the new revision; the
  Pi Web server and session daemon were not restarted.
- No npm publication, no git tag, no GitHub release.

## Real-shell verification (isolated Pi Web, real Chromium)

No production service, plugin link or config was touched.

```
/tmp/openspec-badge-lab
  config.json            port 18504, allowedHosts 10.0.0.109/localhost, hostAccess restricted []
  data/plugins/          symlink -> the development checkout (dist built from this branch)
  data/projects.json     three synthetic projects (alpha: 3 changes, beta: archive only, gamma: none)
  projects/              synthetic Markdown only
node scripts/isolated-host.mjs HOST SDK /tmp/openspec-badge-lab sessiond|web   # two bg_run jobs
```

Served module: `/pi-web-plugins/openspec-status/dist/pi-web-plugin.js` SHA256
`2bf865262001103969f7b01fe9e4986f85ecb223f980a5ce0b08d4b55b2fb6c0`, byte-identical to `dist/` on this
branch. The browser was headless Chromium 158 on Cristina, driven over CDP from the CT 109
(`--remote-debugging-port=19222` + loopback-only SSH forwards `-L 19222` / `-R 18504`), because direct
LAN access to the lab port is blocked; no desktop session and no user profile was used.

Measured in two runs. Selecting the project in the navigation panel is the only input; the
**OpenSpec** panel is never clicked until the step that says so. Numbers are the fixture's own
change counts, which grew between runs (synthetic changes added by hand).

Run 1 — cold start, negative control and host invalidation (one page load, one project click):

| Step | Badge | Panel mounted | Elapsed |
| --- | --- | --- | --- |
| click project *alpha* (badge detection starts, cache cold) | `6` | 0 | 7.7 s |
| new change `iota-eight` on disk, **no** invalidation (negative control) | `6` unchanged | 0 | 10.7 s |
| Files panel → upload a file, mutation confirmed by the host (`workspace.files`, reason `mutation`) | `7` | 0 | 17.5 s |

The badge changed 4 s after the mutation and 10 s after the detector's read, i.e. **inside** the
30 s TTL and the 30 s detector window: neither a TTL refresh nor a badge-driven read could explain
it, so it is the host invalidation path. The negative control shows there is no watcher or polling.
A later attempt whose upload was refused (`400`, overwrite unchecked) produced **no** invalidation
and left the badge unchanged — no spurious refresh.

Run 2 — panel parity, other workspaces and reopen:

| Step | Badge | Panel mounted |
| --- | --- | --- |
| click project *alpha* | `7` | 0 |
| new change on disk, no invalidation | `7` unchanged | 0 |
| open **OpenSpec** | `8`, panel lists 8 change rows | 1 |
| switch to another tool | `8` | 0 |
| project *beta* (archive only, no active change) | `0` | 0 |
| project *gamma* (no `openspec/`) | no badge | 0 |
| back to *alpha* | `8` (cache) | 0 |
| full page reload, workspace restored by the host, no click | `8` | 0 |

No page exception in either run; the two console entries in run 2 are the refused upload's
`400 Bad Request`, not the plugin. The only session-related API traffic was
`GET /api/machines/local/sessions?cwd=…` (workspace listing); no prompt, message or agent run was
sent — the badge is produced by file reads only.

Lab processes (isolated web/daemon, Chromium, SSH forwards) were stopped afterwards; ports 18504 and
19222 are free and the isolated data root keeps the synthetic fixtures. `pucp check pi-hub --bundle
openspec-status-web` reports `ALLINEATO` (release `1796285932-0895113474-16e60fbf3683`) and the
production module hash is unchanged, so the deployed 0.2.1 is unaffected.

## Reproducing the browser part

```sh
# terminal 1/2 (on the CT): the isolated instance
node scripts/isolated-host.mjs /path/to/@jmfederico/pi-web /home/marco/.pi/agent/install /tmp/openspec-<root> sessiond
node scripts/isolated-host.mjs /path/to/@jmfederico/pi-web /home/marco/.pi/agent/install /tmp/openspec-<root> web
# on the browser machine: headless Chromium with CDP
chromium --headless=new --no-sandbox --window-size=1500,950 \
  --remote-debugging-port=19222 --user-data-dir=/tmp/openspec-badge-chrome about:blank
# loopback forwards from the CT
ssh -N -R 127.0.0.1:18504:127.0.0.1:18504 -L 127.0.0.1:19222:127.0.0.1:19222 <browser-host>
```

The CDP driver used here is a ~60-line Node script (global `WebSocket`, `Runtime.evaluate`,
`Input.dispatchMouseEvent`, `Page.captureScreenshot`) that walks `querySelectorAll("*")` across open
shadow roots to read `.tab-badge` next to the tab labelled `OpenSpec`. Nothing was added to the
repository for it.
