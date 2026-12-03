// Synthetic regressions for the read-only review: no workspace writes or CLI dependency.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDomStub } from './dom-stub.js';
import { createContext, settle } from './fs-mock.js';
Object.assign(globalThis, createDomStub());
const {
  OpenspecPanelElement, loadOpenSpecState, loadChangeDetail,
  parseTaskItems, inspectChangeValidity,
} = await import('../src/pi-web-plugin.js');

const PROPOSAL = '## Why\nThis change is needed to improve the existing system safely.\n## What Changes\n- Update behavior.\n';
const SPEC = '## ADDED Requirements\n### Requirement: Example\nThe system SHALL do X.\n#### Scenario: Example\n- WHEN X\n- THEN Y\n';
const BASE = 'openspec/changes/x';
let workspace = 0;
function deferred() {
  let resolve;
  const promise = new Promise(r => { resolve = r; });
  return { promise, resolve };
}
function memoryFs(initial = {}) {
  const contents = new Map(Object.entries(initial));
  const types = new Map();
  const dirs = new Set(['openspec', 'openspec/changes']);
  const reads = [];
  let version = 1;
  const addParents = path => {
    const parts = path.split('/');
    while (parts.length > 1) { parts.pop(); dirs.add(parts.join('/')); }
  };
  for (const path of contents.keys()) addParents(path);
  return {
    contents, dirs, types, reads,
    set(path, text) { contents.set(path, text); addParents(path); version++; },
    async listFiles(path) {
      path = path.replace(/\/$/, '');
      if (!dirs.has(path)) throw Error('Missing directory: ' + path);
      const entries = [];
      for (const p of [...dirs, ...contents.keys()]) {
        if (!p.startsWith(path + '/') || p.slice(path.length + 1).includes('/')) continue;
        entries.push({ name: p.slice(path.length + 1), type: types.get(p) ?? (dirs.has(p) ? 'directory' : 'file'), size: contents.get(p)?.length ?? 0, modifiedAt: version });
      }
      entries.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
      return { entries, truncated: false };
    },
    async readFile(path) {
      reads.push(path);
      if (!contents.has(path)) throw Error('Missing file: ' + path);
      return { content: contents.get(path), binary: false, truncated: false };
    },
  };
}
function nav(initial = {}) {
  return { query: { ...initial }, set(key, value) {
    if (value == null) delete this.query[key];
    else this.query[key] = String(value);
  } };
}
async function mount(t, fs, navigation = nav()) {
  const ctx = { ...createContext(fs, `review-fix-${++workspace}`), navigation };
  const el = new OpenspecPanelElement();
  el.isConnected = true;
  el.connectedCallback();
  t.after(() => { el.isConnected = false; el.disconnectedCallback(); });
  el.context = ctx;
  await settle();
  return { el, ctx, root: el.shadowRoot };
}
function inspect(content) {
  return inspectChangeValidity({ proposalText: PROPOSAL, hasProposal: true, hasSpecs: true, specFiles: [{ path: 'cap/spec.md', content }] });
}

test('an obsolete initial index response cannot replace a completed refresh', async t => {
  const fs = memoryFs({ [`${BASE}/tasks.md`]: '## Tasks\n- [ ] Old' });
  const original = fs.readFile.bind(fs), slow = deferred();
  let first = true;
  fs.readFile = path => {
    if (first && path.endsWith('tasks.md')) { first = false; return slow.promise; }
    return original(path);
  };
  const { el, root } = await mount(t, fs);
  t.after(() => slow.resolve({ content: '## Tasks\n- [ ] Old' }));
  fs.set(`${BASE}/tasks.md`, '## Tasks\n- [x] New');
  el._manualRefresh(); await settle();
  assert.match(root.querySelector('.tasks').textContent, /1 \/ 1/);
  slow.resolve({ content: '## Tasks\n- [ ] Old' }); await settle();
  assert.match(root.querySelector('.tasks').textContent, /1 \/ 1/);
  await el._checkExternalChanges(); await settle();
  assert.match(root.querySelector('.tasks').textContent, /1 \/ 1/);
});

