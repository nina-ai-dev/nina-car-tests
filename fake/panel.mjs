// panel.mjs: a fake of Nina's web panel (fsttm-live internal/plugins/web), for her screens' tests. It serves her real
// screens and her plugins' real cards from their checkouts, and answers her panel's API from a state the test holds:
// no persona, no sound, no model, nothing outside this machine. A test changes her state and sends her events; it
// reads back what her screens asked her to do.
//
//   GET  /api/state          {prefs, status, choices, facts}: the fixture (fixtures/state.json) as the test left it
//   GET  /api/conversation   the conversation's events so far (turn, reply_done, explanation), oldest first
//   GET  /api/recent         the recent events (tool, persona, presence, surprises, ui)
//   GET  /api/events         SSE: "status" (her status, at once and on each change) and "ev" (her events)
//   POST /api/do             {action, arg}: recorded (panel.calls), answered with her status; aside on|off|for:D sets status.aside
//   POST /api/prefs          a patch of her preferences: merged, answered, and told as a prefs event
//   POST /api/screen         what a screen shows: the fields it names replaced, the next revision, kept (facts.screen)
//                            and told to every screen ("screen" event); made from an older revision ("rev"): 409, the
//                            record as it is (fsttm-live web.go writeScreen)
//   WS   /api/audio          a remote screen's microphone and her voice (fsttm-live sessions.go): up, binary s16le mono
//                            16 kHz (kept: panel.audio) and text {"mic","voice"}; down, binary s16le 24 kHz (her
//                            voice: panel.audio.speak) and text {"cut"}, {"hold","pos"}, {"floor"} (panel.audio.tell)
//   GET  /nina/…  /plugins/<name>/…  /personas/…   the files: nina-kiosk's ha-ui/www/nina, each plugin's web folder (its checkout, else installed), faces
//
// Run alone (to look at her screens with this state in a browser): node fake/panel.mjs [PORT]
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { paths, pluginWeb } from "./paths.mjs";
import { maker } from "./guests.mjs";
import { WebSocketServer } from "ws";

const here = path.dirname(fileURLToPath(import.meta.url));

// cardOf: a plugin asked for its card as data (plugin_call /ui/card; nina-live docs/design/qt-view.md step 5) answers
// with its card's golden (its checkout's plugin/testdata/card.golden.json) as its "ui_card" event, as the plugin does;
// a plugin with no golden here answers nothing (its card shows "…"). Set by the panel below.
let cardOf = () => {};
export const fixture = (name = "state") => JSON.parse(fs.readFileSync(path.join(here, "..", "fixtures", name + ".json"), "utf8"));

// the panel's own lists (fsttm-live web.go): the kinds a page loading now gets again
const STICKY = new Set(["persona", "surprises", "settings", "whatsapp", "view", "personas", "narration"]);
const CONVO = new Set(["turn", "reply_done", "explanation"]);
const RECENT = new Set(["tool", "persona", "presence", "surprises", "ui"]);

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif", ".woff2": "font/woff2", ".mp3": "audio/mpeg",
  ".mp4": "video/mp4", ".webm": "video/webm", ".txt": "text/plain; charset=utf-8" };

// a file under root, never outside it (a path climbing out is not served, as her panel's os.Root)
function serveFile(res, root, rel) {
  if (!root) return notFound(res);
  const full = path.resolve(root, "." + path.posix.normalize("/" + decodeURIComponent(rel)));
  if (full !== path.resolve(root) && !full.startsWith(path.resolve(root) + path.sep)) return notFound(res);
  let real;
  try { real = fs.realpathSync(full); } catch { return notFound(res); }
  let st;
  try { st = fs.statSync(real); } catch { return notFound(res); }
  if (st.isDirectory()) return serveFile(res, root, rel.replace(/\/?$/, "/index.html"));
  res.writeHead(200, { "Content-Type": TYPES[path.extname(real).toLowerCase()] || "application/octet-stream", "Cache-Control": "no-cache" });
  fs.createReadStream(real).pipe(res);
}
const notFound = (res) => { res.writeHead(404, { "Content-Type": "text/plain" }); res.end("not found"); };
const json = (res, v, code = 200, more = {}) => { res.writeHead(code, { "Content-Type": "application/json", ...more }); res.end(JSON.stringify(v)); };
const body = (req) => new Promise((ok, bad) => { let b = ""; req.on("data", (c) => (b += c)); req.on("end", () => { try { ok(b ? JSON.parse(b) : {}); } catch (e) { bad(e); } }); });

