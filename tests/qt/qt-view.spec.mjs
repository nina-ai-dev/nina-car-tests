// qt-view.spec: her Qt view by itself (nina-car qt/, its probe: qt.mjs), on her panel's gRPC before the fake panel:
// her catalog's elements in a plugin's card from its data, her settings, her one panel (her face's: Home and Settings
// over it, the user 2026-12-21) with her tools' cards over her face, and her cards and controls reached with Tab and
// Return (a rotary binding moves as Tab does). Her two views on one presenter: views.spec.mjs.
import fs from "node:fs";
import path from "node:path";
import { test, expect, absent } from "./qt.mjs";
import { pluginWeb } from "../../fake/paths.mjs";

const [W, H] = (process.env.NINA_QT_SIZE || "450x800").split("x").map(Number); // her panel (qt.mjs NINA_QT_SIZE)
const search = (panel) => panel.emit({ ev: "tool", name: "web_search", args: { q: "news" }, result: { status: "ok", text: "Three things happened today." } });
const timer = (panel) => panel.emit({ ev: "tool", name: "timer", args: { minutes: 5, label: "tea" }, result: { status: "ok", text: "tea, 5 minutes" } });
const shown = (i) => !!i && i.visible;
const inside = (i) => i.x >= 0 && i.y >= 0 && i.x + i.w <= W + 0.5 && i.y + i.h <= H + 0.5;
const hostCalls = (panel) => panel.did("plugin_call").map((c) => JSON.parse(c.arg)).filter((a) => a.plugin === "host");
// focused: the objectName of the item that has her focus (the innermost: the last in the probe's order)
const focused = async (qt) => (await qt.items()).filter((i) => i.focus).map((i) => i.name).at(-1) ?? null;
// tabTo: Tab until NAME has the focus (at most n presses); the names passed on the way
async function tabTo(qt, name, n = 60) {
  const seen = [];
  for (let i = 0; i < n; i++) {
    const f = await focused(qt);
    if (f === name) return seen;
    seen.push(f);
    await qt.key("Tab");
  }
  throw new Error(`Tab never reached ${name}: ${seen.join(" → ")}`);
}

