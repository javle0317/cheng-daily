// ====== 訓練頁 ======
// 兩種計畫共用這一頁：第一期的 8 週固定菜單，和新制的自選大項（day.flex；專屬畫面在 training-flex.js）。
// 網址 #day=yyyy-MM-dd 直接開那一天；#sleep=yyyy-MM-dd 開那一天並捲到睡眠卡片；#week、#tests 開對應分頁。

const tr = {
  programs: [], overrides: [], sessions: [], tests: [], reactions: [], progressions: [], picks: [], mains: [], sleep: [], exercise: [], bp: [],
  program: null, date: toDateStr(new Date()), tab: "day",
  actual: {}, // 逐步模式做完、還沒存的結果：{ [date]: actual }
  ready: {}, // 還沒存的評估輸入：{ [date]: { fatigue, pain, morningChange, painMorning, poorSleep, neck, warnings:Set, choice } }
  editing: false, // 已有紀錄的那天按了「修改紀錄」
  viewId: "", // 正在唯讀檢視的舊計畫 id；空白＝看進行中的計畫
};
const $t = id => document.getElementById(id);
function dayOn(ds) { return trainingDay(tr.program, tr.overrides, ds, tr.picks); }
// 這一頁的寫入都走這裡：看以前的紀錄時一律不寫
function trWrite(action, params) {
  if (tr.viewId) return Promise.reject(new Error("這是以前的紀錄，只能看"));
  return api(action, params);
}
const WEEKDAY_ZH = ["日", "一", "二", "三", "四", "五", "六"];

tr.pw = { offset: null, sel: null, open: null }; // 安排打球日：0 這週／1 下週；sel＝勾選的日期 Set；open＝展開與否
function applyTraining(data) {
  ["programs", "overrides", "sessions", "tests", "reactions", "progressions", "picks", "mains", "exercise", "bp"].forEach(k => { if (data && data[k]) tr[k] = data[k]; });
  tr.program = (tr.viewId && tr.programs.find(p => p.id === tr.viewId)) || activeTrainingProgram(tr.programs);
  if (!data) return; // 只是切去看以前的紀錄再回來
  tr.pw.sel = null; // 資料變了：安排打球日的勾選重新從資料帶
}
// 這天逐步模式的結果作廢：連帶回表單的分鐘一起清掉，不然會留在新菜單上
function dropActual(ds) {
  if (!tr.actual[ds]) return;
  delete tr.actual[ds];
  if ($t("trRecordForm").dataset.date === ds) { $t("trMinutes").value = ""; $t("trMinutes").dataset.touched = ""; }
}
// 結束或開始一份計畫：還沒存的評估、逐步結果、表單都不帶到另一份計畫
function clearDayInputs() {
  tr.ready = {}; tr.actual = {}; tr.marks = {}; tr.localDraw = {}; tr.mainsEdit = {}; resetFlexWeek(); tr.editing = false;
  $t("trRecordForm").dataset.date = "";
}

window.loadPageData = async function () {
  // 睡眠另外載全部：getTraining 只帶近 45 天，更早的日子會被當成沒記，重填就蓋掉原本的紀錄
  const [data, sleep] = await Promise.all([api("getTraining"), api("getSleepData")]);
  tr.sleep = sleep || [];
  applyTraining(data);
  readHash();
  render();
};

function readHash() {
  const h = location.hash.replace(/^#/, "");
  const m = /^day=(\d{4}-\d{2}-\d{2})$/.exec(h);
  const sl = /^sleep(?:=(\d{4}-\d{2}-\d{2}))?$/.exec(h);
  if (m) { tr.date = m[1]; tr.tab = "day"; }
  else if (sl) {
    tr.date = sl[1] || todayStr(); tr.tab = "day";
    setTimeout(() => $t("trSleepCard").scrollIntoView({ block: "start" }), 50); // 等畫面解鎖、畫好再捲
  }
  else if (h === "week" || h === "tests" || h === "body" || h === "tools") tr.tab = h;
  else {
    // #tools=choice／#tools=catch-C1：從今天的菜單直接開對應工具（不用自己找）
    const t = /^tools=(choice|catch|simple)(?:-(C[1-4]))?$/.exec(h);
    if (t) { tr.tab = "tools"; trTool.tool = t[1]; if (t[2]) trTool.ca.item = t[2]; }
  }
}
window.addEventListener("hashchange", () => { readHash(); tr.editing = false; render(); });

// 反應類動作對應的工具：今天的菜單上直接有按鈕（網址 #tools=… 開對應工具；一個人做的方向指令由工具／逐步模式用語音念）
const EX_TOOL = { C1: "catch-C1", C2: "catch-C2", C3: "catch-C3", C4: "choice", C5: "choice" };
const EX_TOOL_TEXT = { C1: "開拋接計數（可不用按，做完再填）", C2: "開拋接計數（可不用按，做完再填）", C3: "開拋接計數（可不用按，做完再填）", C4: "一個人做：開語音方向工具", C5: "開語音方向工具（念方向，不用看手機）" };

// ---- 共用小工具 ----
function fillSelect(sel, from, to, opts = {}) {
  const cur = sel.value;
  sel.innerHTML = (opts.blank !== false ? `<option value="">${opts.blankText || "—"}</option>` : "") +
    Array.from({ length: to - from + 1 }, (_, i) => `<option value="${from + i}">${from + i}${opts.suffix || ""}</option>`).join("");
  if (cur) sel.value = cur;
}
function fmtDay(ds) { return `${Number(ds.slice(5, 7))}/${Number(ds.slice(8, 10))}（${WEEKDAY_ZH[trWeekday(ds)]}）`; }
function sessionOn(ds) { return tr.program ? tr.sessions.find(s => s.programId === tr.program.id && String(s.date) === ds) : null; }
function parseJson(s) { try { return s ? JSON.parse(s) : null; } catch (e) { return null; } }
function todayStr() { return toDateStr(new Date()); }

// ====== 畫面 ======
function render() {
  const has = !!tr.program, flex = isFlexProgram(tr.program);
  if (tr.tab === "tools" && (flex || tr.viewId)) tr.tab = "day"; // 新制不用反應工具；看舊紀錄時也不開
  document.querySelector(".tr-main").classList.toggle("tr-readonly", !!tr.viewId);
  document.querySelector('#trTabs [data-tab="tools"]').classList.toggle("hidden", flex || !!tr.viewId);
  renderViewBar();
  $t("trSetup").classList.toggle("hidden", has);
  $t("trTabs").classList.toggle("hidden", !has);
  document.querySelectorAll("#trTabs .health-tab-btn").forEach(b => b.classList.toggle("active", b.dataset.tab === tr.tab));
  document.querySelectorAll(".tr-main > section[data-tab]").forEach(s => s.classList.add("hidden"));
  if (!has && tr.date > todayStr()) tr.date = todayStr(); // 沒有計畫時未來的日子沒東西可看，睡眠卡片也會不見
  renderSleepCard();
  if (!has) { stopTools(); renderSetup(); renderPastList(); return; }
  if (tr.tab !== "tools") stopTools(); // 離開工具分頁就中斷進行中的測試／計時
  if (tr.tab === "day") { if (!flex && !tr.viewId) renderPickleWeek(); renderDay(); }
  if (tr.tab === "week") { if (flex) renderFlexWeek(); else renderWeek(); if (!tr.viewId) renderPastList(); }
  if (tr.tab === "tests") renderTests();
  if (tr.tab === "body") renderBody();
  if (tr.tab === "tools") renderTools();
}

document.querySelectorAll("#trTabs .health-tab-btn").forEach(b => b.addEventListener("click", () => {
  tr.tab = b.dataset.tab;
  history.replaceState(null, "", tr.tab === "day" ? `#day=${tr.date}` : `#${tr.tab}`);
  render();
}));

// ---- 看以前的紀錄（唯讀）----
function endedPrograms() { return tr.programs.filter(p => p.status !== "active").sort((a, b) => String(b.startDate).localeCompare(String(a.startDate))); }
function programEnd(p) { return trDateAdd(String(p.startDate), (Number(p.weeks) || 8) * 7 - 1); }
function programRange(p) { // 提早結束的計畫只寫到最後一筆紀錄
  const last = tr.sessions.filter(s => s.programId === p.id).reduce((m, s) => (String(s.date) > m ? String(s.date) : m), ""), end = programEnd(p);
  return `${fmtDay(String(p.startDate))}～${fmtDay(isFlexProgram(p) && last && last < end ? last : end)}`;
}
function renderPastList() {
  const list = endedPrograms();
  $t("trPastCard").classList.toggle("hidden", !list.length);
  $t("trPastList").innerHTML = list.map(p => `<button type="button" class="ghost-btn tr-past-btn" data-view="${escapeHtml(p.id)}"><b class="truncate">${escapeHtml(p.name || "訓練")}</b><span>${programRange(p)}</span></button>`).join("");
}
function renderViewBar() {
  $t("trViewBar").classList.toggle("hidden", !tr.viewId);
  if (tr.viewId) $t("trViewText").textContent = `以前的紀錄（只能看）：${tr.program.name || "訓練"}　${programRange(tr.program)}`;
}
function openPast(id, ds) {
  const p = tr.programs.find(x => x.id === id);
  if (!p) return;
  tr.viewId = p.id; tr.tab = ds ? "day" : "week"; tr.date = ds || String(p.startDate);
  switchProgram();
}
function closePast() { tr.viewId = ""; tr.date = todayStr(); switchProgram(); }
function switchProgram() {
  tr.editing = false; tr.progOpen = null; tr.pgCache = {};
  applyTraining(null);
  history.replaceState(null, "", tr.tab === "day" ? `#day=${tr.date}` : `#${tr.tab}`);
  render();
  window.scrollTo(0, 0);
}
$t("trViewClose").addEventListener("click", closePast);
document.addEventListener("click", e => { const b = e.target.closest("[data-view]"); if (b) openPast(b.dataset.view, b.dataset.viewDay || ""); });

// ---- 建立計畫／開下一期 ----
// 已結束一期 → 「開下一期」：預設帶上一期的打球星期；開始日要在所有舊紀錄之後。
function lastRecordedDate() {
  return tr.sessions.reduce((m, x) => (String(x.date) > m ? String(x.date) : m), "");
}
function nextMonday(from) { let d = from; while (trWeekday(d) !== 1) d = trDateAdd(d, 1); return d; }
// 新制 flex／8 週固定菜單 fixed。做過一期之後預設新制。
function setupMode() { return $t("trSetupMode").querySelector(".seg-btn.on").dataset.mode; }
function setSetupMode(mode) {
  $t("trSetupMode").querySelectorAll(".seg-btn").forEach(b => { b.classList.toggle("on", b.dataset.mode === mode); b.setAttribute("aria-checked", String(b.dataset.mode === mode)); });
  $t("trSetupFixed").classList.toggle("hidden", mode === "flex");
  $t("trSetupText").textContent = mode === "flex"
    ? "每天自己選大項（下肢穩定、動力與上肢、追球與腳步、核心、在家有氧、伸展恢復），可以先排一週，也可以當天選；動作由 App 抽，2 個固定、其餘隨機。每 4 週測試一次。"
    : "8 週居家訓練：一 A 下肢穩定、三 B Drive 動力鏈、四 C 反應協調、六 D 下肢與煞車、日 E 恢復；每次 20 分鐘。";
  $t("trSetupBtn").textContent = mode === "flex" ? "開始新制" : tr.programs.length ? "開下一期" : "建立計畫";
  $t("trSetupMsg").textContent = "";
}
$t("trSetupMode").addEventListener("click", e => { const b = e.target.closest(".seg-btn"); if (b) { setSetupMode(b.dataset.mode); setupStartDate(true); } });
// 預設開始日：新制選這週一（那天之前已有紀錄就選下一個週一），固定菜單選之後的第一個週一
function setupStartDate(force) {
  const sd = $t("trStartDate"), last = lastRecordedDate(), minStart = last ? trDateAdd(last, 1) : "", t = todayStr();
  if (!force && sd.value && !(minStart && sd.value < minStart)) return;
  const monday = trDateAdd(t, -((trWeekday(t) + 6) % 7));
  sd.value = setupMode() === "flex" && monday >= minStart ? monday : nextMonday(minStart > t ? minStart : t);
}
function renderSetup() {
  const prev = tr.programs.slice().sort((a, b) => String(b.startDate).localeCompare(String(a.startDate)))[0] || null;
  $t("trSetupTitle").textContent = prev ? "開下一期" : "開始一期訓練";
  const last = lastRecordedDate();
  const minStart = last ? trDateAdd(last, 1) : "";
  $t("trStartDate").min = minStart;
  const pv = $t("trSetupPrev");
  pv.classList.toggle("hidden", !prev);
  if (prev) {
    const end = trDateAdd(String(prev.startDate), (Number(prev.weeks) || 8) * 7 - 1);
    const homeDays = trainingProgramDates(prev).filter(d => trainingDay(prev, tr.overrides, d, tr.picks).templateId);
    const done = homeDays.filter(d => { const x = tr.sessions.find(s => s.programId === prev.id && String(s.date) === d); return x && ["completed", "reduced", "recovery"].includes(x.status); }).length;
    pv.textContent = `上一期：${fmtDay(String(prev.startDate))}～${fmtDay(end)}，居家完成 ${done} / ${homeDays.length}。舊紀錄都保留，下面「以前的紀錄」可以打開來看。`;
  }
  const box = $t("trPickleDays");
  const key = prev ? prev.id : "";
  if (!box.children.length || box.dataset.from !== key) {
    const def = new Set(); // 預設不固定打球星期：每週日用「安排打球日」決定；要固定的可以自己勾
    box.dataset.from = key;
    box.innerHTML = [1, 2, 3, 4, 5, 6, 0].map(d =>
      `<label class="tr-check"><input type="checkbox" value="${d}" ${def.has(d) ? "checked" : ""}> ${WEEKDAY_ZH[d]}</label>`).join("");
  }
  // 換了「上一期」（例如同一頁剛結束一期）就重新帶預設開始日，不沿用上一次填的
  const sd = $t("trStartDate");
  if (sd.dataset.from !== key || !$t("trSetupText").textContent) setSetupMode(prev ? "flex" : "fixed");
  if (prev) setupStartDate(sd.dataset.from !== key);
  sd.dataset.from = key;
}

$t("trSetupForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const form = e.currentTarget;
  const startDate = $t("trStartDate").value, flex = setupMode() === "flex";
  if (flex && (!window.backendVersion || window.backendVersion < BACKEND_MIN_VERSION)) { $t("trSetupMsg").textContent = "後端還是舊版，要先重新部署 Apps Script 才能開始新制"; return; }
  const pickleDays = [...$t("trPickleDays").querySelectorAll("input:checked")].map(i => i.value).join(",");
  if (!startDate) { $t("trSetupMsg").textContent = "請選開始日"; return; }
  const min = lastRecordedDate();
  if (min && startDate <= min) { $t("trSetupMsg").textContent = `開始日要在上一期最後一筆紀錄（${fmtDay(min)}）之後`; return; }
  $t("trSetupMsg").textContent = "";
  const ok = await showConfirm(flex ? `從 ${fmtDay(startDate)} 開始新制？` : `從 ${fmtDay(startDate)} 開始 8 週（到 ${fmtDay(trDateAdd(startDate, 55))}）？`);
  if (!ok) return;
  setFormBusy(form, true);
  try {
    applyTraining(await trWrite("createTrainingProgram", flex ? { startDate, weeks: TRAINING_FLEX_WEEKS, pickleDays: "", libraryVersion: TRAINING_FLEX_LIBRARY, name: "自選訓練" } : { startDate, weeks: 8, pickleDays, libraryVersion: TRAINING_LIBRARY_VERSION, name: tr.programs.length ? `匹克球 8 週（第 ${tr.programs.length + 1} 期）` : "" }));
    clearDayInputs();
    tr.date = todayStr() < startDate ? startDate : todayStr();
    tr.tab = "day";
    render();
    showToast(flex ? "新制開始了，先選今天要練什麼" : tr.programs.length > 1 ? "下一期建立好了" : "計畫建立好了");
  } catch (err) {
    $t("trSetupMsg").textContent = err.message;
  } finally {
    setFormBusy(form, false);
  }
});

