// ====== 訓練：統計與圖表（純函式＋手寫 SVG 字串）======
// 只在訓練頁載入。統計函式不碰 DOM，回歸檢查直接呼叫。
// 圖表狀態不能只靠顏色：序列用不同形狀／線型並標數字。空白＝未記錄，不是 0：不畫、折線斷開。

const TR_HOME_DONE = ["completed", "reduced", "recovery"];
const TR_STRENGTH_DAYS = ["A", "B", "D"]; // 「主要肌力日」：RPE 上限只拿這幾天比

function trNum(v) {
  if (v === "" || v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}
function trParseJson(s) { try { return s ? JSON.parse(s) : null; } catch (e) { return null; } }
function trWeekOf(program, ds) {
  const w = Math.floor(trDaysBetween(String(program.startDate), String(ds)) / 7);
  const weeks = Number(program.weeks) || 8;
  return w >= 0 && w < weeks ? w : -1;
}
function trProgramSessions(program, sessions) {
  return program ? (sessions || []).filter(s => s.programId === program.id && trWeekOf(program, s.date) >= 0) : [];
}

// ---- 每週分鐘：居家（有完成才算）＋打球 ----
// recorded＝這週有幾天有紀錄（略過不算）；recorded 為 0 的週畫「—」，不是 0 分鐘。
function trainingWeekStats(program, sessions) {
  const weeks = Number(program && program.weeks) || 8;
  // missing＝居家有完成卻沒填分鐘的天數（總分鐘不完整，圖上標「＋?」，不能當成確定的數字）
  const off = Number(program && program.weekOffset) || 0; // 新制只看最近幾週時，標籤仍是第幾週
  const out = Array.from({ length: weeks }, (_, i) => ({ week: i + 1 + off, home: 0, pickle: 0, recorded: 0, missing: 0 }));
  trProgramSessions(program, sessions).forEach(s => {
    if (s.status === "skipped") return;
    const o = out[trWeekOf(program, s.date)];
    o.recorded++;
    const m = trNum(s.minutes);
    if (TR_HOME_DONE.includes(s.status)) { if (m !== null && m >= 0) o.home += m; else o.missing++; }
    const pk = trParseJson(s.pickleJson), pm = pk ? trNum(pk.minutes) : null;
    if (pm !== null && pm > 0) o.pickle += pm;
  });
  return out;
}

// ---- RPE 點：居家（TrainingSessions.rpe）與打球（pickleJson.rpe）；空白不畫 ----
function trainingRpePoints(program, sessions) {
  const pts = [];
  trProgramSessions(program, sessions).forEach(s => {
    if (s.status === "skipped") return;
    const wi = trWeekOf(program, s.date), idx = trDaysBetween(String(program.startDate), String(s.date));
    const flex = isFlexProgram(program), menu = flex ? TRAINING_FLEX_MENU[s.templateId] : null;
    const cap = flex ? (menu ? menu.rpeCap : null) : TRAINING_PHASES[wi] ? TRAINING_PHASES[wi].rpeCap : null; // 新制：每個大項自己的上限
    const week = wi + 1 + (Number(program.weekOffset) || 0);
    const rpe = trNum(s.rpe);
    if (rpe !== null && rpe >= 0 && rpe <= 10) {
      pts.push({ date: String(s.date), idx, week, kind: "home", rpe, templateId: s.templateId || "", over: cap !== null && (flex || TR_STRENGTH_DAYS.includes(s.templateId)) && rpe > cap });
    }
    const pk = trParseJson(s.pickleJson), prpe = pk ? trNum(pk.rpe) : null;
    if (prpe !== null && prpe >= 0 && prpe <= 10) pts.push({ date: String(s.date), idx, week, kind: "pickle", rpe: prpe, templateId: "", over: false });
  });
  return pts;
}

// ---- 足底疼痛：每天一格 { morning, before, after }，沒填＝null ----
function trainingPainSeries(program, sessions) {
  const n = (Number(program && program.weeks) || 8) * 7;
  const out = Array.from({ length: n }, () => ({ morning: null, before: null, after: null }));
  trProgramSessions(program, sessions).forEach(s => {
    const i = trDaysBetween(String(program.startDate), String(s.date));
    if (i < 0 || i >= n) return;
    out[i] = { morning: trNum(s.painMorning), before: trNum(s.painBefore), after: trNum(s.painAfter) };
  });
  return out;
}
// 把一條序列切成連續的段（缺值處斷開）：[[{i,v},…], …]
function trSegments(values) {
  const segs = [];
  let cur = [];
  values.forEach((v, i) => {
    if (v === null) { if (cur.length) segs.push(cur); cur = []; } else cur.push({ i, v });
  });
  if (cur.length) segs.push(cur);
  return segs;
}

// ---- 菜單時間分布：依各站秒數 × 動作類別。標準週＝A–E 各一次、原定菜單（不含降量）----
function trainingCategorySeconds() {
  const byTemplate = {}, weekly = {};
  Object.keys(WORKOUT_TEMPLATES).forEach(id => {
    const plan = buildDayPlan(id, "normal"), cat = {};
    plan.items.forEach(it => {
      if (it.removed) return;
      const c = EXERCISES[it.id].category;
      cat[c] = (cat[c] || 0) + (it.perRound ? (plan.stationSec || 0) * plan.rounds : (it.seconds || 0));
    });
    byTemplate[id] = cat;
    Object.entries(cat).forEach(([k, v]) => { weekly[k] = (weekly[k] || 0) + v; });
  });
  return { byTemplate, weekly };
}

// ---- 成果測試比較 ----
// 每個測試項目一個欄位組；單腳站拆左右。conditions 只比對跟該測試有關的欄位。
const TR_TEST_COND = {
  chairStand: ["shoes", "chair"], singleLeg: ["shoes", "support"], twoBall: ["ball"], wallCatch: ["ball"], lateralStick: ["shoes"], crossCatch: ["shoes", "ball"],
};
const TR_COND_LABEL = { shoes: "鞋子", chair: "椅高", ball: "球種", support: "單腳站支撐" };
const TR_SUPPORT_LABEL = { none: "不扶", finger: "指尖輕扶", hand: "扶椅" };

function trainingTestComparison(tests, programId, weeks) {
  const rows = (tests || []).filter(r => r.programId === programId);
  return PERFORMANCE_TESTS.map(t => {
    const sides = t.perSide ? ["L", "R"] : [""];
    const valueOf = (w, side) => {
      const r = rows.find(x => Number(x.weekIndex) === w && x.testKey === t.key && String(x.side || "") === side);
      return r ? trNum(r.value) : null;
    };
    const series = sides.map(side => {
      const vals = weeks.map(w => valueOf(w, side));
      const first = vals[0];
      let lastIdx = -1;
      vals.forEach((v, i) => { if (v !== null) lastIdx = i; });
      // 只有 W1 與之後某一次都有值才算變化；缺值不是進步
      const diff = first !== null && lastIdx > 0 ? Math.round((vals[lastIdx] - first) * 10) / 10 : null;
      return { side, label: side === "L" ? "左腳" : side === "R" ? "右腳" : "", values: vals, diff, toWeek: diff === null ? null : weeks[lastIdx] };
    });
    // 測量條件：只看「有測到值的週」
    const measured = weeks.filter(w => sides.some(s => valueOf(w, s) !== null));
    const condOf = w => {
      const r = rows.find(x => Number(x.weekIndex) === w && x.testKey === t.key);
      return (r ? trParseJson(r.conditionsJson) : null) || {};
    };
    const differs = [], missing = [];
    (TR_TEST_COND[t.key] || []).forEach(f => {
      const vs = measured.map(w => String(condOf(w)[f] || ""));
      const filled = vs.filter(Boolean);
      if (new Set(filled).size > 1) differs.push(TR_COND_LABEL[f]);
      else if (filled.length && filled.length < vs.length) missing.push(TR_COND_LABEL[f]);
    });
    return { key: t.key, label: t.label, unit: t.unit, max: t.max || null, series, differs, missing, measuredWeeks: measured };
  });
}

// ====== 新制：每週統計、跨期測試 ======
// 一次開 52 週，圖只看到 lastWeek 為止的 8 週：回傳可以直接丟給上面那些圖表函式的「小計畫」。
// 進行中不滿 8 週時後面留空；ended（已結束的計畫）就停在 lastWeek，不畫沒練的週。
function flexStatsWindow(program, lastWeek, ended = false, size = 8) {
  const total = Number(program.weeks) || 52, first = Math.max(1, Math.min(lastWeek, total) - size + 1);
  return { ...program, startDate: trDateAdd(String(program.startDate), (first - 1) * 7), weeks: Math.min(size, (ended ? Math.min(lastWeek, total) : total) - first + 1), weekOffset: first - 1 };
}
// 每週：居家次數、各大項次數、打球次數、RPE 超過大項上限幾次、足底疼痛最高（沒記＝null，不是 0）
function flexStatRows(win, sessions, today) {
  const out = Array.from({ length: Number(win.weeks) }, (_, i) => ({ week: i + 1 + (win.weekOffset || 0), start: trDateAdd(String(win.startDate), i * 7), home: 0, balls: 0, cats: {}, over: 0, painMax: null }));
  trProgramSessions(win, sessions).forEach(s => {
    const o = out[trWeekOf(win, s.date)], menu = TRAINING_FLEX_MENU[s.templateId], pk = trParseJson(s.pickleJson);
    if (TR_HOME_DONE.includes(s.status) && menu) {
      o.home++; o.cats[s.templateId] = (o.cats[s.templateId] || 0) + 1;
      if (trNum(s.rpe) !== null && trNum(s.rpe) > menu.rpeCap) o.over++;
    }
    if (s.status !== "skipped" && pk && trNum(pk.minutes) > 0) o.balls++;
    [s.painMorning, s.painBefore, s.painAfter].map(trNum).filter(v => v !== null).forEach(v => { o.painMax = Math.max(o.painMax === null ? 0 : o.painMax, v); });
  });
  return out.filter(o => o.start <= today);
}

// 跨期測試：這份計畫和更早的計畫，依日期排成一條。
// 基準＝這份計畫之前最後一次測到的值（第一期 W8），之前沒測過就用第一次。upto（選填）只看到那一天。
function trainingTestSeries(tests, programs, programId, upto) {
  const cur = (programs || []).find(p => p.id === programId);
  if (!cur) return [];
  // 更早的計畫：開始日比較早；同一天開始的看建立順序（Sheet 由上到下）
  const at = programs.indexOf(cur), ids = programs.filter((p, i) => String(p.startDate) < String(cur.startDate) || (String(p.startDate) === String(cur.startDate) && i <= at)).map(p => p.id);
  const rows = (tests || []).filter(r => ids.includes(r.programId) && trNum(r.value) !== null && (!upto || String(r.date) <= upto));
  const retired = PERFORMANCE_TESTS.filter(t => !FLEX_TESTS.some(x => x.key === t.key)).map(t => ({ ...t, retired: true }));
  return FLEX_TESTS.concat(retired).map(t => {
    const series = (t.perSide ? ["L", "R"] : [""]).map(side => {
      const points = rows.filter(r => r.testKey === t.key && String(r.side || "") === side)
        .map(r => ({ date: String(r.date), value: trNum(r.value), week: Number(r.weekIndex), programId: r.programId, cond: trParseJson(r.conditionsJson) || {} }))
        .sort((a, b) => a.date.localeCompare(b.date) || a.week - b.week);
      const before = points.filter(p => p.programId !== programId);
      const base = before.length ? before[before.length - 1] : points[0] || null, latest = points[points.length - 1] || null;
      const comparable = base && latest && latest !== base;
      const conds = TR_TEST_COND[t.key] || [], fields = comparable ? conds : [], filled = f => points.slice(-8).map(p => String(p.cond[f] || "")).filter(Boolean);
      return { side, label: side === "L" ? "左腳" : side === "R" ? "右腳" : "", points, base, latest,
        prev: points.length > 1 ? points[points.length - 2] : null,
        diff: comparable ? Math.round((latest.value - base.value) * 10) / 10 : null,
        differs: fields.filter(f => base.cond[f] && latest.cond[f] && String(base.cond[f]) !== String(latest.cond[f])).map(f => TR_COND_LABEL[f]),
        // 圖上那幾次（最近 8 次）之間的條件：有不同、有的沒記
        mixed: conds.filter(f => new Set(filled(f)).size > 1).map(f => TR_COND_LABEL[f]),
        missing: conds.filter(f => filled(f).length && filled(f).length < points.slice(-8).length).map(f => TR_COND_LABEL[f]) };
    });
    return { key: t.key, label: t.label, unit: t.unit, max: t.max || null, note: t.note || "", retired: !!t.retired, series };
  });
}

// ---- InBody 四肢分段 ----
const INBODY_SEG_PARTS = [["ArmL", "左手"], ["ArmR", "右手"], ["Trunk", "軀幹"], ["LegL", "左腿"], ["LegR", "右腿"]];
const INBODY_SEG_KINDS = ["muscle", "ref", "fat"]; // 欄位：muscleArmL、refArmL、fatArmL…
const INBODY_SEGMENT_KEYS = INBODY_SEG_KINDS.flatMap(k => INBODY_SEG_PARTS.map(([p]) => k + p));

function inbodySegments(row) {
  const out = { muscle: {}, ref: {}, fat: {} };
  INBODY_SEG_KINDS.forEach(k => INBODY_SEG_PARTS.forEach(([p]) => { out[k][p] = row ? trNum(row[k + p]) : null; }));
  return out;
}
function hasInbodySegments(row) {
  return !!row && INBODY_SEGMENT_KEYS.some(k => trNum(row[k]) !== null);
}
// 有分段資料的紀錄，日期新的在前（同一天只會有一列）
function inbodySegmentRows(readings) {
  return (readings || []).filter(hasInbodySegments).sort((a, b) => String(b.date).localeCompare(String(a.date)));
}
// 左右比較：{ left, right, diff（左−右）, pct（差距占較大那邊的 %）}；缺一邊 → null
function segmentSymmetry(left, right) {
  if (left === null || right === null || left === undefined || right === undefined) return null;
  const big = Math.max(left, right);
  return { left, right, diff: Math.round((left - right) * 100) / 100, pct: big > 0 ? Math.round(Math.abs(left - right) / big * 1000) / 10 : 0 };
}
// 分區脂肪占五區加總的比例；五區沒填滿就不算（加總不完整，比例會誤導）
function segmentFatShares(fat) {
  const vals = INBODY_SEG_PARTS.map(([p]) => fat[p]);
  if (vals.some(v => v === null || v === undefined)) return null;
  const sum = vals.reduce((a, b) => a + b, 0);
  return { sum: Math.round(sum * 100) / 100, shares: vals.map(v => (sum > 0 ? v / sum : 0)) };
}

// ====== SVG ======
const TRS_NS = 'xmlns="http://www.w3.org/2000/svg"';
function trsNiceMax(v, steps) { return steps.find(s => s >= v) || Math.ceil(v / steps[steps.length - 1]) * steps[steps.length - 1]; }
function trsSvg(w, h, label, inner) {
  return `<svg ${TRS_NS} viewBox="0 0 ${w} ${h}" class="bp-svg tr-svg" role="img" aria-label="${escapeHtml(label)}">${inner}</svg>`;
}
function trsLegend(items) {
  return `<div class="tr-chart-legend">${items.map(([icon, text]) => `<span class="tr-lg"><svg ${TRS_NS} viewBox="0 0 20 14" width="20" height="14" aria-hidden="true">${icon}</svg>${escapeHtml(text)}</span>`).join("")}</div>`;
}
// 共用：以天為 x 軸（program 全期）、0–10 的 y 軸＋週分隔與標籤
function trsDayAxes(weeks, W, H, ml, mr, mt, mb, ymax, off = 0) {
  const days = weeks * 7, pw = W - ml - mr, ph = H - mt - mb;
  const x = d => ml + (d + 0.5) / days * pw, xEdge = d => ml + d / days * pw;
  const y = v => mt + ph - v / ymax * ph;
  let s = "";
  for (let v = 0; v <= ymax; v += 2) s += `<line x1="${ml}" y1="${y(v)}" x2="${W - mr}" y2="${y(v)}" class="bp-grid"></line><text x="${ml - 6}" y="${y(v)}" class="bp-axis-label" text-anchor="end" dominant-baseline="middle">${v}</text>`;
  for (let w = 0; w < weeks; w++) {
    if (w > 0) s += `<line x1="${xEdge(w * 7)}" y1="${mt}" x2="${xEdge(w * 7)}" y2="${mt + ph}" class="bp-grid" stroke-dasharray="2 3"></line>`;
    s += `<text x="${xEdge(w * 7 + 3.5)}" y="${H - 10}" class="bp-axis-label" text-anchor="middle">W${w + 1 + off}</text>`;
  }
  return { s, x, y, xEdge, days, pw, ph };
}
const TRS_DIAMOND = (cx, cy, r) => `${cx},${cy - r} ${cx + r},${cy} ${cx},${cy + r} ${cx - r},${cy}`;

// 八週 RPE：每週計畫上限（階梯線）＋實際 RPE（居家＝圓點、打球＝菱形）；超過上限的居家點外面多一圈
function trainingRpeChart(program, points) {
  const weeks = Number(program.weeks) || 8, W = 400, H = 220, flex = isFlexProgram(program);
  const a = trsDayAxes(weeks, W, H, 30, 10, 12, 28, 10, Number(program.weekOffset) || 0);
  let s = a.s;
  // 上限階梯（新制的上限跟著大項走，不畫線，只圈出超過的點）
  let d = "";
  for (let w = 0; w < (flex ? 0 : weeks); w++) {
    const cap = TRAINING_PHASES[w] ? TRAINING_PHASES[w].rpeCap : null;
    if (cap === null) continue;
    d += `${d ? "L" : "M"}${a.xEdge(w * 7)},${a.y(cap)} L${a.xEdge(w * 7 + 7)},${a.y(cap)} `;
    s += `<text x="${a.xEdge(w * 7 + 3.5)}" y="${a.y(cap) - 5}" class="tr-svg-dim" text-anchor="middle">≤${cap}</text>`;
  }
  if (d) s += `<path d="${d}" fill="none" stroke="var(--text)" stroke-width="2" stroke-linejoin="round"><title>每週計畫 RPE 上限</title></path>`;
  points.forEach(p => {
    const cx = a.x(p.idx), cy = a.y(p.rpe), kind = p.kind === "home" ? "居家" : "打球";
    const tip = `<title>${fmtDayShort(p.date)} ${kind} RPE ${p.rpe}${p.over ? `（超過${flex ? "這個大項的" : "當週"}上限）` : ""}</title>`;
    if (p.kind === "home") {
      s += `<circle cx="${cx}" cy="${cy}" r="4.5" fill="var(--series-systolic)" stroke="var(--card-bg)" stroke-width="1.5">${tip}</circle>`;
      if (p.over) s += `<circle cx="${cx}" cy="${cy}" r="8" fill="none" stroke="var(--danger)" stroke-width="2"></circle>`;
    } else s += `<polygon points="${TRS_DIAMOND(cx, cy, 6.5)}" fill="var(--brass)" stroke="var(--card-bg)" stroke-width="1.5">${tip}</polygon>`;
  });
  const nHome = points.filter(p => p.kind === "home").length, nPk = points.length - nHome, over = points.filter(p => p.over).length;
  return { svg: trsSvg(W, H, `${flex ? "最近幾週" : "八週"} RPE：居家 ${nHome} 筆、打球 ${nPk} 筆，${flex ? "超過大項上限的有外圈" : "每週計畫上限為階梯線"}`, s), nHome, nPk, over,
    legend: trsLegend([
      ...(flex ? [] : [[`<line x1="0" y1="7" x2="20" y2="7" stroke="var(--text)" stroke-width="2"/>`, "計畫上限（主要肌力日）"]]),
      [`<circle cx="10" cy="7" r="4.5" fill="var(--series-systolic)"/>`, "居家 RPE"],
      [`<polygon points="${TRS_DIAMOND(10, 7, 6.5)}" fill="var(--brass)"/>`, "打球 RPE"],
      [`<circle cx="10" cy="7" r="4" fill="none" stroke="var(--danger)" stroke-width="2"/>`, "居家超過上限"],
    ]) };
}

// 每週分鐘：居家（實心）＋打球（斜線）堆疊；沒有紀錄的週標「—」
function trainingMinutesChart(stats) {
  const W = 400, H = 220, ml = 36, mr = 10, mt = 20, mb = 28, pw = W - ml - mr, ph = H - mt - mb;
  const max = trsNiceMax(Math.max(0, ...stats.map(w => w.home + w.pickle)), [60, 120, 180, 240, 300, 360, 480, 600]);
  const y = v => mt + ph - v / max * ph, slot = pw / stats.length, bw = slot * 0.56;
  let s = `<defs><pattern id="trsHatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" fill="var(--brass)" opacity="0.25"/><line x1="0" y1="0" x2="0" y2="6" stroke="var(--brass)" stroke-width="3"/></pattern></defs>`;
  const step = max / 4;
  for (let i = 0; i <= 4; i++) s += `<line x1="${ml}" y1="${y(step * i)}" x2="${W - mr}" y2="${y(step * i)}" class="bp-grid"></line><text x="${ml - 6}" y="${y(step * i)}" class="bp-axis-label" text-anchor="end" dominant-baseline="middle">${Math.round(step * i)}</text>`;
  stats.forEach((w, i) => {
    const x0 = ml + i * slot + (slot - bw) / 2, cx = x0 + bw / 2;
    s += `<text x="${cx}" y="${H - 10}" class="bp-axis-label" text-anchor="middle">W${w.week}</text>`;
    if (!w.recorded) { s += `<text x="${cx}" y="${y(0) - 5}" class="tr-svg-dim" text-anchor="middle">—</text>`; return; }
    const total = w.home + w.pickle;
    if (w.home > 0) s += `<rect x="${x0}" y="${y(w.home)}" width="${bw}" height="${y(0) - y(w.home)}" fill="var(--series-systolic)"><title>W${w.week} 居家 ${w.home} 分鐘</title></rect>`;
    if (w.pickle > 0) s += `<rect x="${x0}" y="${y(total)}" width="${bw}" height="${y(w.home) - y(total)}" fill="url(#trsHatch)" stroke="var(--brass)" stroke-width="1"><title>W${w.week} 打球 ${w.pickle} 分鐘</title></rect>`;
    s += `<text x="${cx}" y="${y(total) - 5}" class="tr-svg-text" text-anchor="middle">${w.missing ? (total ? `${total}+?` : "?") : total}${w.missing ? `<title>W${w.week} 有 ${w.missing} 天完成但沒填分鐘</title>` : ""}</text>`;
  });
  return { svg: trsSvg(W, H, "每週運動分鐘：居家與打球堆疊", s),
    legend: trsLegend([[`<rect x="2" y="2" width="16" height="10" fill="var(--series-systolic)"/>`, "居家"], [`<rect x="2" y="2" width="16" height="10" fill="url(#trsHatch)" stroke="var(--brass)"/>`, "打球"]]) };
}

// 足底疼痛：晨起（圓、實線）／練前（方、虛線）／練後（三角、點線）；空白＝斷點；3、5 兩條線對應評估門檻
function trainingPainChart(program, series) {
  const weeks = Number(program.weeks) || 8, W = 400, H = 220;
  const a = trsDayAxes(weeks, W, H, 30, 10, 12, 28, 10, Number(program.weekOffset) || 0);
  let s = a.s;
  [[3, "3 降量"], [5, "5 休息"]].forEach(([v, t]) => {
    s += `<line x1="30" y1="${a.y(v)}" x2="${W - 10}" y2="${a.y(v)}" stroke="var(--status-serious)" stroke-width="1" stroke-dasharray="5 3" opacity="0.8"></line><text x="${W - 12}" y="${a.y(v) - 3}" class="tr-svg-dim" text-anchor="end">${t}</text>`;
  });
  const defs = [
    ["morning", "晨起", "var(--series-diastolic)", "", (cx, cy, c, t) => `<circle cx="${cx}" cy="${cy}" r="3.8" fill="${c}" stroke="var(--card-bg)" stroke-width="1">${t}</circle>`],
    ["before", "練前", "var(--brass)", "6 3", (cx, cy, c, t) => `<rect x="${cx - 3.6}" y="${cy - 3.6}" width="7.2" height="7.2" fill="${c}" stroke="var(--card-bg)" stroke-width="1">${t}</rect>`],
    ["after", "練後", "var(--series-systolic)", "1.5 3", (cx, cy, c, t) => `<polygon points="${cx},${cy - 4.8} ${cx + 4.4},${cy + 3.4} ${cx - 4.4},${cy + 3.4}" fill="${c}" stroke="var(--card-bg)" stroke-width="1">${t}</polygon>`],
  ];
  const counts = {};
  defs.forEach(([key, name, color, dash, mark]) => {
    const vals = series.map(d => d[key]);
    counts[key] = vals.filter(v => v !== null).length;
    trSegments(vals).forEach(seg => {
      if (seg.length > 1) s += `<path d="${seg.map((p, i) => `${i ? "L" : "M"}${a.x(p.i)},${a.y(p.v)}`).join(" ")}" fill="none" stroke="${color}" stroke-width="1.8" ${dash ? `stroke-dasharray="${dash}"` : ""}></path>`;
    });
    vals.forEach((v, i) => { if (v !== null) s += mark(a.x(i), a.y(v), color, `<title>${fmtDayShort(trDateAdd(String(program.startDate), i))} ${name}疼痛 ${v}</title>`); });
  });
  return { svg: trsSvg(W, H, `足底疼痛趨勢：晨起 ${counts.morning} 筆、練前 ${counts.before} 筆、練後 ${counts.after} 筆；空白不畫`, s), counts,
    legend: trsLegend([
      [`<line x1="0" y1="7" x2="20" y2="7" stroke="var(--series-diastolic)" stroke-width="2"/><circle cx="10" cy="7" r="3.8" fill="var(--series-diastolic)"/>`, "晨起"],
      [`<line x1="0" y1="7" x2="20" y2="7" stroke="var(--brass)" stroke-width="2" stroke-dasharray="6 3"/><rect x="6.4" y="3.4" width="7.2" height="7.2" fill="var(--brass)"/>`, "練前"],
      [`<line x1="0" y1="7" x2="20" y2="7" stroke="var(--series-systolic)" stroke-width="2" stroke-dasharray="1.5 3"/><polygon points="10,2.2 14.4,10.4 5.6,10.4" fill="var(--series-systolic)"/>`, "練後"],
    ]) };
}

// 菜單時間分布：每套菜單一條橫向堆疊長條＋標準週合計；類別名稱與分鐘列在下面（不靠顏色分辨）
const TRS_CAT_FILL = {
  lower: "var(--series-systolic)", hipCore: "var(--series-pulse)", reaction: "var(--pop)", upper: "var(--brass)", mobility: "var(--text-dim)", cardio: "var(--ok)", warmup: "url(#trsCatHatch)",
};
function trainingCategoryChart(dist) {
  const ids = Object.keys(dist.byTemplate), W = 400, rowH = 30, ml = 64, mr = 12, mt = 6;
  const rows = ids.map(id => [id, dist.byTemplate[id]]).concat([["週", dist.weekly]]);
  const pw = W - ml - mr, H = mt + rows.length * rowH + 4;
  let s = `<defs><pattern id="trsCatHatch" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="5" height="5" fill="var(--card-bg)"/><line x1="0" y1="0" x2="0" y2="5" stroke="var(--text-dim)" stroke-width="2"/></pattern></defs>`;
  rows.forEach(([id, cat], r) => {
    const y0 = mt + r * rowH;
    s += `<text x="${ml - 8}" y="${y0 + 11}" class="tr-svg-text" text-anchor="end" dominant-baseline="middle">${id === "週" ? "每週合計" : id + " 菜單"}</text>`;
    let x = ml;
    const rowSec = Object.values(cat).reduce((a, b) => a + b, 0); // 每一列都拉滿：看的是各類別占這套菜單的比例
    Object.keys(TRAINING_CATEGORIES).forEach(k => {
      const sec = cat[k] || 0;
      if (!sec) return;
      const w = sec / rowSec * pw;
      s += `<rect x="${x}" y="${y0}" width="${w}" height="22" fill="${TRS_CAT_FILL[k]}" stroke="var(--card-bg)" stroke-width="1"><title>${escapeHtml(TRAINING_CATEGORIES[k])} ${Math.round(sec / 60 * 10) / 10} 分鐘</title></rect>`;
      if (w > 26) s += `<text x="${x + w / 2}" y="${y0 + 11}" class="tr-svg-bar" text-anchor="middle" dominant-baseline="middle">${Math.round(sec / 60 * 10) / 10}</text>`;
      x += w;
    });
  });
  const total = Object.values(dist.weekly).reduce((a, b) => a + b, 0);
  const list = Object.keys(TRAINING_CATEGORIES).filter(k => dist.weekly[k]).map(k => {
    const sec = dist.weekly[k];
    return `<li><svg ${TRS_NS} viewBox="0 0 14 14" width="14" height="14" aria-hidden="true"><rect x="1" y="1" width="12" height="12" fill="${TRS_CAT_FILL[k]}" stroke="var(--border)"/></svg>${escapeHtml(TRAINING_CATEGORIES[k])}：${Math.round(sec / 60 * 10) / 10} 分鐘／週（${Math.round(sec / total * 100)}%）</li>`;
  }).join("");
  return { svg: trsSvg(W, H, "各套菜單依動作類別的時間分布（分鐘）", s), list: `<ul class="tr-cat-list">${list}</ul>`, total };
}

// 成果測試：每項一張小圖，W1／W4／W8 並排；單腳站左右各一組；沒測的週不畫柱、標「—」
function trainingTestCharts(comparison, weeks) {
  return comparison.map(c => {
    const W = 300, H = 150, ml = 8, mr = 8, mt = 18, mb = 34, pw = W - ml - mr, ph = H - mt - mb;
    const all = c.series.flatMap(sr => sr.values).filter(v => v !== null);
    const max = c.max || trsNiceMax(Math.max(1, ...all), [5, 10, 15, 20, 30, 40, 50, 60]);
    const y = v => mt + ph - v / max * ph;
    const groups = c.series.length, gw = pw / groups, bw = Math.min(30, gw / (weeks.length + 1));
    let s = `<line x1="${ml}" y1="${y(0)}" x2="${W - mr}" y2="${y(0)}" stroke="var(--border)"></line>`;
    if (c.max) s += `<line x1="${ml}" y1="${y(c.max)}" x2="${W - mr}" y2="${y(c.max)}" class="bp-grid" stroke-dasharray="3 3"></line><text x="${W - mr}" y="${y(c.max) - 3}" class="tr-svg-dim" text-anchor="end">上限 ${c.max}</text>`;
    c.series.forEach((sr, g) => {
      const gx = ml + g * gw, total = bw * weeks.length + 6 * (weeks.length - 1), start = gx + (gw - total) / 2;
      sr.values.forEach((v, i) => {
        const x0 = start + i * (bw + 6), cx = x0 + bw / 2, op = [0.35, 0.65, 1][i] || 1;
        s += `<text x="${cx}" y="${H - mb + 12}" class="bp-axis-label" text-anchor="middle">W${weeks[i]}</text>`;
        if (v === null) { s += `<text x="${cx}" y="${y(0) - 4}" class="tr-svg-dim" text-anchor="middle">—</text>`; return; }
        s += `<rect x="${x0}" y="${y(v)}" width="${bw}" height="${Math.max(1, y(0) - y(v))}" fill="var(--series-systolic)" opacity="${op}" stroke="var(--series-systolic)"><title>${escapeHtml(c.label)}${sr.label ? " " + sr.label : ""} W${weeks[i]}：${v} ${escapeHtml(c.unit)}</title></rect><text x="${cx}" y="${y(v) - 4}" class="tr-svg-text" text-anchor="middle">${v}</text>`;
      });
      if (sr.label) s += `<text x="${gx + gw / 2}" y="${H - 6}" class="tr-svg-text" text-anchor="middle">${sr.label}</text>`;
    });
    const changes = c.series.map(sr => sr.diff === null ? `${sr.label}變化：—` : `${sr.label}W${weeks[0]}→W${sr.toWeek}：${sr.diff > 0 ? "+" : ""}${sr.diff}${sr.diff === 0 ? "（持平）" : sr.diff > 0 ? "（較高）" : "（較低）"}`).join("　");
    const warn = (c.differs.length ? `⚠ 測量條件不同（${c.differs.join("、")}），變化僅供參考。` : "") + (c.missing.length ? ` 有幾週沒記${c.missing.join("、")}。` : "");
    return `<figure class="tr-test-fig"><figcaption class="tr-fig-title">${escapeHtml(c.label)}<span class="tr-unit">${escapeHtml(c.unit)}</span></figcaption>${trsSvg(W, H, `${c.label}：${c.series.map(sr => `${sr.label}${sr.values.map((v, i) => `W${weeks[i]} ${v === null ? "沒測" : v}`).join("、")}`).join("；")}`, s)}<div class="tr-info-line">${escapeHtml(changes)}</div>${warn ? `<div class="tr-cond-warn">${escapeHtml(warn)}</div>` : ""}</figure>`;
  }).join("");
}

// 跨期測試趨勢：每項一張小圖，橫軸是測試日期（間距一樣寬，不按天數）；左腳圓點實線、右腳方點虛線；最多畫最近 8 次
function trainingTestTrendChart(c) {
  const dates = [...new Set(c.series.flatMap(s => s.points.map(p => p.date)))].sort().slice(-8);
  if (!dates.length) return "";
  const W = 300, H = 150, ml = 16, mr = 16, mt = 22, mb = 24, pw = W - ml - mr, ph = H - mt - mb;
  const vals = c.series.flatMap(s => s.points.filter(p => dates.includes(p.date)).map(p => p.value));
  const max = c.max || trsNiceMax(Math.max(1, ...vals), [5, 10, 15, 20, 30, 40, 50, 60]);
  const x = i => ml + (dates.length === 1 ? pw / 2 : i / (dates.length - 1) * pw), y = v => mt + ph - v / max * ph;
  let s = `<line x1="${ml - 8}" y1="${y(0)}" x2="${W - mr + 8}" y2="${y(0)}" stroke="var(--border)"></line>`;
  if (c.max) s += `<line x1="${ml - 8}" y1="${y(c.max)}" x2="${W - mr + 8}" y2="${y(c.max)}" class="bp-grid" stroke-dasharray="3 3"></line>`;
  const every = Math.ceil(dates.length / 5);
  dates.forEach((d, i) => { if ((dates.length - 1 - i) % every === 0) s += `<text x="${x(i)}" y="${H - 6}" class="bp-axis-label" text-anchor="middle">${fmtDayShort(d)}</text>`; });
  c.series.forEach((sr, k) => {
    const color = k ? "var(--brass)" : "var(--series-systolic)";
    const pts = sr.points.filter(p => dates.includes(p.date)).map(p => ({ ...p, i: dates.indexOf(p.date) }));
    if (pts.length > 1) s += `<path d="${pts.map((p, i) => `${i ? "L" : "M"}${x(p.i)},${y(p.value)}`).join(" ")}" fill="none" stroke="${color}" stroke-width="1.8" ${k ? `stroke-dasharray="6 3"` : ""}></path>`;
    pts.forEach((p, i) => {
      const cx = x(p.i), cy = y(p.value), tip = `<title>${fmtDayShort(p.date)} ${escapeHtml(c.label)}${sr.label ? " " + sr.label : ""}：${p.value} ${escapeHtml(c.unit)}</title>`;
      s += k ? `<rect x="${cx - 4}" y="${cy - 4}" width="8" height="8" fill="${color}" stroke="var(--card-bg)" stroke-width="1">${tip}</rect>` : `<circle cx="${cx}" cy="${cy}" r="4.4" fill="${color}" stroke="var(--card-bg)" stroke-width="1">${tip}</circle>`;
      if (pts.length <= 5 || i === 0 || i === pts.length - 1) s += `<text x="${cx}" y="${k ? Math.min(cy + 16, y(0) - 2) : cy - 8}" class="tr-svg-text" text-anchor="middle">${p.value}</text>`;
    });
  });
  const legend = c.series.length > 1 ? trsLegend([[`<line x1="0" y1="7" x2="20" y2="7" stroke="var(--series-systolic)" stroke-width="2"/><circle cx="10" cy="7" r="4.2" fill="var(--series-systolic)"/>`, "左腳"], [`<line x1="0" y1="7" x2="20" y2="7" stroke="var(--brass)" stroke-width="2" stroke-dasharray="6 3"/><rect x="6" y="3" width="8" height="8" fill="var(--brass)"/>`, "右腳"]]) : "";
  const differs = [...new Set(c.series.flatMap(sr => sr.differs))], mixed = [...new Set(c.series.flatMap(sr => sr.mixed))].filter(x => !differs.includes(x)), missing = [...new Set(c.series.flatMap(sr => sr.missing))];
  const warn = (differs.length ? `⚠ 測量條件不同（${differs.join("、")}），變化僅供參考。` : "") + (mixed.length ? `⚠ 中間有幾次條件不同（${mixed.join("、")}），趨勢僅供參考。` : "") + (missing.length ? `有幾次沒記${missing.join("、")}。` : "");
  return `<figure class="tr-test-fig"><figcaption class="tr-fig-title">${escapeHtml(c.label)}${c.retired ? "（停測）" : ""}<span class="tr-unit">${escapeHtml(c.unit)}</span></figcaption>${trsSvg(W, H, `${c.label}：${c.series.map(sr => sr.label + sr.points.map(p => `${fmtDayShort(p.date)} ${p.value}`).join("、")).join("；")}`, s)}${legend}${warn ? `<p class="tr-info-line">${escapeHtml(warn)}</p>` : ""}</figure>`;
}

// ====== 身體（四肢分段）======
const TRS_PART_COLOR = { ArmL: "var(--series-systolic)", ArmR: "var(--series-diastolic)", Trunk: "var(--series-pulse)", LegL: "var(--brass)", LegR: "var(--text-dim)" };
const TRS_PART_NAME = Object.fromEntries(INBODY_SEG_PARTS);
const trsFmt = v => (v === null || v === undefined ? "—" : String(Math.round(v * 100) / 100));

// 人形分區圖（正面：畫面左側是被量者的右側）。每區標出肌肉量與（有的話）儀器參考值
function bodyFigureSvg(seg) {
  const box = (p, x, y, w, h, rx) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="var(--accent-soft)" stroke="var(--text)" stroke-width="1.6"><title>${TRS_PART_NAME[p]}：肌肉量 ${trsFmt(seg.muscle[p])} kg</title></rect>`;
  const lbl = (p, x, y, anchor) => `<text x="${x}" y="${y}" class="tr-svg-text" text-anchor="${anchor}">${TRS_PART_NAME[p]}</text><text x="${x}" y="${y + 15}" class="tr-svg-big" text-anchor="${anchor}">${seg.muscle[p] === null ? "—" : trsFmt(seg.muscle[p]) + " kg"}</text>${seg.ref[p] !== null ? `<text x="${x}" y="${y + 29}" class="tr-svg-dim" text-anchor="${anchor}">參考 ${trsFmt(seg.ref[p])}%</text>` : ""}`;
  let s = `<circle cx="160" cy="34" r="22" fill="var(--accent-soft)" stroke="var(--text)" stroke-width="1.6"></circle>`;
  s += box("Trunk", 120, 66, 80, 118, 18) + box("ArmR", 84, 70, 28, 114, 13) + box("ArmL", 208, 70, 28, 114, 13);
  s += box("LegR", 122, 192, 36, 140, 14) + box("LegL", 162, 192, 36, 140, 14);
  s += lbl("Trunk", 160, 104, "middle");
  s += lbl("ArmR", 76, 96, "end") + lbl("ArmL", 244, 96, "start");
  s += lbl("LegR", 114, 244, "end") + lbl("LegL", 206, 244, "start");
  s += `<text x="160" y="352" class="tr-svg-dim" text-anchor="middle">正面圖：畫面左側＝右側身體</text>`;
  return trsSvg(320, 360, "四肢分段肌肉量人形圖：" + INBODY_SEG_PARTS.map(([p, n]) => `${n} ${seg.muscle[p] === null ? "未填" : trsFmt(seg.muscle[p]) + " 公斤"}`).join("、"), s);
}

// 左右肌肉量比較（手、腿各一組）
function bodyPairsSvg(seg) {
  const pairs = [["手", "ArmL", "ArmR"], ["腿", "LegL", "LegR"]];
  const W = 420, ml = 44, pw = W - ml - 80, rowH = 26;
  let s = "", y = 6, text = [];
  pairs.forEach(([name, l, r]) => {
    // 手和腿的量級差很多：各組用自己的比例尺（組內左右同尺，才比得出差異）
    const max = Math.max(1, ...[seg.muscle[l], seg.muscle[r]].filter(v => v !== null)) * 1.15;
    s += `<text x="${ml - 8}" y="${y + 24}" class="tr-svg-text" text-anchor="end" dominant-baseline="middle">${name}</text>`;
    [[l, "左"], [r, "右"]].forEach(([p, side], i) => {
      const v = seg.muscle[p], yy = y + i * rowH;
      if (v === null) s += `<text x="${ml}" y="${yy + 11}" class="tr-svg-dim" dominant-baseline="middle">${side} 未填</text>`;
      else s += `<rect x="${ml}" y="${yy}" width="${v / max * pw}" height="22" fill="${TRS_PART_COLOR[p]}" opacity="${i ? 0.6 : 1}" stroke="${TRS_PART_COLOR[p]}"><title>${TRS_PART_NAME[p]} ${trsFmt(v)} kg</title></rect><text x="${ml + v / max * pw + 6}" y="${yy + 11}" class="tr-svg-text" dominant-baseline="middle">${side} ${trsFmt(v)} kg</text>`;
    });
    const sym = segmentSymmetry(seg.muscle[l], seg.muscle[r]);
    text.push(sym ? `${name}：左 ${sym.left} kg、右 ${sym.right} kg，${sym.diff === 0 ? "左右一樣" : `${sym.diff > 0 ? "左" : "右"}邊多 ${Math.abs(sym.diff)} kg（差 ${sym.pct}%）`}` : `${name}：缺一邊數值，不比較`);
    y += rowH * 2 + 10;
  });
  return { svg: trsSvg(W, y, "左右肌肉量比較：" + text.join("；"), s), text };
}

// 分區相對參考值：儀器給的百分比（不是肌肉占體重 %）；100 的虛線＝儀器的參考基準
function bodyRefSvg(seg) {
  const vals = INBODY_SEG_PARTS.map(([p]) => seg.ref[p]).filter(v => v !== null);
  const max = Math.max(130, ...vals) * 1.05, W = 420, ml = 52, pw = W - ml - 56, rowH = 28, H = 14 + rowH * 5;
  let s = "";
  INBODY_SEG_PARTS.forEach(([p, name], i) => {
    const y = 8 + i * rowH, v = seg.ref[p];
    s += `<text x="${ml - 6}" y="${y + 11}" class="tr-svg-text" text-anchor="end" dominant-baseline="middle">${name}</text>`;
    if (v === null) s += `<text x="${ml}" y="${y + 11}" class="tr-svg-dim" dominant-baseline="middle">未填</text>`;
    else s += `<rect x="${ml}" y="${y}" width="${v / max * pw}" height="22" fill="${TRS_PART_COLOR[p]}" stroke="${TRS_PART_COLOR[p]}" opacity="0.85"><title>${name} 相對參考值 ${trsFmt(v)}%</title></rect><text x="${ml + v / max * pw - 5}" y="${y + 11}" class="tr-svg-bar" text-anchor="end" dominant-baseline="middle">${trsFmt(v)}%</text>`;
  });
  const x100 = ml + 100 / max * pw;
  s += `<line x1="${x100}" y1="2" x2="${x100}" y2="${H - 4}" stroke="var(--text)" stroke-width="1.5" stroke-dasharray="4 3"></line><text x="${x100}" y="${H}" class="tr-svg-dim" text-anchor="middle">100</text>`;
  return trsSvg(W, H + 6, "分區相對參考值（儀器百分比）：" + INBODY_SEG_PARTS.map(([p, n]) => `${n} ${seg.ref[p] === null ? "未填" : trsFmt(seg.ref[p]) + "%"}`).join("、"), s);
}

// 分區脂肪：長條＋環形（占五區加總的比例）
function bodyFatSvg(seg) {
  const vals = INBODY_SEG_PARTS.map(([p]) => seg.fat[p]).filter(v => v !== null);
  const max = Math.max(1, ...vals) * 1.15, W = 420, ml = 52, pw = W - ml - 70, rowH = 28, H = 8 + rowH * 5;
  let bars = "";
  INBODY_SEG_PARTS.forEach(([p, name], i) => {
    const y = 4 + i * rowH, v = seg.fat[p];
    bars += `<text x="${ml - 6}" y="${y + 11}" class="tr-svg-text" text-anchor="end" dominant-baseline="middle">${name}</text>`;
    if (v === null) bars += `<text x="${ml}" y="${y + 11}" class="tr-svg-dim" dominant-baseline="middle">未填</text>`;
    else bars += `<rect x="${ml}" y="${y}" width="${v / max * pw}" height="22" fill="${TRS_PART_COLOR[p]}" stroke="${TRS_PART_COLOR[p]}" opacity="0.85"><title>${name} 脂肪 ${trsFmt(v)}</title></rect><text x="${ml + v / max * pw + 5}" y="${y + 11}" class="tr-svg-text" dominant-baseline="middle">${trsFmt(v)}</text>`;
  });
  const fs = segmentFatShares(seg.fat);
  let donut = "", legend = "";
  if (fs) {
    const R = 46, C = 2 * Math.PI * R;
    let off = 0, ring = "";
    INBODY_SEG_PARTS.forEach(([p, name], i) => {
      const len = fs.shares[i] * C;
      if (len > 0) ring += `<circle cx="60" cy="60" r="${R}" fill="none" stroke="${TRS_PART_COLOR[p]}" stroke-width="22" stroke-dasharray="${len} ${C - len}" stroke-dashoffset="${-off}" transform="rotate(-90 60 60)"><title>${name} ${Math.round(fs.shares[i] * 100)}%</title></circle>`;
      off += len;
    });
    donut = trsSvg(120, 120, "分區脂肪占五區加總的比例：" + INBODY_SEG_PARTS.map(([, n], i) => `${n} ${Math.round(fs.shares[i] * 100)}%`).join("、"), ring + `<text x="60" y="57" class="tr-svg-dim" text-anchor="middle">五區加總</text><text x="60" y="73" class="tr-svg-text" text-anchor="middle">${fs.sum}</text>`);
    legend = `<ul class="tr-cat-list">${INBODY_SEG_PARTS.map(([p, n], i) => `<li><svg ${TRS_NS} viewBox="0 0 14 14" width="14" height="14" aria-hidden="true"><rect x="1" y="1" width="12" height="12" fill="${TRS_PART_COLOR[p]}"/></svg>${n}：${Math.round(fs.shares[i] * 100)}%</li>`).join("")}</ul>`;
  }
  return { bars: trsSvg(W, H, "分區脂肪長條：" + INBODY_SEG_PARTS.map(([p, n]) => `${n} ${seg.fat[p] === null ? "未填" : trsFmt(seg.fat[p])}`).join("、"), bars), donut, legend, complete: !!fs };
}

function fmtDayShort(ds) { return `${Number(ds.slice(5, 7))}/${Number(ds.slice(8, 10))}`; }

// ====== 工具分頁：反應測試統計與圖（螢幕點擊的時間與自己數的次數，不是測得的肢體反應時間）======
const REACTION_SIMPLE_COUNT = 10; // 一組有效測試次數
const REACTION_WAIT_RANGE = [1500, 4000]; // 簡單反應：等待時間（毫秒，隨機）
// 四方向選擇反應：指令間隔（秒）。後端 Code.gs 的 REACTION_CHOICE_MODES 要一致（回歸檢查比對）
const REACTION_CHOICE_LEVELS = { easy: { label: "入門", min: 2.5, max: 4 }, mid: { label: "進階", min: 1.5, max: 2.5 }, fast: { label: "快速", min: 0.9, max: 1.6 } };
const REACTION_CHOICE_SECONDS = 30; // 每回合 30 秒
const REACTION_POSITIONS = ["左上", "右上", "左下", "右下"];
const REACTION_DISCLAIMER = "螢幕點擊反應時間，含裝置延遲，不等於球場反應能力。";

function reactionMedian(arr) {
  const a = arr.slice().sort((x, y) => x - y), m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}
// times＝有效的毫秒數（提前點擊不放進來，只用 falseStarts 計次）；沒有有效測試 → null
function reactionStats(times, falseStarts) {
  const t = (times || []).filter(v => Number.isFinite(v) && v > 0);
  if (!t.length) return null;
  return { n: t.length, avgMs: Math.round(t.reduce((a, b) => a + b, 0) / t.length), bestMs: Math.min(...t), medianMs: Math.round(reactionMedian(t)), falseStarts: Number(falseStarts) || 0 };
}
function reactionWaitMs(rng) { return Math.round(REACTION_WAIT_RANGE[0] + (rng || Math.random)() * (REACTION_WAIT_RANGE[1] - REACTION_WAIT_RANGE[0])); }
// 四方向指令排程：第一個指令在 0 秒，之後每個間隔隨機落在該難度的範圍；位置不會連續兩次一樣。只排「開始時間 < 回合長度」的指令。
function choiceSchedule(level, seconds, rng) {
  const lv = REACTION_CHOICE_LEVELS[level], r = rng || Math.random, out = [];
  if (!lv) return out;
  const total = (seconds || REACTION_CHOICE_SECONDS) * 1000;
  let t = 0, prev = -1;
  while (t < total) {
    let pos = Math.floor(r() * 4);
    if (pos === prev) pos = (pos + 1 + Math.floor(r() * 3)) % 4;
    out.push({ atMs: Math.round(t), pos });
    prev = pos;
    t += (lv.min + r() * (lv.max - lv.min)) * 1000;
  }
  return out;
}
// 某個工具的歷史（由舊到新）；simple 會把 statsJson 展開成 stats
function reactionHistory(reactions, tool) {
  return (reactions || []).filter(r => r.tool === tool)
    .map(r => ({ ...r, stats: trParseJson(r.statsJson) }))
    .sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.createdAt).localeCompare(String(b.createdAt)));
}
function reactionRate(r) { // 選擇反應／拋接的成功率；沒填成功失誤＝null（不是 0）
  const s = trNum(r.success), m = trNum(r.miss);
  return s === null || m === null || s + m === 0 ? null : Math.round(s / (s + m) * 100);
}
// 簡單反應歷史趨勢：每組一個點，平均（實線・圓）與最快（虛線・方）；最近 12 組；數字直接標在點上
function reactionTrendChart(records) {
  const pts = records.filter(r => r.stats && trNum(r.stats.avgMs) !== null).slice(-12);
  if (!pts.length) return { svg: "", legend: "", n: 0 };
  const W = 400, H = 220, ml = 40, mr = 12, mt = 16, mb = 30, pw = W - ml - mr, ph = H - mt - mb;
  const vals = pts.flatMap(r => [r.stats.avgMs, trNum(r.stats.bestMs)]).filter(v => v !== null);
  const lo = Math.max(0, Math.floor(Math.min(...vals) * 0.85 / 50) * 50), hi = Math.max(lo + 100, Math.ceil(Math.max(...vals) * 1.1 / 50) * 50);
  const x = i => ml + (pts.length === 1 ? pw / 2 : i / (pts.length - 1) * pw), y = v => mt + ph - (v - lo) / (hi - lo) * ph;
  let s = "";
  for (let i = 0; i <= 4; i++) { const v = Math.round(lo + (hi - lo) * i / 4); s += `<line x1="${ml}" y1="${y(v)}" x2="${W - mr}" y2="${y(v)}" class="bp-grid"></line><text x="${ml - 6}" y="${y(v)}" class="bp-axis-label" text-anchor="end" dominant-baseline="middle">${v}</text>`; }
  const labelEvery = Math.ceil(pts.length / 6);
  pts.forEach((r, i) => { if (i % labelEvery === 0 || i === pts.length - 1) s += `<text x="${x(i)}" y="${H - 10}" class="bp-axis-label" text-anchor="middle">${fmtDayShort(String(r.date))}</text>`; });
  const series = [
    ["avgMs", "平均", "var(--series-systolic)", "", (cx, cy, c, t) => `<circle cx="${cx}" cy="${cy}" r="4.2" fill="${c}" stroke="var(--card-bg)" stroke-width="1.2">${t}</circle>`, -8],
    ["bestMs", "最快", "var(--brass)", "6 3", (cx, cy, c, t) => `<rect x="${cx - 3.8}" y="${cy - 3.8}" width="7.6" height="7.6" fill="${c}" stroke="var(--card-bg)" stroke-width="1.2">${t}</rect>`, 14],
  ];
  series.forEach(([key, name, color, dash, mark, dy]) => {
    const v = pts.map(r => trNum(r.stats[key]));
    if (pts.length > 1) trSegments(v).forEach(seg => { if (seg.length > 1) s += `<path d="${seg.map((p, i) => `${i ? "L" : "M"}${x(p.i)},${y(p.v)}`).join(" ")}" fill="none" stroke="${color}" stroke-width="1.8" ${dash ? `stroke-dasharray="${dash}"` : ""}></path>`; });
    v.forEach((val, i) => { if (val !== null) { s += mark(x(i), y(val), color, `<title>${fmtDayShort(String(pts[i].date))} ${name} ${val} 毫秒</title>`); if (pts.length <= 8 || i === pts.length - 1) s += `<text x="${x(i)}" y="${y(val) + dy}" class="tr-svg-text" text-anchor="middle">${val}</text>`; } });
  });
  return { n: pts.length, svg: trsSvg(W, H, `簡單反應測試歷史：最近 ${pts.length} 組，平均與最快（毫秒，越低越快）；螢幕點擊時間，含裝置延遲`, s),
    legend: trsLegend([
      [`<line x1="0" y1="7" x2="20" y2="7" stroke="var(--series-systolic)" stroke-width="2"/><circle cx="10" cy="7" r="4.2" fill="var(--series-systolic)"/>`, "平均（毫秒）"],
      [`<line x1="0" y1="7" x2="20" y2="7" stroke="var(--brass)" stroke-width="2" stroke-dasharray="6 3"/><rect x="6.2" y="3.2" width="7.6" height="7.6" fill="var(--brass)"/>`, "最快"],
    ]) };
}