test.describe("her Qt view", () => {
  test.skip(!!absent, absent);

  // her conversation in her lower part (the user, 2026-12-21: "we use only lower part to show the dialog progress";
  // "dialog is inverted, everything on the left part and upside down"; a long line of the person's not seen whole):
  // the newest at the bottom, the person's on the right and hers on the left, each line whole, all of it below her
  // face's middle; the oldest let go past 20. CONTROL: before anything is said, no chat
  // her sign-in after the window read her state (her setup's end): her account comes with her settings event, and
  // her setup moves to her settings as "Set her up again" (the user, 2026-12-21: "after first setup, this button
  // should migrate in the settings"). CONTROL: before it, "Set her up"
  test("signed in after start: her account known, her setup again in her settings", async ({ panel, qt }) => {
    await qt.click("page-settings");
    await expect.poll(() => qt.find("panel-setup").then((i) => i?.text), { message: "CONTROL: not yet set up" }).toBe("Set her up");
    panel.emit({ ev: "settings", account: "someone@example.org", plugins: panel.state.facts?.settings?.plugins || [] });
    await expect.poll(() => qt.find("panel-setup").then((i) => i?.text), { message: "her setup, again" }).toBe("Set her up again");
  });

  // her reply grows in her line while she speaks it (the user, 2026-12-21: "in the web interface it appears gradually
  // while she speaks"): her "said" pieces, typed over gRPC, one line from the first piece; reply_done, the whole, in
  // the same line. CONTROL: the person's next turn starts her next reply's line anew
  test("her reply grows in the chat as she speaks it, one line", async ({ panel, qt }) => {
    await expect.poll(() => qt.find("view-nina").then(shown)).toBe(true);
    panel.emit({ ev: "turn", text: "what time is it" });
    await expect.poll(() => qt.find("you:0").then((i) => i?.text)).toBe("what time is it");
    panel.emit({ ev: "said", text: "It is " });
    await expect.poll(() => qt.find("nina:1").then((i) => i?.text), { message: "her first piece, shown" }).toBe("It is");
    panel.emit({ ev: "said", text: "nine in the evening." });
    await expect.poll(() => qt.find("nina:1").then((i) => i?.text), { message: "grown" }).toBe("It is nine in the evening.");
    panel.emit({ ev: "reply_done", said: "It is nine in the evening.", audio: true });
    panel.emit({ ev: "turn", text: "thanks" });
    await expect.poll(() => qt.find("you:2").then((i) => i?.text), { message: "her reply one line: the next is the person's" }).toBe("thanks");
    panel.emit({ ev: "said", text: "You're welcome." });
    await expect.poll(() => qt.find("nina:3").then((i) => i?.text), { message: "CONTROL: her next reply, a new line" }).toBe("You're welcome.");
    expect(await qt.find("nina:1").then((i) => i?.text)).toBe("It is nine in the evening.");
  });

  test("her conversation: in her lower part, the newest at the bottom, the person's right and hers left, whole", async ({ panel, qt }) => {
    await expect.poll(() => qt.find("view-nina").then(shown)).toBe(true);
    expect(shown(await qt.find("chat")), "CONTROL: nothing said yet, no chat").toBe(false);
    const long = "So the idea was always to have parts of the system in plugins that we can iterate on faster, and test them one by one";
    for (let i = 0; i < 12; i++) {
      panel.emit({ ev: "turn", text: i === 11 ? long : `question ${i}` });
      panel.emit({ ev: "reply_done", said: `answer ${i}`, audio: true });
    }
    panel.emit({ ev: "turn", text: long });
    await expect.poll(() => qt.find("you:19").then((i) => i?.text), { message: "the last line, the 20th kept" }).toBe(long);
    const chat = await qt.find("chat"), you = await qt.find("you:19"), her = await qt.find("nina:18");
    expect(chat.y, "below her face's middle").toBeGreaterThanOrEqual(H * 0.5);
    expect(you.y + you.h, "the newest at the bottom of the chat").toBeGreaterThan(chat.y + chat.h - 4);
    expect(you.y + you.h, "the newest whole in it, not cut at its bottom").toBeLessThanOrEqual(chat.y + chat.h + 1);
    expect(her.y + her.h, "hers, before it, above it").toBeLessThanOrEqual(you.y + 1);
    const yours = await qt.find("you:19"), bubbles = (await qt.items()).filter((i) => i.name === "text" && i.visible);
    const last = bubbles.reduce((a, b) => (b.y > a.y ? b : a));
    expect(last.x + last.w, "the person's on the right").toBeGreaterThan(chat.x + chat.w * 0.7);
    expect(last.h, "the long line whole: wrapped, not cut").toBeGreaterThan(30);
    const hers = bubbles.filter((b) => b.y < last.y).reduce((a, b) => (b.y > a.y ? b : a));
    expect(hers.x, "hers on the left").toBeLessThan(chat.x + chat.w * 0.2);
    expect(yours.text).toBe(long);
    expect(await qt.find("you:0").then((i) => i?.text), "the oldest let go past 20").not.toBe("question 0");
  });

  test("a plugin's card from its data: each element of hers by its name, its values the card's", async ({ panel, qt }) => {
    test.skip(!pluginWeb("host"), "the host plugin's checkout is not here");
    await qt.click("page-settings");
    await expect.poll(() => qt.text("card-host")).toBe("This machine");
    await expect.poll(() => qt.find("host.supervise").then((i) => !!i), { message: "its elements, from ui_card" }).toBe(true); // after its title
    const it = Object.fromEntries((await qt.items()).map((i) => [i.name, i]));
    expect(it["host.supervise"]?.checked, "a toggle, on").toBe(true);
    expect(it["host.limit"]?.text, "a number field").toBe("75");
    expect(it["host.every"]?.text).toBe("30");
    expect(it["host.zone"]?.text, "a select: its option's words").toBe("the warmest");
    expect(it["host.name"], "a text field").toBeTruthy();
    expect(it["host.button.Save"], "a button").toBeTruthy();
    expect(it["host.button.Read now"], "a ghost button").toBeTruthy();
    expect(it["heading:Its sensors"], "a heading").toBeTruthy();
    expect(Object.keys(it).filter((n) => n.startsWith("host.button.Remove.")), "a list item's own button").toHaveLength(1);
    expect(it["code:host_pairing"]?.visible, "a code: none before its event").toBe(false);
  });

  test("a plugin's card: what is typed stays through its redraw; an act's args over its values; its code from its own event", async ({ panel, qt }) => {
    test.skip(!pluginWeb("host"), "the host plugin's checkout is not here");
    await qt.click("page-settings");
    await expect.poll(() => qt.text("card-host")).toBe("This machine");
    await qt.fill("host.limit", "70");
    const golden = JSON.parse(fs.readFileSync(path.join(pluginWeb("host"), "..", "plugin", "testdata", "card.golden.json"), "utf8"));
    panel.emit({ ev: "plugin", plugin: "host", event: "ui_card", ...golden, sub: "a new reading" }); // its reading, 30 s later
    await expect.poll(() => qt.items().then((is) => is.some((i) => i.name === "sub" && i.visible && i.text === "a new reading")),
      { message: "its card redrawn" }).toBe(true);
    expect(await qt.text("host.limit"), "what the person typed, kept").toBe("70");
    const remove = (await qt.names("host.button.Remove."))[0];
    await qt.click(remove);
    await expect.poll(() => hostCalls(panel).at(-1)?.path).toBe("/ui/unpair");
    const item = remove.slice("host.button.Remove.".length);
    expect(hostCalls(panel).at(-1).body, "the act's args over the card's values").toMatchObject({ name: item, limit: "70" });
    panel.emit({ ev: "plugin", plugin: "host", event: "host_pairing", qr: "data:image/png;base64,iVBORw0KGgo=", text: "pair:abc" });
    await expect.poll(() => qt.find("code:host_pairing").then((i) => i?.visible), { message: "the code, from its own event" }).toBe(true);
    expect(await qt.text("code-text")).toBe("pair:abc");
  });

  test("her settings: her preferences as her state's choices say, each set over SetPrefs", async ({ panel, qt }) => {
    await qt.click("page-settings");
    await expect.poll(() => qt.text("pref-narration")).toBe("important");
    expect((await qt.find("pref-mic"))?.checked).toBe(false);
    expect((await qt.find("pref-voice"))?.checked).toBe(true);
    expect(await qt.text("pref-voice_name")).toBe("Zephyr");
    expect(await qt.find("pref-wake_word"), "no wake word on this device (her choices: none)").toBeNull();
    await qt.click("pref-mic");
    await expect.poll(() => panel.state.prefs.mic, { message: "SetPrefs {mic: true}" }).toBe(true);
    await expect.poll(() => qt.find("pref-mic").then((i) => i?.checked)).toBe(true);
    panel.state.prefs.narration = "info";
    panel.emit({ ev: "prefs", prefs: panel.state.prefs }); // another screen's change: told to every screen
    await expect.poll(() => qt.text("pref-narration"), { message: "her prefs event" }).toBe("info");
  });

  test("one panel, her face's: ⌂ lays her home page over her face, the gear her settings, her name her face again", async ({ panel, qt }) => {
    await expect.poll(() => qt.find("view-nina").then(shown), { message: "her face first" }).toBe(true);
    const pagesHidden = async (when) => { for (const n of ["view-home", "view-settings", "page-nina"]) expect(shown(await qt.find(n)), `${n} over her face ${when}`).toBe(false); };
    await pagesHidden("at her start");
    for (const n of ["page-home", "page-settings", "face-mic", "face-voice", "say"]) {
      const i = await qt.find(n);
      expect(shown(i) && inside(i), `${n} shown inside ${W}×${H}: ${JSON.stringify(i)}`).toBe(true);
    }
    search(panel);
    await expect.poll(() => qt.find("guest-open").then((i) => shown(i) && i.text), { message: "a tool's card over her face" }).toBe("Info");
    const card = await qt.find("guest-open");
    expect(inside(card) && card.y + card.h > H / 2, `over her lower half: ${JSON.stringify(card)}`).toBe(true);
    await qt.click("page-home");
    await expect.poll(() => qt.find("view-home").then(shown), { message: "⌂: her home page" }).toBe(true);
    expect(shown(await qt.find("view-nina")), "in her space: her face gone under it").toBe(false);
    expect(shown(await qt.find("clock")), "her home page's clock").toBe(true);
    expect(shown(await qt.find("page-nina")), "her name, to come back").toBe(true);
    await qt.click("page-settings");
    await expect.poll(() => qt.find("view-settings").then(shown), { message: "the gear: her settings" }).toBe(true);
    expect(shown(await qt.find("view-home"))).toBe(false);
    expect(shown(await qt.find("pref-voice")), "her prefs on it").toBe(true);
    await qt.click("page-nina");
    await expect.poll(() => qt.find("view-nina").then(shown), { message: "her name: her face again" }).toBe(true);
    await pagesHidden("after her name");
    expect(await qt.text("guest-open"), "her card still over her face").toBe("Info");
    await qt.click("page-home");
    await expect.poll(() => qt.find("view-home").then(shown)).toBe(true);
    await qt.click("page-home"); // ⌂ again: her face
    await expect.poll(() => qt.find("view-nina").then(shown), { message: "⌂ again: her face" }).toBe(true);
  });

  test("her tools' cards over her face: the open one and the glyphs inside her panel; a glyph opens, ↘ docks, × closes", async ({ panel, qt }) => {
    search(panel);
    await expect.poll(() => qt.find("guest-open").then((i) => shown(i) && i.text)).toBe("Info");
    timer(panel);
    await expect.poll(() => qt.find("guest-open").then((i) => shown(i) && i.text), { message: "her core opened the timer's" }).toBe("Timer");
    for (const n of ["guest-open", "glyph-info", "glyph-timers", "guest-dock", "guest-close"]) {
      const i = await qt.find(n);
      expect(shown(i), `${n} shown`).toBe(true);
      expect(inside(i), `${n} inside ${W}×${H}: ${JSON.stringify(i)}`).toBe(true);
    }
    await qt.click("glyph-info");
    await expect.poll(() => panel.state.facts.screen.openGuest, { message: "a glyph's tap: its card open" }).toBe("info");
    await expect.poll(() => qt.text("guest-open")).toBe("Info");
    await qt.click("guest-dock");
    await expect.poll(() => panel.state.facts.screen.openGuest ?? null, { message: "↘: docked" }).toBe(null);
    await expect.poll(() => qt.find("guest-open").then(shown)).toBe(false);
    expect(shown(await qt.find("glyph-info")), "its glyph stays").toBe(true);
    await qt.click("glyph-info");
    await expect.poll(() => qt.text("guest-open")).toBe("Info");
    await qt.click("guest-close");
    await expect.poll(() => Object.keys(panel.state.facts.screen.guests || {}).includes("info"), { message: "×: dropped" }).toBe(false);
    await expect.poll(() => qt.find("glyph-info").then(shown)).toBe(false);
    expect(shown(await qt.find("glyph-timers")), "the other card stays").toBe(true);
  });

  test("Tab moves through her pages, her cards' controls and the glyphs; Return acts", async ({ panel, qt }) => {
    search(panel);
    await expect.poll(() => qt.find("guest-open").then((i) => shown(i) && i.text)).toBe("Info");
    expect(await focused(qt), "her focus starts on her pages").toBe("page-home");
    const passed = await tabTo(qt, "glyph-info");
    for (const n of ["page-settings", "face-mic", "guest-dock"]) expect(passed, `Tab passes ${n}`).toContain(n);
    await qt.key("Return"); // the open card's glyph: docked
    await expect.poll(() => panel.state.facts.screen.openGuest ?? null, { message: "Return on a glyph" }).toBe(null);
    await expect.poll(() => qt.find("glyph-info").then((i) => shown(i) && !!i.focus), { message: "the glyph, drawn anew, keeps her focus" }).toBe(true);
    await new Promise((r) => setTimeout(r, 300)); // its redraw settled
    expect(await focused(qt), "her focus, after the redraw: Tab goes on from the glyph").toBe("glyph-info");
    await tabTo(qt, "page-settings");
    await qt.key("Return");
    await expect.poll(() => qt.find("view-settings").then(shown), { message: "Return on a page's button" }).toBe(true);
    test.skip(!pluginWeb("host"), "the host plugin's checkout is not here");
    await expect.poll(() => qt.text("card-host")).toBe("This machine");
    await tabTo(qt, "host.button.Save");
    await qt.key("Return");
    await expect.poll(() => hostCalls(panel).at(-1)?.path, { message: "Return on a card's button" }).toBe("/ui/settings");
  });
});
