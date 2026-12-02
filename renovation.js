// ====== 裝潢報價頁 ======
// WEBAPP_URL / api() / 登入流程 / showConfirm 等共用邏輯在 shared.js。
// 價格欄位是「單價」，小計＝數量 × 單價；優惠價沒填就當沒優惠（＝原價），原價沒填就當只有成交價。
// 統計一律不含「備選」(dropped)。

const RENO_STATUSES = [
  { key: "quoted", label: "報價中" },
  { key: "signed", label: "已簽約" },
  { key: "paid", label: "已付款" },
  { key: "dropped", label: "備選" },
];
const RENO_PAY_KINDS = [
  { key: "deposit", label: "定金" },
  { key: "installment", label: "期款" },
  { key: "final", label: "尾款" },
  { key: "other", label: "其他" },
];
const RENO_CATEGORIES = ["裝潢", "家具", "家電", "其他"]; // 商家層級；沒設定的商家算「裝潢」（跟後端 RENO_CATEGORIES 一致）
const reno = { items: [], log: [], payments: [], vendors: [], filter: "all", vendor: "all", category: "all", open: new Set() };

function applyReno(data) {
  reno.log = (data && data.log) || [];
  reno.items = renoDedupeItems((data && data.items) || [], reno.log);
  reno.payments = (data && data.payments) || [];
  reno.vendors = (data && data.vendors) || [];
}

window.loadPageData = async function () {
  applyReno(await api("getReno"));
  renderReno();
};

// ====== 純邏輯（regression-check 會測）======
// 同商家、同名稱（忽略空白、全形半形、大小寫）只該有一個品項；Sheet 裡如果有重複的列
// （匯入時名稱寫法微差、同時匯入…），一律以「最新」的那一列為準，舊的列併進它的 ids / olds，
// 報價紀錄也一起看。最新 = updatedAt（沒有就 createdAt）較晚者；一樣晚就取 Sheet 後面的列。
// 若報價紀錄裡有比品項列更新的一筆（品項列沒跟上），數量／價格／備註也以紀錄為準。
function renoNameKey(s) {
  return String(s === undefined || s === null ? "" : s).normalize("NFKC").replace(/\s+/g, "").toLowerCase();
}
function renoStamp(row) {
  return String(row.updatedAt || row.createdAt || "");
}
function renoDedupeItems(items, log) {
  const groups = new Map();
  items.forEach((it, i) => {
    const key = String(it.vendor) + "\u0000" + renoNameKey(it.name);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ it, i });
  });
  const out = [];
  groups.forEach(list => {
    let best = list[0];
    list.forEach(x => { if (renoStamp(x.it) >= renoStamp(best.it)) best = x; });
    const merged = Object.assign({}, best.it);
    merged.ids = list.map(x => x.it.id);
    merged.olds = list.filter(x => x !== best).map(x => x.it);
    const mine = (log || []).filter(l => merged.ids.includes(l.itemId));
    let newest = null;
    mine.forEach(l => { if (!newest || String(l.createdAt || "") >= String(newest.createdAt || "")) newest = l; });
    if (newest && String(newest.createdAt || "") > renoStamp(merged)) {
      ["qty", "unit", "listPrice", "dealPrice", "note"].forEach(k => { merged[k] = newest[k]; });
    }
    out.push({ pos: list[0].i, item: merged });
  });
  return out.sort((a, b) => a.pos - b.pos).map(x => x.item);
}

// 一個品項的所有版本（舊 → 新）：報價紀錄＋自己沒有紀錄的列（含重複的舊列）；版本編號重新依時間排，不用各列自己的 round
function renoVersions(it, log) {
  const ids = it.ids || [it.id];
  const rows = (log || []).filter(l => ids.includes(l.itemId)).map(l => ({ src: l, date: String(l.date || ""), stamp: String(l.createdAt || "") }));
  [it, ...(it.olds || [])].forEach(o => {
    if (!(log || []).some(l => l.itemId === o.id)) rows.push({ src: o, date: String(o.createdAt || "").slice(0, 10), stamp: renoStamp(o) });
  });
  rows.sort((a, b) => a.date.localeCompare(b.date) || a.stamp.localeCompare(b.stamp));
  return rows.map((r, i) => Object.assign(r, { n: i + 1 }));
}

function renoMoney(n) {
  return "NT$ " + Math.round(Number(n) || 0).toLocaleString("en-US");
}

function renoNum(v) {
  return v === "" || v === null || v === undefined ? null : Number(v);
}

