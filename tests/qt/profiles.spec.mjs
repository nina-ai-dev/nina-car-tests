// profiles.spec: her Qt app's profiles (the user, 2026-12-21: "each user profile get separate data. when i go trough
// setup i link app to account. account create new data profile. when starting we create profiles launch in gnome.
// like right now i have few chrome profiles"). With the stand-in core (standin-core.mjs, here her nina-local -home
// DIR), in an XDG data and runtime home of the test's own: a picker and Add, a folder each (her core's home), her setup
// opened, her account naming the profile and its GNOME launcher, one window per profile (a second launch brings it to the
// front), the profile in front hears (the other aside), two profiles two cores, a prepare that fails.
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect, absent, APP, started, bridgeBin, freePort } from "./qt.mjs";
import { startPanel } from "../../fake/panel.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const STANDIN = path.join(here, "standin-core.mjs");
const shown = (i) => !!i && i.visible;
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

test.describe("her Qt app's profiles", () => {
  test.skip(!!absent, absent);
  // her profiles are under the CONFIG home since nina-car f59f885 (the owner, 24 December 2026: "move store dir for
  // nina-qt in ~/.config/nina-qt"), her launchers stay in the data home; both are the test's own folders, so nothing
  // is written into the machine's. NINA_QT_SIGNIN=browser: Google's pages by the browser's road (its log), whether
  // the build has Qt WebEngine or not
  let home, run, data, config, prepare, opened;
  test.beforeEach(() => {
    home = fs.mkdtempSync(path.join(os.tmpdir(), "np"));
    run = path.join(home, "run"); data = path.join(home, "data"); config = path.join(home, "config");
    fs.mkdirSync(run, { mode: 0o700 }); fs.mkdirSync(data); fs.mkdirSync(config);
    prepare = path.join(home, "prepare.sh"); // as nina-local's run.sh prepare DIR: her files in DIR (here a mark, and the args)
    fs.writeFileSync(prepare, `#!/bin/sh\necho "$@" >> "${home}/prepared.log"\n[ -n "$PREPARE_FAIL" ] && { echo "prepare: $PREPARE_FAIL" >&2; exit 2; }\nmkdir -p "$2/nina" && echo prepared > "$2/nina/mark"\n`, { mode: 0o755 });
  });
  test.afterEach(() => fs.rmSync(home, { recursive: true, force: true }));

  // launch: a window of her Qt app (args: --profile ID, or none for the picker) in this test's homes; its probe
  async function launch(args = [], env = {}) {
    const port = await freePort();
    const app = started(APP, [...args, "--core", STANDIN, "--prepare", prepare], {
      QT_QPA_PLATFORM: "offscreen", QT_QUICK_BACKEND: "software", NINA_QT_PROBE: `127.0.0.1:${port}`,
      XDG_RUNTIME_DIR: run, XDG_DATA_HOME: data, XDG_CONFIG_HOME: config, NINA_QT_SIGNIN: "browser", NINA_QT_OPEN_LOG: "1",
      NINA_BRIDGE: bridgeBin(), NINA_STANDIN_LOG: path.join(home, "cores.log"), NINA_GRPC: "", NINA_CORE: "", NINA_CONFIG: "", ...env,
    }, "nina-qt");
    const base = `http://127.0.0.1:${port}`;
    const call = async (method, p, body) => {
      const r = await fetch(base + p, { method, headers: body ? { "Content-Type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(`probe ${p}: ${r.status} ${j.error || ""}`);
      return j;
    };
    await expect.poll(() => call("GET", "/items").then(() => true, () => false), { message: "its probe", timeout: 20000 }).toBe(true);
    const items = () => call("GET", "/items");
    return {
      app, pid: app.p.pid, items,
      find: async (name) => { try { return (await items()).find((i) => i.name === name) || null; } catch { return null; } },
      names: async (prefix) => (await items()).filter((i) => i.visible && i.name.startsWith(prefix)).map((i) => i.name),
      click: (name) => call("POST", "/click", { name }),
    };
  }
  const cores = () => { const f = path.join(home, "cores.log"); return fs.existsSync(f) ? fs.readFileSync(f, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []; };
  const profiles = () => { const d = path.join(config, "nina-qt", "profiles"); return fs.existsSync(d) ? fs.readdirSync(d) : []; };
  const launcher = (id) => path.join(data, "applications", `nina-${id}.desktop`);
  const desktop = (id) => Object.fromEntries(fs.readFileSync(launcher(id), "utf8").split("\n").filter((l) => l.includes("=")).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));

  test("Add: a profile of its own (folder 0700, prepared), her core on its home and socket, her setup opened once, its launcher", async () => {
    const w = await launch();
    await expect.poll(() => w.find("add-profile").then(shown), { message: "the picker, Add" }).toBe(true);
    expect(await w.names("profile-"), "no profiles yet").toEqual([]);
    await w.click("add-profile");
    await expect.poll(() => cores().length, { message: "her core started", timeout: 20000 }).toBe(1);
    const [id] = profiles();
    expect(id).toMatch(/^[0-9a-f]{10}$/);
    const dir = path.join(config, "nina-qt", "profiles", id);
    expect(fs.statSync(dir).mode & 0o777, "its folder: no one else's").toBe(0o700);
    expect(fs.readFileSync(path.join(home, "prepared.log"), "utf8").trim(), "prepared as nina-local's run.sh is").toBe(`prepare ${dir}`);
    expect(fs.existsSync(path.join(dir, "nina", "mark")), "her files in it").toBe(true);
    expect(JSON.parse(fs.readFileSync(path.join(dir, "profile.json"), "utf8")).id).toBe(id);
    const [c] = cores();
    expect(c.home, "her core's home: the profile's folder").toBe(dir);
    expect(c.grpc.replace(/^unix:(\/\/)?/, ""), "the profile's own socket").toBe(path.join(run, "nina-qt", `${id}.sock`));
    expect(c.web).toBe("127.0.0.1:0");
    await expect.poll(() => w.find("view-nina").then(shown), { message: "the profile's window: her face" }).toBe(true);
    await expect.poll(() => w.find("opened").then((i) => i?.text || ""), { message: "her setup opened once by itself" }).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/nina\/setup\.html\?app=qt$/);
    expect(shown(await w.find("setup-open")), "her setup at hand while no account").toBe(true);
    const d = desktop(id);
    expect(d.Name).toBe("Nina — new");
    expect(d.Exec).toContain(`--profile ${id}`);
    expect(d.Exec, "her core in it: a launcher has no NINA_CORE").toContain(STANDIN);
    expect(d.StartupWMClass).toBe(`nina-${id}`);
    await w.app.stop();
  });

  test("her account names the profile: its title, its launcher; no setup button once linked", async () => {
    const w = await launch();
    await w.click("add-profile");
    await expect.poll(() => profiles().length, { timeout: 20000 }).toBe(1);
    const [id] = profiles();
    await expect.poll(() => w.find("view-nina").then(shown)).toBe(true);
    await w.app.stop();
    // her setup's sign-in done: her core (restarted) says her account
    const v = await launch(["--profile", id], { NINA_STANDIN_ACCOUNT: "someone@example.org" });
    await expect.poll(() => { try { return JSON.parse(fs.readFileSync(path.join(config, "nina-qt", "profiles", id, "profile.json"), "utf8")).account; } catch { return ""; } },
      { message: "the profile named by her account", timeout: 15000 }).toBe("someone@example.org")
      .catch((e) => { e.message += `\n\nher app said:\n${v.app.lines.slice(-40).join("\n")}\ncores: ${JSON.stringify(cores())}`; throw e; }); // it failed once on CI (nina-car 88b1bda) with no word why
    await expect.poll(() => desktop(id).Name).toBe("Nina — someone@example.org");
    expect(shown(await v.find("setup-open")), "no setup button once her account is linked").toBe(false);
    await v.click("page-settings");
    await expect.poll(() => v.find("panel-account").then((i) => i?.text || "")).toContain("someone@example.org");
    await v.app.stop();
    const p = await launch(); // the picker: the profile by its account
    await expect.poll(() => p.find(`profile-${id}`).then((i) => i?.text || ""), { message: "the picker shows it by its account" }).toContain("someone@example.org");
    await p.app.stop();
  });

  // the user (2026-12-21): "no second window. bring front first": a launch of a profile already open (its launcher, or
  // the picker) brings that window to the front and exits; no second core, no second window
  test("a profile already open: a second launch brings its window to the front and exits, no second core", async () => {
    const a = await launch();
    await a.click("add-profile");
    await expect.poll(() => cores().length, { timeout: 20000 }).toBe(1);
    const [id] = profiles();
    await expect.poll(() => a.find("view-nina").then(shown)).toBe(true);
    // its launcher again: a process that asks the open window and ends at once (no probe of its own)
    const second = spawnSync(APP, ["--profile", id, "--core", STANDIN, "--prepare", prepare], {
      env: { ...process.env, QT_QPA_PLATFORM: "offscreen", QT_QUICK_BACKEND: "software", XDG_RUNTIME_DIR: run, XDG_DATA_HOME: data, XDG_CONFIG_HOME: config, NINA_QT_SIGNIN: "browser",
        XDG_ACTIVATION_TOKEN: "token-of-the-launch", NINA_BRIDGE: bridgeBin(), NINA_STANDIN_LOG: path.join(home, "cores.log"),
        NINA_QT_PROBE: "", NINA_CORE: "", NINA_CONFIG: "", NINA_GRPC: "" },
      encoding: "utf8", timeout: 15000,
    });
    expect(second.status, `the second launch ended by itself, well: ${second.stderr}`).toBe(0);
    expect(second.stderr).toContain("brought to the front");
    await expect.poll(() => a.find("raised").then((i) => i?.text || ""), { message: "the open window brought to the front" }).toBe("1");
    // the picker choosing it: the same, the picker ends
    const p = await launch();
    await expect.poll(() => p.find(`profile-${id}`).then(shown)).toBe(true);
    await p.click(`profile-${id}`).catch(() => {}); // the picker may end before it answers
    await expect.poll(() => p.app.p.exitCode, { message: "the picker ended", timeout: 10000 }).toBe(0);
    await expect.poll(() => a.find("raised").then((i) => i?.text || "")).toBe("2");
    expect(cores(), "no second core").toHaveLength(1);
    expect(shown(await a.find("view-nina")), "the open window still hers").toBe(true);
    const [c] = cores();
    await a.app.stop();
    await expect.poll(() => alive(c.pid), { message: "her core stopped with its window" }).toBe(false);
    expect(fs.existsSync(path.join(run, "nina-qt", `${id}.app`)), "its window's socket removed").toBe(false);
  });

  // the user (2026-12-21): "with two profiles one profile at a time from topmost window": the window activated last
  // hears and speaks, the other is aside (her core told; her face says it). CONTROL: back in front, it hears again
  test("two profiles: the one in front hears, the other aside; in front again, it hears", async () => {
    const front = path.join(run, "nina-qt", "front");
    const asides = () => { const f = path.join(home, "cores.log.aside"); return fs.existsSync(f) ? fs.readFileSync(f, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []; };
    const last = (id) => asides().filter((x) => x.home.endsWith(id)).map((x) => x.aside).pop();
    const a = await launch(); await a.click("add-profile");
    await expect.poll(() => profiles().length, { timeout: 20000 }).toBe(1);
    const [ida] = profiles();
    await expect.poll(() => fs.existsSync(front) && fs.readFileSync(front, "utf8").trim(), { message: "A in front" }).toBe(ida);
    await expect.poll(() => a.find("view-nina").then(shown)).toBe(true);
    expect(shown(await a.find("aside")), "alone, A hears").toBe(false);
    const b = await launch(); await b.click("add-profile");
    await expect.poll(() => profiles().length, { timeout: 20000 }).toBe(2);
    const idb = profiles().find((x) => x !== ida);
    await expect.poll(() => fs.readFileSync(front, "utf8").trim(), { message: "B activated last: in front", timeout: 15000 }).toBe(idb);
    await expect.poll(() => last(ida), { message: "A's core told aside" }).toBe(true);
    await expect.poll(() => a.find("aside").then((i) => (shown(i) ? i.text : "")), { message: "A's face says it" }).toContain("microphone");
    expect(last(idb) ?? false, "B's core never aside").toBe(false);
    expect(shown(await b.find("aside")), "B hears").toBe(false);
    // A activated again (as its window does on activation: the front file, written whole)
    fs.writeFileSync(front + ".new", ida); fs.renameSync(front + ".new", front);
    await expect.poll(() => last(idb), { message: "B told aside" }).toBe(true);
    await expect.poll(() => last(ida), { message: "CONTROL: A hears again" }).toBe(false);
    await expect.poll(() => a.find("aside").then(shown), { message: "A's face: no aside" }).toBe(false);
    await expect.poll(() => b.find("aside").then(shown)).toBe(true);
    await a.app.stop(); await b.app.stop();
    expect(fs.readFileSync(front, "utf8").trim(), "closing leaves the front file").toBe(ida);
  });

  // the house's Nina on this machine (--house; the user, 2026-12-21: "window in front gets it"): told aside for a while
  // when a profile's window is in front, and off when the app ends with it in front. CONTROL: the house's Nina hears
  // before any window (her status, not aside)
  test("another Nina on this machine: aside while a profile's window is in front, hearing again when it ends", async () => {
    const house = await startPanel();
    try {
      expect(house.did("aside"), "CONTROL: nothing told before a window").toEqual([]);
      const a = await launch(["--house", house.url]); await a.click("add-profile");
      await expect.poll(() => profiles().length, { timeout: 20000 }).toBe(1);
      const [ida] = profiles();
      await expect.poll(() => fs.existsSync(path.join(run, "nina-qt", "front")) && fs.readFileSync(path.join(run, "nina-qt", "front"), "utf8").trim()).toBe(ida);
      await expect.poll(() => house.did("aside").map((c) => c.arg)[0], { message: "the house's Nina told aside" }).toBe("for:20s");
      expect(shown(await a.find("aside")), "the window in front hears").toBe(false);
      expect(desktop(ida).Exec, "its launcher names the house").toContain(`--house "${house.url}"`);
      await a.app.stop();
      expect(house.did("aside").map((c) => c.arg).pop(), "the app ended in front: the house's Nina hears again").toBe("off");
      expect(fs.readFileSync(path.join(run, "nina-qt", "front"), "utf8").trim(), "the front given up").toBe("");
    } finally { await house.close(); }
  });

  test("two profiles: two cores, two homes, two sockets", async () => {
    const a = await launch(); await a.click("add-profile");
    await expect.poll(() => cores().length, { timeout: 20000 }).toBe(1);
    const b = await launch(); await b.click("add-profile");
    await expect.poll(() => cores().length, { timeout: 20000 }).toBe(2);
    const cs = cores();
    expect(new Set(cs.map((c) => c.home)).size).toBe(2);
    expect(new Set(cs.map((c) => c.grpc)).size).toBe(2);
    expect(profiles()).toHaveLength(2);
    await a.app.stop(); await b.app.stop();
  });

  test("a prepare that fails: its words in the picker, no profile left", async () => {
    const w = await launch([], { PREPARE_FAIL: "no catalog image" });
    await w.click("add-profile");
    await expect.poll(() => w.find("picker-fault").then((i) => (shown(i) ? i.text : "")), { timeout: 15000 }).toContain("no catalog image");
    expect(profiles(), "its folder removed").toEqual([]);
    expect(cores(), "no core started").toEqual([]);
    await w.app.stop();
  });
});
