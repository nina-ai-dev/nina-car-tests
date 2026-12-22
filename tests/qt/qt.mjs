// qt.mjs: her Qt view's fixture (nina-live docs/design/qt-view.md: two views, one presenter, two protocols). Each test
// gets the fake panel (nina.mjs) and, in front of it, fsttm-live's panel-bridge (her panel's gRPC, panel.v1, through the
// same typed adapter as her core's own), and her Qt view (nina-car qt/) started offscreen on that gRPC, with its test
// probe. A browser page on the same panel speaks HTTP: both views on one presenter.
//
//   NINA_QT_APP    the Qt view's binary (default: ../nina-car/qt/build/nina-qt); none: the qt tests skip, saying so
//   NINA_FSTTM     an fsttm-live checkout with cmd/panel-bridge (default: ../fsttm-live); built once with -tags grpc
//   NINA_QT_SIZE   its window, WxH (default 450x800: her app is one upright panel, her face's; Home and Settings take
//                  her space, as her upright web view does. 1280x400 is the later infotainment port)
//
// The probe (the Qt view's, on only with NINA_QT_PROBE=127.0.0.1:PORT; nina-car qt/): HTTP JSON
//   GET  /items              [{name, type, text, visible, enabled, checked, value, x, y, w, h}] every item with an objectName
//   POST /click  {name}      a tap on it ({ok} | 404 {error})
//   POST /fill   {name, text} its text typed (a field)
//   POST /key    {key}       a key to the focused item (Tab, Backtab, Return, Escape, Left, Right, Up, Down)
//   GET  /shot               the window as PNG
//
// Its items' objectNames (what the specs name):
//   page-<path>               a page's button in its navigation (home, settings)
//   glyph-<key>               a tool's card's glyph on the edge (music, timers, info, weather…); a tap opens or docks it
//   guest-open                the open card (text: its title), absent or not visible when none is open
//   pref-<name>               one of her preferences' controls (mic, voice, narration…); checked: on
//   card-<plugin>             a plugin's card from its data (text: its title)
//   <plugin>.<name>           a value of its card (a field, toggle or choice: its element's name)
//   <plugin>.button.<text>    a button of its card (a list item's: <plugin>.button.<text>.<item what>)
import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";
import { test as base, expect } from "../nina.mjs";

export { expect };

const here = path.dirname(fileURLToPath(import.meta.url)), repo = path.resolve(here, "..", "..");
const APP = process.env.NINA_QT_APP || path.resolve(repo, "..", "nina-car", "qt", "build", "nina-qt");
const FSTTM = process.env.NINA_FSTTM || path.resolve(repo, "..", "fsttm-live");
const SIZE = process.env.NINA_QT_SIZE || "450x800"; // one upright panel, her face's (the user, 2026-12-21); 1280x400 is the later car port

export const absent = !fs.existsSync(APP) ? `her Qt view is not built (no ${APP}; NINA_QT_APP)`
  : !fs.existsSync(path.join(FSTTM, "cmd", "panel-bridge")) ? `no panel-bridge (no ${FSTTM}/cmd/panel-bridge; NINA_FSTTM)` : "";

// bridgeBin: panel-bridge built once per fsttm-live revision (offline: its module cache)
let built = "";
function bridgeBin() {
  if (built) return built;
  const rev = execFileSync("git", ["-C", FSTTM, "rev-parse", "--short", "HEAD"]).toString().trim();
  const out = path.join(os.tmpdir(), `nina-panel-bridge-${rev}${dirty() ? "-dirty" + Date.now() : ""}`);
  if (!fs.existsSync(out)) execFileSync("go", ["build", "-tags", "grpc", "-o", out, "./cmd/panel-bridge"], { cwd: FSTTM, env: { ...process.env, GOPROXY: "off" }, stdio: "inherit" });
  return (built = out);
}
const dirty = () => execFileSync("git", ["-C", FSTTM, "status", "--porcelain", "--", "cmd", "internal", "api"]).toString().trim() !== "";

const freePort = () => new Promise((ok, no) => { const s = net.createServer(); s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => ok(p)); }); s.on("error", no); });

// children: every process a test started, killed when this worker ends however it ends (a test timed out, a worker
// torn down: its fixtures' own stop never ran, and 60 Qt apps once outlived their tests)
const children = new Set();
const killAll = () => { for (const p of children) try { p.kill("SIGKILL"); } catch {} };
process.on("exit", killAll);
for (const sg of ["SIGTERM", "SIGINT", "SIGHUP"]) process.once(sg, () => { killAll(); process.exit(1); });

