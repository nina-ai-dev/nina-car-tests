// guests.mjs: her core's tools' cards, as nina-live's guests package makes them (nina-live guests/guests.go, the
// qt-view design step 5b), for the fake panel: a tool's event puts its card in the record her screens share and opens
// it (screen_set put/drop), her explanation fills her narrate tool's card. A copy of the core's rules: keep them alike
// (their cases: nina-live guests/guests_test.go).

export const SCENES = {
  weather: "weather", home_music: "music", home_glow: "glow", home_lights: "glow", home_scenes: "glow",
  home_timers: "timers", home_agenda: "agenda", calendar: "agenda", lists: "agenda", home_air: "air",
  home_comfort: "air", home_habits: "habits", home_routines: "routines", narrate: "explain",
  web_search: "info", home_persona: "fortune",
  radio: "music", alarm: "timers", timer: "timers",
};

// maker: write(fields) is told each write (screen_set's fields); observe each of her events
export function maker(write, now = () => Date.now()) {
  let stage = "", explain = null;
  const tool = (e) => {
    const name = e.name || "", scene = SCENES[name];
    if (!scene || scene === "glow" || scene === "air") return null;
    const args = e.args || {}, r = e.result, status = typeof r === "object" && r ? r.status || "" : "", text = typeof r === "object" && r ? r.text || "" : String(r || "");
    if (status === "error" || status === "refused") return null;
    const at = now();
    if (scene === "music") {
      const verb = String(args.intent || args.action || "").toUpperCase();
      if (verb === "STOP") return { drop: ["music"] };
      if (["LOUDER", "QUIETER", "VOLUME"].includes(verb)) return null;
      const station = text.replace(/^playing\s+/i, "") || "the radio";
      return { put: { music: { kind: "music", scene, title: "Music", sub: "ask for a kind of music, a station, or “something”", station, at, tool: name, args } }, openGuest: "music" };
    }
    if (scene === "timers") {
      let end = 0;
      if (name === "alarm" && /^\d{1,2}:\d{2}$/.test(args.time || "")) {
        const [h, m] = args.time.split(":").map(Number), d = new Date(at); d.setHours(h, m, 0, 0);
        if (d.getTime() <= at) d.setDate(d.getDate() + 1); end = d.getTime();
      } else if (+args.minutes > 0) end = at + args.minutes * 60000;
      return { put: { timers: { kind: "timers", scene, title: name === "alarm" ? "Alarm" : "Timer", sub: (typeof args.label === "string" && args.label) || text, end, alarm: name === "alarm", at, tool: name, args } }, openGuest: "timers" };
    }
    if (scene === "weather" && stage === "weather") return null;
    const asked = name === "narrate";
    const g = { kind: "info", scene, title: scene[0].toUpperCase() + scene.slice(1), sub: asked ? "what I did, and why" : "", text: asked ? "Looking at what I did…" : text, at, asked, graph: scene === "weather", tool: name, args };
    if (asked) explain = g;
    return { put: { [scene]: g }, openGuest: scene };
  };
  const explained = (e) => {
    const text = String(e.text || "").trim(), g = explain;
    if (!g || !text) return null;
    explain = null;
    if (now() - g.at > 3 * 60 * 1000) return null;
    return { put: { explain: { ...g, text } } };
  };
  return {
    observe(e) {
      let w = null;
      if (e.ev === "screen") stage = e.stg?.what || "";
      else if (e.ev === "tool") w = tool(e);
      else if (e.ev === "explanation") w = explained(e);
      if (w) write(w);
    },
  };
}