test('same-workspace context replacement during refresh also refreshes the open document', async t => {
  const fs = memoryFs({ [`${BASE}/proposal.md`]: '# Old', [`${BASE}/tasks.md`]: '## Tasks\n- [ ] One' });
  const { el, ctx, root } = await mount(t, fs);
  el._openChange('x'); await settle();
  const original = fs.listFiles.bind(fs), slow = deferred();
  let hold = true;
  fs.listFiles = async path => {
    if (hold && path === 'openspec') { hold = false; await slow.promise; }
    return original(path);
  };
  t.after(() => slow.resolve());
  fs.set(`${BASE}/proposal.md`, '# New');
  fs.set(`${BASE}/tasks.md`, '## Tasks\n- [x] One');
  el._manualRefresh(); await settle();
  el.context = { ...ctx };
  slow.resolve(); await settle();
  assert.match(root.querySelector('.tasks').textContent, /1 \/ 1/);
  assert.equal(root.querySelector('.os-doc').textContent, 'New');
  assert.equal(root.querySelector('#openspec-refresh').disabled, false);
});

test('a temporary root error during automatic reload is retried even with unchanged metadata', async t => {
  const fs = memoryFs({ [`${BASE}/tasks.md`]: '## Tasks\n- [ ] One' });
  const { el } = await mount(t, fs);
  const original = fs.listFiles.bind(fs);
  let fail = true;
  fs.listFiles = path => {
    if (fail && path === 'openspec') { fail = false; throw Error('Transient read error'); }
    return original(path);
  };
  fs.set(`${BASE}/tasks.md`, '## Tasks\n- [x] One');
  await el._checkExternalChanges(); await settle();
  assert.notEqual(el.state.kind, 'ready');
  await el._checkExternalChanges(); await settle();
  assert.equal(el.state.kind, 'ready');
  assert.equal(el.state.changes[0].tasks.completed, 1);
});

test('a temporary task read failure is retried without another file modification', async t => {
  const fs = memoryFs({ [`${BASE}/tasks.md`]: '## Tasks\n- [ ] One' });
  const { el } = await mount(t, fs);
  const original = fs.readFile.bind(fs);
  let fail = true;
  fs.readFile = path => {
    if (fail && path.endsWith('tasks.md')) { fail = false; throw Error('Transient read error'); }
    return original(path);
  };
  fs.set(`${BASE}/tasks.md`, '## Tasks\n- [x] One');
  await el._checkExternalChanges(); await settle();
  assert.equal(el.state.changes[0].tasks.known, false);
  await el._checkExternalChanges(); await settle();
  assert.equal(el.state.changes[0].tasks.completed, 1);
});

test('persistent read errors back off but manual refresh and file edits bypass the delay', async t => {
  const fs = memoryFs({ [`${BASE}/tasks.md`]: '## Tasks\n- [ ] One' });
  const original = fs.readFile.bind(fs);
  let attempts = 0, fail = true;
  fs.readFile = path => {
    if (path.endsWith('tasks.md')) { attempts++; if (fail) throw Error('Unreadable'); }
    return original(path);
  };
  const { el, root } = await mount(t, fs);
  assert.equal(attempts, 1);
  assert.equal(root.querySelector('#openspec-stamp').textContent, 'Data read incomplete');
  await el._checkExternalChanges(); await settle(); // first retry: next interval
  assert.equal(attempts, 2);
  await el._checkExternalChanges(); await settle(); // unchanged, back off
  assert.equal(attempts, 2);
  await el._checkExternalChanges(); await settle();
  assert.equal(attempts, 3);
  el._manualRefresh(); await settle();
  assert.equal(attempts, 4, 'manual refresh bypasses backoff');
  fs.set(`${BASE}/tasks.md`, '## Tasks\n- [x] One'); fail = false;
  await el._checkExternalChanges(); await settle();
  assert.equal(attempts, 5, 'changed fingerprint bypasses backoff');
  assert.equal(el.state.changes[0].tasks.completed, 1);
  assert.notEqual(root.querySelector('#openspec-stamp').textContent, 'Data read incomplete');
  await el._checkExternalChanges(); await settle();
  assert.equal(attempts, 5, 'successful recovery clears retry state');
});

test('the capped polling set is exactly the capped displayed set', async t => {
  const fs = memoryFs();
  for (let i = 1; i <= 21; i++) fs.set(`openspec/changes/a${String(i).padStart(2, '0')}/tasks.md`, '## Work\n- [ ] One');
  for (let i = 1; i <= 20; i++) fs.set(`openspec/changes/Z${String(i).padStart(2, '0')}/tasks.md`, '## Work\n- [ ] One');
  const { el } = await mount(t, fs);
  for (const change of el.state.changes) assert.ok(el.fingerprint.includes(`${change.name}|`), change.name + ' must be probed');
});