// 一個品項的有效單價與小計；原價、優惠價缺一個就拿另一個補
function renoLine(it) {
  const qty = renoNum(it.qty);
  const q = qty === null || !Number.isFinite(qty) ? 1 : qty;
  const list = renoNum(it.listPrice), deal = renoNum(it.dealPrice);
  const unitDeal = deal !== null ? deal : (list !== null ? list : 0);
  const unitList = list !== null ? list : unitDeal;
  return { qty: q, unitList, unitDeal, list: q * unitList, deal: q * unitDeal };
}

function renoSummarize(items) {
  const out = { list: 0, deal: 0, saved: 0, byStatus: {} };
  RENO_STATUSES.forEach(s => { out.byStatus[s.key] = { count: 0, deal: 0 }; });
  items.forEach(it => {
    const st = out.byStatus[it.status] ? it.status : "quoted";
    const l = renoLine(it);
    out.byStatus[st].count += 1;
    if (st === "dropped") return;
    out.byStatus[st].deal += l.deal;
    out.list += l.list;
    out.deal += l.deal;
  });
  out.saved = out.list - out.deal;
  return out;
}

// 付款：每家商家的總額（不含「備選」）− 付款合計 = 尚餘（負數 = 多付）
function renoPaySummary(items, payments) {
  const out = { total: 0, paid: 0, remaining: 0, byVendor: {} };
  const slot = v => (out.byVendor[v] = out.byVendor[v] || { total: 0, paid: 0, remaining: 0 });
  items.forEach(it => { if (it.status !== "dropped") slot(it.vendor).total += renoLine(it).deal; });
  payments.forEach(p => { slot(p.vendor).paid += Number(p.amount) || 0; });
  Object.keys(out.byVendor).forEach(v => {
    const b = out.byVendor[v];
    b.remaining = b.total - b.paid;
    out.total += b.total; out.paid += b.paid;
  });
  out.remaining = out.total - out.paid;
  return out;
}

function renoVendorCategory(vendors, vendor) {
  const row = vendors.find(v => v.vendor === vendor);
  return row && RENO_CATEGORIES.includes(row.category) ? row.category : "裝潢";
}

// 每個類別的合計（只列有品項的類別，依 RENO_CATEGORIES 的順序）：優惠價、原價、已付、尚餘
function renoCategorySummary(items, payments, vendors) {
  const pay = renoPaySummary(items, payments);
  const out = {};
  Object.keys(pay.byVendor).forEach(v => {
    const cat = renoVendorCategory(vendors, v);
    const b = pay.byVendor[v];
    const c = (out[cat] = out[cat] || { deal: 0, list: 0, paid: 0, remaining: 0 });
    c.deal += b.total; c.paid += b.paid; c.remaining += b.remaining;
  });
  items.forEach(it => {
    if (it.status === "dropped") return;
    const c = out[renoVendorCategory(vendors, it.vendor)];
    if (c) c.list += renoLine(it).list;
  });
  return RENO_CATEGORIES.filter(c => out[c]).map(c => Object.assign({ category: c }, out[c]));
}

// 確定／估算：品項狀態「已簽約、已付款」算確定，「報價中」算估算（備選不計）。
// 已付款先沖確定的部分、多出來的才沖估算；工程（類別「裝潢」）的估算部分另外預留 buffer（變動空間，預設 15%）。
// 商家狀態：還有估算品項＝estimating；全部確定且付清（已付 ≥ 確定總額）＝settled；其餘＝certain。類別取最不確定的那個。
const RENO_BUFFER = 0.15;
function renoCertainty(items, payments, vendors, buffer) {
  const v = {};
  const slot = n => (v[n] = v[n] || { cert: 0, est: 0, paid: 0 });
  items.forEach(it => {
    if (it.status === "dropped") return;
    const d = renoLine(it).deal;
    if (it.status === "signed" || it.status === "paid") slot(it.vendor).cert += d; else slot(it.vendor).est += d;
  });
  payments.forEach(p => { slot(p.vendor).paid += Number(p.amount) || 0; });
  const out = { total: 0, paid: 0, certainUnpaid: 0, estUnpaid: 0, estTotal: 0, reserve: 0, categories: [] };
  const cats = {};
  Object.keys(v).forEach(name => {
    const b = v[name];
    const spill = Math.max(0, b.paid - b.cert);
    out.total += b.cert + b.est; out.paid += b.paid;
    out.certainUnpaid += Math.max(0, b.cert - b.paid);
    out.estUnpaid += Math.max(0, b.est - spill);
    out.estTotal += b.est;
    const cat = renoVendorCategory(vendors, name);
    if (cat === "裝潢" && b.est > 0) out.reserve += b.est * (buffer === undefined ? RENO_BUFFER : buffer);
    const state = b.est > 0 ? "estimating" : (b.paid >= b.cert ? "settled" : "certain");
    const c = (cats[cat] = cats[cat] || { category: cat, deal: 0, paid: 0, remaining: 0, rank: 0, state: "settled" });
    c.deal += b.cert + b.est; c.paid += b.paid; c.remaining += b.cert + b.est - b.paid;
    const rank = { settled: 0, certain: 1, estimating: 2 }[state];
    if (rank >= c.rank) { c.rank = rank; c.state = state; }
  });
  out.categories = RENO_CATEGORIES.filter(c => cats[c]).map(c => cats[c]);
  return out;
}

