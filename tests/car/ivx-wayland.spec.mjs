// ivx-wayland.spec: ivx.persona/1 under Wayland, where her window's position cannot be observed (agl-compositor v11
// has no geometry event). The user's decision (2026-12-22, "as recommended"): (b) now, (a) upstream. Under the wayland
// platform her ready line ends in nopos, and each applied line carries "-" for x and y, with her real width, height and
// visibility. The launcher's reading (ivx-hmi PR #4 59cf576, NINA-P10, relayed by the IVX agent 2026-12-22) is mirrored
// here. These are failures: under Wayland, a ready line without nopos, or numbers after nopos; any ready flag but
// nopos; "-" without nopos; a wrong size. Off Wayland, ivx.spec holds: no flag, and numbers.
//
// Runs her under a headless weston (WESTON, else weston on PATH). Skipped without a compositor, or while the built
// nina-car has no nopos (before revisor's step). Under NINA_REQUIRE_WAYLAND (this repo's CI, which installs weston), a
// missing compositor is a failure; NINA_REQUIRE_ALL alone does not ask for one (nina-car's CI has none yet).
import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test, expect, absent, REGION, FIXTURES, CAR } from "./car.mjs";

const which = (b) => { try { return execFileSync("sh", ["-c", `command -v ${b}`]).toString().trim(); } catch { return ""; } };
const WESTON = process.env.WESTON || which("weston");
// nopos: the word in the built binary, as Latin-1 or as UTF-16 (a QString literal)
const hasNopos = () => {
  if (!fs.existsSync(CAR)) return false;
  const b = fs.readFileSync(CAR);
  return b.includes(Buffer.from("nopos", "latin1")) || b.includes(Buffer.from("nopos", "utf16le"));
};
const noWeston = absent ? absent : !WESTON && !process.env.NINA_REQUIRE_WAYLAND ? "no weston for a headless Wayland (WESTON)" : "";
const skip = noWeston || (!hasNopos() ? `this nina-car has no nopos yet (${CAR})` : "");

const HIDDEN = { x: 0, y: 0, w: 0, h: 0 };
const READY = /^ivx\.persona\/1 ready (\S+)(?: (.*))?$/;
const APPLIED = /^applied (\d+) (\S+) (\S+) (\d+) (\d+) ([01])$/;

// wl: a headless weston of the test's own, and the env that puts her on it
let wl;
function onWeston() {
  test.beforeEach(async () => {
    expect(WESTON, "a compositor (NINA_REQUIRE_WAYLAND)").not.toBe("");
    const run = fs.mkdtempSync("/tmp/ncw");
    fs.chmodSync(run, 0o700);
    const socket = "wayland-nct";
    const p = spawn(WESTON, ["--backend=headless", `--socket=${socket}`, "--idle-time=0", "--width=1280", "--height=400"],
      { env: { ...process.env, XDG_RUNTIME_DIR: run }, stdio: ["ignore", "ignore", "pipe"] });
    const err = [];
    p.stderr.on("data", (b) => err.push(b.toString()));
    await expect.poll(() => fs.existsSync(path.join(run, socket)) || p.exitCode !== null, { message: "weston's socket", timeout: 15000 }).toBe(true);
    expect(p.exitCode, `weston ended: ${err.join("").slice(-400)}`).toBeNull();
    wl = { p, run, env: { QT_QPA_PLATFORM: "wayland", WAYLAND_DISPLAY: socket, XDG_RUNTIME_DIR: run } };
  });
  test.afterEach(async () => {
    if (!wl) return;
    wl.p.kill("SIGTERM");
    await new Promise((ok) => { if (wl.p.exitCode !== null) ok(); else wl.p.once("exit", ok); setTimeout(ok, 3000); });
    fs.rmSync(wl.run, { recursive: true, force: true });
    wl = null;
  });
}

// CONTROL: the harness itself (weston headless, Qt's wayland platform) brings her up, whatever her nopos
test.describe("CONTROL: her window on a headless weston", () => {
  test.skip(!!noWeston, noWeston);
  test.setTimeout(60_000);
  onWeston();
  test("she starts on the wayland platform and says ready", async ({ car }) => {
    const c = car(["--fake", FIXTURES], wl.env);
    const l = await c.next();
    expect(l, `her ready line (stderr: ${c.err.slice(-5).join(" | ")})`).toMatch(READY);
  });
});

test.describe("ivx.persona/1 under Wayland: nopos", () => {
  test.skip(!!skip, skip);
  test.setTimeout(60_000);
  onWeston();

  test("her ready line ends in nopos, and nothing after it", async ({ car }) => {
    const c = car(["--fake", FIXTURES], wl.env);
    const l = await c.next();
    expect(l, "her ready line, under Wayland").toBe("ivx.persona/1 ready ivx-nina nopos");
    expect(await c.next(1500)).toBe(""); // unplaced: nothing more
  });

  test("applied: '-' for x and y, her real size and visibility; shown, hidden, shown again", async ({ car }) => {
    const c = car(["--fake", FIXTURES, "--talk"], wl.env);
    expect(await c.next()).toMatch(/ nopos$/);
    const t1 = Date.now();
    c.place(1, REGION, true);
    expect(await c.next(), "shown: the region's size, no position").toBe(`applied 1 - - ${REGION.w} ${REGION.h} 1`);
    expect(Date.now() - t1).toBeLessThan(2000);
    c.place(2, HIDDEN, false);
    expect(await c.next(), "hidden").toMatch(/^applied 2 - - \d+ \d+ 0$/);
    c.place(3, REGION, true);
    expect(await c.next()).toBe(`applied 3 - - ${REGION.w} ${REGION.h} 1`);
  });

  test("every line is the contract's under nopos: one ready with nopos only, no applied with numbers for x or y", async ({ car }) => {
    const c = car(["--fake", FIXTURES, "--talk"], wl.env);
    await c.next();
    c.place(1, REGION, true); await c.next();
    c.place(2, HIDDEN, false); await c.next();
    c.place(3, { x: 0, y: 0, w: 640, h: 200 }, true); await c.next();
    await new Promise((r) => setTimeout(r, 1000));
    await c.stop();
    const ready = c.out.filter((l) => READY.test(l));
    expect(ready).toHaveLength(1);
    expect(ready[0].match(READY)[2], "the ready flag: nopos, and only it").toBe("nopos");
    for (const l of c.out.filter((x) => !READY.test(x))) {
      const m = l.match(APPLIED);
      expect(m, `a line not the contract's: ${l}`).not.toBeNull();
      expect([m[2], m[3]], `numbers after nopos: ${l}`).toEqual(["-", "-"]);
    }
    expect(c.out.at(-1)).toBe("applied 3 - - 640 200 1");
  });
});
