// nina.mjs: the tests' fixture. Each test gets its own fake panel (fake/panel.mjs) with the fixture state, and a page
// that may reach nothing but that panel: every other address (YouTube, Google, Home Assistant's :8123) is refused and
// listed in nina.outside. Errors thrown in her pages are collected; a test ends failing on any it did not expect.
import { test as base, expect } from "@playwright/test";
import { startPanel, fixture } from "../fake/panel.mjs";
import { micArgs } from "./audio.mjs";

export { expect };

export const test = base.extend({
  // the state the panel starts with: a test overrides it with test.use({ state: … }) or changes panel.state
  state: [fixture(), { option: true }],
  // a recording (audio/…) as the browser's microphone: the test gets a browser of its own (tests/audio.mjs: mic)
  micFile: [null, { option: true }],
  // her screen as Nina Pocket shows it (the phone project): the app's bridge (window.NinaApp, MainActivity.NinaApp) faked
  // in every frame, one state for all (the app's one Java object); her screen opened as nina-live mobile/persona.go opens it
  phone: [false, { option: true }],
  // her panel's /api/state answered this many ms late (fake/panel.mjs slowState): a busy machine
  slowState: [0, { option: true }],

  page: async ({ page, micFile, playwright, viewport, locale, timezoneId }, use) => {
    if (!micFile) return use(page);
    const browser = await playwright.chromium.launch({ args: micArgs(micFile) });
    const ctx = await browser.newContext({ viewport, locale, timezoneId, permissions: ["microphone"] });
    await use(await ctx.newPage());
    await browser.close();
  },

  panel: async ({ state, phone, slowState }, use) => {
    const p = await startPanel({ state: phone ? phoneState(state) : state, slowState });
    if (!p.dirs.www) throw new Error("her screens' files not found: set NINA_WWW to nina-kiosk's ha-ui/www/nina (no ../nina-kiosk beside this checkout)");
    await use(p);
    await p.close();
  },

  nina: async ({ page, panel, phone }, use, info) => {
    const outside = [], errors = [];
    if (phone) await page.addInitScript(fakeApp);
    await page.route((url) => !url.href.startsWith(panel.url), (r) => { outside.push(r.request().url()); return r.abort("blockedbyclient"); });
    page.on("pageerror", (e) => errors.push(`${e.name}: ${e.message}`));
    // her pages' reads of her panel still under way (not her events' stream, which stays open): her screens take her
    // state from /api/state when they start and again when the stream opens, so an answer still on its way lands after
    // a status the test sends, and puts the older status back (status.spec, 2026-12-14: no cloud under load)
    const reading = new Set();
    const read = (r) => r.url().startsWith(panel.url + "/api/") && !r.url().includes("/api/events");
    page.on("request", (r) => { if (read(r)) reading.add(r); });
    for (const k of ["requestfinished", "requestfailed"]) page.on(k, (r) => reading.delete(r));
    const n = {
      panel, outside, errors,
      url: (p) => panel.url + p,
      // her screen (shell.html) with her face's animation as CSS only (no WebGL: the same everywhere)
      open: async (q = phone ? PHONE_QUERY : "") => { await page.goto(panel.url + "/nina/shell.html?parallax=0" + (q ? "&" + q : "")); return n; },
      // the phone's app (phone project): its state (mic, voice, radio) and the calls her pages made to it, in order
      app: {
        state: () => page.evaluate(() => ({ ...window.__ninaApp.state })),
        calls: (name) => page.evaluate((m) => window.__ninaApp.calls.filter((c) => !m || c[0] === m), name),
        set: (name, on) => page.evaluate(([k, v]) => { window.__ninaApp.state[k] = v; }, [name, on]), // as the app itself would
      },
      // her side page by itself (side.html), on a page (home, settings…)
      side: async (pg = "home", q = "") => { await page.goto(`${panel.url}/nina/side.html?page=${pg}${q ? "&" + q : ""}`); return n; },
      card: page.locator("nina-card"),
      // her side page in the shell's frame
      frame: page.frameLocator("#ha"),
      // waits for her side page in the shell's frame to be ready (its tabs built, her tools' pages known)
      sideReady: async () => {
        await expect.poll(async () => { const f = page.frames().find((x) => x.url().includes("/nina/side.html"));
          return !!f && f.evaluate(() => typeof window.ninaOpenFor === "function").catch(() => false); },
        { message: "her side page ready" }).toBe(true);
      },
      // waits for her events' stream to be open on the screens (n of them), and her pages' reads of her panel answered
      // and taken in: what the test sends after it is the newest they have (a status sent sooner was overwritten by
      // /api/state's older answer)
      connected: async (count = 1) => {
        await expect.poll(() => panel.screens, { message: "her screens connected to her events" }).toBeGreaterThanOrEqual(count);
        await expect.poll(() => reading.size, { message: "her pages' reads of her panel answered" }).toBe(0);
        await page.evaluate(() => new Promise((ok) => setTimeout(() => requestAnimationFrame(() => ok()), 0))); // their answers' handlers run
      },
    };
    await use(n);
    if (n.errors.length && !info.annotations.some((a) => a.type === "page-errors-expected"))
      throw new Error("errors in her pages:\n" + n.errors.join("\n"));
  },
});

// the page nina-live mobile/persona.go opens in the app (fmobile.SetPanel)
export const PHONE_QUERY = "remote&fps=20,8&lite&scale=0.7";

// the phone's plugins (nina-live mobile/nina.yaml: google-services and the app's own, nina-android; no Home Assistant,
// no WhatsApp, no host): the fixture's state with those
export function phoneState(state) {
  const s = structuredClone(state), set = s.facts.settings;
  set.plugins = (set.plugins || []).filter((p) => p.name === "google-services");
  set.plugins.push({ name: "nina-android", title: "Android", web: "/plugins/nina-android/",
    cards: { plugin: "nina-android", title: "Android", modules: ["android-card.js"], pages: [], home: [], settings: [["nina-android-card", {}]], tools: {} } });
  return s;
}

// the app's bridge (nina-pocket MainActivity.NinaApp, a @JavascriptInterface in every frame): get/set its mic, voice and
// radio, say and hush (Android's text-to-speech), open (the system browser), rotate (the screen), near (a place's
// pairing). One state and one call list, on the top window, for every frame (one Java object in the app)
function fakeApp() {
  const top = (() => { try { return window.top.document && window.top; } catch { return window; } })();
  top.__ninaApp ||= { state: { mic: false, voice: true, radio: false }, calls: [] };
  const A = () => top.__ninaApp, call = (...c) => { A().calls.push(c); };
  window.__ninaApp = A();
  window.NinaApp = {
    get: (name) => !!A().state[name],
    set: (name, on) => { call("set", name, !!on); A().state[name] = !!on; },
    say: (text) => { call("say", text); return true; },
    hush: () => call("hush"),
    open: (url) => call("open", url),
    rotate: (to) => call("rotate", to),
    // as the app's arm64 builds answer (MainActivity.near): the owner's phone available, its background switches as set
    near: () => JSON.stringify({ available: true, background: !!A().state.background, listen: !!A().state.listen, places: [], state: "off", wake_word: false }),
    nearPair: (text) => { call("nearPair", text); return ""; },
    nearScan: () => call("nearScan"),
    nearUnpair: (place) => call("nearUnpair", place),
  };
}
