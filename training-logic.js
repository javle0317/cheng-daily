// ====== 訓練：純邏輯（排程、每日評估、降量）======
// 首頁也載入這支，不能依賴頁面程式；用到動作庫的函式（buildDayPlan）只在訓練頁呼叫。
// 排程規則跟 Code.gs 的 trainingDay_ 相同（回歸檢查比對兩邊）。

// 每週固定：一 A、三 B、四 C、六 D、日 E（JS 的 getDay：0＝日）；打球日由計畫設定（預設二、五），可單日調整。
const TRAINING_WEEKDAY_TEMPLATE = { 1: "A", 3: "B", 4: "C", 6: "D", 0: "E" };
const TRAINING_TEMPLATE_SHORT = { A: "下肢穩定", B: "Drive 動力鏈", C: "反應協調", D: "下肢與煞車", E: "恢復" };
const TRAINING_HABIT_ID = "training"; // Habits 分頁「今日訓練」那一列的 id（要手動在 Sheet 加；Code.gs 同名常數要一致）

// ---- 新制（自選大項）：計畫的 libraryVersion 以 flex- 開頭就用新規則；舊的一期照原本固定星期 ----
// 大項代號跟 Code.gs 的 TRAINING_FLEX_CATEGORIES_ 一致
const TRAINING_FLEX_PREFIX = "flex-";
const TRAINING_FLEX_WEEKS = 52;     // 一次開一年，不用每期重開
const TRAINING_FLEX_BLOCK = 4;      // 每 4 週一段：第一週測試、檢討主項
const TRAINING_FLEX_LABEL = { LEG: "下肢穩定", POWER: "動力與上肢", CHASE: "追球與腳步", CORE: "核心", CARDIO: "在家有氧", STRETCH: "伸展恢復" };
function isFlexProgram(program) { return !!program && String(program.libraryVersion || "").indexOf(TRAINING_FLEX_PREFIX) === 0; }

// ---- 日期（只用 yyyy-MM-dd 字串與 UTC 計算，不受裝置時區影響）----
function trUtc(ds) { return Date.UTC(Number(ds.slice(0, 4)), Number(ds.slice(5, 7)) - 1, Number(ds.slice(8, 10))); }
function trDateAdd(ds, n) { return new Date(trUtc(ds) + n * 86400000).toISOString().slice(0, 10); }
function trDaysBetween(a, b) { return Math.round((trUtc(b) - trUtc(a)) / 86400000); }
function trWeekday(ds) { return new Date(trUtc(ds)).getUTCDay(); }

function trPickleSet(program) {
  return new Set(String(program.pickleDays || "").split(",").map(s => s.trim()).filter(s => /^[0-6]$/.test(s)).map(Number));
}

// 某一天的安排。沒有計畫或不在計畫期間 → null。
// { date, week, templateId("" 表示沒有居家菜單), baseTemplate（星期固定的菜單）, movedTo（這天的菜單改到哪天）,
//   movedFrom（這天的菜單是從哪天改來的）, cancelled, pickle, pickleDefault, pickleChanged, active, homeOptional }
// 例外（TrainingOverrides）：pickleOff／pickleOn 調整打球；move（date＝原日期、newDate＝新日期）／cancel 調整居家菜單。
// 新制（flex）：看 picks（TrainingPicks 那天選的大項）＋pickleOn，沒選也沒打球就是沒安排；多回傳 flex、block（第幾個 4 週）、testWeek。
function trainingDay(program, overrides, ds, picks) {
  if (!program || !program.startDate || !ds) return null;
  if (isFlexProgram(program)) return flexTrainingDay(program, overrides, ds, picks);
  const diff = trDaysBetween(String(program.startDate), ds);
  const weeks = Number(program.weeks) || 8;
  if (diff < 0 || diff >= weeks * 7) return null;
  const wd = trWeekday(ds);
  const baseTemplate = TRAINING_WEEKDAY_TEMPLATE[wd] || "";
  const mine = (overrides || []).filter(o => o.programId === program.id);
  let templateId = baseTemplate, movedTo = "", movedFrom = "", cancelled = false;
  mine.forEach(o => {
    if (String(o.date) !== ds || !baseTemplate) return;
    if (o.action === "move") { templateId = ""; movedTo = String(o.newDate || ""); }
    if (o.action === "cancel") { templateId = ""; cancelled = true; }
  });
  mine.forEach(o => {
    if (o.action !== "move" || String(o.newDate) !== ds || templateId) return;
    const t = TRAINING_WEEKDAY_TEMPLATE[trWeekday(String(o.date))];
    if (t) { templateId = t; movedFrom = String(o.date); }
  });
  const pickleDefault = trPickleSet(program).has(wd);
  let pickle = pickleDefault;
  mine.forEach(o => {
    if (String(o.date) !== ds) return;
    if (o.action === "pickleOff") pickle = false;
    if (o.action === "pickleOn") pickle = true;
  });
  return {
    date: ds, week: Math.floor(diff / 7) + 1, templateId, baseTemplate, movedTo, movedFrom, cancelled, pickle, pickleDefault,
    pickleChanged: pickle !== pickleDefault, active: !!(templateId || pickle),
    homeOptional: !!(templateId && pickle && !movedFrom), // 打球日剛好有固定菜單 → 選做；特地改來的不算選做
  };
}