// ---- 今日 ----
// ---- 安排打球日：一次設定這週／下週哪幾天打球（存的是每天的例外，預設星期可以留空）----
function renderPickleWeek() {
  const card = $t("trPickleWeekCard");
  const today = todayStr(), wd = trWeekday(today);
  if (tr.pw.offset === null) tr.pw.offset = wd === 0 ? 1 : 0; // 週日預設看「下週」
  if (tr.pw.open === null) tr.pw.open = wd === 0; // 週日自動展開
  const thisWeek = pickleWeekDates(tr.program, today < tr.program.startDate ? tr.program.startDate : today);
  const nextWeek = thisWeek.length ? pickleWeekDates(tr.program, trDateAdd(thisWeek[0], 7)) : [];
  if (!thisWeek.length) { card.classList.add("hidden"); return; }
  if (tr.pw.offset === 1 && !nextWeek.length) tr.pw.offset = 0;
  const dates = tr.pw.offset === 1 ? nextWeek : thisWeek;
  if (!tr.pw.sel) tr.pw.sel = new Set(dates.filter(d => dayOn(d).pickle));
  const plan = pickleWeekPlan(tr.program, tr.overrides, dates, tr.pw.sel);
  const week = dayOn(dates[0]).week;
  const chips = dates.map(d => {
    const day = dayOn(d), past = d < today, on = tr.pw.sel.has(d);
    return `<label class="tr-pw-chip${on ? " on" : ""}${past ? " past" : ""}"><input type="checkbox" value="${d}" ${on ? "checked" : ""} ${past ? "disabled" : ""}>
      <span class="tr-pw-wd">${WEEKDAY_ZH[trWeekday(d)]}</span><span class="tr-pw-d">${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}</span>
      <span class="tr-pw-t">${day.templateId ? escapeHtml(day.templateId) : "—"}</span></label>`;
  }).join("");
  card.classList.remove("hidden");
  card.innerHTML = `<details id="trPwDetails"${tr.pw.open ? " open" : ""}>
    <summary><b>安排打球日</b>・第 ${week} 週${tr.pw.offset === 1 ? "（下週）" : "（這週）"}：已選 ${plan.count} 天${plan.changes.length ? "，尚未儲存" : ""}</summary>
    <form id="trPwForm" class="tr-pw">
      <div class="seg-switch seg-small" role="radiogroup" aria-label="要安排哪一週">
        <button type="button" class="seg-btn${tr.pw.offset === 0 ? " on" : ""}" data-pw-off="0">這週</button>
        <button type="button" class="seg-btn${tr.pw.offset === 1 ? " on" : ""}" data-pw-off="1" ${nextWeek.length ? "" : "disabled"}>下週</button>
      </div>
      <div class="tr-pw-chips">${chips}</div>
      <p class="tr-info-line">勾起來的日子＝有打球；下面的字母是那天的居家菜單（—＝沒有）。這週打 1–2 次，勾了才算，沒勾＝沒打。已過的日子不能在這裡改。</p>
      ${plan.warnings.length ? `<ul class="tr-pw-warn">${plan.warnings.map(w => `<li>${escapeHtml(w)}</li>`).join("")}</ul>` : ""}
      <p id="trPwMsg" class="import-msg" role="status"></p>
      <div class="dialog-actions modal-actions"><span class="spacer"></span><button type="submit" ${plan.changes.length ? "" : "disabled"}>儲存這週打球日</button></div>
    </form></details>`;
  $t("trPwDetails").addEventListener("toggle", e => { tr.pw.open = e.currentTarget.open; });
}
$t("trPickleWeekCard").addEventListener("click", e => {
  const b = e.target.closest("[data-pw-off]");
  if (!b || b.disabled) return;
  tr.pw.offset = Number(b.dataset.pwOff); tr.pw.sel = null;
  renderPickleWeek();
});
$t("trPickleWeekCard").addEventListener("change", e => {
  const i = e.target.closest('.tr-pw-chip input');
  if (!i) return;
  if (i.checked) tr.pw.sel.add(i.value); else tr.pw.sel.delete(i.value);
  renderPickleWeek();
});
$t("trPickleWeekCard").addEventListener("submit", async (e) => {
  e.preventDefault();
  const form = e.target;
  const today = todayStr();
  const base = tr.pw.offset === 1 ? trDateAdd(today, 7) : today;
  const dates = pickleWeekDates(tr.program, base < tr.program.startDate ? tr.program.startDate : base);
  const plan = pickleWeekPlan(tr.program, tr.overrides, dates, tr.pw.sel || new Set());
  if (!plan.changes.length) return;
  if (plan.warnings.length && !(await showConfirm(plan.warnings.join("\n") + "\n\n還是要存嗎？"))) return;
  setFormBusy(form, true);
  let n = 0;
  try {
    for (const c of plan.changes) { // 一天一次，照順序送；任何一天失敗就停（前面已存的保留）
      const mode = c.want === c.day.pickleDefault ? "default" : (c.want ? "on" : "off");
      const sel = new Set(tr.pw.sel);
      applyTraining(await trWrite("setTrainingPickle", { programId: tr.program.id, date: c.date, mode }));
      tr.pw.sel = sel; n++;
    }
    tr.pw.sel = null;
    render();
    showToast(`打球日存好了（改了 ${n} 天）`);
  } catch (err) {
    render();
    const m = $t("trPwMsg"); if (m) m.textContent = `存到第 ${n + 1} 天失敗：${err.message}（前 ${n} 天已存）`;
  } finally {
    const f = $t("trPwForm"); if (f) setFormBusy(f, false);
  }
});

