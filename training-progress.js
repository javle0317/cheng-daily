// ====== 訓練：進階建議（純函式，只在訓練頁載入；在 training-library.js、training-logic.js、training-stats.js 之後）======
// 只「建議」：按「確認」才記進 ProgressionLog，也不會自動改劑量。不是醫療建議或運動安全許可。
//
// 規則（回歸檢查逐條驗證）：
// - 完成率高不能單獨觸發進階：要同時「居家完成率 ≥ 80%、該動作最近 2 次逐步模式（含上週）都是『穩』、RPE 沒超過當週上限、
//   足底疼痛都 < 3、起床第一步沒有比平常痛、隔日恢復沒問題、不是第 1 週（建立基準）、W4 週要先有 W4 測試、W4 沒有多項比 W1 退步」才可能 Progress。
// - 一次只調一個變因：整週最多一個動作是 Progress（其餘符合條件的也維持，並說明）；而且只取該動作 progression 文字的第一步；
//   只要有動作需要降階（Regress），整週不進階。
// - 疼痛 ≥ 5、或有警訊／停止 → Rest；隔日恢復差 ≥ 2 次、或晨起連續 3 天比平常痛 → Recovery；第 8 週一律 Regress（降量驗收，除非更保守的 Rest）。
// - 資料不足（這週居家完成記錄少於 2 次）→ 全部 Maintain。

const PG_HOME_DONE = ["completed", "reduced", "recovery"];
const PG_MIN_RATE = 0.8; // 居家完成率門檻（完成＝「完成」，不含降量／恢復）
const PG_MIN_SAMPLES = 2; // 動作逐步模式至少要有幾次紀錄
const PROGRESSION_STATE_LABEL = { Progress: "可以進階", Maintain: "維持", Regress: "先降階", Recovery: "多留恢復", Rest: "先休息" };

// 進階文字只取「下一步」：先切「；」，再切「，再／，然後」；「A → B → C」這種一串的只取「A → B」
function pgFirstStep(text) {
  let t = String(text || "").split("；")[0].trim();
  t = t.split(/，(?:再|然後)/)[0].trim();
  if (t.includes("→")) { const p = t.split("→").map(x => x.trim()).filter(Boolean); t = p.length > 1 ? `${p[0]} → ${p[1]}` : p[0]; }
  return t.replace(/。$/, "");
}

// 身體訊號（第一期、新制共用）。all＝這份計畫的全部紀錄；dates＝這週 7 天
function pgBodySignals(all, dates) {
  const byDate = {}, byDateAll = {};
  all.forEach(s => { byDateAll[String(s.date)] = s; if (s.status !== "skipped") byDate[String(s.date)] = s; });
  const wk = dates.map(d => byDate[d]).filter(Boolean);
  const wkAll = dates.map(d => byDateAll[d]).filter(Boolean); // 含「略過」：沒做訓練，但那天記的疼痛、晨起變化仍是身體訊號
  const painVals = wkAll.flatMap(s => [trNum(s.painMorning), trNum(s.painBefore), trNum(s.painAfter)]).filter(v => v !== null);
  // 隔日恢復：前一天有練（居家完成或有打球），隔天的評估是休息／停止、非常累、或起床第一步比平常痛
  const poorNext = s => {
    const pk = trParseJson(s.pickleJson), n = byDateAll[trDateAdd(String(s.date), 1)];
    return !!((PG_HOME_DONE.includes(s.status) || (pk && trNum(pk.minutes) > 0)) && n && (["REST", "STOP"].includes(n.suggestion) || n.fatigue === "exhausted" || n.morningChange === "worse"));
  };
  let worseStreak = 0;
  if (typeof morningWorseStreak === "function") dates.forEach(d => { worseStreak = Math.max(worseStreak, morningWorseStreak(all, d)); });
  return { byDate, wk, wkAll, painMax: painVals.length ? Math.max(...painVals) : null, morningWorse: wkAll.filter(s => s.morningChange === "worse").length,
    stopped: wk.filter(s => s.status === "stopped" || String(s.warnings || "").trim() !== "").length, poorNext, poorRecovery: wk.filter(poorNext).length, worseStreak };
}
// 安全優先的整週狀態：{ state: "Rest"｜"Recovery"｜"", reasons }
function pgWeekState({ stopped, painMax, poorRecovery, worseStreak }) {
  if (stopped) return { state: "Rest", reasons: [`有 ${stopped} 天出現警訊或停止訓練：先休息，持續不適請就醫評估`] };
  if (painMax !== null && painMax >= 5) return { state: "Rest", reasons: [`足底疼痛最高 ${painMax}／10（≥ 5，同每日評估的休息門檻）`] };
  const reasons = [];
  if (poorRecovery >= 2) reasons.push(`隔天恢復不好 ${poorRecovery} 次（休息／停止、非常累或起床第一步比平常痛）`);
  if (worseStreak >= 3) reasons.push(`起床第一步連續 ${worseStreak} 天比平常痛`);
  return { state: reasons.length ? "Recovery" : "", reasons };
}

