// layout.spec: nina-car as installed for the IVX image (`DESTDIR=STAGE cmake --install build-car --prefix /usr`), what
// the IVX launcher loads: the files at their frozen places, and her manifest as the launcher accepts it (ivx-hmi PR #4
// f1dac02, relayed by the IVX agent 2026-12-22): exactly id, kind, contract, mandatory true, a non-empty version, appId,
// exec (strings, the program absolute) and an optional env of NINA_* strings; unknown keys refused; no LD_* (a library
// path of her own needs a launcher of her own). And the installed nina-car itself, run as the launcher runs it.
import fs from "node:fs";
import path from "node:path";
import { test, expect, STAGE, FIXTURES } from "./car.mjs";
import { APP as QT_APP } from "../qt/qt.mjs";

test.skip(!STAGE, "no installed tree (NINA_CAR_STAGE: the DESTDIR of cmake --install build-car --prefix /usr)");

const at = (p) => path.join(STAGE, p);
const MANIFEST = "usr/share/ivx/components/nina.json";

test("her files are where the IVX image expects them", () => {
  for (const f of ["usr/bin/nina-car", "usr/lib/qt6/qml/Nina/qmldir", "usr/lib/qt6/qml/Nina/libninaview.so",
    "usr/lib/qt6/qml/Nina/libninaviewplugin.so", "usr/share/nina/www/nina-icons.js",
    "usr/share/nina/www/personas/personas.json", MANIFEST]) expect(fs.existsSync(at(f)), f).toBe(true);
  expect(fs.statSync(at("usr/bin/nina-car")).mode & 0o111, "nina-car executable").toBeTruthy();
});

test("her manifest is one the launcher accepts", () => {
  const m = JSON.parse(fs.readFileSync(at(MANIFEST), "utf8"));
  const allowed = ["id", "kind", "contract", "mandatory", "version", "appId", "exec", "env"];
  expect(Object.keys(m).filter((k) => !allowed.includes(k)), "unknown keys").toEqual([]);
  for (const k of allowed.filter((k) => k !== "env")) expect(m, k).toHaveProperty(k);
  expect(m.id).toBe("nina");
  expect(m.kind).toBe("persona");
  expect(m.contract).toBe("ivx.persona/1");
  expect(m.mandatory).toBe(true);
  expect(typeof m.version === "string" && m.version.length > 0, "version").toBe(true);
  expect(m.appId).toBe("ivx-nina");
  expect(Array.isArray(m.exec) && m.exec.length > 0 && m.exec.every((a) => typeof a === "string"), "exec").toBe(true);
  expect(m.exec[0]).toBe("/usr/bin/nina-car");
  expect(m.exec).toContain("--ivx-control");
  if (m.env !== undefined) {
    expect(typeof m.env === "object" && !Array.isArray(m.env), "env an object").toBe(true);
    for (const [k, v] of Object.entries(m.env)) {
      expect(k, "env key").toMatch(/^NINA_/);
      expect(typeof v, `env ${k}`).toBe("string");
    }
  }
});

test("the installed nina-car finds her module and her www beside her, no library path given", async ({ car }) => {
  // the launcher passes no LD_*/QML_* of hers: only Qt's own libraries may come from the environment (the test's Qt, as
  // the image's is on the system path)
  const env = { QML_IMPORT_PATH: null, QML2_IMPORT_PATH: null, NINA_ASSETS: null };
  const c = car(["--fake", FIXTURES], env, at("usr/bin/nina-car"));
  expect(await c.next()).toBe("ivx.persona/1 ready ivx-nina");
  c.send("place 1 910 64 370 336 1");
  expect(await c.next()).toBe("applied 1 910 64 370 336 1");
  const end = await c.stop();
  expect(end.code).toBe(0);
  expect(c.err.join("\n"), "her module and her faces found").not.toMatch(/module "Nina" is not installed|Cannot open|No such file/);
});

// IVX-SEC 7 (ivx-controller, 2026-12-22): no test probe in the car build. The installed nina-car and her module carry no
// probe (its environment switch's name is the probe's own mark); CONTROL: the desktop view, built with the probe, does.
test("the installed car build carries no test probe (IVX-SEC 7)", () => {
  const mark = (f) => fs.readFileSync(f).includes(Buffer.from("NINA_QT_PROBE"));
  const files = [at("usr/bin/nina-car"), ...fs.readdirSync(at("usr/lib/qt6/qml/Nina")).filter((f) => /\.so(\.|$)/.test(f)).map((f) => at(path.join("usr/lib/qt6/qml/Nina", f)))];
  for (const f of files) expect(mark(f), `a probe in ${path.relative(STAGE, f)}`).toBe(false);
  if (fs.existsSync(QT_APP)) expect(mark(QT_APP), `CONTROL: the desktop view (${QT_APP}) has the probe`).toBe(true);
});