// 匯入：{ vendor, date, note?, items: [{ name, qty?, unit?, listPrice?, dealPrice?, note?, status? }] }
function parseRenoImport(text) {
  let data;
  try { data = JSON.parse(text); } catch (e) { return null; }
  if (!data || !Array.isArray(data.items)) return null;
  const problems = [];
  const vendor = String(data.vendor || "").trim();
  const date = String(data.date || "").trim();
  if (!vendor) problems.push("沒有商家（vendor）");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) problems.push(`報價日期「${date}」格式要 yyyy-MM-dd`);
  const items = [];
  const seen = new Set();
  data.items.forEach((it, i) => {
    const tag = `第 ${i + 1} 筆`;
    const name = String((it && it.name) || "").trim();
    if (!name) { problems.push(`${tag}：沒有品項名稱`); return; }
    const bad = [];
    const price = (k, label) => {
      const raw = it[k];
      if (raw === undefined || raw === null || raw === "") return "";
      const n = parseStrictNumber(raw);
      if (n === null) { bad.push(`${label}「${raw}」不是有效數字`); return ""; }
      return n;
    };
    const listPrice = price("listPrice", "原價");
    const dealPrice = price("dealPrice", "優惠價");
    let qty = 1;
    if (it.qty !== undefined && it.qty !== null && it.qty !== "") {
      qty = parseStrictNumber(it.qty);
      if (qty === null || qty < 0) { bad.push(`數量「${it.qty}」不是有效數字`); qty = 1; }
    }
    if (listPrice === "" && dealPrice === "") bad.push("原價和優惠價至少要有一個");
    const status = String(it.status || "").trim();
    if (status && !RENO_STATUSES.some(s => s.key === status)) bad.push(`狀態「${status}」不是 quoted／signed／paid／dropped`);
    if (seen.has(name)) bad.push("品項名稱重複了");
    if (bad.length) { problems.push(`${tag}（${name}）：${bad.join("；")}`); return; }
    seen.add(name);
    items.push({ name, qty, unit: String(it.unit || "").trim(), listPrice, dealPrice, note: String(it.note || "").trim(), status });
  });
  if (!items.length && !problems.length) problems.push("items 是空的");
  const payments = [];
  if (data.payments !== undefined && !Array.isArray(data.payments)) problems.push("payments 要是陣列");
  (Array.isArray(data.payments) ? data.payments : []).forEach((x, i) => {
    const tag = `第 ${i + 1} 筆付款`;
    const kind = String((x && x.kind) || "").trim();
    const amount = x && x.amount !== undefined && x.amount !== "" ? parseStrictNumber(x.amount) : null;
    const pdate = String((x && x.date) || "").trim();
    const bad = [];
    if (!RENO_PAY_KINDS.some(k => k.key === kind)) bad.push(`類型「${kind}」不是 deposit／installment／final／other`);
    if (amount === null || amount === 0) bad.push("金額要是數字且不能是 0");
    if (pdate && !/^\d{4}-\d{2}-\d{2}$/.test(pdate)) bad.push(`日期「${pdate}」格式要 yyyy-MM-dd`);
    if (bad.length) { problems.push(`${tag}：${bad.join("；")}`); return; }
    payments.push({ kind, amount, date: pdate, note: String((x && x.note) || "").trim() });
  });
  const category = String(data.category || "").trim();
  if (category && !RENO_CATEGORIES.includes(category)) problems.push(`類別「${category}」不是 ${RENO_CATEGORIES.join("／")}`);
  return { vendor, date, note: String(data.note || "").trim(), category, payments, items, problems };
}

// 匯入前預覽：哪些是新增、哪些有調價、哪些沒變（跟後端 importRenoQuote 的比對規則一致：商家＋品項名稱）
function renoImportPlan(existing, parsed, existingPayments) {
  const plan = { added: [], changed: [], same: [], newPayments: [] };
  (parsed.payments || []).forEach(x => {
    const dup = (existingPayments || []).some(e => e.vendor === parsed.vendor && e.kind === x.kind && Number(e.amount) === x.amount && String(e.date || "") === x.date);
    if (!dup) plan.newPayments.push(x);
  });
  parsed.items.forEach(f => {
    const row = existing.find(r => r.vendor === parsed.vendor && r.name === f.name);
    if (!row) { plan.added.push(f); return; }
    const same = Number(row.qty) === f.qty && String(row.unit) === f.unit &&
      String(row.listPrice) === String(f.listPrice) && String(row.dealPrice) === String(f.dealPrice) &&
      String(row.note) === f.note && (f.status === "" || row.status === f.status);
    if (same) plan.same.push(f);
    else plan.changed.push({ before: renoLine(row), after: renoLine(f), name: f.name });
  });
  return plan;
}

