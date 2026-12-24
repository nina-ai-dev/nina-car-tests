// setup.spec: her Google setup in her Qt window (nina-car qt/: GoogleSetup, SetupPage; the user, 2026-12-22: "We need
// auth for Google from qt app. There is references , recreate setup dialog in qt , add login to Google, verify and run
// authorization and project creation."). A profile's window (the stand-in core, standin-core.mjs, on the profile's
// folder) against a fake Google (fakeGoogle below, its paths under NINA_GOOGLE_FAKE): the page opened instead of her
// panel's setup.html when the profile has Nina's Desktop client, the browser's page as before when it has not; the
// steps choose → signin → check → projects → keys → done; the sign-in (PKCE S256, the state, the account from the
// id_token); her projects and keys made once and found again; her files (0600) as her core reads them; her core started
// again; the refusals (a service left unticked, Google Cloud not allowed, Cloud terms not accepted, access denied, an
// answer with another state); no secret in her log; the page not sent back to her face by the stay timer.
//
// Needs the desktop build WITH Qt NetworkAuth (NINA_QT_GOOGLE; nina-car's CI: `test -x build/tst_google`): a build
// without her setup page (nina-car before qt/google-setup, or built without NetworkAuth) skips them, saying so.
import fs from "node:fs";
import http from "node:http";
import crypto from "node:crypto";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect, absent, APP, started, bridgeBin, freePort } from "./qt.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
// her setup page built in: GoogleSetup's class in the binary (moc's name for it)
const noSetup = absent || (fs.readFileSync(APP).includes("GoogleSetup") ? "" : `no Google setup page in ${APP} (built without Qt NetworkAuth, or before it)`);
const STANDIN = path.join(here, "standin-core.mjs");
const shown = (i) => !!i && i.visible;

// Nina's Desktop client: its public id (GoogleSetup::NinaClientID), a secret invented here
const CLIENT_ID = "398407533654-m2ajchvqjrk3ff8la1sekdlup4f9smg7.apps.googleusercontent.com";
const SECRET = "spec-client-secret-5ecr3t", REFRESH = "1//spec-refresh+tok/en", ACCESS = "ya29.spec-access";
const AUTH = "https://www.googleapis.com/auth/";
const ALL = ["openid", `${AUTH}userinfo.email`, `${AUTH}cloud-platform`, `${AUTH}calendar.events`,
  `${AUTH}calendar.calendarlist.readonly`, `${AUTH}tasks`];
const b64url = (b) => Buffer.from(b).toString("base64url");

