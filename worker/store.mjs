// Account, session and schedule store. Runs inside one Durable Object ("main") in production;
// tests give it an in-memory storage with the same get/put/delete/list API.
const SESSION_DAYS = 14;
const AUDIT_MAX = 200;

export const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
export const sha256 = async (text) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
const norm = (email) => String(email || "").trim().toLowerCase();

export class Store {
  constructor(storage) { this.storage = storage; }

  // ---- users
  async getUser(email) { return (await this.storage.get("user:" + norm(email))) || null; }
  async listUsers() { return [...(await this.storage.list({ prefix: "user:" })).values()].sort((a, b) => a.email.localeCompare(b.email)); }
  async upsertUser(email, patch, actor) {
    email = norm(email);
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error("email 格式不對");
    const existing = await this.getUser(email);
    const old = existing || { email, role: "member", active: true, addedAt: new Date().toISOString(), addedBy: actor };
    const next = { ...old, ...pick(patch, ["role", "active", "name"]) };
    if (!["admin", "member"].includes(next.role)) throw new Error("角色只能是 admin 或 member");
    await this.storage.put("user:" + email, next);
    await this.storage.delete("req:" + email);
    if (next.active === false) await this.revokeUserSessions(email);
    await this.audit(actor, existing ? "user.update" : "user.add", email, pick(patch, ["role", "active"]));
    return next;
  }
  async removeUser(email, actor) {
    email = norm(email);
    await this.storage.delete("user:" + email);
    await this.revokeUserSessions(email);
    await this.audit(actor, "user.remove", email);
  }
  async touchUser(email, name) {
    const u = await this.getUser(email);
    if (u) await this.storage.put("user:" + u.email, { ...u, lastSeenAt: new Date().toISOString(), ...(name && !u.name ? { name } : {}) });
  }

  // ---- access requests (signed in through LF but not on the list yet)
  async addRequest(email, name) {
    email = norm(email);
    const old = await this.storage.get("req:" + email);
    await this.storage.put("req:" + email, { email, name: name || null, at: old?.at || new Date().toISOString(), lastAt: new Date().toISOString() });
  }
  async listRequests() { return [...(await this.storage.list({ prefix: "req:" })).values()].sort((a, b) => a.at.localeCompare(b.at)); }
  async rejectRequest(email, actor) { await this.storage.delete("req:" + norm(email)); await this.audit(actor, "request.reject", norm(email)); }

  // ---- sessions (the browser keeps a random token; only its hash is stored)
  async createSession(email, now = Date.now()) {
    const raw = new Uint8Array(32);
    crypto.getRandomValues(raw);
    const token = btoa(String.fromCharCode(...raw)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    const id = await sha256(token);
    const exp = now + SESSION_DAYS * 86400_000;
    await this.storage.put("sess:" + id, { email: norm(email), exp, createdAt: new Date(now).toISOString() });
    await this.storage.put(`usess:${norm(email)}:${id}`, exp);
    return { token, exp };
  }
  async getSession(token, now = Date.now()) {
    if (!token) return null;
    const id = await sha256(token);
    const s = await this.storage.get("sess:" + id);
    if (!s || s.exp < now) return null;
    return { ...s, id };
  }
  async revokeSession(token) {
    const s = await this.getSession(token, 0);
    if (!s) return;
    await this.storage.delete(["sess:" + s.id, `usess:${s.email}:${s.id}`]);
  }
  async revokeUserSessions(email, actor) {
    email = norm(email);
    const keys = [...(await this.storage.list({ prefix: `usess:${email}:` })).keys()];
    if (keys.length) await this.storage.delete([...keys, ...keys.map((k) => "sess:" + k.split(":").pop())]);
    if (actor) await this.audit(actor, "user.signout", email);
    return keys.length;
  }

  // ---- one-time use of an LF token
  async useTokenOnce(tokenHash, exp) {
    const key = "used:" + tokenHash;
    if (await this.storage.get(key)) return false;
    await this.storage.put(key, exp);
    return true;
  }

  // ---- schedules (our collect timers, aligned to the ChatGPT report times)
  async getSchedule(defaults) { return (await this.storage.get("schedule")) || defaults; }
  async setSchedule(schedule, actor) {
    await this.storage.put("schedule", schedule);
    await this.audit(actor, "schedule.update", null, schedule.profiles.map((p) => `${p.id} ${p.enabled === false ? "off" : p.gpt.times.join(",")}`));
    return schedule;
  }
  // Given candidate slots [{id, slot}], marks and returns those in (now - windowMs, now] not taken yet.
  async takeDue(slots, nowMs, windowMs) {
    const due = [];
    for (const { id, slot } of slots) {
      const t = Date.parse(slot);
      if (!(t <= nowMs && t > nowMs - windowMs)) continue;
      const key = `dispatch:${id}:${slot}`;
      if (await this.storage.get(key)) continue;
      await this.storage.put(key, nowMs);
      due.push({ id, slot });
    }
    return due;
  }
  async setLastDispatch(id, info) { await this.storage.put("last:" + id, info); }
  async getLastDispatch(id) { return (await this.storage.get("last:" + id)) || null; }

  // ---- audit trail
  async audit(actor, action, target = null, detail = null) {
    const log = (await this.storage.get("audit")) || [];
    log.unshift({ at: new Date().toISOString(), actor: actor || "system", action, target, detail });
    await this.storage.put("audit", log.slice(0, AUDIT_MAX));
  }
  async listAudit() { return (await this.storage.get("audit")) || []; }

  // ---- housekeeping (called by the cron)
  async cleanup(now = Date.now()) {
    const drop = [];
    for (const [k, v] of await this.storage.list({ prefix: "used:" })) if (v < now) drop.push(k);
    for (const [k, v] of await this.storage.list({ prefix: "sess:" })) if (v.exp < now) drop.push(k, `usess:${v.email}:${k.slice(5)}`);
    for (const [k, v] of await this.storage.list({ prefix: "dispatch:" })) if (v < now - 3 * 86400_000) drop.push(k);
    for (let i = 0; i < drop.length; i += 128) await this.storage.delete(drop.slice(i, i + 128));
    return drop.length;
  }
}

function pick(obj, keys) {
  const out = {};
  for (const k of keys) if (obj && obj[k] !== undefined) out[k] = obj[k];
  return out;
}

export const STORE_METHODS = ["getUser", "listUsers", "upsertUser", "removeUser", "touchUser", "addRequest", "listRequests",
  "rejectRequest", "createSession", "getSession", "revokeSession", "revokeUserSessions", "useTokenOnce", "getSchedule",
  "setSchedule", "takeDue", "setLastDispatch", "getLastDispatch", "audit", "listAudit", "cleanup"];

// In-memory storage with the Durable Object get/put/delete/list API, for tests and local runs.
export class MemoryStorage {
  constructor() { this.m = new Map(); }
  async get(k) { return structuredClone(this.m.get(k)); }
  async put(k, v) { this.m.set(k, structuredClone(v)); }
  async delete(k) { for (const key of [].concat(k)) this.m.delete(key); }
  async list({ prefix = "" } = {}) { return new Map([...this.m].filter(([k]) => k.startsWith(prefix)).sort().map(([k, v]) => [k, structuredClone(v)])); }
}
