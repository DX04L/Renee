// Shared by every Renee page: the session token from the LF sign-in, API calls and the top bar.
const KEY = "renee_session";
export const token = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
export const signInUrl = () => "/auth/?from=lf&return=" + encodeURIComponent(location.pathname + location.search);

export async function api(path, { method = "GET", body } = {}) {
  const headers = {};
  if (token()) headers.authorization = "Bearer " + token();
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), cache: "no-store" });
  if (res.status === 401) {
    try { localStorage.removeItem(KEY); } catch {}
    location.replace(signInUrl());
    throw new Error("請先登入");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

export async function requireMe() {
  if (!token()) { location.replace(signInUrl()); throw new Error("請先登入"); }
  return api("/api/me");
}

export async function signOut() {
  try { await api("/api/logout", { method: "POST" }); } catch {}
  try { localStorage.removeItem(KEY); } catch {}
  location.replace("/auth/?signedout=1");
}

export const ROLE = { superuser: "Superuser", admin: "管理員", member: "成員" };

export function topBar(me) {
  const nav = document.querySelector("nav.top");
  if (!nav) return;
  nav.innerHTML = "";
  const link = (href, text) => Object.assign(document.createElement("a"), { href, textContent: text });
  nav.append(link("/", "首頁"), link("/news-intelligence-engine/admin/", "新聞排程"));
  if (me.role !== "member") nav.append(link("/admin/", "帳號管理"));
  const who = Object.assign(document.createElement("span"), { className: "me", textContent: `${me.email}（${ROLE[me.role]}）` });
  const out = Object.assign(document.createElement("a"), { href: "#", textContent: "登出" });
  out.onclick = (e) => { e.preventDefault(); signOut(); };
  nav.append(who, out);
}

export const el = (tag, attrs = {}, ...kids) => { const n = document.createElement(tag); Object.assign(n, attrs); n.append(...kids.filter((k) => k != null)); return n; };
export const fmtTime = (iso) => iso ? new Intl.DateTimeFormat("zh-TW", { timeZone: "Asia/Taipei", month: "numeric", day: "numeric", weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso)) : "—";