function flexTrainingDay(program, overrides, ds, picks) {
  const diff = trDaysBetween(String(program.startDate), ds);
  if (diff < 0 || diff >= (Number(program.weeks) || TRAINING_FLEX_WEEKS) * 7) return null;
  const week = Math.floor(diff / 7) + 1;
  const pick = (picks || []).find(p => p.programId === program.id && String(p.date) === ds);
  const templateId = pick && Object.prototype.hasOwnProperty.call(TRAINING_FLEX_LABEL, pick.category) ? pick.category : "";
  const pickle = (overrides || []).some(o => o.programId === program.id && String(o.date) === ds && o.action === "pickleOn");
  return {
    date: ds, week, templateId, baseTemplate: templateId, movedTo: "", movedFrom: "", cancelled: false, pickle, pickleDefault: false,
    pickleChanged: pickle, active: !!(templateId || pickle), homeOptional: false,
    flex: true, block: Math.floor((week - 1) / TRAINING_FLEX_BLOCK) + 1, testWeek: (week - 1) % TRAINING_FLEX_BLOCK === 0,
  };
}

// ---- 每週安排打球日（週日一次決定下週打哪幾天）----
// 這一期內、含 ds 的那個計畫週（從開始日起算 7 天一週）的日期；ds 不在期間內回傳 []
function pickleWeekDates(program, ds) {
  if (!program || !program.startDate || !ds) return [];
  const diff = trDaysBetween(String(program.startDate), ds);
  const weeks = Number(program.weeks) || 8;
  if (diff < 0 || diff >= weeks * 7) return [];
  const first = trDateAdd(String(program.startDate), Math.floor(diff / 7) * 7);
  return Array.from({ length: 7 }, (_, i) => trDateAdd(first, i));
}
// 選了哪些天要打球 → 要改的日子（跟現在的設定不同的）與提醒。selected 是日期字串的 Set。提醒只是建議，仍可存。
const TRAINING_HEAVY_DAYS = { A: "下肢穩定", B: "Drive 動力鏈", D: "下肢與煞車" }; // 肌力日
function pickleWeekPlan(program, overrides, dates, selected) {
  const changes = [], warnings = [];
  dates.forEach(d => {
    const day = trainingDay(program, overrides, d);
    if (day && !!day.pickle !== selected.has(d)) changes.push({ date: d, want: selected.has(d), day });
  });
  const picked = dates.filter(d => selected.has(d));
  if (picked.length > 2) warnings.push(`這週選了 ${picked.length} 天；這個計畫以 1–2 次為準，打太多會吃掉恢復。`);
  picked.forEach(d => {
    const day = trainingDay(program, overrides, d);
    if (day && day.templateId && TRAINING_HEAVY_DAYS[day.templateId]) warnings.push(`${d.slice(5).replace("-", "/")} 本來是 ${day.templateId} ${TRAINING_HEAVY_DAYS[day.templateId]}（肌力日），同一天打球會變成選做；可以把它「改到別天」。`);
  });
  return { changes, warnings, count: picked.length };
}

// 改期可以選的日子：今天（含）以後、這一期之內、那天沒有居家菜單（扣掉這次要改的那一筆自己的例外）
function moveCandidates(program, overrides, originalDate, today) {
  const others = (overrides || []).filter(o => !(o.programId === program.id && String(o.date) === originalDate && (o.action === "move" || o.action === "cancel")));
  return trainingProgramDates(program).filter(d => d >= today && d !== originalDate && !trainingDay(program, others, d).templateId);
}