// ====== 渲染 ======
function statusLabel(key) {
  const s = RENO_STATUSES.find(x => x.key === key);
  return s ? s.label : "報價中";
}

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function renderReno() {
  renderRenoSummary();
  renderRenoVendorSelect();
  renderRenoFilter();
  renderRenoVendors();
}

function renderRenoSummary() {
  const host = document.getElementById("renoSummary");
  host.innerHTML = "";
  if (!reno.items.length) { host.appendChild(el("p", "progress-line", "還沒有報價。按上面的「匯入報價」貼上整理好的資料。")); return; }
  const s = renoSummarize(reno.items);
  const grid = el("div", "reno-stats");
  const stat = (label, value, cls, sub) => {
    const d = el("div", "reno-stat" + (cls ? " " + cls : ""));
    d.appendChild(el("span", "reno-stat-label", label));
    d.appendChild(el("strong", "reno-stat-value", value));
    if (sub) d.appendChild(el("span", "reno-stat-sub", sub));
    grid.appendChild(d);
  };
  const cty = renoCertainty(reno.items, reno.payments, reno.vendors);
  const hi = cty.total + cty.reserve;
  const range = (lo, up) => (up - lo >= 1 ? `約 ${renoMoney(lo)} ~ ${renoMoney(up)}` : renoMoney(lo));
  stat("預估總額", range(cty.total, hi), "main", cty.reserve > 0 ? `報價 ${renoMoney(cty.total)}，工程預留 ${Math.round(RENO_BUFFER * 100)}% 變動後上限 ${renoMoney(hi)}` : "");
  stat("已付", renoMoney(cty.paid));
  stat("已確定未付", renoMoney(cty.certainUnpaid), "good", "已簽約／已付款的品項還沒付的");
  stat("還在變（預估尚餘）", range(cty.estUnpaid, cty.estUnpaid + cty.reserve), "wide remain", "還在報價中的品項（工程）還沒付的，現場狀況會改變");
  host.appendChild(grid);
  const STATE_LABEL = { settled: "已結清", certain: "已確定", estimating: "估算中" };
  const settled = cty.categories.filter(c => c.state === "settled");
  cty.categories.filter(c => c.state !== "settled").forEach(c => {
    const line = el("p", "progress-line reno-cat-line");
    line.appendChild(el("span", "reno-cat-tag reno-state-" + c.state, STATE_LABEL[c.state]));
    line.appendChild(document.createTextNode(`　${c.category}　${renoMoney(c.deal)}　·　已付 ${renoMoney(c.paid)}　·　尚餘 ${renoMoney(c.remaining)}`));
    host.appendChild(line);
  });
  if (settled.length) {
    const line = el("p", "progress-line reno-cat-line");
    line.appendChild(el("span", "reno-cat-tag reno-state-settled", "已結清"));
    line.appendChild(document.createTextNode("　" + settled.map(c => `${c.category} ${renoMoney(c.deal)}`).join("、")));
    host.appendChild(line);
  }
  // 原價、省下、報價進度是談價過程的參考資料，收在「更多」裡（預設收起）
  const by = s.byStatus;
  const more = el("details", "reno-more");
  more.appendChild(el("summary", "", "更多"));
  more.appendChild(el("p", "progress-line", `原價總額 ${renoMoney(s.list)}　·　省下 ${renoMoney(s.saved)}`));
  more.appendChild(el("p", "progress-line",
    `報價中 ${renoMoney(by.quoted.deal)}（${by.quoted.count} 項）　·　已簽約 ${renoMoney(by.signed.deal)}　·　已付款 ${renoMoney(by.paid.deal)}` + (by.dropped.count ? `　·　備選 ${by.dropped.count} 項（不計入）` : "")));
  host.appendChild(more);
}

function renoVendorList() {
  const vendors = [];
  reno.items.forEach(it => { if (!vendors.includes(it.vendor)) vendors.push(it.vendor); });
  return vendors;
}

