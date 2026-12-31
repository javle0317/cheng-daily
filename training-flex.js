// ====== 訓練新制（自選大項）的畫面 ======
// 在 training.js 之後載入，共用它的評估、菜單、記錄卡片；規則與抽選在 training-draw.js（純函式）。
tr.marks = {};      // 沒用逐步模式時逐項勾的「穩不穩」，還沒存：{ [date]: { 動作id: { quality, skipped } } }
tr.localDraw = {};  // 這天已有「休息／停止」紀錄後又改成要練：抽到的動作先留在這台，存紀錄時一起存
tr.fw = { offset: null, edits: {} }; // 排一週：0 這週／1 下週；edits＝還沒存的 { [date]: { category, pickle } }

function resetFlexWeek() { tr.fw.edits = {}; }
function clearFlexDay(ds) { delete tr.marks[ds]; delete tr.localDraw[ds]; }
function pickOn(ds) { return tr.picks.find(p => p.programId === tr.program.id && String(p.date) === ds) || null; }
function flexRecorded(s) { return !!s && s.status !== "skipped"; }
function flexDone(s) { return !!s && FLEX_HOME_DONE.includes(s.status); }
// 前一天可能還在上一份計畫裡，所以每一份都找；休息紀錄優先用同一份計畫的
function anyDay(ds) { for (const p of [tr.program, ...endedPrograms()]) { const d = trainingDay(p, tr.overrides, ds, tr.picks); if (d) return d; } return null; }
function anySession(ds) { return tr.sessions.find(s => String(s.date) === ds) || null; }

// ---- 今日：標題、大項 ----
function flexDayPhase(day) {
  const cap = day.templateId ? `・自覺強度最多 ${TRAINING_FLEX_MENU[day.templateId].rpeCap}` : "";
  return `第 ${day.week} 週${day.testWeek ? "・測試週" : ""}${cap}`;
}
function flexDaySummary(day) {
  const parts = [];
  if (day.templateId) parts.push(`<div class="tr-plan-chip">${TRAINING_FLEX_LABEL[day.templateId]}</div>`);
  if (day.pickle) parts.push(`<div class="tr-plan-chip tr-chip-pickle">打球</div>`);
  if (!day.active) parts.push(`<div class="tr-plan-chip tr-chip-off">這天沒有安排，不算缺課</div>`);
  return parts.join("");
}
function renderFlexPick(day, saved) {
  const card = $t("trFlexPickCard"), ds = day.date, lock = flexDayLock({ date: ds, day, session: saved, today: todayStr() });
  if (lock.cat && lock.ball) { card.classList.add("hidden"); return; }
  card.classList.remove("hidden");
  const y = trDateAdd(ds, -1), hint = flexDayHints(day.templateId || "LEG", anyDay(y), anySession(y));
  const cats = Object.entries(TRAINING_FLEX_LABEL).map(([k, t]) => `<button type="button" class="tr-choice${day.templateId === k ? " on" : ""}" data-cat="${k}" aria-pressed="${day.templateId === k}" ${lock.cat ? "disabled" : ""}>${t}</button>`).join("");
  const body = `<div class="tr-fx-cats">${cats}</div>
    <div class="tr-choices tr-fx-ball">
      <button type="button" class="tr-choice${day.pickle ? " on" : ""}" data-ball="1" aria-pressed="${day.pickle}" ${lock.ball ? "disabled" : ""}>${day.pickle ? "✓ 有打球" : "＋ 有打球"}</button>
      ${day.templateId && !lock.cat ? `<button type="button" class="tr-choice" data-cat="">不練居家</button>` : ""}
    </div>
    ${hint.length ? `<ul class="tr-pw-warn">${hint.map(h => `<li>${escapeHtml(h)}</li>`).join("")}</ul>` : ""}
    <button type="button" class="tr-link" data-plan-week="1">排一整週</button>`;
  card.innerHTML = day.active
    ? `<details class="tr-fx-change"><summary>改這天的安排</summary>${body}</details>${hint.length && day.templateId ? `<ul class="tr-pw-warn">${hint.map(h => `<li>${escapeHtml(h)}</li>`).join("")}</ul>` : ""}`
    : `<h2>這天要練什麼？</h2>${body}`;
}
$t("trFlexPickCard").addEventListener("click", async e => {
  if (e.target.closest("[data-plan-week]")) { tr.tab = "week"; history.replaceState(null, "", "#week"); render(); window.scrollTo(0, 0); return; }
  const b = e.target.closest("[data-cat], [data-ball]");
  if (!b || b.disabled) return;
  const ds = tr.date, day = dayOn(ds);
  const category = b.dataset.ball ? day.templateId : b.dataset.cat, pickle = b.dataset.ball ? !day.pickle : day.pickle;
  if (category === day.templateId && pickle === day.pickle) return;
  if (category !== day.templateId && (flexHasDraw(ds) || tr.actual[ds]) && !(await showConfirm("這天已經抽好動作，改大項會作廢。確定要改嗎？"))) return;
  await withRowLock($t("trFlexPickCard"), async () => {
    try {
      const data = await trWrite("setTrainingPicks", { programId: tr.program.id, items: JSON.stringify([{ date: ds, category, pickle }]) });
      if (category !== day.templateId) { dropActual(ds); clearFlexDay(ds); }
      applyTraining(data);
    } catch (err) { showToast("沒改成：" + err.message, { error: true }); }
  });
  render();
});
function flexHasDraw(ds) { const p = pickOn(ds); return !!(p && p.planJson); }

