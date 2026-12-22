// car.mjs: nina-car, her car panel (nina-car qt/, the car build -DNINA_QT_CAR=ON), as the IVX System UI runs it: its
// own process and window, driven by the contract ivx.persona/1 on its stdin/stdout (nina-car qt/src/ivxcontrol.h).
// Her car side is gRPC only (the user, 2026-12-22): these tests use no HTTP of hers.
//
//   NINA_CAR           the car build's nina-car (default ../nina-car/qt/build-car/nina-car); none: the car tests skip
//   NINA_CAR_FIXTURES  her panel's protojson fixtures for --fake (default ../nina-car/qt/tests/fixtures)
//   NINA_CAR_STAGE     an installed tree (DESTDIR of `cmake --install build-car --prefix /usr`); none: layout skips
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";
import { test as base, expect } from "@playwright/test";

export { expect };

const here = path.dirname(fileURLToPath(import.meta.url)), repo = path.resolve(here, "..", "..");
export const CAR = process.env.NINA_CAR || path.resolve(repo, "..", "nina-car", "qt", "build-car", "nina-car");
export const FIXTURES = process.env.NINA_CAR_FIXTURES || path.resolve(repo, "..", "nina-car", "qt", "tests", "fixtures");
export const STAGE = process.env.NINA_CAR_STAGE || "";
export const absent = !fs.existsSync(CAR) ? `nina-car is not built (no ${CAR}; NINA_CAR)`
  : !fs.existsSync(path.join(FIXTURES, "state.protojson.json")) ? `no fixtures (no ${FIXTURES}; NINA_CAR_FIXTURES)` : "";

// the IVX System UI's persona region on the 1280x400 display (ivx-hmi PersonaPanel): 370x336 at (910,64)
export const REGION = { x: 910, y: 64, w: 370, h: 336 };

// component: nina-car under the contract, as the System UI starts it: its lines read, the System UI's sent
// env: added to the test's; a key given null is taken out
function component(args, env = {}, bin = CAR) {
  const e = { ...process.env, QT_QPA_PLATFORM: "offscreen", QT_QUICK_BACKEND: "software", ...env };
  for (const k of Object.keys(e)) if (e[k] === null) delete e[k];
  const p = spawn(bin, ["--ivx-control", ...args], {
    env: e,
    stdio: ["pipe", "pipe", "pipe"],
  });
  const out = [], err = [], waiting = [];
  readline.createInterface({ input: p.stdout }).on("line", (l) => {
    out.push(l);
    const w = waiting.shift();
    if (w) w.ok(l);
  });
  readline.createInterface({ input: p.stderr }).on("line", (l) => err.push(l));
  let read = 0; // lines of out already taken by next()
  const c = {
    p, out, err,
    // next: its next stdout line (the contract's only), "" when none comes within ms
    next: (ms = 10000) => new Promise((ok) => {
      if (read < out.length) return ok(out[read++]);
      const w = { ok: (l) => { read++; clearTimeout(t); ok(l); } };
      const t = setTimeout(() => { waiting.splice(waiting.indexOf(w), 1); ok(""); }, ms);
      waiting.push(w);
    }),
    send: (line) => p.stdin.write(line + "\n"),
    place: (rev, r, visible) => c.send(`place ${rev} ${r.x} ${r.y} ${r.w} ${r.h} ${visible ? 1 : 0}`),
    // stop: stdin closed (the System UI's stop); → {code, signal, ms}
    stop: () => new Promise((ok) => {
      const t0 = Date.now();
      if (p.exitCode !== null) return ok({ code: p.exitCode, signal: p.signalCode, ms: 0 });
      p.once("exit", (code, signal) => ok({ code, signal, ms: Date.now() - t0 }));
      p.stdin.end();
      setTimeout(() => p.kill("SIGKILL"), 3000); // the System UI kills it after 1 s; here a hung one ends the test
    }),
  };
  return c;
}

export const test = base.extend({
  // car: a factory of components (each stopped at the test's end, its stderr attached when the test failed)
  car: async ({}, use, info) => {
    const all = [];
    await use((args = ["--fake", FIXTURES], env, bin) => { const c = component(args, env, bin); all.push(c); return c; });
    for (const c of all) {
      if (info.status !== info.expectedStatus) await info.attach("nina-car.log", { body: [...c.out, "--- stderr", ...c.err].join("\n"), contentType: "text/plain" });
      if (c.p.exitCode === null) c.p.kill("SIGKILL");
    }
  },
});
