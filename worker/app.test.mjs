// node --test worker/app.test.mjs   (Node 22+, no network: every fetch is mocked)
import { test } from "node:test";
import assert from "node:assert/strict";
import { handle, slots, tick, validateSchedule } from "./app.mjs";
import { MemoryStorage, Store } from "./store.mjs";
import { resetKeyCache } from "./lf-token.mjs";
import defaults from "../news-intelligence-engine/schedules.json" with { type: "json" };

const LF = "https://linfamily.pages.dev";
const b64u = (x) => Buffer.from(typeof x === "string" ? x : new Uint8Array(x)).toString("base64url");
const { privateKey, publicKey } = await crypto.subtle.generateKey(
  { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
const jwk = { ...(await crypto.subtle.exportKey("jwk", publicKey)), kid: "k1", alg: "RS256", use: "sig" };

async function lfToken(over = {}) {
  const t = Math.floor(Date.now() / 1000);
  const claims = { iss: "https://securetoken.google.com/linfamily-31cb6", aud: "linfamily-31cb6", sub: "u1", iat: t, exp: t + 3600,
    email: "member@example.com", email_verified: true, name: "Member", ...over };
  const h = b64u(JSON.stringify({ alg: "RS256", kid: "k1" }));
  const p = b64u(JSON.stringify(claims));
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", privateKey, new TextEncoder().encode(`${h}.${p}`));
  return `${h}.${p}.${b64u(sig)}`;
}

function setup(extraEnv = {}) {
  resetKeyCache();
  const store = new Store(new MemoryStorage());
  const calls = [];
  const fetcher = async (url, init) => {
    url = String(url);
    if (url.includes("securetoken@system")) return new Response(JSON.stringify({ keys: [jwk] }));
    if (url.includes("raw.githubusercontent.com")) return new Response("missing", { status: 404 });
    calls.push({ url, init });
    if (url.endsWith("/dispatches")) return new Response(null, { status: 204 });
    return new Response(JSON.stringify({ workflow_runs: [] }));
  };
  const env = { __store: store, SUPERUSER_EMAILS: "owner@example.com", ASSETS: { fetch: async () => new Response("asset") }, ...extraEnv };
  const call = (method, path, { body, token, origin, form } = {}) => {
    const headers = {};
    if (token) headers.authorization = `Bearer ${token}`;
    if (origin) headers.origin = origin;
    let payload;
    if (form) { payload = new URLSearchParams(form); headers["content-type"] = "application/x-www-form-urlencoded"; }
    else if (body !== undefined) { payload = JSON.stringify(body); headers["content-type"] = "application/json"; }
    return handle(new Request("https://renee.test" + path, { method, headers, body: payload }), env, fetcher);
  };
  const signIn = async (email) => {
    const res = await call("POST", "/api/auth/lf", { origin: LF, form: { token: await lfToken({ email, sub: email }) } });
    const m = (await res.text()).match(/"renee_session",("[^"]+")/);
    return m ? JSON.parse(m[1]) : null;
  };
  return { store, env, call, signIn, calls, fetcher };
}

test("LF sign-in: superuser gets a session, unknown person becomes a request", async () => {
  const t = setup();
  assert.ok(await t.signIn("owner@example.com"));
  assert.equal(await t.signIn("member@example.com"), null);
  assert.deepEqual((await t.store.listRequests()).map((r) => r.email), ["member@example.com"]);
});

test("LF sign-in rejects wrong origin, reused, stale, wrong-project and unverified tokens", async () => {
  const t = setup();
  const post = async (token, origin = LF) => (await t.call("POST", "/api/auth/lf", { origin, form: { token } })).text();
  const good = await lfToken({ email: "owner@example.com" });
  assert.match(await post(good, "https://evil.example"), /只能從 LF/);
  assert.match(await post(good), /renee_session/);
  assert.match(await post(good), /已經用過/);
  assert.match(await post(await lfToken({ email: "owner@example.com", iat: Math.floor(Date.now() / 1000) - 900 })), /無效或已過期/);
  assert.match(await post(await lfToken({ email: "owner@example.com", aud: "other" })), /無效或已過期/);
  assert.match(await post(await lfToken({ email: "owner@example.com", email_verified: false })), /無效或已過期/);
  assert.match(await post(good.slice(0, -4) + "AAAA"), /無效或已過期/);
});

test("APIs need a session; roles decide what is allowed", async () => {
  const t = setup();
  assert.equal((await t.call("GET", "/api/status")).status, 401);
  const owner = await t.signIn("owner@example.com");
  assert.equal((await t.call("POST", "/api/admin/user", { token: owner, body: { email: "admin@example.com", role: "admin" } })).status, 200);
  assert.equal((await t.call("POST", "/api/admin/user", { token: owner, body: { email: "member@example.com" } })).status, 200);
  const admin = await t.signIn("admin@example.com");
  const member = await t.signIn("member@example.com");
  assert.equal((await t.call("GET", "/api/me", { token: member })).status, 200);
  assert.equal((await t.call("GET", "/api/admin/overview", { token: member })).status, 403);
  assert.equal((await t.call("POST", "/api/rerun", { token: member, body: { profile: "lifestyle" } })).status, 403);
  // an admin manages members but cannot create or change admins or touch the superuser
  assert.equal((await t.call("POST", "/api/admin/user", { token: admin, body: { email: "x@example.com", role: "admin" } })).status, 403);
  assert.equal((await t.call("POST", "/api/admin/user", { token: admin, body: { email: "owner@example.com", role: "member" } })).status, 400);
  assert.equal((await t.call("POST", "/api/admin/user", { token: admin, body: { email: "kid@example.com" } })).status, 200);
  const overview = await (await t.call("GET", "/api/admin/overview", { token: admin })).json();
  assert.deepEqual(overview.users.map((u) => u.email), ["admin@example.com", "kid@example.com", "member@example.com"]);
  assert.ok(overview.audit.length >= 3);
});

test("disabling or signing out a user ends their sessions at once", async () => {
  const t = setup();
  const owner = await t.signIn("owner@example.com");
  await t.call("POST", "/api/admin/user", { token: owner, body: { email: "member@example.com" } });
  const member = await t.signIn("member@example.com");
  assert.equal((await t.call("GET", "/api/me", { token: member })).status, 200);
  await t.call("POST", "/api/admin/signout", { token: owner, body: { email: "member@example.com" } });
  assert.equal((await t.call("GET", "/api/me", { token: member })).status, 401);
  const again = await t.signIn("member@example.com");
  await t.call("POST", "/api/admin/user", { token: owner, body: { email: "member@example.com", active: false } });
  assert.equal((await t.call("GET", "/api/me", { token: again })).status, 401);
  assert.equal(await t.signIn("member@example.com"), null); // disabled: back to a request
  const self = await t.signIn("owner@example.com");
  await t.call("POST", "/api/logout", { token: self });
  assert.equal((await t.call("GET", "/api/me", { token: self })).status, 401);
});

test("rerun dispatches the GitHub workflow only with a token", async () => {
  const t = setup();
  const owner = await t.signIn("owner@example.com");
  let res = await t.call("POST", "/api/rerun", { token: owner, body: { profile: "lifestyle" } });
  assert.equal(res.status, 503);
  const t2 = setup({ GITHUB_TOKEN: "x" });
  const owner2 = await t2.signIn("owner@example.com");
  res = await t2.call("POST", "/api/rerun", { token: owner2, body: { profile: "lifestyle" } });
  assert.equal(res.status, 202);
  const d = t2.calls.find((c) => c.url.endsWith("/dispatches"));
  assert.deepEqual(JSON.parse(d.init.body), { ref: "main", inputs: { profile: "lifestyle" } });
  assert.equal((await t2.call("POST", "/api/rerun", { token: owner2, body: { profile: "nope" } })).status, 400);
});

test("schedule: times in Taipei, editable by admins, validated", async () => {
  const now = new Date("2026-12-29T05:00:00Z"); // Tue 13:00 Taipei
  const bn = defaults.profiles.find((p) => p.id === "breaking-news");
  assert.deepEqual(slots(bn, defaults, now, { lead: 0 }), ["2026-12-29T10:00:00.000Z", "2026-12-30T04:00:00.000Z"]);
  assert.deepEqual(slots(bn, defaults, now, { count: 1 }), ["2026-12-29T09:45:00.000Z"]);
  const we = defaults.profiles.find((p) => p.id === "weekly-events");
  assert.deepEqual(slots(we, defaults, now, { lead: 0, count: 1 }), ["2027-01-03T09:00:00.000Z"]);
  assert.throws(() => validateSchedule({ profiles: [{ id: "lifestyle", gpt: { times: ["25:00"] } }] }, defaults), /時間格式/);
  const t = setup();
  const owner = await t.signIn("owner@example.com");
  const next = structuredClone(defaults);
  next.profiles.find((p) => p.id === "lifestyle").gpt.times = ["21:30"];
  next.collectLeadMinutes = 20;
  const res = await t.call("PUT", "/api/schedule", { token: owner, body: next });
  assert.equal(res.status, 200);
  const saved = await (await t.call("GET", "/api/schedule", { token: owner })).json();
  assert.deepEqual(saved.profiles.find((p) => p.id === "lifestyle").gpt.times, ["21:30"]);
  assert.equal(saved.collectLeadMinutes, 20);
});

test("cron dispatches each due slot once and skips disabled profiles", async () => {
  const t = setup({ GITHUB_TOKEN: "x" });
  const at = new Date("2026-12-29T09:47:00Z"); // 17:47 Taipei: breaking-news 17:45 collect slot is due
  let due = await tick(t.env, at, t.fetcher);
  assert.deepEqual(due.map((d) => d.id), ["breaking-news"]);
  due = await tick(t.env, new Date("2026-12-29T09:52:00Z"), t.fetcher);
  assert.deepEqual(due, []); // already taken
  const sched = structuredClone(defaults);
  sched.profiles.find((p) => p.id === "lifestyle").enabled = false;
  await t.store.setSchedule(validateSchedule(sched, defaults), "test");
  due = await tick(t.env, new Date("2026-12-29T12:46:00Z"), t.fetcher); // 20:46 Taipei: lifestyle slot, but disabled
  assert.deepEqual(due, []);
  assert.equal(t.calls.filter((c) => c.url.endsWith("/dispatches")).length, 1);
  assert.equal((await t.store.getLastDispatch("breaking-news")).kind, "schedule");
});

test("static files go to assets; status works for members", async () => {
  const t = setup();
  assert.equal(await (await t.call("GET", "/")).text(), "asset");
  const owner = await t.signIn("owner@example.com");
  const s = await (await t.call("GET", "/api/status", { token: owner })).json();
  assert.equal(s.profiles.length, 3);
  assert.equal(s.profiles[0].latest.available, false);
  assert.equal(s.rerunAvailable, false);
});