// ---- 評估：增量與方案 ----
function flexIncrease(day) {
  return canIncrease({ input: readinessInput(day.date), date: day.date, day, yesterday: anyDay(trDateAdd(day.date, -1)), sessions: tr.sessions });
}
// 做完的紀錄：菜單已經固定，修改時不能換方案
function flexLockedChoice(ds) { const s = sessionOn(ds); return flexDone(s) ? s.choice || "normal" : ""; }

// ---- 菜單：抽動作 ----
// 回傳 { plan, draw, stale }：plan 是可以照做的菜單；stale＝抽過但狀況變了，要重抽
function flexPlanState(day, choice) {
  const ds = day.date, s = sessionOn(ds);
  if (flexDone(s)) { const p = parseJson(s.plannedJson); return { plan: p && Array.isArray(p.items) ? { ...p, items: p.items.filter(i => EXERCISES[i.id]) } : null, draw: null, stale: false }; }
  const pick = pickOn(ds), draw = tr.localDraw[ds] || parseJson(pick && pick.planJson);
  if (!draw) return { plan: null, draw: null, stale: false };
  if (!flexDrawFits(draw, { category: day.templateId, choice, pain: readyState(ds).pain })) return { plan: null, draw, stale: true };
  return { plan: buildFlexPlan(draw, flexHistory(tr.sessions, ds, day.templateId)), draw, stale: false };
}
function renderFlexPlan(day, isFuture, saved) {
  const card = $t("trPlanCard"), choice = currentChoice(day, saved), ds = day.date;
  tr.playPlan = null;
  $t("trStartPlayer").classList.add("hidden");
  $t("trPlanHint").classList.add("hidden");
  $t("trConcept").innerHTML = ""; $t("trPlan").innerHTML = "";
  if (!day.templateId || ["rest", "stop"].includes(choice)) { card.classList.add("hidden"); return; }
  const menu = TRAINING_FLEX_MENU[day.templateId], name = TRAINING_FLEX_LABEL[day.templateId];
  const canRecord = !tr.viewId && !isFuture && (!saved || tr.editing);
  const { plan, stale } = isFuture ? { plan: null, stale: false } : flexPlanState(day, choice);
  if (!plan && !isFuture && !canRecord) { card.classList.add("hidden"); return; }
  card.classList.remove("hidden");
  $t("trPlanTitle").textContent = plan ? `${name}・${FLEX_CHOICE_LABEL[choice] || ""}` : name;
  if (!plan) {
    const mains = flexMains(tr.mains, tr.program.id, day.block, day.templateId);
    $t("trPlanMeta").textContent = isFuture ? "當天填完身體狀況再抽動作。" : stale ? "身體狀況或方案改了，之前抽的不適用，要重新抽。" : "填好上面的身體狀況，再抽今天的動作。";
    $t("trFlexDraw").innerHTML = `${mains.length ? `<p class="tr-info-line">固定主項：${mains.map(id => escapeHtml(EXERCISES[id].nameZh)).join("、")}</p>` : ""}
      ${canRecord ? `<button type="button" class="add-primary tr-start" data-draw="1">${stale ? "重新抽動作" : "抽今天的動作"}</button>` : ""}`;
    return;
  }
  const how = { station: `每個動作 ${plan.stationSec} 秒，做 ${plan.rounds} 輪`, circuit: `每個動作 1 分鐘，做 ${plan.rounds} 輪`, interval: "每個動作 3 分鐘，做做停停", hold: "每個動作 3 分鐘" }[menu.format];
  $t("trPlanMeta").textContent = `約 ${Math.round(planSeconds(plan) / 60)} 分鐘・${how}・自覺強度最多 ${menu.rpeCap}${day.templateId === "CARDIO" ? "，要能說話" : ""}`;
  const started = !!tr.actual[ds] || flexDone(sessionOn(ds));
  $t("trPlan").innerHTML = planItemsHtml(plan, { flex: true, swap: canRecord && !started && plan.items.filter(i => i.part === "main").length > 1 });
  $t("trStartPlayer").classList.toggle("hidden", !canRecord);
  tr.playPlan = canRecord ? plan : null;
}
// 存抽到的動作：一般存進 TrainingPicks（換裝置也一樣）；這天已有休息紀錄時後端不收，先留在這台，存紀錄時一起存
// onSaved：存成功才清掉舊菜單的結果；失敗時原本勾的都還在
async function saveFlexDraw(ds, draw, btn, onSaved) {
  await withRowLock(btn.closest(".tr-ex") || btn, async () => {
    try {
      if (flexRecorded(sessionOn(ds))) tr.localDraw[ds] = draw;
      else applyTraining(await trWrite("saveTrainingDraw", { programId: tr.program.id, date: ds, category: draw.category, planJson: JSON.stringify(draw) }));
      onSaved();
    } catch (err) { showToast("沒存成：" + err.message, { error: true }); }
  }, ["trPlan", "trChoices", "trReadyForm", "trStartPlayer", "trRecordForm", "trFlexPickCard"].map($t)); // 等回應時不能用舊菜單開始或存檔
  if (tr.date !== ds || tr.tab !== "day") return;
  const day = dayOn(ds);
  if (!day || !day.templateId) { render(); return; }
  renderPlan(day, false, sessionOn(ds));
  renderRecordForm(day, sessionOn(ds), true);
}
$t("trPlanCard").addEventListener("click", async e => {
  const drawBtn = e.target.closest("[data-draw]"), swapBtn = e.target.closest("[data-swap]");
  if (!drawBtn && !swapBtn) return;
  const ds = tr.date, day = dayOn(ds), r = readyState(ds);
  if (drawBtn) {
    if (tr.actual[ds] && !(await showConfirm("逐步模式做的結果還沒存，重新抽會清掉。確定嗎？"))) return;
    const draw = drawFlex({ category: day.templateId, choice: r.choice || "normal", date: ds, pain: r.pain, sessions: tr.sessions, mains: flexMains(tr.mains, tr.program.id, day.block, day.templateId) });
    if (draw) await saveFlexDraw(ds, draw, drawBtn, () => { dropActual(ds); delete tr.marks[ds]; });
    return;
  }
  const st = flexPlanState(day, r.choice || "normal");
  if (!st.plan || !st.draw) return;
  const next = swapFlex(st.draw, swapBtn.dataset.swap, { date: ds, pain: r.pain, sessions: tr.sessions });
  if (!next) { showToast("沒有其他適合的動作可以換"); return; }
  await saveFlexDraw(ds, next, swapBtn, () => { if (tr.marks[ds]) delete tr.marks[ds][swapBtn.dataset.swap]; });
});

