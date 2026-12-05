// Regressioni del rilevamento automatico del badge.
//
// Il badge deve comparire senza aprire il pannello e senza cliccare: badge()
// del host e' sincrona, quindi il plugin riempie la cache fuori dal ciclo di
// vita del pannello e chiede al host un render (`host.requestRender`) quando il
// valore mostrato cambia. Questi test pinnano:
//   - i tre stati distinti (assente / presente senza change / N change);
//   - nessun I/O sincrono dentro badge();
//   - una sola lettura per workspace per finestra TTL (niente polling);
//   - invalidazione workspace.files a pannello chiuso, senza duplicati quando
//     il pannello e' montato;
//   - cambio workspace e cambio macchina con cache separate;
//   - chiusura del pannello che non fa sparire il conteggio.
//
// Esecuzione: node --test test/badge-detection.js
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

// Lo stub DOM va installato PRIMA dell'import del plugin (la classe estende
// HTMLElement al momento dell'import).
const { createDomStub } = await import("./dom-stub.js");
const { document: stubDocument, HTMLElement: stubHTMLElement } = createDomStub();
globalThis.document = stubDocument;
globalThis.HTMLElement = stubHTMLElement;
globalThis.customElements = (() => {
  const map = new Map();
  return {
    define: (tag, cls) => { map.set(tag, cls); return cls; },
    get: (tag) => map.has(tag) ? map.get(tag) : undefined,
  };
})();

const root = fileURLToPath(new URL("..", import.meta.url));
const fix = (name) => join(root, "fixtures", name);

const plugin = await import("../src/pi-web-plugin.js");
const { OpenspecPanelElement, getOpenSpecBadge } = plugin;
const { createFsFromDir, createMockFs, createContext, settle, tick } = await import("./fs-mock.js");

const activate = plugin.default.activate;

// ── helper ───────────────────────────────────────────────────────────────
// Context con un host che conta i render richiesti dal plugin.
function createHostContext(files, workspaceId, machineId = "local") {
  const ctx = createContext(files, workspaceId);
  if (machineId !== "local") ctx.machine = { id: machineId, label: machineId };
  const renders = { count: 0 };
  ctx.host = { requestRender: () => { renders.count++; } };
  return { ctx, renders };
}

// Registra i path elencati, per contare le letture senza guardare la cache.
function recordLists(fs) {
  const log = [];
  const original = fs.listFiles.bind(fs);
  fs.listFiles = async (path, options) => {
    log.push(String(path));
    return original(path, options);
  };
  return log;
}

async function waitFor(predicate, label, timeoutMs = 3000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await tick();
  }
  assert.fail(`timeout in attesa di: ${label}`);
}

// Ogni lettura dell'indice parte dalla sonda "openspec": e' il contatore
// affidabile dei caricamenti completi. L'elenco "openspec/changes" da solo non
// basta, perche' anche il controllo delle modifiche esterne lo legge.
const indexLoads = (log) => log.filter((p) => p === "openspec").length;

async function contribution() {
  return activate({ html: () => ({ type: "TemplateResult" }), svg: () => ({ type: "TemplateResult" }) });
}

