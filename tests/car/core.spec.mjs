// core.spec: nina-car's own core (nina-car core/: nina-car-core on nina-core, her panel on gRPC alone; nina-split step 5b)
// with her car panel on it: CarPanel (the desktop build's nina-car, its test probe) through her core's socket, a fake
// mind (OpenAI chat completions) in place of Gemini, and her desktop view (nina-qt) as a second view on the same core,
// for the typed line (CarPanel has no typing: it is the driver's). The user (2026-12-22): "nina live and car keep their
// own transport http and grpc . no need to keep both in each"; "important part is to make automated tests for
// nina-car".
//
//   NINA_CAR_CORE   nina-car-core (cd core && go build -tags grpc ./cmd/nina-car-core); none: these specs skip. Its
//                   metis runtime from the environment (LD_LIBRARY_PATH), as it is built
//   NINA_CAR_VIEW   the desktop build's nina-car, with the probe (default ../nina-car/build/nina-car)
//   NINA_QT_APP     the desktop view (tests/qt/qt.mjs's), for typing
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test as base, expect } from "@playwright/test";
import { APP as QT_APP } from "../qt/qt.mjs";

const here = path.dirname(fileURLToPath(import.meta.url)), repo = path.resolve(here, "..", "..");
const CORE = process.env.NINA_CAR_CORE || "";
const VIEW = process.env.NINA_CAR_VIEW || path.resolve(repo, "..", "nina-car", "build", "nina-car");
const absent = !CORE || !fs.existsSync(CORE) ? `nina-car-core is not built (NINA_CAR_CORE: ${CORE || "unset"})`
  : !fs.existsSync(VIEW) ? `no desktop nina-car with the probe (no ${VIEW}; NINA_CAR_VIEW)`
  : !fs.existsSync(QT_APP) ? `no desktop view to type in (no ${QT_APP}; NINA_QT_APP)` : "";

const freePort = () => new Promise((ok, no) => { const s = net.createServer(); s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => ok(p)); }); s.on("error", no); });
const shown = (i) => !!i && i.visible;

// run: a child process, its output kept; stopped (SIGTERM, then SIGKILL) at the test's end
function run(cmd, args, env) {
  const p = spawn(cmd, args, { env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] });
  const lines = [];
  for (const s of [p.stdout, p.stderr]) s.on("data", (b) => lines.push(...b.toString().split("\n").filter(Boolean)));
  const ended = new Promise((ok) => p.once("exit", (code, signal) => ok({ code, signal })));
  return {
    p, lines, ended,
    stop: async (sig = "SIGTERM") => { if (p.exitCode !== null || p.signalCode) return; p.kill(sig); const t = setTimeout(() => p.kill("SIGKILL"), 5000); await ended; clearTimeout(t); },
  };
}