// ---- 記錄：逐項勾穩不穩（逐步模式的結果也在這裡補或改）----
function flexMarks(ds) {
  if (tr.actual[ds]) return tr.actual[ds].items;
  if (!tr.marks[ds]) { const a = tr.editing && parseJson(sessionOn(ds)?.actualJson); tr.marks[ds] = JSON.parse(JSON.stringify((a && a.items) || {})); }
  return tr.marks[ds];
}
function renderFlexMarks(day) {
  const box = $t("trFlexMarks");
  const plan = day && day.flex && day.templateId && ["completed", "reduced"].includes($t("trStatus").value) ? flexPlanState(day, currentChoice(day, null)).plan : null;
  box.classList.toggle("hidden", !plan);
  if (!plan) { box.innerHTML = ""; return; }
  const m = flexMarks(day.date);
  box.innerHTML = `<div class="tr-sub">每個動作穩不穩（選填，會影響下次抽到什麼）</div>` + plan.items.filter(i => i.part === "main").map(i => {
    const v = m[i.id] || {}, on = k => (k === "skip" ? !!v.skipped : !v.skipped && v.quality === k);
    return `<div class="tr-fx-mark"><span>${escapeHtml(EXERCISES[i.id].nameZh)}</span><span class="tr-fx-q" role="group" aria-label="${escapeHtml(EXERCISES[i.id].nameZh)}">${[...Object.entries(TRAINING_QUALITY_LABEL), ["skip", "沒做"]].map(([k, t]) =>
      `<button type="button" class="tr-choice${on(k) ? " on" : ""}" data-mark="${i.id}|${k}" aria-pressed="${on(k)}">${t}</button>`).join("")}</span></div>`;
  }).join("");
}
$t("trFlexMarks").addEventListener("click", e => {
  const b = e.target.closest("[data-mark]");
  if (!b) return;
  const [id, k] = b.dataset.mark.split("|"), m = flexMarks(tr.date), v = m[id] || {};
  if (k === "skip") m[id] = { quality: "", skipped: !v.skipped };
  else m[id] = { quality: !v.skipped && v.quality === k ? "" : k, skipped: false };
  renderFlexMarks(dayOn(tr.date));
});
// 存進 actualJson：逐步模式的結果，或自己勾的；修改紀錄時保留原本的時間。沒做（休息、略過）就不存。
function flexActualJson(ds, status) {
  if (!["completed", "reduced"].includes(status)) return "";
  if (tr.actual[ds]) return JSON.stringify(tr.actual[ds]);
  const items = Object.fromEntries(Object.entries(flexMarks(ds)).filter(([, v]) => v.quality || v.skipped));
  const old = parseJson(sessionOn(ds)?.actualJson);
  return Object.keys(items).length || old ? JSON.stringify({ startedAt: "", endedAt: "", activeSec: 0, ...(old || {}), items }) : "";
}
function flexSavedItems(s) {
  const plan = flexDone(s) ? parseJson(s.plannedJson) : null, m = (parseJson(s.actualJson) || {}).items || {};
  const items = ((plan && plan.items) || []).filter(i => i.part === "main" && EXERCISES[i.id]);
  return items.length ? `<ul class="tr-fx-saved">${items.map(i => { const v = m[i.id] || {}; return `<li>${escapeHtml(EXERCISES[i.id].nameZh)}<span>${v.skipped ? "沒做" : TRAINING_QUALITY_LABEL[v.quality] || "—"}</span></li>`; }).join("")}</ul>` : "";
}

