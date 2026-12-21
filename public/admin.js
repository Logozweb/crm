let KEY = sessionStorage.getItem("crmKey") || "";
let page = 1, pages = 1, timer;
const $ = (id) => document.getElementById(id);

async function api(path, opts = {}) {
  const res = await fetch(path, { ...opts, headers: { "x-admin-key": KEY, ...(opts.headers || {}) } });
  if (res.status === 401) { logout(); throw new Error("unauthorized"); }
  return res;
}

function el(tag, text) { const e = document.createElement(tag); e.textContent = text ?? ""; return e; }

async function load() {
  const [list, stats] = await Promise.all([
    api(`/api/customers?page=${page}&limit=20&q=${encodeURIComponent($("q").value)}`).then((r) => r.json()),
    api("/api/stats").then((r) => r.json()),
  ]);
  pages = Math.max(list.pages, 1);
  const s = $("stats"); s.replaceChildren();
  [["Total customers", stats.total], ["New today", stats.today], ["Top country", stats.topCountries[0]?.country || "—"]].forEach(([l, v]) => {
    const d = el("div"); d.className = "stat"; d.append(el("b", v), el("span", l)); s.append(d);
  });
  const tb = $("rows"); tb.replaceChildren();
  list.data.forEach((c) => {
    const tr = document.createElement("tr");
    [c.email, c.phone, c.city, c.state, c.country, c.created_at].forEach((v) => tr.append(el("td", v)));
    const td = document.createElement("td");
    const del = el("button", "Delete"); del.className = "danger";
    del.onclick = async () => {
      if (!confirm(`Delete ${c.email}?`)) return;
      await api(`/api/customers/${c.id}`, { method: "DELETE" }); load();
    };
    td.append(del); tr.append(td); tb.append(tr);
  });
  $("info").textContent = `${list.total} result${list.total === 1 ? "" : "s"} · page ${page} of ${pages}`;
  $("prev").disabled = page <= 1; $("next").disabled = page >= pages;
}

function show() { $("login").hidden = true; $("app").hidden = false; load().catch(() => {}); }
function logout() { KEY = ""; sessionStorage.removeItem("crmKey"); $("app").hidden = true; $("login").hidden = false; }

$("loginBtn").onclick = async () => {
  KEY = $("key").value;
  const r = await fetch("/api/stats", { headers: { "x-admin-key": KEY } });
  if (r.ok) { sessionStorage.setItem("crmKey", KEY); $("loginMsg").textContent = ""; show(); }
  else $("loginMsg").textContent = "Wrong admin key.";
};
$("key").addEventListener("keydown", (e) => e.key === "Enter" && $("loginBtn").click());
$("logoutBtn").onclick = logout;
$("prev").onclick = () => { page--; load(); };
$("next").onclick = () => { page++; load(); };
$("q").oninput = () => { clearTimeout(timer); timer = setTimeout(() => { page = 1; load(); }, 250); };
$("exportBtn").onclick = async () => {
  const blob = await (await api("/api/customers/export.csv")).blob();
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "customers.csv"; a.click();
};
if (KEY) show();