test('an incomplete empty specs listing is unknown in both index and detail', async () => {
  const fs = memoryFs(); fs.dirs.add(BASE); fs.dirs.add(`${BASE}/specs`);
  const original = fs.listFiles.bind(fs);
  fs.listFiles = async path => ({ ...await original(path), truncated: path.replace(/\/$/, '') === `${BASE}/specs` });
  const ctx = createContext(fs, `review-fix-${++workspace}`);
  assert.equal((await loadOpenSpecState(ctx)).state.changes[0].artifacts.specs, 'unknown');
  assert.equal((await loadChangeDetail(ctx, 'x')).artifacts.specs, 'unknown');
});

test('unknown document tabs never claim that the document is absent', async t => {
  const fs = memoryFs({ [`${BASE}/proposal.md`]: PROPOSAL });
  const original = fs.listFiles.bind(fs);
  fs.listFiles = async path => ({ ...await original(path), truncated: path.replace(/\/$/, '') === BASE });
  const { el, root } = await mount(t, fs); el._openChange('x'); await settle();
  const mark = root.querySelector('#openspec-tab-design .os-tab-state');
  assert.equal(mark.textContent, '?');
  assert.notEqual(mark.title, 'absent');
});

test('a symlink spec is listed and read through the host file API', async t => {
  const path = `${BASE}/specs/cap/spec.md`;
  const fs = memoryFs({ [`${BASE}/proposal.md`]: PROPOSAL, [path]: SPEC });
  fs.types.set(path, 'symlink');
  const { el, ctx, root } = await mount(t, fs);
  assert.equal((await loadChangeDetail(ctx, 'x')).specs.files[0]?.path, path);
  el._openChange('x'); await settle(); el._openTab('specs'); await settle();
  assert.ok(root.querySelector('.os-doc'));
  assert.ok(fs.reads.includes(path));
});

test('spec selection follows its path when an earlier capability is inserted', async t => {
  const fs = memoryFs({ [`${BASE}/proposal.md`]: PROPOSAL, [`${BASE}/specs/beta/spec.md`]: '# BETA', [`${BASE}/specs/gamma/spec.md`]: '# GAMMA' });
  const navigation = nav();
  const { el, root } = await mount(t, fs, navigation);
  el._openChange('x'); await settle(); el._openTab('specs'); await settle();
  root.querySelectorAll('.os-spec')[1].fire('click'); await settle();
  fs.set(`${BASE}/specs/alpha/spec.md`, '# ALPHA');
  el._manualRefresh(); await settle();
  assert.equal(root.querySelector('.os-doc').textContent, 'GAMMA');
  assert.equal(navigation.query['os-spec'], `${BASE}/specs/gamma/spec.md`);
});

test('path bookmarks survive remount, and numeric bookmarks remain compatible', async t => {
  const fs = memoryFs({ [`${BASE}/proposal.md`]: PROPOSAL, [`${BASE}/specs/beta/spec.md`]: '# BETA', [`${BASE}/specs/gamma/spec.md`]: '# GAMMA' });
  for (const saved of ['1', `${BASE}/specs/gamma/spec.md`]) {
    const navigation = nav({ 'os-change': 'x', 'os-tab': 'specs', 'os-spec': saved });
    const { root } = await mount(t, fs, navigation);
    assert.equal(root.querySelector('.os-doc').textContent, 'GAMMA');
    assert.equal(navigation.query['os-spec'], `${BASE}/specs/gamma/spec.md`);
  }
});

test('a missing bookmarked spec falls back to a real file, never to an arbitrary path', async t => {
  const fs = memoryFs({ [`${BASE}/proposal.md`]: PROPOSAL, [`${BASE}/specs/beta/spec.md`]: '# BETA' });
  const navigation = nav({ 'os-change': 'x', 'os-tab': 'specs', 'os-spec': '../../private.md' });
  const { root } = await mount(t, fs, navigation);
  assert.equal(root.querySelector('.os-doc').textContent, 'BETA');
  assert.equal(navigation.query['os-spec'], `${BASE}/specs/beta/spec.md`);
  assert.ok(!fs.reads.includes('../../private.md'));
});