// 類別、商家兩個下拉：類別選了之後，商家下拉只列那個類別的商家；只有 1 個類別／1 家商家時不顯示
function renderRenoVendorSelect() {
  const all = renoVendorList();
  const catSel = document.getElementById("renoCategorySelect");
  const cats = RENO_CATEGORIES.filter(c => all.some(v => renoVendorCategory(reno.vendors, v) === c));
  if (reno.category !== "all" && !cats.includes(reno.category)) reno.category = "all";
  catSel.innerHTML = "";
  catSel.appendChild(new Option("全部類別", "all"));
  cats.forEach(c => catSel.appendChild(new Option(c, c)));
  catSel.value = reno.category;
  catSel.classList.toggle("hidden", cats.length < 2);

  const sel = document.getElementById("renoVendorSelect");
  const vendors = all.filter(v => reno.category === "all" || renoVendorCategory(reno.vendors, v) === reno.category);
  if (reno.vendor !== "all" && !vendors.includes(reno.vendor)) reno.vendor = "all";
  sel.innerHTML = "";
  sel.appendChild(new Option(`全部商家（${vendors.length}）`, "all"));
  vendors.forEach(v => sel.appendChild(new Option(v, v)));
  sel.value = reno.vendor;
  sel.classList.toggle("hidden", vendors.length < 2);
}
document.getElementById("renoCategorySelect").addEventListener("change", (e) => {
  reno.category = e.target.value;
  renderRenoVendorSelect();
  renderRenoVendors();
});
document.getElementById("renoVendorSelect").addEventListener("change", (e) => {
  reno.vendor = e.target.value;
  renderRenoVendors();
});

function renderRenoFilter() {
  const host = document.getElementById("renoFilter");
  host.innerHTML = "";
  [{ key: "all", label: "全部" }, ...RENO_STATUSES].forEach(s => {
    const b = el("button", "seg-btn" + (reno.filter === s.key ? " on" : ""), s.label);
    b.type = "button";
    b.addEventListener("click", () => { reno.filter = s.key; renderRenoFilter(); renderRenoVendors(); });
    host.appendChild(b);
  });
}

function renderRenoVendors() {
  const host = document.getElementById("renoVendors");
  host.innerHTML = "";
  const vendors = renoVendorList();
  let any = false;
  vendors.forEach(vendor => {
    if (reno.vendor !== "all" && vendor !== reno.vendor) return;
    if (reno.category !== "all" && renoVendorCategory(reno.vendors, vendor) !== reno.category) return;
    const all = reno.items.filter(it => it.vendor === vendor);
    const shown = all.filter(it => reno.filter === "all" || (it.status || "quoted") === reno.filter);
    if (!shown.length) return;
    any = true;
    host.appendChild(renderRenoVendor(vendor, all, shown));
  });
  if (reno.items.length && !any) host.appendChild(el("p", "progress-line", "這個狀態下沒有品項"));
}

// 商家小卡：平常只看到「商家名＋優惠後總額」，點標題列展開看付款與品項（展開狀態記在 reno.open；
// 商家下拉選了單一商家時直接展開）。類別下拉與「刪除」在展開後的第一列，避免點到就收合。
function renderRenoVendor(vendor, all, shown) {
  const box = el("div", "reno-vendor");
  const sum = renoSummarize(shown);
  const open = reno.open.has(vendor) || reno.vendor !== "all";
  const head = el("div", "reno-vendor-head");
  head.setAttribute("role", "button");
  head.tabIndex = 0;
  head.setAttribute("aria-expanded", open ? "true" : "false");
  const nameRow = el("div", "reno-vendor-namerow");
  nameRow.appendChild(el("span", "reno-chev" + (open ? " open" : ""), "▸"));
  nameRow.appendChild(el("h3", "reno-vendor-name", vendor));
  const cat = renoVendorCategory(reno.vendors, vendor);
  if (cat !== "裝潢" || reno.vendors.length) nameRow.appendChild(el("span", "reno-cat-tag", cat));
  head.appendChild(nameRow);
  const tot = el("div", "reno-vendor-total");
  tot.appendChild(el("strong", "", renoMoney(sum.deal)));
  const pay = renoPaySummary(all, reno.payments.filter(p => p.vendor === vendor)).byVendor[vendor];
  const hasPay = reno.payments.some(p => p.vendor === vendor);
  if (hasPay && pay) tot.appendChild(el("span", "reno-vendor-orig", pay.remaining < 0 ? `已付 ${renoMoney(pay.paid)}，多付 ${renoMoney(-pay.remaining)}` : `已付 ${renoMoney(pay.paid)}　尚餘 ${renoMoney(pay.remaining)}`));
  else if (sum.saved > 0) tot.appendChild(el("span", "reno-vendor-orig", `原價 ${renoMoney(sum.list)}，省 ${renoMoney(sum.saved)}`));
  head.appendChild(tot);
  const toggle = () => {
    if (reno.open.has(vendor)) reno.open.delete(vendor); else reno.open.add(vendor);
    renderRenoVendors();
  };
  head.addEventListener("click", toggle);
  head.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggle(); } });
  box.appendChild(head);
  if (!open) return box;

  const body = el("div", "reno-vendor-body");
  const tools = el("div", "reno-vendor-tools");
  const catPick = el("select", "reno-status reno-cat-pick");
  catPick.setAttribute("aria-label", "類別");
  RENO_CATEGORIES.forEach(c => catPick.appendChild(new Option(c, c)));
  catPick.value = cat;
  catPick.addEventListener("change", () => runRenoWrite(box, () => api("setRenoCategory", { vendor, category: catPick.value }), "更新失敗", () => { catPick.value = cat; }));
  tools.appendChild(el("span", "reno-sub", "類別"));
  tools.appendChild(catPick);
  const delV = el("button", "ghost-btn reno-del", "刪除商家");
  delV.type = "button";
  delV.title = "刪除這個商家的全部品項";
  delV.addEventListener("click", async () => {
    if (!(await showConfirm(`確定刪除「${vendor}」的全部 ${all.length} 個品項和報價紀錄？`))) return;
    await runRenoWrite(box, () => api("deleteRenoVendor", { vendor }), "刪除失敗");
  });
  tools.appendChild(delV);
  body.appendChild(tools);
  if (sum.saved > 0) body.appendChild(el("p", "progress-line", `原價 ${renoMoney(sum.list)}，省 ${renoMoney(sum.saved)}`));
  body.appendChild(renderRenoPayments(vendor, all));
  const list = el("ul", "item-list reno-items");
  shown.forEach(it => list.appendChild(renderRenoItem(it)));
  body.appendChild(list);
  box.appendChild(body);
  return box;
}