function renderDay() {
  const ds = tr.date;
  const day = dayOn(ds);
  const phase = day && !day.flex ? TRAINING_PHASES[day.week - 1] : null;
  const saved = sessionOn(ds);
  const isFuture = ds > todayStr();
  $t("trDayCard").classList.remove("hidden");
  $t("trDayDate").textContent = fmtDay(ds) + (ds === todayStr() ? "・今天" : "");
  $t("trDayPhase").textContent = phase ? `第 ${day.week} 週・${phase.theme}・主要肌力日 RPE ≤ ${phase.rpeCap}` : day ? flexDayPhase(day) : "不在這一期的期間";
  $t("trTodayBtn").classList.toggle("hidden", ds === todayStr());

  let summary = "";
  if (!day) summary = `<p class="tr-info-line">這一期：${fmtDay(tr.program.startDate)}～${fmtDay(trDateAdd(tr.program.startDate, (Number(tr.program.weeks) || 8) * 7 - 1))}</p>${pastDayLink(ds)}`;
  else if (day.flex) summary = flexDaySummary(day);
  else {
    const parts = [];
    if (day.templateId) {
      const t = WORKOUT_TEMPLATES[day.templateId];
      parts.push(`<div class="tr-plan-chip"><b>${day.templateId}</b> ${escapeHtml(t.title)}・20 分${day.homeOptional ? "（打球日，選做）" : ""}${day.movedFrom ? `（從 ${fmtDay(day.movedFrom)} 改來）` : ""}</div>`);
    }
    if (day.movedTo) parts.push(`<div class="tr-plan-chip tr-chip-off"><b>→</b> ${day.baseTemplate} ${escapeHtml(WORKOUT_TEMPLATES[day.baseTemplate].title)} 改到 ${fmtDay(day.movedTo)}</div>`);
    if (day.cancelled) parts.push(`<div class="tr-plan-chip tr-chip-off"><b>✕</b> ${day.baseTemplate} ${escapeHtml(WORKOUT_TEMPLATES[day.baseTemplate].title)} 這次取消（不算缺課）</div>`);
    if (day.pickle) parts.push(`<div class="tr-plan-chip tr-chip-pickle"><b>球</b> 打球日${day.pickleChanged ? "（這天另外加的）" : ""}</div>`);
    if (!day.pickle && day.pickleDefault) parts.push(`<div class="tr-plan-chip tr-chip-off"><b>✕</b> 原本是打球日，這天不打${day.templateId ? "" : "：休息，想動可以選做 E 恢復或 C 協調"}</div>`);
    if (!day.active && !day.pickleDefault && !day.movedTo && !day.cancelled) parts.push(`<div class="tr-plan-chip tr-chip-off">這天沒有安排</div>`);
    if (phase) parts.push(`<p class="tr-info-line">${escapeHtml(phase.focus)}</p>`);
    summary = parts.join("");
  }
  $t("trDaySummary").innerHTML = summary;
  const pk = $t("trPickleToggle");
  pk.classList.toggle("hidden", !day || !!day.flex); // 一定要給布林值：undefined 會變成每次切換
  if (day && !day.flex) pk.textContent = day.pickle ? "這天沒打球" : "這天有打球";
  renderMoveButtons(day && day.flex ? null : day, saved);
  if (day && day.flex && !tr.viewId) renderFlexPick(day, saved);

  // 已存的紀錄
  const showSaved = !!saved && !tr.editing;
  $t("trSavedCard").classList.toggle("hidden", !showSaved);
  if (showSaved) renderSaved(saved, day);

  // 評估、菜單、紀錄：有安排、不是未來、（沒紀錄或在修改）才顯示；未來的日子只看菜單
  const canRecord = !!day && !tr.viewId && !isFuture && (!saved || tr.editing) && !(day.flex && !day.active);
  const restOffDay = !!day && !day.active; // 打球取消的空白日：可選做 E／C
  $t("trReadyCard").classList.toggle("hidden", !canRecord);
  if (canRecord) renderReadiness(day, saved);
  renderPlan(day, isFuture, saved);
  $t("trRecordCard").classList.toggle("hidden", !canRecord);
  if (canRecord) renderRecordForm(day, saved);
}

// 這天在以前的計畫裡：給一個連結打開唯讀檢視
function pastDayLink(ds) {
  const p = tr.viewId ? null : endedPrograms().find(x => trainingDay(x, tr.overrides, ds, tr.picks));
  return p ? `<button type="button" class="tr-link" data-view="${escapeHtml(p.id)}" data-view-day="${ds}">這天在以前的計畫裡，打開來看</button>` : "";
}

$t("trPrevDay").addEventListener("click", () => moveDay(-1));
$t("trNextDay").addEventListener("click", () => moveDay(1));
$t("trTodayBtn").addEventListener("click", () => { tr.date = todayStr(); tr.editing = false; history.replaceState(null, "", `#day=${tr.date}`); render(); });
function moveDay(n) {
  tr.date = trDateAdd(tr.date, n);
  tr.editing = false;
  history.replaceState(null, "", `#day=${tr.date}`);
  render();
}

$t("trPickleToggle").addEventListener("click", async (e) => {
  const btn = e.currentTarget;
  const day = dayOn(tr.date);
  if (!day) return;
  const want = !day.pickle;
  const mode = want === day.pickleDefault ? "default" : (want ? "on" : "off");
  btn.disabled = true;
  try {
    applyTraining(await trWrite("setTrainingPickle", { programId: tr.program.id, date: tr.date, mode }));
    render();
    showToast(want ? `${fmtDay(tr.date)} 改成有打球` : `${fmtDay(tr.date)} 改成沒打球`);
  } catch (err) {
    showToast("更新失敗：" + err.message, { error: true });
  } finally {
    btn.disabled = false;
  }
});

function renderSaved(s, day) {
  const pk = parseJson(s.pickleJson);
  const rows = [];
  // Sheet 來的值一律跳脫（就算後端驗證過，手動編輯 Sheet 也可能放進任何文字）
  const E = v => escapeHtml(String(v));
  rows.push(`<div class="tr-saved-status"><b>${E(TRAINING_STATUS_LABEL[s.status] || s.status)}</b>${s.templateId ? `・${E(sessionTitle(s.templateId))}` : ""}</div>`);
  if (s.suggestion) rows.push(`<div>評估建議：${E(READINESS_LABEL[s.suggestion] || s.suggestion)}${s.reasons ? `（${E(s.reasons)}）` : ""}${s.choice ? `；選擇：${E(choiceLabel(s.choice, day))}` : ""}</div>`);
  const home = [];
  if (s.minutes !== "" && s.minutes != null) home.push(`${E(s.minutes)} 分鐘`);
  if (s.rpe !== "" && s.rpe != null) home.push(`RPE ${E(s.rpe)}`);
  if (home.length) rows.push(`<div>居家：${home.join("・")}</div>`);
  if (pk && pk.minutes) rows.push(`<div>打球：${E(pk.minutes)} 分鐘${pk.rpe ? `・RPE ${E(pk.rpe)}` : ""}${pk.drive ? `・Drive ${E(pk.drive)}/5` : ""}${pk.brake ? `・煞停 ${E(pk.brake)}/5` : ""}${pk.hands ? `・Hands ${E(pk.hands)}/5` : ""}</div>`);
  const pains = [["晨起", s.painMorning], ["練前", s.painBefore], ["練後", s.painAfter]].filter(([, v]) => v !== "" && v != null);
  if (pains.length) rows.push(`<div>足底疼痛：${pains.map(([k, v]) => `${k} ${E(v)}`).join("・")}${s.morningChange === "worse" ? "（起床比平常痛）" : ""}</div>`);
  const act = summarizeActual(parseJson(s.actualJson));
  if (day && day.flex) rows.push(flexSavedItems(s));
  else if (act) rows.push(`<div>各動作：${E(act)}</div>`);
  if (s.note) rows.push(`<div class="tr-info-line">${escapeHtml(s.note)}</div>`);
  $t("trSaved").innerHTML = rows.join("");
}
$t("trEditSaved").addEventListener("click", () => {
  tr.editing = true;
  const s = sessionOn(tr.date);
  if (s) tr.ready[tr.date] = readyFromSession(s);
  renderDay();
});

// 紀錄的菜單名稱：第一期「A 下肢穩定」、新制只有大項名稱
function sessionTitle(id) { return TRAINING_FLEX_LABEL[id] || `${id} ${WORKOUT_TEMPLATES[id]?.title || ""}`.trim(); }
function choiceLabel(c, day) { if (day && day.flex && FLEX_CHOICE_LABEL[c]) return FLEX_CHOICE_LABEL[c]; return { normal: "照原計畫", reduced: "降量", recovery: "改做 E 恢復", rest: "休息", stop: "停止" }[c] || c; }

// ---- 每日評估 ----
function readyState(ds) {
  if (!tr.ready[ds]) tr.ready[ds] = { fatigue: "", pain: "", morningChange: "", painMorning: "", poorSleep: null, neck: !!(parseJson(pickOn(ds)?.planJson) || {}).neck, warnings: new Set(), choice: "" };
  return tr.ready[ds];
}
const NECK_REASON = "肩頸不舒服";
function readyFromSession(s) {
  return {
    fatigue: s.fatigue || "", pain: s.painBefore === "" ? "" : String(s.painBefore), morningChange: s.morningChange || "",
    painMorning: s.painMorning === "" ? "" : String(s.painMorning), poorSleep: s.poorSleep === true || s.poorSleep === "TRUE" || s.poorSleep === "true",
    warnings: new Set(String(s.warnings || "").split(",").filter(Boolean)), choice: s.choice || "",
    neck: String(s.reasons || "").includes(NECK_REASON), // 沒有自己的欄位，跟著原因一起存
  };
}
function sleepFor(ds) { return tr.sleep.find(r => String(r.date) === ds) || null; }

function readinessInput(ds) {
  const r = readyState(ds);
  const sl = sleepFor(ds);
  const sleepQuality = sl && sl.quality !== "" ? Number(sl.quality) : null;
  return {
    warnings: [...r.warnings], pain: r.pain === "" ? null : Number(r.pain), fatigue: r.fatigue,
    poorSleep: r.poorSleep === null ? false : r.poorSleep, sleepQuality: r.poorSleep === null ? sleepQuality : null, morningChange: r.morningChange, neck: !!r.neck,
  };
}

function renderReadiness(day, saved) {
  const ds = day.date, r = readyState(ds);
  const sl = sleepFor(ds);
  document.querySelectorAll("#trFatigue .seg-btn").forEach(b => b.classList.toggle("on", b.dataset.v === r.fatigue));
  document.querySelectorAll("#trMorning .seg-btn").forEach(b => b.classList.toggle("on", b.dataset.v === r.morningChange));
  const scale = $t("trPain");
  if (!scale.children.length) scale.innerHTML = Array.from({ length: 11 }, (_, i) => `<button type="button" class="tr-scale-btn" data-v="${i}">${i}</button>`).join("");
  scale.querySelectorAll("button").forEach(b => b.classList.toggle("on", b.dataset.v === String(r.pain)));
  fillSelect($t("trPainMorning"), 0, 10, { blankText: "未記錄" });
  $t("trPainMorning").value = r.painMorning;
  const poor = r.poorSleep === null ? !!(sl && sl.quality !== "" && Number(sl.quality) <= 2) : r.poorSleep;
  $t("trPoorSleep").checked = poor;
  $t("trNeckRow").classList.toggle("hidden", !(day.flex && day.templateId)); // 新制抽動作才用得到
  $t("trNeck").checked = !!r.neck;
  document.querySelectorAll("#trReadyForm [data-warn]").forEach(c => { c.checked = r.warnings.has(c.dataset.warn); });

  // 昨天的負荷、最近血壓（只顯示，不觸發）
  const y = trDateAdd(ds, -1);
  const yEx = tr.exercise.filter(x => String(x.date) === y);
  const yText = yEx.length ? yEx.map(x => `${x.type === "pickleball" ? "打球" : x.type === "strength" ? "肌力" : x.type === "lowimpact" ? "低衝擊" : "運動"} ${x.minutes} 分${x.rpe ? `・RPE ${x.rpe}` : ""}`).join("；") : "沒有運動紀錄";
  const bps = tr.bp.filter(b => String(b.date) <= ds).sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.createdAt).localeCompare(String(b.createdAt)));
  const lastBp = bps[bps.length - 1];
  $t("trLoadLine").textContent = `昨天：${yText}${lastBp ? `　最近血壓 ${lastBp.systolic}/${lastBp.diastolic}（${fmtDay(String(lastBp.date))}，參考）` : ""}`;
  renderSuggestion(day);
}

function renderSuggestion(day) {
  const ds = day.date, r = readyState(ds);
  const res = decideReadiness(readinessInput(ds));
  const streak = morningWorseStreak([...tr.sessions.filter(s => String(s.date) !== ds), { date: ds, morningChange: r.morningChange }], ds);
  const box = $t("trSuggest");
  box.className = "tr-suggest tr-s-" + res.decision.toLowerCase();
  let html = `<div class="tr-s-head">建議：${READINESS_LABEL[res.decision]}</div>`;
  html += res.reasons.length ? `<div>原因：${res.reasons.map(escapeHtml).join("；")}</div>` : `<div>沒有需要降量的狀況，照原計畫。</div>`;
  if (res.decision === "STOP") html += `<div class="tr-s-warn">停止今天的訓練，並尋求醫療評估。持續胸痛、嚴重呼吸困難或昏厥請立即就醫。</div>`;
  if (streak >= 3) html += `<div class="tr-s-warn">起床第一步已經連續 ${streak} 天比平常痛：降低之後的負荷，持續惡化請就醫。</div>`;
  if (day.flex && day.templateId && r.neck && res.decision !== "STOP") html += `<div>肩頸不舒服：今天不抽撐地、推拉、抱頭和舉手的動作。會痛就停，手麻或無力要就醫。</div>`;
  box.innerHTML = html;

  // 選擇：預設跟著建議，使用者可改
  const inc = day.flex && day.templateId ? flexIncrease(day) : null;
  const options = inc ? flexChoiceOptions(res.decision, inc.ok, flexLockedChoice(ds)) : dayChoiceOptions(day, res.decision);
  if (inc && !inc.ok && res.decision === "NORMAL" && !flexLockedChoice(ds)) box.insertAdjacentHTML("beforeend", `<details class="tr-inc"><summary>今天不能增量</summary>${inc.reasons.map(escapeHtml).join("；")}</details>`);
  if (!r.choice || !options.some(([v]) => v === r.choice)) r.choice = defaultChoice(res.decision);
  if (!options.some(([v]) => v === r.choice)) r.choice = options[0][0];
  $t("trChoices").innerHTML = options.map(([v, t]) => `<button type="button" class="tr-choice${v === r.choice ? " on" : ""}" data-v="${v}">${t}${v === defaultChoice(res.decision) ? "（建議）" : ""}</button>`).join("");
}