// ====== 週曆：排一週、過去幾週 ======
function flexWeekDates(offset) {
  const t = todayStr(), start = String(tr.program.startDate), base = t < start ? start : t;
  return pickleWeekDates(tr.program, trDateAdd(base, offset * 7));
}
function flexWeekRows(dates) {
  return dates.map(d => { const day = dayOn(d), e = tr.fw.edits[d]; return { date: d, day, category: e ? e.category : day.templateId, pickle: e ? e.pickle : day.pickle }; });
}
function flexWeekChanges(rows) { return rows.filter(r => r.category !== r.day.templateId || r.pickle !== r.day.pickle); }
function renderFlexWeek() {
  renderFlexPlanner();
  renderFlexHistory();
}
function renderFlexPlanner() {
  const card = $t("trFlexWeekCard"), t = todayStr();
  if (tr.fw.offset === null) tr.fw.offset = trWeekday(t) === 0 ? 1 : 0; // 週日預設排下週
  let dates = tr.viewId ? [] : flexWeekDates(tr.fw.offset);
  if (!dates.length && tr.fw.offset === 1 && !tr.viewId) { tr.fw.offset = 0; dates = flexWeekDates(0); }
  card.classList.toggle("hidden", !dates.length);
  if (!dates.length) return;
  const rows = flexWeekRows(dates), prev = dayOn(trDateAdd(dates[0], -1)), changes = flexWeekChanges(rows);
  const hints = flexWeekHints(rows, prev && { date: prev.date, category: prev.templateId, pickle: prev.pickle });
  const next = flexWeekDates(1).length;
  const opts = v => [["", "—"], ...Object.entries(TRAINING_FLEX_LABEL)].map(([k, x]) => `<option value="${k}"${k === v ? " selected" : ""}>${x}</option>`).join("");
  card.innerHTML = `<h2>排一週</h2>
    <div class="seg-switch seg-small" role="group" aria-label="要排哪一週">${[[0, "這週"], [1, "下週"]].map(([o, x]) => `<button type="button" class="seg-btn${tr.fw.offset === o ? " on" : ""}" data-fw-off="${o}" aria-pressed="${tr.fw.offset === o}" ${o && !next ? "disabled" : ""}>${x}</button>`).join("")}</div>
    <form id="trFlexWeekForm" class="tr-fx-week">
      ${rows.map(r => {
        const lock = flexDayLock({ date: r.date, day: r.day, session: sessionOn(r.date), today: t }), why = lock.cat && lock.ball ? lock.cat : "";
        return `<div class="tr-fx-row${r.date === t ? " today" : ""}"><span class="tr-fx-date">${fmtDay(r.date)}</span>
          <select data-fw-cat="${r.date}" aria-label="${fmtDay(r.date)} 的大項" ${lock.cat ? "disabled" : ""}>${opts(r.category)}</select>
          <label class="tr-check"><input type="checkbox" data-fw-ball="${r.date}" ${r.pickle ? "checked" : ""} ${lock.ball ? "disabled" : ""}> 打球</label>${why ? `<span class="tr-fx-why">${why}</span>` : ""}</div>`;
      }).join("")}
      ${hints.length ? `<ul class="tr-pw-warn">${hints.map(h => `<li>${escapeHtml(h)}</li>`).join("")}</ul>` : ""}
      <p class="tr-info-line">「—」＝沒有安排，不算缺課；排了沒做會中斷連續。</p>
      <p id="trFlexWeekMsg" class="import-msg" role="status">${changes.length ? "還沒儲存" : ""}</p>
      <div class="dialog-actions modal-actions"><span class="spacer"></span><button type="submit" ${changes.length ? "" : "disabled"}>儲存這週</button></div>
    </form>`;
}
$t("trFlexWeekCard").addEventListener("click", async e => {
  const b = e.target.closest("[data-fw-off]");
  if (!b || b.disabled || Number(b.dataset.fwOff) === tr.fw.offset) return;
  if (flexWeekChanges(flexWeekRows(flexWeekDates(tr.fw.offset))).length && !(await showConfirm("這週的安排還沒儲存，要放棄嗎？"))) return;
  tr.fw.offset = Number(b.dataset.fwOff); tr.fw.edits = {};
  renderFlexPlanner();
});
$t("trFlexWeekCard").addEventListener("change", e => {
  const d = e.target.dataset.fwCat || e.target.dataset.fwBall;
  if (!d) return;
  const isCat = !!e.target.dataset.fwCat, day = dayOn(d), cur = tr.fw.edits[d] || { category: day.templateId, pickle: day.pickle };
  tr.fw.edits[d] = isCat ? { ...cur, category: e.target.value } : { ...cur, pickle: e.target.checked };
  renderFlexPlanner();
  $t("trFlexWeekCard").querySelector(`[data-fw-${isCat ? "cat" : "ball"}="${d}"]`).focus({ preventScroll: true }); // 重畫後留在同一格
});
$t("trFlexWeekCard").addEventListener("submit", async e => {
  e.preventDefault();
  const form = e.target, changes = flexWeekChanges(flexWeekRows(flexWeekDates(tr.fw.offset)));
  if (!changes.length) return;
  const drawn = changes.filter(c => c.category !== c.day.templateId && flexHasDraw(c.date));
  if (drawn.length && !(await showConfirm(`${drawn.map(c => fmtDay(c.date)).join("、")} 已經抽好動作，改大項會作廢。確定要改嗎？`))) return;
  setFormBusy(form, true);
  try {
    const data = await trWrite("setTrainingPicks", { programId: tr.program.id, items: JSON.stringify(changes.map(c => ({ date: c.date, category: c.category, pickle: c.pickle }))) });
    changes.filter(c => c.category !== c.day.templateId).forEach(c => { dropActual(c.date); clearFlexDay(c.date); });
    applyTraining(data);
    render();
    showToast("這週排好了");
  } catch (err) {
    setFormBusy(form, false);
    $t("trFlexWeekMsg").textContent = "沒存成：" + err.message;
  }
});