function trainingProgramDates(program) {
  const out = [];
  if (!program || !program.startDate) return out;
  const n = (Number(program.weeks) || 8) * 7;
  for (let i = 0; i < n; i++) out.push(trDateAdd(String(program.startDate), i));
  return out;
}

function activeTrainingProgram(programs) {
  return (programs || []).find(p => p.status === "active") || null;
}

// 首頁習慣列的文字
function trainingHabitLabel(day) {
  if (!day || !day.active) return "";
  if (day.flex) return "今日訓練・" + [day.templateId && TRAINING_FLEX_LABEL[day.templateId], day.pickle && "打球"].filter(Boolean).join("＋");
  if (day.homeOptional) return `今日訓練・打球日＋${day.templateId}（選做）`;
  if (day.templateId && day.pickle) return `今日訓練・${day.templateId} ${TRAINING_TEMPLATE_SHORT[day.templateId]}（W${day.week}）＋打球`; // 改過來的菜單不是選做
  if (day.pickle) return "今日訓練・打球日";
  return `今日訓練・${day.templateId} ${TRAINING_TEMPLATE_SHORT[day.templateId]}（W${day.week}）`;
}

// ---- 每日評估 ----
// 優先順序 STOP > REST > REDUCED > NORMAL；回傳所有觸發的原因（不只最高那一級）。
// input: { warnings:[...], pain(0–10 或 null), fatigue("normal"/"tired"/"exhausted"), poorSleep(bool), sleepQuality(1–5 或 null), morningChange("same"/"worse"/"better") }
const READINESS_WARNINGS = { chest: "胸痛", dizzy: "暈眩", breath: "異常喘促", other: "其他明顯不適" };
function decideReadiness(input) {
  const r = { STOP: [], REST: [], REDUCED: [] };
  const warns = (input.warnings || []).filter(w => READINESS_WARNINGS[w]);
  if (warns.length) r.STOP.push("警訊：" + warns.map(w => READINESS_WARNINGS[w]).join("、"));
  const pain = input.pain === "" || input.pain == null ? null : Number(input.pain);
  if (pain !== null && pain >= 5) r.REST.push(`足底疼痛 ${pain}／10`);
  else if (pain !== null && pain >= 3) r.REDUCED.push(`足底疼痛 ${pain}／10`);
  if (input.fatigue === "exhausted") r.REST.push("非常疲倦");
  else if (input.fatigue === "tired") r.REDUCED.push("有點累");
  if (input.poorSleep) r.REDUCED.push("睡不好");
  else if (input.sleepQuality != null && input.sleepQuality !== "" && Number(input.sleepQuality) <= 2) r.REDUCED.push(`睡眠品質 ${input.sleepQuality}／5`);
  if (input.morningChange === "worse") r.REDUCED.push("起床第一步比平常痛");
  const decision = r.STOP.length ? "STOP" : r.REST.length ? "REST" : r.REDUCED.length ? "REDUCED" : "NORMAL";
  return { decision, reasons: [...r.STOP, ...r.REST, ...r.REDUCED] };
}
const READINESS_LABEL = { STOP: "停止", REST: "休息／恢復", REDUCED: "降量", NORMAL: "照計畫" };

// 晨起第一步「比平常痛」連續幾天（含當天）
function morningWorseStreak(sessions, ds) {
  const byDate = {};
  (sessions || []).forEach(s => { byDate[String(s.date)] = s; });
  let n = 0, d = ds;
  while (byDate[d] && byDate[d].morningChange === "worse") { n++; d = trDateAdd(d, -1); }
  return n;
}

