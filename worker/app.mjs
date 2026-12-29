// Renee site: static files from the repo plus /api for sign-in (via LF), accounts and the news admin.
import defaults from "../news-intelligence-engine/schedules.json" with { type: "json" };
import { verifyLfToken, LF_ORIGIN } from "./lf-token.mjs";
import { sha256 } from "./store.mjs";

const REPO = "DX04L/Renee";
const RAW = `https://raw.githubusercontent.com/${REPO}/main/news-intelligence-engine/data`;
const WORKFLOW = "news-intelligence-publish.yml";
const CRON_WINDOW_MS = 10 * 60_000; // cron runs every 5 minutes; a slot is caught within 10
const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
});
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// ---------------------------------------------------------------- store access

export function storeOf(env) {
  if (env.__store) return env.__store; // tests
  const stub = env.STORE.get(env.STORE.idFromName("main"));
  return new Proxy({}, { get: (_, method) => (...args) => stub.call(method, args) });
}

const superusers = (env) => String(env.SUPERUSER_EMAILS || "").split(/[,\s]+/).map((e) => e.trim().toLowerCase()).filter(Boolean);
const RANK = { member: 1, admin: 2, superuser: 3 };

async function roleOf(env, store, email) {
  if (superusers(env).includes(email)) return "superuser";
  const u = await store.getUser(email);
  return u && u.active !== false ? u.role : null;
}

async function who(request, env, store) {
  const auth = request.headers.get("authorization") || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : null;
  const s = await store.getSession(token);
  if (!s) return null;
  const role = await roleOf(env, store, s.email);
  return role ? { email: s.email, role, token } : null;
}

// ---------------------------------------------------------------- schedule math (fixed +08:00)

const hm = (t) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };

function allSlots(profile, sched, now, lead, fromDay, toDay) {
  const off = sched.utcOffsetHours * 3600_000;
  const local = new Date(now.getTime() + off);
  const out = [];
  for (let day = fromDay; day < toDay; day++) {
    const d = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + day);
    if (profile.gpt.repeat === "weekly" && new Date(d).getUTCDay() !== profile.gpt.weekday) continue;
    for (const t of profile.gpt.times) out.push(new Date(d + (hm(t) - lead) * 60_000 - off).toISOString());
  }
  return out.sort();
}

// Next `count` times (ISO) at or after now: report times with lead 0, collect times with the lead.
export function slots(profile, sched, now, { lead = sched.collectLeadMinutes, count = 2 } = {}) {
  return allSlots(profile, sched, now, lead, -1, 16).filter((t) => Date.parse(t) > now.getTime()).slice(0, count);
}

// Collect times in the last day up to now, for the cron to catch.
export function recentSlots(profile, sched, now) {
  return allSlots(profile, sched, now, sched.collectLeadMinutes, -2, 1).filter((t) => Date.parse(t) <= now.getTime() && Date.parse(t) > now.getTime() - 86400_000);
}

export function validateSchedule(input, base) {
  if (!input || !Array.isArray(input.profiles)) throw new Error("格式不對");
  const lead = Number(input.collectLeadMinutes ?? base.collectLeadMinutes);
  if (!Number.isInteger(lead) || lead < 0 || lead > 180) throw new Error("提前分鐘數要在 0 到 180 之間");
  const profiles = base.profiles.map((bp) => {
    const p = input.profiles.find((x) => x.id === bp.id) || bp;
    const times = [...new Set((p.gpt?.times || []).map(String))].sort();
    if (!times.length || times.length > 6 || !times.every((t) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t))) throw new Error(`${bp.name} 的時間格式要像 12:00`);
    const repeat = p.gpt?.repeat === "weekly" ? "weekly" : "daily";
    const weekday = Number(p.gpt?.weekday ?? 0);
    if (repeat === "weekly" && !(Number.isInteger(weekday) && weekday >= 0 && weekday <= 6)) throw new Error(`${bp.name} 的星期不對`);
    return { id: bp.id, name: bp.name, enabled: p.enabled !== false, gpt: repeat === "weekly" ? { repeat, weekday, times } : { repeat, times } };
  });
  return { ...base, collectLeadMinutes: lead, profiles, updatedAt: new Date().toISOString() };
}

// ---------------------------------------------------------------- GitHub (runner for now; Cloud Run later)

function gh(env, path, init = {}, fetcher = fetch) {
  const headers = { accept: "application/vnd.github+json", "user-agent": "renee-site", ...(init.headers || {}) };
  if (env.GITHUB_TOKEN) headers.authorization = `Bearer ${env.GITHUB_TOKEN}`;
  return fetcher(`https://api.github.com/repos/${REPO}${path}`, { ...init, headers });
}

export async function dispatch(env, profile, fetcher = fetch) {
  if (!env.GITHUB_TOKEN) return { ok: false, error: "還沒設定 GITHUB_TOKEN，無法觸發執行" };
  const res = await gh(env, `/actions/workflows/${WORKFLOW}/dispatches`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ ref: "main", inputs: { profile } }),
  }, fetcher);
  return res.status === 204 ? { ok: true } : { ok: false, error: `GitHub 拒絕觸發 HTTP ${res.status}` };
}