// fakeGoogle: Google's endpoints as her setup calls them (nina-car qt/tests/tst_google.cpp's FakeGoogle, its shapes)
function fakeGoogle() {
  const g = {
    scopes: [...ALL], tos: false, challenge: "", n: 100,
    tokenForms: [], creates: 0, keyCreates: 0, checks: [], projects: {}, keys: {}, ops: {}, calls: [],
  };
  const err = (code, status, message, details = []) => ({ error: { code, status, message, details } });
  const op = (kind, response) => { const name = `operations/${kind}.${++g.n}`; g.ops[name] = { name, done: true, response }; return { name, done: false }; };
  const route = (verb, u, h, body) => {
    const p = u.pathname;
    if (p === "/token") {
      const f = new URLSearchParams(body);
      g.tokenForms.push(Object.fromEntries(f));
      if (f.get("client_id") !== CLIENT_ID || f.get("client_secret") !== SECRET) return [401, { error: "invalid_client" }];
      if (f.get("grant_type") === "refresh_token") return f.get("refresh_token") === REFRESH ? [200, { access_token: "ya29.spec-refreshed", expires_in: 3599, token_type: "Bearer" }] : [400, { error: "invalid_grant" }];
      const v = f.get("code_verifier") || "";
      if (f.get("code") !== "the-code" || b64url(crypto.createHash("sha256").update(v).digest()) !== g.challenge) return [400, { error: "invalid_grant", error_description: "code or verifier" }];
      const idt = b64url('{"alg":"none"}') + "." + b64url(JSON.stringify({ email: "ada@example.org", sub: "1", aud: CLIENT_ID, iss: "https://accounts.google.com" })) + ".sig";
      return [200, { access_token: ACCESS, refresh_token: REFRESH, expires_in: 3599, token_type: "Bearer", scope: g.scopes.join(" "), id_token: idt }];
    }
    if (/^\/(crm|serviceusage|apikeys)\//.test(p) && !(h.authorization || "").startsWith("Bearer ya29.")) return [401, err(401, "UNAUTHENTICATED", "no token")];
    const opAt = p.indexOf("/operations/");
    if (opAt >= 0) { const name = p.slice(opAt + 1); return g.ops[name] ? [200, g.ops[name]] : [404, err(404, "NOT_FOUND", "no such operation")]; }
    if (p === "/crm/v3/projects:search") {
      const role = (u.searchParams.get("query") || "").split(":")[1];
      return [200, { projects: Object.values(g.projects).filter((o) => o.labels?.nina === role) }];
    }
    if (p.startsWith("/crm/v3/projects/") && verb === "GET") {
      const id = p.split("/")[4];
      return g.projects[id] ? [200, g.projects[id]] : [403, err(403, "PERMISSION_DENIED", "not yours or none")];
    }
    if (p === "/crm/v3/projects" && verb === "POST") {
      g.creates++;
      if (g.tos) return [400, err(400, "FAILED_PRECONDITION", "Callers must accept Terms of Service", [{ "@type": "type.googleapis.com/google.rpc.PreconditionFailure", violations: [{ type: "TOS" }] }])];
      const proj = { ...JSON.parse(body), name: `projects/${++g.n}`, state: "ACTIVE", createTime: `2026-12-22T10:${String(g.n % 60).padStart(2, "0")}:00Z` };
      g.projects[proj.projectId] = proj;
      return [200, op("cp", proj)];
    }
    if (/^\/serviceusage\/v1\/projects\/[^/]+\/services:batchEnable$/.test(p)) return [200, op("acf", {})];
    let m;
    if ((m = p.match(/^\/apikeys\/v2\/projects\/([^/]+)\/locations\/global\/keys$/))) {
      const id = m[1];
      if (verb === "GET") return [200, { keys: (g.keys[id] || []).map(({ keyString, ...k }) => k) }];
      g.keyCreates++;
      const k = { ...JSON.parse(body), name: `projects/${id}/locations/global/keys/k${++g.n}`, keyString: `AIza-spec-${id}-${g.n}` };
      (g.keys[id] ||= []).push(k);
      return [200, op("akmf", k)];
    }
    if ((m = p.match(/^\/apikeys\/v2\/(.+)\/keyString$/))) {
      const k = Object.values(g.keys).flat().find((k) => k.name === m[1]);
      return k ? [200, { keyString: k.keyString }] : [404, err(404, "NOT_FOUND", "no such key")];
    }
    if (p === "/gemini/v1beta/models" || p === "/youtube/youtube/v3/i18nLanguages") {
      g.checks.push({ path: p, key: h["x-goog-api-key"] || "" });
      const known = Object.values(g.keys).flat().some((k) => k.keyString === h["x-goog-api-key"]);
      return known ? [200, p.startsWith("/gemini") ? { models: [{ name: "models/gemini" }] } : { items: [] }] : [400, err(400, "INVALID_ARGUMENT", "API key not valid")];
    }
    return [404, err(404, "NOT_FOUND", `no route ${verb} ${p}`)];
  };
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const u = new URL(req.url, "http://x");
      g.calls.push(`${req.method} ${u.pathname}`);
      const [status, out] = route(req.method, u, req.headers, body);
      const b = JSON.stringify(out);
      res.writeHead(status, { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(b) });
      res.end(b);
    });
  });
  return new Promise((ok) => server.listen(0, "127.0.0.1", () => {
    g.url = `http://127.0.0.1:${server.address().port}`;
    g.close = () => new Promise((done) => { server.closeAllConnections?.(); server.close(done); });
    ok(g);
  }));
}