// input: { program, overrides, sessions, tests, progressions（已確認的，選填）, week(1 起算), today }
// 回傳 { week, cap, state, stats, blockers[], items:[{ scope:"template"|"exercise", targetId, state, reasons[], change }] }
function suggestProgression(input) {
  const { program, overrides, sessions, tests, week } = input;
  const today = input.today;
  const weeks = Number(program.weeks) || 8;
  const phase = TRAINING_PHASES[week - 1] || null;
  const cap = phase ? phase.rpeCap : null;
  const start = trDateAdd(String(program.startDate), (week - 1) * 7);
  const dates = Array.from({ length: 7 }, (_, i) => trDateAdd(start, i));
  const all = (sessions || []).filter(s => s.programId === program.id);
  const mine = all.filter(s => s.status !== "skipped");
  const { byDate, wk, wkAll, painMax, morningWorse, stopped, poorRecovery, worseStreak } = pgBodySignals(all, dates);
  const days = dates.map(d => trainingDay(program, overrides, d)).filter(Boolean);

  // ---- 數字 ----
  const scheduled = days.filter(d => d.templateId && d.date <= today);
  const excused = scheduled.filter(d => byDate[d.date] && ["rest", "stopped"].includes(byDate[d.date].status)).length;
  const full = scheduled.filter(d => byDate[d.date] && byDate[d.date].status === "completed").length;
  const effective = scheduled.length - excused;
  const rate = effective > 0 ? full / effective : null;
  const homeDone = wk.filter(s => PG_HOME_DONE.includes(s.status)).length;
  const rpeOver = wk.filter(s => TR_STRENGTH_DAYS.includes(s.templateId) && cap !== null && trNum(s.rpe) !== null && trNum(s.rpe) > cap).length;
  const strengthDone = wk.filter(s => TR_STRENGTH_DAYS.includes(s.templateId) && PG_HOME_DONE.includes(s.status));
  const rpeMissing = strengthDone.length > 0 && strengthDone.every(s => trNum(s.rpe) === null);
  // W1／W4 測試
  const tv = (w, key, side) => {
    const r = (tests || []).find(x => x.programId === program.id && Number(x.weekIndex) === w && x.testKey === key && String(x.side || "") === side);
    return r && r.value !== "" && r.value != null ? Number(r.value) : null;
  };
  const testKeys = PERFORMANCE_TESTS.flatMap(t => t.perSide ? [[t.key, "L"], [t.key, "R"]] : [[t.key, ""]]);
  const w4Recorded = testKeys.some(([k, s]) => tv(4, k, s) !== null);
  const testDrops = testKeys.filter(([k, s]) => tv(1, k, s) !== null && tv(4, k, s) !== null && tv(4, k, s) < tv(1, k, s)).length;

  const stats = { scheduled: scheduled.length, full, excused, rate, homeDone, painMax, morningWorse, rpeOver, stopped, poorRecovery, testDrops, cap };
  const out = { week, cap, state: "Maintain", stats, blockers: [], items: [] };

  // ---- 整週的狀態（安全優先）----
  let { state: weekState, reasons: weekReasons } = pgWeekState({ stopped, painMax, poorRecovery, worseStreak });
  if (!weekState && week >= weeks) { weekState = "Regress"; weekReasons = [`第 ${week} 週是驗收週（${phase ? phase.theme : "最後一週"}）：降低阻力與量，不進階`]; }

  // ---- 不能進階的條件（任何一項成立就不 Progress）----
  const blockers = [];
  if (week <= 1) blockers.push("第 1 週是建立基準，先不進階");
  if (rate === null) blockers.push("這週還沒有該做的居家菜單紀錄");
  else if (rate < PG_MIN_RATE) blockers.push(`居家完成率 ${Math.round(rate * 100)}%（要 ≥ ${PG_MIN_RATE * 100}%）`);
  if (rpeOver) blockers.push(`有 ${rpeOver} 次居家肌力日 RPE 超過當週上限 ${cap}`);
  if (painMax !== null && painMax >= 3) blockers.push(`足底疼痛最高 ${painMax}／10（≥ 3）`);
  if (painMax === null && wkAll.length) blockers.push("這週沒有記足底疼痛（沒記錄不能當成沒痛）");
  if (rpeMissing) blockers.push("這週的肌力日（A／B／D）都沒記 RPE，無法確認沒有超過上限");
  if (morningWorse) blockers.push(`起床第一步比平常痛 ${morningWorse} 天`);
  if (poorRecovery) blockers.push(`隔天恢復不好 ${poorRecovery} 次`);
  if (week === 4 && !w4Recorded) blockers.push("W4 成果測試還沒記錄，先測完再決定");
  if (testDrops >= 2 && week >= 4) blockers.push(`W4 測試有 ${testDrops} 項比 W1 低`);
  out.blockers = blockers;
  const enough = homeDone >= 2;

  // ---- 各動作（逐步模式的「穩不穩」）----
  // 一個動作一週通常只做一次，所以看「這週＋上週」依日期排的最近幾次；如果之前某週已經確認過這個動作 Progress，
  // 就只看確認之後的週（新的做法要再穩定 2 次才會建議下一次）。這週沒有該動作的紀錄就不列。
  const weekOfDate = d => Math.floor(trDaysBetween(String(program.startDate), d) / 7) + 1;
  const samples = {};
  mine.filter(s => PG_HOME_DONE.includes(s.status) && weekOfDate(String(s.date)) >= Math.max(1, week - 1) && weekOfDate(String(s.date)) <= week)
    .sort((x, y) => String(x.date).localeCompare(String(y.date)))
    .forEach(s => {
      const a = trParseJson(s.actualJson);
      if (!a || !a.items) return;
      Object.entries(a.items).forEach(([id, v]) => {
        if (!EXERCISES[id]) return;
        (samples[id] = samples[id] || []).push({ week: weekOfDate(String(s.date)), q: v.skipped ? "skipped" : v.quality });
      });
    });
  const lastProg = id => Math.max(0, ...(input.progressions || []).filter(r => r.programId === program.id && r.scope === "exercise" && r.targetId === id && r.state === "Progress" && Number(r.weekIndex) < week).map(r => Number(r.weekIndex)));
  const ex = {};
  Object.keys(samples).forEach(id => {
    const lp = lastProg(id), arr = samples[id].filter(x => x.week > lp);
    if (arr.some(x => x.week === week)) ex[id] = arr;
  });
  // 動作庫的順序，決定「這週只調哪一項」；沒有進階也沒有降階步驟的動作（例如 C2～C5、E 的活動度）沒有可調的東西，不列
  const exOrder = Object.keys(EXERCISES).filter(id => ex[id] && (EXERCISES[id].progression || EXERCISES[id].regression));
  const regressIds = [];
  const cand = [];
  const exItems = {};
  exOrder.forEach(id => {
    const e = EXERCISES[id], arr = ex[id], nonSkip = arr.filter(x => x.q !== "skipped"), last2 = nonSkip.slice(-2);
    const item = { scope: "exercise", targetId: id, state: "Maintain", reasons: [], change: "" };
    exItems[id] = item;
    if (last2.length === 2 && last2.every(x => x.q === "unstable")) { item.state = "Regress"; item.reasons.push("最近 2 次逐步模式都「不穩」"); item.change = e.regression || "降低難度（減少次數、阻力或幅度）"; regressIds.push(id); }
    else if (arr.some(x => x.week === week && x.q === "skipped")) item.reasons.push("這週跳過了這個動作，先把它做完");
    else if (nonSkip.length && nonSkip[nonSkip.length - 1].q === "unstable") item.reasons.push("最近一次不穩，先維持");
    else if (nonSkip.length < PG_MIN_SAMPLES) item.reasons.push(`逐步模式只記到 ${nonSkip.length} 次（含上週，至少 ${PG_MIN_SAMPLES} 次）`);
    else if (last2.every(x => x.q === "stable")) {
      if (e.progression) cand.push(id); else item.reasons.push("最近 2 次都穩，但這個動作沒有進階步驟");
    } else item.reasons.push("最近 2 次要全部「穩」才進階");
  });

  const canProgress = !weekState && enough && !blockers.length && !regressIds.length;
  let chosen = "";
  cand.forEach(id => {
    const item = exItems[id];
    if (!canProgress) {
      item.reasons.push(weekState ? "" : !enough ? "資料不足，這週不進階（見上方）" : regressIds.length ? `${regressIds.join("、")} 要先降階，這週不進階` : "整週不進階（原因見上方）");
      item.reasons = ["最近 2 次逐步模式都「穩」"].concat(item.reasons.filter(Boolean));
    } else if (!chosen) {
      chosen = id;
      item.state = "Progress";
      item.reasons.push("最近 2 次逐步模式都「穩」", `居家完成率 ${Math.round(rate * 100)}%、RPE 沒超過上限、足底疼痛 < 3、恢復正常`, "一次只調一個變因：這週只進階這一項");
      item.change = pgFirstStep(EXERCISES[id].progression);
    } else {
      item.reasons.push(`最近 2 次逐步模式都「穩」，但一次只調一個變因，這週先進階 ${chosen}`);
    }
  });

  // ---- 各菜單 ----
  const tmplIds = ["A", "B", "C", "D", "E"].filter(t => days.some(d => d.templateId === t) || wk.some(s => s.templateId === t));
  const tmplEx = id => (typeof templateExerciseIds === "function" && WORKOUT_TEMPLATES[id]) ? templateExerciseIds(WORKOUT_TEMPLATES[id]) : [];
  tmplIds.forEach(t => {
    const item = { scope: "template", targetId: t, state: "Maintain", reasons: [], change: "" };
    const done = wk.filter(s => s.templateId === t && PG_HOME_DONE.includes(s.status)).length;
    const mineEx = tmplEx(t);
    const rg = regressIds.filter(id => mineEx.includes(id));
    if (weekState) { item.state = weekState; item.reasons = weekReasons.slice(); }
    else if (!enough) item.reasons.push(`資料不足：這週居家完成記錄 ${homeDone} 次（至少 2 次），先維持`);
    else if (rg.length) { item.state = "Regress"; item.reasons.push(`${rg.join("、")} 逐步模式不穩，先降階`); }
    else if (chosen && mineEx.includes(chosen)) { item.state = "Progress"; item.reasons.push(`含 ${chosen} 可以進階（這週只調這一項）`); item.change = pgFirstStep(EXERCISES[chosen].progression); }
    else if (!done) item.reasons.push(`這週沒有 ${t} 的完成紀錄，維持`);
    else if (blockers.length) item.reasons.push("整週不進階（原因見上方）");
    else item.reasons.push("沒有動作符合進階條件（要最近 2 次逐步模式都「穩」），維持");
    if (item.state === "Regress" && !item.change) item.change = rg.length ? (EXERCISES[rg[0]].regression || "") : "降低阻力與量（次數約減半、阻力放輕）";
    if (item.state === "Recovery") item.change = "照原菜單但降量，必要時改做 E 或多休一天";
    if (item.state === "Rest") item.change = "先休息，不加量";
    out.items.push(item);
  });
  // 動作層：整週狀態是 Rest／Recovery／Regress 時，動作跟著整週，其他照上面各自判斷
  exOrder.forEach(id => {
    const item = exItems[id];
    if (weekState) { item.state = weekState; item.reasons = weekReasons.slice(); item.change = weekState === "Rest" ? "先休息，不加量" : weekState === "Recovery" ? "降量、多留恢復" : (EXERCISES[id].regression || "降低阻力與量"); }
    out.items.push(item);
  });
  out.state = weekState || (chosen ? "Progress" : regressIds.length ? "Regress" : "Maintain");
  if (!weekState && !enough) out.state = "Maintain";
  return out;
}