async function latestData(profile, now, fetcher) {
  try {
    const res = await fetcher(`${RAW}/${profile}/brief.json?t=${Math.floor(now / 60000)}`);
    if (!res.ok) return { available: false, note: res.status === 404 ? "尚無資料（還沒執行過）" : `讀取失敗 HTTP ${res.status}` };
    const x = await res.json();
    return {
      available: true, generatedAt: x.generatedAt, validUntil: x.validUntil,
      ageMinutes: Math.round((now - Date.parse(x.generatedAt)) / 60000), fresh: Date.parse(x.validUntil) > now,
      rows: (x.rows || []).length, degraded: x.degraded, acceptance: x.acceptance || null, fixtureMode: !!x.fixtureMode,
    };
  } catch (e) {
    return { available: false, note: `讀取失敗 ${e.message}` };
  }
}

async function recentRuns(env, fetcher) {
  if (!env.GITHUB_TOKEN) return { available: false, note: "還沒設定 GITHUB_TOKEN，看不到執行紀錄" };
  const res = await gh(env, `/actions/workflows/${WORKFLOW}/runs?per_page=6`, {}, fetcher);
  if (!res.ok) return { available: false, note: `GitHub HTTP ${res.status}` };
  const x = await res.json();
  return { available: true, runs: (x.workflow_runs || []).map((r) => ({ title: r.display_title, status: r.status, conclusion: r.conclusion, createdAt: r.created_at, url: r.html_url })) };
}

export async function status(env, store, me, now = new Date(), fetcher = fetch) {
  const sched = await store.getSchedule(defaults);
  const profiles = await Promise.all(sched.profiles.map(async (p) => ({
    id: p.id, name: p.name, enabled: p.enabled !== false, gpt: p.gpt,
    nextGpt: slots(p, sched, now, { lead: 0 }), nextCollect: slots(p, sched, now),
    lastDispatch: await store.getLastDispatch(p.id), latest: await latestData(p.id, now.getTime(), fetcher),
  })));
  return {
    me, serverTime: now.toISOString(), timezone: sched.timezone, gptSource: sched.gptSource,
    collectLeadMinutes: sched.collectLeadMinutes, scheduleUpdatedAt: sched.updatedAt || null,
    runner: "GitHub Actions（手動觸發，公開 repo）", rerunAvailable: !!env.GITHUB_TOKEN,
    profiles, runs: await recentRuns(env, fetcher),
  };
}

// ---------------------------------------------------------------- pages written by the server

function page(title, body, script = "") {
  return new Response(`<!doctype html><html lang="zh-Hant-TW"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)}</title><link rel="stylesheet" href="/assets/site.css"><body class="center"><main class="panel narrow">${body}</main>${script ? `<script>${script}</script>` : ""}</body></html>`,
    { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "referrer-policy": "no-referrer" } });
}