function onReadyChange() {
  const day = dayOn(tr.date);
  if (!day) return;
  readyState(tr.date).choice = ""; // 輸入變了 → 回到建議的選項
  renderSuggestion(day);
  renderPlan(day, false, null);
  renderRecordForm(day, null, true);
}
$t("trFatigue").addEventListener("click", e => { const b = e.target.closest(".seg-btn"); if (!b) return; const r = readyState(tr.date); r.fatigue = r.fatigue === b.dataset.v ? "" : b.dataset.v; document.querySelectorAll("#trFatigue .seg-btn").forEach(x => x.classList.toggle("on", x.dataset.v === r.fatigue)); onReadyChange(); });
$t("trMorning").addEventListener("click", e => { const b = e.target.closest(".seg-btn"); if (!b) return; const r = readyState(tr.date); r.morningChange = r.morningChange === b.dataset.v ? "" : b.dataset.v; document.querySelectorAll("#trMorning .seg-btn").forEach(x => x.classList.toggle("on", x.dataset.v === r.morningChange)); onReadyChange(); });
$t("trPain").addEventListener("click", e => { const b = e.target.closest("button"); if (!b) return; const r = readyState(tr.date); r.pain = r.pain === b.dataset.v ? "" : b.dataset.v; $t("trPain").querySelectorAll("button").forEach(x => x.classList.toggle("on", x.dataset.v === r.pain)); onReadyChange(); });
$t("trPainMorning").addEventListener("change", e => { readyState(tr.date).painMorning = e.target.value; });
$t("trPoorSleep").addEventListener("change", e => { readyState(tr.date).poorSleep = e.target.checked; onReadyChange(); });
$t("trNeck").addEventListener("change", e => { readyState(tr.date).neck = e.target.checked; onReadyChange(); });
document.querySelectorAll("#trReadyForm [data-warn]").forEach(c => c.addEventListener("change", () => {
  const w = readyState(tr.date).warnings;
  if (c.checked) w.add(c.dataset.warn); else w.delete(c.dataset.warn);
  onReadyChange();
}));
$t("trChoices").addEventListener("click", e => {
  const b = e.target.closest(".tr-choice"); if (!b) return;
  readyState(tr.date).choice = b.dataset.v;
  const day = dayOn(tr.date);
  $t("trChoices").querySelectorAll(".tr-choice").forEach(x => x.classList.toggle("on", x === b));
  renderPlan(day, false, null);
  renderRecordForm(day, null, true);
});
$t("trReadyForm").addEventListener("submit", e => e.preventDefault());

// ---- 菜單 ----
// 這天實際要做的菜單（第一期＝固定菜單；新制＝抽到的動作，還沒抽回傳 null）
function dayPlan(day, choice) { return day.flex ? flexPlanState(day, choice).plan : buildDayPlan(day.templateId || "E", choice); }
function currentChoice(day, saved) {
  if (saved && !tr.editing) return saved.choice || "normal";
  return readyState(day.date).choice || "normal";
}

function renderPlan(day, isFuture, saved) {
  const card = $t("trPlanCard");
  $t("trFlexDraw").innerHTML = "";
  if (day && day.flex) { renderFlexPlan(day, isFuture, saved); return; }
  if (!day || (!day.templateId && day.active)) { card.classList.add("hidden"); return; }
  // 打球取消的空白日：顯示 E 讓人選做
  const offDay = !day.active;
  const choice = effectiveChoice(day, currentChoice(day, saved));
  if (choice === "stop") { card.classList.add("hidden"); return; }
  const plan = buildDayPlan(offDay ? "E" : day.templateId, choice);
  if (!plan) { card.classList.add("hidden"); return; }
  card.classList.remove("hidden");
  const t = WORKOUT_TEMPLATES[plan.templateId];
  const label = choice === "rest" ? "休息日（選做坐姿協調）" : `${plan.templateId} ${t.title}`;
  $t("trPlanTitle").textContent = (offDay && choice !== "rest" ? "選做：" : choice !== "normal" && !offDay ? "調整後：" : "") + label;
  const secs = planSeconds(plan);
  const meta = [];
  if (choice !== "rest") meta.push(`約 ${Math.round(secs / 60)} 分鐘`);
  if (choice !== "normal" && !offDay && day.templateId) meta.push(`原定：${day.templateId} ${WORKOUT_TEMPLATES[day.templateId].title} 20 分`);
  // 打球取消的空白日：E 是選做，不是「改做」
  if (offDay) meta.push(choice === "rest" ? "空白日：想動再做，不做也不算缺課。" : "空白日選做：想動就做，不做也不算缺課。");
  else if (plan.note) meta.push(plan.note);
  if (t && t.note && choice !== "rest") meta.push(t.note);
  if (isFuture) meta.push("還沒到：先看看內容，當天再評估與記錄。");
  $t("trPlanMeta").textContent = meta.join("　");
  $t("trConcept").innerHTML = t && t.concept && choice !== "rest" ? `<button type="button" class="tr-concept" data-art="${t.concept}" aria-label="放大概念圖">${trainingSvg(t.concept, { compact: false })}</button>` : "";
  $t("trPlan").innerHTML = planItemsHtml(plan);
  renderPlanHints(day, plan, offDay || choice === "rest");
  // 逐步模式：當天可以記錄、有要做的菜單（不是休息）才出現
  const canPlay = !tr.viewId && !isFuture && (!saved || tr.editing) && choice !== "rest" && buildPlayerSteps(plan).length > 0;
  $t("trStartPlayer").classList.toggle("hidden", !canPlay);
  tr.playPlan = canPlay ? plan : null;
}

// 菜單的動作清單。flex：新制（不顯示動作代號與反應工具；swap＝可以換一個）
function planItemsHtml(plan, { flex = false, swap = false } = {}) {
  const parts = { warmup: "暖身", main: Number(plan.stationSec) ? `主訓練：每站 ${Number(plan.stationSec)} 秒（含休息與換邊）× ${Number(plan.rounds) || 1} 輪` : "主訓練", cooldown: "緩和" };
  let html = "", lastPart = "";
  plan.items.forEach(it => {
    if (it.part !== lastPart) { html += `<div class="tr-part">${parts[it.part]}</div>`; lastPart = it.part; }
    const e = EXERCISES[it.id];
    const art = trainingSvg(exerciseArtKey(e), { compact: true });
    const alts = (e.alternatives || []).filter(a => EXERCISES[a]);
    html += `<div class="tr-ex${it.removed ? " tr-ex-removed" : ""}">
      <button type="button" class="tr-thumb" data-ex="${e.id}" aria-label="放大 ${escapeHtml(e.nameZh)} 圖解">${art || `<span class="tr-noart">${escapeHtml(e.nameZh)}</span>`}</button>
      <div class="tr-ex-body">
        <div class="tr-ex-name">${!flex && /^[A-E]\d/.test(e.id) ? `<span class="tr-ex-id">${e.id}</span>` : ""}${escapeHtml(e.nameZh)} <span class="tr-ex-en">${escapeHtml(e.nameEn)}</span>${it.main ? `<span class="tr-ex-tag">主項</span>` : ""}</div>
        <div class="tr-ex-dose">${it.removed ? "今天拿掉" : escapeHtml(doseText(it.dose) + (it.perRound ? "／輪" : "") + (it.workSec ? `（練 ${it.workSec} 秒／休 ${it.restSec} 秒）` : ""))}${e.tempo && !it.removed ? `<span class="tr-ex-tempo">${escapeHtml(e.tempo)}</span>` : ""}</div>
        ${it.part !== "main" ? "" : `<div class="tr-ex-meta">${escapeHtml(e.muscles.join("、"))}${e.resistance ? `・${escapeHtml(e.resistance)}` : ""}</div>`}
        ${it.note ? `<div class="tr-ex-note">${escapeHtml(it.note)}</div>` : ""}
        ${!flex && EX_TOOL[e.id] && !it.removed ? `<div class="tr-ex-alt"><a class="tr-tool-link" href="#tools=${EX_TOOL[e.id]}">${EX_TOOL_TEXT[e.id]}</a></div>` : ""}
        ${alts.length && !it.removed ? `<div class="tr-ex-alt">沒有固定點：${alts.map(a => `<button type="button" class="tr-link" data-ex="${a}">${escapeHtml(EXERCISES[a].nameZh)}</button>`).join("、")}</div>` : ""}
        ${swap && it.part === "main" ? `<div class="tr-ex-alt"><button type="button" class="tr-link" data-swap="${e.id}" aria-label="把 ${escapeHtml(e.nameZh)} 換成別的">換一個</button></div>` : ""}
      </div>
    </div>`;
  });
  return html;
}

// 菜單卡提示：之前週確認過的進階建議（只是參考，劑量不會自動改）
function renderPlanHints(day, plan, skip) {
  const box = $t("trPlanHint");
  const lines = [];
  if (!skip && day.templateId) {
    const t = progressionHintText(progressionHint(tr.progressions, tr.program.id, day.week, "template", day.templateId), day.week);
    if (t) lines.push(t);
  }
  box.innerHTML = lines.map(l => `<div>${escapeHtml(l)}</div>`).join("");
  box.classList.toggle("hidden", !lines.length);
  if (skip) return;
  document.querySelectorAll("#trPlan .tr-ex").forEach((el, i) => {
    const it = plan.items[i];
    if (!it || it.removed) return;
    const t = progressionHintText(progressionHint(tr.progressions, tr.program.id, day.week, "exercise", it.id), day.week);
    if (t) el.querySelector(".tr-ex-body").insertAdjacentHTML("beforeend", `<div class="tr-pg-hint tr-pg-hint-ex">${escapeHtml(t)}</div>`);
  });
}

$t("trStartPlayer").addEventListener("click", () => {
  if (!tr.playPlan) return;
  const ds = tr.date;
  const saved = sessionOn(ds);
  openPlayer(tr.playPlan, tr.actual[ds] || parseJson(saved && saved.actualJson), (actual) => {
    tr.actual[ds] = actual;
    if (tr.date !== ds) return;
    const day = dayOn(ds);
    if (day && day.flex) renderPlan(day, false, sessionOn(ds)); // 開始做過就不能再換動作
    if (day) renderRecordForm(day, sessionOn(ds), true);
    const mins = Math.max(1, Math.round(actual.activeSec / 60));
    $t("trMinutes").value = mins; $t("trMinutes").dataset.touched = "1";
    renderActualLine();
    $t("trRecordCard").scrollIntoView({ behavior: "smooth", block: "start" });
    // 逐步模式做完只是把結果帶回表單，還沒存：沒按「存下這天」首頁的今日訓練不會打勾
    showToast("還沒存：按下面的「存下這天」才會記錄並幫首頁打勾");
  });
});