function renderRenoPayments(vendor, all) {
  const wrap = el("div", "reno-pay");
  const ps = reno.payments.filter(p => p.vendor === vendor)
    .sort((a, b) => String(a.date || "9999").localeCompare(String(b.date || "9999")));
  const b = renoPaySummary(all, ps).byVendor[vendor] || { total: 0, paid: 0, remaining: 0 };
  ps.forEach(p => {
    const row = el("div", "reno-pay-row");
    const kind = (RENO_PAY_KINDS.find(k => k.key === p.kind) || RENO_PAY_KINDS[3]).label;
    row.appendChild(el("span", "reno-pay-main", `${kind}${p.date ? "　" + String(p.date).slice(5).replace("-", "/") : ""}${p.note ? "　" + p.note : ""}`));
    row.appendChild(el("strong", "", renoMoney(p.amount)));
    const del = el("button", "delete-btn", "✕");
    del.type = "button";
    del.title = "刪除這筆付款";
    del.addEventListener("click", async () => {
      if (!(await showConfirm(`確定刪除這筆付款（${kind} ${renoMoney(p.amount)}）？`))) return;
      await runRenoWrite(row, () => api("deleteRenoPayment", { id: p.id }), "刪除失敗");
    });
    row.appendChild(del);
    wrap.appendChild(row);
  });
  const foot = el("div", "reno-pay-foot");
  const text = ps.length
    ? (b.remaining < 0 ? `已付 ${renoMoney(b.paid)}，多付 ${renoMoney(-b.remaining)}` : `已付 ${renoMoney(b.paid)}　·　尚餘 ${renoMoney(b.remaining)}`)
    : `尚餘 ${renoMoney(b.remaining)}（還沒付款）`;
  foot.appendChild(el("span", "reno-pay-remaining", text));
  const add = el("button", "ghost-btn reno-del", "＋ 付款");
  add.type = "button";
  add.addEventListener("click", () => openRenoPay(vendor, b.remaining));
  foot.appendChild(add);
  wrap.appendChild(foot);
  return wrap;
}

