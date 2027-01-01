// ====== 訓練新制：抽動作、增量條件、排程提醒（純函式，不碰畫面）======
// 在 training-library.js、training-logic.js 之後載入。亂數由呼叫端傳入（rng，預設 Math.random），回歸檢查才能重現。
// 門檻都集中在這裡；是我們自己估的保守值，不是醫療標準，用一段時間看紀錄再調。
const FLEX_RULES = {
  count: { normal: 5, reduced: 4, increased: 6 },
  unstableWeight: 3, staleWeight: 2, recentWeight: 0.5, staleDays: 14, // 抽選倍數
  heavyBallMinutes: 90, heavyBallRpe: 7, // 打球到這個程度，隔天不建議下肢與追球，也不能增量
  increaseGapDays: 7, // 幾天內最多增量一次
  weeklyHomeTarget: 4, weeklyBallMax: 2,
};
const FLEX_LEG_HEAVY = ["LEG", "CHASE"]; // 高足部負荷的大項
const FLEX_HOME_DONE = ["completed", "reduced", "recovery"];

function flexJson(s) { try { return s ? (typeof s === "string" ? JSON.parse(s) : s) : null; } catch (e) { return null; } }
function flexNum(v) { return v === "" || v === null || v === undefined || isNaN(Number(v)) ? null : Number(v); }

// ---- 主項：這個 4 週的設定；沒設定就沿用最近一次，都沒有就用預設 ----
function flexMains(mains, programId, block, category) {
  const def = TRAINING_FLEX_MENU[category] ? TRAINING_FLEX_MENU[category].mains : [];
  const row = (mains || []).filter(m => m.programId === programId && m.category === category && Number(m.block) <= block)
    .sort((a, b) => Number(b.block) - Number(a.block))[0];
  if (!row) return def.slice();
  const ids = String(row.exerciseIds || "").split(",").filter(id => TRAINING_FLEX_MENU[category].pool.includes(id));
  return ids.length === 2 && ids[0] !== ids[1] ? ids : def.slice(); // 動作庫改版後找不到就回預設
}

// ---- 歷史：每個動作最近一次做的日期與穩不穩、同大項上一次做了哪些（只看 date 之前；第一期的紀錄也算）----
function flexHistory(sessions, date, category) {
  const last = {};
  let recent = [], recentDate = "";
  (sessions || []).filter(s => String(s.date) < date && FLEX_HOME_DONE.includes(s.status))
    .slice().sort((a, b) => String(a.date).localeCompare(String(b.date)))
    .forEach(s => {
      const plan = flexJson(s.adjustedJson) || flexJson(s.plannedJson), actual = flexJson(s.actualJson);
      const marks = (actual && actual.items) || {};
      const ids = new Set(((plan && plan.items) || []).filter(i => i.part === "main" && !i.removed).map(i => i.id).concat(Object.keys(marks)));
      Object.keys(marks).forEach(id => { if (marks[id].skipped) ids.delete(id); });
      ids.forEach(id => {
        const q = (marks[id] && marks[id].quality) || "";
        last[id] = { date: String(s.date), quality: q || (last[id] ? last[id].quality : "") }; // 這次沒記穩不穩就保留上一次的
      });
      if (s.templateId === category && String(s.date) >= recentDate) { recent = [...ids]; recentDate = String(s.date); }
    });
  return { last, recent };
}
function flexWeight(id, history, date) {
  const h = history.last[id];
  let w = 1;
  if (h && h.quality === "unstable") w *= FLEX_RULES.unstableWeight;
  if (!h || trDaysBetween(h.date, date) > FLEX_RULES.staleDays) w *= FLEX_RULES.staleWeight;
  if (history.recent.includes(id)) w *= FLEX_RULES.recentWeight;
  return w;
}

// 一段期間內每個動作做了幾次、穩不穩各幾次（檢討主項用；沒做的不算，做了沒記的只算次數）
function flexExerciseRecord(sessions, programId, from, to) {
  const out = {};
  (sessions || []).filter(s => s.programId === programId && String(s.date) >= from && String(s.date) <= to && FLEX_HOME_DONE.includes(s.status)).forEach(s => {
    const plan = flexJson(s.plannedJson), actual = flexJson(s.actualJson), marks = (actual && actual.items) || {};
    ((plan && plan.items) || []).filter(i => i.part === "main" && !(marks[i.id] && marks[i.id].skipped)).forEach(i => {
      const r = out[i.id] = out[i.id] || { done: 0, stable: 0, ok: 0, unstable: 0 }, q = marks[i.id] && marks[i.id].quality;
      r.done++;
      if (q === "stable" || q === "ok" || q === "unstable") r[q]++;
    });
  });
  return out;
}