function renderActualLine() {
  const a = tr.actual[tr.date];
  const el = $t("trActualLine");
  el.classList.toggle("hidden", !a);
  if (a) el.textContent = `逐步模式：約 ${Math.max(1, Math.round(a.activeSec / 60))} 分鐘${!isFlexProgram(tr.program) && summarizeActual(a) ? `・${summarizeActual(a)}` : ""}。⚠ 還沒存：按「存下這天」才會記錄，首頁的今日訓練也才會打勾。`;
  el.classList.toggle("tr-note-strong", !!a);
}

// 圖解放大：點小圖、概念圖或替代動作連結
document.addEventListener("click", e => {
  const exBtn = e.target.closest("[data-ex]");
  const conceptBtn = e.target.closest("[data-art]");
  if (exBtn && (exBtn.closest("#trPlan") || exBtn.closest("#trArtBody"))) openArt(exBtn.dataset.ex);
  else if (conceptBtn) openConcept(conceptBtn.dataset.art);
});
function openArt(id) {
  const e = EXERCISES[id];
  if (!e) return;
  const art = trainingSvg(exerciseArtKey(e));
  const list = (title, arr) => arr && arr.length ? `<div class="tr-art-sec"><div class="tr-art-h">${title}</div><ul>${arr.map(x => `<li>${escapeHtml(x)}</li>`).join("")}</ul></div>` : "";
  const alts = (e.alternatives || []).filter(a => EXERCISES[a]);
  $t("trArtTitle").textContent = e.nameZh;
  const anim = trainingSvgAnim(exerciseArtKey(e));
  $t("trArtBody").innerHTML = `${anim ? animBlock(anim) : ""}${anim ? `<div class="tr-art-h">對照圖${TRAINING_SVG_POSE1[exerciseArtKey(e)] ? "" : "（起始 → 做到底）"}</div>` : ""}<div class="tr-art-big">${art || "圖解待補"}</div>
    <div class="tr-art-meta">${escapeHtml(e.nameEn)}・${escapeHtml(doseText(e.dose))}${e.tempo ? `・${escapeHtml(e.tempo)}` : ""}</div>
    <div class="tr-art-meta">${escapeHtml(e.muscles.join("、"))}${e.resistance ? `・${escapeHtml(e.resistance)}` : ""}</div>
    ${exerciseVideoHtml(e)}
    <p class="tr-art-pb">🏓 ${escapeHtml(e.pickleball)}</p>
    ${list("要領", e.cues)}${list("常見錯誤", e.mistakes)}${list("安全", e.safety)}
    ${e.regression || e.progression ? `<div class="tr-art-sec"><div class="tr-art-h">降階／進階</div><ul>${e.regression ? `<li>降階：${escapeHtml(e.regression)}</li>` : ""}${e.progression ? `<li>進階：${escapeHtml(e.progression)}</li>` : ""}</ul></div>` : ""}
    ${e.note ? `<p class="tr-info-line">※ ${escapeHtml(e.note)}</p>` : ""}
    ${alts.length ? `<div class="tr-art-sec"><div class="tr-art-h">替代動作</div>${alts.map(a => `<button type="button" class="tr-link" data-ex="${a}">${escapeHtml(EXERCISES[a].nameZh)}</button>`).join("　")}</div>` : ""}`;
  $t("trArtModal").classList.remove("hidden");
  if (anim) mountAnim($t("trArtBody").querySelector(".tr-anim"), anim);
}
// ---- 動態圖解（放大、播放、拖動時間軸）----
let animTimer = null;
function animBlock(anim) {
  return `<div class="tr-anim">
    <div class="tr-anim-view"></div>
    <div class="tr-anim-bar">
      <button type="button" class="ghost-btn" data-anim="play" aria-label="暫停">⏸</button>
      <span class="tr-anim-end">起始</span>
      <input type="range" min="0" max="100" value="0" step="0.5" aria-label="拖動看動作的每個瞬間">
      <span class="tr-anim-end">到底</span>
    </div>
    <div class="tr-anim-bar">
      <span class="tr-anim-end">放大</span>
      <button type="button" class="ghost-btn on" data-zoom="1">1×</button>
      <button type="button" class="ghost-btn" data-zoom="2">2×</button>
      <button type="button" class="ghost-btn" data-zoom="3">3×</button>
    </div>
    <p class="tr-info-line">${anim.mode === "fade" ? "這個動作只有起始與到底兩個姿勢，畫面是兩者交替；" : ""}拖動時間軸可停在任何一格；放大後用手指拖曳看細節（會先對準紅色部位）。動作速度只是示意，實際請依菜單的節奏。</p>
  </div>`;
}
function mountAnim(root, anim) {
  clearInterval(animTimer);
  const view = root.querySelector(".tr-anim-view");
  view.innerHTML = anim.svg;
  const svg = view.querySelector("svg"), range = root.querySelector("input[type=range]"), playBtn = root.querySelector('[data-anim="play"]');
  let playing = true;
  const setPlay = on => { playing = on; on ? svg.unpauseAnimations() : svg.pauseAnimations(); playBtn.textContent = on ? "⏸" : "▶"; playBtn.setAttribute("aria-label", on ? "暫停" : "播放"); };
  const zoom = z => {
    svg.style.height = `${44 * z}vh`;
    svg.style.maxWidth = z === 1 ? "100%" : "none";
    root.querySelectorAll("[data-zoom]").forEach(b => b.classList.toggle("on", Number(b.dataset.zoom) === z));
    requestAnimationFrame(() => {
      const f = svg.querySelector(".tr-anim-focus"), sr = svg.getBoundingClientRect();
      const r = f ? f.getBoundingClientRect() : sr;
      view.scrollLeft = Math.max(0, r.left - sr.left + r.width / 2 - view.clientWidth / 2);
      view.scrollTop = Math.max(0, r.top - sr.top + r.height / 2 - view.clientHeight / 2);
    });
  };
  zoom(1);
  if (window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches) { setPlay(false); svg.setCurrentTime(anim.dur * 0.55); range.value = 55; } // 減少動態：停在到底姿勢
  animTimer = setInterval(() => { // 彈窗關了就停
    if (!document.body.contains(svg)) return clearInterval(animTimer);
    if (playing) range.value = ((svg.getCurrentTime() % anim.dur) / anim.dur * 100).toFixed(1);
  }, 100);
  range.addEventListener("input", () => { setPlay(false); svg.setCurrentTime(Number(range.value) / 100 * anim.dur); });
  playBtn.addEventListener("click", () => setPlay(!playing));
  root.querySelectorAll("[data-zoom]").forEach(b => b.addEventListener("click", () => zoom(Number(b.dataset.zoom))));
}
function openConcept(key) {
  $t("trArtTitle").textContent = "概念圖";
  $t("trArtBody").innerHTML = `<div class="tr-art-big">${trainingSvg(key)}</div>`;
  $t("trArtModal").classList.remove("hidden");
}
$t("trArtClose").addEventListener("click", () => $t("trArtModal").classList.add("hidden"));
$t("trArtModal").addEventListener("click", e => { if (e.target.id === "trArtModal") $t("trArtModal").classList.add("hidden"); });
document.addEventListener("keydown", e => { if (e.key === "Escape") $t("trArtModal").classList.add("hidden"); });

// ---- 記錄結果 ----
// 這天「結果」下拉的選項：有居家菜單（或空白日選做）→ 居家結果；純打球日 → 打球結果；評估 STOP → 只有停止
function statusOptions(day, choice) {
  if (choice === "stop") return [["stopped", "停止（警訊）"]];
  const ball = day.templateId && day.pickle ? [["pickleball", "只打球（居家沒做）"]] : []; // 少了這項，修改只打球的紀錄會跳成「完成」
  if (day.flex && day.templateId) return [["completed", "完成"], ["reduced", "減量完成"], ...ball, ["rest", "依評估休息"], ["skipped", "略過（沒做）"]];
  if (day.templateId || !day.active) return [["completed", "完成"], ["reduced", "降量完成"], ["recovery", "改做恢復"], ...ball, ["rest", "依評估休息"], ["skipped", "略過（沒做）"]];
  return [["pickleball", "有打球"], ["rest", "依評估休息（沒打）"], ["skipped", "沒打（略過）"]];
}
function defaultStatus(day, choice) {
  if (choice === "stop") return "stopped";
  if (choice === "rest") return "rest";
  if (!day.templateId && day.active) return "pickleball";
  return statusForChoice(choice);
}

function renderRecordForm(day, saved, keepValues) {
  const homeOn = !!day.templateId || !day.active; // 空白日也能記選做的 E
  const form = $t("trRecordForm");
  // 換了日期（或第一次畫）就把上一天的輸入清掉，避免把別天的備註、RPE、疼痛、打球評分存進這一天
  if (form.dataset.date !== day.date) {
    ["trMinutes", "trRpe", "trPainAfter", "trNote", "trPkMinutes", "trPkRpe", "trPkDrive", "trPkBrake", "trPkHands"].forEach(id => { $t(id).value = ""; });
    $t("trMinutes").dataset.touched = "";
    form.dataset.date = day.date;
  }
  $t("trHomeFields").classList.toggle("hidden", !homeOn);
  $t("trPickleFields").classList.toggle("hidden", !day.pickle);
  $t("trStatusLabel").textContent = homeOn ? "居家訓練結果" : "打球結果";
  ["trRpe", "trPkRpe", "trPainAfter"].forEach(id => fillSelect($t(id), 0, 10));
  ["trPkDrive", "trPkBrake", "trPkHands"].forEach(id => fillSelect($t(id), 1, 5, { suffix: " 分" }));
  const choice = effectiveChoice(day, saved && !tr.editing ? saved.choice : readyState(day.date).choice || "normal");
  const st = $t("trStatus");
  // 原本選「只打球」，改了評估還是只打球；抽了動作或用逐步模式做過才回到完成
  const keepBall = keepValues && st.value === "pickleball" && !["rest", "stop"].includes(choice) && !tr.actual[day.date] && !(tr.localDraw && tr.localDraw[day.date]);
  const opts = statusOptions(day, choice);
  st.innerHTML = opts.map(([v, t]) => `<option value="${v}">${t}</option>`).join("");
  const plan = homeOn && !["rest", "stop"].includes(choice) ? dayPlan(day, choice) : null;
  if (saved && tr.editing && !keepValues) {
    st.value = saved.status;
    if (!st.value) st.value = defaultStatus(day, choice);
    $t("trMinutes").value = saved.minutes;
    $t("trRpe").value = saved.rpe === "" ? "" : String(saved.rpe);
    $t("trPainAfter").value = saved.painAfter === "" ? "" : String(saved.painAfter);
    $t("trNote").value = saved.note || "";
    const pk = parseJson(saved.pickleJson) || {};
    $t("trPkMinutes").value = pk.minutes || "";
    $t("trPkRpe").value = pk.rpe ? String(pk.rpe) : "";
    $t("trPkDrive").value = pk.drive ? String(pk.drive) : "";
    $t("trPkBrake").value = pk.brake ? String(pk.brake) : "";
    $t("trPkHands").value = pk.hands ? String(pk.hands) : "";
  } else {
    st.value = keepBall ? "pickleball" : defaultStatus(day, choice);
    if (!st.value) st.value = opts[0][0];
    const mins = plan && ["completed", "reduced", "recovery"].includes(st.value) ? Math.round(planSeconds(plan) / 60) : "";
    const act = tr.actual[day.date]; // 這天有逐步模式的結果（還沒存）：分鐘用實際的，跟提示行一致
    if (act) { $t("trMinutes").value = Math.max(1, Math.round(act.activeSec / 60)); $t("trMinutes").dataset.touched = "1"; }
    else if (!$t("trMinutes").dataset.touched) $t("trMinutes").value = mins;
    if (day.pickle && !$t("trPkMinutes").value && choice !== "rest" && choice !== "stop") $t("trPkMinutes").value = 120;
    if (choice === "rest" || choice === "stop") $t("trPkMinutes").value = "";
  }
  $t("trRecordMsg").textContent = "";
  renderActualLine();
  renderFlexMarks(day);
}
$t("trMinutes").addEventListener("input", e => { e.target.dataset.touched = "1"; });
$t("trStatus").addEventListener("change", e => {
  if (["rest", "skipped", "stopped", "pickleball"].includes(e.target.value)) {
    $t("trMinutes").value = ""; $t("trRpe").value = "";
    const day = dayOn(tr.date);
    if (day && !day.templateId && day.active) $t("trPkMinutes").value = ""; // 純打球日選了沒打
  }
  renderFlexMarks(dayOn(tr.date));
});