function flexCell(ds) {
  const day = dayOn(ds), s = sessionOn(ds), names = [day.templateId && FLEX_SHORT[day.templateId], day.pickle && "球"].filter(Boolean);
  const mark = s ? { completed: s.choice === "increased" ? "↑" : "✓", reduced: "↓", rest: "休", skipped: "略", stopped: "停", pickleball: "✓" }[s.status] || "" : day.active && ds < todayStr() ? "✕" : "";
  const cls = s ? { completed: "ok", pickleball: "ok", reduced: "reduced", rest: "rest", skipped: "skip", stopped: "stop" }[s.status] || "none" : !day.active ? "off" : ds > todayStr() ? "future" : "none";
  return { names, mark, cls };
}
function renderFlexHistory() {
  $t("trFlexHistCard").classList.remove("hidden");
  const t = todayStr(), start = String(tr.program.startDate), cur = dayOn(t);
  const lastRec = tr.sessions.filter(s => s.programId === tr.program.id).reduce((m, s) => (String(s.date) > m ? String(s.date) : m), "");
  const lastWeek = tr.viewId ? (lastRec ? dayOn(lastRec).week : 1) : cur ? cur.week : t < start ? 0 : Number(tr.program.weeks);
  if (!lastWeek) { $t("trFlexHist").innerHTML = `<p class="tr-info-line">${fmtDay(start)} 開始。</p>`; return; }
  const head = `<div class="tr-grid-row tr-grid-head"><span></span>${Array.from({ length: 7 }, (_, i) => `<span>${WEEKDAY_ZH[trWeekday(trDateAdd(start, i))]}</span>`).join("")}</div>`;
  const row = w => {
    const dates = Array.from({ length: 7 }, (_, i) => trDateAdd(start, (w - 1) * 7 + i));
    return `<div class="tr-grid-row"><span class="tr-grid-w">W${w}</span>${dates.map(ds => {
      const c = flexCell(ds);
      return `<button type="button" class="tr-cell tr-c-${c.cls}${ds === t ? " tr-c-today" : ""}" data-day="${ds}" aria-label="${fmtDay(ds)} ${c.names.join("＋") || "沒有安排"} ${c.mark}">
        <span class="tr-c-date">${Number(ds.slice(5, 7))}/${Number(ds.slice(8, 10))}</span>${c.names.map(n => `<span class="tr-c-l">${n}</span>`).join("")}<span class="tr-c-m">${c.mark}</span></button>`;
    }).join("")}</div>`;
  };
  const weeks = Array.from({ length: lastWeek }, (_, i) => lastWeek - i), more = weeks.slice(8);
  const thisWeek = Array.from({ length: 7 }, (_, i) => trDateAdd(start, (lastWeek - 1) * 7 + i)).map(sessionOn);
  const sum = tr.viewId ? "" : `<p class="tr-info-line">這週居家做了 ${thisWeek.filter(flexDone).length} 次（目標 ${FLEX_RULES.weeklyHomeTarget} 次）・打球 ${thisWeek.filter(s => s && parseJson(s.pickleJson)?.minutes).length} 次</p>`;
  $t("trFlexHist").innerHTML = `${sum}<div class="tr-grid">${head}${weeks.slice(0, 8).map(row).join("")}</div>${more.length ? `<details class="tr-pg-more"><summary>更早的 ${more.length} 週</summary><div class="tr-grid">${head}${more.map(row).join("")}</div></details>` : ""}`;
}
$t("trFlexHist").addEventListener("click", e => {
  const b = e.target.closest("[data-day]");
  if (!b) return;
  tr.date = b.dataset.day; tr.tab = "day"; tr.editing = false;
  history.replaceState(null, "", `#day=${tr.date}`);
  render();
  window.scrollTo(0, 0);
});