// ---- 已確認的建議（ProgressionLog）----
function progressionConfirmed(progressions, programId, week, scope, targetId) {
  return (progressions || []).find(r => r.programId === programId && Number(r.weekIndex) === week && r.scope === scope && r.targetId === targetId) || null;
}
// 菜單卡提示：這一期、比 week 更早的週裡，最近一次對這個對象的確認（沒有就是 null）
function progressionHint(progressions, programId, week, scope, targetId) {
  const rows = (progressions || []).filter(r => r.programId === programId && r.scope === scope && r.targetId === targetId && Number(r.weekIndex) < week);
  if (!rows.length) return null;
  rows.sort((a, b) => Number(b.weekIndex) - Number(a.weekIndex));
  return rows[0];
}
// 提示文字，例如「上週確認：A1 可以進階（先把下降拉到 4 秒）」；Maintain 不提示（沒有新資訊）
function progressionHintText(row, currentWeek) {
  if (!row || row.state === "Maintain" || !PROGRESSION_STATE_LABEL[row.state]) return "";
  const when = Number(row.weekIndex) === currentWeek - 1 ? "上週" : `W${row.weekIndex} `;
  const e = row.scope === "exercise" ? EXERCISES[row.targetId] : null;
  const detail = row.state === "Progress" && e && e.progression ? `（${pgFirstStep(e.progression)}）`
    : row.state === "Regress" && e && e.regression ? `（${e.regression}）` : "";
  const name = row.scope === "template" ? `${row.targetId} 菜單` : row.targetId;
  return `${when}確認：${name} ${PROGRESSION_STATE_LABEL[row.state]}${detail}`;
}

