import { api, requireMe, topBar, el, fmtTime, ROLE } from "/assets/session.js";

const me = await requireMe();
topBar(me);
if (me.role === "member") {
  document.body.replaceChildren(el("main", { className: "center" }, el("div", { className: "panel narrow" },
    el("p", { textContent: "帳號管理只有管理員可以使用。" }), el("a", { href: "/news-intelligence-engine/admin/", textContent: "回新聞排程" }))));
  throw new Error("not admin");
}
const msg = document.getElementById("msg");
const say = (text, ok = true) => { msg.className = "msg small " + (ok ? "ok" : "bad"); msg.textContent = text; };
const act = async (path, method, body, done) => {
  try { await api(path, { method, body }); say(done); await load(); } catch (e) { say(e.message, false); }
};
const canTouch = (u) => me.role === "superuser" || u.role !== "admin";
const ACTION = { "user.add": "新增", "user.update": "變更", "user.remove": "移除", "user.signout": "強制登出", "request.reject": "拒絕申請",
  "schedule.update": "修改定時", "collect.rerun": "手動重跑", "collect.scheduled": "定時執行" };

async function load() {
  const o = await api("/api/admin/overview");
  if (me.role !== "superuser") document.querySelector('#addRole option[value="admin"]')?.remove();
  document.getElementById("supers").textContent = o.superusers.length ? `Superuser：${o.superusers.join("、")}` : "還沒設定 Superuser（SUPERUSER_EMAILS）。";
  const req = document.getElementById("requests");
  req.replaceChildren(...(o.requests.length ? o.requests.map((r) => el("div", { className: "row" },
    el("span", { textContent: `${r.name ? r.name + "・" : ""}${r.email}（${fmtTime(r.lastAt || r.at)}）` }),
    el("span", { className: "inline" },
      Object.assign(el("button", { className: "btn small", textContent: "✓ 核准" }), { onclick: () => act("/api/admin/user", "POST", { email: r.email, role: "member" }, "已核准") }),
      Object.assign(el("button", { className: "btn small ghost", textContent: "✕ 拒絕" }), { onclick: () => act("/api/admin/reject", "POST", { email: r.email }, "已拒絕") })))) : [el("span", { textContent: "沒有待審核的申請。" })]));
  document.getElementById("users").replaceChildren(...o.users.map((u) => {
    const editable = canTouch(u);
    const role = el("select", { disabled: !editable || me.role !== "superuser" },
      ...["member", "admin"].map((r) => el("option", { value: r, textContent: ROLE[r], selected: u.role === r })));
    role.onchange = () => act("/api/admin/user", "POST", { email: u.email, role: role.value }, "已變更角色");
    const active = u.active !== false;
    const toggle = Object.assign(el("button", { className: "btn small ghost", textContent: active ? "停用" : "啟用", disabled: !editable }),
      { onclick: () => act("/api/admin/user", "POST", { email: u.email, active: !active }, active ? "已停用" : "已啟用") });
    const out = Object.assign(el("button", { className: "btn small ghost", textContent: "強制登出", disabled: !editable }),
      { onclick: () => act("/api/admin/signout", "POST", { email: u.email }, "已強制登出") });
    const del = Object.assign(el("button", { className: "btn small ghost", textContent: "移除", disabled: !editable }),
      { onclick: () => confirm(`移除 ${u.email}？`) && act("/api/admin/user", "DELETE", { email: u.email }, "已移除") });
    return el("tr", {}, el("td", { textContent: (u.name ? u.name + "・" : "") + u.email }), el("td", {}, role),
      el("td", { className: active ? "ok" : "warn", textContent: active ? "啟用" : "停用" }), el("td", { textContent: fmtTime(u.lastSeenAt) }),
      el("td", {}, el("span", { className: "inline" }, toggle, out, del)));
  }));
  document.getElementById("audit").replaceChildren(...(o.audit.length ? o.audit.map((a) => el("div", { className: "row" },
    el("span", { textContent: `${fmtTime(a.at)} ${a.actor}` }),
    el("span", { textContent: `${ACTION[a.action] || a.action}${a.target ? "：" + a.target : ""}` }))) : [el("span", { textContent: "還沒有紀錄。" })]));
}

document.getElementById("add").onsubmit = (e) => {
  e.preventDefault();
  act("/api/admin/user", "POST", { email: document.getElementById("addEmail").value, role: document.getElementById("addRole").value }, "已新增");
  e.target.reset();
};
load().catch((e) => say(e.message, false));