// ---- 足部負荷與側向的上限 ----
function flexLimits(category, choice) {
  const m = TRAINING_FLEX_MENU[category], n = FLEX_RULES.count[choice];
  if (choice === "reduced") return { count: n, maxHigh: 1, maxLateral: 0 };
  return { count: n, maxHigh: Math.min(n - (m.minNonHigh || 0), m.maxHigh === undefined ? n : m.maxHigh), maxLateral: m.maxLateral === undefined ? n : m.maxLateral };
}
function flexFits(ids, id, limits) {
  if (ids.includes(id)) return false;
  const all = ids.concat(id).map(x => EXERCISES[x]);
  return all.length <= limits.count && all.filter(e => e.footLoad === "high").length <= limits.maxHigh && all.filter(e => e.lateral).length <= limits.maxLateral;
}
// 這 2 個主項能不能一起用；可以回傳空字串，不行回傳原因（不擋的話，抽動作時第 2 個會默默被拿掉）
function flexMainsProblem(category, ids) {
  if (ids[0] === ids[1]) return "兩個主項不能一樣";
  const max = flexLimits(category, "normal").maxHigh;
  return ids.filter(id => EXERCISES[id].footLoad === "high").length > max ? `${TRAINING_FLEX_LABEL[category]}一次最多 ${max} 個高足部負荷的動作，請換掉其中一個` : "";
}
function flexPool(category, choice, pain) {
  const m = TRAINING_FLEX_MENU[category];
  const pool = m.pool.concat(choice === "reduced" ? m.fillers || [] : []);
  return pool.filter(id => !(pain !== null && pain >= 3 && (m.skipWhenPain || []).includes(id)));
}
function flexPick(ids, weightOf, rng) { // 依權重抽一個
  const ws = ids.map(weightOf), total = ws.reduce((a, b) => a + b, 0);
  let r = (rng || Math.random)() * total;
  for (let i = 0; i < ids.length; i++) { r -= ws[i]; if (r < 0) return ids[i]; }
  return ids[ids.length - 1];
}

// 抽動作。ctx = { category, choice, date, pain, mains:[id,id], sessions, rng }
// 回傳 { v, category, choice, items:[{ id, main }], swapped:[] }（存進 TrainingPicks.planJson）；大項或選項不對回傳 null
function drawFlex(ctx) {
  const m = TRAINING_FLEX_MENU[ctx.category], choice = ctx.choice;
  if (!m || !FLEX_RULES.count[choice]) return null;
  const pain = flexNum(ctx.pain), out = { v: 1, category: ctx.category, choice, items: [], swapped: [] };
  if (m.painOnly && pain !== null && pain >= 3) { out.items.push({ id: m.painOnly, main: false }); return out; } // 有氧遇到足底不適：整段坐著做
  const limits = flexLimits(ctx.category, choice), pool = flexPool(ctx.category, choice, pain), history = flexHistory(ctx.sessions, ctx.date, ctx.category);
  const ids = [];
  (ctx.mains || m.mains).forEach(id => { if (pool.includes(id) && flexFits(ids, id, limits)) { ids.push(id); out.items.push({ id, main: true }); } });
  while (ids.length < limits.count) {
    const base = pool.filter(id => m.pool.includes(id) && flexFits(ids, id, limits));
    const can = base.length ? base : pool.filter(id => flexFits(ids, id, limits)); // 本來的動作不夠才用替補
    if (!can.length) break;
    const id = flexPick(can, x => flexWeight(x, history, ctx.date), ctx.rng);
    ids.push(id); out.items.push({ id, main: false });
  }
  return out;
}

// 換掉一個動作：同樣要符合上限，這次換掉過的不再出現。沒得換回傳 null；不改動傳入的 draw。
function swapFlex(draw, id, ctx) {
  const at = draw.items.findIndex(i => i.id === id);
  if (at < 0) return null;
  const swapped = (draw.swapped || []).concat(id), rest = draw.items.filter(i => i.id !== id && EXERCISES[i.id]).map(i => i.id);
  const limits = flexLimits(draw.category, draw.choice), history = flexHistory(ctx.sessions, ctx.date, draw.category);
  if (draw.items.length === 1) return null; // 只剩坐姿有氧那種情況
  const can = flexPool(draw.category, draw.choice, flexNum(ctx.pain)).filter(x => !swapped.includes(x) && flexFits(rest, x, limits));
  if (!can.length) return null;
  const pick = flexPick(can, x => flexWeight(x, history, ctx.date), ctx.rng);
  return { ...draw, items: draw.items.map((i, k) => (k === at ? { id: pick, main: false } : i)), swapped };
}