function renderRenoItem(it) {
  const st = it.status || "quoted";
  const l = renoLine(it);
  const li = el("li", "item-row reno-row" + (st === "dropped" ? " done" : ""));
  const main = el("div", "reno-main");
  main.appendChild(el("span", "item-text", it.name));
  const unit = String(it.unit || "");
  const sub = [`${l.qty}${unit ? " " + unit : ""} × ${renoMoney(l.unitDeal)}`];
  if (it.note) sub.push(String(it.note));
  main.appendChild(el("span", "reno-sub", sub.join("　·　")));
  li.appendChild(main);

  const price = el("div", "reno-price");
  price.appendChild(el("strong", "", renoMoney(l.deal)));
  if (l.list !== l.deal) price.appendChild(el("s", "reno-orig", renoMoney(l.list)));
  li.appendChild(price);

  const sel = el("select", "reno-status");
  sel.setAttribute("aria-label", "狀態");
  RENO_STATUSES.forEach(s => sel.appendChild(new Option(s.label, s.key)));
  sel.value = st;
  sel.addEventListener("change", () => runRenoWrite(li, () => api("setRenoStatus", { ids: JSON.stringify(it.ids || [it.id]), status: sel.value }), "更新失敗", () => { sel.value = st; }));
  li.appendChild(sel);

  const rounds = renoVersions(it, reno.log).length;
  const hist = el("button", "habit-info-btn", rounds > 1 ? `ⓘ${rounds}` : "ⓘ");
  hist.type = "button";
  hist.title = `報價紀錄（${rounds} 輪）`;
  hist.setAttribute("aria-label", "報價紀錄");
  hist.addEventListener("click", () => openRenoHistory(it));
  li.appendChild(hist);

  const del = el("button", "delete-btn", "✕");
  del.type = "button";
  del.title = "刪除";
  del.addEventListener("click", async () => {
    if (!(await showConfirm(`確定刪除「${it.name}」和它的報價紀錄？`))) return;
    await runRenoWrite(li, async () => {
      let data;
      for (const id of (it.ids || [it.id])) data = await api("deleteRenoItem", { id });
      return data;
    }, "刪除失敗");
  });
  li.appendChild(del);

  li.dataset.lockKey = `reno:${it.id}`;
  lockIfPending(li);
  return li;
}

async function runRenoWrite(rowEl, call, failText, onFail) {
  await withRowLock(rowEl, async () => {
    try {
      applyReno(await call());
      releasePending(rowEl);
      renderReno();
    } catch (err) {
      if (onFail) onFail();
      setStatus(failText + "：" + err.message, true);
    }
  });
}

// ====== History ======
function openRenoHistory(it) {
  document.getElementById("renoHistoryTitle").textContent = `${it.vendor}｜${it.name}`;
  const body = document.getElementById("renoHistoryBody");
  body.innerHTML = "";
  const rows = renoVersions(it, reno.log);
  if (!rows.length) body.appendChild(el("p", "progress-line", "沒有報價紀錄"));
  let prev = null;
  const latest = rows.length ? renoLine(rows[rows.length - 1].src) : null;
  rows.forEach((v, idx) => {
    const r = v.src;
    const isLast = idx === rows.length - 1;
    const l = renoLine(r);
    const card = el("div", "reno-round");
    const top = el("div", "reno-round-top");
    top.appendChild(el("strong", "", `第 ${v.n} 輪` + (isLast ? "（最新）" : "")));
    top.appendChild(el("span", "reno-sub", v.date));
    card.appendChild(top);
    const unit = String(r.unit || "");
    card.appendChild(el("div", "", `${l.qty}${unit ? " " + unit : ""} × 優惠 ${renoMoney(l.unitDeal)}` + (l.unitList !== l.unitDeal ? `（原價 ${renoMoney(l.unitList)}）` : "")));
    const tot = el("div", "reno-round-total");
    tot.appendChild(el("strong", "", `小計 ${renoMoney(l.deal)}`));
    if (prev) {
      const d = l.deal - prev.deal;
      const chg = el("span", "reno-chg " + (d < 0 ? "down" : d > 0 ? "up" : ""), d === 0 ? "與上一輪相同" : `${d < 0 ? "▼ 少" : "▲ 多"} ${renoMoney(Math.abs(d))}`);
      tot.appendChild(chg);
    }
    card.appendChild(tot);
    if (!isLast && latest) {
      const dl = latest.deal - l.deal;
      card.appendChild(el("div", "reno-chg " + (dl < 0 ? "down" : dl > 0 ? "up" : ""), dl === 0 ? "與最新版小計相同" : `最新版比這一輪${dl < 0 ? "少" : "多"} ${renoMoney(Math.abs(dl))}`));
    }
    if (r.note) card.appendChild(el("div", "reno-sub", String(r.note)));
    body.appendChild(card);
    prev = l;
  });
  document.getElementById("renoHistoryModal").classList.remove("hidden");
}

document.getElementById("renoHistoryClose").addEventListener("click", () => document.getElementById("renoHistoryModal").classList.add("hidden"));
document.getElementById("renoHistoryModal").addEventListener("click", (e) => {
  if (e.target.id === "renoHistoryModal") e.target.classList.add("hidden");
});