// ──────────────────────────────────────────────────────────────────────────
describe("badge: rilevamento automatico senza pannello", () => {
  test("cache fredda: valore sincrono undefined, poi conteggio + un render richiesto", async () => {
    const fs = await createFsFromDir(fix("os-partial"));
    const log = recordLists(fs);
    const { ctx, renders } = createHostContext(fs, "badge-cold");

    const first = getOpenSpecBadge(ctx);
    assert.strictEqual(first, undefined, "alla prima valutazione la cache e' vuota");
    assert.strictEqual(typeof first?.then, "undefined", "badge() deve restare sincrona");
    assert.strictEqual(log.length, 0, "badge() non fa I/O sincrono");

    await waitFor(() => renders.count === 1, "primo render richiesto dal rilevatore");
    assert.strictEqual(getOpenSpecBadge(ctx), 1, "una change attiva -> badge 1");
    assert.ok(log.length > 0, "la cache e' stata popolata dal rilevatore");

    // Seconda valutazione: cache fresca, nessuna nuova lettura, nessun render.
    const before = log.length;
    assert.strictEqual(getOpenSpecBadge(ctx), 1);
    await settle(6);
    assert.strictEqual(log.length, before, "la cache fresca evita richieste ridondanti");
    assert.strictEqual(renders.count, 1, "nessun ciclo di render");
  });

  test("presente senza change attive -> 0 (distinto dall'assenza)", async () => {
    const fs = await createFsFromDir(fix("os-no-active"));
    const { ctx, renders } = createHostContext(fs, "badge-empty");
    assert.strictEqual(getOpenSpecBadge(ctx), undefined);
    await waitFor(() => renders.count === 1, "render richiesto quando il valore cambia");
    assert.strictEqual(getOpenSpecBadge(ctx), 0, "progetto presente, nessuna change attiva");
  });

  test("OpenSpec assente -> nessun badge e nessun render inutile", async () => {
    const fs = createMockFs({ rejectPaths: ["openspec"] });
    const log = recordLists(fs);
    const { ctx, renders } = createHostContext(fs, "badge-absent");
    assert.strictEqual(getOpenSpecBadge(ctx), undefined);
    await waitFor(() => log.includes("openspec"), "sonda di rilevamento avviata");
    await settle(6);
    assert.strictEqual(getOpenSpecBadge(ctx), undefined, "l'assenza non produce un numero");
    assert.strictEqual(renders.count, 0, "undefined -> undefined non richiede un render");
  });

  test("errore di lettura -> nessun numero (sconosciuto, non zero)", async () => {
    const fs = createMockFs({
      tree: { openspec: { type: "directory" }, "openspec/changes": { type: "directory" } },
      rejectPaths: ["openspec/changes"],
    });
    const { ctx, renders } = createHostContext(fs, "badge-error");
    assert.strictEqual(getOpenSpecBadge(ctx), undefined);
    await settle(8);
    assert.strictEqual(getOpenSpecBadge(ctx), undefined);
    assert.strictEqual(renders.count, 0);
  });

  test("contesto incompleto (senza machine o files) non avvia letture", async () => {
    const fs = createMockFs({ tree: { openspec: { type: "directory" } } });
    const log = recordLists(fs);
    // Nessun machine/workspace: chiave anonima, non un workspace da leggere.
    assert.strictEqual(getOpenSpecBadge({ files: fs }), undefined);
    // Workspace senza files (hydration del host).
    assert.strictEqual(getOpenSpecBadge({ machine: { id: "m" }, workspace: { id: "w" } }), undefined);
    await settle(6);
    assert.deepStrictEqual(log, []);
  });

  test("host senza requestRender: il badge si popola comunque, senza errori", async () => {
    const fs = await createFsFromDir(fix("os-multi"));
    const ctx = createContext(fs, "badge-no-host"); // host: {}
    assert.strictEqual(getOpenSpecBadge(ctx), undefined);
    await waitFor(() => getOpenSpecBadge(ctx) === 3, "badge 3 anche senza requestRender");
  });

  test("una sola lettura anche se il host rivaluta badge() a raffica", async () => {
    const fs = await createFsFromDir(fix("os-partial"));
    const log = recordLists(fs);
    const { ctx } = createHostContext(fs, "badge-storm");
    for (let i = 0; i < 20; i++) getOpenSpecBadge(ctx);
    await settle(10);
    assert.strictEqual(indexLoads(log), 1, "20 valutazioni, una sola lettura dell'indice");
  });
});