// 抽到的動作 → 當天菜單（跟 buildDayPlan 同一種格式，逐步模式與存檔共用）。
// history 給了就在「上次不穩」的動作標簡單版做法。
function buildFlexPlan(draw, history) {
  const m = draw && TRAINING_FLEX_MENU[draw.category];
  if (!m) return null;
  const drawn = draw.items.filter(i => EXERCISES[i.id]); // 存檔裡有動作庫不認得的動作就略過
  if (!drawn.length) return null;
  const reduced = draw.choice === "reduced", items = [];
  const copy = d => JSON.parse(JSON.stringify(d));
  m.warmup.forEach(id => items.push({ id, part: "warmup", seconds: 60, dose: { seconds: 60 } }));
  drawn.forEach(({ id, main }) => {
    const e = EXERCISES[id], it = { id, part: "main", main: !!main, note: "" };
    const easy = history && history.last[id] && history.last[id].quality === "unstable" && e.regression;
    if (m.format === "station") {
      const dose = (m.doses && m.doses[id]) || e.dose;
      Object.assign(it, { perRound: true, dose: reduced ? halveDose(dose) : copy(dose) });
      if (reduced) it.note = "減量：次數約減半、阻力放輕";
    } else if (m.format === "circuit") {
      Object.assign(it, { perRound: true, dose: { seconds: 45 } });
    } else {
      Object.assign(it, { seconds: 180, dose: { seconds: 180 } });
      if (m.format === "interval") Object.assign(it, reduced ? { workSec: 15, restSec: 45 } : { workSec: 30, restSec: 30 });
      if (m.format === "interval" && reduced) it.note = "減量：做 15 秒、休 45 秒";
    }
    if (easy) { it.easy = true; it.note = [it.note, `上次不穩，先做簡單版：${e.regression}`].filter(Boolean).join("；"); }
    items.push(it);
  });
  items.push({ id: "CD_EASY", part: "cooldown", seconds: 120, dose: { seconds: 120 } });
  let rounds = 1, stationSec = 0;
  if (m.format === "station") { rounds = 2; stationSec = 90; }
  if (m.format === "circuit") { stationSec = 60; rounds = drawn.length === 1 ? 8 : reduced ? 2 : 3; } // 只剩坐姿有氧：8 輪＝8 分鐘
  return { templateId: draw.category, choice: draw.choice, rounds, stationSec, items, note: "" };
}

// ---- 高負荷與增量 ----
function flexHeavyBall(session) {
  const pk = session && flexJson(session.pickleJson);
  if (!pk || !(flexNum(pk.minutes) > 0)) return false;
  return flexNum(pk.minutes) >= FLEX_RULES.heavyBallMinutes || (flexNum(pk.rpe) !== null && flexNum(pk.rpe) >= FLEX_RULES.heavyBallRpe);
}
// 能不能增量：全部符合才行。input 同 decideReadiness；day 是當天的 trainingDay，yesterday 是前一天的 trainingDay（沒有就 null）
// 回傳 { ok, reasons }，reasons 是不能增量的原因（全部列出）
function canIncrease({ input, date, day, yesterday, sessions }) {
  const why = [], pain = flexNum(input.pain);
  if (decideReadiness(input).decision !== "NORMAL") why.push("今天的身體狀況不是正常");
  if (pain === null) why.push("足底疼痛還沒填");
  else if (pain >= 3) why.push(`足底疼痛 ${pain}／10`);
  if (day && day.testWeek) why.push("這週是測試週");
  const y = trDateAdd(date, -1), ys = (sessions || []).filter(s => String(s.date) === y);
  if (ys.some(s => FLEX_HOME_DONE.includes(s.status) && (FLEX_LEG_HEAVY.includes(s.templateId) || ["A", "D"].includes(s.templateId)))) why.push("昨天練過下肢或追球");
  if (ys.some(flexHeavyBall)) why.push(`昨天打球 ${FLEX_RULES.heavyBallMinutes} 分鐘以上或 RPE ${FLEX_RULES.heavyBallRpe} 以上`);
  if (!ys.length && yesterday && (yesterday.pickle || FLEX_LEG_HEAVY.includes(yesterday.templateId))) why.push("昨天有安排但還沒記錄，不確定負荷");
  const from = trDateAdd(date, -(FLEX_RULES.increaseGapDays - 1));
  if ((sessions || []).some(s => s.choice === "increased" && FLEX_HOME_DONE.includes(s.status) && String(s.date) >= from && String(s.date) < date)) why.push("最近 7 天已經增量過");
  return { ok: !why.length, reasons: why };
}