test.describe("her Google setup in her Qt window", () => {
  test.skip(!!noSetup, noSetup);
  test.setTimeout(90_000); // a profile's window, its core, a sign-in, her projects made (each operation polled at 1 s)
  let home, run, data, config, prepare, client, google;
  const apps = [];
  test.beforeEach(async () => {
    home = fs.mkdtempSync(path.join(os.tmpdir(), "ns"));
    run = path.join(home, "run"); data = path.join(home, "data"); config = path.join(home, "config");
    fs.mkdirSync(run, { mode: 0o700 }); fs.mkdirSync(data); fs.mkdirSync(config);
    client = path.join(home, "client.json");
    fs.writeFileSync(client, JSON.stringify({ installed: { client_id: CLIENT_ID, client_secret: SECRET, redirect_uris: ["http://localhost"] } }));
    // as nina-local's run.sh prepare DIR, and the profile's Desktop client put there when PREPARE_CLIENT names one
    prepare = path.join(home, "prepare.sh");
    fs.writeFileSync(prepare, `#!/bin/sh\nmkdir -p "$2/nina" && echo prepared > "$2/nina/mark"\n[ -n "$PREPARE_CLIENT" ] && cp "$PREPARE_CLIENT" "$2/nina/nina-signin-desktop.json"\nexit 0\n`, { mode: 0o755 });
    google = await fakeGoogle();
  });
  test.afterEach(async ({}, info) => {
    for (const a of apps.splice(0)) {
      if (info.status !== info.expectedStatus) await info.attach("nina-qt.log", { body: a.app.lines.join("\n"), contentType: "text/plain" });
      await a.app.stop();
    }
    if (info.status !== info.expectedStatus) await info.attach("google.calls", { body: google.calls.join("\n"), contentType: "text/plain" });
    await google.close();
    fs.rmSync(home, { recursive: true, force: true });
  });

  // launch: a window of her Qt app in this test's homes (args: --profile ID, none: the picker); withClient: Add's
  // prepare puts Nina's Desktop client in the profile
  async function launch(args = [], { withClient = true, env = {} } = {}) {
    const port = await freePort();
    const app = started(APP, [...args, "--core", STANDIN, "--prepare", prepare], {
      QT_QPA_PLATFORM: "offscreen", QT_QUICK_BACKEND: "software", NINA_QT_PROBE: `127.0.0.1:${port}`,
      XDG_RUNTIME_DIR: run, XDG_DATA_HOME: data, XDG_CONFIG_HOME: config, NINA_QT_SIGNIN: "browser", NINA_QT_OPEN_LOG: "1", NINA_GOOGLE_FAKE: google.url,
      PREPARE_CLIENT: withClient ? client : "",
      NINA_BRIDGE: bridgeBin(), NINA_STANDIN_LOG: path.join(home, "cores.log"), NINA_GRPC: "", NINA_CORE: "", NINA_CONFIG: "", ...env,
    }, "nina-qt");
    const base = `http://127.0.0.1:${port}`;
    const call = async (method, p, body) => {
      const r = await fetch(base + p, { method, headers: body ? { "Content-Type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(`probe ${p} ${JSON.stringify(body || {})}: ${r.status} ${j.error || ""}`);
      return j;
    };
    await expect.poll(() => call("GET", "/items").then(() => true, () => false), { message: "its probe", timeout: 20000 }).toBe(true);
    const items = () => call("GET", "/items");
    const w = {
      app, items,
      find: async (name) => { try { return (await items()).find((i) => i.name === name) || null; } catch { return null; } },
      text: async (name) => (await w.find(name))?.text ?? null,
      seen: async (name) => shown(await w.find(name)),
      click: (name) => call("POST", "/click", { name }),
      step: () => w.text("setup-step"),
      opens: (re) => app.lines.filter((l) => re.test(l)), // the pages it opened (NINA_QT_OPEN_LOG: "open: <url>")
    };
    apps.push(w);
    return w;
  }
  const cores = () => { const f = path.join(home, "cores.log"); return fs.existsSync(f) ? fs.readFileSync(f, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []; };
  const profileDir = () => { const d = path.join(config, "nina-qt", "profiles"); const [id] = fs.existsSync(d) ? fs.readdirSync(d) : []; return id ? path.join(d, id) : ""; };
  const SETUP_HTML = /open: http:\/\/127\.0\.0\.1:\d+\/nina\/setup\.html/;

  // added: a fresh profile through the picker's Add, its window up
  async function added(opts) {
    const w = await launch([], opts);
    await expect.poll(() => w.seen("add-profile"), { message: "the picker, Add" }).toBe(true);
    await w.click("add-profile");
    await expect.poll(() => cores().length, { message: "her core started", timeout: 20000 }).toBe(1);
    return w;
  }

  // signIn: Sign in pressed; Google's page read from her log ("open: <url>"), its answer sent to her listener as the
  // browser would after the person allowed (or as told: error, another state)
  async function signIn(w, { button = "setup-signin", error = "", state = "" } = {}) {
    const before = w.app.lines.length;
    await w.click(button);
    const line = await expect.poll(() => w.app.lines.slice(before).find((l) => l.includes(`open: ${google.url}/auth?`)) || "", { message: "Google's page opened", timeout: 10000 }).not.toBe("")
      .then(() => w.app.lines.slice(before).find((l) => l.includes(`open: ${google.url}/auth?`)));
    const auth = new URL(line.slice(line.indexOf("open: ") + 6).trim());
    const q = auth.searchParams;
    google.challenge = q.get("code_challenge") || "";
    const answer = new URL(q.get("redirect_uri"));
    if (error) answer.searchParams.set("error", error); else answer.searchParams.set("code", "the-code");
    answer.searchParams.set("state", state || q.get("state"));
    // the browser's request to her listener ({status: 0}: it closed the connection with no page)
    const r = await fetch(answer).then(async (r) => ({ status: r.status, answered: await r.text() }), () => ({ status: 0, answered: "" }));
    return { auth: q, ...r };
  }

  test("a fresh profile with Nina's client: her setup page, not the browser's; Calendar, Tasks and her voice chosen", async () => {
    const w = await added({ withClient: true });
    await expect.poll(() => w.seen("view-setup"), { message: "her setup page, by itself" }).toBe(true);
    expect(await w.step()).toBe("choose");
    expect(await w.seen("setup-unavailable"), "available: the client is in the profile").toBe(false);
    for (const s of ["calendar", "tasks", "voice"]) expect((await w.find(`setup-service-${s}`))?.checked, s).toBe(true);
    for (const s of ["photos", "youtube", "gmail", "documents", "contacts"]) expect((await w.find(`setup-service-${s}`))?.checked, s).toBe(false);
    expect(await w.seen("setup-signin")).toBe(true);
    await new Promise((r) => setTimeout(r, 2000)); // her core's state has come (and would have opened the browser's page)
    expect(w.opens(SETUP_HTML), "the browser's setup.html not opened").toEqual([]);
    expect(await w.text("opened")).toBe("");
  });

  test("a fresh profile without the client: the browser's setup.html as before; Settings' button the same", async () => {
    const w = await added({ withClient: false });
    await expect.poll(() => w.text("opened"), { message: "her panel's setup opened by itself" }).toMatch(/\/nina\/setup\.html\?app=qt$/);
    expect(await w.seen("view-setup"), "no setup page of her window").toBe(false);
    expect(w.opens(SETUP_HTML)).toHaveLength(1);
    await w.click("page-settings");
    await expect.poll(() => w.seen("panel-setup")).toBe(true);
    await w.click("panel-setup");
    await expect.poll(() => w.opens(SETUP_HTML).length, { message: "Settings' button: the browser's page again" }).toBe(2);
    expect(await w.seen("view-setup")).toBe(false);
  });

  test("the whole setup: sign-in with PKCE, her projects and keys made, her files 0600, her core started again; no secret in her log", async () => {
    const w = await added();
    await expect.poll(() => w.seen("view-setup")).toBe(true);
    const { auth, answered } = await signIn(w);
    expect(auth.get("code_challenge_method")).toBe("S256");
    expect(auth.get("client_id")).toBe(CLIENT_ID);
    expect(auth.get("access_type")).toBe("offline");
    expect(auth.get("prompt")).toContain("consent");
    expect(new URL(auth.get("redirect_uri")).hostname, "her listener on this machine only").toBe("127.0.0.1");
    for (const s of [`${AUTH}cloud-platform`, `${AUTH}calendar.events`, `${AUTH}tasks`, "email"]) expect(auth.get("scope").split(" "), s).toContain(s);
    expect(auth.get("scope")).not.toContain("gmail");
    expect(answered).toContain("Nina has your answer");
    await expect.poll(() => w.step(), { message: "signed in, all allowed: what will be made" }).toBe("projects");
    expect(google.tokenForms).toHaveLength(1);
    expect(google.tokenForms[0].grant_type).toBe("authorization_code");
    await expect.poll(() => w.text("setup-account")).toContain("ada@example.org");
    const plan = await w.text("setup-plan");
    expect(plan).toContain("Nina voice");
    expect(plan).toContain("Nina tasks");
    await w.click("setup-make");
    await expect.poll(() => w.step(), { message: "made and each key checked", timeout: 60000 }).toBe("done");
    expect(google.creates, "two projects made").toBe(2);
    expect(google.keyCreates, "two keys made").toBe(2);
    const dir = profileDir();
    const mode = (f) => fs.statSync(path.join(dir, f)).mode & 0o777;
    const key = (f) => fs.readFileSync(path.join(dir, f), "utf8").trim();
    for (const f of [".config/nina/google-token.json", ".config/nina/google-token-services.json", ".config/fsttm/gemini.key", ".config/fsttm/gemini-tasks.key"])
      expect(mode(f), f).toBe(0o600);
    expect(fs.existsSync(path.join(dir, ".config/nina/youtube.key")), "no YouTube key: not chosen").toBe(false);
    const tok = JSON.parse(fs.readFileSync(path.join(dir, ".config/nina/google-token.json"), "utf8"));
    const byRole = Object.fromEntries(Object.values(google.projects).map((p) => [p.labels.nina, p.projectId]));
    expect(tok.projects).toEqual(byRole);
    expect(tok.quota_project, "her calls on her tasks' project").toBe(byRole.tasks);
    expect(tok.client_id).toBe(CLIENT_ID);
    expect(tok.refresh_token).toBe(REFRESH);
    expect(tok.account).toBe("ada@example.org");
    expect(google.projects[byRole.voice].displayName).toBe("Nina voice");
    expect(google.projects[byRole.tasks].displayName).toBe("Nina tasks");
    const voiceKey = google.keys[byRole.voice][0], tasksKey = google.keys[byRole.tasks][0];
    expect(voiceKey.displayName).toBe("Nina (voice)");
    expect(tasksKey.displayName).toBe("Nina (tasks)");
    for (const k of [voiceKey, tasksKey]) expect(k.restrictions.apiTargets.map((t) => t.service), k.displayName).toEqual(["generativelanguage.googleapis.com"]);
    expect(key(".config/fsttm/gemini.key")).toBe(voiceKey.keyString);
    expect(key(".config/fsttm/gemini-tasks.key")).toBe(tasksKey.keyString);
    expect(google.checks.map((c) => c.key).sort(), "each key checked").toEqual([voiceKey.keyString, tasksKey.keyString].sort());
    expect(JSON.parse(fs.readFileSync(path.join(dir, ".config/nina/google-token-services.json"), "utf8")).services.sort()).toEqual(["calendar", "tasks", "voice"]);
    expect(await w.seen("setup-restart")).toBe(true);
    await w.click("setup-restart");
    await expect.poll(() => cores().length, { message: "her core started again", timeout: 20000 }).toBe(2);
    expect(cores()[1].home, "on the same profile").toBe(dir);
    await expect.poll(() => w.seen("view-setup"), { message: "back to her face" }).toBe(false);
    await expect.poll(() => w.seen("view-nina")).toBe(true);
    const log = w.app.lines.join("\n");
    for (const s of [SECRET, REFRESH, ACCESS, voiceKey.keyString, tasksKey.keyString, "the-code"]) expect(log, "a secret in her log").not.toContain(s);
  });

  test("a second Make (Settings' button, signed in again): everything found again, no project or key made twice", async () => {
    const w = await added();
    await expect.poll(() => w.seen("view-setup")).toBe(true);
    await signIn(w);
    await expect.poll(() => w.step()).toBe("projects");
    await w.click("setup-make");
    await expect.poll(() => w.step(), { timeout: 60000 }).toBe("done");
    const keys1 = [fs.readFileSync(path.join(profileDir(), ".config/fsttm/gemini.key"), "utf8"), fs.readFileSync(path.join(profileDir(), ".config/fsttm/gemini-tasks.key"), "utf8")];
    await w.click("setup-restart");
    await expect.poll(() => w.seen("view-setup")).toBe(false);
    await w.click("page-settings");
    await expect.poll(() => w.seen("panel-setup")).toBe(true);
    await w.click("panel-setup");
    await expect.poll(() => w.seen("view-setup"), { message: "Settings' button: her setup page (the client is there)" }).toBe(true);
    // a sign-in kept in the profile: her setup opens at its projects, no sign-in again (nina-car f59f885; the owner,
    // 24 December 2026: a second sign-in is a second two-factor); Start over is the way to its start
    await expect.poll(() => w.step(), { message: "a sign-in kept: at its projects" }).toBe("projects");
    expect(w.opens(SETUP_HTML), "not the browser's").toEqual([]);
    await w.click("setup-from-start");
    await expect.poll(() => w.step(), { message: "Start over: from its start" }).toBe("choose");
    await signIn(w);
    await expect.poll(() => w.step()).toBe("projects");
    const posts = google.calls.filter((c) => c.startsWith("POST /crm/v3/projects") || /^POST \/apikeys\/v2\/projects\/.*\/keys$/.test(c)).length;
    await w.click("setup-make");
    await expect.poll(() => w.step(), { timeout: 60000 }).toBe("done");
    expect(google.creates, "no project made again").toBe(2);
    expect(google.keyCreates, "no key made again").toBe(2);
    expect(google.calls.filter((c) => c.startsWith("POST /crm/v3/projects") || /^POST \/apikeys\/v2\/projects\/.*\/keys$/.test(c)).length, "no create POST").toBe(posts);
    expect([fs.readFileSync(path.join(profileDir(), ".config/fsttm/gemini.key"), "utf8"), fs.readFileSync(path.join(profileDir(), ".config/fsttm/gemini-tasks.key"), "utf8")], "the same keys").toEqual(keys1);
  });

  test("Calendar left unticked at Google: said at the check; going on drops it", async () => {
    google.scopes = ALL.filter((s) => !s.includes("calendar.events"));
    const w = await added();
    await expect.poll(() => w.seen("view-setup")).toBe(true);
    await signIn(w);
    await expect.poll(() => w.step()).toBe("check");
    await expect.poll(() => w.text("setup-missing")).toContain("Calendar");
    expect(await w.text("setup-missing")).not.toContain("Tasks");
    expect(await w.seen("setup-go-on")).toBe(true);
    expect(await w.seen("setup-signin-retry")).toBe(true);
    await w.click("setup-go-on");
    await expect.poll(() => w.step()).toBe("projects");
    expect(JSON.parse(fs.readFileSync(path.join(profileDir(), ".config/nina/google-token-services.json"), "utf8")).services.sort(), "Calendar dropped").toEqual(["tasks", "voice"]);
    expect(google.creates, "nothing made before Make").toBe(0);
  });

  test("Google Cloud not allowed: the check names it, and there is no going on", async () => {
    google.scopes = ALL.filter((s) => !s.includes("cloud-platform"));
    const w = await added();
    await expect.poll(() => w.seen("view-setup")).toBe(true);
    await signIn(w);
    await expect.poll(() => w.step()).toBe("check");
    await expect.poll(() => w.text("setup-problem")).toContain("Google Cloud");
    expect(await w.seen("setup-go-on")).toBe(false);
    expect(await w.seen("setup-signin-retry")).toBe(true);
    expect(google.creates).toBe(0);
  });

  test("Google Cloud's terms not accepted: said with Open Google Cloud, one create and no storm", async () => {
    google.tos = true;
    const w = await added();
    await expect.poll(() => w.seen("view-setup")).toBe(true);
    await signIn(w);
    await expect.poll(() => w.step()).toBe("projects");
    await w.click("setup-make");
    await expect.poll(() => w.seen("setup-terms"), { message: "Open Google Cloud offered", timeout: 30000 }).toBe(true);
    expect(await w.text("setup-problem")).toContain("FAILED_PRECONDITION");
    expect(await w.seen("setup-busy")).toBe(false);
    await new Promise((r) => setTimeout(r, 3000));
    expect(google.creates, "one create, not retried").toBe(1);
    const before = w.app.lines.length;
    await w.click("setup-terms");
    await expect.poll(() => w.app.lines.slice(before).some((l) => l.includes("open: https://console.cloud.google.com/"))).toBe(true);
  });

  test("the person did not allow Nina at Google: said, and a sign-in again offered", async () => {
    const w = await added();
    await expect.poll(() => w.seen("view-setup")).toBe(true);
    const { status } = await signIn(w, { error: "access_denied" });
    await expect.poll(() => w.text("setup-problem")).toContain("you did not allow Nina at Google");
    expect(status, "the browser gets a page, not a closed connection").toBe(200);
    expect(google.tokenForms, "no token asked").toHaveLength(0);
    await expect.poll(() => w.seen("setup-signin-again")).toBe(true);
  });

  test("an answer with another state: no token asked for it", async () => {
    const w = await added();
    await expect.poll(() => w.seen("view-setup")).toBe(true);
    const { status } = await signIn(w, { state: "not-this-sign-ins" });
    expect(status, "the browser gets a page for another state too").toBe(200);
    await new Promise((r) => setTimeout(r, 2000));
    expect(google.tokenForms, "no token call").toHaveLength(0);
    expect(await w.step()).not.toBe("projects");
  });

  test("her setup page is not sent back to her face by the stay timer (Settings is: the CONTROL)", async () => {
    const w = await added({ env: { NINA_QT_STAY: "1" } }); // a page's stay 1 s, then the 10 s warning
    await expect.poll(() => w.seen("view-setup")).toBe(true);
    await w.click("page-settings"); // CONTROL: Settings with the same stay goes back to her face
    await expect.poll(() => w.seen("panel-setup")).toBe(true);
    await expect.poll(() => w.seen("panel-setup"), { message: "CONTROL: Settings timed out", timeout: 20000 }).toBe(false);
    await w.click("page-settings");
    await expect.poll(() => w.seen("panel-setup")).toBe(true);
    await w.click("panel-setup");
    await expect.poll(() => w.seen("view-setup")).toBe(true);
    await new Promise((r) => setTimeout(r, 15000));
    expect(await w.seen("view-setup"), "her setup still there after the stay and its warning").toBe(true);
  });
});