$t("trRecordForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const form = e.currentTarget;
  const ds = tr.date; // 送出那一刻的日期：回應回來前就算切到別天，也只清這一天的暫存
  const day = dayOn(ds);
  if (!day) return;
  const r = readyState(tr.date);
  const res = decideReadiness(readinessInput(tr.date));
  const choice = effectiveChoice(day, r.choice || defaultChoice(res.decision));
  const homeOn = !!day.templateId || !day.active;
  let status = $t("trStatus").value;
  const pk = day.pickle ? {
    minutes: $t("trPkMinutes").value, rpe: $t("trPkRpe").value, drive: $t("trPkDrive").value, brake: $t("trPkBrake").value, hands: $t("trPkHands").value,
  } : null;
  if (pk && pk.minutes !== "" && !/^\d+$/.test(String(pk.minutes))) { $t("trRecordMsg").textContent = "打球分鐘要是整數"; return; }
  if (status === "pickleball" && !(pk && Number(pk.minutes) > 0)) { $t("trRecordMsg").textContent = "有打球的話請填打了幾分鐘；沒打就選「沒打」或「休息」"; return; }
  if (homeOn && day.pickle && status === "skipped" && pk && pk.minutes) status = "pickleball"; // 打球日只打球、沒做選做菜單
  const flexPlan = day.flex && day.templateId ? flexPlanState(day, choice).plan : null;
  if (day.flex && day.templateId && ["completed", "reduced"].includes(status) && !flexPlan) { $t("trRecordMsg").textContent = "先按上面的「抽今天的動作」，再記錄"; return; }
  const templateId = day.flex ? day.templateId : !day.active ? "E" : (choice === "recovery" ? "E" : day.templateId);
  const planned = day.flex ? flexPlan : day.templateId ? buildDayPlan(day.templateId, "normal") : null;
  const adjusted = !day.flex && homeOn && (choice !== "normal" || !day.active) ? buildDayPlan(day.templateId || "E", choice === "stop" ? "rest" : choice) : null;
  const params = {
    programId: tr.program.id, date: tr.date,
    kind: day.templateId && day.pickle ? "both" : day.pickle ? "pickleball" : day.templateId ? "home" : "none",
    templateId: homeOn && !["rest", "skipped", "stopped"].includes(status) ? templateId || "" : (day.templateId || ""),
    libraryVersion: day.flex ? TRAINING_FLEX_LIBRARY : TRAINING_LIBRARY_VERSION,
    painMorning: r.painMorning, morningChange: r.morningChange, painBefore: r.pain, painAfter: $t("trPainAfter").value,
    fatigue: r.fatigue, poorSleep: $t("trPoorSleep").checked, warnings: [...r.warnings].join(","),
    suggestion: res.decision, reasons: res.reasons.concat(day.flex && day.templateId && r.neck ? [NECK_REASON] : []).join("；"), choice,
    plannedJson: planned ? JSON.stringify(planned) : "", adjustedJson: adjusted ? JSON.stringify(adjusted) : "",
    actualJson: day.flex ? flexActualJson(ds, status) : tr.actual[tr.date] ? JSON.stringify(tr.actual[tr.date]) : (tr.editing && sessionOn(tr.date)?.actualJson) || "",
    status, minutes: homeOn ? $t("trMinutes").value : "", rpe: homeOn ? $t("trRpe").value : "",
    pickleJson: pk && Number(pk.minutes) > 0 && !["rest", "skipped", "stopped"].includes(status) ? JSON.stringify(pk) : "", note: $t("trNote").value.trim(),
  };
  const old = sessionOn(ds);
  if (day.flex && flexDone(old) && !FLEX_HOME_DONE.includes(status) && !(await showConfirm("這天原本記成有做居家訓練。改掉之後，實際分鐘和每個動作的穩不穩會清掉。確定嗎？"))) return;
  if (res.decision === "STOP" && status !== "stopped") {
    if (!(await showConfirm("評估有警訊（建議停止）。確定要記成有訓練嗎？"))) return;
  }
  setFormBusy(form, true);
  try {
    applyTraining(await trWrite("saveTrainingDay", params));
    if (tr.date === ds) tr.editing = false;
    delete tr.ready[ds];
    delete tr.actual[ds];
    clearFlexDay(ds);
    $t("trMinutes").dataset.touched = "";
    render();
    showToast(status === "skipped" ? "記下了（略過不打卡）" : "記下了，今日訓練已打卡");
  } catch (err) {
    $t("trRecordMsg").textContent = err.message;
  } finally {
    setFormBusy(form, false);
  }
});

// ---- 居家菜單改期／取消 ----
function recordedOn(ds) { const s = sessionOn(ds); return !!s && s.status !== "skipped"; }
function renderMoveButtons(day, saved) {
  const show = (id, on, text) => { $t(id).classList.toggle("hidden", !on); if (text) $t(id).textContent = text; };
  const changeable = !!day && !!day.templateId && !recordedOn(day.date);
  show("trMoveBtn", changeable);
  show("trCancelBtn", changeable && !day.movedFrom);
  if (day && (day.movedTo || day.cancelled) && !day.movedFrom && !(day.movedTo && recordedOn(day.movedTo))) show("trRestoreBtn", true, "恢復成這天做");
  else if (changeable && day.movedFrom) show("trRestoreBtn", true, `改回 ${fmtDay(day.movedFrom)}`);
  else show("trRestoreBtn", false);
}
function originalDateOf(day) { return day.movedFrom || day.date; }

async function sendMove(params, okText) {
  try {
    applyTraining(await trWrite("setTrainingMove", { programId: tr.program.id, ...params }));
    render();
    showToast(okText);
    return true;
  } catch (err) {
    showToast("沒改成：" + err.message, { error: true });
    return false;
  }
}

$t("trMoveBtn").addEventListener("click", () => {
  const day = dayOn(tr.date);
  if (!day || !day.templateId) return;
  const original = originalDateOf(day);
  const cands = moveCandidates(tr.program, tr.overrides, original, todayStr()).filter(d => d !== tr.date && !recordedOn(d)).slice(0, 21);
  const sel = $t("trMoveDate");
  sel.innerHTML = cands.length ? cands.map(d => {
    const x = dayOn(d);
    return `<option value="${d}">${fmtDay(d)}${x.pickle ? "・打球日" : ""}</option>`;
  }).join("") : `<option value="">沒有可以改的日子</option>`;
  $t("trMoveTitle").textContent = `${day.templateId} ${WORKOUT_TEMPLATES[day.templateId].title}：改到別天`;
  $t("trMoveReason").value = "";
  $t("trMoveMsg").textContent = "";
  $t("trMoveSubmit").disabled = !cands.length;
  $t("trMoveModal").dataset.original = original;
  $t("trMoveModal").classList.remove("hidden");
});
$t("trMoveClose").addEventListener("click", () => $t("trMoveModal").classList.add("hidden"));
$t("trMoveModal").addEventListener("click", e => { if (e.target.id === "trMoveModal") $t("trMoveModal").classList.add("hidden"); });
$t("trMoveForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const form = e.currentTarget;
  const newDate = $t("trMoveDate").value;
  if (!newDate) return;
  setFormBusy(form, true);
  try {
    applyTraining(await trWrite("setTrainingMove", { programId: tr.program.id, date: $t("trMoveModal").dataset.original, mode: "move", newDate, reason: $t("trMoveReason").value.trim() }));
    $t("trMoveModal").classList.add("hidden");
    tr.date = newDate; tr.editing = false;
    history.replaceState(null, "", `#day=${tr.date}`);
    render();
    showToast(`改到 ${fmtDay(newDate)} 了`);
  } catch (err) {
    $t("trMoveMsg").textContent = err.message;
  } finally {
    setFormBusy(form, false);
  }
});
$t("trCancelBtn").addEventListener("click", async (e) => {
  const btn = e.currentTarget;
  const day = dayOn(tr.date);
  if (!day || !day.templateId) return;
  const reason = await showPrompt(`取消 ${fmtDay(tr.date)} 的 ${day.templateId}？取消不算缺課。原因（選填）：`, "");
  if (reason === null) return;
  btn.disabled = true;
  await sendMove({ date: tr.date, mode: "cancel", reason: String(reason).trim() }, "這次取消了");
  btn.disabled = false;
});
$t("trRestoreBtn").addEventListener("click", async (e) => {
  const btn = e.currentTarget;
  const day = dayOn(tr.date);
  if (!day) return;
  const original = day.movedFrom || tr.date;
  if (!(await showConfirm(`恢復成 ${fmtDay(original)} 做？`))) return;
  btn.disabled = true;
  const ok = await sendMove({ date: original, mode: "restore" }, `恢復成 ${fmtDay(original)} 做`);
  btn.disabled = false;
  if (ok && day.movedFrom) { tr.date = original; history.replaceState(null, "", `#day=${tr.date}`); render(); }
});

// ====== 週曆 ======
function cellInfo(ds) {
  const day = dayOn(ds);
  const s = sessionOn(ds);
  const letters = [];
  if (day.templateId) letters.push(day.templateId);
  else if (day.movedTo || day.cancelled) letters.push(day.baseTemplate + (day.movedTo ? "→" : "取消")); // 原本的菜單改走／取消：就算還有打球或略過紀錄也看得出來
  if (day.pickle) letters.push("球");
  let mark = "", cls = "";
  if (!s && (day.movedTo || day.cancelled) && !day.active) return { day, letters: letters.join("＋"), mark: "", cls: "off" };
  if (s) {
    mark = { completed: "✓", reduced: "↓", recovery: "恢", rest: "休", skipped: "略", stopped: "停", pickleball: "✓" }[s.status] || "";
    cls = { completed: "ok", pickleball: "ok", reduced: "reduced", recovery: "recovery", rest: "rest", skipped: "skip", stopped: "stop" }[s.status] || "";
  } else if (!day.active) { mark = day.pickleDefault ? "✕" : ""; cls = "off"; }
  return { day, letters: letters.join("＋") || "—", mark, cls };
}