// ====== 新制（自選大項）的進階建議 ======
// 不看完成率（沒排不算缺課）。動作要 Progress，下面全部成立：
// - 最近 28 天內、上次確認進階之後，最近 2 次都「穩」；減量或做簡單版的那次不算，因為那不是原本的做法。
// - 那 2 次都有記 RPE 且沒超過大項上限、有記足底疼痛且 < 3、隔天沒有恢復不好的紀錄（隔天沒記不擋，但會提醒自己確認）；剛做完的今天先不判斷。
// - 做了沒勾穩不穩也算一次，不能跳過去用更早的「穩」。
// - 這週不是測試週、居家至少做 2 次、RPE 沒超過上限、足底有記且 < 3、起床沒有比平常痛、隔天恢復正常、最近一次測試沒有 2 項以上退步。
// - 這週沒有動作要先降階；整週最多一個動作進階，主項優先。
const PG_FLEX_DAYS = 28;
function suggestFlexProgression({ program, programs, sessions, tests, progressions, mains, week, today }) {
  const start = trDateAdd(String(program.startDate), (week - 1) * 7), dates = Array.from({ length: 7 }, (_, i) => trDateAdd(start, i)), end = dates[6];
  const all = (sessions || []).filter(s => s.programId === program.id);
  const sig = pgBodySignals(all, dates), { wk, wkAll, painMax } = sig;
  const capOf = s => (TRAINING_FLEX_MENU[s.templateId] ? TRAINING_FLEX_MENU[s.templateId].rpeCap : null);
  const isOver = s => capOf(s) !== null && trNum(s.rpe) !== null && trNum(s.rpe) > capOf(s);
  const home = wk.filter(s => PG_HOME_DONE.includes(s.status) && TRAINING_FLEX_MENU[s.templateId]);
  const rpeOver = home.filter(isOver).length, testWeek = (week - 1) % TRAINING_FLEX_BLOCK === 0;
  // 每項最近一次測試跟前一次比；漏測一次不會讓已知的退步消失
  const testDrops = trainingTestSeries(tests, programs || [program], program.id, end).filter(t => !t.retired).flatMap(t => t.series)
    .filter(s => s.prev && s.latest.programId === program.id && s.latest.value < s.prev.value).length;
  const { state: weekState, reasons: weekReasons } = pgWeekState(sig);

  const blockers = [];
  if (testWeek) blockers.push("這週是測試週，不進階");
  if (home.length < 2) blockers.push(`這週居家做了 ${home.length} 次（至少 2 次才看得出來）`);
  if (rpeOver) blockers.push(`有 ${rpeOver} 次居家 RPE 超過大項上限`);
  if (painMax !== null && painMax >= 3) blockers.push(`足底疼痛最高 ${painMax}／10（≥ 3）`);
  if (painMax === null && wkAll.length) blockers.push("這週沒有記足底疼痛（沒記錄不能當成沒痛）");
  if (sig.morningWorse) blockers.push(`起床第一步比平常痛 ${sig.morningWorse} 天`);
  if (sig.poorRecovery) blockers.push(`隔天恢復不好 ${sig.poorRecovery} 次`);
  if (testDrops >= 2) blockers.push(`最近一次成果測試有 ${testDrops} 項比前一次低`);

  // ---- 各動作：最近 28 天的「穩不穩」----
  const weekOf = d => Math.floor(trDaysBetween(String(program.startDate), d) / 7) + 1, from = trDateAdd(end, 1 - PG_FLEX_DAYS);
  const samples = {};
  all.filter(s => PG_HOME_DONE.includes(s.status) && String(s.date) >= from && String(s.date) <= end).sort((a, b) => String(a.date).localeCompare(String(b.date))).forEach(s => {
    const a = trParseJson(s.actualJson), plan = trParseJson(s.plannedJson), planned = Object.fromEntries(((plan && plan.items) || []).map(i => [i.id, i]));
    const pains = [trNum(s.painMorning), trNum(s.painBefore), trNum(s.painAfter)].filter(v => v !== null);
    const marks = (a && a.items) || {}, ids = new Set(((plan && plan.items) || []).filter(i => i.part === "main").map(i => i.id).concat(Object.keys(marks)));
    const nextKnown = all.some(n => String(n.date) === trDateAdd(String(s.date), 1));
    ids.forEach(id => {
      if (!EXERCISES[id]) return;
      const v = marks[id] || {}; // 做了沒勾穩不穩：q 是空的，照樣佔一次，不能跳過去用更早的「穩」
      const why = s.choice === "reduced" || s.status !== "completed" ? "減量" : planned[id] && planned[id].easy ? "簡單版" : trNum(s.rpe) === null ? "沒記 RPE" : isOver(s) ? "RPE 超過上限"
        : !pains.length ? "沒記足底疼痛" : Math.max(...pains) >= 3 ? "足底疼痛 3 以上" : sig.poorNext(s) ? "隔天恢復不好" : String(s.date) >= today ? "今天剛做完，明天再看" : "";
      (samples[id] = samples[id] || []).push({ week: weekOf(String(s.date)), q: v.skipped ? "skipped" : v.quality || "", why, nextKnown });
    });
  });
  const confirmedP = (progressions || []).filter(r => r.programId === program.id && r.scope === "exercise" && r.state === "Progress");
  const lastProg = id => Math.max(0, ...confirmedP.filter(r => r.targetId === id && Number(r.weekIndex) < week).map(r => Number(r.weekIndex)));
  const already = confirmedP.filter(r => Number(r.weekIndex) === week).map(r => r.targetId); // 這週已經確認過進階的，不再建議第二個
  const block = Math.floor((week - 1) / TRAINING_FLEX_BLOCK) + 1;
  const mainIds = new Set(Object.keys(TRAINING_FLEX_MENU).flatMap(c => flexMains(mains, program.id, block, c)));
  const order = Object.keys(EXERCISES).filter(id => (samples[id] || []).some(x => x.week === week && x.q && x.q !== "skipped") && (EXERCISES[id].progression || EXERCISES[id].regression))
    .sort((a, b) => (mainIds.has(b) ? 1 : 0) - (mainIds.has(a) ? 1 : 0));
  const name = id => EXERCISES[id].nameZh, exItems = {}, cand = [], regress = [];
  order.forEach(id => {
    const e = EXERCISES[id], arr = samples[id].filter(x => x.week > lastProg(id)), did = arr.filter(x => x.q !== "skipped"), last2 = did.slice(-2);
    const rated = did.filter(x => x.q), bad2 = rated.slice(-2); // 降階只看有勾的，沒勾不會讓「不穩」消失
    const it = exItems[id] = { scope: "exercise", targetId: id, state: "Maintain", reasons: [], change: "" };
    if (bad2.length === 2 && bad2.every(x => x.q === "unstable")) { it.state = "Regress"; it.reasons.push("最近 2 次都「不穩」"); it.change = e.regression || "降低難度（減少次數、阻力或幅度）"; regress.push(id); }
    else if (rated.length && rated[rated.length - 1].q === "unstable") it.reasons.push("最近一次不穩，先維持");
    else if (did.length < PG_MIN_SAMPLES) it.reasons.push(`最近 ${PG_FLEX_DAYS} 天記到 ${did.length} 次（至少 ${PG_MIN_SAMPLES} 次）`);
    else if (last2.some(x => !x.q)) it.reasons.push("最近 2 次裡有一次沒勾穩不穩，還不能判斷");
    else if (!last2.every(x => x.q === "stable")) it.reasons.push("最近 2 次要都「穩」才進階");
    else if (last2.some(x => x.why)) it.reasons.push(`最近 2 次都「穩」，但有一次不能算：${[...new Set(last2.map(x => x.why).filter(Boolean))].join("、")}`);
    else if (!e.progression) it.reasons.push("最近 2 次都「穩」，但這個動作沒有進階步驟");
    else cand.push(id);
  });
  let chosen = "";
  if (!weekState && !blockers.length && !regress.length) chosen = already.length ? cand.find(id => already.includes(id)) || "" : cand[0] || "";
  cand.forEach(id => {
    const it = exItems[id];
    if (id === chosen) {
      it.state = "Progress"; it.change = pgFirstStep(EXERCISES[id].progression);
      it.reasons.push("最近 2 次都「穩」，RPE 沒超過上限、足底疼痛 < 3、隔天沒有恢復不好的紀錄", "一次只調一個變因：這週只進階這一項");
      if (samples[id].filter(x => x.q !== "skipped").slice(-2).some(x => !x.nextKnown)) it.reasons.push("有一次隔天沒記錄：確認那天沒有比較痛再進階");
    } else it.reasons.push(`最近 2 次都「穩」，但${blockers.length || weekState ? "整週不進階（原因見上方）" : regress.length ? `${regress.map(name).join("、")}要先降階，這週不進階` : `一次只調一個，這週先進階${chosen ? name(chosen) : already.map(id2 => (EXERCISES[id2] ? name(id2) : id2)).join("、")}`}`);
  });

  // ---- 各大項 ----
  const inCat = c => new Set(wk.filter(s => s.templateId === c).flatMap(s => Object.keys((trParseJson(s.actualJson) || {}).items || {})));
  const items = Object.keys(TRAINING_FLEX_MENU).filter(c => wk.some(s => s.templateId === c)).map(c => {
    const it = { scope: "template", targetId: c, state: "Maintain", reasons: [], change: "" }, ids = inCat(c), rg = regress.filter(id => ids.has(id));
    if (weekState) { it.state = weekState; it.reasons = weekReasons.slice(); it.change = weekState === "Rest" ? "先休息，不加量" : "接下來選減量或伸展恢復，或多休一天"; }
    else if (rg.length) { it.state = "Regress"; it.reasons.push(`${rg.map(name).join("、")}不穩，先降階`); it.change = EXERCISES[rg[0]].regression || ""; }
    else if (chosen && ids.has(chosen)) { it.state = "Progress"; it.reasons.push(`${name(chosen)}可以進階（這週只調這一項）`); it.change = pgFirstStep(EXERCISES[chosen].progression); }
    else it.reasons.push(blockers.length ? "整週不進階（原因見上方）" : "沒有動作符合進階條件，維持");
    return it;
  });
  if (!weekState) items.push(...order.map(id => exItems[id])); // 整週要休息或恢復時，看大項就夠了
  return { week, cap: null, state: weekState || (chosen ? "Progress" : regress.length ? "Regress" : "Maintain"), testWeek,
    stats: { home: home.length, rpeOver, painMax, morningWorse: sig.morningWorse, stopped: sig.stopped, poorRecovery: sig.poorRecovery, testDrops }, blockers, items };
}