test('a failed detail or specs listing does not erase the selected spec path', async t => {
  for (const failedPath of [BASE, `${BASE}/specs`]) {
    const path = `${BASE}/specs/gamma/spec.md`;
    const fs = memoryFs({ [`${BASE}/proposal.md`]: PROPOSAL, [`${BASE}/specs/beta/spec.md`]: '# BETA', [path]: '# GAMMA' });
    const navigation = nav({ 'os-change': 'x', 'os-tab': 'specs', 'os-spec': path });
    const { el, root } = await mount(t, fs, navigation);
    const original = fs.listFiles.bind(fs);
    let fail = true;
    fs.listFiles = p => {
      if (fail && p.replace(/\/$/, '') === failedPath) throw Error('Temporary error');
      return original(p);
    };
    el._manualRefresh(); await settle();
    assert.equal(navigation.query['os-spec'], path, failedPath);
    fail = false; el._manualRefresh(); await settle();
    assert.equal(root.querySelector('.os-doc').textContent, 'GAMMA');
    assert.equal(navigation.query['os-spec'], path);
  }
});

test('reconnecting the same element resumes a document invalidated on disconnect', async t => {
  const fs = memoryFs({ [`${BASE}/proposal.md`]: '# Finished' });
  const original = fs.readFile.bind(fs), slow = deferred();
  let hold = true;
  fs.readFile = path => hold && path.endsWith('proposal.md') ? slow.promise : original(path);
  const { el, root } = await mount(t, fs); el._openChange('x'); await settle();
  assert.match(root.querySelector('#openspec-tabpanel').textContent, /Loading/);
  el.isConnected = false; el.disconnectedCallback();
  hold = false; slow.resolve({ content: '# Finished' }); await settle();
  el.isConnected = true; el.connectedCallback(); await settle();
  assert.equal(root.querySelector('.os-doc')?.textContent, 'Finished');
});

test('late validity results preserve the focused tab and the document nodes', async t => {
  const fs = memoryFs({ [`${BASE}/proposal.md`]: PROPOSAL, [`${BASE}/tasks.md`]: '## Tasks\n- [ ] One', [`${BASE}/specs/cap/spec.md`]: SPEC });
  const original = fs.readFile.bind(fs), slow = deferred();
  fs.readFile = path => path.endsWith('/spec.md') ? slow.promise : original(path);
  const { el, root } = await mount(t, fs); el._openChange('x'); await settle();
  el._openTab('tasks', { focus: true }); await settle();
  const tab = root.querySelector('#openspec-tab-tasks'), panel = root.querySelector('#openspec-tabpanel');
  assert.equal(tab._focused, true);
  slow.resolve({ content: SPEC }); await settle();
  assert.equal(root.querySelector('#openspec-tab-tasks'), tab);
  assert.equal(root.querySelector('#openspec-tabpanel'), panel);
  assert.equal(root.querySelector('.os-validity').textContent, 'structure ok');
});

test('a nameless requirement cannot certify structure', () => {
  assert.equal(inspect(SPEC.replace('Requirement: Example', 'Requirement:')).state, 'invalid');
});

test('a subheading cannot supply the missing normative body of a requirement', () => {
  assert.equal(inspect(SPEC.replace('The system SHALL do X.', '##### Notes\nThe system SHALL do X.')).state, 'invalid');
});

test('inline triple backticks do not swallow pending tasks', () => {
  const groups = parseTaskItems('## Tasks\n- [x] First\n```npm test```\n- [ ] Second');
  assert.equal(groups[0].total, 2);
  assert.equal(groups[0].completed, 1);
});

test('inline triple backticks do not hide real delta headers', () => {
  assert.equal(inspect('```npm test```\n' + SPEC).state, 'valid');
});

test('requirement headers are case-insensitive', () => {
  assert.equal(inspect(SPEC.replace('Requirement: Example', 'requirement: Example')).state, 'valid');
});

test('ATX closing markers do not change delta or requirement headings', () => {
  assert.equal(inspect(SPEC.replace('## ADDED Requirements', '## ADDED Requirements ##').replace('Requirement: Example', 'Requirement: Example ###')).state, 'valid');
});

test('level-four scenario headings follow the CLI reader, including nonstandard labels', () => {
  assert.equal(inspect(SPEC.replace('#### Scenario: Example', '#### Example outcome')).state, 'valid');
});

test('fenced REMOVED examples do not disable otherwise complete structural checks', () => {
  assert.equal(inspect(SPEC + '\n```md\n## REMOVED Requirements\n```').state, 'valid');
  assert.equal(inspect(SPEC + '\n## REMOVED Requirements\n### Requirement: Old').state, 'unverified');
});
