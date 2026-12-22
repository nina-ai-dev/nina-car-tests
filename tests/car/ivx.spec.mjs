// ivx.spec: nina-car as the IVX System UI's mandatory persona component (contract ivx.persona/1; ivx-hmi
// system-ui/PersonaComponent.h): what the System UI relies on, end to end against the built binary. Her ready line with
// her app id; a placement shown is applied once a frame shows it, at the region; minimized, applied at once, her
// process the same; the System UI's newest revision wins; lines not the contract's are ignored; stdin closed, she ends
// within 1 s, by herself (exit 0). Each with her panel faked (--fake) and with her conversation running (--talk).
// The launcher's rules (ivx-hmi PR #4 f1dac02, relayed by the IVX agent 2026-12-22): applied answers the latest place,
// with its visibility and, shown, exactly its rectangle; within 2 s; lines up to 256 bytes; one ready line only;
// nothing on stdout but the contract's lines (anything else gets her restarted); logs on stderr.
import { test, expect, absent, REGION, FIXTURES } from "./car.mjs";

test.skip(!!absent, absent);

const applied = (rev, r, v) => `applied ${rev} ${r.x} ${r.y} ${r.w} ${r.h} ${v}`;
const HIDDEN = { x: 0, y: 0, w: 0, h: 0 };

test("she says ready with her app id once her window exists, and nothing else on her stdout", async ({ car }) => {
  const c = car();
  expect(await c.next()).toBe("ivx.persona/1 ready ivx-nina");
  expect(await c.next(1500)).toBe(""); // unplaced: she shows nothing and says nothing more
});

test("her stdout holds the contract's lines only, each at most 256 bytes, one ready line, through a conversation", async ({ car }) => {
  const c = car(["--fake", FIXTURES, "--talk"]);
  await c.next();
  c.place(1, REGION, true); await c.next();
  c.place(2, HIDDEN, false); await c.next();
  c.place(3, REGION, true); await c.next();
  await new Promise((r) => setTimeout(r, 1500)); // her conversation goes on (--talk): her logs, if any, on stderr
  await c.stop();
  const contract = /^(ivx\.persona\/1 ready \S+|applied \d+ -?\d+ -?\d+ \d+ \d+ [01])$/;
  for (const l of c.out) {
    expect(l, "a line not the contract's").toMatch(contract);
    expect(Buffer.byteLength(l + "\n")).toBeLessThanOrEqual(256);
  }
  expect(c.out.filter((l) => / ready /.test(l))).toHaveLength(1);
});

test("placed in the persona region: applied there after a frame; minimized: applied at once; shown again: the same process", async ({ car }) => {
  const c = car(["--fake", FIXTURES, "--talk"]);
  expect(await c.next()).toMatch(/ ready /);
  const pid = c.p.pid;
  const t1 = Date.now();
  c.place(1, REGION, true);
  expect(await c.next()).toBe(applied(1, REGION, 1));
  expect(Date.now() - t1).toBeLessThan(2000); // the launcher restarts a window silent for 2 s (ivx-hmi f1dac02)
  c.place(2, HIDDEN, false); // the System UI minimized: `place <rev> 0 0 0 0 0`
  const t0 = Date.now();
  expect(await c.next()).toBe(applied(2, HIDDEN, 0));
  expect(Date.now() - t0).toBeLessThan(1000); // at once: no frame comes for a hidden window
  c.place(3, REGION, true);
  expect(await c.next()).toBe(applied(3, REGION, 1));
  expect(c.p.pid).toBe(pid);
  expect(c.p.exitCode).toBeNull(); // hidden, she ran on
});

test("a newer placement before a frame: the newest revision is the one applied", async ({ car }) => {
  const c = car();
  await c.next();
  c.send(`place 1 ${REGION.x} ${REGION.y} ${REGION.w} ${REGION.h} 1\nplace 2 0 0 0 0 0`);
  // the System UI ignores an applied revision older than its last (PersonaComponent::readLines): the last word is 2
  const lines = [await c.next(), await c.next(1500)].filter(Boolean);
  expect(lines.at(-1)).toBe(applied(2, HIDDEN, 0));
});

test("lines that are not the contract's change nothing", async ({ car }) => {
  const c = car();
  await c.next();
  for (const l of ["hello", "place", "place x 1 2 3 4 1", "place 4 1 2 3 4 2", "place 5 1 2 3 4", "PLACE 6 1 2 3 4 1",
    "place " + "0".repeat(280) + "7 1 1 50 50 1"]) c.send(l); // the last: over 256 bytes
  expect(await c.next(1500)).toBe("");
  c.place(8, REGION, true);
  expect(await c.next()).toBe(applied(8, REGION, 1));
});

test("stdin closed: she ends within 1 s, by herself, shown or hidden", async ({ car }) => {
  for (const shown of [true, false]) {
    const c = car(["--fake", FIXTURES, "--talk"]);
    await c.next();
    c.place(1, shown ? REGION : HIDDEN, shown);
    await c.next();
    const end = await c.stop();
    expect(end.signal, `shown ${shown}`).toBeNull();
    expect(end.code, `shown ${shown}`).toBe(0);
    expect(end.ms, `shown ${shown}`).toBeLessThan(1000);
  }
});

test("her app id from --app-id", async ({ car }) => {
  const c = car(["--fake", FIXTURES, "--app-id", "nina-test"]);
  expect(await c.next()).toBe("ivx.persona/1 ready nina-test");
});

test("with her panel unreachable (--panel to no socket) she still says ready and follows placements", async ({ car }) => {
  const c = car(["--panel", "unix:/nonexistent/nina-car-tests.sock"]);
  expect(await c.next()).toBe("ivx.persona/1 ready ivx-nina");
  c.place(1, REGION, true);
  expect(await c.next()).toBe(applied(1, REGION, 1));
});