// ──────────────────────────────────────────────────────────────────────────
describe("badge: invalidazione e ciclo di vita del pannello", () => {
  test("workspace.files a pannello chiuso: la cache del badge viene riletta", async () => {
    const fs = await createFsFromDir(fix("os-partial"));
    const { ctx, renders } = createHostContext(fs, "badge-invalidate-closed");
    const { contributions } = await contribution();
    const panel = contributions.workspacePanels[0];

    assert.strictEqual(getOpenSpecBadge(ctx), undefined);
    await waitFor(() => getOpenSpecBadge(ctx) === 1, "badge iniziale 1");
    await waitFor(() => renders.count === 1, "primo render richiesto");

    // L'agente crea (e archivia) change: il workspace su disco cambia e il host
    // pubblica workspace.files. os-multi ha tre change attive.
    const next = await createFsFromDir(fix("os-multi"));
    const log = recordLists(next);
    ctx.files = next;
    await panel.onInvalidate(ctx, { reason: "agent-activity", resources: ["workspace.files"] });
    await waitFor(() => getOpenSpecBadge(ctx) === 3, "il badge segue il nuovo elenco");
    await waitFor(() => renders.count === 2, "un solo render in piu'");
    assert.strictEqual(indexLoads(log), 1, "una sola rilettura dell'indice");
  });

  test("raffica di invalidazioni: la prima subito, le altre in una sola rilettura differita", async () => {
    const fs = await createFsFromDir(fix("os-partial"));
    const log = recordLists(fs);
    const { ctx } = createHostContext(fs, "badge-invalidate-burst");
    const { contributions } = await contribution();
    const panel = contributions.workspacePanels[0];

    // Raffica sincrona, come le invalidazioni emesse dal host durante
    // l'attivita' dell'agente: la prima rilegge subito, le altre si fondono.
    const calls = [];
    for (let i = 0; i < 5; i++) calls.push(panel.onInvalidate(ctx, { reason: "agent-activity", resources: ["workspace.files"] }));
    await Promise.all(calls);
    await settle(10);
    assert.strictEqual(indexLoads(log), 1, "cinque invalidazioni ravvicinate non si moltiplicano");
    assert.strictEqual(getOpenSpecBadge(ctx), 1, "il badge e' popolato a pannello chiuso");

    // La rilettura differita (FORCE_MIN_INTERVAL_MS) non va persa: una sola,
    // non cinque. Attesa reale, il limite e' di un secondo per progetto.
    await new Promise((resolve) => setTimeout(resolve, 1200));
    await settle(10);
    assert.strictEqual(indexLoads(log), 2, "una sola rilettura differita per la raffica");
  });

  test("pannello montato: invalidazione dal pannello, nessuna lettura doppia", async () => {
    const fs = await createFsFromDir(fix("os-partial"));
    const log = recordLists(fs);
    const { ctx, renders } = createHostContext(fs, "badge-mounted");
    const { contributions } = await contribution();
    const panelContribution = contributions.workspacePanels[0];

    // Il host valuta il badge, poi monta il pannello: stessa lettura.
    assert.strictEqual(getOpenSpecBadge(ctx), undefined);
    const el = new OpenspecPanelElement();
    el.isConnected = true;
    el.connectedCallback();
    el.context = ctx;
    await waitFor(() => el.state !== null, "primo render del pannello");
    assert.strictEqual(getOpenSpecBadge(ctx), 1);
    assert.strictEqual(indexLoads(log), 1, "badge e pannello condividono la lettura");

    const before = indexLoads(log);
    await panelContribution.onInvalidate(ctx, { reason: "agent-activity", resources: ["workspace.files"] });
    await waitFor(() => indexLoads(log) > before, "il pannello rilegge sull'invalidazione");
    await settle(6);
    assert.strictEqual(indexLoads(log) - before, 1, "il rilevatore non duplica la rilettura del pannello");
    assert.strictEqual(getOpenSpecBadge(ctx), 1);
    await waitFor(() => renders.count >= 1, "il badge e' stato aggiornato dal pannello");

    el.isConnected = false;
    el.disconnectedCallback();
  });

  test("chiudere il pannello non fa sparire il badge", async () => {
    const fs = await createFsFromDir(fix("os-partial"));
    const log = recordLists(fs);
    const { ctx, renders } = createHostContext(fs, "badge-unmount");

    const el = new OpenspecPanelElement();
    el.isConnected = true;
    el.connectedCallback();
    el.context = ctx;
    await waitFor(() => el.state !== null, "primo render del pannello");
    await waitFor(() => getOpenSpecBadge(ctx) === 1, "badge popolato");
    await settle(4);
    const beforeLoads = indexLoads(log);
    const beforeRenders = renders.count;
    el.isConnected = false;
    el.disconnectedCallback();

    assert.strictEqual(getOpenSpecBadge(ctx), 1, "l'indice resta la sorgente del badge");
    await settle(6);
    assert.strictEqual(indexLoads(log), beforeLoads, "nessuna rilettura dopo lo smontaggio");
    assert.strictEqual(renders.count, beforeRenders, "nessun render aggiuntivo");
  });
});

// ──────────────────────────────────────────────────────────────────────────
describe("badge: cambio workspace e cambio macchina", () => {
  test("workspace diversi hanno badge indipendenti; il ritorno usa la cache", async () => {
    const fsOne = await createFsFromDir(fix("os-partial"));
    const fsThree = await createFsFromDir(fix("os-multi"));
    const logOne = recordLists(fsOne);
    const logThree = recordLists(fsThree);
    const a = createHostContext(fsOne, "badge-ws-a");
    const b = createHostContext(fsThree, "badge-ws-b");

    assert.strictEqual(getOpenSpecBadge(a.ctx), undefined);
    await waitFor(() => getOpenSpecBadge(a.ctx) === 1, "badge del workspace A");

    assert.strictEqual(getOpenSpecBadge(b.ctx), undefined, "il workspace B non eredita la cache di A");
    await waitFor(() => getOpenSpecBadge(b.ctx) === 3, "badge del workspace B");
    await waitFor(() => b.renders.count === 1, "un render per il workspace B");
    assert.strictEqual(a.renders.count, 1, "un render per il workspace A");

    const beforeOne = indexLoads(logOne);
    assert.strictEqual(getOpenSpecBadge(a.ctx), 1, "ritorno ad A: valore dalla cache");
    await settle(6);
    assert.strictEqual(indexLoads(logOne), beforeOne, "nessuna rilettura tornando su un workspace fresco");
    assert.strictEqual(a.renders.count, 1, "il valore non e' cambiato: nessun render");
    assert.ok(logThree.length > 0);
  });

  test("stesso workspace.id su un'altra macchina: cache e badge separati", async () => {
    const fsLocal = await createFsFromDir(fix("os-partial"));
    const fsRemote = await createFsFromDir(fix("os-multi"));
    const local = createHostContext(fsLocal, "badge-shared-id", "local");
    const remote = createHostContext(fsRemote, "badge-shared-id", "remote-a");

    assert.strictEqual(getOpenSpecBadge(local.ctx), undefined);
    await waitFor(() => getOpenSpecBadge(local.ctx) === 1, "badge sulla macchina locale");
    assert.strictEqual(getOpenSpecBadge(remote.ctx), undefined, "la macchina remota non legge la cache locale");
    await waitFor(() => getOpenSpecBadge(remote.ctx) === 3, "badge sulla macchina remota");
    assert.strictEqual(getOpenSpecBadge(local.ctx), 1);
  });
});