// startPanel: a panel on 127.0.0.1 (port 0: any free one). Returns its url and the test's handles.
// slowState: /api/state answered that many ms late, with her state as it was when asked (a busy machine: the
// race her screens' tests must not lose, status.spec.mjs)
export async function startPanel({ port = 0, state = fixture(), dirs = paths(), slowState = 0 } = {}) {
  const st = structuredClone(state);
  const epoch = Date.now(); // this panel's run: the screen's revisions are its own (fsttm-live web.go)
  const conversation = [], recent = [], calls = [], clients = new Set();
  // her events' numbers, as her panel says them (fsttm-live internal/plugins/web/order.go, panel.v1 Event.seq): each
  // "ev" has an id line "<run>.<seq>"; her state says "through" and "run"; her conversation and what she did lately
  // say them in two headers. Her status has no number. A view applies the events numbered above its snapshot's.
  const run = epoch.toString(36);
  let seq = 0;
  const send = (res, kind, v, n = 0) => res.write(`${n ? `id: ${run}.${n}\n` : ""}event: ${kind}\ndata: ${JSON.stringify(v)}\n\n`);
  const through = () => ({ "X-Panel-Through": String(seq), "X-Panel-Run": run });

  // the remote screens' audio sockets, each: its text messages up, its microphone's PCM (16 kHz s16le), its frames' sizes
  const sockets = [];
  const audio = {
    sockets,
    get last() { return sockets.at(-1); },
    // her voice down to every open socket: s16le mono 24 kHz (an Int16Array or a Buffer)
    speak(pcm) { const b = Buffer.from(pcm.buffer ? new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength) : pcm); for (const s of sockets) if (s.ws.readyState === 1) s.ws.send(b); },
    // a text message down: {cut: true}, {hold: true, pos: 2}, {hold: false}, {floor: true}
    tell(msg) { for (const s of sockets) if (s.ws.readyState === 1) s.ws.send(JSON.stringify(msg)); },
  };
  const wss = new WebSocketServer({ noServer: true });
  wss.on("connection", (ws) => {
    const s = { ws, texts: [], frames: [], pcm: () => Buffer.concat(s.chunks), chunks: [], open: true, at: Date.now() };
    sockets.push(s);
    ws.on("message", (data, binary) => {
      if (binary) { s.chunks.push(Buffer.from(data)); s.frames.push(data.length); return; }
      try { s.texts.push(JSON.parse(String(data))); } catch { s.texts.push(String(data)); }
    });
    ws.on("close", () => (s.open = false));
  });

  cardOf = (arg) => {
    let c; try { c = JSON.parse(arg); } catch { return; }
    const web = c?.path === "/ui/card" && pluginWeb(c.plugin);
    const g = web && path.join(web, "..", "plugin", "testdata", "card.golden.json");
    if (g && fs.existsSync(g)) panel.emit({ ev: "plugin", plugin: c.plugin, event: "ui_card", ...JSON.parse(fs.readFileSync(g, "utf8")) });
  };
  const cards = maker((f) => setTimeout(() => panel.screenSet(f), 0));
  const panel = {
    url: "", state: st, calls, conversation, dirs, audio,
    // her event (the "ev" stream): kept as her panel keeps it, then sent to every screen
    emit(e) {
      const k = e.ev;
      if (STICKY.has(k)) st.facts[k] = e;
      if (CONVO.has(k)) conversation.push({ at: Math.floor(Date.now() / 1000), ...e });
      if (RECENT.has(k)) recent.push({ at: Math.floor(Date.now() / 1000), ...e });
      const n = ++seq;
      for (const c of clients) send(c, "ev", e, n);
      if (panel.core) cards.observe(e); // her core's tools' cards (step 5b), after the event as her core's own write comes
    },
    core: true, // her core's part (guests.mjs): a test of a page alone sets false
    // her status changed (awake, hearing, speaking…): sent as her panel does on its next tick
    status(patch) {
      Object.assign(st.status, patch);
      for (const c of clients) send(c, "status", st.status);
    },
    // what her screens show, written as her panel writes it (writeScreen): a screen's write (POST /api/screen), or her
    // core's (screenSet, a host event screen_set); {stale: record} when made from an older revision
    writeScreen(v) {
      const cur = st.facts.screen?.rev || 0;
      if ("rev" in v && v.rev !== cur) return { stale: st.facts.screen || { rev: 0 } };
      const { from: _, ...was } = st.facts.screen || {}; // who wrote: that write's alone
      const { put, drop, openWas, ...set } = v; // put and drop: guests by key against the record as it is (fsttm-live putDrop)
      if ("openWas" in v && (was.openGuest || null) !== (openWas || null)) delete set.openGuest; // the open card changed since: kept
      const rec = { ...was, ...set, rev: cur + 1, at: Math.floor(Date.now() / 1000), epoch };
      if (put || drop) {
        rec.guests = { ...(rec.guests || {}), ...(put || {}) };
        for (const k of drop || []) { delete rec.guests[k]; if (rec.openGuest === k) rec.openGuest = null; }
      }
      st.facts.screen = rec;
      const n = ++seq;
      for (const c of clients) send(c, "ev", { ev: "screen", ...rec }, n);
      if (panel.core) cards.observe({ ev: "screen", ...rec }); // what her stage shows: her core follows it
      return { rec };
    },
    screenSet(v) { const { rev, ...rest } = v; return panel.writeScreen(rest).rec; },
    // the screens connected to her events now
    get screens() { return clients.size; },
    // the calls her screens made, of one action (or all)
    did: (action) => calls.filter((c) => !action || c.action === action),
    close: () => new Promise((ok) => { for (const c of clients) c.end(); for (const s of sockets) s.ws.terminate(); wss.close(); server.closeAllConnections?.(); server.close(() => ok()); }),
  };

  const server = http.createServer(async (req, res) => {
    const u = new URL(req.url, "http://x"), p = u.pathname;
    try {
      if (req.method === "GET" && p === "/") { res.writeHead(302, { Location: "/nina/shell.html" }); return res.end(); }
      if (req.method === "GET" && p === "/api/state") {
        if (!slowState) return json(res, { ...st, through: seq, run });
        const asked = { ...structuredClone(st), through: seq, run };
        return void setTimeout(() => json(res, asked), slowState);
      }
      if (req.method === "GET" && p === "/api/conversation") return json(res, conversation, 200, through());
      if (req.method === "GET" && p === "/api/recent") return json(res, recent, 200, through());
      if (req.method === "GET" && p === "/api/events") {
        res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" });
        clients.add(res);
        req.on("close", () => clients.delete(res));
        return send(res, "status", st.status);
      }
      if (req.method === "POST" && p === "/api/do") {
        const a = await body(req);
        calls.push({ action: a.action, arg: a.arg ?? "" });
        if (a.action === "plugin_call") setTimeout(() => cardOf(a.arg), 0);
        // aside (fsttm-live dialogue, qt/front): another window of hers in front, she neither hears nor speaks here;
        // runtime only, her prefs unchanged; told in her status (aside), as her panel's next tick
        if (a.action === "aside") {
          // "for:20s" (fsttm-live dialogue/aside-for): aside for a while; its end is not kept here (no test waits for it)
          const lease = /^for:\d+(ms|s|m)$/.test(a.arg);
          if (a.arg !== "on" && a.arg !== "off" && !lease) return json(res, { error: `aside: on, off or for:DURATION, not "${a.arg}"` }, 400);
          panel.status({ aside: a.arg !== "off" });
        }
        return json(res, st.status);
      }
      if (req.method === "POST" && p === "/api/prefs") {
        const patch = await body(req);
        for (const k of Object.keys(patch)) if (!(k in st.prefs)) return json(res, { error: `no preference "${k}"` }, 400);
        Object.assign(st.prefs, patch);
        calls.push({ action: "prefs", arg: patch });
        panel.emit({ ev: "prefs", prefs: st.prefs });
        return json(res, st.prefs);
      }
      if (req.method === "POST" && p === "/api/screen") {
        const w = panel.writeScreen(await body(req));
        if (w.stale) return json(res, { error: "stale: the screen has changed since", screen: w.stale }, 409);
        return json(res, { ok: true, rev: w.rec.rev });
      }
      if (req.method === "GET" && p.startsWith("/nina/")) return serveFile(res, dirs.www, p.slice("/nina/".length));
      if (req.method === "GET" && p.startsWith("/plugins/nina-android/") && dirs.pocketWeb) return serveFile(res, dirs.pocketWeb, p.slice("/plugins/nina-android/".length)); // the app's own plugin: in the app
      if (req.method === "GET" && p.startsWith("/plugins/")) { // each plugin's own web folder (paths.mjs pluginWeb)
        const [name, ...rest] = p.slice("/plugins/".length).split("/");
        const web = dirs.pluginWeb ? dirs.pluginWeb(name) : pluginWeb(name);
        return serveFile(res, web, rest.join("/"));
      }
      if (req.method === "GET" && p.startsWith("/personas/")) return serveFile(res, dirs.personasWeb, p.slice("/personas/".length));
      return notFound(res);
    } catch (e) {
      return json(res, { error: String(e.message || e) }, 400);
    }
  });
  server.on("upgrade", (req, sock, head) => {
    if (new URL(req.url, "http://x").pathname !== "/api/audio") return sock.destroy();
    wss.handleUpgrade(req, sock, head, (ws) => wss.emit("connection", ws, req));
  });
  await new Promise((ok) => server.listen(port, "127.0.0.1", ok));
  panel.url = `http://127.0.0.1:${server.address().port}`;
  // where her panel is reached, as bound (fsttm-live: her facts' panel; her settings show it): this fake's own port
  st.facts.panel = { web: `127.0.0.1:${server.address().port}`, ...(st.facts.panel?.grpc ? { grpc: st.facts.panel.grpc } : {}) };
  return panel;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const p = await startPanel({ port: +process.argv[2] || 8790 });
  console.log(`a fake panel: ${p.url}/nina/shell.html  (files: ${JSON.stringify(p.dirs)})`);
}