function renderWeek() {
  $t("trWeekCard").classList.remove("hidden");
  const dates = trainingProgramDates(tr.program);
  const today = todayStr();
  const homeDays = dates.filter(d => dayOn(d).templateId);
  const pickleDays = dates.filter(d => dayOn(d).pickle);
  const done = st => ["completed", "reduced", "recovery"].includes(st);
  const homeDone = homeDays.filter(d => { const s = sessionOn(d); return s && done(s.status); }).length;
  const homeRest = homeDays.filter(d => { const s = sessionOn(d); return s && ["rest", "stopped"].includes(s.status); }).length;
  const pickleDone = pickleDays.filter(d => { const s = sessionOn(d); return s && parseJson(s.pickleJson)?.minutes; }).length;
  const cur = dayOn(today);
  const pct = homeDays.length ? Math.round(homeDone / homeDays.length * 100) : 0;
  $t("trProgress").innerHTML = `
    <div class="tr-prog-head">${cur ? `第 ${cur.week} 週 / ${tr.program.weeks}・${TRAINING_PHASES[cur.week - 1].theme}` : today < tr.program.startDate ? `${fmtDay(tr.program.startDate)} 開始` : "這一期已結束"}</div>
    <div class="tr-bar" role="img" aria-label="居家完成 ${homeDone} / ${homeDays.length}"><span style="width:${pct}%"></span></div>
    <div class="tr-info-line">居家完成 ${homeDone} / ${homeDays.length}（依評估休息 ${homeRest} 次，不算缺課）・打球記錄 ${pickleDone} / ${pickleDays.length}</div>`;

  const start = String(tr.program.startDate);
  let html = `<div class="tr-grid-row tr-grid-head"><span></span>${Array.from({ length: 7 }, (_, i) => `<span>${WEEKDAY_ZH[trWeekday(trDateAdd(start, i))]}</span>`).join("")}</div>`;
  for (let w = 0; w < (Number(tr.program.weeks) || 8); w++) {
    html += `<div class="tr-grid-row"><span class="tr-grid-w">W${w + 1}</span>`;
    for (let i = 0; i < 7; i++) {
      const ds = trDateAdd(start, w * 7 + i);
      const c = cellInfo(ds);
      const future = ds > today;
      html += `<button type="button" class="tr-cell tr-c-${c.cls || (future ? "future" : "none")}${ds === today ? " tr-c-today" : ""}" data-day="${ds}" aria-label="${fmtDay(ds)} ${c.letters} ${c.mark}">
        <span class="tr-c-date">${Number(ds.slice(5, 7))}/${Number(ds.slice(8, 10))}</span><span class="tr-c-l">${c.letters}</span><span class="tr-c-m">${c.mark}</span></button>`;
    }
    html += `</div>`;
  }
  $t("trGrid").innerHTML = html;
  renderDashboard();
  renderProgression();
  $t("trPhases").innerHTML = TRAINING_PHASES.map(p => `<li class="${cur && cur.week === p.week ? "on" : ""}"><b>W${p.week} ${p.theme}</b>（RPE ≤ ${p.rpeCap}）${escapeHtml(p.focus)}</li>`).join("");
}
// ---- 計畫儀表板 ----
function renderDashboard() {
  const flex = isFlexProgram(tr.program);
  $t("trDashCard").classList.remove("hidden");
  $t("trDashTitle").textContent = flex ? "最近 8 週" : "計畫儀表板";
  $t("trDashRpeSub").textContent = flex ? "RPE（自覺強度）" : "八週 RPE（自覺強度）";
  $t("trDashCat").classList.toggle("hidden", flex);
  $t("trFlexStats").classList.toggle("hidden", !flex);
  const p = flex ? flexStatsWindow(tr.program, flexLastWeek(), !!tr.viewId) : tr.program; // 新制只畫到這週為止的 8 週
  if (flex) renderFlexStats(p);
  const rpe = trainingRpeChart(p, trainingRpePoints(p, tr.sessions));
  $t("trChartRpe").innerHTML = rpe.svg + rpe.legend
    + `<p class="tr-info-line">居家 ${rpe.nHome} 筆、打球 ${rpe.nPk} 筆${rpe.over ? `；<b>有 ${rpe.over} 次居家${flex ? "超過大項上限" : "肌力日超過當週上限"}</b>（圓點外圈）` : ""}。${flex ? `上限：${Object.keys(TRAINING_FLEX_MENU).map(c => `${FLEX_SHORT[c]} ${TRAINING_FLEX_MENU[c].rpeCap}`).join("、")}。` : ""}上限是「不要超過」的天花板，不是每天都要做到。沒填 RPE 的不畫。</p>`;
  const mins = trainingMinutesChart(trainingWeekStats(p, tr.sessions));
  $t("trChartMinutes").innerHTML = mins.svg + mins.legend + `<p class="tr-info-line">居家只算${flex ? "「完成／減量完成」" : "「完成／降量完成／改做恢復」"}；沒有紀錄的週顯示「—」。</p>`;
  const pain = trainingPainChart(p, trainingPainSeries(p, tr.sessions));
  $t("trChartPain").innerHTML = pain.svg + pain.legend
    + `<p class="tr-info-line">晨起 ${pain.counts.morning}・練前 ${pain.counts.before}・練後 ${pain.counts.after} 筆。沒填的日子是斷點，不當 0。虛線 3、5 是每日評估的降量、休息門檻。</p>`;
  if (flex) return;
  const cat = trainingCategoryChart(trainingCategorySeconds());
  $t("trChartCat").innerHTML = cat.svg + cat.list + `<p class="tr-info-line">標準週＝A–E 各做一次、原定菜單（不含降量），依各站秒數與動作類別算出來。</p>`;
}

// ---- 進階建議（每週一個區塊；只是建議，按「確認」才記進 ProgressionLog）----
const PG_ICON = { Progress: "▲", Maintain: "＝", Regress: "▼", Recovery: "◐", Rest: "■" };
tr.progOpen = null; // 展開的週（Set）；第一次畫＝最新那週
tr.pgCache = {};
function progSuggestion(w) {
  if (isFlexProgram(tr.program)) return suggestFlexProgression({ program: tr.program, programs: tr.programs, sessions: tr.sessions, tests: tr.tests, progressions: tr.progressions, mains: tr.mains, week: w, today: todayStr() });
  return suggestProgression({ program: tr.program, overrides: tr.overrides, sessions: tr.sessions, tests: tr.tests, progressions: tr.progressions, week: w, today: todayStr() });
}
function pgItemName(it) {
  if (it.scope === "template" && TRAINING_FLEX_LABEL[it.targetId]) return TRAINING_FLEX_LABEL[it.targetId];
  if (it.scope === "template") return `${it.targetId} ${WORKOUT_TEMPLATES[it.targetId].title}`;
  const e = EXERCISES[it.targetId];
  return isFlexProgram(tr.program) && e ? e.nameZh : `${it.targetId} ${e ? e.nameZh : ""}`.trim();
}
function pgBadge(state) { return `<span class="tr-state tr-st-${state.toLowerCase()}">${PG_ICON[state]} ${PROGRESSION_STATE_LABEL[state]}</span>`; }
function pgRow(w, it) {
  const done = progressionConfirmed(tr.progressions, tr.program.id, w, it.scope, it.targetId);
  const same = done && done.state === it.state;
  const conf = done
    ? `<span class="tr-pg-done">已確認${same ? "" : `：${escapeHtml(String(PROGRESSION_STATE_LABEL[done.state] || done.state))}（現在建議不同）`} ✓</span>${same ? "" : `<button type="button" class="ghost-btn tr-pg-btn" data-pg="${w}|${it.scope}|${it.targetId}">改確認為現在的建議</button>`}`
    : `<button type="button" class="ghost-btn tr-pg-btn" data-pg="${w}|${it.scope}|${it.targetId}">確認</button>`;
  return `<li class="tr-pg-row" data-lock-key="pg-${w}-${it.scope}-${it.targetId}">
    <div class="tr-pg-head"><span class="tr-pg-name">${escapeHtml(pgItemName(it))}</span>${pgBadge(it.state)}</div>
    ${it.reasons.length ? `<ul class="tr-pg-reasons">${it.reasons.map(r => `<li>${escapeHtml(r)}</li>`).join("")}</ul>` : ""}
    ${it.change ? `<div class="tr-pg-change">${it.state === "Progress" ? "只調這一項：" : it.state === "Regress" ? "建議：" : ""}${escapeHtml(it.change)}</div>` : ""}
    <div class="tr-pg-confirm">${conf}</div></li>`;
}
function renderProgression() {
  const card = $t("trProgCard");
  const today = todayStr(), weeks = Number(tr.program.weeks) || 8, start = String(tr.program.startDate), flex = isFlexProgram(tr.program);
  $t("trProgInfo").classList.toggle("hidden", flex); $t("trProgInfoFlex").classList.toggle("hidden", !flex);
  let started = [];
  for (let w = 1; w <= weeks; w++) if (trDateAdd(start, (w - 1) * 7) <= today) started.push(w);
  if (flex) started = started.filter(w => w <= flexLastWeek()).slice(-8); // 新制一次開 52 週，只列最近 8 週
  card.classList.toggle("hidden", !started.length);
  if (!started.length) return;
  if (!tr.progOpen) tr.progOpen = new Set([started[started.length - 1]]);
  tr.pgCache = {};
  $t("trProg").innerHTML = started.slice().reverse().map(w => {
    const sg = tr.pgCache[w] = progSuggestion(w), st = sg.stats;
    const tm = sg.items.filter(i => i.scope === "template"), ex = sg.items.filter(i => i.scope === "exercise");
    const nums = [
      flex ? `居家 ${st.home} 次` : st.rate !== null ? `居家完成率 ${Math.round(st.rate * 100)}%（${st.full} / ${st.scheduled - st.excused}）` : "這週還沒有該做的居家菜單",
      flex ? (st.rpeOver ? `RPE 超過上限 ${st.rpeOver} 次` : "") : sg.cap !== null ? `RPE 上限 ${sg.cap}${st.rpeOver ? `・超過 ${st.rpeOver} 次` : ""}` : "",
      st.painMax !== null ? `足底疼痛最高 ${st.painMax}` : "疼痛未記錄",
      st.morningWorse ? `起床比平常痛 ${st.morningWorse} 天` : "",
      st.poorRecovery ? `隔天恢復不好 ${st.poorRecovery} 次` : "",
    ].filter(Boolean).join("・");
    const open = tr.progOpen.has(w) ? " open" : "";
    return `<details class="tr-pg-week" data-w="${w}"${open}><summary><b>W${w}</b>・${flex ? `${fmtDayShort(trDateAdd(start, (w - 1) * 7))} 起${sg.testWeek ? "・測試週" : ""}` : TRAINING_PHASES[w - 1].theme}　${pgBadge(sg.state)}</summary>
      <p class="tr-info-line">${escapeHtml(nums)}</p>
      ${sg.blockers.length ? `<div class="tr-pg-block"><b>目前不進階的原因</b><ul>${sg.blockers.map(b => `<li>${escapeHtml(b)}</li>`).join("")}</ul></div>` : ""}
      <ul class="tr-pg-list">${tm.map(i => pgRow(w, i)).join("") || `<li class="tr-info-line">${flex ? "這週還沒有居家紀錄。" : "這週沒有菜單。"}</li>`}</ul>
      ${ex.length ? `<div class="tr-sub">各動作（${flex ? "" : "逐步模式"}「穩不穩」）</div><ul class="tr-pg-list">${ex.filter(i => i.state !== "Maintain").map(i => pgRow(w, i)).join("")}</ul>
        ${ex.some(i => i.state === "Maintain") ? `<details class="tr-pg-more"><summary>維持的動作（${ex.filter(i => i.state === "Maintain").length}）</summary><ul class="tr-pg-list">${ex.filter(i => i.state === "Maintain").map(i => pgRow(w, i)).join("")}</ul></details>` : ""}` : `<p class="tr-info-line">${flex ? (["Rest", "Recovery"].includes(sg.state) ? "這週先以恢復為主，不看個別動作。" : "這週沒有勾穩不穩，沒有動作層級的建議。") : "這週沒有逐步模式的動作紀錄，沒有動作層級的建議。"}</p>`}
      ${tm.length + ex.length ? `<div class="tr-pg-all"><button type="button" class="ghost-btn" data-pg-all="${w}">確認這週全部（${tm.length + ex.length} 項）</button></div>` : ""}
    </details>`;
  }).join("");
}
$t("trProg").addEventListener("toggle", e => {
  const d = e.target; if (!d.matches || !d.matches("details.tr-pg-week") || !tr.progOpen) return; // 切換計畫後才到的事件不處理
  if (d.open) tr.progOpen.add(Number(d.dataset.w)); else tr.progOpen.delete(Number(d.dataset.w));
}, true);
async function confirmProgressionItems(w, items, btn, okText) {
  if (tr.pgBusy) return;
  tr.pgBusy = true;
  await withRowLock(btn, async () => {
    try {
      applyTraining(await trWrite("confirmProgression", { programId: tr.program.id, weekIndex: w, items: JSON.stringify(items.map(i => ({ scope: i.scope, targetId: i.targetId, state: i.state, reasons: i.reasons.join("；").slice(0, 500) }))) }));
      render();
      showToast(okText);
    } catch (err) { showToast("沒確認成功：" + err.message, { error: true }); }
  });
  tr.pgBusy = false;
}
$t("trProg").addEventListener("click", async e => {
  const one = e.target.closest("[data-pg]"), all = e.target.closest("[data-pg-all]");
  if (one) {
    const [w, scope, id] = one.dataset.pg.split("|");
    const sg = tr.pgCache[Number(w)], it = sg && sg.items.find(i => i.scope === scope && i.targetId === id);
    if (it) await confirmProgressionItems(Number(w), [it], one, `已確認：${pgItemName(it)} ${PROGRESSION_STATE_LABEL[it.state]}`);
  } else if (all) {
    const w = Number(all.dataset.pgAll), sg = tr.pgCache[w];
    if (sg && sg.items.length && await showConfirm(`確認 W${w} 全部 ${sg.items.length} 項建議？只是記下來當參考，不會自動改菜單。`)) await confirmProgressionItems(w, sg.items, all, `W${w} 的建議都確認了`);
  }
});