// ---- 當天菜單（原定／調整後），存成紀錄的快照 ----
// choice: normal／reduced／recovery（改做 E）／rest（只留不用腳的坐姿協調，選做）
// 回傳 { templateId, choice, rounds, items:[{ id, part:"warmup"|"main"|"cooldown", seconds?, dose, perRound, note }] , seconds }
function buildDayPlan(templateId, choice) {
  if (choice === "rest") {
    return {
      templateId: "", choice, rounds: 1, note: "休息日：不做負重與腳步。想動的話做坐姿協調（選做）。",
      items: [
        { id: "C1", part: "main", seconds: 180, dose: { seconds: 180 }, note: "坐著做" },
        { id: "C2", part: "main", seconds: 180, dose: { seconds: 180 }, note: "坐著做" },
        { id: "E3", part: "main", seconds: 180, dose: { seconds: 180 } },
        { id: "E6", part: "main", seconds: 120, dose: { seconds: 120 } },
      ],
    };
  }
  const tid = choice === "recovery" ? "E" : templateId;
  const t = WORKOUT_TEMPLATES[tid];
  if (!t) return null;
  const reduced = choice === "reduced";
  const items = [];
  (t.warmup || []).forEach(w => items.push({ id: w.id, part: "warmup", seconds: w.seconds, dose: { seconds: w.seconds } }));
  (t.stations || []).forEach(id => {
    const e = EXERCISES[id];
    if (reduced && e.lateral) { items.push({ id, part: "main", removed: true, note: "降量：避免側向動作" }); return; }
    // 劑量一律複製一份：菜單快照不能跟動作庫共用同一個物件（改了快照不能連動動作庫或別的快照）
    items.push({ id, part: "main", perRound: true, dose: reduced ? halveDose(e.dose) : JSON.parse(JSON.stringify(e.dose)), note: reduced ? "降量：次數約減半、阻力放輕" : "" });
  });
  (t.blocks || []).forEach(b => {
    const e = EXERCISES[b.id];
    if (reduced && e.lateral) { items.push({ id: b.id, part: "main", removed: true, note: "降量：避免側向動作" }); return; }
    const sec = reduced ? Math.round(b.seconds / 2 / 30) * 30 || 30 : b.seconds;
    items.push({ id: b.id, part: "main", seconds: sec, dose: { seconds: sec }, workSec: b.workSec, restSec: b.restSec, note: reduced ? "降量：時間減半" : "" });
  });
  (t.cooldown || []).forEach(w => items.push({ id: w.id, part: "cooldown", seconds: w.seconds, dose: { seconds: w.seconds } }));
  const rounds = t.stations ? (reduced ? 1 : t.rounds) : 1;
  return { templateId: tid, choice, rounds, stationSec: t.stationSec || 0, items, note: choice === "recovery" ? "改做 E 恢復日菜單。" : "" };
}

function halveDose(d) {
  const h = v => Array.isArray(v) ? Math.max(1, Math.floor(v[0] / 2)) : Math.max(1, Math.floor(v / 2));
  const out = JSON.parse(JSON.stringify(d));
  if (d.reps != null) out.reps = h(d.reps);
  if (d.steps != null) out.steps = h(d.steps);
  if (d.seconds != null) out.seconds = Math.max(10, Math.round(d.seconds / 2));
  return out;
}

// 原定總秒數（站數 × 每站秒數 × 輪數＋各段秒數）
function planSeconds(plan) {
  if (!plan) return 0;
  const stations = plan.items.filter(i => i.perRound && !i.removed).length;
  return plan.items.filter(i => !i.perRound && !i.removed).reduce((a, i) => a + (i.seconds || 0), 0) + stations * (plan.stationSec || 0) * plan.rounds;
}

function doseText(dose) {
  if (!dose) return "";
  const r = v => Array.isArray(v) ? `${v[0]}–${v[1]}` : v;
  const t = dose.reps != null ? `${r(dose.reps)} 下` : dose.steps != null ? `${r(dose.steps)} 步`
    : dose.seconds >= 120 ? `${Math.round(dose.seconds / 60 * 10) / 10} 分鐘` : `${dose.seconds} 秒`;
  return (dose.perSide ? "左右各 " : "") + t;
}

// 這天可以選的方案（依安排與評估）：[值, 文字]
function dayChoiceOptions(day, decision) {
  if (decision === "STOP") return [["stop", "停止，今天不練"]];
  if (day.templateId) {
    const o = [["normal", "照原計畫"], ["reduced", "降量版"]];
    if (day.templateId !== "E") o.push(["recovery", "改做 E 恢復"]);
    o.push(["rest", "今天休息"]);
    return o;
  }
  if (day.pickle) return [["normal", "照常打球"], ["reduced", "打輕一點、縮短時間"], ["rest", "今天休息不打"]];
  return [["recovery", "選做 E 恢復"], ["rest", "休息"]]; // 打球取消的空白日
}
// 實際採用的方案：空白日只有「選做 E」或「休息」
function effectiveChoice(day, choice) {
  if (day && !day.templateId && !day.pickle && !["rest", "stop"].includes(choice)) return "recovery";
  return choice || "normal";
}

