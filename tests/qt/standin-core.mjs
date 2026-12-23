#!/usr/bin/env node
// standin-core.mjs: a stand-in for her core as her Qt app starts it (nina -config FILE, or nina-local -home DIR for a
// profile; -web HOST:0 -grpc unix:/PATH),
// for the qt project's core spec: the fake panel (fake/panel.mjs) on a random port and fsttm-live's panel-bridge on the
// socket the app gave, her facts' panel saying both, as her core's own panel does (fsttm-live 0ebe91d). It writes
// what it was given to $NINA_STANDIN_LOG (JSON, one line) and ends, with its bridge, on SIGTERM (the app's quit, or
// the app gone: PR_SET_PDEATHSIG).
import fs from "node:fs";
import { spawn } from "node:child_process";
import { startPanel, fixture } from "../../fake/panel.mjs";

const arg = (k) => { const i = process.argv.indexOf("-" + k); return i > 0 ? process.argv[i + 1] : ""; };
const given = { config: arg("config"), home: arg("home"), web: arg("web"), grpc: arg("grpc"), pid: process.pid };
if (process.env.NINA_STANDIN_LOG) fs.appendFileSync(process.env.NINA_STANDIN_LOG, JSON.stringify(given) + "\n");
if (process.env.NINA_STANDIN_FAIL) { console.error("standin: " + process.env.NINA_STANDIN_FAIL); process.exit(3); }

const panel = await startPanel({ state: fixture() });
// her account (NINA_STANDIN_ACCOUNT: as her settings event says it once her setup's sign-in is done)
if (process.env.NINA_STANDIN_ACCOUNT) panel.state.facts.settings = { ...(panel.state.facts.settings || {}), account: process.env.NINA_STANDIN_ACCOUNT };
// aside (another window of hers in front: the Qt app's topmost profile) told to her: each one, with this core's home, to
// $NINA_STANDIN_LOG.aside (JSON lines {home, aside})
const told = panel.status.bind(panel);
panel.status = (patch) => {
  if (process.env.NINA_STANDIN_LOG && "aside" in patch) fs.appendFileSync(process.env.NINA_STANDIN_LOG + ".aside", JSON.stringify({ home: given.home, aside: patch.aside }) + "\n");
  return told(patch);
};
panel.state.facts.panel = { web: panel.url.replace("http://", ""), grpc: "unix://" + given.grpc.replace(/^unix:(\/\/)?/, "") };
// its bridge's words to a file, not the app's pipe: a write there once the app is gone would end it (SIGPIPE), and the
// core with it, and the spec could not tell that from the app's PR_SET_PDEATHSIG
const words = fs.openSync((process.env.NINA_STANDIN_LOG || "/dev/null") + (process.env.NINA_STANDIN_LOG ? ".bridge" : ""), "a");
const bridge = spawn(process.env.NINA_BRIDGE, ["-panel", panel.url, "-grpc", given.grpc], { stdio: ["ignore", "ignore", words] });
// ended: its bridge, its panel; at most a second (an open stream can hold the panel's close), as a core that is asked
// to stop must. Its bridge is waited for: it takes the socket's file away as it ends, and one that ends after the core would take
// the next core's, on the same path (a profile's socket is always the same)
let ending = false;
const end = async () => {
  if (ending) return;
  ending = true;
  setTimeout(() => { bridge.kill("SIGKILL"); process.exit(0); }, 1000).unref();
  const gone = new Promise((ok) => bridge.once("exit", ok));
  bridge.kill("SIGTERM");
  await Promise.all([gone, panel.close()]);
  process.exit(0);
};
process.on("SIGTERM", end);
process.on("SIGINT", end);
bridge.on("exit", (c) => { if (ending) return; console.error(`standin: its bridge exited (${c})`); process.exit(4); });