// ====== 身體（InBody 四肢分段）======
const trBody = { readings: null, loading: false, error: "", date: "" };
async function renderBody() {
  $t("trBodyCard").classList.remove("hidden");
  if (trBody.readings === null && !trBody.loading) {
    trBody.loading = true;
    try { trBody.readings = await api("getInBodyData"); trBody.error = ""; }
    catch (err) { trBody.error = err.message; }
    finally { trBody.loading = false; }
    if (tr.tab !== "body") return;
  }
  const rows = trBody.readings ? inbodySegmentRows(trBody.readings) : [];
  const empty = $t("trBodyEmpty"), view = $t("trBodyView"), pick = $t("trBodyPick");
  if (trBody.error) {
    empty.classList.remove("hidden"); view.classList.add("hidden"); pick.innerHTML = "";
    empty.innerHTML = `<p class="tr-info-line">讀不到體組成資料：${escapeHtml(trBody.error)}</p><button type="button" class="ghost-btn" id="trBodyRetry">重新讀取</button>`;
    $t("trBodyRetry").addEventListener("click", () => { trBody.readings = null; trBody.error = ""; renderBody(); });
    return;
  }
  if (!rows.length) {
    view.classList.add("hidden"); pick.innerHTML = ""; empty.classList.remove("hidden");
    empty.innerHTML = `<p class="tr-info-line">還沒有四肢分段資料。到 <a href="health.html">健康頁 → 體組成 → 新增</a>，展開「四肢分段（選填）」填入（要有日期；舊的紀錄不會回補）。Sheet 的 InBody 分頁要先在表頭最後面補 15 欄（見 README）。</p>`;
    return;
  }
  empty.classList.add("hidden"); view.classList.remove("hidden");
  if (!rows.some(r => String(r.date) === trBody.date)) trBody.date = String(rows[0].date);
  pick.innerHTML = `<label class="mf">量測日期<select id="trBodyDate">${rows.map(r => `<option value="${escapeHtml(String(r.date))}">${escapeHtml(String(r.date).replace(/-/g, "/"))}</option>`).join("")}</select></label>`;
  $t("trBodyDate").value = trBody.date;
  $t("trBodyDate").addEventListener("change", e => { trBody.date = e.target.value; renderBody(); });
  const seg = inbodySegments(rows.find(r => String(r.date) === trBody.date));
  $t("trBodyFigure").innerHTML = bodyFigureSvg(seg);
  const pairs = bodyPairsSvg(seg);
  $t("trBodyPairs").innerHTML = pairs.svg + `<ul class="tr-cat-list">${pairs.text.map(t => `<li>${escapeHtml(t)}</li>`).join("")}</ul>`;
  $t("trBodyRef").innerHTML = bodyRefSvg(seg) + `<p class="tr-info-line">虛線 100＝儀器的參考基準；數字是儀器給的相對百分比。</p>`;
  const fat = bodyFatSvg(seg);
  $t("trBodyFat").innerHTML = fat.bars + (fat.complete ? `<div class="tr-donut">${fat.donut}${fat.legend}</div>` : `<p class="tr-info-line">五區沒有填滿，不畫比例環（加總不完整會誤導）。</p>`);
}

$t("trGrid").addEventListener("click", e => {
  const b = e.target.closest("[data-day]"); if (!b) return;
  tr.date = b.dataset.day; tr.tab = "day"; tr.editing = false;
  history.replaceState(null, "", `#day=${tr.date}`);
  render();
  window.scrollTo(0, 0);
});
document.querySelectorAll(".tr-end").forEach(b => b.addEventListener("click", async (e) => {
  const btn = e.currentTarget;
  if (!(await showConfirm("結束這一期？紀錄都會保留，之後可以開新的一期。"))) return;
  btn.disabled = true;
  try {
    applyTraining(await trWrite("endTrainingProgram", { id: tr.program.id, status: "completed" }));
    clearDayInputs();
    render();
  } catch (err) { showToast("失敗：" + err.message, { error: true }); }
  finally { btn.disabled = false; }
}));

// ====== 成果測試 ======
const TEST_FIELDS = PERFORMANCE_TESTS.flatMap(t => t.perSide ? [{ ...t, side: "L", label: t.label + "（左腳）" }, { ...t, side: "R", label: t.label + "（右腳）" }] : [{ ...t, side: "" }]);

// 記錄用的欄位：新制停測雙球換手、加跨身低接
const FLEX_TEST_FIELDS = FLEX_TESTS.flatMap(t => t.perSide ? [{ ...t, side: "L", label: t.label + "（左腳）" }, { ...t, side: "R", label: t.label + "（右腳）" }] : [{ ...t, side: "" }]);
function testFields() { return isFlexProgram(tr.program) ? FLEX_TEST_FIELDS : TEST_FIELDS; }

function testValue(week, key, side) {
  const r = tr.tests.find(x => x.programId === tr.program.id && Number(x.weekIndex) === week && x.testKey === key && String(x.side || "") === side);
  return r && r.value !== "" ? Number(r.value) : null;
}

// 可以記錄的測試週。第一期 W1／W4／W8；新制每 4 週一次（W1、W5、W9…），列最近三次
function testWeeks() {
  if (!isFlexProgram(tr.program)) return PERFORMANCE_TEST_WEEKS;
  const n = flexLastWeek(), out = [];
  for (let w = 1; w <= n; w += TRAINING_FLEX_BLOCK) out.push(w);
  return out.slice(-3);
}

function renderTests() {
  $t("trTestsCard").classList.remove("hidden");
  const weeks = testWeeks(), flex = isFlexProgram(tr.program);
  $t("trTestsHint").classList.toggle("hidden", !flex);
  if (flex) { renderFlexTests(); renderMains(); } else renderFixedTests(weeks);

  const wsel = $t("trTestWeek");
  const wkey = tr.program.id + weeks.join();
  if (wsel.dataset.key !== wkey) {
    wsel.dataset.key = wkey;
    wsel.innerHTML = weeks.map(w => `<option value="${w}">W${w}</option>`).join("");
    const cur = dayOn(todayStr());
    const before = todayStr() < String(tr.program.startDate); // 還沒開始 → W1；已經結束 → 最後一次
    wsel.value = String(before ? weeks[0] : cur ? (weeks.filter(w => w <= cur.week).pop() || weeks[0]) : weeks[weeks.length - 1]);
  }
  renderTestInputs();
}
// 第一期：W1／W4／W8 比較
function renderFixedTests(weeks) {
  $t("trTestsTitle").textContent = `成果測試（${weeks.map(w => "W" + w).join("・")}）`;
  $t("trTestsSub").textContent = `${weeks.map(w => "W" + w).join("／")} 比較`;
  let html = `<table class="tr-test-table"><thead><tr><th>項目</th>${weeks.map(w => `<th>W${w}</th>`).join("")}<th>變化</th></tr></thead><tbody>`;
  TEST_FIELDS.forEach(f => {
    const vals = weeks.map(w => testValue(w, f.key, f.side));
    const known = vals.filter(v => v !== null);
    // 只有第一次與最近一次都有值才算變化；缺值不顯示進步
    const first = vals[0], last = [...vals].reverse().find(v => v !== null);
    const lastIdx = vals.lastIndexOf(last);
    const diff = first !== null && last != null && lastIdx > 0 ? Math.round((last - first) * 10) / 10 : null;
    html += `<tr><td>${escapeHtml(f.label)}<span class="tr-unit">${escapeHtml(f.unit)}</span></td>${vals.map(v => `<td>${v === null ? "—" : v}</td>`).join("")}<td>${diff === null ? "—" : (diff > 0 ? "+" : "") + diff}</td></tr>`;
    void known;
  });
  html += `</tbody></table><p class="tr-info-line">「—」＝沒測。變化只在 W${weeks[0]} 和之後某一次都有值時才算。</p>`;
  $t("trTestTable").innerHTML = html;
  $t("trTestCharts").innerHTML = trainingTestCharts(trainingTestComparison(tr.tests, tr.program.id, weeks), weeks)
    + `<p class="tr-info-line">柱子只畫有測的週，「—」＝沒測（不是 0，也不算進步）。變化只比 W${weeks[0]} 和之後最近一次；鞋子、椅高、球種、單腳站支撐不一樣時會標示。</p>`;
}
function renderTestInputs() {
  const week = Number($t("trTestWeek").value);
  $t("trTestInputs").innerHTML = testFields().map(f => {
    const v = testValue(week, f.key, f.side);
    return `<label class="mf">${escapeHtml(f.label)}（${escapeHtml(f.unit)}${f.max ? `，最多 ${f.max}` : ""}）
      <input type="number" inputmode="decimal" min="0" ${f.max ? `max="${f.max}"` : ""} data-key="${f.key}" data-side="${f.side}" value="${v === null ? "" : v}"></label>`;
  }).join("");
  const any = tr.tests.find(x => x.programId === tr.program.id && Number(x.weekIndex) === week);
  // 這週已經測過：沿用那次的測試日期，不然補填一項會改掉其他值的日期
  const t = todayStr(), end = trDateAdd(String(tr.program.startDate), (Number(tr.program.weeks) || 8) * 7 - 1);
  $t("trTestDate").value = any ? String(any.date) : (t < String(tr.program.startDate) ? String(tr.program.startDate) : t > end ? end : t);
  const cond = any ? parseJson(any.conditionsJson) || {} : {};
  $t("trCondShoes").value = cond.shoes || ""; $t("trCondChair").value = cond.chair || ""; $t("trCondBall").value = cond.ball || ""; $t("trCondSupport").value = cond.support || "";
}
$t("trTestWeek").addEventListener("change", renderTestInputs);
$t("trTestForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const form = e.currentTarget;
  const items = [...$t("trTestInputs").querySelectorAll("input")].map(i => ({ testKey: i.dataset.key, side: i.dataset.side, value: i.value.trim() }));
  const conditions = { shoes: $t("trCondShoes").value.trim(), chair: $t("trCondChair").value.trim(), ball: $t("trCondBall").value.trim(), support: $t("trCondSupport").value };
  const week = Number($t("trTestWeek").value);
  const cleared = items.filter(i => i.value === "" && testValue(week, i.testKey, i.side) !== null);
  if (cleared.length) {
    const names = cleared.map(i => testFields().find(f => f.key === i.testKey && f.side === i.side)?.label || i.testKey).join("、");
    if (!(await showConfirm(`會刪掉 W${week} 已存的：${names}。確定？`))) return;
  }
  setFormBusy(form, true);
  try {
    applyTraining(await trWrite("saveTrainingTests", { programId: tr.program.id, weekIndex: $t("trTestWeek").value, date: $t("trTestDate").value, items: JSON.stringify(items), conditionsJson: JSON.stringify(conditions) }));
    render();
    showToast("測試存好了");
  } catch (err) {
    $t("trTestMsg").textContent = err.message;
  } finally {
    setFormBusy(form, false);
  }
});

// ====== Boot ======
initAuth();
