// views.spec: her two views on one presenter, over two protocols (nina-live docs/design/qt-view.md): a browser page on
// her panel's HTTP and her Qt view on its gRPC (a bridge, the same typed adapter as her core's), one fake panel. What
// her core shows, both show; what a person does on one, the other shows; the Qt view's settings and a plugin's card from
// its data. The Qt view's items by their objectNames (qt.mjs).
import fs from "node:fs";
import path from "node:path";
import { test, expect, absent } from "./qt.mjs";
import { pluginWeb } from "../../fake/paths.mjs";

const over = (pg) => pg.evaluate(() => {
  const r0 = document.querySelector("nina-card")?.shadowRoot, g = r0?.querySelector(".guest");
  return { open: !g || g.hidden ? null : g.querySelector(".gtitle").textContent, tabs: [...(r0?.querySelectorAll(".dock .tab") || [])].map((t) => t.dataset.k) };
});
const search = (panel) => panel.emit({ ev: "tool", name: "web_search", args: { q: "news" }, result: { status: "ok", text: "Three things happened today." } });
const openOnQt = async (qt) => { const g = await qt.find("guest-open"); return g && g.visible ? g.text : null; };

test.describe("two views, one presenter", () => {
  test.skip(!!absent, absent);
  test.use({ viewport: { width: 450, height: 800 } });

  test("a tool's card her core puts: on the web page and the Qt view at once", async ({ page, nina, panel, qt }) => {
    await nina.open("portrait");
    await nina.connected(2); // the page and the Qt view's stream (through the bridge)
    search(panel);
    await expect.poll(() => over(page).then((c) => c.open)).toBe("Info");
    await expect.poll(() => openOnQt(qt), { message: "the Qt view shows her core's card" }).toBe("Info");
  });

  test("docked on the Qt view: docked on the web page; opened again on the web page: open on the Qt view", async ({ page, nina, panel, qt }) => {
    await nina.open("portrait");
    await nina.connected(2);
    search(panel);
    await expect.poll(() => openOnQt(qt)).toBe("Info");
    await qt.click("glyph-info"); // the open card's glyph: docks it
    await expect.poll(() => panel.state.facts.screen.openGuest, { message: "the Qt view's write" }).toBe(null);
    await expect.poll(() => over(page).then((c) => c.open), { message: "the web page docked it" }).toBe(null);
    await expect.poll(() => page.evaluate(() => !window.__ninaHub.saveT && !window.__ninaHub.saving)).toBe(true);
    await page.locator('nina-card .dock .tab[data-k="info"]').click();
    await expect.poll(() => openOnQt(qt), { message: "open on the Qt view again" }).toBe("Info");
  });

  test("her preference switched on the Qt view is her panel's (SetPrefs), and the view shows it back", async ({ panel, qt }) => {
    await qt.click("page-settings");
    await expect.poll(() => qt.find("pref-voice").then((i) => i?.checked)).toBe(true);
    await qt.click("pref-voice");
    await expect.poll(() => panel.state.prefs.voice, { message: "SetPrefs over gRPC" }).toBe(false);
    await expect.poll(() => qt.find("pref-voice").then((i) => i?.checked)).toBe(false);
  });

  test("a plugin's card from its data on the Qt view: Save sends its values", async ({ panel, qt }) => {
    test.skip(!pluginWeb("host"), "the host plugin's checkout is not here");
    const cards = JSON.parse(fs.readFileSync(path.join(pluginWeb("host"), "cards.json"), "utf8"));
    const pl = panel.state.facts.settings.plugins;
    pl.splice(pl.findIndex((p) => p.name === "host"), 1, { name: "host", title: cards.title, web: "/plugins/host/", cards });
    await qt.click("page-settings");
    await expect.poll(() => qt.text("card-host"), { message: "its card, asked with /ui/card and drawn from ui_card" }).toBe("This machine");
    await expect.poll(() => qt.find("host.limit").then((i) => !!i), { message: "its elements, from ui_card" }).toBe(true);
    await qt.fill("host.limit", "70");
    await qt.click("host.button.Save");
    const calls = () => panel.did("plugin_call").map((c) => JSON.parse(c.arg)).filter((a) => a.plugin === "host");
    await expect.poll(() => calls().at(-1)?.path).toBe("/ui/settings");
    expect(calls().at(-1).body).toMatchObject({ limit: "70", supervise: "true", every: "30" });
  });
});