// started: a child process, its stdout's lines read, stopped at the test's end
function started(cmd, args, env, label) {
  const p = spawn(cmd, args, { env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] });
  children.add(p);
  p.on("exit", () => children.delete(p));
  const lines = [], waiting = [];
  const take = (l) => { lines.push(l); for (const w of [...waiting]) if (w.re.test(l)) { waiting.splice(waiting.indexOf(w), 1); w.ok(l); } };
  readline.createInterface({ input: p.stdout }).on("line", take);
  readline.createInterface({ input: p.stderr }).on("line", (l) => lines.push(l));
  p.on("exit", (code) => { for (const w of waiting) w.no(new Error(`${label} exited (${code}):\n${lines.slice(-20).join("\n")}`)); });
  return {
    p, lines,
    wait: (re, ms = 15000) => new Promise((ok, no) => {
      const hit = lines.find((l) => re.test(l)); if (hit) return ok(hit);
      const w = { re, ok, no }; waiting.push(w);
      setTimeout(() => no(new Error(`${label}: no ${re} in ${ms} ms:\n${lines.slice(-20).join("\n")}`)), ms);
    }),
    // stopped: SIGTERM, then SIGKILL after 8 s (her Qt app waits up to 5 s for the core it started, then kills it)
    stop: () => new Promise((ok) => { if (p.exitCode !== null) return ok(); p.once("exit", ok); p.kill("SIGTERM"); setTimeout(() => p.kill("SIGKILL"), 8000); }),
  };
}

export { APP, started, bridgeBin, freePort };

export const test = base.extend({
  // her panel's gRPC in front of the test's fake panel: its address
  grpc: async ({ panel }, use) => {
    // on a Unix socket of the test's own, as her Qt app's own core is (no port seen from outside; the user, 2026-12-21)
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nq")), sock = path.join(dir, "panel.sock");
    const b = started(bridgeBin(), ["-panel", panel.url, "-grpc", "unix:" + sock], {}, "panel-bridge");
    const addr = JSON.parse(await b.wait(/"grpc"/)).grpc;
    await use(addr); // unix:///…/panel.sock
    await b.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  },
  // her Qt view on that gRPC, offscreen, its probe: the test's handle on it
  qt: async ({ grpc, panel }, use, info) => {
    const port = await freePort();
    const app = started(APP, ["--panel", grpc, "--size", SIZE], {
      QT_QPA_PLATFORM: "offscreen", QT_QUICK_BACKEND: "software", NINA_GRPC: grpc, NINA_QT_PROBE: `127.0.0.1:${port}`,
    }, "nina-qt");
    const base = `http://127.0.0.1:${port}`;
    const call = async (method, p, body) => {
      const r = await fetch(base + p, { method, headers: body ? { "Content-Type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
      if (p === "/shot") return Buffer.from(await r.arrayBuffer());
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(`probe ${p} ${JSON.stringify(body || {})}: ${r.status} ${j.error || ""}`);
      return j;
    };
    await expect.poll(() => call("GET", "/items").then(() => true, () => false), { message: "its probe", timeout: 20000 }).toBe(true);
    // its stream of her events open (through the bridge): an event sent before would reach no view
    await expect.poll(() => panel.screens, { message: "its event stream", timeout: 20000 }).toBeGreaterThanOrEqual(1);
    const q = {
      app, url: base,
      items: () => call("GET", "/items"),
      // find: the item of that objectName (null: none)
      find: async (name) => (await call("GET", "/items")).find((i) => i.name === name) || null,
      // names: the objectNames shown, of a prefix
      names: async (prefix = "") => (await call("GET", "/items")).filter((i) => i.visible && i.name.startsWith(prefix)).map((i) => i.name),
      text: async (name) => (await q.find(name))?.text ?? null,
      click: (name) => call("POST", "/click", { name }),
      fill: (name, text) => call("POST", "/fill", { name, text }),
      key: (key) => call("POST", "/key", { key }),
      shot: () => call("GET", "/shot"),
    };
    await use(q);
    if (info.status !== info.expectedStatus) {
      await info.attach("qt.png", { body: await q.shot().catch(() => Buffer.alloc(0)), contentType: "image/png" });
      await info.attach("qt.log", { body: app.lines.join("\n"), contentType: "text/plain" });
    }
    await app.stop();
  },
});