// 評估建議 → 預設選項
function defaultChoice(decision) {
  return { STOP: "stop", REST: "rest", REDUCED: "reduced", NORMAL: "normal" }[decision] || "normal";
}
// 選項 → 紀錄狀態（完成時）
function statusForChoice(choice) {
  return { normal: "completed", reduced: "reduced", recovery: "recovery", rest: "rest", stop: "stopped" }[choice] || "completed";
}
const TRAINING_STATUS_LABEL = {
  completed: "完成", reduced: "降量完成", recovery: "改做恢復", rest: "依評估休息", skipped: "略過", stopped: "停止（警訊）", pickleball: "只記打球",
};

// ---- 逐步模式：把當天菜單拆成一步一步（每一步有幾個階段：做／換邊／休息）----
// 每站 stationSec（含休息與換邊）：時間型且分左右 → 右 n 秒、換邊 5 秒、左 n 秒、剩下休息；
// 時間型不分左右 → 做 n 秒、剩下休息；次數型 → 整站是一段「做」（按「做完了」把剩下的時間變休息）。
// 分段（C、E 與暖身緩和）：有 workSec／restSec 就切成「練／休」循環，否則整段一個「做」。
// 各步秒數加總＝planSeconds(plan)（回歸檢查會比對）。
const TRAINING_SWITCH_SEC = 5;
function buildPlayerSteps(plan) {
  if (!plan) return [];
  const steps = [];
  const stationItems = plan.items.filter(i => i.perRound && !i.removed);
  plan.items.filter(i => i.part === "warmup" && !i.removed).forEach(i => steps.push(segmentStep(i)));
  for (let r = 1; r <= (plan.rounds || 1); r++) {
    stationItems.forEach((it, idx) => {
      const e = EXERCISES[it.id], slot = plan.stationSec, d = it.dose || {};
      const phases = [];
      if (e.mode === "time" && d.seconds != null) {
        const sec = Math.min(d.seconds, d.perSide ? Math.floor((slot - TRAINING_SWITCH_SEC) / 2) : slot);
        if (d.perSide) phases.push({ kind: "work", seconds: sec, side: "右側" }, { kind: "switch", seconds: TRAINING_SWITCH_SEC, side: "換左側" }, { kind: "work", seconds: sec, side: "左側" });
        else phases.push({ kind: "work", seconds: sec });
        const used = phases.reduce((a, p) => a + p.seconds, 0);
        if (slot - used > 0) phases.push({ kind: "rest", seconds: slot - used });
      } else {
        phases.push({ kind: "reps", seconds: slot, side: d.perSide ? "左右各做" : "" });
      }
      steps.push({ id: it.id, part: "main", round: r, rounds: plan.rounds, station: idx + 1, stations: stationItems.length, dose: d, easy: it.easy ? it.note : "", phases });
    });
  }
  plan.items.filter(i => i.part === "main" && !i.perRound && !i.removed).forEach(i => steps.push(segmentStep(i)));
  plan.items.filter(i => i.part === "cooldown" && !i.removed).forEach(i => steps.push(segmentStep(i)));
  return steps;
}
function segmentStep(it) {
  const phases = [];
  if (it.workSec && it.restSec) {
    let left = it.seconds;
    while (left > 0) {
      const w = Math.min(it.workSec, left); phases.push({ kind: "work", seconds: w }); left -= w;
      if (left > 0) { const r = Math.min(it.restSec, left); phases.push({ kind: "rest", seconds: r }); left -= r; }
    }
  } else phases.push({ kind: "work", seconds: it.seconds });
  return { id: it.id, part: it.part, dose: it.dose, easy: it.easy ? it.note : "", phases };
}
function playerStepsSeconds(steps) { return steps.reduce((a, s) => a + s.phases.reduce((b, p) => b + p.seconds, 0), 0); }

// 逐步模式記下的結果（actualJson）：{ startedAt, endedAt, activeSec, items: { [動作id]: { quality: "stable"|"ok"|"unstable"|"", skipped } } }
const TRAINING_QUALITY_LABEL = { stable: "穩", ok: "普通", unstable: "不穩" };
function summarizeActual(actual) {
  if (!actual || !actual.items) return "";
  const n = { stable: 0, ok: 0, unstable: 0 };
  const skipped = [];
  Object.entries(actual.items).forEach(([id, v]) => {
    if (v.skipped) skipped.push(id);
    else if (n[v.quality] != null) n[v.quality]++;
  });
  const parts = Object.keys(n).filter(k => n[k]).map(k => `${TRAINING_QUALITY_LABEL[k]} ${n[k]}`);
  if (skipped.length) parts.push(`跳過 ${skipped.join("、")}`);
  return parts.join("・");
}
