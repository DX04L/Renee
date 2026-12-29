import { api, requireMe, topBar, el, fmtTime } from "/assets/session.js";

const TZ = "Asia/Taipei";
const WEEK = ["日", "一", "二", "三", "四", "五", "六"];
const row = (k, v, cls) => el("div", { className: "row" }, el("span", {}, k), el("span", { className: cls || "" }, v));
let skewMs = 0;
let me;

function tick() {
  document.getElementById("taipei").textContent = new Intl.DateTimeFormat("zh-TW", { timeZone: TZ, hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false }).format(new Date(Date.now() + skewMs));
}
async function syncClock() {
  const t0 = Date.now();
  const { serverTime } = await (await fetch("/api/time", { cache: "no-store" })).json();
  skewMs = Date.parse(serverTime) - (t0 + Date.now()) / 2;
  const s = Math.round(skewMs / 1000);
  document.getElementById("offset").textContent = Math.abs(s) <= 1 ? "已同步（差 ≤1 秒）" : `本機${s > 0 ? "慢" : "快"} ${Math.abs(s)} 秒（已校正）`;
}
function until(iso) {
  const m = Math.round((Date.parse(iso) - (Date.now() + skewMs)) / 60000);
  if (m < 60) return `${m} 分鐘後`;
  const h = Math.floor(m / 60);
  return h < 48 ? `${h} 小時 ${m % 60} 分後` : `${Math.floor(h / 24)} 天後`;
}
const when = (g) => (g.repeat === "weekly" ? `每週${WEEK[g.weekday]} ` : "每天 ") + g.times.join("、");

function latestRows(l) {
  if (!l.available) return [row("最近資料", l.note, "warn")];
  const state = l.fixtureMode ? ["測試資料", "warn"] : l.acceptance && !l.acceptance.pass ? ["驗收未過：" + l.acceptance.reasons.join("、"), "bad"] : l.degraded ? ["部分來源失敗", "warn"] : ["正常", "ok"];
  return [
    row("最近資料", `${fmtTime(l.generatedAt)}（${l.ageMinutes} 分鐘前）`, l.fresh ? "ok" : "muted"),
    row("狀態", state[0], state[1]),
    row("候選數", String(l.rows)),
  ];
}

async function rerun(profile, btn) {
  btn.disabled = true;
  btn.textContent = "送出中…";
  try { btn.textContent = (await api("/api/rerun", { method: "POST", body: { profile } })).note; }
  catch (e) { btn.textContent = e.message; }
  setTimeout(load, 90000);
}

function scheduleForm(s) {
  const form = document.getElementById("scheduleForm");
  const lead = el("input", { type: "number", min: 0, max: 180, value: s.collectLeadMinutes, name: "lead", style: "width:6em" });
  const fields = s.profiles.map((p) => {
    const times = el("input", { value: p.gpt.times.join(", "), name: p.id + "-times", size: 14 });
    const on = el("input", { type: "checkbox", checked: p.enabled, name: p.id + "-on" });
    const day = p.gpt.repeat === "weekly" ? el("select", { name: p.id + "-day" }, ...WEEK.map((w, i) => el("option", { value: i, textContent: "週" + w, selected: i === p.gpt.weekday }))) : null;
    return { p, times, on, day, node: el("label", {}, el("span", {}, p.name), el("span", { className: "inline" }, day, times, el("span", { className: "small" }, "啟用"), on)) };
  });
  const save = el("button", { type: "submit", textContent: "儲存定時", className: "btn" });
  form.replaceChildren(el("label", {}, el("span", {}, "ChatGPT 報告前幾分鐘蒐集"), lead), ...fields.map((f) => f.node), save);
  form.onsubmit = async (e) => {
    e.preventDefault();
    const msg = document.getElementById("scheduleMsg");
    const body = {
      collectLeadMinutes: Number(lead.value),
      profiles: fields.map(({ p, times, on, day }) => ({ id: p.id, enabled: on.checked,
        gpt: { repeat: p.gpt.repeat, weekday: day ? Number(day.value) : undefined, times: times.value.split(/[,、\s]+/).filter(Boolean) } })),
    };
    try { await api("/api/schedule", { method: "PUT", body }); msg.className = "msg small ok"; msg.textContent = "已儲存，下一輪就照新時間執行。"; load(); }
    catch (err) { msg.className = "msg small bad"; msg.textContent = err.message; }
  };
}

async function load() {
  const s = await api("/api/status");
  document.getElementById("gptSource").textContent = s.gptSource;
  document.getElementById("runner").textContent = s.runner;
  const isAdmin = s.me.role !== "member";
  const banner = document.getElementById("banner");
  banner.hidden = s.rerunAvailable;
  banner.textContent = "還沒設定 GitHub 權杖（GITHUB_TOKEN），定時與「立即重跑」都還不會真的執行。";
  document.getElementById("profiles").replaceChildren(...s.profiles.map((p) => {
    const btn = isAdmin ? el("button", { textContent: "立即重跑蒐集", disabled: !s.rerunAvailable }) : null;
    if (btn) btn.onclick = () => rerun(p.id, btn);
    const last = p.lastDispatch;
    return el("section", { className: "card" },
      el("h2", { textContent: p.name + (p.enabled ? "" : "（已暫停）") }),
      row("ChatGPT 報告", when(p.gpt)),
      row("下次報告", `${fmtTime(p.nextGpt[0])}（${until(p.nextGpt[0])}）`),
      row("下次蒐集", p.enabled ? `${fmtTime(p.nextCollect[0])}（${until(p.nextCollect[0])}）` : "已暫停", p.enabled ? "" : "warn"),
      row("上次觸發", last ? `${fmtTime(last.at)}・${last.kind === "manual" ? "手動" : "定時"}${last.ok === false ? "・失敗" : ""}` : "—", last?.ok === false ? "bad" : ""),
      ...latestRows(p.latest), btn);
  }));
  document.getElementById("schedulePanel").hidden = !isAdmin;
  if (isAdmin && !document.getElementById("scheduleForm").childElementCount) scheduleForm(s);
  const runs = document.getElementById("runs");
  if (!s.runs.available) runs.textContent = s.runs.note;
  else runs.replaceChildren(...s.runs.runs.map((r) => el("div", { className: "row" },
    el("a", { href: r.url, textContent: `${fmtTime(r.createdAt)} ${r.title}`, target: "_blank", rel: "noopener" }),
    el("span", { className: r.conclusion === "success" ? "ok" : r.status !== "completed" ? "warn" : "bad", textContent: r.status === "completed" ? r.conclusion : r.status }))));
}

me = await requireMe();
topBar(me);
await syncClock().catch(() => { document.getElementById("offset").textContent = "無法連線伺服器"; });
tick();
setInterval(tick, 1000);
setInterval(() => syncClock().catch(() => {}), 300000);
load().catch((e) => { document.getElementById("profiles").textContent = "讀取失敗：" + e.message; });
setInterval(() => load().catch(() => {}), 60000);