// probe: a Qt window's test probe (tests/qt/qt.mjs's contract)
function probe(port) {
  const base = `http://127.0.0.1:${port}`;
  const call = async (method, p, body) => {
    const r = await fetch(base + p, { method, headers: body ? { "Content-Type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`probe ${p} ${JSON.stringify(body || {})}: ${r.status} ${j.error || ""}`);
    return j;
  };
  const w = {
    up: () => call("GET", "/items").then(() => true, () => false),
    items: () => call("GET", "/items"),
    find: async (name) => (await w.items()).find((i) => i.name === name) || null,
    // said: the conversation's lines shown, in order (you:N, nina:N)
    said: async () => (await w.items()).filter((i) => i.visible && /^(you|nina):\d+$/.test(i.name)).map((i) => `${i.name.split(":")[0]}: ${i.text}`),
    click: (name) => call("POST", "/click", { name }),
    fill: (name, text) => call("POST", "/fill", { name, text }),
  };
  return w;
}

// listening: the TCP ports PID listens on (its socket fds against /proc/net/tcp and tcp6, state 0A)
function listening(pid) {
  const inodes = new Set();
  for (const fd of fs.readdirSync(`/proc/${pid}/fd`)) {
    try { const m = fs.readlinkSync(`/proc/${pid}/fd/${fd}`).match(/^socket:\[(\d+)\]$/); if (m) inodes.add(m[1]); } catch {}
  }
  const ports = [];
  for (const f of ["/proc/net/tcp", "/proc/net/tcp6"]) {
    if (!fs.existsSync(f)) continue;
    for (const l of fs.readFileSync(f, "utf8").split("\n").slice(1)) {
      const c = l.trim().split(/\s+/);
      if (c.length > 9 && c[3] === "0A" && inodes.has(c[9])) ports.push(parseInt(c[1].split(":")[1], 16));
    }
  }
  return ports;
}

const test = base.extend({
  // car: her core on a home and socket of the test's own, a fake mind, and the views started on it
  car: async ({}, use, info) => {
    const dir = fs.mkdtempSync("/tmp/ncc"); // short: a unix socket's path has 108 bytes
    const home = path.join(dir, "home"), sock = path.join(dir, "core.sock");
    fs.mkdirSync(path.join(home, ".config", "nina-car"), { recursive: true });
    const asked = [];
    const mind = http.createServer((q, r) => {
      let b = "";
      q.on("data", (c) => (b += c));
      q.on("end", () => {
        const m = JSON.parse(b || "{}"), last = (m.messages || []).filter((x) => x.role === "user").at(-1);
        const text = typeof last?.content === "string" ? last.content : JSON.stringify(last?.content ?? "");
        asked.push(text);
        const answer = /rain/i.test(text) ? "Dry until nine." : `Heard: ${text.slice(-40)}`;
        const out = JSON.stringify({ id: "spec", object: "chat.completion", choices: [{ index: 0, message: { role: "assistant", content: answer }, finish_reason: "stop" }] });
        r.writeHead(200, { "Content-Type": "application/json" });
        r.end(out);
      });
    });
    await new Promise((ok) => mind.listen(0, "127.0.0.1", ok));
    fs.writeFileSync(path.join(home, ".config", "nina-car", "dialogue.yaml"),
      `models: {mind: "openai:fake", mind_url: "http://127.0.0.1:${mind.address().port}/v1/chat/completions"}\naudio: {device: none, ref: -1}\ndialog: {wake: {mode: cloud}}\n`);
    const procs = [];
    const c = {
      dir, home, sock, asked,
      events: () => { const f = path.join(home, ".local", "state", "nina-car", "events.jsonl"); return fs.existsSync(f) ? fs.readFileSync(f, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []; },
      // core: her core started; its socket up
      core: async (args = ["-home", home, "-grpc", "unix:" + sock]) => {
        const k = run(CORE, args, {});
        procs.push(k);
        await expect.poll(() => fs.existsSync(sock) && k.p.exitCode === null, { message: "her core's socket", timeout: 30000 }).toBe(true);
        return k;
      },
      // view: a Qt window on her core's socket (bin: CarPanel's nina-car, or the desktop nina-qt), its probe
      view: async (bin = VIEW) => {
        const port = await freePort();
        const v = run(bin, ["--panel", "unix:" + sock], { QT_QPA_PLATFORM: "offscreen", QT_QUICK_BACKEND: "software", NINA_QT_PROBE: `127.0.0.1:${port}`, NINA_GRPC: "unix:" + sock });
        procs.push(v);
        const w = Object.assign(probe(port), { proc: v });
        await expect.poll(() => w.up(), { message: `${path.basename(bin)}'s probe`, timeout: 20000 }).toBe(true);
        return w;
      },
      // type: a line typed in the desktop view (her panel's Do, type)
      type: async (qt, text) => { await expect.poll(() => qt.find("say").then(shown), { message: "the desktop view's field" }).toBe(true); await qt.fill("say", text); await qt.click("nina.button.Send"); },
    };
    await use(c);
    if (info.status !== info.expectedStatus) {
      for (const [i, k] of procs.entries()) await info.attach(`proc-${i}.log`, { body: k.lines.join("\n"), contentType: "text/plain" });
      await info.attach("events.jsonl", { body: c.events().map((e) => JSON.stringify(e)).join("\n"), contentType: "text/plain" });
    }
    for (const k of procs.reverse()) await k.stop();
    await new Promise((ok) => mind.close(ok));
    fs.rmSync(dir, { recursive: true, force: true });
  },
});

test.describe("nina-car's core with her car panel", () => {
  test.skip(!!absent, absent);
  test.setTimeout(90_000);

  test("1. CarPanel on her real core: her face, and her state drawn from it", async ({ car }) => {
    await car.core();
    const panel = await car.view();
    await expect.poll(() => panel.find("car-panel").then(shown)).toBe(true);
    await expect.poll(() => panel.find("view-nina").then(shown), { message: "her face" }).toBe(true);
    expect(await panel.find("say").then(shown), "no typing on the driver's panel").toBe(false);
    await expect.poll(() => car.events().some((e) => e.ev === "web" && e.grpc), { message: "her core said its socket" }).toBe(true);
  });

  test("2. a typed line reaches her mind, and her reply streams into CarPanel", async ({ car }) => {
    await car.core();
    const panel = await car.view();
    const qt = await car.view(QT_APP);
    await car.type(qt, "Will it rain when I get there?");
    await expect.poll(() => car.asked.some((t) => t.includes("Will it rain when I get there?")), { message: "the line reached her mind" }).toBe(true);
    await expect.poll(() => panel.said(), { message: "the turn and her reply on CarPanel", timeout: 15000 })
      .toEqual(["you: Will it rain when I get there?", "nina: Dry until nine."]);
    expect(car.events().filter((e) => e.ev === "reply_done").map((e) => e.said)).toContain("Dry until nine.");
  });

  test("3. her panel on gRPC alone: facts web empty, grpc her socket; her core listens on no TCP port", async ({ car }) => {
    const core = await car.core();
    const qt = await car.view(QT_APP);
    await qt.click("page-settings");
    await expect.poll(() => qt.find("panel-grpc").then((i) => i?.text || ""), { message: "her facts' panel: grpc" }).toBe("unix://" + car.sock);
    expect((await qt.find("panel-web"))?.text ?? "", "her facts' panel: no web").toBe("");
    expect(listening(core.p.pid), "her core's TCP listeners").toEqual([]);
    // CONTROL: the same check sees this process's own listener
    const s = net.createServer();
    await new Promise((ok) => s.listen(0, "127.0.0.1", ok));
    expect(listening(process.pid), "CONTROL: a listener is seen").toContain(s.address().port);
    await new Promise((ok) => s.close(ok));
  });

  test("4. her core killed: CarPanel goes on; restarted, CarPanel is on it again (a line after the restart shows)", async ({ car }) => {
    const core = await car.core();
    const panel = await car.view();
    await core.stop("SIGKILL");
    await new Promise((r) => setTimeout(r, 1500));
    expect(panel.proc.p.exitCode, "CarPanel still running without her core").toBeNull();
    await expect.poll(() => panel.up(), { message: "CarPanel answers without her core" }).toBe(true);
    await expect.poll(() => panel.find("core-gone").then(shown), { message: "CarPanel says her core is not there" }).toBe(true);
    await car.core(); // the same home and socket (a stale socket file left by the kill)
    await expect.poll(() => panel.find("core-gone").then(shown), { message: "her core back: CarPanel's 'not there' goes", timeout: 20000 }).toBe(false);
    const qt = await car.view(QT_APP); // a fresh desktop view types the line
    await car.type(qt, "Will it rain after the restart?");
    await expect.poll(() => car.asked.some((t) => t.includes("after the restart")), { message: "the restarted core heard it" }).toBe(true);
    try {
      await expect.poll(() => panel.said(), { message: "CarPanel reconnected and shows the line", timeout: 20000 }).toContain("nina: Dry until nine.");
    } finally {
      const items = (await panel.items().catch(() => [])).filter((i) => i.visible).map((i) => `${i.name} ${JSON.stringify(i.text || "").slice(0, 60)}`);
      await test.info().attach("carpanel-items.txt", { body: items.join("\n"), contentType: "text/plain" });
    }
  });

  test("6. a view opened after a turn draws it from her state (a reconnected CarPanel misses no turn)", async ({ car }) => {
    // KNOWN GAP (2026-12-22): panel.v1 State carries prefs, status, choices and facts, no conversation: a view opened, or
    // reconnected, after a turn draws none of it. Raised with revisor; this turns red ("expected to fail") once fixed.
    test.fail();
    await car.core();
    const qt = await car.view(QT_APP);
    await car.type(qt, "Will it rain before the panel?");
    await expect.poll(() => qt.said(), { message: "the turn on the typing view", timeout: 15000 }).toContain("nina: Dry until nine.");
    const panel = await car.view();
    await expect.poll(() => panel.said(), { message: "CarPanel, opened after, draws the turn", timeout: 10000 })
      .toEqual(["you: Will it rain before the panel?", "nina: Dry until nine."]);
  });

  test("5. a socket it cannot listen on: her core ends with an error, not a core no view can reach", async ({ car }) => {
    const bad = path.join(car.dir, "x".repeat(120), "core.sock"); // over a unix socket path's 108 bytes
    const k = (await import("node:child_process")).spawn(CORE, ["-home", car.home, "-grpc", "unix:" + bad], { stdio: "ignore" });
    const end = await Promise.race([new Promise((ok) => k.once("exit", (code) => ok({ code }))), new Promise((ok) => setTimeout(() => ok(null), 15000))]);
    if (!end) k.kill("SIGKILL");
    expect(end, "her core ended by itself within 15 s").not.toBeNull();
    expect(end.code, "with an error").not.toBe(0);
  });
});