// ====== 記付款 ======
let renoPayVendor = null;
function openRenoPay(vendor, remaining) {
  renoPayVendor = vendor;
  document.getElementById("renoPayTitle").textContent = `記一筆付款｜${vendor}`;
  document.getElementById("renoPayKind").value = reno.payments.some(p => p.vendor === vendor) ? "installment" : "deposit";
  document.getElementById("renoPayDate").value = toDateStr(new Date());
  document.getElementById("renoPayAmount").value = "";
  document.getElementById("renoPayAmount").placeholder = remaining > 0 ? `尚餘 ${Math.round(remaining)}` : "付了多少";
  document.getElementById("renoPayNote").value = "";
  document.getElementById("renoPayMsg").textContent = "";
  document.getElementById("renoPayModal").classList.remove("hidden");
}
function closeRenoPay() {
  document.getElementById("renoPayModal").classList.add("hidden");
  renoPayVendor = null;
}
document.getElementById("renoPayClose").addEventListener("click", closeRenoPay);
document.getElementById("renoPayModal").addEventListener("click", (e) => {
  if (e.target.id === "renoPayModal") closeRenoPay();
});
document.getElementById("renoPayForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!renoPayVendor) return;
  const form = e.target;
  const msg = document.getElementById("renoPayMsg");
  const amount = parseStrictNumber(document.getElementById("renoPayAmount").value);
  if (amount === null || amount === 0) { msg.textContent = "請填金額（數字，不能是 0）"; return; }
  setFormBusy(form, true);
  try {
    applyReno(await api("addRenoPayment", {
      vendor: renoPayVendor, kind: document.getElementById("renoPayKind").value, amount,
      date: document.getElementById("renoPayDate").value, note: document.getElementById("renoPayNote").value.trim(),
    }));
    renderReno();
    closeRenoPay();
    showToast("已記下付款");
  } catch (err) {
    msg.textContent = "記錄失敗：" + err.message;
  } finally {
    setFormBusy(form, false);
  }
});

// ====== 匯入 ======
function closeRenoImport() {
  document.getElementById("renoImportModal").classList.add("hidden");
}
document.getElementById("openRenoImport").addEventListener("click", () => {
  document.getElementById("renoImportText").value = "";
  document.getElementById("renoImportMsg").textContent = "";
  document.getElementById("renoImportModal").classList.remove("hidden");
});
document.getElementById("renoImportClose").addEventListener("click", closeRenoImport);
document.getElementById("renoImportModal").addEventListener("click", (e) => {
  if (e.target.id === "renoImportModal") closeRenoImport();
});

document.getElementById("renoImportForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const form = e.target;
  const msg = document.getElementById("renoImportMsg");
  const parsed = parseRenoImport(document.getElementById("renoImportText").value);
  if (!parsed) { msg.textContent = "格式不對，請整段貼上對話裡給你的資料（要有 vendor、date、items）"; return; }
  if (parsed.problems.length) { msg.textContent = "⚠️ 有問題，整批沒有匯入：" + parsed.problems.slice(0, 5).join("；") + (parsed.problems.length > 5 ? `…（共 ${parsed.problems.length} 處）` : ""); return; }
  const plan = renoImportPlan(reno.items, parsed, reno.payments);
  if (!plan.added.length && !plan.changed.length && !plan.newPayments.length) { msg.textContent = `「${parsed.vendor}」這 ${plan.same.length} 個品項都跟現有的一樣，沒有要更新的`; return; }
  const lines = [`確定匯入「${parsed.vendor}」（${parsed.date}）？`, `新增 ${plan.added.length} 項、價格或數量有變 ${plan.changed.length} 項、沒變略過 ${plan.same.length} 項`];
  if (plan.newPayments.length) lines.push(`新增付款 ${plan.newPayments.length} 筆：` + plan.newPayments.map(x => `${(RENO_PAY_KINDS.find(k => k.key === x.kind) || {}).label} ${renoMoney(x.amount)}${x.date ? "（" + x.date + "）" : ""}`).join("、"));
  plan.changed.slice(0, 5).forEach(c => lines.push(`・${c.name}：${renoMoney(c.before.deal)} → ${renoMoney(c.after.deal)}`));
  if (plan.changed.length > 5) lines.push(`…（共 ${plan.changed.length} 項有變）`);
  if (!(await showConfirm(lines.join("\n")))) return;
  setFormBusy(form, true);
  try {
    applyReno(await api("importRenoQuote", { vendor: parsed.vendor, date: parsed.date, note: parsed.note, category: parsed.category, payments: JSON.stringify(parsed.payments), items: JSON.stringify(parsed.items) }));
    renderReno();
    closeRenoImport();
    showToast(`已匯入：新增 ${plan.added.length}、更新 ${plan.changed.length}`);
  } catch (err) {
    msg.textContent = "匯入失敗：" + err.message;
  } finally {
    setFormBusy(form, false);
  }
});

// ====== Boot ======
initAuth();