// ---- 提醒（都只是建議，不擋）----
// 選當天大項時：yesterdaySession 是昨天的紀錄（沒有就 null）
function flexDayHints(category, yesterday, yesterdaySession) {
  const out = [];
  if (!FLEX_LEG_HEAVY.includes(category)) return out;
  if (flexHeavyBall(yesterdaySession)) out.push("昨天打球比較久或比較累，今天建議核心、動力與上肢或伸展恢復。");
  else if (yesterday && FLEX_LEG_HEAVY.includes(yesterday.templateId)) out.push("昨天也是下肢或追球，今天換別的大項，足底比較能恢復。");
  return out;
}
// 排一週時：days = 依日期排好的 [{ date, category, pickle }]；prev 是這週前一天（沒有就 null）
function flexWeekHints(days, prev) {
  const out = [], md = d => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
  days.forEach((d, i) => {
    const p = i ? days[i - 1] : prev, leg = FLEX_LEG_HEAVY.includes(d.category);
    if (leg && d.pickle) out.push(`${md(d.date)} 同一天打球又練腿，負荷比較高。`);
    if (leg && p && FLEX_LEG_HEAVY.includes(p.category)) out.push(`${md(p.date)}、${md(d.date)} 連兩天練腿。`);
    else if (leg && p && p.pickle) out.push(`${md(d.date)} 是打球隔天，建議改核心、動力與上肢或伸展恢復。`);
  });
  const home = days.filter(d => d.category), ball = days.filter(d => d.pickle).length;
  if (home.length && !home.some(d => d.category === "CARDIO")) out.push("這週還沒排有氧。");
  if (home.length > FLEX_RULES.weeklyHomeTarget) out.push(`居家排了 ${home.length} 天，目標是 ${FLEX_RULES.weeklyHomeTarget} 天。`);
  if (ball > FLEX_RULES.weeklyBallMax) out.push(`打球排了 ${ball} 天，留意恢復。`);
  return out;
}

// ---- 畫面用的判斷（一樣是純函式）----
const FLEX_BACKFILL_DAYS = 7; // 跟 Code.gs 的 TRAINING_PICK_BACKFILL_DAYS 一致
const FLEX_SHORT = { LEG: "下肢", POWER: "動力", CHASE: "追球", CORE: "核心", CARDIO: "有氧", STRETCH: "伸展" }; // 週曆格子用
const FLEX_CHOICE_LABEL = { normal: "正常", reduced: "減量", increased: "增量", rest: "休息", stop: "停止" };

// 評估後可以選的方案。locked：這天已經存了做完的紀錄，菜單固定，只能維持原本的選擇
function flexChoiceOptions(decision, canInc, locked) {
  const n = FLEX_RULES.count, all = { normal: `正常（${n.normal} 個動作）`, reduced: `減量（${n.reduced} 個動作）`, increased: `增量（${n.increased} 個動作）`, rest: "今天休息" };
  if (locked) return [[locked, all[locked] || FLEX_CHOICE_LABEL[locked] || locked]];
  if (decision === "STOP") return [["stop", "停止，今天不練"]];
  return ["normal", "reduced", ...(canInc ? ["increased"] : []), "rest"].map(k => [k, all[k]]);
}
// 之前抽的動作還能不能用：大項、方案、疼痛變了就要重抽
function flexDrawFits(draw, { category, choice, pain }) {
  const m = TRAINING_FLEX_MENU[category];
  if (!draw || !m || draw.category !== category || draw.choice !== choice || !Array.isArray(draw.items)) return false;
  const ids = draw.items.map(i => i.id), p = flexNum(pain);
  if (m.painOnly && p !== null && p >= 3) return ids.length === 1 && ids[0] === m.painOnly;
  const pool = flexPool(category, choice, p);
  return ids.length === FLEX_RULES.count[choice] && ids.every(id => pool.includes(id));
}
// 這天的大項、打球能不能改（跟後端 setTrainingPicks 同一套規則）；空字串＝可以改，否則是原因
function flexDayLock({ date, day, session, today }) {
  const past = date < today, old = date < trDateAdd(today, -FLEX_BACKFILL_DAYS);
  const pk = session && flexJson(session.pickleJson), ballDone = !!pk && flexNum(pk.minutes) > 0;
  const cat = session && session.status !== "skipped" && session.templateId ? "已經有紀錄"
    : past && day.templateId ? "已經過了" : old ? `超過 ${FLEX_BACKFILL_DAYS} 天` : "";
  const ball = day.pickle && ballDone ? "已經記了打球" : day.pickle && past ? "已經過了" : old ? `超過 ${FLEX_BACKFILL_DAYS} 天` : "";
  return { cat, ball };
}