function safeReturn(value) {
  return typeof value === "string" && /^\/(?!\/)[\w\-./?=&%#]*$/.test(value) ? value : "/news-intelligence-engine/admin/";
}

async function lfEntry(request, env, store, fetcher) {
  if (request.headers.get("origin") !== LF_ORIGIN) return page("無法登入", "<h1>無法登入</h1><p>登入只能從 LF 交付。</p><p><a href=\"/auth/\">重新登入</a></p>");
  const form = await request.formData();
  const token = String(form.get("token") || "");
  let id;
  try { id = await verifyLfToken(token, { fetcher }); } catch {
    return page("無法登入", "<h1>無法登入</h1><p>LF 的登入憑證無效或已過期。</p><p><a href=\"/auth/?from=lf\">再試一次</a></p>");
  }
  if (!(await store.useTokenOnce(await sha256(token), id.exp))) {
    return page("無法登入", "<h1>無法登入</h1><p>這個登入憑證已經用過了。</p><p><a href=\"/auth/?from=lf\">再試一次</a></p>");
  }
  const role = await roleOf(env, store, id.email);
  if (!role) {
    await store.addRequest(id.email, id.name);
    return page("等待核准", `<h1>已送出使用申請</h1><p>${esc(id.email)} 還沒有使用權限，管理員核准後就能進入。</p><p class="muted">管理員可以在「帳號管理」看到你的申請。</p>`);
  }
  await store.touchUser(id.email, id.name);
  const { token: session } = await store.createSession(id.email);
  const to = safeReturn(String(form.get("return") || ""));
  return page("登入中", "<p>登入中…</p>", `try{localStorage.setItem("renee_session",${JSON.stringify(session)})}catch(e){}location.replace(${JSON.stringify(to)})`);
}

// ---------------------------------------------------------------- router

async function readJson(request) { try { return await request.json(); } catch { return null; } }

export async function handle(request, env, fetcher = fetch) {
  const url = new URL(request.url);
  const path = url.pathname;
  const store = storeOf(env);
  if (path === "/api/time") return json({ serverTime: new Date().toISOString() });
  if (path === "/api/auth/lf" && request.method === "POST") return lfEntry(request, env, store, fetcher);
  if (path === "/api/auth/config") return json({ lfOrigin: LF_ORIGIN });
  if (!path.startsWith("/api/")) return env.ASSETS.fetch(request);

  const me = await who(request, env, store);
  if (!me) return json({ error: "請先登入" }, 401);
  const isAdmin = RANK[me.role] >= RANK.admin;
  const actor = me.email;

  if (path === "/api/me") return json({ email: me.email, role: me.role });
  if (path === "/api/logout" && request.method === "POST") { await store.revokeSession(me.token); return json({ ok: true }); }
  if (path === "/api/status") return json(await status(env, store, { email: me.email, role: me.role }, new Date(), fetcher));

  if (path === "/api/rerun" && request.method === "POST") {
    if (!isAdmin) return json({ error: "需要管理員權限" }, 403);
    const body = await readJson(request);
    const ids = defaults.profiles.map((p) => p.id);
    if (!body || ![...ids, "all"].includes(body.profile)) return json({ error: "未知的 profile" }, 400);
    const r = await dispatch(env, body.profile, fetcher);
    await store.audit(actor, "collect.rerun", body.profile, r.ok ? "ok" : r.error);
    if (r.ok) for (const id of body.profile === "all" ? ids : [body.profile]) await store.setLastDispatch(id, { at: new Date().toISOString(), by: actor, kind: "manual" });
    return r.ok ? json({ ok: true, note: "已送出，大約 1 到 2 分鐘後資料會更新" }, 202) : json({ error: r.error }, 503);
  }

  if (path === "/api/schedule") {
    if (request.method === "GET") return json(await store.getSchedule(defaults));
    if (request.method !== "PUT") return json({ error: "method" }, 405);
    if (!isAdmin) return json({ error: "需要管理員權限" }, 403);
    try {
      return json(await store.setSchedule(validateSchedule(await readJson(request), defaults), actor));
    } catch (e) { return json({ error: e.message }, 400); }
  }

  // ---- account admin (admin and superuser)
  if (path.startsWith("/api/admin/")) {
    if (!isAdmin) return json({ error: "需要管理員權限" }, 403);
    if (path === "/api/admin/overview") {
      return json({ me: { email: me.email, role: me.role }, superusers: superusers(env), users: await store.listUsers(), requests: await store.listRequests(), audit: (await store.listAudit()).slice(0, 50) });
    }
    const body = request.method === "GET" ? null : await readJson(request);
    const email = String(body?.email || "").trim().toLowerCase();
    if (!email) return json({ error: "缺少 email" }, 400);
    if (superusers(env).includes(email)) return json({ error: "Superuser 由 Cloudflare 設定管理，不能在這裡改" }, 400);
    const target = await store.getUser(email);
    // An admin manages members only; promoting or changing admins is for a Superuser.
    if (me.role !== "superuser" && (body?.role === "admin" || target?.role === "admin")) return json({ error: "只有 Superuser 能新增或變更管理員" }, 403);
    try {
      if (path === "/api/admin/user" && request.method === "POST") return json(await store.upsertUser(email, { role: body.role || "member", active: body.active !== false }, actor));
      if (path === "/api/admin/user" && request.method === "DELETE") { await store.removeUser(email, actor); return json({ ok: true }); }
      if (path === "/api/admin/signout" && request.method === "POST") return json({ ok: true, sessions: await store.revokeUserSessions(email, actor) });
      if (path === "/api/admin/reject" && request.method === "POST") { await store.rejectRequest(email, actor); return json({ ok: true }); }
    } catch (e) { return json({ error: e.message }, 400); }
  }
  return json({ error: "not found" }, 404);
}

// Cron (every 5 minutes): start collection for any profile whose slot just came due.
export async function tick(env, now = new Date(), fetcher = fetch) {
  const store = storeOf(env);
  const sched = await store.getSchedule(defaults);
  const candidates = sched.profiles.filter((p) => p.enabled !== false)
    .flatMap((p) => recentSlots(p, sched, now).map((slot) => ({ id: p.id, slot })));
  const due = await store.takeDue(candidates, now.getTime(), CRON_WINDOW_MS);
  for (const d of due) {
    const r = await dispatch(env, d.id, fetcher);
    await store.setLastDispatch(d.id, { at: now.toISOString(), slot: d.slot, kind: "schedule", ok: r.ok, error: r.error || null });
    await store.audit("schedule", "collect.scheduled", d.id, r.ok ? d.slot : r.error);
  }
  if (now.getUTCMinutes() < 5 && now.getUTCHours() === 19) await store.cleanup(now.getTime()); // ~03:00 Taipei
  return due;
}
