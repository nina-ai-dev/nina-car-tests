// core.spec: her Qt app starting her core itself (the user, 2026-12-21: "the app open Nina core on Unix socket transport
// unique endpoint, and I can basically start as many Nina app Qt UI as I want"; her web transport on a random port,
// shown in her settings). nina-qt --core starts it (nina -config F -web 127.0.0.1:0 -grpc unix:/…), here a stand-in
// (standin-core.mjs: the fake panel and fsttm-live's bridge on the socket given), in a runtime folder of the test's
// own. And a page's return to her face after its stay (shell.html STAY).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect, absent, APP, started, bridgeBin, freePort } from "./qt.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const STANDIN = path.join(here, "standin-core.mjs");
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const shown = (i) => !!i && i.visible;

// launch: her Qt app with --core (the stand-in) in RUN (its XDG_RUNTIME_DIR); its probe, the cores it started (their args)
async function launch(run, env = {}) {
  const port = await freePort(), log = path.join(run, "cores.log");
  const app = started(APP, ["--core", STANDIN, "--config", path.join(run, "nina.yaml")], {
    QT_QPA_PLATFORM: "offscreen", QT_QUICK_BACKEND: "software", NINA_QT_PROBE: `127.0.0.1:${port}`, XDG_RUNTIME_DIR: run,
    NINA_BRIDGE: bridgeBin(), NINA_STANDIN_LOG: log, NINA_GRPC: "", NINA_CORE: "", ...env,
  }, "nina-qt");
  const base = `http://127.0.0.1:${port}`;
  const call = async (method, p, body) => {
    const r = await fetch(base + p, { method, headers: body ? { "Content-Type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`probe ${p}: ${r.status} ${j.error || ""}`);
    return j;
  };
  await expect.poll(() => call("GET", "/items").then(() => true, () => false), { message: "its probe", timeout: 20000 }).toBe(true);
  const q = {
    app, pid: app.p.pid,
    find: async (name) => (await call("GET", "/items")).find((i) => i.name === name) || null,
    click: (name) => call("POST", "/click", { name }),
    cores: () => (fs.existsSync(log) ? fs.readFileSync(log, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []),
  };
  return q;
}

test.describe("her Qt app starts her core", () => {
  test.skip(!!absent, absent);
  let run;
  test.beforeEach(() => { run = fs.mkdtempSync(path.join(os.tmpdir(), "nr")); fs.chmodSync(run, 0o700); fs.writeFileSync(path.join(run, "nina.yaml"), "log: x\n"); });
  test.afterEach(() => fs.rmSync(run, { recursive: true, force: true }));

  test("two apps: each its own core, on a socket of its own (0600, its folder 0700), a random web port; her settings say where", async () => {
    const a = await launch(run), b = await launch(run);
    try {
      await expect.poll(() => a.cores().length, { message: "both cores started", timeout: 15000 }).toBe(2);
      for (const x of [a, b]) await expect.poll(() => x.find("view-nina").then(shown), { message: "her face" }).toBe(true);
      const cores = a.cores();
      expect(cores, "one core each").toHaveLength(2);
      const socks = cores.map((c) => c.grpc.replace(/^unix:(\/\/)?/, ""));
      expect(new Set(socks).size, "unique sockets").toBe(2);
      for (const c of cores) {
        expect(c.web, "a random port, on loopback").toBe("127.0.0.1:0");
        expect(c.config).toBe(path.join(run, "nina.yaml"));
      }
      for (const s of socks) {
        expect(s.startsWith(path.join(run, "nina-qt") + "/"), `under its runtime folder: ${s}`).toBe(true);
        expect(fs.statSync(s).isSocket() && (fs.statSync(s).mode & 0o777)).toBe(0o600);
        expect(fs.statSync(path.dirname(s)).mode & 0o077, "its folder: no one else's").toBe(0);
      }
      const webs = [];
      for (const x of [a, b]) {
        await x.click("page-settings");
        await expect.poll(() => x.find("panel-web").then((i) => i?.text || "")).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
        webs.push((await x.find("panel-web")).text);
        const g = (await x.find("panel-grpc")).text;
        expect(socks.map((s) => "unix://" + s), "her settings: its own socket").toContain(g);
        await x.click("pref-voice"); // each app works on its own core
      }
      expect(webs[0], "two web ports").not.toBe(webs[1]);
    } finally { await a.app.stop(); await b.app.stop(); }
  });

  test("the app quits: her core stopped, its socket gone; the app killed: her core goes with it", async () => {
    const a = await launch(run);
    await expect.poll(() => a.cores().length).toBe(1);
    const [c] = a.cores(), sock = c.grpc.replace(/^unix:(\/\/)?/, "");
    await expect.poll(() => fs.existsSync(sock)).toBe(true);
    const code = new Promise((ok) => a.app.p.once("exit", (c) => ok(c)));
    process.kill(a.pid, "SIGTERM");
    expect(await code, "the app quits cleanly").toBe(0);
    await expect.poll(() => alive(c.pid), { message: "her core stopped" }).toBe(false);
    await expect.poll(() => fs.existsSync(sock), { message: "its socket removed" }).toBe(false);

    fs.rmSync(path.join(run, "cores.log"));
    const b = await launch(run);
    await expect.poll(() => b.cores().length).toBe(1);
    const [d] = b.cores();
    process.kill(b.pid, "SIGKILL"); // no quit of its own: her core told by the kernel (PR_SET_PDEATHSIG)
    await expect.poll(() => alive(d.pid), { message: "her core outlived the app", timeout: 10000 }).toBe(false);
  });

  test("a core that cannot start: its words in her panel, no panel left waiting", async () => {
    const a = await launch(run, { NINA_STANDIN_FAIL: "no key for her voice" });
    try {
      await expect.poll(() => a.find("core-fault").then((i) => (shown(i) ? i.text : "")), { timeout: 15000 }).toContain("no key for her voice");
    } finally { await a.app.stop(); }
  });

  test("a page over her face goes back to her face after its stay; a tap on the warning stays", async () => {
    const a = await launch(run, { NINA_QT_STAY: "2" });
    try {
      await expect.poll(() => a.find("view-nina").then(shown)).toBe(true);
      await a.click("page-home");
      await expect.poll(() => a.find("view-home").then(shown)).toBe(true);
      await expect.poll(() => a.find("soon").then(shown), { message: "the warning", timeout: 6000 }).toBe(true);
      await a.click("soon"); // the person stays
      await expect.poll(() => a.find("soon").then(shown)).toBe(false);
      expect(shown(await a.find("view-home")), "still her home page").toBe(true);
      await expect.poll(() => a.find("view-nina").then(shown), { message: "back to her face", timeout: 20000 }).toBe(true);
      expect(shown(await a.find("view-home"))).toBe(false);
    } finally { await a.app.stop(); }
  });
});
