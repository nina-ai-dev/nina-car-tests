// paths.mjs: where her screens' files are, for the fake panel. Each from its environment variable, else the first
// that exists of the usual places (a checkout beside this one, a Nina machine's own).
//
//   NINA_WWW           nina-kiosk's ha-ui/www/nina (her screens: shell.html, side.html, the cards); nina-kiosk was
//                      acasa (renamed 2026-12-10): an older checkout under that name is read too, after it
//   NINA_PLUGINS_WEB   a folder of her plugins' web folders, one per plugin name (a Nina's plugins-web): when set, the
//                      only place a plugin's web folder is taken from. Unset: each plugin's checkout beside this one
//                      (../<repo>/web, ~/repo/<repo>/web: the version under test), else this machine's installed copy
//                      (~/.local/share/nina/plugins-web/<name>); a test of a plugin whose folder is in neither skips
//                      and says why (pluginWeb, below)
//   NINA_PERSONAS_WEB  her personas' faces (a Nina's personas-web); none: her own face only
//   NINA_POCKET        a nina-pocket checkout (Nina Pocket, the Android app): its own plugin's card (plugin/web), for the
//                      phone project
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const home = os.homedir();
const first = (env, ...c) => process.env[env] || c.find((d) => d && fs.existsSync(d)) || "";

// a plugin's repository, by its name (plugin.yaml's name:): nina-<name>-plugin, but for these
const REPOS = { "home-assistant": "nina-ha-plugin", "google-services": "nina-google-plugin" };
export const repoOf = (name) => REPOS[name] || `nina-${name}-plugin`;

// pluginWeb: one plugin's web folder (see NINA_PLUGINS_WEB above), "" when it is not here. The fake panel serves
// /plugins/<name>/ from it, so her screens' tests do not depend on what this machine has installed (side.spec.mjs:
// the home-assistant card was missing on Pascal, 2026-12-14, which has no Home Assistant plugin installed)
export function pluginWeb(name) {
  if (!/^[a-z0-9][a-z0-9._-]*$/i.test(name || "") || name.includes("..")) return "";
  const dir = (d) => (d && fs.existsSync(d) && fs.statSync(d).isDirectory() ? d : "");
  if (process.env.NINA_PLUGINS_WEB) return dir(path.join(process.env.NINA_PLUGINS_WEB, name));
  const r = repoOf(name);
  return dir(path.join(repo, "..", r, "web")) || dir(path.join(home, "repo", r, "web")) ||
    dir(path.join(home, ".local", "share", "nina", "plugins-web", name));
}

export function paths() {
  return {
    www: first("NINA_WWW", ...["nina-kiosk", "acasa"].flatMap((r) => [path.join(repo, "..", r, "ha-ui", "www", "nina"), path.join(home, "repo", r, "ha-ui", "www", "nina")])),
    pluginsWeb: first("NINA_PLUGINS_WEB", path.join(home, ".local", "share", "nina", "plugins-web")),
    personasWeb: first("NINA_PERSONAS_WEB", path.join(home, ".local", "share", "nina", "personas-web")),
    pluginWeb, // one plugin's web folder, by its name
    pocketWeb: (() => { const p = first("NINA_POCKET", path.join(repo, "..", "nina-pocket"), path.join(home, "repo", "nina-pocket")); return p ? path.join(p, "plugin", "web") : ""; })(),
  };
}
