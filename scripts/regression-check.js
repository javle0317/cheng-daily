// 關鍵邏輯的回歸檢查：node scripts/regression-check.js
// 沒有測試框架，直接把前端／後端的原始碼載進 vm 跑（DOM 用萬用替身，Apps Script 服務用假物件），
// 檢查「改過會壞」的純邏輯：數字解析、跳脫、連續天數、寫入防護、驗血項目驗證。
// 登入、日期切換、匯入的畫面流程需要瀏覽器，見 README「回歸檢查清單」。
process.env.TZ = "Asia/Taipei"; // 行事曆測試的日期運算以台北時間為準
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const root = path.join(__dirname, "..");
const read = f => fs.readFileSync(path.join(root, f), "utf8");

let failed = 0;
function check(name, cond, extra) {
  if (cond) console.log("  ok  " + name);
  else { failed++; console.log("FAIL  " + name + (extra !== undefined ? "  → " + JSON.stringify(extra) : "")); }
}

// ---- 前端：萬用 DOM 替身 ----
const stub = new Proxy(function () {}, {
  get: (t, k) => (k === Symbol.toPrimitive ? () => "" : k === "length" ? 0 : stub),
  apply: () => stub, construct: () => stub, set: () => true,
});
function loadFrontend(files, cutAt, fixedNow) {
  const store = {};
  const ctx = {
    document: stub, window: {}, localStorage: { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } },
    addEventListener() {}, dispatchEvent() {}, CustomEvent: class {},
    location: stub, performance: { now: () => 0 }, console, URL, fetch: () => Promise.reject(new Error("no network in tests")),
    requestAnimationFrame() {}, setTimeout, clearTimeout, Intl, Date: fixedNow ? class extends Date { constructor(...a) { super(...(a.length ? a : [fixedNow])); } static now() { return new Date(fixedNow).getTime(); } } : Date, Math, JSON, Set, Map, Promise, Object, Array, String, Number,
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  files.forEach(f => {
    let src = read(f);
    if (cutAt && src.includes(cutAt)) src = src.slice(0, src.indexOf(cutAt));
    vm.runInContext(src, ctx, { filename: f });
  });
  return ctx;
}

console.log("前端：數字解析與跳脫");
const charts = loadFrontend(["shared.js", "health-charts.js"], "// ====== Auth flow");
check('"1,000" → 1000', charts.parseStrictNumber("1,000") === 1000);
check('"12abc" → null（不能截成 12）', charts.parseStrictNumber("12abc") === null);
check('" 3.5 " → 3.5', charts.parseStrictNumber(" 3.5 ") === 3.5);
check('"" → null', charts.parseStrictNumber("") === null);
check('"1,0" → null', charts.parseStrictNumber("1,0") === null);
check("escapeHtml 跳脫標籤與引號", charts.escapeHtml('<img onerror="x">&\'') === "&lt;img onerror=&quot;x&quot;&gt;&amp;&#39;");

console.log("前端：習慣連續天數");
const app = loadFrontend(["shared.js", "training-logic.js", "app.js"], "// ====== Boot ======");
const day = off => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + off); return app.toDateStr(d); };
// let/const 宣告的頂層變數不會變成 context 的屬性，要在 context 裡執行程式碼才讀得到
app.__logs = [];
function streakFor(doneOffsets, workdaysOnly) {
  app.__logs = doneOffsets.map(o => ({ habitId: "h", periodKey: day(o), count: 1 }));
  vm.runInContext("state.holidayDates = new Set(); state.habitLogs = __logs;", app);
  return app.computeStreak({ id: "h", target: 1, workdaysOnly });
}
check("每日：今天沒做，昨天起連續 3 天 = 3", streakFor([-1, -2, -3], false) === 3);
check("每日：前天漏做就斷", streakFor([0, -2, -3], false) === 1);
// 固定「今天」= 2026-10-04（週日）：週五 10/2 漏做，週四 10/1、週三 9/30 有做 → 連續天數必須是 0
{
  const sun = loadFrontend(["shared.js", "training-logic.js", "app.js"], "// ====== Boot ======", "2026-10-04T12:00:00");
  sun.__logs = [{ habitId: "h", periodKey: "2026-10-01", count: 1 }, { habitId: "h", periodKey: "2026-09-30", count: 1 }];
  vm.runInContext("state.holidayDates = new Set(); state.habitLogs = __logs;", sun);
  check("僅工作日、週日打開：週五漏做不能被當寬限（連續 0）", sun.computeStreak({ id: "h", target: 1, workdaysOnly: true }) === 0);
  sun.__logs.push({ habitId: "h", periodKey: "2026-10-02", count: 1 });
  vm.runInContext("state.habitLogs = __logs;", sun);
  check("僅工作日、週日打開：週五、週四、週三都做 = 3", sun.computeStreak({ id: "h", target: 1, workdaysOnly: true }) === 3);
}


console.log("前端：習慣暫停（HabitPaused）");
{
  const t = loadFrontend(["shared.js", "training-logic.js", "app.js"], "// ====== Boot ======", "2026-10-07T12:00:00");
  const ev = code => vm.runInContext(code, t);
  ev("state.habits = [{ id: 'a', name: '手沖咖啡', frequency: 'daily', workdaysOnly: false, target: 1 }, { id: 'b', name: '週目標', frequency: 'weekly', workdaysOnly: false, target: 3 }]; state.habitPaused = [{ habitId: 'a', pausedAt: '2026-10-07' }];");
  check("isHabitPaused：只認暫停的那個 id", ev("isHabitPaused('a') && !isHabitPaused('b')") === true);
  let ok = true;
  try { ev("renderHabitsAll(); renderPausedHabits(); state.habitPaused = []; renderHabitsAll();"); } catch (e) { ok = false; }
  check("有暫停、沒暫停兩種狀態都畫得出來（不丟錯）", ok);
  const src = read("app.js");
  check("每日、每週／每月清單都排除暫停中的習慣", (src.match(/!isHabitPaused\(h\.id\)/g) || []).length >= 2);
  check("後端：桌布的今日習慣排除暫停中的", /pausedIds\[String\(h\.id\)\]/.test(read("apps-script/Code.gs")));
}

console.log("前端：旅遊／外宿（跨天行程，自己旅遊期間略過僅工作日的習慣）");
{
  // 今天固定 2026-10-07（週三）；10/05(一)–10/07(三) 承承旅遊，10/06 君君旅遊不該影響
  const t = loadFrontend(["shared.js", "training-logic.js", "app.js"], "// ====== Boot ======", "2026-10-07T12:00:00");
  const ev = code => vm.runInContext(code, t);
  ev("state.holidayDates = new Set(); state.trips = [{ id: 't1', owner: 'me', title: '東京', date: '2026-10-05', endDate: '2026-10-07', notes: '' }, { id: 't2', owner: 'wife', title: '台南', date: '2026-10-09', endDate: '2026-10-09', notes: '' }, { id: 't3', owner: '咪嚕', title: '外宿', date: '2026-10-12', endDate: '2026-10-14', notes: '' }];");
  const W = "{ id: 'h', target: 1, workdaysOnly: true }", P = "{ id: 'h', target: 1, workdaysOnly: false }";
  check("旅遊不再影響 isWorkday（工作日只看週末與國定假日）", ev("isWorkday('2026-10-05') && isWorkday('2026-10-06')") === true);
  check("沒設定過 skipOnTrip（空白）＝不略過：勾了僅工作日、平日旅遊也照常要做，跟僅工作日無關", ev(`habitActiveOn(${W}, '2026-10-05') && habitActiveOn(${W}, '2026-10-07') && habitActiveOn(${P}, '2026-10-06')`) === true);
  check("skipOnTrip=TRUE 且勾僅工作日：旅遊期間（含頭尾）略過，前後平日照常", ev(`habitActiveOn({ id: 'h', workdaysOnly: true, skipOnTrip: 'TRUE' }, '2026-10-05') || habitActiveOn({ id: 'h', workdaysOnly: true, skipOnTrip: 'TRUE' }, '2026-10-07')`) === false && ev(`habitActiveOn({ id: 'h', workdaysOnly: true, skipOnTrip: 'TRUE' }, '2026-10-02') && habitActiveOn({ id: 'h', workdaysOnly: true, skipOnTrip: 'TRUE' }, '2026-10-08')`) === true);
  check("skipOnTrip=TRUE：不管有沒有勾僅工作日，旅遊期間都略過（週末旅遊也略過）", ev(`habitActiveOn({ id: 'h', workdaysOnly: false, skipOnTrip: 'TRUE' }, '2026-10-06')`) === false);
  check("skipOnTrip=FALSE：勾了僅工作日也不因旅遊略過（平日旅遊照常要做）", ev(`habitActiveOn({ id: 'h', workdaysOnly: true, skipOnTrip: 'FALSE' }, '2026-10-06')`) === true);
  check("僅工作日仍要排除週末（skipOnTrip=FALSE 也一樣）", ev(`habitActiveOn({ id: 'h', workdaysOnly: true, skipOnTrip: 'FALSE' }, '2026-10-10')`) === false);
  check("君君的旅遊、寵物外宿不影響習慣", ev(`habitActiveOn({ id: 'h', workdaysOnly: false, skipOnTrip: 'TRUE' }, '2026-10-09') && habitActiveOn({ id: 'h', workdaysOnly: false, skipOnTrip: 'TRUE' }, '2026-10-13')`) === true);
  ev("state.habitLogs = [{ habitId: 'h', periodKey: '2026-10-02', count: 1 }, { habitId: 'h', periodKey: '2026-10-01', count: 1 }];");
  check("略過旅遊的習慣不算斷連續（10/2、10/1 有做，10/5–10/7 旅遊略過 = 2）", ev("computeStreak({ id: 'h', target: 1, workdaysOnly: true, skipOnTrip: 'TRUE' })") === 2);
  check("沒設 skipOnTrip 時旅遊那幾天沒做就斷（連續 0，10/6 沒做）", ev(`computeStreak(${W})`) === 0);
  ev("state.selectedDate = '2026-10-06'; state.calendarYear = 2026; state.calendarMonth = 9;");
  check("跨天旅遊在事件清單標出第幾天／共幾天", ev("tripEntriesForDate('2026-10-06')[0].title") === "東京（第 2 天／共 3 天）");
  let rendered = true;
  try { ev("renderEvents(); renderCalendar(); renderTrips(); openTripModal({ trip: state.trips[0] }); openTripModal();"); } catch (e) { rendered = false; }
  check("事件清單、日曆、旅遊清單、旅遊彈窗都畫得出來（不丟錯）", rendered);
  check("整個 10 月有旅遊的日子 = 7 天（3＋1＋3）", ev("Array.from({ length: 31 }, (_, i) => tripsOnDate('2026-10-' + String(i + 1).padStart(2, '0')).length > 0).filter(Boolean).length") === 7);
}

console.log("前端：每週／每月連續統計");
{
  // 固定「今天」= 2026-10-05（週一）。本週 key = 2026-10-05，上週 = 2026-09-28，以此類推
  const mon = loadFrontend(["shared.js", "training-logic.js", "app.js"], "// ====== Boot ======", "2026-10-05T12:00:00");
  const setLogs = (logs) => { mon.__logs = logs; vm.runInContext("state.habitLogs = __logs; state.holidayDates = new Set();", mon); };
  const wk = (key, count) => ({ habitId: "w", periodKey: key, count });
  const weekly = { id: "w", frequency: "weekly", target: 3 };
  const weeks = ["2026-10-05", "2026-09-28", "2026-09-21", "2026-09-14", "2026-09-07", "2026-08-31"];
  setLogs([wk(weeks[1], 3), wk(weeks[2], 3), wk(weeks[3], 3)]);
  check("週：本週未達標不算斷，前三週達標 = 3", mon.computePeriodStreak(weekly) === 3);
  setLogs([wk(weeks[0], 3), wk(weeks[1], 3)]);
  check("週：本週達標也算進去 = 2", mon.computePeriodStreak(weekly) === 2);
  setLogs([wk(weeks[1], 3), wk(weeks[2], 2), wk(weeks[3], 3)]);
  check("週：中間漏一週就斷 = 1", mon.computePeriodStreak(weekly) === 1);
  setLogs([wk(weeks[1], 3), wk(weeks[2], 2), wk(weeks[3], 3), wk(weeks[4], 3), wk(weeks[5], 3)]);
  check("週：歷史最長可以大於目前（3 對 1）", mon.computePeriodStats(weekly).longest === 3 && mon.computePeriodStreak(weekly) === 1);
  check("previousPeriodKey 週：跨月", mon.previousPeriodKey(weekly, "2026-10-05") === "2026-09-28");

  const monthly = { id: "m", frequency: "monthly", target: 2 };
  const mo = (key, count) => ({ habitId: "m", periodKey: key, count });
  check("previousPeriodKey 月：1 月 → 前一年 12 月", mon.previousPeriodKey(monthly, "2026-01") === "2025-12");
  check("previousPeriodKey 月：3 月 → 2 月", mon.previousPeriodKey(monthly, "2026-03") === "2026-02");
  setLogs([mo("2026-09", 2), mo("2026-08", 2), mo("2026-07", 2)]);
  check("月：本月未達標，前三個月達標 = 3", mon.computePeriodStreak(monthly) === 3);
  setLogs([mo("2026-10", 2), mo("2026-09", 2), mo("2026-08", 1)]);
  check("月：本月達標、上月達標、再前一月未達標 = 2", mon.computePeriodStreak(monthly) === 2);
  setLogs([mo("2025-12", 2), mo("2026-01", 2), mo("2026-02", 2)]);
  const st = mon.computePeriodStats(monthly);
  check("月：歷史最長跨年 = 3、今年達標 2 個月", st.longest === 3 && st.extra === 2, st);
  const hist = mon.getPeriodHistory(weekly, 6);
  check("getPeriodHistory：6 期、最後一個是本期", hist.length === 6 && hist[5].current && hist[5].key === "2026-10-05" && hist[0].key === "2026-08-31", hist.map(h => h.key));
}

console.log("前端：每種習慣列都能渲染（刪掉變數卻漏改用法會讓登入後整頁讀不出來，畫面顯示成「密碼錯誤」）");
{
  const ids = vm.runInContext("[CHALLENGE_HABIT_ID, PRACTICE_HABIT_ID, LANG_HABIT_ID]", app);
  app.__habits = [
    { id: "plain", name: "一般每日", frequency: "daily", workdaysOnly: false, target: 1 },
    { id: "link", name: "有連結 https://example.com", frequency: "daily", workdaysOnly: false, target: 1 },
    ...ids.map((id, i) => ({ id, name: "特殊習慣" + i, frequency: "daily", workdaysOnly: false, target: 1 })),
    { id: "wk", name: "每週", frequency: "weekly", workdaysOnly: false, target: 3 },
    { id: "mo", name: "每月", frequency: "monthly", workdaysOnly: false, target: 1 },
  ];
  let err = null;
  try {
    vm.runInContext("state.habits = __habits; state.habitLogs = []; state.holidayDates = new Set(); state.selectedDate = toDateStr(new Date()); renderDailyHabits(); renderPeriodHabits();", app);
  } catch (e) { err = String(e); }
  check("日常、週、月習慣（含運動挑戰／練字／語言練習）渲染不丟錯", err === null, err);
}

console.log("前端：食譜頁（標籤、搜尋、排序、貼上匯入、每張卡都能渲染）");
{
  const rec = loadFrontend(["shared.js", "recipes.js"], "// ====== Boot ======");
  const ev = code => vm.runInContext(code, rec);
  rec.__recipes = [
    { id: "a", name: "番茄炒蛋", tags: "家常,蛋", ingredients: "番茄 2 顆\n雞蛋 3 顆", steps: "炒", notes: "", rating: 4, cookCount: 3, lastCookedAt: "2026-10-01" },
    { id: "b", name: "Chicken Soup", tags: "湯,家常", ingredients: "雞腿", steps: "", notes: "n", rating: 5, cookCount: 1, lastCookedAt: "" },
    { id: "c", name: "空白食譜", tags: "", ingredients: "", steps: "", notes: "", rating: "", cookCount: "", lastCookedAt: "" },
  ];
  check("splitTags：全形半形逗號、去空白、去重", JSON.stringify(ev('splitTags(" 主菜，低醣, 主菜 ,,、湯")')) === JSON.stringify(["主菜", "低醣", "湯"]));
  check("allTags：彙整不重複", JSON.stringify(ev("allTags(__recipes)").sort()) === JSON.stringify(["家常", "湯", "蛋"].sort()));
  check("filterRecipes：標籤篩選", ev('filterRecipes(__recipes, "", "湯").map(r => r.id).join()') === "b");
  check("filterRecipes：搜尋比對名稱與食材（不分大小寫）", ev('filterRecipes(__recipes, "番茄", "all").map(r => r.id).join()') === "a" && ev('filterRecipes(__recipes, "chicken", "all").map(r => r.id).join()') === "b" && ev('filterRecipes(__recipes, "雞腿", "all").map(r => r.id).join()') === "b");
  check("sortRecipes：最近新增在前／評分高到低／煮最多次", ev('sortRecipes(__recipes, "new").map(r => r.id).join()') === "c,b,a" && ev('sortRecipes(__recipes, "rating").map(r => r.id).join()') === "b,a,c" && ev('sortRecipes(__recipes, "cooked").map(r => r.id).join()') === "a,b,c");
  const imp = ev('parseRecipeImport(\'{"name":"滷肉飯","tags":["主菜","台式"],"ingredients":["五花肉 600g","醬油 80ml"],"steps":"1. 炒\\\\n2. 滷","notes":"","extra":1}\')');
  check("parseRecipeImport：陣列轉多行、標籤轉逗號、不認得的欄位列出", imp && imp.fields.name === "滷肉飯" && imp.fields.tags === "主菜, 台式" && imp.fields.ingredients === "五花肉 600g\n醬油 80ml" && imp.unknown.join() === "extra" && !("notes" in imp.fields), imp);
  check("parseRecipeImport：壞 JSON／非物件回傳 null", ev('parseRecipeImport("abc")') === null && ev("parseRecipeImport(\"[1]\")") === null);
  let err = null;
  try { ev("state.recipes = __recipes; renderRecipeList(); state.expanded = new Set(['a','b','c']); renderRecipeList(); renderTagFilter(); renderTagOptions();"); } catch (e) { err = String(e); }
  check("每張食譜卡（含空白欄位、展開）渲染不丟錯", err === null, err);
}

console.log("前端：寵物頁（間隔統計、舊事件類型猜測、搬移候選、每個類型都能渲染）");
{
  const pets = loadFrontend(["shared.js", "pets.js"], "// ====== Boot ======");
  const ev = code => vm.runInContext(code, pets);
  const st = JSON.parse(ev('JSON.stringify(petIntervalStats(["2026-08-01","2026-09-01","2026-09-01","2026-10-01"], "2026-10-11"))'));
  check("petIntervalStats：同日去重、平均間隔（31 與 30 天 → 31）、上次幾天前、下次日期", st.count === 3 && st.last === "2026-10-01" && st.daysSince === 10 && st.avgInterval === 31 && st.next === "2026-11-01", st);
  const one = JSON.parse(ev('JSON.stringify(petIntervalStats(["2026-10-01"], "2026-10-11"))'));
  check("petIntervalStats：只有 1 筆沒有間隔與下次；0 筆 count 為 0", one.avgInterval === null && one.next === null && one.daysSince === 10 && ev('petIntervalStats([], "2026-10-11").count') === 0);
  const many = JSON.parse(ev('JSON.stringify(petIntervalStats(["2026-01-01","2026-01-11","2026-01-21","2026-01-31","2026-02-10","2026-02-20","2026-03-02","2026-04-01"], "2026-04-02"))'));
  check("petIntervalStats：最多取最近 6 個間隔（前面 10 天、最後 30 天 → 平均 (10*5+30)/6=13）", many.avgInterval === 13, many);
  check("guessPetType：飼料／貓砂／疫苗／看醫生／美容／其他", ev('["買主食罐","貓砂補貨","打疫苗","看醫生 耳朵","洗澡美容","生日"].map(guessPetType).join()') === "food,litter,medicine,vet,grooming,other");
  const evs = '[{id:"a",owner:"咪嚕",title:"買飼料",date:"2026-10-01",amount:500},{id:"b",owner:"me",title:"買飼料",date:"2026-10-02",amount:100},{id:"c",owner:"林萌",title:"散步",date:"2026-10-03",amount:""},{id:"d",owner:"林萌",title:"其他花費",date:"2026-10-04",amount:80},{id:"e",owner:"咪嚕",title:"看醫生",date:"2026-10-05",amount:""},{id:"f",owner:"咪嚕",title:"回診看醫生",date:"2026-10-20",amount:""}]';
  const cands = JSON.parse(ev(`JSON.stringify(migrationCandidates(${evs}, ["e"], {today:"2026-10-11"}).map(c => c.event.id + ":" + c.type))`));
  check("migrationCandidates（在 shared.js，首頁紅點與寵物頁共用）：只取寵物事件、有花費或看得出類型、已登記或略過的不再列、還沒到的預約不列", cands.join() === "a:food,d:other", cands);
  const all = JSON.parse(ev(`JSON.stringify(migrationCandidates(${evs}, ["e"], {today:"2026-10-11", all:true}).map(c => c.event.id))`));
  check("migrationCandidates：顯示全部時標題看不出類型的寵物事件也列出（仍不含未來預約與已搬過的）", all.join() === "a,c,d", all);
  const us = JSON.parse(ev('JSON.stringify(petUsageStats([{date:"2026-08-01",finishedAt:"2026-08-21"},{date:"2026-09-01",finishedAt:"2026-09-11"},{date:"2026-10-01",finishedAt:""},{date:"2026-09-20",finishedAt:""}], "2026-10-11"))'));
  check("petUsageStats：已用完的平均天數（20、10 → 15）、未用完件數與最久放了幾天", us.finished === 2 && us.avgUse === 15 && us.open === 2 && us.openMax === 21, us);
  check("petUsageStats：全沒用完／全用完", JSON.parse(ev('JSON.stringify(petUsageStats([{date:"2026-10-01",finishedAt:""}], "2026-10-11"))')).avgUse === null && ev('petUsageStats([{date:"2026-10-01",finishedAt:"2026-10-05"}], "2026-10-11").open') === 0);
  pets.__log = [
    { id: "1", pet: "咪嚕", type: "food", date: "2026-09-01", title: "主食罐", amount: 500, note: "", sourceEventId: "" },
    { id: "2", pet: "咪嚕", type: "food", date: "2026-10-01", title: "主食罐", amount: 520, note: "n", sourceEventId: "a" },
    { id: "3", pet: "咪嚕", type: "vet", date: "2026-10-05", title: "耳朵發炎", amount: "", note: "", sourceEventId: "" },
    { id: "4", pet: "林萌", type: "other", date: "2026-10-06", title: "項圈", amount: 300, note: "", sourceEventId: "" },
  ];
  let err = null;
  try { ev('state.log = __log; state.events = []; ["咪嚕","林萌"].forEach(p => { state.pet = p; state.month = ""; renderSummary(); renderLogList(); }); state.pet = "咪嚕"; state.typeFilter = "vet"; renderLogList();'); } catch (e) { err = String(e); }
  check("兩隻寵物、各類型、空類型的概況與紀錄列表渲染不丟錯", err === null, err);
}

console.log("前端：api() 參數一律被轉成字串，陣列／物件要先 JSON.stringify（寵物搬移曾因直接傳陣列變成 [object Object]）");
{
  const src = read("pets.js");
  check("pets.js 的 importPetEvents 送的是 JSON 字串", /api\("importPetEvents",\s*\{\s*items:\s*JSON\.stringify\(items\)/.test(src));
  const sent = {};
  const fakeFetch = (url, opts) => { Object.assign(sent, JSON.parse(opts.body)); return Promise.resolve({ json: () => Promise.resolve({ ok: true, data: {} }) }); };
  const f = loadFrontend(["shared.js"]); f.fetch = fakeFetch;
  vm.runInContext("apiRequest('x', { items: JSON.stringify([{a:1}]) })", f);
  check("apiRequest：字串參數原樣送出（後端 JSON.parse 得回陣列）", Array.isArray(JSON.parse(sent.items)));
}

console.log("前端：事件彈窗已拿掉花費／只記帳欄位，編輯舊事件要把原本的 amount、hideFromCalendar 帶回去（不然後端當成清空）");
{
  const a = read("app.js"), h = read("index.html");
  check("index.html 沒有 emAmount／emHide／addExpenseBtn，也沒有首頁的花費統計卡片（petExpense*）", !/id="emAmount"|id="emHide"|id="addExpenseBtn"|petExpense/.test(h) && !/petExpense|renderPetExpenses/.test(a));
  check("app.js 編輯事件時沿用 editingEvent.amount 與 hideFromCalendar", /params\.amount\s*=\s*editingEvent\.amount/.test(a) && /params\.hideFromCalendar\s*=\s*isTruthy\(editingEvent\.hideFromCalendar\)/.test(a));
}

console.log("前端：寵物驗血（高低標示、個人化設定、貼上匯入、渲染）");
{
  const labs = loadFrontend(["shared.js", "health-charts.js", "pets.js", "pets-labs.js"], "// ====== Boot ======");
  const ev = code => vm.runInContext(code, labs);
  const lv = (v, lo, hi) => JSON.parse(ev(`JSON.stringify(classifyRange(${v}, ${lo}, ${hi}))`));
  check("classifyRange（搬到 health-charts.js）：範圍內正常、超出 15% 以內 warning、50% 以內 serious、更多 critical", lv(50, 10, 100).level === "good" && lv(110, 10, 100).level === "warning" && lv(140, 10, 100).level === "serious" && lv(250, 10, 100).level === "critical" && lv(8, 10, 100).text === "偏低" && lv(5, null, null) === null);
  labs.__labs = [
    { id: "1", pet: "咪嚕", date: "2025-03-01", name: "ALT", value: 60, unit: "U/L", refLow: 10, refHigh: 100 },
    { id: "2", pet: "咪嚕", date: "2026-03-01", name: "ALT", value: 120, unit: "U/L", refLow: 10, refHigh: 100 },
    { id: "3", pet: "咪嚕", date: "2026-03-01", name: "BUN", value: 12, unit: "mg/dL", refLow: 16, refHigh: 36 },
    { id: "4", pet: "林萌", date: "2026-03-01", name: "ALT", value: 30, unit: "U/L", refLow: 10, refHigh: 100 },
  ];
  ev('state.labs = __labs; state.prefs = []; state.pet = "咪嚕"; state.events = []; state.log = [];');
  const it0 = ev('petLabItems("咪嚕").map(i => i.key).join()');
  check("petLabItems：狀況差的排前面（ALT 偏高、BUN 偏低同為 serious，同級照名稱）", it0 === "ALT,BUN", it0);
  const hist = JSON.parse(ev('JSON.stringify(petLabHistory("咪嚕", "ALT"))'));
  check("petLabHistory：只取該寵物該項目、依日期排序", hist.length === 2 && hist[0].date === "2025-03-01" && hist[1].value === 120);
  const raw = ev('(() => { const it = petLabItem("咪嚕", "BUN"); return it.classifyPoint(it.history()[0]); })()');
  check("沒設定：BUN 12（範圍 16–36，低於下限 25%）→ 偏低（serious）", raw.level === "serious" && raw.text === "偏低", raw);
  ev('state.prefs = [{ pet: "咪嚕", name: "BUN", mode: "ok", refLow: "", refHigh: "", note: "醫師說無妨" }];');
  const okc = ev('(() => { const it = petLabItem("咪嚕", "BUN"); return it.classifyPoint(it.history()[0]); })()');
  check("醫師說無妨：仍標偏低，但等級是中性的 ok、文字有「醫師說無妨」；不影響範圍內的點", okc.level === "ok" && okc.text.includes("醫師說無妨") && ev('classifyPetLabPoint({ value: 20, low: 16, high: 36 }, { mode: "ok" }).level') === "good");
  ev('state.prefs = [{ pet: "咪嚕", name: "BUN", mode: "range", refLow: 10, refHigh: 30, note: "" }];');
  const rc = ev('(() => { const it = petLabItem("咪嚕", "BUN"); return { c: it.classifyPoint(it.history()[0]), ref: it.refLabel() }; })()');
  check("自訂範圍：BUN 12 在 10–30 內 → 正常，參考範圍文字標示個人設定", rc.c.level === "good" && rc.ref.startsWith("個人設定"), rc);
  check("設定只套用在這隻：林萌的 BUN 設定不影響咪嚕的 ALT", ev('petLabPref("咪嚕", "ALT")') === null);
  const lvl = ev('Object.keys(LEVEL_RANK).sort().join()');
  check("health-charts 的 LEVEL_RANK 含 ok", lvl.includes("ok"));
  const impP = JSON.parse(ev('JSON.stringify(parsePetLabImport(\'{"pet":"咪嚕","date":"2026-03-01","items":[{"name":"ALT","value":"45","unit":"U/L","refLow":10,"refHigh":100},{"name":"BAD","value":"x"},{"value":5}],"extra":1}\'))'));
  check("parsePetLabImport：數字解析、壞項目列入 problems、不認得的欄位列出", impP.items.length === 1 && impP.items[0].value === 45 && impP.problems.length === 2 && impP.unknown.join() === "extra", impP);
  check("parsePetLabImport：壞 JSON／沒有 items 回傳 null", ev('parsePetLabImport("abc")') === null && ev('parsePetLabImport(\'{"pet":"咪嚕"}\')') === null);
  let err = null;
  try { ev('state.prefs = [{ pet: "咪嚕", name: "ALT", mode: "ok", refLow: "", refHigh: "", note: "n" }]; ["咪嚕","林萌"].forEach(p => { state.pet = p; labState.key = ""; renderLabsAll(); }); state.pet = "咪嚕"; state.labs = []; renderLabsAll();'); } catch (e) { err = String(e); }
  check("兩隻寵物（含有／沒有驗血紀錄、有個人化設定）渲染不丟錯", err === null, err);
}

console.log("頁面載入的 script：pets.html 要載入 pets-labs.js 與 health-charts.js（漏載入時驗血分頁整個是空的，語法檢查看不出來）");
{
  const html = read("pets.html");
  ["shared.js", "health-charts.js", "pets.js", "pets-labs.js"].forEach(f => check("pets.html 載入 " + f, new RegExp('<script src="' + f.replace(".", "\\.") + '\\?v=').test(html)));
  const order = ["shared.js", "health-charts.js", "pets.js", "pets-labs.js"].map(f => html.indexOf('src="' + f));
  check("pets.html script 順序：shared → health-charts → pets → pets-labs", order.every((n, i) => n > -1 && (i === 0 || n > order[i - 1])), order);
}

console.log("前端：水電瓦斯（每月均攤、趨勢點、摘要、渲染）與 bills.html 的 script");
{
  const u = loadFrontend(["shared.js", "health-charts.js", "utilities.js"]);
  const ev = code => vm.runInContext(code, u);
  u.__bills = [
    { id: "1", type: "electric", billingMonth: "2025-08", months: 2, amount: 3000 },
    { id: "2", type: "electric", billingMonth: "2026-06", months: 2, amount: 2400 },
    { id: "3", type: "electric", billingMonth: "2026-08", months: 2, amount: 3600 },
    { id: "4", type: "gas", billingMonth: "2026-08", months: 1, amount: 450 },
    { id: "5", type: "water", billingMonth: "2026-08", months: "", amount: 500 },
  ];
  const pts = JSON.parse(ev('JSON.stringify(utilPoints(__bills, "electric"))'));
  check("utilPoints：每月均攤（金額÷計費月數）、依月份排序、label 帶原金額與月數", pts.map(p => p.value).join() === "1500,1200,1800" && pts[0].date === "2025-08-01" && pts[2].label.includes("$3,600") && pts[2].label.includes("2 個月"), pts);
  check("utilMonthlyAvg：月數缺漏當 1 個月；utilMoney 千分位", ev('utilMonthlyAvg(__bills[4])') === 500 && ev('utilMoney(12345.6)') === "$12,346");
  const sm = JSON.parse(ev('JSON.stringify(utilSummary(utilPoints(__bills, "electric")))'));
  check("utilSummary：最近一期、前一期、去年同月、最近平均", sm.last.value === 1800 && sm.prev.value === 1200 && sm.lastYear.value === 1500 && sm.avg6 === 1500, sm);
  check("utilSummary：沒資料回傳 null；只有一筆沒有前一期", ev('utilSummary([])') === null && ev('utilSummary(utilPoints(__bills, "gas")).prev') === null);
  u.__ubills = [
    { id: "1", type: "electric", billingMonth: "2026-06", months: 2, amount: 2400, usage: 600 },
    { id: "2", type: "electric", billingMonth: "2026-08", months: 2, amount: 3600, usage: 800 },
    { id: "3", type: "electric", billingMonth: "2026-04", months: 2, amount: 2000, usage: "" },
  ];
  check("utilPoints：用量模式＝用量÷計費月數（每月），只算有填用量的；單價模式＝金額÷用量", JSON.stringify(JSON.parse(ev('JSON.stringify(utilPoints(__ubills, "electric", "usage").map(p => p.value))'))) === "[300,400]" && JSON.stringify(JSON.parse(ev('JSON.stringify(utilPoints(__ubills, "electric", "price").map(p => p.value))'))) === "[4,4.5]" && ev('utilPoints(__ubills, "electric", "amount").length') === 3);
  check("utilHasUsage／utilUsage：沒填或 0 視為沒有；label 帶用量", ev('utilHasUsage(__ubills, "electric")') === true && ev('utilHasUsage(__bills, "electric")') === false && ev('utilUsage({usage: 0})') === null && ev('utilUsage({usage: ""})') === null && ev('utilPoints(__ubills, "electric", "usage")[1].label').includes("用量 800 度"));
  const imp = JSON.parse(ev('JSON.stringify(parseUtilImport(\'{"items":[{"type":"electric","billingMonth":"2026-08","amount":"3,600","usage":800},{"type":"water","billingMonth":"2026-08","months":2,"amount":500,"note":"x"},{"type":"gas","billingMonth":"2026-08","amount":450,"months":1}]}\'))'));
  check("parseUtilImport：數字解析（3,600）、缺月數用類型預設（水電瓦斯都是 2）、沒填用量留空", imp && imp.problems.length === 0 && imp.items.length === 3 && imp.items[0].amount === 3600 && imp.items[0].months === 2 && imp.items[0].usage === 800 && imp.items[1].usage === "" && imp.items[2].months === 1, imp);
  const impBad = JSON.parse(ev('JSON.stringify(parseUtilImport(\'[{"type":"net","billingMonth":"2026-08","amount":1},{"type":"gas","billingMonth":"2026-13","amount":1},{"type":"gas","billingMonth":"2026-08","amount":"x"},{"type":"gas","billingMonth":"2026-08","amount":1,"months":3.5},{"type":"gas","billingMonth":"2026-07","amount":1},{"type":"gas","billingMonth":"2026-07","amount":2}]\'))'));
  check("parseUtilImport：壞類型／壞月份／壞金額／壞月數／同批次重複都列入 problems（整批不匯入）", impBad.problems.length === 5 && impBad.items.length === 1, impBad);
  check("parseUtilImport：壞 JSON／沒有陣列回傳 null；批次匯入鈕在 await 前取 e.currentTarget", ev('parseUtilImport("abc")') === null && ev('parseUtilImport("{}")') === null && read("utilities.js").indexOf("const btn = e.currentTarget") < read("utilities.js").indexOf("await showConfirm(`確定匯入"));
  u.__only = [
    { id: "1", type: "water", billingMonth: "2025-05", months: 2, amount: "", usage: 39 },
    { id: "2", type: "water", billingMonth: "2026-05", months: 2, amount: 599, usage: 33 },
    { id: "3", type: "water", billingMonth: "2026-07", months: 2, amount: 536, usage: "" },
  ];
  check("只有用量的歷史紀錄：用量圖有、金額圖與單價圖略過；只有金額的在用量圖略過；label 標示「只有用量」",
    ev('utilPoints(__only, "water", "usage").map(p => p.date).join()') === "2025-05-01,2026-05-01" && ev('utilPoints(__only, "water", "amount").map(p => p.date).join()') === "2026-05-01,2026-07-01" && ev('utilPoints(__only, "water", "price").map(p => p.date).join()') === "2026-05-01" && ev('utilPoints(__only, "water", "usage")[0].label').includes("只有用量"));
  check("utilAmount／utilMonthlyAvg：留空＝null（不是 0）", ev('utilAmount({amount: ""})') === null && ev('utilMonthlyAvg({amount: "", months: 2})') === null && ev('utilMonthlyAvg({amount: 600, months: 2})') === 300);
  const impOnly = JSON.parse(ev('JSON.stringify(parseUtilImport(\'{"items":[{"type":"water","billingMonth":"2025-05","usage":39},{"type":"gas","billingMonth":"2025-02"}]}\'))'));
  check("parseUtilImport：只有用量可以；金額與用量都沒有列入 problems", impOnly.items.length === 1 && impOnly.items[0].amount === "" && impOnly.items[0].usage === 39 && impOnly.problems.length === 1 && impOnly.problems[0].includes("至少要有一個"), impOnly);
  u.__yoy = [
    { id: "1", type: "water", billingMonth: "2025-03", months: 2, amount: "", usage: 38 },
    { id: "2", type: "water", billingMonth: "2025-05", months: 2, amount: "", usage: 40 },
    { id: "3", type: "water", billingMonth: "2026-03", months: 2, amount: 662, usage: 39 },
    { id: "4", type: "water", billingMonth: "2026-05", months: 2, amount: 599, usage: 30 },
    { id: "5", type: "water", billingMonth: "2026-07", months: 2, amount: 536, usage: 27 },
  ];
  const yoy = JSON.parse(ev('JSON.stringify(utilYoY(utilPoints(__yoy, "water", "usage"), 6))'));
  check("utilYoY：只列找得到去年同月的期別（新到舊）、diff 與百分比；2026-07 沒有去年同期不列", yoy.map(r => r.date).join() === "2026-05-01,2026-03-01" && yoy[0].value === 15 && yoy[0].prev === 20 && yoy[0].diff === -5 && Math.round(yoy[0].pct) === -25 && yoy[1].diff === 0.5, yoy);
  check("utilYoY：沒有去年資料回傳空陣列；limit 只看最近幾期", ev('utilYoY(utilPoints(__only, "water", "price"), 6).length') === 0 && ev('utilYoY(utilPoints(__yoy, "water", "usage"), 1).length') === 0);
  let err = null;
  try { ev('util.bills = __bills; ["water","electric","gas"].forEach(t => { util.type = t; renderUtilities(); }); util.bills = __yoy; util.type = "water"; util.chartAll = false; ["amount","usage","price"].forEach(m => { util.mode = m; renderUtilities(); }); util.chartAll = true; renderUtilities(); util.chartAll = false; util.bills = __only; util.type = "water"; ["amount","usage","price"].forEach(m => { util.mode = m; renderUtilities(); }); util.bills = __ubills; util.type = "electric"; ["amount","usage","price"].forEach(m => { util.mode = m; renderUtilities(); }); util.bills = []; util.mode = "usage"; renderUtilities();'); } catch (e) { err = String(e); }
  check("三種類型（含沒有資料）渲染不丟錯", err === null, err);
  const html = read("bills.html");
  const order = ["shared.js", "health-charts.js", "bills.js", "utilities.js"].map(f => html.indexOf('src="' + f));
  check("bills.html 依序載入 shared → health-charts → bills → utilities", order.every((n, i) => n > -1 && (i === 0 || n > order[i - 1])), order);
}

console.log("前端：事件彈窗的「登記到寵物紀錄」與循環行程「記到寵物紀錄」");
{
  const h = read("index.html"), a = read("app.js");
  check("index.html 有 emPetLog／emPetType／emPetAmount／petQuickModal", ["emPetLog", "emPetType", "emPetAmount", "petQuickModal", "pqType"].every(id => h.includes(`id="${id}"`)));
  check("app.js 送出事件時帶 petLogType／petLogAmount，且只有寵物對象且勾選時才帶", /params\.petLogType\s*=/.test(a) && /const petLog = !\$id\("emPetBox"\)\.classList\.contains\("hidden"\) && \$id\("emPetLog"\)\.checked/.test(a));
  check("首頁有待登記紅點（petPendingDot，由 shared.js 的導覽產生）且載入後更新、新增／刪除事件後也更新", read("shared.js").includes('badge: "petPendingDot"') && /refreshPetPending\(\);\s*\/\/ 寵物圖示/.test(a) && (a.match(/refreshPetPending\(\);\n    showToast\(/g) || []).length >= 2);
  check("循環行程的那一次記進寵物紀錄時帶 sourceEventId（rec_規則id_日期）", /sourceEventId: `rec_\$\{petQuickEv\.ruleId\}_\$\{petQuickEv\.date\}`/.test(a));
}

console.log("前端：事件處理函式在 await 之後不能再用 e.currentTarget（會是 null，按鈕會壞掉）");
{
  const src = read("pets.js");
  const h = src.slice(src.indexOf('document.getElementById("petMigrateSkip").addEventListener'));
  check("略過鈕在 await showConfirm 之前就取好 e.currentTarget", h.indexOf("e.currentTarget") > -1 && h.indexOf("e.currentTarget") < h.indexOf("await showConfirm"));
}

console.log("全站導覽：每個頁面都有 data-page、APP_NAV 涵蓋所有頁面、首頁有 navIcons、子頁不再有「← 返回」");
{
  const nav = loadFrontend(["shared.js"]);
  const items = JSON.parse(vm.runInContext("JSON.stringify(APP_NAV.map(i => [i.key, i.href]))", nav));
  const pages = ["index.html", "health.html", "bills.html", "pets.html", "recipes.html", "training.html"];
  check("APP_NAV 的每個 href 都對應一個存在的頁面，且 7 個頁面都在裡面", items.length === 7 && items.every(([k, href]) => fs.existsSync(path.join(root, href))) && pages.every(p => items.some(([, href]) => href === p)), items);
  check("每個頁面 body 有 data-page，且值是 APP_NAV 的 key", pages.every(p => { const m = /<body data-page="([a-z]+)"/.exec(read(p)); return m && items.some(([k]) => k === m[1]); }));
  check("首頁有 navIcons 容器、不再手寫四個功能連結；子頁拿掉「← 返回」", read("index.html").includes('id="navIcons"') && !/<a href="(health|bills|pets|recipes)\.html"/.test(read("index.html")) && pages.slice(1).every(p => !read(p).includes("back-link")));
}

console.log("樣式：貼上匯入的「填入表單」鈕要明確清掉底色（健康頁表單的 .entry-form button 是實心藍底，只改文字色會變藍字藍底、看不到字）");
{
  const css = read("style.css");
  const m = /\.more-fields button\.ghost-btn \{([^}]*)\}/.exec(css);
  check("`.more-fields button.ghost-btn` 有設 background", !!m && /background\s*:\s*(transparent|none)/.test(m[1]), m && m[1]);
}

console.log("全站關掉瀏覽器表單歷史記憶（autocomplete=off）");
{
  const f = loadFrontend(["shared.js"]);
  const mkEl = (type, attr) => { const a = Object.assign({}, attr); return { type, hasAttribute: k => k in a, setAttribute: (k, v) => { a[k] = v; }, get attrs() { return a; } }; };
  const els = [mkEl("text"), mkEl("password"), mkEl("text", { autocomplete: "on" }), mkEl("textarea"), mkEl("search")];
  f.__root = { querySelectorAll: () => els };
  vm.runInContext("disableInputHistory(__root)", f);
  check("disableInputHistory：沒寫 autocomplete 的補 off、密碼欄與已經自己寫的不動", els[0].attrs.autocomplete === "off" && !("autocomplete" in els[1].attrs) && els[2].attrs.autocomplete === "on" && els[3].attrs.autocomplete === "off" && els[4].attrs.autocomplete === "off", els.map(e => e.attrs));
  check("shared.js 會監看之後動態新增的輸入框（MutationObserver）", /new MutationObserver/.test(read("shared.js")) && /disableInputHistory\(n\)/.test(read("shared.js")));
}

console.log("前端：想吃的店（地區連動、篩選、地圖連結、隨機抽、匯入解析、渲染）");
{
  const f = loadFrontend(["shared.js", "recipes.js", "places.js"], "// ====== Boot ======");
  const ev = code => vm.runInContext(code, f);
  f.__pl = [
    { id: "1", name: "阿財滷肉飯", country: "台灣", city: "台北市", area: "大安區", tags: "小吃,滷肉飯", dishes: "滷肉飯", note: "IG 推薦", source: "https://instagram.com/p/x", mapUrl: "", status: "want", rating: 0, visitedAt: "", review: "" },
    { id: "2", name: "一蘭拉麵", country: "日本", city: "大阪", area: "難波", tags: "拉麵", dishes: "", note: "", source: "", mapUrl: "https://maps.app.goo.gl/abc", status: "want", rating: 0, visitedAt: "", review: "" },
    { id: "3", name: "鼎泰豐", country: "台灣", city: "台北市", area: "信義區", tags: "小籠包", dishes: "", note: "", source: "javascript:alert(1)", mapUrl: "", status: "visited", rating: 4, visitedAt: "2026-10-01", review: "好吃" },
    { id: "4", name: "只有店名", country: "", city: "", area: "", tags: "", dishes: "", note: "", source: "", mapUrl: "", status: "want", rating: "", visitedAt: "", review: "" },
  ];
  const opts = JSON.parse(ev('JSON.stringify(regionOptions(__pl, { country: "all", city: "all" }))'));
  check("regionOptions：國家只列有資料的；選了國家後縣市只列那個國家的；選了縣市後區域只列那個縣市的", opts.countries.join() === "日本,台灣" && JSON.parse(ev('JSON.stringify(regionOptions(__pl, { country: "日本", city: "all" }).cities)')).join() === "大阪" && JSON.parse(ev('JSON.stringify(regionOptions(__pl, { country: "台灣", city: "台北市" }).areas)')).join() === "大安區,信義區", opts);
  const flt = (o) => ev(`filterPlaces(__pl, Object.assign({ search: "", status: "all", country: "all", city: "all", area: "all", tag: "all" }, ${JSON.stringify(o)})).map(p => p.id).join()`);
  check("filterPlaces：狀態、國家、縣市、區域、標籤、搜尋（店名／餐點／備註／標籤）", flt({ status: "want" }) === "1,2,4" && flt({ status: "visited" }) === "3" && flt({ country: "日本" }) === "2" && flt({ city: "台北市", area: "大安區" }) === "1" && flt({ tag: "小籠包" }) === "3" && flt({ search: "IG" }) === "1" && flt({ search: "拉麵" }) === "2" && flt({ search: "不存在" }) === "");
  check("placeMapUrl：只用有存的 Google 地圖連結；沒填、壞連結（非 http）就回傳空字串（不自動組搜尋連結）", ev('placeMapUrl(__pl[1])') === "https://maps.app.goo.gl/abc" && ev('placeMapUrl(__pl[0])') === "" && ev('placeMapUrl({ mapUrl: "javascript:alert(1)" })') === "" && ev('placeMapUrl(__pl[3])') === "");
  check("pickRandomPlace：空清單 null、只有一家就是它、盡量不連續抽到同一家、結果在清單內（注入亂數）", ev('pickRandomPlace([], null)') === null && ev('pickRandomPlace([__pl[0]], "1").id') === "1" && ev('pickRandomPlace([__pl[0], __pl[1]], "1", () => 0).id') === "2" && ev('pickRandomPlace(__pl, null, () => 0.99).id') === "4");
  const imp = JSON.parse(ev('JSON.stringify(parsePlacesImport(\'{"items":[{"name":"A店","city":"台北市","tags":["小吃","夜市"],"mapUrl":"https://maps.app.goo.gl/x"},{"name":"B店","source":"ftp://x"},{"name":" "},{"name":"a店","city":"台北市"}]}\'))'));
  check("parsePlacesImport：陣列標籤轉逗號、壞連結／沒店名／重複列入 problems（整批不匯入）", imp.items.length === 1 && imp.items[0].tags === "小吃, 夜市" && imp.problems.length === 3, imp);
  check("parsePlacesImport：壞 JSON／沒有陣列回傳 null；匯入鈕在 await 前取 e.currentTarget", ev('parsePlacesImport("abc")') === null && ev('parsePlacesImport("{}")') === null && read("places.js").indexOf("const btn = e.currentTarget") < read("places.js").indexOf("await showConfirm(`確定匯入"));
  let err = null;
  try { ev('pl.places = __pl; renderPlacesAll(); pl.status = "all"; renderPlacesAll(); pl.country = "日本"; renderPlacesAll(); pl.places = []; pl.country = "all"; renderPlacesAll();'); } catch (e) { err = String(e); }
  check("店家列表（含只有店名、壞連結、去過了、空清單）渲染不丟錯", err === null, err);
  const html = read("recipes.html");
  check("recipes.html 載入 places.js（在 recipes.js 之後）且有想吃的店分頁", html.indexOf('src="recipes.js') > -1 && html.indexOf('src="places.js') > html.indexOf('src="recipes.js') && html.includes('data-tabbtn="places"'));
}

console.log("想吃的店：貼了批次匯入資料、沒填店名時，底下的「新增」鈕要能按（按了＝執行匯入），不然看起來按了沒反應也沒有網路請求");
{
  const src = read("places.js");
  check("updatePlaceFormValidity 把「有貼匯入資料」也算可以送出", /hasImport/.test(src) && /placeImportText"\)\.addEventListener\("input", updatePlaceFormValidity\)/.test(src));
  check("送出時沒店名但有匯入資料＝點匯入鈕", /placeImportBtn"\)\.click\(\)/.test(src.slice(src.indexOf('document.getElementById("placeForm").addEventListener("submit"'))));
}

console.log("想吃的店：店名欄位不能有 HTML required（會讓瀏覽器原生驗證在 submit 事件之前就擋掉；改由 JS 判斷，才能讓「貼了匯入資料按新增」運作）");
{
  const m = /<input id="placeName"[^>]*>/.exec(read("recipes.html"));
  check("#placeName 沒有 required 屬性", !!m && !/\brequired\b/.test(m[0]), m && m[0]);
}

console.log("表單送出中（處理中…）：按鈕被別的程式改回可按時，再按或按 Enter 也不能重複送出");
{
  const f = loadFrontend(["shared.js"]);
  const mkForm = () => { const ds = {}; const btn = { disabled: false, dataset: {}, textContent: "新增", type: "submit" }; return { ds, btn, dataset: ds, querySelectorAll: () => [btn], querySelector: () => btn }; };
  f.__form = mkForm();
  vm.runInContext("setFormBusy(__form, true)", f);
  check("setFormBusy(true)：標記 data-busy、按鈕 disabled、文字變「處理中…」", f.__form.ds.busy === "1" && f.__form.btn.disabled === true && f.__form.btn.textContent === "處理中…");
  f.__form.btn.disabled = false; // 模擬別的程式（例如重畫畫面時的 updateXxxValidity）把按鈕改回可按
  let prevented = 0, stopped = 0;
  f.__evt = { target: f.__form, preventDefault: () => { prevented++; }, stopImmediatePropagation: () => { stopped++; } };
  const blocked = vm.runInContext("blockBusySubmit(__evt)", f);
  check("busy 期間的 submit 事件被攔下（preventDefault + stopImmediatePropagation）", blocked === true && prevented === 1 && stopped === 1);
  vm.runInContext("setFormBusy(__form, false)", f);
  const blocked2 = vm.runInContext("blockBusySubmit(__evt)", f);
  check("setFormBusy(false) 之後 submit 不再被攔、按鈕文字還原", f.__form.ds.busy === undefined && blocked2 === false && prevented === 1 && f.__form.btn.textContent === "新增");
  check("shared.js 在 document 的 capture 階段註冊 submit 守門員；CSS 有 form[data-busy] 的 pointer-events 規則", /document\.addEventListener\("submit", blockBusySubmit, true\)/.test(read("shared.js")) && /form\[data-busy="1"\] button\s*\{[^}]*pointer-events:\s*none/.test(read("style.css")));
}

console.log("批次匯入也要走 setFormBusy（整張表單鎖住、送出鈕變「處理中…」），不能只鎖匯入鈕");
{
  const pj = read("places.js"), uj = read("utilities.js");
  const body = (s, start) => s.slice(s.indexOf(start));
  check("想吃的店匯入：確認後 setFormBusy(form, true)、finally 還原", /setFormBusy\(form, true\)[\s\S]*importPlaces[\s\S]*setFormBusy\(form, false\)/.test(body(pj, 'document.getElementById("placeImportBtn").addEventListener')));
  check("水電瓦斯匯入：確認後 setFormBusy(form, true)、finally 還原", /setFormBusy\(form, true\)[\s\S]*addUtilityBills[\s\S]*setFormBusy\(form, false\)/.test(body(uj, 'document.getElementById("utilImportBtn").addEventListener')));
}

console.log("匯入 skill（.claude/skills/cheng-daily-import）：每個參考檔的範例 JSON 都能被 App 真正的匯入解析程式接受（格式改了卻忘了改 skill，這裡會失敗）");
{
  const dir = path.join(root, ".claude/skills/cheng-daily-import");
  const skill = fs.readFileSync(path.join(dir, "SKILL.md"), "utf8");
  const refs = ["body", "labs", "pet-labs", "utilities", "places", "recipes", "renovation", "daily-health"];
  check("SKILL.md 有 name／description，且提到的每個 references 檔都存在", /^---\nname: cheng-daily-import\ndescription: .{40,}\n---/s.test(skill) && refs.every(n => skill.includes(`references/${n}.md`) && fs.existsSync(path.join(dir, "references", n + ".md"))));
  const example = (n) => { const m = /```json\n([\s\S]*?)\n```/.exec(fs.readFileSync(path.join(dir, "references", n + ".md"), "utf8")); return m ? m[1] : null; };
  const ex = Object.fromEntries(refs.map(n => [n, example(n)]));
  check("每個參考檔都有一個 ```json 範例，且都是合法 JSON", refs.every(n => { try { JSON.parse(ex[n]); return true; } catch (e) { return false; } }), refs.filter(n => !ex[n]));
  const bodyKeys = new Set([...read("health-body.js").matchAll(/:\s*"(weight|height|bodyFat|fatMass|skeletalMuscle|muscleMass|bodyWater|protein|bmr|visceralFat|bodyAge|whr)"/g)].map(m => m[1]));
  const body = JSON.parse(ex.body);
  const segKeys = [...(/var INBODY_SEGMENT_FIELDS = \[([^\]]*)\]/.exec(read("apps-script/Code.gs")) || [, ""])[1].matchAll(/"(\w+)"/g)].map(m => m[1]);
  const bodyDoc = fs.readFileSync(path.join(dir, "references", "body.md"), "utf8");
  const healthHtml = read("health.html");
  check("體組成範例：日期格式、weight 必填、每個鍵都是 health-body.js 認得的欄位（含四肢分段 15 鍵）", /^\d{4}-\d{2}-\d{2}$/.test(body.date) && typeof body.values.weight === "number" && Object.keys(body.values).every(k => bodyKeys.has(k) || segKeys.includes(k)) && bodyKeys.size === 12, [...bodyKeys]);
  check("體組成四肢分段：Code.gs 15 欄、skill 文件逐一列出、範例全部帶到、表單每格都有輸入框、不再寫「各部位脂肪不要放」",
    segKeys.length === 15 && segKeys.every(k => bodyDoc.includes("`" + k + "`") && k in body.values && healthHtml.includes(`id="bodySeg${k[0].toUpperCase() + k.slice(1)}"`) && read("health-body.js").includes("bodySeg")) && !/各部位脂肪、/.test(bodyDoc), segKeys);
  const labKeys = new Set([...read("health-labs.js").matchAll(/\{ key: "([a-zA-Z0-9]+)", label:/g)].map(m => m[1]));
  const labs = JSON.parse(ex.labs);
  const labDoc = fs.readFileSync(path.join(dir, "references", "labs.md"), "utf8");
  check("驗血（人）範例：values 的鍵是 health-labs.js 的固定項目；文件列的固定項目都真的存在；extra 欄位名正確", /^\d{4}-\d{2}-\d{2}$/.test(labs.date) && Object.keys(labs.values).every(k => labKeys.has(k)) && labs.extra.every(x => x.name && typeof x.value === "number") && ["glucose", "hba1c", "cholesterol", "ldl", "hdl", "triglyceride", "ast", "alt", "creatinine", "egfr", "bun", "uricAcid", "sodium", "potassium", "tsh", "ck"].every(k => labKeys.has(k) && labDoc.includes("`" + k + "`")), [...labKeys]);
  const pl = loadFrontend(["shared.js", "health-charts.js", "pets.js", "pets-labs.js"], "// ====== Boot ======");
  pl.__t = ex["pet-labs"];
  const petImp = JSON.parse(vm.runInContext("JSON.stringify(parsePetLabImport(__t))", pl));
  check("寵物驗血範例：parsePetLabImport 沒有問題、寵物是 PET_NAMES 之一", petImp && petImp.problems.length === 0 && petImp.items.length === 2 && JSON.parse(vm.runInContext("JSON.stringify(PET_NAMES)", pl)).includes(petImp.pet), petImp);
  const ut = loadFrontend(["shared.js", "health-charts.js", "utilities.js"]);
  ut.__t = ex.utilities;
  const utImp = JSON.parse(vm.runInContext("JSON.stringify(parseUtilImport(__t))", ut));
  check("水電瓦斯範例：parseUtilImport 沒有問題", utImp && utImp.problems.length === 0 && utImp.items.length === 1, utImp);
  const pr = loadFrontend(["shared.js", "recipes.js", "places.js"], "// ====== Boot ======");
  pr.__t = ex.places;
  const plImp = JSON.parse(vm.runInContext("JSON.stringify(parsePlacesImport(__t))", pr));
  check("想吃的店範例：parsePlacesImport 沒有問題", plImp && plImp.problems.length === 0 && plImp.items.length === 1, plImp);
  pr.__t = ex.recipes;
  const rcImp = JSON.parse(vm.runInContext("JSON.stringify(parseRecipeImport(__t))", pr));
  check("食譜範例：parseRecipeImport 接受、欄位都有填入", rcImp && rcImp.fields.name && rcImp.fields.ingredients.includes("\n") && rcImp.unknown.length === 0, rcImp);
  const rn = loadFrontend(["shared.js", "renovation.js"], "// ====== Boot ======");
  rn.__t = ex.renovation;
  const rnImp = JSON.parse(vm.runInContext("JSON.stringify(parseRenoImport(__t))", rn));
  check("裝潢報價範例：parseRenoImport 沒有問題、商家／日期／品項都有", rnImp && rnImp.problems.length === 0 && rnImp.vendor && rnImp.date && rnImp.items.length === 2, rnImp);
  const dh = JSON.parse(ex["daily-health"]);
  const hhmm = v => /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
  check("今日健康範例：日期格式、睡眠時間 HH:mm、餐別是 health-today.js 認得的、熱量蛋白質是數字",
    /^\d{4}-\d{2}-\d{2}$/.test(dh.date) && typeof dh.weight === "number" && hhmm(dh.sleep.bedtime) && hhmm(dh.sleep.wakeTime) && hhmm(dh.sleep.sleepTime)
    && dh.meals.every(m => ["breakfast", "lunch", "dinner", "snack"].includes(m.meal) && m.desc && (m.kcal === undefined || typeof m.kcal === "number") && (m.protein === undefined || typeof m.protein === "number"))
    && /MEAL_ORDER = \["breakfast", "lunch", "dinner", "snack"\]/.test(read("health-today.js")), dh);
  const claude = read("CLAUDE.md");
  check("CLAUDE.md 不再重複放匯入格式，改指向 skill（只有一份來源）", claude.includes(".claude/skills/cheng-daily-import") && !/```json/.test(claude));
}

console.log("習慣區塊的日期：預設今天、跟行事曆選的日期無關；補打卡最多往前 7 天、不能選未來");
{
  const h = loadFrontend(["shared.js", "training-logic.js", "app.js"], "// ====== Boot ======", "2026-10-19T12:00:00");
  const ev = code => vm.runInContext(code, h);
  check("habitDate：預設今天；往前 N 天；超過 7 天夾在 7、負數夾在 0", ev("(state.habitBack = 0, habitDate())") === "2026-10-19" && ev("(state.habitBack = 2, habitDate())") === "2026-10-17" && ev("(state.habitBack = 30, habitDate())") === "2026-10-12" && ev("(state.habitBack = -3, habitDate())") === "2026-10-19");
  check("habitDateLabel：今天／昨天／前天／N 天前", ev("(state.habitBack = 0, habitDateLabel())") === "今天 10/19" && ev("(state.habitBack = 1, habitDateLabel())") === "補登 10/18（昨天）" && ev("(state.habitBack = 2, habitDateLabel())") === "補登 10/17（前天）" && ev("(state.habitBack = 5, habitDateLabel())") === "補登 10/14（5 天前）");
  const src = read("app.js");
  const body = (name) => { const i = src.indexOf("function " + name + "("); return src.slice(i, src.indexOf("\n}\n", i)); };
  check("選行事曆日期（selectDate）不再重畫習慣；每日／週期習慣用 habitDate() 而不是 selectedDate", !/renderDailyHabits|renderWeeklyHabits|renderMonthlyHabits|renderHabitsAll/.test(body("selectDate")) && !/selectedDate/.test(body("renderDailyHabits")) && !/selectedDate/.test(body("renderPeriodHabits")));
  ev("state.habitBack = 3; state.habits = [{ id: 'd1', name: '練習', frequency: 'daily', workdaysOnly: false, target: 1 }, { id: 'w1', name: '週目標', frequency: 'weekly', workdaysOnly: false, target: 3 }]; state.habitLogs = [{ habitId: 'd1', periodKey: '2026-10-16', count: 1 }]; state.holidayDates = new Set(); state.selectedDate = '2026-10-25'; renderDailyHabits(); renderPeriodHabits('weekly', 'weeklyHabitList', 'weeklyHabitSection');");
  check("選了別天（10/25）習慣仍以補登日期（10/16）算：有紀錄的算完成", ev("getHabitLogCount('d1', habitDate())") === 1 && ev("getHabitLogCount('d1', state.selectedDate)") === 0);
  ev("state.habitBack = 0");
}

console.log("後端：數字解析、驗血項目驗證、公式防護");
const calls = { formats: [], rows: [], locks: 0, unlocks: 0 };
const gs = {
  Utilities: { getUuid: () => "uuid", formatDate: () => "d" },
  LockService: { getScriptLock: () => ({ waitLock: () => { calls.locks++; }, releaseLock: () => { calls.unlocks++; } }) },
  PropertiesService: { getScriptProperties: () => ({ getProperty: () => "secret" }) },
  ContentService: { createTextOutput: t => ({ text: t, setMimeType() { return this; } }), MimeType: { JSON: 1 } },
  CacheService: {}, CalendarApp: {}, SpreadsheetApp: {}, Logger: { log() {} },
};
const be = vm.createContext(Object.assign({ console, Date, JSON, Object, String, Number, isNaN, isFinite, Error }, gs));
vm.runInContext(read("apps-script/Code.gs"), be, { filename: "Code.gs" });
check('後端 "1,000" → 1000', be.parseNumStrict_("1,000") === 1000);
check('後端 "12abc" → NaN', Number.isNaN(be.parseNumStrict_("12abc")));
check("後端 空白 → null", be.parseNumStrict_("") === null && be.parseNumStrict_(undefined) === null);
check("後端 habitActiveToday_ 與前端同一條規則（空白＝不略過／TRUE／FALSE／週末）",
    be.habitActiveToday_({ workdaysOnly: true, skipOnTrip: "" }, true, true) === true && be.habitActiveToday_({ workdaysOnly: true, skipOnTrip: "TRUE" }, true, true) === false
    && be.habitActiveToday_({ workdaysOnly: false, skipOnTrip: true }, true, true) === false && be.habitActiveToday_({ workdaysOnly: true, skipOnTrip: "FALSE" }, true, true) === true
    && be.habitActiveToday_({ workdaysOnly: true, skipOnTrip: "FALSE" }, false, false) === false && be.habitActiveToday_({ workdaysOnly: true }, true, false) === true);
check("公式開頭會被偵測", ["=1+1", "+1", "-1", "@SUM(A1)"].every(be.needsTextGuard_) && !be.needsTextGuard_("鉀 K"));
const fakeSheet = {
  getLastRow: () => 4,
  getRange: (r, c, nr, nc) => ({
    setNumberFormat: f => { calls.formats.push([r, c, f]); },
    setValues: v => { calls.rows.push([r, c, v]); },
    setValue: v => { calls.rows.push([r, c, v]); },
  }),
};
be.appendRowSafe_(fakeSheet, ["id", "=HYPERLINK(\"x\")", "正常", 12]);
check("appendRowSafe_：只有公式那格設成純文字格式", calls.formats.length === 1 && calls.formats[0][1] === 2 && calls.formats[0][2] === "@", calls.formats);
check("appendRowSafe_：寫在最後一列的下一列", calls.rows[0][0] === 5);
const norm = be.normalizeLabExtras_([{ name: "X", value: "1,000", unit: "u" }, { name: "X", value: 7 }, { name: "  ", value: 1 }]);
check("驗血其他項目：同名去重（最後一筆為準）、千分位", norm.order.length === 1 && norm.byName.X.value === 7, norm);
let threw = false;
try { be.normalizeLabExtras_([{ name: "Y", value: "abc" }]); } catch (e) { threw = true; }
check("驗血其他項目：無效數值丟錯、不寫入", threw);

const throws = f => { try { f(); return false; } catch (e) { return true; } };
check("numArg_：千分位 1,000 → 1000", be.numArg_("1,000", "金額") === 1000);
check("numArg_：abc 丟錯（不是存成 0）", throws(() => be.numArg_("abc", "金額")));
check("numArg_：必填空白丟錯；emptyValue 空白回傳預設", throws(() => be.numArg_("", "帳單全額")) && be.numArg_("", "最低", { emptyValue: 0 }) === 0);
check("numArg_：整數、範圍檢查", throws(() => be.numArg_("1.5", "次數", { int: true })) && throws(() => be.numArg_("40", "星期", { max: 6 })) && throws(() => be.numArg_("-1", "金額", { min: 0 })));
check("所有金額寫入入口都用 numArg_（Code.gs 不再有 parseFloat/parseInt 解析輸入）", !/parseFloat\(|parseInt\(/.test(read("apps-script/Code.gs").replace(/\/\/.*$/gm, "")));

console.log("後端：欄位型別驗證（文字／日期／時間／列舉）");
check("dateArg_：2026-02-30 無效、2026-02-28 有效", throws(() => be.dateArg_("2026-02-30", "x")) && be.dateArg_("2026-02-28", "x") === "2026-02-28");
check("dateArg_：optional 空白通過，必填空白丟錯", be.dateArg_("", "x", { optional: true }) === "" && throws(() => be.dateArg_("", "x")));
check("monthArg_ / timeArg_", be.monthArg_("2026-10", "x") === "2026-10" && throws(() => be.monthArg_("2026-13", "x")) && be.timeArg_("", "x") === "" && be.timeArg_("08:30", "x") === "08:30" && throws(() => be.timeArg_("25:00", "x")));
check("tagsArg_：全形逗號、去重、上限；addRecipe 名稱必填", be.tagsArg_("主菜，低醣, 主菜") === "主菜,低醣" && throws(() => be.tagsArg_("a".repeat(21))) && throws(() => be.tagsArg_("1,2,3,4,5,6,7,8,9,10,11")) && throws(() => be.addRecipe({ name: " " })));
{
  const mk = (headers) => { const rows = []; return { rows, getLastColumn: () => headers.length, getLastRow: () => 1 + rows.length, getDataRange: () => ({ getValues: () => [headers, ...rows] }),
    getRange: (r, c) => ({ getValues: () => [headers], setNumberFormat() { return this; }, setValue(v) { if (rows[r - 2]) rows[r - 2][c - 1] = v; }, setValues: v => rows.push(v[0]) }), deleteRow: (n) => { rows.splice(n - 2, 1); } }; };
  const sh = mk(["id", "habitId", "periodKey", "count", "createdAt", "exercise", "synced"]);
  const realToday = be.todayStr_; be.todayStr_ = () => "2026-10-19";
  const realUuid = be.Utilities.getUuid; let uc = 0; be.Utilities.getUuid = () => "hl-" + (++uc);
  const old = be.SpreadsheetApp.getActiveSpreadsheet; be.SpreadsheetApp.getActiveSpreadsheet = () => ({ getSheetByName: () => sh });
  const realData = be.getData; be.getData = () => ({});
  try {
    check("toggleHabitLog：今天與過去的日期可以打卡（補打卡）", (() => { be.toggleHabitLog("h1", "2026-10-19", "1"); be.toggleHabitLog("h1", "2026-10-15", "1"); return sh.rows.length === 2; })());
    const n = sh.rows.length;
    check("toggleHabitLog：還沒到的日期（明天）、還沒到的週（下週一）、還沒到的月份都丟錯且不寫入", ["2026-10-20", "2026-10-26", "2026-11"].every(k => throws(() => be.toggleHabitLog("h1", k, "1"))) && sh.rows.length === n);
    check("toggleHabitLog：這個月與這週一（≤今天）可以打卡", (() => { be.toggleHabitLog("h2", "2026-10", "1"); be.toggleHabitLog("h3", "2026-10-19", "3"); return sh.rows.length === n + 2; })());
  } finally { be.SpreadsheetApp.getActiveSpreadsheet = old; be.todayStr_ = realToday; be.Utilities.getUuid = realUuid; be.getData = realData; }
}
{
  const mk = (headers) => { const rows = []; return { rows, getLastColumn: () => headers.length, getLastRow: () => 1 + rows.length, getDataRange: () => ({ getValues: () => [headers, ...rows] }),
    getRange: (r, c) => ({ getValues: () => [headers], setNumberFormat() { return this; }, setValue(v) { if (rows[r - 2]) rows[r - 2][c - 1] = v; }, setValues: v => rows.push(v[0]) }), deleteRow: (n) => { rows.splice(n - 2, 1); } }; };
  const sh = mk(be.PLACE_HEADERS);
  const realUuid = be.Utilities.getUuid; let uc = 0; be.Utilities.getUuid = () => "pl-" + (++uc);
  const realToday = be.todayStr_; be.todayStr_ = () => "2026-10-14";
  const old = be.SpreadsheetApp.getActiveSpreadsheet; be.SpreadsheetApp.getActiveSpreadsheet = () => ({ getSheetByName: () => sh });
  const col = (h) => be.PLACE_HEADERS.indexOf(h);
  try {
    be.addPlace({ name: "阿財滷肉飯" });
    check("addPlace：只有店名就能新增（其餘空白）、狀態是 want、評分 0", sh.rows.length === 1 && sh.rows[0][col("name")] === "阿財滷肉飯" && sh.rows[0][col("status")] === "want" && sh.rows[0][col("rating")] === 0 && sh.rows[0][col("city")] === "", sh.rows[0]);
    check("addPlace：空店名、壞連結（javascript:）、太長丟錯且不寫入", [{ name: " " }, { name: "x", source: "javascript:alert(1)" }, { name: "x", mapUrl: "ftp://x" }, { name: "a".repeat(101) }].every(o => throws(() => be.addPlace(o))) && sh.rows.length === 1);
    const id = sh.rows[0][0];
    be.updatePlace({ id, name: "阿財滷肉飯", country: "台灣", city: "台北市", area: "大安區", tags: "小吃，滷肉飯, 小吃", dishes: "滷肉飯", mapUrl: "https://maps.app.goo.gl/x" });
    check("updatePlace：改內容欄位（標籤去重、全形逗號）、不動狀態與評分", sh.rows[0][col("city")] === "台北市" && sh.rows[0][col("tags")] === "小吃,滷肉飯" && sh.rows[0][col("status")] === "want");
    be.setPlaceVisit({ id, status: "visited", rating: "4", review: "好吃" });
    check("setPlaceVisit：去過了＝狀態、評分、日期（預設今天）、心得", sh.rows[0][col("status")] === "visited" && sh.rows[0][col("rating")] === 4 && sh.rows[0][col("visitedAt")] === "2026-10-14" && sh.rows[0][col("review")] === "好吃");
    check("setPlaceVisit：評分超過範圍、壞日期、壞狀態丟錯", throws(() => be.setPlaceVisit({ id, status: "visited", rating: "6" })) && throws(() => be.setPlaceVisit({ id, status: "visited", rating: "3", visitedAt: "2026/10/01" })) && throws(() => be.setPlaceVisit({ id, status: "done" })));
    be.setPlaceVisit({ id, status: "want" });
    check("setPlaceVisit：改回想去＝清掉評分與日期，心得保留", sh.rows[0][col("status")] === "want" && sh.rows[0][col("rating")] === 0 && sh.rows[0][col("visitedAt")] === "" && sh.rows[0][col("review")] === "好吃");
    // import: 補空白欄位 vs 覆蓋
    const r1 = be.importPlaces(JSON.stringify([{ name: "阿財 滷肉飯", city: "台北市", mapUrl: "https://maps.app.goo.gl/x", dishes: "別的餐點", tags: ["夜市"] }, { name: "新店", country: "日本", city: "大阪" }]), "false");
    check("importPlaces（只補空白）：店名比對（忽略空白與大小寫）找到＝補上空白欄位、不蓋已有的餐點、標籤取聯集；沒找到＝新增",
      r1.created === 1 && r1.updated === 1 && sh.rows[0][col("mapUrl")] === "https://maps.app.goo.gl/x" && sh.rows[0][col("dishes")] === "滷肉飯" && sh.rows[0][col("tags")] === "小吃,滷肉飯,夜市" && sh.rows.length === 2, { r1: [r1.created, r1.updated], row: sh.rows[0] });
    const r2 = be.importPlaces([{ name: "阿財滷肉飯", dishes: "招牌滷肉飯" }], true);
    check("importPlaces（覆蓋）：有填的欄位覆蓋已有內容", r2.updated === 1 && sh.rows[0][col("dishes")] === "招牌滷肉飯");
    const r3 = be.importPlaces([{ name: "阿財滷肉飯", city: "新北市", note: "x" }]);
    check("importPlaces：兩邊都有縣市但不同＝不同的店，另外新增", r3.created === 1 && sh.rows.length === 3);
    const n = sh.rows.length;
    check("importPlaces：有一筆壞／批次內重複／空陣列整批不寫", [[{ name: "ok" }, { name: " " }], [{ name: "dup" }, { name: "DUP" }], [{ name: "x", source: "ftp://x" }], []].every(a => throws(() => be.importPlaces(a))) && sh.rows.length === n);
    be.deletePlace(id);
    check("deletePlace：刪掉那一家", !sh.rows.some(x => x[0] === id));
  } finally { be.SpreadsheetApp.getActiveSpreadsheet = old; be.Utilities.getUuid = realUuid; be.todayStr_ = realToday; }
}
{
  const mk = (headers) => { const rows = []; return { rows, getLastColumn: () => headers.length, getLastRow: () => 1 + rows.length, getDataRange: () => ({ getValues: () => [headers, ...rows] }),
    getRange: (r, c) => ({ getValues: () => [headers], setNumberFormat() { return this; }, setValue(v) { if (rows[r - 2]) rows[r - 2][c - 1] = v; }, setValues: v => rows.push(v[0]) }), deleteRow: (n) => { rows.splice(n - 2, 1); } }; };
  const EV = ["id", "date", "owner", "time", "title", "notes", "createdAt", "amount", "hideFromCalendar", "endTime"];
  const sheets = { Events: mk(EV), PetLog: mk(be.PET_LOG_HEADERS), PetLabs: mk(be.PET_LAB_HEADERS), PetLabPrefs: mk(be.PET_LAB_PREF_HEADERS), PetSkipped: mk(be.PET_SKIP_HEADERS) };
  const realUuid = be.Utilities.getUuid; let uc = 0; be.Utilities.getUuid = () => "ev-" + (++uc);
  const realToday = be.todayStr_, realDirty = be.markCalendarDirty_; be.todayStr_ = () => "2026-10-11"; be.markCalendarDirty_ = () => {};
  const old = be.SpreadsheetApp.getActiveSpreadsheet; be.SpreadsheetApp.getActiveSpreadsheet = () => ({ getSheetByName: n => sheets[n] });
  try {
    const base = { date: "2026-10-10", time: "", endTime: "", title: "買飼料", notes: "主食罐", owner: "咪嚕", amount: "", hideFromCalendar: "false", petLogType: "food", petLogAmount: "520" };
    const res = be.addEventWithPetLog_(base);
    check("addEventWithPetLog_：事件與寵物紀錄一起寫入，寵物紀錄的 sourceEventId＝事件 id、金額／備註／日期帶過去",
      sheets.Events.rows.length === 1 && sheets.PetLog.rows.length === 1 && sheets.PetLog.rows[0][7] === sheets.Events.rows[0][0] && sheets.PetLog.rows[0][1] === "咪嚕" && sheets.PetLog.rows[0][2] === "food" && sheets.PetLog.rows[0][5] === 520 && sheets.PetLog.rows[0][6] === "主食罐" && res.petLogged === "created", { ev: sheets.Events.rows, pl: sheets.PetLog.rows });
    const nE = sheets.Events.rows.length, nP = sheets.PetLog.rows.length;
    check("addEventWithPetLog_：還沒到的預約、不是寵物、不認得的類型、壞金額都丟錯，事件也不會寫（驗證在寫入之前）",
      [{ date: "2026-10-12" }, { owner: "me" }, { petLogType: "xx" }, { petLogAmount: "abc" }].every(o => throws(() => be.addEventWithPetLog_(Object.assign({}, base, o)))) && sheets.Events.rows.length === nE && sheets.PetLog.rows.length === nP);
    be.addEvent("2026-10-09", "", "看醫生", "", "林萌", "", "false", "");
    const plainId = sheets.Events.rows[sheets.Events.rows.length - 1][0];
    const up1 = be.updateEventWithPetLog_(Object.assign({}, base, { id: plainId, date: "2026-10-09", title: "看醫生", owner: "林萌", petLogType: "vet", petLogAmount: "" }));
    const up2 = be.updateEventWithPetLog_(Object.assign({}, base, { id: plainId, date: "2026-10-09", title: "看醫生", owner: "林萌", petLogType: "vet", petLogAmount: "" }));
    check("updateEventWithPetLog_：編輯舊事件時登記（created），同一個事件再登記不會重複（exists）", up1.petLogged === "created" && up2.petLogged === "exists" && sheets.PetLog.rows.filter(r => r[7] === plainId).length === 1);
    be.addPetLog(Object.assign({}, { pet: "咪嚕", type: "medicine", date: "2026-10-10", title: "點藥", amount: "", note: "", sourceEventId: "rec_r1_2026-10-10" }));
    check("addPetLog：帶 sourceEventId（循環行程某一次）同一次不能記兩遍", throws(() => be.addPetLog({ pet: "咪嚕", type: "medicine", date: "2026-10-10", title: "點藥", amount: "", note: "", sourceEventId: "rec_r1_2026-10-10" })));
    be.skipPetEvents(JSON.stringify(["ev-a", "ev-b"]));
    be.skipPetEvents(["ev-b", "ev-c"]);
    const info = be.getPetPendingInfo();
    check("skipPetEvents：記下事件 id、重複的不重複記；getPetPendingInfo 回傳已登記與已略過的 id", sheets.PetSkipped.rows.length === 3 && info.skipped.join() === "ev-a,ev-b,ev-c" && info.done.includes(plainId) && throws(() => be.skipPetEvents([])), { skipped: info.skipped, done: info.done });
  } finally { be.SpreadsheetApp.getActiveSpreadsheet = old; be.Utilities.getUuid = realUuid; be.todayStr_ = realToday; be.markCalendarDirty_ = realDirty; }
}
{
  const mk = (headers) => { const rows = []; return { rows, getLastColumn: () => headers.length, getLastRow: () => 1 + rows.length, getDataRange: () => ({ getValues: () => [headers, ...rows] }),
    getRange: (r, c) => ({ getValues: () => [headers], setNumberFormat() { return this; }, setValue(v) { if (rows[r - 2]) rows[r - 2][c - 1] = v; }, setValues: v => rows.push(v[0]) }), deleteRow: (n) => { rows.splice(n - 2, 1); } }; };
  const sh = mk(be.UTILITY_HEADERS);
  const realUuid = be.Utilities.getUuid; let uc = 0; be.Utilities.getUuid = () => "util-" + (++uc); // 其他測試的假 uuid 是固定字串，這裡要每筆不同
  const old = be.SpreadsheetApp.getActiveSpreadsheet; be.SpreadsheetApp.getActiveSpreadsheet = () => ({ getSheetByName: () => sh });
  try {
    be.addUtilityBill({ type: "electric", billingMonth: "2026-08", months: "2", amount: "3,600", note: "夏天" });
    check("addUtilityBill：依欄位寫入（金額 3,600 → 3600、月數轉數字）", sh.rows.length === 1 && sh.rows[0][1] === "electric" && sh.rows[0][3] === 2 && sh.rows[0][4] === 3600 && sh.rows[0][5] === "夏天", sh.rows);
    be.addUtilityBill({ type: "electric", billingMonth: "2026-08", months: "2", amount: "3800", note: "" });
    check("addUtilityBill：同類型同月份＝更新那一筆，不重複新增", sh.rows.length === 1 && sh.rows[0][4] === 3800, sh.rows);
    check("addUtilityBill：更新時備註留空＝保留原備註", sh.rows[0][5] === "夏天", sh.rows);
    be.addUtilityBill({ type: "electric", billingMonth: "2026-08", months: "1", amount: "", usage: "800" });
    check("addUtilityBill：已有帳單只補用量 → 金額與計費月數保留、用量更新", sh.rows.length === 1 && sh.rows[0][4] === 3800 && sh.rows[0][3] === 2 && sh.rows[0][7] === 800, sh.rows);
    be.addUtilityBills([{ type: "electric", billingMonth: "2026-08", months: "2", amount: "3800" }]);
    check("addUtilityBills：已有帳單只給金額 → 用量保留", sh.rows.length === 1 && sh.rows[0][4] === 3800 && sh.rows[0][7] === 800, sh.rows);
    be.addUtilityBill({ type: "gas", billingMonth: "2026-08", months: "1", amount: "450" });
    check("同月份不同類型是兩筆", sh.rows.length === 2);
    const n = sh.rows.length;
    check("addUtilityBill：不認得的類型／壞月份／壞金額／月數 0 或 13／負金額都丟錯且不寫入",
      [{ type: "net" }, { billingMonth: "2026-13" }, { amount: "abc" }, { months: "0" }, { months: "13" }, { amount: "-1" }].every(o => throws(() => be.addUtilityBill(Object.assign({ type: "water", billingMonth: "2026-09", months: "2", amount: "100" }, o)))) && sh.rows.length === n);
    be.addUtilityBill({ type: "water", billingMonth: "2026-08", months: "2", amount: "500", usage: "40" });
    check("addUtilityBill：用量寫進 usage 欄（轉數字）；同月份再新增可更新用量", sh.rows[sh.rows.length - 1][7] === 40 && (be.addUtilityBill({ type: "water", billingMonth: "2026-08", months: "2", amount: "520", usage: "42" }), sh.rows[sh.rows.length - 1][7] === 42 && sh.rows[sh.rows.length - 1][4] === 520));
    check("addUtilityBill：壞用量（abc、負數）丟錯", throws(() => be.addUtilityBill({ type: "water", billingMonth: "2026-09", months: "2", amount: "1", usage: "abc" })) && throws(() => be.addUtilityBill({ type: "water", billingMonth: "2026-09", months: "2", amount: "1", usage: "-3" })));
    const legacy = mk(be.UTILITY_HEADERS.slice(0, 7));
    be.SpreadsheetApp.getActiveSpreadsheet = () => ({ getSheetByName: () => legacy });
    be.addUtilityBill({ type: "gas", billingMonth: "2026-07", months: "1", amount: "300" });
    be.addUtilityBill({ type: "gas", billingMonth: "2026-07", months: "1", amount: "310" });
    check("舊的 UtilityBills（沒有 usage 欄）：沒填用量照常新增與更新；填了用量丟錯要求補欄位",
      legacy.rows.length === 1 && legacy.rows[0].length === 7 && legacy.rows[0][4] === 310 && throws(() => be.addUtilityBill({ type: "gas", billingMonth: "2026-08", months: "1", amount: "1", usage: "10" })) && legacy.rows.length === 1);
    be.SpreadsheetApp.getActiveSpreadsheet = () => ({ getSheetByName: () => sh });
    const before = sh.rows.length;
    be.addUtilityBills(JSON.stringify([{ type: "electric", billingMonth: "2025-08", months: "2", amount: "3000", usage: "700" }, { type: "water", billingMonth: "2025-08", months: "2", amount: "400" }, { type: "electric", billingMonth: "2026-08", months: "2", amount: "3700", usage: "810" }]));
    check("addUtilityBills：批次新增，已有的同類型同月份＝更新（2026-08 電變 3700），其餘新增", sh.rows.length === before + 2 && sh.rows.find(x => x[1] === "electric" && x[2] === "2026-08")[4] === 3700 && sh.rows.find(x => x[1] === "electric" && x[2] === "2025-08")[7] === 700);
    const n3 = sh.rows.length;
    check("addUtilityBills：有一筆壞／批次內重複／空陣列整批不寫", [[{ type: "gas", billingMonth: "2025-01", months: "1", amount: "1" }, { type: "bad", billingMonth: "2025-02", months: "1", amount: "1" }], [{ type: "gas", billingMonth: "2025-01", months: "1", amount: "1" }, { type: "gas", billingMonth: "2025-01", months: "1", amount: "2" }], []].every(a => throws(() => be.addUtilityBills(a))) && sh.rows.length === n3);
    be.addUtilityBill({ type: "water", billingMonth: "2025-05", months: "2", amount: "", usage: "39" });
    check("addUtilityBill：只有用量（金額留空）可以寫入；金額與用量都沒有、都是空白丟錯", sh.rows.find(x => x[1] === "water" && x[2] === "2025-05")[4] === "" && sh.rows.find(x => x[1] === "water" && x[2] === "2025-05")[7] === 39 && throws(() => be.addUtilityBill({ type: "water", billingMonth: "2025-07", months: "2", amount: "", usage: "" })) && throws(() => be.addUtilityBills([{ type: "water", billingMonth: "2025-07", months: "2" }])));
    const legacy2 = mk(be.UTILITY_HEADERS.slice(0, 7));
    be.SpreadsheetApp.getActiveSpreadsheet = () => ({ getSheetByName: () => legacy2 });
    check("舊的 UtilityBills（沒有 usage 欄）：只有用量要求先補 usage 欄，不寫入", throws(() => be.addUtilityBill({ type: "water", billingMonth: "2025-07", months: "2", amount: "", usage: "30" })) && legacy2.rows.length === 0);
    be.SpreadsheetApp.getActiveSpreadsheet = () => ({ getSheetByName: () => sh });
    const gasId = sh.rows[1][0];
    check("updateUtilityBill：改成跟同類型別筆相同月份要丟錯；改自己的月份沒事", throws(() => be.updateUtilityBill({ id: gasId, type: "electric", billingMonth: "2026-08", months: "1", amount: "1" })) && (be.updateUtilityBill({ id: gasId, type: "gas", billingMonth: "2026-09", months: "1", amount: "500" }), sh.rows[1][4] === 500));
    be.deleteUtilityBill(gasId);
    check("deleteUtilityBill：只刪掉那一筆（瓦斯），電與水還在", !sh.rows.some(x => x[1] === "gas") && sh.rows.some(x => x[1] === "electric") && sh.rows.some(x => x[1] === "water"));
  } finally { be.SpreadsheetApp.getActiveSpreadsheet = old; be.Utilities.getUuid = realUuid; }
}
{
  const mk = (headers) => { const rows = []; return { rows, getLastColumn: () => headers.length, getLastRow: () => 1 + rows.length, getDataRange: () => ({ getValues: () => [headers, ...rows] }),
    getRange: (r, c) => ({ getValues: () => [headers], setNumberFormat() { return this; }, setValue(v) { if (rows[r - 2]) rows[r - 2][c - 1] = v; }, setValues: v => rows.push(v[0]) }), deleteRow: (n) => { rows.splice(n - 2, 1); } }; };
  const sheets = { PetLabs: mk(be.PET_LAB_HEADERS), PetLabPrefs: mk(be.PET_LAB_PREF_HEADERS), PetLog: mk(be.PET_LOG_HEADERS), PetSkipped: mk(be.PET_SKIP_HEADERS) };
  const old = be.SpreadsheetApp.getActiveSpreadsheet; be.SpreadsheetApp.getActiveSpreadsheet = () => ({ getSheetByName: n => sheets[n] });
  try {
    const items = [{ name: "ALT", value: "45", unit: "U/L", refLow: "10", refHigh: "100" }, { name: "BUN", value: "12", unit: "mg/dL", refLow: "", refHigh: "" }];
    be.addPetLabEntry({ pet: "咪嚕", date: "2026-03-01", items: JSON.stringify(items) });
    check("addPetLabEntry：一個項目一列，依欄位寫入（數值轉數字、範圍空白留空）", sheets.PetLabs.rows.length === 2 && sheets.PetLabs.rows[0][3] === "ALT" && sheets.PetLabs.rows[0][4] === 45 && sheets.PetLabs.rows[0][6] === 10 && sheets.PetLabs.rows[1][6] === "", sheets.PetLabs.rows);
    be.addPetLabEntry({ pet: "咪嚕", date: "2026-03-01", items: [{ name: "ALT", value: 50, unit: "U/L", refLow: 10, refHigh: 100 }] });
    check("addPetLabEntry：同寵物同日同名稱更新那一列，不重複新增", sheets.PetLabs.rows.length === 2 && sheets.PetLabs.rows[0][4] === 50);
    const n = sheets.PetLabs.rows.length;
    check("addPetLabEntry：壞寵物／壞日期／空名稱／重複名稱／壞數字／下限大於上限／空陣列都丟錯且不寫入",
      [{ pet: "旺財" }, { date: "2026/03/01" }, { items: [{ name: " ", value: 1 }] }, { items: [{ name: "A", value: 1 }, { name: "A", value: 2 }] }, { items: [{ name: "A", value: "x" }] }, { items: [{ name: "A", value: 1, refLow: 10, refHigh: 5 }] }, { items: [] }]
        .every(o => throws(() => be.addPetLabEntry(Object.assign({ pet: "咪嚕", date: "2026-03-02", items: [{ name: "ok", value: 1 }] }, o)))) && sheets.PetLabs.rows.length === n);
    be.addPetLabEntry({ pet: "林萌", date: "2026-03-01", items: [{ name: "ALT", value: 30 }] });
    be.deletePetLabDay("咪嚕", "2026-03-01");
    check("deletePetLabDay：只刪該寵物該天，不動別隻", sheets.PetLabs.rows.length === 1 && sheets.PetLabs.rows[0][1] === "林萌");
    be.setPetLabPref({ pet: "咪嚕", name: "BUN", mode: "ok", refLow: "5", refHigh: "", note: "醫師說無妨" });
    check("setPetLabPref：ok 模式範圍清空、備註寫入", sheets.PetLabPrefs.rows.length === 1 && sheets.PetLabPrefs.rows[0][3] === "ok" && sheets.PetLabPrefs.rows[0][4] === "" && sheets.PetLabPrefs.rows[0][6] === "醫師說無妨", sheets.PetLabPrefs.rows);
    be.setPetLabPref({ pet: "咪嚕", name: "BUN", mode: "range", refLow: "10", refHigh: "30", note: "" });
    check("setPetLabPref：同寵物同項目只有一筆，重設是更新", sheets.PetLabPrefs.rows.length === 1 && sheets.PetLabPrefs.rows[0][3] === "range" && sheets.PetLabPrefs.rows[0][4] === 10 && sheets.PetLabPrefs.rows[0][5] === 30);
    check("setPetLabPref：range 沒填任何範圍／下限大於上限／壞 mode 丟錯", throws(() => be.setPetLabPref({ pet: "咪嚕", name: "X", mode: "range", refLow: "", refHigh: "" })) && throws(() => be.setPetLabPref({ pet: "咪嚕", name: "X", mode: "range", refLow: "9", refHigh: "3" })) && throws(() => be.setPetLabPref({ pet: "咪嚕", name: "X", mode: "zzz" })));
    be.clearPetLabPref("咪嚕", "BUN");
    check("clearPetLabPref：刪掉設定", sheets.PetLabPrefs.rows.length === 0);
  } finally { be.SpreadsheetApp.getActiveSpreadsheet = old; }
}
{
  const mk = (headers, rows) => ({ rows, getLastColumn: () => headers.length, getLastRow: () => 1 + rows.length, getDataRange: () => ({ getValues: () => [headers, ...rows] }),
    getRange: (r, c) => ({ getValues: () => [headers], setNumberFormat() { return this; }, setValue(v) { rows[r - 2][c - 1] = v; }, setValues: v => rows.push(v[0]) }) });
  const withSheet = (sh, fn) => { const old = be.SpreadsheetApp.getActiveSpreadsheet; be.SpreadsheetApp.getActiveSpreadsheet = () => ({ getSheetByName: () => sh }); try { return fn(); } finally { be.SpreadsheetApp.getActiveSpreadsheet = old; } };
  const legacy = mk(be.PET_LOG_HEADERS.slice(0, 9), []);
  withSheet(legacy, () => be.addPetLog({ pet: "咪嚕", type: "food", date: "2026-10-01", title: "罐", amount: "", note: "到期 2027/03" }));
  check("PetLog 還沒有 finishedAt 欄（9 欄）也能照常新增，依表頭名稱寫入", legacy.rows[0] && legacy.rows[0].length === 9 && legacy.rows[0][6] === "到期 2027/03", legacy.rows[0]);
  check("setPetLogFinished：還沒有 finishedAt 欄 → 丟錯要求補欄位", withSheet(legacy, () => throws(() => be.setPetLogFinished(legacy.rows[0][0], "2026-10-10"))));
  const full = mk(be.PET_LOG_HEADERS, []);
  withSheet(full, () => be.addPetLog({ pet: "咪嚕", type: "food", date: "2026-10-01", title: "罐", amount: "", note: "" }));
  const id = full.rows[0][0];
  withSheet(full, () => be.setPetLogFinished(id, "2026-10-20"));
  check("setPetLogFinished：寫進 finishedAt 欄；空白清除", full.rows[0][9] === "2026-10-20" && (withSheet(full, () => be.setPetLogFinished(id, "")), full.rows[0][9] === ""), full.rows[0]);
  check("setPetLogFinished：早於購買日、壞日期、找不到的 id 都丟錯", withSheet(full, () => throws(() => be.setPetLogFinished(id, "2026-09-30")) && throws(() => be.setPetLogFinished(id, "2026/10/20")) && throws(() => be.setPetLogFinished("nope", "2026-10-20"))));
}
{
  check("後端 importPetEvents 吃 JSON 字串", (() => { const rows = []; const sh = { getLastColumn: () => 9, getLastRow: () => 1 + rows.length, getDataRange: () => ({ getValues: () => [be.PET_LOG_HEADERS, ...rows] }), getRange: () => ({ getValues: () => [be.PET_LOG_HEADERS], setNumberFormat() {}, setValues: v => rows.push(v[0]) }) }; const old = be.SpreadsheetApp.getActiveSpreadsheet; be.SpreadsheetApp.getActiveSpreadsheet = () => ({ getSheetByName: () => sh }); try { be.importPetEvents(JSON.stringify([{ eventId: "e1", pet: "林萌", type: "grooming", date: "2025-05-17", title: "肚肚洗澡", amount: "", note: "" }])); return rows.length === 1; } finally { be.SpreadsheetApp.getActiveSpreadsheet = old; } })());
}
{
  const mkSheet = (headers) => { const rows = []; return { rows, getLastColumn: () => headers.length, getLastRow: () => 1 + rows.length, getDataRange: () => ({ getValues: () => [headers, ...rows] }), getRange: () => ({ getValues: () => [headers], setNumberFormat() {}, setValues: v => rows.push(v[0]) }) }; };
  const withSheet = (sh, fn) => { const old = be.SpreadsheetApp.getActiveSpreadsheet; be.SpreadsheetApp.getActiveSpreadsheet = () => ({ getSheetByName: () => sh }); try { return fn(); } finally { be.SpreadsheetApp.getActiveSpreadsheet = old; } };
  const good = { pet: "咪嚕", type: "food", date: "2026-10-10", title: "主食罐", amount: "520", note: "" };
  const sh = mkSheet(be.PET_LOG_HEADERS);
  withSheet(sh, () => { be.addPetLog(good); });
  check("addPetLog：依欄位寫入（寵物、類型、金額轉數字、sourceEventId 空）", sh.rows[0] && sh.rows[0][1] === "咪嚕" && sh.rows[0][2] === "food" && sh.rows[0][5] === 520 && sh.rows[0][7] === "", sh.rows[0]);
  check("addPetLog：不認得的寵物／類型、壞日期、空品項、負金額都丟錯且不寫入",
    withSheet(sh, () => { const n = sh.rows.length; return [{ pet: "旺財" }, { type: "xx" }, { date: "2026/10/10" }, { title: " " }, { amount: "-5" }].every(o => throws(() => be.addPetLog(Object.assign({}, good, o)))) && sh.rows.length === n; }));
  const sh2 = mkSheet(be.PET_LOG_HEADERS);
  withSheet(sh2, () => {
    be.importPetEvents([{ eventId: "e1", pet: "林萌", type: "vet", date: "2026-09-01", title: "洗牙", amount: 3000, note: "" }, { eventId: "e2", pet: "咪嚕", type: "litter", date: "2026-09-02", title: "貓砂", amount: "", note: "" }]);
    be.importPetEvents([{ eventId: "e1", pet: "林萌", type: "vet", date: "2026-09-01", title: "洗牙", amount: 3000, note: "" }]);
  });
  check("importPetEvents：寫入 sourceEventId、重複的來源事件不重複搬", sh2.rows.length === 2 && sh2.rows[0][7] === "e1" && sh2.rows[1][7] === "e2", sh2.rows);
  check("importPetEvents：有一筆壞整批不寫", withSheet(sh2, () => { const n = sh2.rows.length; return throws(() => be.importPetEvents([{ eventId: "e3", pet: "咪嚕", type: "food", date: "2026-09-03", title: "ok", amount: "", note: "" }, { eventId: "e4", pet: "咪嚕", type: "bad", date: "2026-09-03", title: "x", amount: "", note: "" }])) && sh2.rows.length === n; }));
}
{
  const E = (title, time, owner = "me") => ({ title, time, owner });
  const sorted = be.sortEventsByTime_([E("晚", "19:00"), E("全天", ""), E("早", "08:30"), E("同時間 A", "10:00"), E("同時間 B", "10:00"), E("午", "12:00")]).map(e => e.title).join();
  check("sortEventsByTime_：全天排最前、其餘由早到晚、同時間保持原順序", sorted === "全天,早,同時間 A,同時間 B,午,晚", sorted);
  const src = [E("b", "09:00"), E("a", "08:00")];
  check("sortEventsByTime_：不改動傳入的陣列", (be.sortEventsByTime_(src), src[0].title === "b"));
}
{
  const mkSheet = (headers) => { const rows = []; return { rows, getLastColumn: () => headers.length, getLastRow: () => 1, getDataRange: () => ({ getValues: () => [headers] }), getRange: (r, c, nr, nc) => ({ getValues: () => [headers], setNumberFormat() {}, setValues: v => rows.push(v[0]) }) }; };
  const withSheet = (sh, fn) => { const old = be.SpreadsheetApp.getActiveSpreadsheet; be.SpreadsheetApp.getActiveSpreadsheet = () => ({ getSheetByName: () => sh }); try { return fn(); } finally { be.SpreadsheetApp.getActiveSpreadsheet = old; } };
  const H = ["id", "date", "period", "systolic", "diastolic", "pulse", "createdAt", "note"];
  const sh = mkSheet(H);
  withSheet(sh, () => { try { be.addBloodPressureReading("2026-10-10", "evening", "135", "88", "70", "晚餐吃火鍋"); } catch (e) {} });
  check("addBloodPressureReading：備註依表頭名稱寫進 note 欄", sh.rows[0] && sh.rows[0][2] === "evening" && sh.rows[0][5] === 70 && sh.rows[0][7] === "晚餐吃火鍋", sh.rows[0]);
  const old7 = mkSheet(H.slice(0, 7));
  check("BloodPressure 還沒有 note 欄：有填備註丟錯且不寫入；沒填備註照常寫入",
    withSheet(old7, () => throws(() => be.addBloodPressureReading("2026-10-10", "evening", "135", "88", "70", "x")) && old7.rows.length === 0 && (be.addBloodPressureReading("2026-10-10", "evening", "135", "88", "70", ""), old7.rows.length === 1 && old7.rows[0].length === 7)));
}
check("setRecipeRating：評分要 0–5 整數", throws(() => be.setRecipeRating("x", "6")) && throws(() => be.setRecipeRating("x", "2.5")) && throws(() => be.setRecipeRating("x", "abc")));
check("enumArg_：不在清單丟錯；空白可給預設", throws(() => be.enumArg_("x", "對象", ["me"])) && be.enumArg_("", "對象", ["me"], { emptyValue: "" }) === "");
check("textArg_：必填、長度上限、trim", throws(() => be.textArg_("  ", "標題", { required: true })) && throws(() => be.textArg_("a".repeat(11), "標題", { max: 10 })) && be.textArg_("  hi ", "標題") === "hi");
{
  const rows = [];
  const sheet = { getDataRange: () => ({ getValues: () => [["id"]] }), getLastRow: () => 1, getRange: (r, c, nr, nc) => ({ setNumberFormat() {}, setValues: v => rows.push(v[0]) }) };
  gs.SpreadsheetApp.getActiveSpreadsheet = () => ({ getSheetByName: () => sheet });
  be.SpreadsheetApp.getActiveSpreadsheet = gs.SpreadsheetApp.getActiveSpreadsheet;
  be.addEvent("2026-10-05", "08:30", "看牙醫", "備註", "me", "1,200", "false");
  check("addEvent：欄位依型別寫入（金額 1,200 → 1200、owner/時間正確）", rows[0] && rows[0][1] === "2026-10-05" && rows[0][2] === "me" && rows[0][3] === "08:30" && rows[0][7] === 1200 && rows[0][8] === false, rows[0]);
  check("addEvent：壞日期／壞金額／空標題都丟錯且不寫入",
    (() => { const n = rows.length; return throws(() => be.addEvent("2026/10/05", "", "x", "", "me", "", "")) && throws(() => be.addEvent("2026-10-05", "", "x", "", "me", "abc", "")) && throws(() => be.addEvent("2026-10-05", "", " ", "", "me", "", "")) && rows.length === n; })());
  check("addEvent：結束時間要有開始時間、要晚於開始時間；有效的會寫入（列的最後一欄）", throws(() => be.addEvent("2026-10-05", "", "x", "", "me", "", "", "10:00")) && throws(() => be.addEvent("2026-10-05", "10:00", "x", "", "me", "", "", "09:00")) && throws(() => be.addEvent("2026-10-05", "10:00", "x", "", "me", "", "", "10:00")) && (be.addEvent("2026-10-05", "10:00", "有結束", "", "me", "", "", "11:30"), rows[rows.length - 1][9] === "11:30"), rows[rows.length - 1]);
  check("addCreditCardBill：銀行必填、月份格式、金額 abc 丟錯", throws(() => be.addCreditCardBill("", "2026-10", "2026-10-20", "100", "")) && throws(() => be.addCreditCardBill("國泰", "2026-10-01", "2026-10-20", "100", "")) && throws(() => be.addCreditCardBill("國泰", "2026-10", "2026-10-20", "abc", "")));
}

console.log("後端：同步到 Google 行事曆（對帳）");
{
  const ev = (o) => Object.assign({ id: "e1", date: "2026-10-10", time: "", title: "看牙醫", owner: "me", notes: "", hideFromCalendar: false }, o);
  const rule = (o) => Object.assign({ id: "r1", owner: "shared", title: "打球", time: "19:00", notes: "", frequency: "weekly", dayOfWeek: 3, dayOfMonth: "", endDate: "" }, o);
  const today = "2026-10-07"; // 週三
  let d = be.desiredCalendarEvents_([ev({}), ev({ id: "e2", time: "08:30", owner: "林萌", title: "打疫苗", notes: "地圖連結" }), ev({ id: "e3", hideFromCalendar: true }), ev({ id: "e4", date: "2026-09-01" })], [], [], today);
  check("desired：一次性事件（owner 標籤、有時間／全天、備註）；記帳用與太舊的不同步", d.length === 2 && d[0].title === "[承承] 看牙醫" && d[0].time === "" && d[1].title === "[林萌] 打疫苗" && d[1].time === "08:30" && d[1].description === "地圖連結", d);
  d = be.desiredCalendarEvents_([], [rule({})], [], today);
  check("desired：每週三循環展開成單次（視窗 −7 ～ +120 天）、key 含規則 id 與日期", d.length >= 17 && d.length <= 19 && d.every(x => x.key.startsWith("r:r1:") && be.calWeekday_(x.date) === 3 && x.title === "[一起] 打球" && x.time === "19:00"), d.length);
  d = be.desiredCalendarEvents_([], [rule({ endDate: "2026-10-14" })], [{ recurringId: "r1", date: "2026-10-07" }], today);
  check("desired：截止日當天含、之後不展開；跳過日被扣掉", d.map(x => x.date).join() === "2026-09-30,2026-10-14", d.map(x => x.date));
  d = be.desiredCalendarEvents_([], [rule({ frequency: "monthly", dayOfWeek: "", dayOfMonth: 15, time: "" })], [], today);
  check("desired：每月 15 號（沒時間 = 全天）", d.length >= 4 && d.every(x => x.date.endsWith("-15") && x.time === ""), d.map(x => x.date));
  d = be.desiredCalendarEvents_([ev({ time: "11:00" }), ev({ id: "e2", time: "11:00", endTime: "12:30" }), ev({ id: "e3", time: "23:30" }), ev({ id: "e4" })], [rule({ endTime: "21:00" })], [], today);
  check("desired：沒填結束時間 = 開始 + 1 小時；有填就用；晚上不跨日（23:30 → 23:59）；全天事件沒有結束時間",
    d[0].endTime === "12:00" && d[1].endTime === "12:30" && d[2].endTime === "23:59" && d[3].endTime === "" && d.filter(x => x.key.startsWith("r:")).every(x => x.endTime === "21:00"), d.slice(0, 4).map(x => x.endTime));
  check("calAddDays_：跨月跨年", be.calAddDays_("2026-12-31", 1) === "2027-01-01" && be.calAddDays_("2026-03-01", -1) === "2026-02-28");

  const D = (key, over) => Object.assign({ key, title: "t", date: "2026-10-10", time: "", description: "" }, over);
  let plan = be.planCalendarSync_([D("a"), D("b", { title: "新" }), D("c")], [{ key: "a", title: "t", date: "2026-10-10", time: "", description: "" }, { key: "b", title: "舊", date: "2026-10-10", time: "", description: "" }, { key: "z", title: "t", date: "2026-10-10", time: "", description: "" }]);
  check("plan：沒變的略過、標題變了更新、新的建立、App 已刪除的移除", plan.unchanged === 1 && plan.update.length === 1 && plan.create.length === 1 && plan.create[0].key === "c" && plan.del.length === 1 && plan.del[0].key === "z", plan);
  plan = be.planCalendarSync_([D("a")], [{ key: "a", title: "t", date: "2026-10-10", time: "", description: "" }]);
  check("plan：完全相同不產生任何動作（冪等）", !plan.create.length && !plan.update.length && !plan.del.length && plan.unchanged === 1);
  plan = be.planCalendarSync_([D("a")], [{ key: "a", title: "t", date: "2026-10-10", time: "", description: "" }, { key: "a", title: "t", date: "2026-10-10", time: "", description: "" }]);
  check("plan：同一個 key 重複出現，多的刪掉", plan.del.length === 1 && plan.unchanged === 1);

  // 假的 CalendarApp：事件物件、getEvents、createEvent、createAllDayEvent
  be.Session = { getScriptTimeZone: () => "Asia/Taipei" };
  be.Utilities.formatDate = (date, tz, fmt) => { const t = new Date(date.getTime() + 8 * 3600000).toISOString(); return fmt === "HH:mm" ? t.slice(11, 16) : t.slice(0, 10); };
  const calEvents = [];
  const mkEvent = (title, start, allDay, desc, end) => {
    const e = { title, start, end: end || start, allDay, desc: desc || "", tag: null, deleted: false };
    return Object.assign(e, {
      getTag: () => e.tag, setTag: (k, v) => { e.tag = v; }, isAllDayEvent: () => e.allDay, getTitle: () => e.title, getAllDayStartDate: () => e.start, getAllDayEndDate: () => e.allEnd || new Date(e.start.getTime() + 86400000),
      getStartTime: () => e.start, getEndTime: () => e.end, getDescription: () => e.desc, setTitle: v => { e.title = v; }, setDescription: v => { e.desc = v; },
      setTime: (s, en) => { e.start = s; e.end = en; }, setAllDayDate: s => { e.start = s; e.allEnd = null; }, setAllDayDates: (s, en) => { e.start = s; e.allEnd = en; }, deleteEvent: () => { e.deleted = true; },
    });
  };
  const fakeCal = {
    getEvents: () => calEvents.filter(e => !e.deleted),
    createEvent: (title, start, end, o) => { const e = mkEvent(title, start, false, o.description, end); calEvents.push(e); return e; },
    createAllDayEvent: (title, day, a, b) => { const e = mkEvent(title, day, true, (b || a).description); if (b) e.allEnd = a; calEvents.push(e); return e; },
  };
  const manual = mkEvent("太太自己加的", new Date("2026-10-12T10:00:00+08:00"), false); calEvents.push(manual); // 沒有標記
  const data = { events: [ev({ time: "08:30" }), ev({ id: "e2", date: "2026-10-11", title: "全天" })], rules: [], exceptions: [] };
  let res = be.reconcileWith_(fakeCal, data, today, true);
  check("乾跑：只算不動（行事曆上沒有新增事件）", res.dryRun && res.created === 2 && calEvents.length === 1);
  res = be.reconcileWith_(fakeCal, data, today, false);
  const synced = calEvents.filter(e => e.tag && !e.deleted);
  check("對帳：建立 2 個、帶標記，定時事件是 08:30–09:30（台灣時間、預設 1 小時）、全天事件是全天", res.created === 2 && synced.length === 2 && synced.find(e => e.tag === "e:e1").start.getTime() === new Date("2026-10-10T08:30:00+08:00").getTime() && synced.find(e => e.tag === "e:e1").end.getTime() === new Date("2026-10-10T09:30:00+08:00").getTime() && synced.find(e => e.tag === "e:e2").allDay === true);
  data.events[0].endTime = "10:15";
  res = be.reconcileWith_(fakeCal, data, today, false);
  check("改結束時間 → 更新（用 setTime），行事曆上的結束時間變 10:15；再對帳一次沒有動作", res.updated === 1 && calEvents.find(e => e.tag === "e:e1" && !e.deleted).end.getTime() === new Date("2026-10-10T10:15:00+08:00").getTime() && be.reconcileWith_(fakeCal, data, today, false).updated === 0);
  data.events[0].endTime = ""; data.events[0].time = "08:30"; be.reconcileWith_(fakeCal, data, today, false);
  res = be.reconcileWith_(fakeCal, data, today, false);
  check("再對帳一次：沒有任何動作（冪等）", res.created === 0 && res.updated === 0 && res.deleted === 0 && res.unchanged === 2, res);
  data.events[0].title = "看牙醫（改）"; data.events[0].time = "";
  data.events.splice(1, 1);
  res = be.reconcileWith_(fakeCal, data, today, false);
  const alive = calEvents.filter(e => !e.deleted);
  check("App 改標題＋定時改全天（刪掉重建）、刪除事件 → 行事曆跟著變；別人手動加的事件不被動到", res.updated === 1 && res.deleted === 1 && alive.some(e => e.tag === "e:e1" && e.allDay && e.title === "[承承] 看牙醫（改）") && !alive.some(e => e.tag === "e:e2") && !manual.deleted, res);
  // 旅遊／外宿 → 跨天全天事件
  {
    const tr = (over) => Object.assign({ id: "t1", owner: "咪嚕", title: "外宿", date: "2026-10-12", endDate: "2026-10-14", notes: "" }, over);
    const dd = be.desiredCalendarEvents_([], [], [], today, [tr({}), tr({ id: "t2", owner: "me", title: "一日遊", date: "2026-10-20", endDate: "2026-10-20" }), tr({ id: "t3", date: "2026-01-01", endDate: "2026-01-05" })]);
    check("旅遊轉成全天事件：跨天有 endDate（含當天）、單日留空、太舊的不同步、標題帶對象", dd.length === 2 && dd[0].key === "t:t1" && dd[0].endDate === "2026-10-14" && dd[0].time === "" && dd[0].title === "[咪嚕] 外宿" && dd[1].endDate === "", dd);
    const tdata = { events: [], rules: [], exceptions: [], trips: [tr({})], verified: true };
    be.reconcileWith_(fakeCal, tdata, today, false);
    const te = calEvents.find(e => e.tag === "t:t1" && !e.deleted);
    check("跨天旅遊在 Google 是 10/12–10/14 的全天事件（結束日不含，所以是 10/15 0 點）", te && te.allDay && te.start.getTime() === new Date(2026, 9, 12).getTime() && te.allEnd.getTime() === new Date(2026, 9, 15).getTime());
    check("再對帳一次沒有動作（冪等，結束日換算不會來回跳）", (r => r.created === 0 && r.updated === 0 && r.deleted === 0)(be.reconcileWith_(fakeCal, tdata, today, false)));
    tdata.trips[0].endDate = "2026-10-16";
    const r2 = be.reconcileWith_(fakeCal, tdata, today, false);
    check("延長旅遊 → 更新（setAllDayDates），Google 結束變 10/17 0 點", r2.updated === 1 && te.allEnd.getTime() === new Date(2026, 9, 17).getTime());
    tdata.trips = [];
    check("刪掉旅遊 → Google 上跟著刪", be.reconcileWith_(fakeCal, tdata, today, false).deleted === 1 && te.deleted === true);
  }
  check("保險：資料表空卻要刪一大堆事件 → 中止，不清空行事曆", (() => { for (let i = 0; i < 6; i++) { const e = mkEvent("x" + i, new Date("2026-10-20T10:00:00+08:00"), false); e.tag = "z:" + i; calEvents.push(e); } return throws(() => be.reconcileWith_(fakeCal, { events: [], rules: [], exceptions: [] }, today, false)); })());
  check("已確認讀取正常（verified）、資料表真的沒事件了 → 放行刪除（刪掉最後一條循環行程）", (() => { const live = calEvents.filter(e => !e.deleted).length; const res = be.reconcileWith_(fakeCal, { events: [], rules: [], exceptions: [], verified: true }, today, false); return res.deleted >= 6 && calEvents.filter(e => !e.deleted && e.tag).length === 0 && !manual.deleted && live >= 6; })());
  // 狀態與旗標
  const propStore = {};
  const origProps = be.PropertiesService.getScriptProperties;
  be.PropertiesService.getScriptProperties = () => ({ getProperty: k => (k in propStore ? propStore[k] : null), setProperty: (k, v) => { propStore[k] = v; }, deleteProperty: k => { delete propStore[k]; } });
  check("沒設定 CALENDAR_ID：功能關閉，寫入也不會設旗標", be.getCalendarSyncStatus().enabled === false && (be.markCalendarDirty_(), !propStore.CAL_DIRTY));
  propStore.CALENDAR_ID = "cal-id";
  be.markCalendarDirty_();
  check("設定 CALENDAR_ID 後：寫入會設待同步旗標，狀態可讀", propStore.CAL_DIRTY === "1" && be.getCalendarSyncStatus().enabled && be.getCalendarSyncStatus().dirty);
  const codeGs = read("apps-script/Code.gs");
  const bodyOf = (fn) => { const i = codeGs.indexOf("function " + fn + "("); return codeGs.slice(i, codeGs.indexOf("\n}\n", i)); };
  check("寫入 Events／循環行程／跳過日／旅遊的 10 個函式都會標記待同步（addEvent 走 addEventRow_；改花費金額不用）", ["addTrip", "updateTrip", "deleteTrip", "addEventRow_", "deleteEvent", "addRecurringEvent", "setRecurringEndDate", "deleteRecurringEvent", "addRecurringException", "deleteRecurringException"].every(fn => bodyOf(fn).includes("markCalendarDirty_();")) && !bodyOf("setEventAmount").includes("markCalendarDirty_"));
  be.PropertiesService.getScriptProperties = origProps; // 後面的傳輸測試要用原本的密碼屬性
}

console.log("後端：編輯事件／循環行程（依表頭寫回）");
{
  const writes = [];
  const evHeaders = ["id", "date", "owner", "time", "title", "notes", "createdAt", "amount", "hideFromCalendar", "endTime"];
  const sheets = {
    Events: { values: [evHeaders, ["e1", "2026-10-10", "me", "08:30", "舊標題", "", "", "", false, ""]] },
    ShoppingList: { values: [["id", "item", "done", "createdAt", "category"], ["s1", "牛奶", false, "", "shopping"]] },
    RecurringEvents: { values: [["id", "owner", "title", "time", "notes", "frequency", "dayOfWeek", "dayOfMonth", "createdAt", "endDate", "endTime"], ["r1", "me", "打球", "19:00", "", "weekly", 3, "", "", "", ""]] },
  };
  Object.keys(sheets).forEach(name => {
    const sh = sheets[name];
    sh.getDataRange = () => ({ getValues: () => sh.values.map(r => r.slice()) });
    sh.getLastRow = () => sh.values.length;
    sh.getRange = (r, c) => ({ setNumberFormat() {}, setValue: v => writes.push({ name, row: r, col: c, v }), setValues() {} });
  });
  be.SpreadsheetApp.getActiveSpreadsheet = () => ({ getSheetByName: n => sheets[n] });
  const col = (name, h) => sheets[name].values[0].indexOf(h) + 1;
  const wrote = (name, h) => { const w = writes.filter(x => x.name === name && x.col === col(name, h)); return w.length ? w[w.length - 1].v : undefined; };
  be.updateEvent({ id: "e1", date: "2026-10-11", time: "09:00", endTime: "10:15", title: "新標題", notes: "地點", owner: "wife", amount: "1,200", hideFromCalendar: "true" });
  check("updateEvent：依表頭名稱寫回正確的格（日期、時間、結束時間、標題、對象、金額、只記帳），都在 id 那一列", wrote("Events", "date") === "2026-10-11" && wrote("Events", "time") === "09:00" && wrote("Events", "endTime") === "10:15" && wrote("Events", "title") === "新標題" && wrote("Events", "owner") === "wife" && wrote("Events", "amount") === 1200 && wrote("Events", "hideFromCalendar") === true && writes.every(w => w.row === 2), writes);
  const n = writes.length;
  check("updateEvent：找不到 id、壞日期、空標題、結束早於開始、壞金額都丟錯且不寫入", throws(() => be.updateEvent({ id: "nope", date: "2026-10-11", title: "x", owner: "me" })) && throws(() => be.updateEvent({ id: "e1", date: "2026/10/11", title: "x", owner: "me" })) && throws(() => be.updateEvent({ id: "e1", date: "2026-10-11", title: " ", owner: "me" })) && throws(() => be.updateEvent({ id: "e1", date: "2026-10-11", time: "10:00", endTime: "09:00", title: "x", owner: "me" })) && throws(() => be.updateEvent({ id: "e1", date: "2026-10-11", title: "x", owner: "me", amount: "abc" })) && writes.length === n);
  be.updateEvent({ id: "e1", date: "2026-10-11", title: "=1+1", owner: "me" });
  check("updateEvent：公式開頭的標題走公式防護（先設純文字格式再寫入）", wrote("Events", "title") === "=1+1");
  be.updateRecurringEvent({ id: "r1", owner: "shared", title: "打球（改）", time: "20:00", endTime: "21:30", notes: "", frequency: "monthly", dayOfWeek: "3", dayOfMonth: "15", endDate: "2026-12-31" });
  check("updateRecurringEvent：改成每月 15 號 → 星期欄清空、日期欄 15、截止日與結束時間寫入", wrote("RecurringEvents", "frequency") === "monthly" && wrote("RecurringEvents", "dayOfWeek") === "" && wrote("RecurringEvents", "dayOfMonth") === 15 && wrote("RecurringEvents", "endDate") === "2026-12-31" && wrote("RecurringEvents", "endTime") === "21:30" && wrote("RecurringEvents", "time") === "20:00");
  check("updateRecurringEvent：壞頻率、每月缺日期、日期超出範圍、找不到 id 丟錯", throws(() => be.updateRecurringEvent({ id: "r1", title: "x", frequency: "daily" })) && throws(() => be.updateRecurringEvent({ id: "r1", title: "x", frequency: "monthly", dayOfMonth: "" })) && throws(() => be.updateRecurringEvent({ id: "r1", title: "x", frequency: "monthly", dayOfMonth: "32" })) && throws(() => be.updateRecurringEvent({ id: "nope", title: "x", frequency: "weekly", dayOfWeek: "1" })));
  be.updateShoppingItem("s1", "鮮奶 2 瓶");
  check("updateShoppingItem：只改 item 欄（勾選、分類不動），都在 id 那一列", wrote("ShoppingList", "item") === "鮮奶 2 瓶" && !writes.some(w => w.name === "ShoppingList" && w.col !== col("ShoppingList", "item")) && writes[writes.length - 1].row === 2);
  check("updateShoppingItem：空白、過長、找不到 id 丟錯", throws(() => be.updateShoppingItem("s1", "  ")) && throws(() => be.updateShoppingItem("s1", "x".repeat(5001))) && throws(() => be.updateShoppingItem("nope", "x")));
  const bodyOf2 = (fn) => { const t = read("apps-script/Code.gs"); const i = t.indexOf("function " + fn + "("); return t.slice(i, t.indexOf("\n}\n", i)); };
  check("updateEvent、updateRecurringEvent 都會標記待同步", bodyOf2("updateEvent").includes("markCalendarDirty_();") && bodyOf2("updateRecurringEvent").includes("markCalendarDirty_();"));
  be.SpreadsheetApp.getActiveSpreadsheet = () => ({ getSheetByName: () => ({}) });
}

console.log("裝潢報價：小計、總額（不含備選）、匯入檢查與預覽、後端匯入／history");
{
  const rn = loadFrontend(["shared.js", "renovation.js"], "// ====== Boot ======");
  const ev = code => vm.runInContext(code, rn);
  check("renoLine：數量 × 單價；沒優惠價用原價、沒原價用成交價、沒數量當 1", JSON.stringify(ev("[renoLine({ qty: 3, listPrice: 100, dealPrice: 80 }), renoLine({ qty: 2, listPrice: 50, dealPrice: '' }), renoLine({ qty: '', listPrice: '', dealPrice: 70 })].map(l => [l.list, l.deal])")) === "[[300,240],[100,100],[70,70]]");
  rn.__di = [
    { id: "o", vendor: "A", name: "臉盆用單槍龍頭（短、有拉桿）", qty: 2, listPrice: 5000, dealPrice: 4000, updatedAt: "2026-10-01 10:00:00", createdAt: "2026-10-01 10:00:00" },
    { id: "x", vendor: "B", name: "臉盆用單槍龍頭（短、有拉桿）", qty: 1, listPrice: 1, dealPrice: 1, updatedAt: "2026-10-01 10:00:00" },
    { id: "n", vendor: "A", name: "臉盆用單槍龍頭(短、有拉桿) ", qty: 1, listPrice: 5000, dealPrice: 3500, updatedAt: "2026-10-20 10:00:00", createdAt: "2026-10-20 10:00:00" },
  ];
  rn.__dl = [{ itemId: "o", round: 1, date: "2026-10-01", qty: 2, dealPrice: 4000, createdAt: "2026-10-01 10:00:00" }];
  const dd = JSON.parse(ev("JSON.stringify(renoDedupeItems(__di, __dl).map(i => [i.id, i.vendor, i.dealPrice, i.ids]))"));
  check("renoDedupeItems：同商家同名（忽略全半形空白）只留最新那一列，別家同名不受影響", dd.length === 2 && dd[0][0] === "n" && dd[0][2] === 3500 && dd[0][3].join() === "o,n" && dd[1][0] === "x", dd);
  const vs = JSON.parse(ev("JSON.stringify(renoVersions(renoDedupeItems(__di, __dl)[0], __dl).map(v => [v.n, v.date, v.src.id || '']))"));
  check("renoVersions：舊列有紀錄就用紀錄，新列沒紀錄就用它自己補成最新版本，依時間排、編號重算", vs.length === 2 && vs[0][0] === 1 && vs[0][1] === "2026-10-01" && vs[1][0] === 2 && vs[1][1] === "2026-10-20", vs);
  const ov = JSON.parse(ev("JSON.stringify(renoDedupeItems([{ id: 'a', vendor: 'A', name: 'N', qty: 2, dealPrice: 100, updatedAt: '2026-10-01 10:00:00' }], [{ itemId: 'a', qty: 1, dealPrice: 80, createdAt: '2026-10-05 10:00:00' }])[0])"));
  check("renoDedupeItems：紀錄比品項列新時，價格／數量以紀錄為準", ov.dealPrice === 80 && ov.qty === 1, ov);
  rn.__items = [
    { status: "quoted", qty: 2, listPrice: 100, dealPrice: 90 },
    { status: "signed", qty: 1, listPrice: 1000, dealPrice: 800 },
    { status: "paid", qty: 1, listPrice: 500, dealPrice: 500 },
    { status: "dropped", qty: 1, listPrice: 9999, dealPrice: 9999 },
    { status: "signed", qty: 1, dealPrice: -100 },
  ];
  const sum = JSON.parse(ev("JSON.stringify(renoSummarize(__items))"));
  check("renoSummarize：不含「備選」；原價／優惠價／省下；已簽約、已付款各自合計（折讓用負數）", sum.list === 1600 && sum.deal === 1380 && sum.saved === 220 + 0 && sum.byStatus.signed.deal === 700 && sum.byStatus.paid.deal === 500 && sum.byStatus.quoted.deal === 180 && sum.byStatus.dropped.count === 1 && sum.byStatus.dropped.deal === 0, sum);
  rn.__pi = [{ vendor: "A", status: "quoted", qty: 2, dealPrice: 1000 }, { vendor: "A", status: "dropped", dealPrice: 9999 }, { vendor: "B", status: "signed", dealPrice: 500 }];
  rn.__pp = [{ vendor: "A", amount: 800 }, { vendor: "A", amount: 300 }, { vendor: "B", amount: 100 }];
  const ps = JSON.parse(ev("JSON.stringify(renoPaySummary(__pi, __pp))"));
  check("renoPaySummary：各家總額（不含備選）− 付款 = 尚餘；多付為負數；總計加總", ps.byVendor.A.total === 2000 && ps.byVendor.A.paid === 1100 && ps.byVendor.A.remaining === 900 && ps.byVendor.B.remaining === 400 && ps.total === 2500 && ps.paid === 1200 && ps.remaining === 1300 && JSON.parse(ev("JSON.stringify(renoPaySummary(__pi, [{ vendor: 'B', amount: 700 }]).byVendor.B.remaining)")) === -200, ps);
  rn.__cv = [{ vendor: "B", category: "家具" }, { vendor: "C", category: "亂寫" }];
  rn.__ci = [{ vendor: "A", status: "quoted", qty: 1, listPrice: 1000, dealPrice: 900 }, { vendor: "B", status: "quoted", qty: 1, dealPrice: 500 }, { vendor: "B", status: "dropped", dealPrice: 9999 }, { vendor: "C", status: "quoted", dealPrice: 100 }];
  rn.__cp = [{ vendor: "B", amount: 200 }];
  const cs = JSON.parse(ev("JSON.stringify(renoCategorySummary(__ci, __cp, __cv))"));
  check("renoCategorySummary：沒設定／亂寫的類別算「裝潢」；家具單獨一組；備選不計入；已付、尚餘跟著類別", cs.length === 2 && cs[0].category === "裝潢" && cs[0].deal === 1000 && cs[0].list === 1100 && cs[1].category === "家具" && cs[1].deal === 500 && cs[1].paid === 200 && cs[1].remaining === 300, cs);
  rn.__ki = [{ vendor: "工班", status: "quoted", dealPrice: 1000 }, { vendor: "工班", status: "signed", dealPrice: 400 }, { vendor: "沙發行", category: "家具", status: "paid", dealPrice: 300 }, { vendor: "冰箱行", status: "signed", dealPrice: 200 }, { vendor: "工班", status: "dropped", dealPrice: 9999 }];
  rn.__kp = [{ vendor: "工班", amount: 500 }, { vendor: "沙發行", amount: 300 }];
  rn.__kv = [{ vendor: "沙發行", category: "家具" }, { vendor: "冰箱行", category: "家電" }];
  const ky = JSON.parse(ev("JSON.stringify(renoCertainty(__ki, __kp, __kv, 0.15))"));
  check("renoCertainty：已簽約／已付款算確定、報價中算估算；付款先沖確定再沖估算；只有工程的估算預留 15%；備選不計", ky.total === 1900 && ky.paid === 800 && ky.certainUnpaid === 200 && ky.estUnpaid === 900 && Math.abs(ky.reserve - 150) < 1e-9, ky);
  check("renoCertainty：商家全確定且付清＝已結清、全確定沒付清＝已確定、有報價中＝估算中；類別取最不確定的", ky.categories.map(c => c.category + ":" + c.state).join() === "裝潢:estimating,家具:settled,家電:certain", ky.categories);
  const good = '{"vendor":"A設計","date":"2026-10-20","items":[{"name":"櫃子","qty":2,"unit":"組","listPrice":"1,000","dealPrice":900},{"name":"折讓","dealPrice":-500}]}';
  rn.__t = good;
  const p1 = JSON.parse(ev("JSON.stringify(parseRenoImport(__t))"));
  check("parseRenoImport：千分位、負數折讓可以；沒數量 = 1", p1.problems.length === 0 && p1.items[0].listPrice === 1000 && p1.items[1].dealPrice === -500 && p1.items[1].qty === 1, p1);
  const bad = t => { rn.__t = t; return JSON.parse(ev("JSON.stringify(parseRenoImport(__t))")).problems.length > 0; };
  check("parseRenoImport：缺商家、壞日期、沒價格、價格不是數字、重複品項、壞狀態都擋", bad('{"vendor":"","date":"2026-10-20","items":[{"name":"x","dealPrice":1}]}') && bad('{"vendor":"A","date":"10/20","items":[{"name":"x","dealPrice":1}]}') && bad('{"vendor":"A","date":"2026-10-20","items":[{"name":"x"}]}') && bad('{"vendor":"A","date":"2026-10-20","items":[{"name":"x","dealPrice":"12abc"}]}') && bad('{"vendor":"A","date":"2026-10-20","items":[{"name":"x","dealPrice":1},{"name":"x","dealPrice":2}]}') && bad('{"vendor":"A","date":"2026-10-20","items":[{"name":"x","dealPrice":1,"status":"nope"}]}'));
  rn.__t = '{"vendor":"A","date":"2026-10-20","payments":[{"kind":"deposit","amount":"24,000","date":"2026-09-14","note":"刷卡"},{"kind":"final","amount":100}],"items":[{"name":"x","dealPrice":1}]}';
  const pp = JSON.parse(ev("JSON.stringify(parseRenoImport(__t))"));
  check("parseRenoImport：payments 解析（千分位、日期可省略）；壞類型、金額 0、壞日期、非陣列都擋", pp.problems.length === 0 && pp.payments.length === 2 && pp.payments[0].amount === 24000 && pp.payments[1].date === "" && bad('{"vendor":"A","date":"2026-10-20","payments":[{"kind":"nope","amount":1}],"items":[{"name":"x","dealPrice":1}]}') && bad('{"vendor":"A","date":"2026-10-20","payments":[{"kind":"deposit","amount":0}],"items":[{"name":"x","dealPrice":1}]}') && bad('{"vendor":"A","date":"2026-10-20","payments":[{"kind":"deposit","amount":5,"date":"9/14"}],"items":[{"name":"x","dealPrice":1}]}') && bad('{"vendor":"A","date":"2026-10-20","payments":"x","items":[{"name":"x","dealPrice":1}]}'), pp);
  rn.__t = '{"vendor":"A","date":"2026-10-20","payments":[{"kind":"deposit","amount":"24,000","date":"2026-09-14"},{"kind":"final","amount":100}],"items":[{"name":"x","dealPrice":1}]}';
  rn.__ep = [{ vendor: "A", kind: "deposit", amount: 24000, date: "2026-09-14" }];
  check("renoImportPlan：已經有的同一筆付款不算新增", JSON.parse(ev("JSON.stringify(renoImportPlan([], parseRenoImport(__t), __ep).newPayments.length)")) === 1);
  check("parseRenoImport：類別只能是 裝潢／家具／家電／其他；沒給就是空字串", bad('{"vendor":"A","date":"2026-10-20","category":"電器","items":[{"name":"x","dealPrice":1}]}') && JSON.parse((rn.__t = '{"vendor":"A","date":"2026-10-20","category":"家電","items":[{"name":"x","dealPrice":1}]}', ev("JSON.stringify(parseRenoImport(__t).category)"))) === "家電" && JSON.parse((rn.__t = good, ev("JSON.stringify(parseRenoImport(__t).category)"))) === "");
  check("parseRenoImport：不是 JSON／沒有 items 回 null", (rn.__t = "abc", ev("parseRenoImport(__t)") === null) && (rn.__t = '{"vendor":"A"}', ev("parseRenoImport(__t)") === null));
  rn.__t = good;
  rn.__ex = [{ vendor: "A設計", name: "櫃子", qty: 2, unit: "組", listPrice: 1000, dealPrice: 950, note: "", status: "quoted" }];
  const plan = JSON.parse(ev("JSON.stringify(renoImportPlan(__ex, parseRenoImport(__t)))"));
  check("renoImportPlan：同商家同名但價格變 = 更新（950 → 900 的小計 1900 → 1800）；沒有的 = 新增；別家同名不算", plan.changed.length === 1 && plan.changed[0].before.deal === 1900 && plan.changed[0].after.deal === 1800 && plan.added.length === 1 && plan.same.length === 0, plan);

  // 後端：用記憶體 Sheet 跑 importRenoQuote
  const book = {};
  const mk = (headers) => {
    const sh = { values: [headers.slice()] };
    sh.getDataRange = () => ({ getValues: () => sh.values.map(r => r.slice()) });
    sh.getLastRow = () => sh.values.length;
    sh.getRange = (r, c, nr, nc) => ({
      setNumberFormat() {},
      setValue: v => { while (sh.values.length < r) sh.values.push([]); sh.values[r - 1][c - 1] = v; },
      setValues: vs => { while (sh.values.length < r) sh.values.push([]); vs.forEach((row, i) => { sh.values[r - 1 + i] = row.slice(); }); },
    });
    sh.setFrozenRows = () => {};
    sh.deleteRow = (r) => { sh.values.splice(r - 1, 1); };
    return sh;
  };
  be.SpreadsheetApp.getActiveSpreadsheet = () => ({
    getSheetByName: n => book[n],
    insertSheet: n => (book[n] = mk([])),
  });
  const origUuid = be.Utilities.getUuid, origFmt = be.Utilities.formatDate, origSS = be.SpreadsheetApp.getActiveSpreadsheet;
  let n = 0;
  be.Utilities.getUuid = () => "id" + (++n);
  be.Utilities.formatDate = (d, tz, f) => (f.startsWith("yyyy-MM-dd HH") ? "ts" : "2026-10-20");
  const getVendors = () => (book.RenoVendors ? book.RenoVendors.values.slice(1) : []);
  const q1 = [{ name: "櫃子", qty: 2, unit: "組", listPrice: 1000, dealPrice: 950 }, { name: "地板", qty: 10, unit: "坪", dealPrice: 4000 }];
  let r = be.importRenoQuote("A設計", "2026-10-01", "", q1);
  check("importRenoQuote 第一次：兩個品項、兩筆第 1 輪紀錄；預設狀態 quoted；分頁自動建立", r.items.length === 2 && r.log.length === 2 && r.log.every(l => Number(l.round) === 1) && r.items.every(i => i.status === "quoted") && !!book.RenoItems && !!book.RenoQuoteLog, r);
  r = be.importRenoQuote("A設計", "2026-10-01", "", q1);
  check("同一份再匯入：沒變 → 不新增紀錄", r.items.length === 2 && r.log.length === 2);
  r = be.importRenoQuote("A設計", "2026-10-15", "第二輪議價", [{ name: "櫃子", qty: 2, unit: "組", listPrice: 1000, dealPrice: 900 }, { name: "燈", dealPrice: 3000 }]);
  const cab = r.items.find(i => i.name === "櫃子");
  check("議價後：櫃子現況改成 900、記第 2 輪（備註帶這輪說明）；地板沒動；新增燈 → 共 3 品項、4 筆紀錄", Number(cab.dealPrice) === 900 && r.items.length === 3 && r.log.length === 4 && r.log.filter(l => l.itemId === cab.id).map(l => Number(l.round)).sort().join() === "1,2" && r.log.some(l => l.note === "第二輪議價"), r);
  const floor = r.items.find(i => i.name === "地板");
  r = be.setRenoStatus(JSON.stringify([floor.id]), "signed");
  check("setRenoStatus：改狀態；壞狀態丟錯", r.items.find(i => i.id === floor.id).status === "signed" && throws(() => be.setRenoStatus(JSON.stringify([floor.id]), "nope")));
  check("importRenoQuote 驗證：沒價格、重複品項、壞日期、空商家都丟錯，且不寫入", (() => { const before = book.RenoItems.values.length; const t = throws(() => be.importRenoQuote("A設計", "2026-10-20", "", [{ name: "x" }])) && throws(() => be.importRenoQuote("A設計", "2026-10-20", "", [{ name: "x", dealPrice: 1 }, { name: "x", dealPrice: 2 }])) && throws(() => be.importRenoQuote("A設計", "10/20", "", [{ name: "x", dealPrice: 1 }])) && throws(() => be.importRenoQuote("", "2026-10-20", "", [{ name: "x", dealPrice: 1 }])); return t && book.RenoItems.values.length === before; })());
  check("沒給類別：RenoVendors 沒有那家商家的列（前端當裝潢）", getVendors().length === 0);
  r = be.importRenoQuote("德國優客", "2026-09-14", "", [{ name: "床墊", dealPrice: 80000 }], "家具");
  check("importRenoQuote 帶 category：寫進 RenoVendors；再匯入沒給類別不會被清掉", r.vendors.length === 1 && r.vendors[0].category === "家具" && (r = be.importRenoQuote("德國優客", "2026-09-20", "", [{ name: "床墊", dealPrice: 78000 }]), r.vendors.length === 1 && r.vendors[0].category === "家具"), r.vendors);
  r = be.setRenoCategory("德國優客", "家電");
  check("setRenoCategory：改類別是更新同一列（不新增）；壞類別、空商家丟錯", r.vendors.length === 1 && r.vendors[0].category === "家電" && throws(() => be.setRenoCategory("德國優客", "電器")) && throws(() => be.setRenoCategory("", "家具")) && throws(() => be.importRenoQuote("X", "2026-10-01", "", [{ name: "y", dealPrice: 1 }], "亂寫")));
  r = be.importRenoQuote("德國優客", "2026-09-14", "", [{ name: "床墊", dealPrice: 78000 }], "", [{ kind: "deposit", amount: 24000, date: "2026-09-14", note: "刷卡" }]);
  r = be.importRenoQuote("德國優客", "2026-09-14", "", [{ name: "床墊", dealPrice: 78000 }], "", JSON.stringify([{ kind: "deposit", amount: 24000, date: "2026-09-14" }, { kind: "final", amount: 54000 }]));
  check("importRenoQuote 帶 payments：寫入付款；同商家同類型同金額同日期再匯入不重複（只多一筆尾款）", r.payments.filter(x => x.vendor === "德國優客").length === 2 && r.payments.some(x => x.kind === "final" && x.date === ""), r.payments);
  const nPay = book.RenoPayments.values.length;
  check("importRenoQuote：付款驗證不過（壞類型、金額 0）整批不寫", throws(() => be.importRenoQuote("德國優客", "2026-09-14", "", [{ name: "新品", dealPrice: 1 }], "", [{ kind: "nope", amount: 5 }])) && throws(() => be.importRenoQuote("德國優客", "2026-09-14", "", [{ name: "新品", dealPrice: 1 }], "", [{ kind: "deposit", amount: 0 }])) && book.RenoPayments.values.length === nPay && !book.RenoItems.values.some(row => row[2] === "新品"));
  r = be.deleteRenoVendor("德國優客");
  check("deleteRenoVendor：類別那一列一併刪", r.vendors.length === 0 && r.payments.every(x => x.vendor !== "德國優客"));
  be.importRenoQuote("B工班", "2026-10-02", "", [{ name: "水電", dealPrice: 50000 }]);
  r = be.addRenoPayment({ vendor: "B工班", kind: "deposit", amount: "10,000", date: "2026-10-03", note: "現金" });
  r = be.addRenoPayment({ vendor: "B工班", kind: "installment", amount: 5000, date: "" });
  check("addRenoPayment：多筆付款、日期可空；分頁自動建立", r.payments.length === 2 && r.payments[0].kind === "deposit" && Number(r.payments[0].amount) === 10000 && r.payments[1].date === "" && !!book.RenoPayments, r.payments);
  check("addRenoPayment 驗證：沒商家、壞類型、金額 0／非數字、壞日期都丟錯", throws(() => be.addRenoPayment({ vendor: "", kind: "deposit", amount: 1 })) && throws(() => be.addRenoPayment({ vendor: "B工班", kind: "nope", amount: 1 })) && throws(() => be.addRenoPayment({ vendor: "B工班", kind: "deposit", amount: 0 })) && throws(() => be.addRenoPayment({ vendor: "B工班", kind: "deposit", amount: "abc" })) && throws(() => be.addRenoPayment({ vendor: "B工班", kind: "deposit", amount: 1, date: "10/03" })));
  const payId = r.payments[0].id;
  r = be.deleteRenoPayment(payId);
  check("deleteRenoPayment：只刪那一筆", r.payments.length === 1 && Number(r.payments[0].amount) === 5000);
  be.addRenoPayment({ vendor: "B工班", kind: "final", amount: 100 });
  r = be.deleteRenoItem(cab.id);
  check("deleteRenoItem：品項和它的紀錄一起刪，別的不動", !r.items.some(i => i.id === cab.id) && !r.log.some(l => l.itemId === cab.id) && r.items.length === 3);
  r = be.deleteRenoVendor("A設計");
  check("deleteRenoVendor：整家的品項與紀錄都刪，B 工班（含它的付款）還在", r.items.length === 1 && r.items[0].vendor === "B工班" && r.log.every(l => l.vendor === "B工班") && r.payments.length === 2, r);
  r = be.deleteRenoVendor("B工班");
  check("deleteRenoVendor：付款紀錄一併刪", r.payments.length === 0 && r.items.length === 0);
  be.Utilities.getUuid = origUuid; be.Utilities.formatDate = origFmt; be.SpreadsheetApp.getActiveSpreadsheet = origSS;
}

console.log("後端：讀取時間欄位");
{
  // Sheet 會把 "15:30" 這種字串存成「時間」型別，讀回來是 1899-12-30 的 Date；time 與 endTime 都要轉回 HH:mm
  const timeCell = new Date("1899-12-30T15:30:00+08:00");
  const sh = { getDataRange: () => ({ getValues: () => [["id", "time", "endTime", "title"], ["e1", timeCell, timeCell, "日文課"]] }) };
  const rows = be.sheetToObjects(sh);
  check("sheetToObjects：time、endTime 的時間型別格子都轉回 HH:mm（不是 1899-12-30 15:30:00）", rows[0].time === "15:30" && rows[0].endTime === "15:30", rows[0]);
}

console.log("視覺主題：色票對比（WCAG）");
{
  const css = read("style.css");
  const lightBlock = css.slice(css.indexOf(":root {"), css.indexOf("@media (prefers-color-scheme: dark)"));
  const darkStart = css.indexOf("@media (prefers-color-scheme: dark)");
  const darkBlock = css.slice(darkStart, css.indexOf("}\n}", darkStart));
  const vars = (block) => { const o = {}; block.replace(/--([a-z-]+):\s*(#[0-9a-fA-F]{6})/g, (_, k, v) => { o[k] = v; }); return o; };
  const lum = (hex) => { const c = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4))); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
  [["日間", vars(lightBlock)], ["夜間", vars(darkBlock)]].forEach(([name, v]) => {
    const pairs = [
      ["內文 / 頁面底", v.text, v.bg, 4.5], ["內文 / 卡片", v.text, v["card-bg"], 4.5], ["內文 / 輸入欄", v.text, v["input-bg"], 4.5],
      ["次要文字 / 卡片", v["text-dim"], v["card-bg"], 4.5], ["次要文字 / 頁面底", v["text-dim"], v.bg, 4.5],
      ["主按鈕文字 / 藏青", v["on-accent"], v.accent, 4.5], ["藏青 / 卡片（連結、框）", v.accent, v["card-bg"], 4.5],
      ["黃銅文字 / 卡片", v["brass-text"], v["card-bg"], 4.5], ["深綠 / 卡片", v.ok, v["card-bg"], 4.5], ["錯誤色 / 卡片", v.danger, v["card-bg"], 4.5],
      ["成功提示文字 / 底", v["success-text"], v["success-bg"], 4.5],
    ];
    pairs.forEach(([label, fg, bg, min]) => { const r = ratio(fg, bg); check(`${name}：${label} 對比 ${r.toFixed(2)} ≥ ${min}`, r >= min, { fg, bg, r }); });
  });
}

console.log("後端：新分頁自動建立（ensureSheet）與既有分頁防護（getSheet）");
{
  const made = []; let frozen = 0; const store = {};
  const mkSheet = (name) => ({ name, getRange: () => ({ setValues: v => made.push({ name, headers: v[0] }) }), setFrozenRows: n => { frozen = n; } });
  be.SpreadsheetApp.getActiveSpreadsheet = () => ({ getSheetByName: n => store[n] || null, insertSheet: n => (store[n] = mkSheet(n)) });
  const sh = be.ensureSheet("Recipes", ["id", "name"]);
  check("ensureSheet：沒有這個分頁 → 建立、寫入表頭、凍結第一列", sh.name === "Recipes" && made.length === 1 && made[0].headers.join() === "id,name" && frozen === 1, made);
  be.ensureSheet("Recipes", ["id", "name", "extra"]);
  check("ensureSheet：分頁已存在 → 不動（不重寫表頭、不補欄位）", made.length === 1);
  check("getSheet：既有分頁缺少時仍然丟錯（不會自動建立）", throws(() => be.getSheet("Events")) && !store.Events);
}

console.log("後端：傳輸與寫入鎖");
const out = o => JSON.parse(o.text);
check("每個回應都帶後端版本，且跟前端要求的最低版本一致", out(be.doGet({})).v === be.BACKEND_VERSION && read("shared.js").includes(`BACKEND_MIN_VERSION = "${be.BACKEND_VERSION}"`));
check("GET 一律拒絕", out(be.doGet({ parameter: { action: "getData", password: "secret" } })).error === "請改用 POST");
check("POST body 不是 JSON → bad request", out(be.doPost({ postData: { contents: "not json" } })).error === "bad request");
check("POST 密碼錯 → unauthorized，且不取鎖", (() => { calls.locks = 0; const r = out(be.doPost({ postData: { contents: JSON.stringify({ action: "addGoal", password: "x" }) } })); return r.error === "unauthorized" && calls.locks === 0; })());
check("寫入 action 會取鎖並釋放；get 不取鎖", (() => {
  calls.locks = 0; calls.unlocks = 0;
  out(be.doPost({ postData: { contents: JSON.stringify({ action: "nope", password: "secret" }) } }));
  const afterWrite = [calls.locks, calls.unlocks];
  calls.locks = 0; calls.unlocks = 0;
  out(be.doPost({ postData: { contents: JSON.stringify({ action: "getNope", password: "secret" }) } }));
  return afterWrite[0] === 1 && afterWrite[1] === 1 && calls.locks === 0;
})());

console.log("桌布頁：唯讀 token");
const wpPost = o => out(be.doPost({ postData: { contents: JSON.stringify(o) } }));
check("getWallpaperData 只認 token：缺 token／用密碼代替都 unauthorized", wpPost({ action: "getWallpaperData" }).error === "unauthorized" && wpPost({ action: "getWallpaperData", password: "secret" }).error === "unauthorized" && wpPost({ action: "getWallpaperData", token: "bad" }).error === "unauthorized");
check("桌布 token 不能拿去呼叫其他動作", wpPost({ action: "getData", token: "secret" }).error === "unauthorized");
{
  const wp = loadFrontend(["wallpaper.js"], "// ====== Boot ======");
  const cells = wp.buildMonthCells("2026-10-18", { "2026-10-20": 2 }, { "2026-10-10": "國慶日" });
  check("桌布月曆：2026-10 月初空 4 格（週四開頭）、共 31 天", cells.slice(0, 4).every(c => c === null) && cells.filter(Boolean).length === 31);
  check("桌布月曆：今天、假日、有行程、週日標記", cells[4 + 17].today && cells[4 + 9].holiday && cells[4 + 19].dots === 2 && cells[4 + 3].sun);
  check("桌布頁不載入 shared.js／app.js，也沒有 token 放網址", !read("wallpaper.html").includes("shared.js") && !read("wallpaper.js").includes("location.search"));
}

console.log("後端：每日通知（Discord 合併一則，失敗改走 LINE）");
{
  const HOOK = "https://discord.test/hook-secret";
  const LINE = { LINE_TOKEN: "t", LINE_MY_ID: "my", LINE_WIFE_ID: "wife" };
  const EVENTS = [
    { date: "2026-12-28", owner: "wife", title: "太太的事", time: "" },
    { date: "2026-12-28", owner: "me", title: "晚的事", time: "19:00" },
    { date: "2026-12-28", owner: "me", title: "早的事", time: "09:00" },
    { date: "2026-12-28", owner: "shared", title: "一起的事 @everyone", time: "" },
    { date: "2026-12-28", owner: "me", title: "只記帳", time: "", hideFromCalendar: true },
    { date: "2026-12-29", owner: "me", title: "明天的事", time: "" },
  ];
  // codes：Discord 依序回的狀態碼，"throw"＝連線失敗；用完後一律 204
  const run = (props, events, codes = []) => {
    const r = { discord: [], line: [], logs: [], error: "" };
    const ctx = vm.createContext(Object.assign({}, gs, {
      console, Date, JSON,
      Utilities: { formatDate: () => "2026-12-28", sleep() {} },
      Logger: { log: m => r.logs.push(String(m)) },
      PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] || null }) },
      UrlFetchApp: { fetch: (url, o) => {
        const body = JSON.parse(o.payload);
        if (url === "https://api.line.me/v2/bot/message/push") { r.line.push(body); return; }
        if (url !== HOOK) throw new Error("不該呼叫的網址 " + url);
        r.discord.push(body);
        const code = codes.length ? codes.shift() : 204;
        if (code === "throw") throw new Error("Address unavailable: " + url);
        return { getResponseCode: () => code };
      } },
    }));
    vm.runInContext(read("apps-script/Code.gs"), ctx, { filename: "Code.gs" });
    ctx.getSheet = name => name;
    ctx.sheetToObjects = name => (name === "Events" ? events : name === "Trips" ? [{ owner: "shared", title: "旅遊中", date: "2026-12-28" }] : []);
    ctx.ensureSheet = name => name;
    try { ctx.sendDailyNotifications(); } catch (e) { r.error = e.message; }
    return r;
  };
  const ok = run({ DISCORD_WEBHOOK_URL: HOOK, ...LINE }, EVENTS);
  const text = ok.discord.length === 1 ? ok.discord[0].content : "";
  const order = ["【一起】", "一起的事", "【承承】", "早的事", "晚的事", "【君君】", "太太的事"].map(k => text.indexOf(k));
  check("Discord：合併一則、三段順序與時間排序正確，不再發 LINE", order.every((v, i) => v >= 0 && (i === 0 || v > order[i - 1])) && ok.line.length === 0, text);
  check("Discord：不含只記帳與別天的行程，@everyone 不會真的標記", text && !text.includes("只記帳") && !text.includes("明天的事") && !text.includes("旅遊中") && ok.discord[0].allowed_mentions.parse.length === 0);
  const none = run({ DISCORD_WEBHOOK_URL: HOOK, ...LINE }, []);
  check("沒有行程就不發", none.discord.length === 0 && none.line.length === 0 && !none.error);
  const retry = run({ DISCORD_WEBHOOK_URL: HOOK, ...LINE }, EVENTS, [429, 500]);
  check("Discord 429／5xx 會重試，成功後不發 LINE", retry.discord.length === 3 && retry.line.length === 0);
  const down = run({ DISCORD_WEBHOOK_URL: HOOK, ...LINE }, EVENTS, ["throw", "throw", "throw"]);
  check("Discord 重試 3 次仍失敗 → LINE 照原本方式發 4 則，紀錄不含 Webhook 網址", down.discord.length === 3 && down.line.length === 4 && !down.logs.join().includes("hook-secret"), down.logs);
  const gone = run({ DISCORD_WEBHOOK_URL: HOOK }, EVENTS, [404]);
  check("Webhook 失效（404）不重試；LINE 也沒設就讓執行失敗", gone.discord.length === 1 && gone.error.includes("沒有送出") && !gone.error.includes("hook-secret"));
  const lineOnly = run(LINE, EVENTS);
  // 每一則 LINE：收件人＋包含哪些行程
  const TITLES = ["一起的事", "早的事", "晚的事", "太太的事"];
  const lineMap = r => r.line.map(m => m.to + ":" + TITLES.filter(t => m.messages[0].text.includes(t)).join("+")).sort().join(" ");
  const LINE_EXPECTED = ["my:一起的事", "my:早的事+晚的事", "wife:一起的事", "wife:太太的事"].sort().join(" ");
  check("LINE（沒設 Discord、或 Discord 失敗）：共同行程發兩人，個人行程只發給本人", lineOnly.discord.length === 0 && lineMap(lineOnly) === LINE_EXPECTED && lineMap(down) === LINE_EXPECTED, [lineMap(lineOnly), lineMap(down)]);
  const many = run({ DISCORD_WEBHOOK_URL: HOOK }, Array.from({ length: 60 }, (_, i) => ({ date: "2026-12-28", owner: "me", title: `行程${i}號` + "長".repeat(80), time: "" })));
  const all = many.discord.map(m => m.content).join("\n");
  check("超過 Discord 單則上限會切成多則，行程不漏", many.discord.length > 1 && many.discord.every(m => m.content.length <= 2000) && Array.from({ length: 60 }, (_, i) => all.includes(`行程${i}號`)).every(Boolean));
}

console.log("後端：Discord /行程（getBotSchedule）");
check("Bot 新增也只認 BOT_KEY，密碼錯不取鎖", (() => { calls.locks = 0; return ["addBotEvent", "addBotTrip", "addBotBloodPressure", "addBotSleep", "addBotBody", "addBotBill", "getBotImageText"].every(action => wpPost({ action, password: "secret", botKey: "bad" }).error === "unauthorized") && calls.locks === 0; })());
check("getBotSchedule 只認 BOT_KEY；拿 BOT_KEY 不能呼叫其他動作", wpPost({ action: "getBotSchedule", password: "secret", date: "2026-12-28" }).error === "unauthorized" && wpPost({ action: "getBotSchedule", botKey: "bad" }).error === "unauthorized" && wpPost({ action: "getData", botKey: "secret" }).error === "unauthorized");
{
  const sheets = {
    Events: [{ date: "2026-12-28", owner: "林萌", title: "回診", time: "10:00", endTime: "11:00", notes: "診所" }, { date: "2026-12-28", owner: "me", title: "記帳", hideFromCalendar: true }],
    RecurringEvents: [{ id: "r1", owner: "wife", title: "瑜珈", time: "20:00", frequency: "weekly", dayOfWeek: 1 }],
    RecurringExceptions: [{ recurringId: "r1", date: "2027-01-04" }],
    Trips: [
      { owner: "shared", title: "東京", date: "2026-12-30", endDate: "2027-01-03", notes: "住新宿" },
      { owner: "咪嚕", title: "外宿", date: "2027-01-08", endDate: "2027-01-08" },
    ],
  };
  const ctx = vm.createContext(Object.assign({ console, Date, JSON }, gs));
  vm.runInContext(read("apps-script/Code.gs"), ctx, { filename: "Code.gs" });
  ctx.getSheet = name => name;
  ctx.ensureSheet = name => name;
  ctx.sheetToObjects = name => sheets[name];
  const ask = date => out(ctx.doPost({ postData: { contents: JSON.stringify({ action: "getBotSchedule", botKey: "secret", date }) } }));
  const day = ask("2026-12-28").data.messages.join();
  check("/行程：標題有星期、含寵物與循環行程、不含只記帳", day.includes("行程 2026-12-28（一）") && day.includes("林萌：回診") && day.includes("瑜珈") && !day.includes("記帳"), day);
  check("行程的時間、地點各一行，行首沒有空格", day.includes("回診\n⏰ 時間：10:00–11:00\n📍 診所"), day);
  check("/行程：循環行程略過的那天 → 沒有行程", ask("2027-01-04").data.messages.join().includes("這天沒有行程"));
  const msg = date => ask(date).data.messages.join();
  check("/行程：旅遊跨年仍算對第幾天，頭尾兩天都算、前後一天不算", msg("2027-01-01").includes("【旅遊／外宿】**\n✈️ [一起] 東京（12/30–1/3，第 3 天／共 5 天）\n📍 住新宿") && msg("2026-12-30").includes("第 1 天") && msg("2027-01-03").includes("第 5 天") && !msg("2026-12-29").includes("東京") && msg("2027-01-04").includes("這天沒有行程"), msg("2027-01-01"));
  check("/行程：單日外宿不寫第幾天", msg("2027-01-08").endsWith("✈️ [咪嚕] 外宿"), msg("2027-01-08"));
  check("/行程：日期格式錯 → 失敗", ask("明天").ok === false);
  const rows = [];
  ctx.appendRowSafe_ = (sheet, row) => rows.push([sheet, ...row]);
  ctx.markCalendarDirty_ = () => { rows.dirty = (rows.dirty || 0) + 1; };
  ctx.getData = () => ({});
  const add = o => { calls.locks = 0; calls.unlocks = 0; return out(ctx.doPost({ postData: { contents: JSON.stringify({ botKey: "secret", ...o }) } })); };
  const ev = add({ action: "addBotEvent", title: "看牙醫", date: "2027-01-05", time: "19:00", endTime: "20:30", owner: "wife", notes: "診所" });
  check("/新增行程：欄位寫對位置、不算只記帳、取鎖並標記同步行事曆", ev.ok && rows.length === 1 && JSON.stringify([rows[0][0], ...rows[0].slice(2, 7), rows[0][8], rows[0][9], rows[0][10]]) === JSON.stringify(["Events", "2027-01-05", "wife", "19:00", "看牙醫", "診所", "", false, "20:30"]) && calls.locks === 1 && calls.unlocks === 1 && rows.dirty === 1, rows);
  const tr = add({ action: "addBotTrip", title: "東京", date: "2026-12-30", endDate: "2027-01-03", owner: "shared", notes: "" });
  check("/新增旅遊：寫進 Trips，回覆含天數", tr.ok && rows[1][0] === "Trips" && JSON.stringify(rows[1].slice(2, 6)) === JSON.stringify(["shared", "東京", "2026-12-30", "2027-01-03"]) && tr.data.messages.join().includes("✈️ [一起] 東京（12/30–1/3，共 5 天）"), tr);
  const bpRows = [];
  ctx.addBloodPressureReading = (...a) => bpRows.push(a);
  const bp = add({ action: "addBotBloodPressure", date: "2027-01-05", period: "morning", systolic: 111, diastolic: 77, pulse: "66", notes: "x" });
  check("/血壓：欄位順序正確、取鎖，回覆不含數值", JSON.stringify(bpRows[0]) === JSON.stringify(["2027-01-05", "morning", 111, 77, "66", "x"]) && calls.locks === 1 && bp.data.messages.join() === "✅ 已登記 2027-01-05（二）起床血壓", bp);
  const slept = [], ticked = [];
  let stored = [];
  ctx.getSleepData = () => stored;
  ctx.writeSleep_ = f => slept.push(f);
  ctx.markHabitProgress_ = (...a) => ticked.push(a.join());
  const sl = o => add({ action: "addBotSleep", date: "2027-01-05", bedtime: "23:30", wakeTime: "07:00", cpap: "yes", quality: "4", ...o });
  const slOk = sl();
  check("/睡眠：寫入、預設有打瞌睡、幫今日健康打卡，回覆不含數值", slOk.data.messages.join() === "✅ 已登記 2027-01-05（二）睡眠" && slept[0].hours === 7.5 && slept[0].quality === 4 && slept[0].cpap === "yes" && slept[0].nap === true && slept[0].energy === "" && ticked.join() === "daily-health,2027-01-05", slept[0]);
  stored = [{ date: "2027-01-05", bedtime: "23:30", sleepTime: "23:50", wakeTime: "06:00", quality: 2, energy: 6, cpap: "no", nap: false, note: "備註" }];
  sl();
  sl({ bedtime: "23:00" });
  check("/睡眠：同一天再送只更新表單有的，精神／備註／沒打瞌睡保留；上床時間改了才清掉入睡時間", slept[1].quality === 4 && slept[1].cpap === "yes" && slept[1].energy === 6 && slept[1].note === "備註" && slept[1].nap === false && slept[1].sleepTime === "23:50" && slept[2].sleepTime === "" && slept[2].hours === 8, slept.slice(1));
  check("/睡眠：後端擋超過 16 小時與亂填的 CPAP、品質", [{ bedtime: "01:00", wakeTime: "18:00" }, { cpap: "maybe" }, { quality: "6" }].every(o => sl(o).ok === false) && slept.length === 3);
  const utilRows = [{ type: "water", billingMonth: "2026-11", months: 2, amount: 300, usage: "" }], utilSaved = [];
  ctx.getUtilityBills = () => utilRows;
  ctx.addUtilityBill = f => utilSaved.push(f);
  const bill = o => add({ action: "addBotBill", type: "water", billingMonth: "2026-12", months: "2", amount: "456", usage: "27", ...o });
  check("/帳單：新的月份 → 寫入，回覆不含數值", bill().data.messages.join() === "✅ 已登記 2026-12 水費" && utilSaved.length === 1 && utilSaved[0].amount === 456 && utilSaved[0].usage === 27 && utilSaved[0].months === 2 && calls.locks === 1);
  const billOld = bill({ billingMonth: "2026-11" });
  check("/帳單：同種類同月份已有 → 先不寫入、回傳既有數值；確認更新才寫；不同種類不算", JSON.stringify(billOld.data) === '{"existing":{"amount":300,"usage":""}}' && utilSaved.length === 1 && bill({ billingMonth: "2026-11", replace: true }).data.messages.join() === "✅ 已更新 2026-11 水費" && utilSaved.length === 2 && bill({ billingMonth: "2026-11", type: "gas" }).data.messages.join() === "✅ 已登記 2026-11 瓦斯", billOld);
  check("/帳單：金額與用量都沒有、種類或月份不對 → 擋下", [{ amount: "", usage: "" }, { type: "phone" }, { billingMonth: "2026-13" }].every(o => bill(o).ok === false) && utilSaved.length === 3);
  const turned = vertices => ctx.visionWords_({ pages: [{ width: 100, height: 200, blocks: [{ paragraphs: [{ words: [{ symbols: [{ text: "電" }, { text: "費" }], boundingBox: { vertices: vertices.map(([x, y]) => ({ x, y })) } }] }] }] }] });
  check("照片躺著或顛倒時座標轉正", JSON.stringify(turned([[80, 20], [80, 60], [60, 60], [60, 20]])) === '{"width":200,"words":[["電費",20,20,60,40]]}' && JSON.stringify(turned([[20, 180], [20, 140], [40, 140], [40, 180]])) === '{"width":200,"words":[["電費",20,20,60,40]]}' && JSON.stringify(turned([[80, 180], [40, 180], [40, 160], [80, 160]])) === '{"width":100,"words":[["電費",20,20,60,40]]}');
  const body = [];
  let past = [{ date: "2026-12-01", height: 160 }, { date: "2026-12-20", height: 170 }, { date: "2026-12-25", height: "" }];
  ctx.getInBodyData = () => past;
  ctx.addInBodyReading = o => body.push(o);
  const bd = (values, date = "2027-01-05") => add({ action: "addBotBody", date, values });
  const bdNew = bd({ weight: 72.3, fatTrunk: 8.1 });
  check("/體組成：沿用最近一次的身高並算 BMI、沒給的欄位不帶、回覆不含數值", JSON.stringify(body[0]) === JSON.stringify({ date: "2027-01-05", weight: 72.3, fatTrunk: 8.1, height: 170, bmi: 25 }) && bdNew.data.messages.join() === "✅ 已登記 2027-01-05（二）體組成" && calls.locks === 1, body[0]);
  check("/體組成：同一天已有紀錄 → 用那天的身高，回覆「已更新」", bd({ weight: 72.3 }, "2026-12-01").data.messages.join().includes("已更新") && body[1].height === 160);
  past = [];
  check("/體組成：從沒記過身高就不填身高與 BMI", bd({ weight: 72.3 }).ok && !("height" in body[2]) && !("bmi" in body[2]));
  check("/體組成：後端擋沒有體重、負數、亂字與錯的日期", [[{ bodyFat: 20 }], [{ weight: -1 }], [{ weight: "abc" }], [{ weight: 70 }, "2027-02-30"]].every(a => bd(...a).ok === false) && body.length === 3);
  const asked = [];
  const annotation = { pages: [{ width: 900, blocks: [{ paragraphs: [{ words: [{ symbols: [{ text: "體" }, { text: "重" }], boundingBox: { vertices: [{ y: 10 }, { x: 60, y: 10 }, { x: 60, y: 40 }, { y: 40 }] } }] }] }] }] };
  let code = 200;
  ctx.Utilities = { ...gs.Utilities, base64Encode: () => "b64" };
  ctx.UrlFetchApp = { fetchAll: reqs => { asked.push(reqs); return reqs.map(q => ({ getResponseCode: () => (q.url.includes("googleapis") ? code : 200), getContent: () => [1], getContentText: () => JSON.stringify({ responses: [{ fullTextAnnotation: annotation }] }) })); } };
  const ocr = urls => add({ action: "getBotImageText", urls });
  const cdn = "https://cdn.discordapp.com/ephemeral-attachments/1/2/a.png?ex=1";
  const seen = ocr([cdn, cdn]);
  check("圖片認字：一張一個請求、金鑰放標頭不放網址、省略的座標當 0、不取寫入鎖", JSON.stringify(seen.data.images) === JSON.stringify(Array(2).fill({ width: 900, words: [["體重", 0, 10, 60, 40]] })) && asked[1].length === 2 && asked[1][0].headers["X-Goog-Api-Key"] === "secret" && !asked[1][0].url.includes("secret") && calls.locks === 0, seen);
  const before = asked.length;
  check("圖片認字：只抓 Discord 的網址、張數 1～10", [["https://evil.test/a.png"], ["https://cdn.discordapp.com.evil.test/a.png"], [cdn, "http://localhost/"], [], Array(11).fill(cdn)].every(u => ocr(u).ok === false) && asked.length === before);
  code = 403;
  check("圖片認字：Google 拒絕 → 說明要檢查什麼，不含金鑰", ocr([cdn]).error.includes("VISION_KEY") && !ocr([cdn]).error.includes("secret"));
  const n = rows.length;
  check("Bot 新增：後端仍會擋錯誤的日期、時間、對象、空標題、結束早於開始", [
    { action: "addBotEvent", title: "x", date: "2027-02-30", owner: "me" }, { action: "addBotEvent", title: "x", date: "2027-01-05", time: "25:00", owner: "me" },
    { action: "addBotEvent", title: "x", date: "2027-01-05", owner: "路人" }, { action: "addBotEvent", title: " ", date: "2027-01-05", owner: "me" },
    { action: "addBotTrip", title: "x", date: "2027-01-05", endDate: "2027-01-04", owner: "me" }].every(o => add(o).ok === false) && rows.length === n);
}

{
  // 每個屬性給不同的值，才驗得出有沒有讀對密鑰
  const ctx = vm.createContext(Object.assign({ console, Date, JSON }, gs, { PropertiesService: { getScriptProperties: () => ({ getProperty: k => "值-" + k }) } }));
  vm.runInContext(read("apps-script/Code.gs"), ctx, { filename: "Code.gs" });
  ctx.dispatch_ = ctx.dispatchBot_ = () => ctx.respond({ ok: true });
  const ok = o => out(ctx.doPost({ postData: { contents: JSON.stringify(o) } })).ok;
  check("BOT_KEY 與 PASSWORD 是兩把不同的密鑰，互相不能代替", ctx.BOT_ACTIONS.every(action => ok({ action, botKey: "值-BOT_KEY" }) && !ok({ action, botKey: "值-PASSWORD" }) && !ok({ action, password: "值-PASSWORD" })) && ok({ action: "getData", password: "值-PASSWORD" }) && !ok({ action: "getData", password: "值-BOT_KEY" }) && !ok({ action: "getData", botKey: "值-BOT_KEY" }));
}
{
  // 用假分頁跑真正的 getSleepData／writeSleep_
  const ctx = vm.createContext(Object.assign({ console, Date, JSON }, gs));
  vm.runInContext(read("apps-script/Code.gs"), ctx, { filename: "Code.gs" });
  const grid = [[...ctx.SLEEP_HEADERS]];
  const sheet = {
    getDataRange: () => ({ getValues: () => grid.map(r => [...r]) }), getLastRow: () => grid.length,
    getRange: (r, c) => ({ setNumberFormat() {}, setValues: v => { grid[r - 1] = grid[r - 1] || []; v[0].forEach((x, i) => { grid[r - 1][c - 1 + i] = x; }); } }),
  };
  ctx.ensureSheet = () => sheet;
  ctx.markHabitProgress_ = () => {};
  const post = o => out(ctx.doPost({ postData: { contents: JSON.stringify({ action: "addBotSleep", botKey: "secret", bedtime: "23:30", wakeTime: "07:00", cpap: "yes", quality: "4", ...o }) } }));
  const row = i => Object.fromEntries(ctx.SLEEP_HEADERS.map((h, c) => [h, grid[i][c]]));
  post({ date: "2027-01-04" });
  post({ date: "2027-01-05" });
  grid[2][ctx.SLEEP_HEADERS.indexOf("energy")] = 6;
  grid[2][ctx.SLEEP_HEADERS.indexOf("nap")] = false;
  post({ date: "2027-01-05", wakeTime: "08:00", quality: "2" });
  check("/睡眠 實際寫入：不同天各一列；同一天再送是覆蓋那一列、不動別天，讀回既有的精神與沒打瞌睡", grid.length === 3 && row(1).date === "2027-01-04" && row(1).wakeTime === "07:00" && row(2).wakeTime === "08:00" && row(2).hours === 8.5 && row(2).quality === 2 && row(2).energy === 6 && row(2).nap === false, grid);
}

console.log("後端：Discord 查想吃的店（getBotPlaces）");
{
  const ctx = vm.createContext(Object.assign({ console, Date, JSON }, gs));
  vm.runInContext(read("apps-script/Code.gs"), ctx, { filename: "Code.gs" });
  let places = [
    { name: "甲麵店", city: "臺北市", area: "大安區", tags: "拉麵,宵夜", dishes: "豚骨", status: "want", mapUrl: "https://maps.app.goo.gl/x" },
    { name: "乙咖啡", city: "台北市", area: "民生社區", tags: "咖啡廳", status: "want" },
    { name: "丙火鍋", city: "台中市", area: "北區", tags: "火鍋", status: "visited", rating: 4 },
    { name: "丁小吃", city: "", area: "", tags: "", status: "want" },
  ];
  ctx.getPlaces = () => ({ places });
  const ask = o => out(ctx.doPost({ postData: { contents: JSON.stringify({ action: "getBotPlaces", botKey: "secret", ...o }) } })).data.messages;
  const names = o => ["甲麵店", "乙咖啡", "丙火鍋", "丁小吃"].filter(n => ask(o).join().includes(n)).join();
  check("預設列全部想去的，不含去過的", names({}) === "甲麵店,乙咖啡,丁小吃", ask({}));
  check("地區：臺／台通用、可省略「區」、可加城市；沒填地區的店不會誤中", names({ area: "台北市" }) === "甲麵店,乙咖啡" && names({ area: "大安" }) === "甲麵店" && names({ area: "台北大安" }) === "甲麵店" && names({ area: "台北民生社區" }) === "乙咖啡");
  check("店名就是地圖連結，每間最多三行", ask({ area: "大安" })[0].endsWith("\n\n**[甲麵店](<https://maps.app.goo.gl/x>)**\n臺北市 大安區｜拉麵、宵夜\n🍽️ 豚骨"), ask({ area: "大安" }));
  check("想找什麼比對標籤與餐點；沒有符合的會說明", names({ keyword: "豚骨" }) === "甲麵店" && ask({ keyword: "壽司" })[0].includes("沒有符合"));
  check("/找店 連去過的一起列並標示評分；沒有符合就不佔一則", ask({ area: "台中", includeVisited: true })[0].includes("去過了 4★") && ask({ area: "高雄", includeVisited: true }).length === 0);
  {
    const added = [];
    ctx.addPlace = p => added.push(ctx.placeContent_(p));
    const add = o => out(ctx.doPost({ postData: { contents: JSON.stringify({ action: "addBotPlace", botKey: "secret", ...o }) } }));
    const region = t => { const r = ctx.parseRegion_(t); return [r.country, r.city, r.area].join("/"); };
    check("新增想吃的店：地區拆成國家／縣市／區域", JSON.stringify(["台北市 中山區", "臺北中山", "台中市北區", "中山區", "", "日本 東京 新宿", "日本 東京", "新竹 東區", "新竹縣竹北市", "巴黎 瑪黑區"].map(region)) === JSON.stringify(["台灣/台北市/中山區", "台灣/台北市/中山", "台灣/台中市/北區", "台灣//中山區", "台灣//", "日本/東京/新宿", "日本/東京/", "台灣/新竹/東區", "台灣/新竹縣/竹北市", "/巴黎/瑪黑區"]), ["臺北中山", "新竹 東區"].map(region));
    const ok = add({ name: "戊燒肉", region: "台北市 中山區", tags: "燒肉、聚餐", note: "要訂位", mapUrl: "https://x.test/a" });
    check("新增想吃的店：寫入各欄位並回覆內容", ok.ok && added.length === 1 && added[0].city === "台北市" && added[0].area === "中山區" && added[0].tags === "燒肉,聚餐" && ok.data.messages[0].includes("**[戊燒肉](<https://x.test/a>)**"), ok);
    const dup = [add({ name: "甲 麵店", region: "台北" }), add({ name: "丙火鍋" }), add({ name: " " }), add({ name: "x", mapUrl: "javascript:1" })];
    check("新增想吃的店：重複、空店名、不合法連結都不寫入；同名但不同縣市可以", dup.every(r => !r.ok) && dup[0].error.includes("已經存過") && dup[1].error.includes("去過了") && added.length === 1 && add({ name: "甲麵店", region: "高雄" }).ok, dup);
  }
  places = Array.from({ length: 30 }, (_, i) => ({ name: "店" + i, note: "長".repeat(500), mapUrl: "https://x.test/" + "a".repeat(400), status: "want" }));
  check("店很多時不超過 Discord 上限，並說還有幾間", ask({})[0].length <= 2000 && /還有 \d+ 間/.test(ask({})[0]));
}
console.log("後端：Discord 新增行程的衝突判斷");
{
  // 有狀態的假 Events：新增與修改會反映在下一次讀取
  const setup = (events, recurring = []) => {
    const cache = {};
    const ctx = vm.createContext(Object.assign({ console, Date, JSON }, gs, { CacheService: { getScriptCache: () => ({ get: k => cache[k] || null, put: (k, v) => { cache[k] = v; } }) } }));
    vm.runInContext(read("apps-script/Code.gs"), ctx, { filename: "Code.gs" });
    const data = { Events: events, RecurringEvents: recurring, RecurringExceptions: [], Trips: [] };
    ctx.getSheet = ctx.ensureSheet = name => name;
    ctx.sheetToObjects = name => data[name].map(r => ({ ...r }));
    ctx.addEventRow_ = (date, time, title, notes, owner, amount, hide, endTime) => { data.Events.push({ id: "n" + data.Events.length, date, time, title, notes, owner, endTime }); };
    ctx.updateRowByHeaders_ = (sheet, id, f) => Object.assign(data[sheet].find(r => r.id === id), f);
    ctx.markCalendarDirty_ = () => {};
    return { data, call: o => out(ctx.doPost({ postData: { contents: JSON.stringify({ botKey: "secret", action: "addBotEvent", title: "吃飯", date: "2027-01-05", time: "19:30", endTime: "21:00", owner: "shared", ...o }) } })) };
  };
  const dentist = o => ({ id: "e1", date: "2027-01-05", owner: "me", title: "看牙醫", time: "19:00", endTime: "20:00", notes: "", ...o });
  const hits = (old, o) => !!setup([dentist(old)]).call(o).data.conflicts;
  check("衝突：重疊才算，頭尾相接不算；沒填結束時間當 1 小時", hits({}, {}) && !hits({}, { time: "20:00" }) && !hits({}, { time: "18:00", endTime: "19:00" }) && hits({ endTime: "" }, { time: "19:59" }) && !hits({ endTime: "" }, { time: "20:00" }) && hits({}, { time: "18:30", endTime: "" }) && !hits({}, { time: "18:00", endTime: "" }));
  check("衝突：全天、只記帳、別天不算", !hits({ time: "", endTime: "" }, {}) && !hits({}, { time: "", endTime: "" }) && !hits({ hideFromCalendar: true }, {}) && !hits({ date: "2027-01-06" }, {}));
  check("衝突：兩人各自的不算，一起與寵物跟兩人都比", !hits({}, { owner: "wife" }) && hits({}, { owner: "me" }) && hits({ owner: "shared" }, { owner: "wife" }) && hits({}, { owner: "咪嚕" }) && hits({ owner: "" }, { owner: "wife" }));

  const a = setup([dentist()]);
  const asked = a.call({ promptId: "m1" });
  check("有衝突 → 不寫入，列出原有行程", a.data.Events.length === 1 && asked.data.messages[0] === "⚠️ **2027-01-05（二） 這個時間已經有行程，還沒新增**\n• 【承承】看牙醫 19:00–20:00" && JSON.stringify(asked.data.conflicts) === JSON.stringify([{ id: "e1", title: "看牙醫", date: "2027-01-05", time: "19:00", endTime: "20:00", recurring: false }]), asked.data);
  const kept = a.call({ promptId: "m1", force: true });
  check("都保留 → 新增，並列出那天全部行程", a.data.Events.length === 2 && kept.data.messages[0].startsWith("✅ 已新增「吃飯」\n\n**行程 2027-01-05（二）**") && kept.data.messages[0].includes("看牙醫") && kept.data.messages[0].includes("⏰ 時間：19:30–21:00"), kept.data);
  const move = o => ({ action: "moveBotEvent", promptId: "m2", moveId: "e1", moveDate: "2027-01-06", moveTime: "10:00", moveEndTime: "11:00", fromDate: "2027-01-05", fromTime: "19:00", fromEndTime: "20:00", ...o });
  check("同一則提示只能處理一次：再按都保留、或送出改時間都擋，原行程不動", a.call({ promptId: "m1", force: true }).ok === false && a.call(move({ promptId: "m1" })).ok === false && a.data.Events.length === 2 && a.data.Events[0].time === "19:00");

  const b = setup([dentist({ notes: "帶健保卡" })]);
  const moved = b.call(move());
  check("更改原有行程 → 只改日期時間、其他不動，並新增新的那筆", b.data.Events.length === 2 && JSON.stringify(b.data.Events[0]) === JSON.stringify(dentist({ notes: "帶健保卡", date: "2027-01-06", time: "10:00", endTime: "11:00" })) && b.data.Events[1].title === "吃飯" && moved.data.messages[0].startsWith("✅ 已更改「看牙醫」為 2027-01-06（三） 10:00–11:00\n✅ 已新增「吃飯」"), moved.data);
  const c = setup([dentist()]);
  const still = c.call(move({ moveDate: "2027-01-05", moveTime: "20:30", moveEndTime: "21:30" }));
  check("改完還是重疊 → 原行程已改、新的還沒新增，再問一次（帶新的時間）", c.data.Events.length === 1 && c.data.Events[0].time === "20:30" && still.data.messages[0].includes("已更改") && still.data.conflicts[0].time === "20:30");
  check("再問一次之後按都保留 → 可以新增", c.call({ promptId: "m2", force: true }).ok && c.data.Events.length === 2);
  const d = setup([dentist({ time: "18:00", endTime: "19:00" })]);
  check("原行程後來被改過、被刪、或新時間無效 → 都不寫入", [d.call(move()), d.call(move({ moveId: "gone" })), d.call(move({ fromTime: "18:00", fromEndTime: "19:00", moveTime: "11:00", moveEndTime: "10:00" }))].every(r => r.ok === false) && d.data.Events.length === 1 && d.data.Events[0].time === "18:00");
  const e = setup([dentist(), dentist({ id: "e2", date: "2027-01-06", title: "開會", time: "10:30", endTime: "12:00" })]);
  check("原行程的新時間又撞到別的 → 照改，但提醒", e.call(move()).data.messages[0].includes("注意：新時間跟 【承承】開會 10:30–12:00 重疊"));
  const f = setup([], [{ id: "r1", owner: "me", title: "瑜珈", time: "20:00", endTime: "21:00", frequency: "weekly", dayOfWeek: 2 }]).call({});
  check("撞到循環行程 → 提示並標明是循環行程", f.data.conflicts[0].recurring === true && f.data.messages[0].includes("（循環行程）"), f.data);
  const g = setup(Array.from({ length: 8 }, (_, i) => dentist({ id: "x" + i, title: "長".repeat(200) }))).call({});
  check("衝突很多、標題很長時訊息仍在 Discord 上限內", g.data.conflicts.length === 8 && g.data.messages[0].includes("還有 3 筆") && g.data.messages[0].length < 1900);
}

console.log("後端：登記體組成自動幫週活動習慣打卡");
{
  const realUtilities = be.Utilities, realGetSheet = be.getSheet, realToObjects = be.sheetToObjects;
  const pad = n => String(n).padStart(2, "0");
  be.Utilities = { getUuid: () => "uuid", formatDate: d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` };
  const run = (habit, logs, date) => {
    const sheet = {
      getDataRange: () => ({ getValues: () => [["id", "habitId", "periodKey", "count", "createdAt"], ...logs] }),
      getLastRow: () => logs.length + 1,
      getRange: (r, c) => ({ setValue: v => { logs[r - 2][c - 1] = v; }, setNumberFormat() {}, setValues: v => { logs.push(v[0]); } }),
    };
    be.getSheet = () => sheet;
    be.sheetToObjects = () => (habit ? [habit] : []);
    be.markHabitProgress_("H", date);
    return logs;
  };
  const weekly = n => ({ id: "H", frequency: "weekly", target: n });
  check("週期鍵：週三 → 該週週一；週日 → 同一週的週一；跨月", be.periodKeyFor_("weekly", "2026-10-07") === "2026-10-05" && be.periodKeyFor_("weekly", "2026-10-11") === "2026-10-05" && be.periodKeyFor_("weekly", "2026-11-01") === "2026-10-26");
  check("週期鍵：monthly → yyyy-MM；daily → 當天", be.periodKeyFor_("monthly", "2026-10-07") === "2026-10" && be.periodKeyFor_("daily", "2026-10-07") === "2026-10-07");
  let logs = run(weekly(1), [], "2026-10-07");
  check("週目標 1：新增一列 count=1，週期是週一", logs.length === 1 && logs[0][1] === "H" && logs[0][2] === "2026-10-05" && logs[0][3] === 1, logs);
  logs = run(weekly(1), logs, "2026-10-09");
  check("同一週再登記：不重複新增、不歸零", logs.length === 1 && logs[0][3] === 1, logs);
  logs = run(weekly(3), [], "2026-10-07");
  logs = run(weekly(3), logs, "2026-10-08");
  logs = run(weekly(3), logs, "2026-10-09");
  logs = run(weekly(3), logs, "2026-10-10");
  check("週目標 3：累計到 3 為止，之後不再增加也不歸零", logs.length === 1 && logs[0][3] === 3, logs);
  logs = run(weekly(3), logs, "2026-10-14");
  check("下一週：另開一列", logs.length === 2 && logs[1][2] === "2026-10-12" && logs[1][3] === 1, logs);
  logs = run(null, [], "2026-10-07");
  check("習慣已被刪除：什麼都不寫", logs.length === 0);
  be.Utilities = realUtilities; be.getSheet = realGetSheet; be.sheetToObjects = realToObjects;
}

console.log("健康「今日」：睡眠、餐點、體重平均");
{
  const th = loadFrontend(["shared.js", "health-charts.js", "health-today.js"], "// ====== UI");
  check("睡眠時數：01:00→08:30 = 7.5（跨午夜）", th.sleepHoursOf("01:00", "08:30") === 7.5);
  check("睡眠時數：23:30→07:00 = 7.5（跨午夜）", th.sleepHoursOf("23:30", "07:00") === 7.5);
  check("睡眠時數：22:00→06:00 = 8", th.sleepHoursOf("22:00", "06:00") === 8);
  check("睡眠時數：壞格式 → null", th.sleepHoursOf("25", "08:30") === null);
  const bs = th.bedtimeStats([{ bedtime: "23:30" }, { bedtime: "01:00" }]);
  check("平均上床：23:30 與 01:00 的平均是 00:15（不被午夜切斷）、前後 45 分", bs.avg === "00:15" && bs.sd === 45, bs);
  check("平均上床：單筆沒有規律度", th.bedtimeStats([{ bedtime: "01:00" }]).sd === null && th.bedtimeStats([]) === null);
  const rows = [{ date: "2026-11-05", weight: "110" }, { date: "2026-11-09", weight: "109" }, { date: "2026-11-10", weight: "" }, { date: "2026-10-01", weight: "100" }];
  check("體重 7 日平均：只算區間內有值的（空白不當 0）", Math.abs(th.avgWeightIn(rows, "2026-11-11", 7) - 109.5) < 1e-9);
  check("體重 7 日平均：區間內沒紀錄 → null", th.avgWeightIn(rows, "2026-12-30", 7) === null);
  const totals = th.mealDayTotals([
    { date: "d1", kcal: 500, protein: 30 }, { date: "d1", kcal: "", protein: "" }, { date: "d2", kcal: 700, protein: 40 }, { date: "d2", kcal: 600, protein: "" },
  ]);
  check("餐點合計：有餐沒估熱量 → partial（不是 0）", totals.d1.partial === true && totals.d1.kcal === 500 && totals.d2.partial === false && totals.d2.kcal === 1300 && totals.d2.protein === 40, totals);

  const tc = th.mealDayTotals([{ date: "a", kcal: 500, complete: "true" }, { date: "b", kcal: 500 }, { date: "c", kcal: 500, complete: false }]);
  check("餐點合計：沒勾「記完了」的日子不是完整的一天（少拍一餐不能拉低平均）", tc.a.complete === true && tc.b.complete === false && tc.c.complete === false, tc);
  const mA = th.mergeSnack({ desc: "珍奶", kcal: 350, protein: null, eatOut: false, sugarDrink: true }, { desc: "洋芋片", kcal: 150, protein: 2, eatOut: false, sugarDrink: false });
  check("點心匯入：加到原本後面（熱量相加、旗標取聯集、只有一邊有蛋白質就用那一邊）", mA.row.desc === "珍奶；洋芋片" && mA.row.kcal === 500 && mA.row.protein === 2 && mA.row.sugarDrink === true && !mA.skipped, mA);
  check("點心匯入：同樣內容貼兩次不重複加；原本沒有點心就直接用新的；兩邊都沒熱量維持空白", th.mergeSnack({ desc: "珍奶；洋芋片", kcal: 500 }, { desc: "洋芋片", kcal: 150 }).skipped === true && th.mergeSnack(null, { desc: "a", kcal: 1 }).row.desc === "a" && th.mergeSnack({ desc: "x", kcal: null, protein: null }, { desc: "y", kcal: null, protein: null }).row.kcal === null);
  {
    const src = read("health-today.js");
    const iTs = src.indexOf("initTimeSelects();"), iBind = src.indexOf('["dayBed", "dayWake", "daySleepTime"');
    check("全站 24 小時制：健康頁的上床／起床／入睡時間要先換成 24 小時制下拉（initTimeSelects），再綁事件", iTs > 0 && iBind > iTs && /id="dayBed" type="time"/.test(read("health.html")));
    const pagesWithTime = fs.readdirSync(root).filter(f => f.endsWith(".html") && /type="time"/.test(read(f)));
    const jsFor = { "index.html": "app.js", "health.html": "health-today.js" };
    check("全站 24 小時制：每個有 type=\"time\" 的頁面都有呼叫 initTimeSelects", pagesWithTime.every(f => jsFor[f] && read(jsFor[f]).includes("initTimeSelects()")), pagesWithTime);
  }
  check("打球消耗粗估：120 分 ≈ 450 kcal、空白或 0 → null（不是 0）", th.pickleKcalEstimate(120) === 450 && th.pickleKcalEstimate("") === null && th.pickleKcalEstimate(0) === null);
  const ef = be.exerciseFields_({ type: "pickleball", minutes: "120", rpe: "7", kcal: "450" }, "2026-11-12");
  check("運動欄位：分鐘與強度轉整數、消耗轉數字；選填空白維持空白", ef.minutes === 120 && ef.rpe === 7 && ef.kcal === 450 && be.exerciseFields_({ type: "walk", minutes: "30" }, "2026-11-12").rpe === "");
  check("運動欄位：不認得的類型、0 分鐘、601 分鐘、RPE 11、小數分鐘都丟錯", [{ type: "yoga" }, { minutes: "0" }, { minutes: "601" }, { rpe: "11" }, { minutes: "30.5" }].every(o => throws(() => be.exerciseFields_(Object.assign({ type: "walk", minutes: "30" }, o), "2026-11-12"))));
  check("後端睡眠時數：跨午夜與同一天", be.sleepHours_("01:00", "08:30") === 7.5 && be.sleepHours_("23:30", "07:00") === 7.5);
  check("後端睡眠時數：起床=上床（0 小時）、超過 16 小時都丟錯", throws(() => be.sleepHours_("01:00", "01:00")) && throws(() => be.sleepHours_("01:00", "17:30")));
  const sf = be.sleepFields_({ date: "2026-11-11", bedtime: "01:30", wakeTime: "08:40", sleepTime: "01:50", quality: "4", energy: "7", cpap: "yes", nap: "true", note: "=x" });
  check("睡眠欄位：有入睡時間就從入睡算（01:50→08:40 = 6.83）、品質精神轉數字", sf.hours === 6.83 && sf.quality === 4 && sf.energy === 7 && sf.nap === true, sf);
  check("睡眠欄位：沒入睡時間就從上床算、選填空白維持空白（不是 0）", (f => f.hours === 7.17 && f.quality === "" && f.energy === "" && f.cpap === "" && f.nap === true)(be.sleepFields_({ date: "2026-11-11", bedtime: "01:30", wakeTime: "08:40" })));
  check("打瞌睡：沒給＝有；明確給 false 才是沒有；網頁新的一天預先勾選", [undefined, null, "", true, "true"].every(nap => be.sleepFields_({ date: "2026-11-11", bedtime: "01:30", wakeTime: "08:40", nap }).nap === true) && [false, "false", "FALSE"].every(nap => be.sleepFields_({ date: "2026-11-11", bedtime: "01:30", wakeTime: "08:40", nap }).nap === false) && read("health-today.js").includes('$("dayNap").checked = !s || truthy(s.nap)'));
  check("睡眠欄位：缺上床／起床、品質 6、精神 0、CPAP 亂填、壞日期都丟錯",
    [{ bedtime: "" }, { wakeTime: "" }, { quality: "6" }, { energy: "0" }, { cpap: "maybe" }, { date: "2026-13-01" }].every(o => throws(() => be.sleepFields_(Object.assign({ date: "2026-11-11", bedtime: "01:30", wakeTime: "08:40" }, o)))));
  const realEnsure = be.ensureSheet, realGet = be.getSheet;
  let touched = 0;
  be.ensureSheet = () => { touched++; throw new Error("不該碰到分頁"); };
  be.getSheet = () => { touched++; throw new Error("不該碰到分頁"); };
  check("今日健康：三項都沒填、壞時間、壞熱量、重複餐別、壞體重都丟錯且沒碰任何分頁",
    [{}, { sleep: JSON.stringify({ bedtime: "25:00", wakeTime: "08:00" }) }, { meals: JSON.stringify([{ meal: "lunch", desc: "飯", kcal: "abc" }]) },
      { meals: JSON.stringify([{ meal: "lunch", desc: "a" }, { meal: "lunch", desc: "b" }]) }, { weight: "abc" }, { meals: JSON.stringify([{ meal: "brunch", desc: "a" }]) }, { meals: JSON.stringify([{ meal: "lunch", desc: "" }]) },
      { exercise: JSON.stringify([{ type: "pickleball", minutes: "abc" }]) }, { exercise: JSON.stringify([{ type: "walk", minutes: "30" }, { type: "walk", minutes: "20" }]) }]
      .every(o => throws(() => be.addDailyHealth(Object.assign({ date: "2026-11-11" }, o)))) && touched === 0, touched);
  be.ensureSheet = realEnsure; be.getSheet = realGet;
}

console.log("健康：每週回顧（週一到週日、平均、缺資料）");
{
  const wk = loadFrontend(["shared.js", "health-charts.js", "health-today.js", "health-weekly.js"], "// ====== UI");
  check("週一：週日 → 同一週的週一；週一 → 自己；跨月", wk.weekStartOf("2026-11-15") === "2026-11-09" && wk.weekStartOf("2026-11-16") === "2026-11-16" && wk.weekStartOf("2026-12-02") === "2026-11-30");
  const data = {
    inbody: [{ date: "2026-11-09", weight: "110" }, { date: "2026-11-11", weight: "109" }, { date: "2026-11-16", weight: "108" }, { date: "2026-11-18", weight: "" }],
    sleep: [{ date: "2026-11-16", bedtime: "23:30", hours: 7.5, nap: true, cpap: "yes", energy: 6 }, { date: "2026-11-17", bedtime: "01:00", hours: 6.5, nap: false, cpap: "", energy: "" }],
    meals: [
      { date: "2026-11-16", meal: "lunch", kcal: 700, protein: 40, eatOut: true, complete: true }, { date: "2026-11-16", meal: "dinner", kcal: 600, protein: 30, complete: true },
      { date: "2026-11-17", meal: "lunch", kcal: 800, protein: 35 },
      { date: "2026-11-18", meal: "lunch", kcal: "", protein: "", complete: true },
    ],
    exercise: [{ date: "2026-11-18", type: "pickleball", minutes: 120, rpe: 7 }, { date: "2026-11-19", type: "walk", minutes: 30, rpe: "" }],
    bp: [{ date: "2026-11-16", systolic: 150, diastolic: 80 }, { date: "2026-11-17", systolic: 120, diastolic: 70 }, { date: "2026-11-10", systolic: 200, diastolic: 100 }],
  };
  const sm = wk.buildWeeklySummary(data, "2026-11-16");
  check("週報體重：本週平均 108（空白不算）、上週 109.5、變化 −1.5", sm.weight.avg === 108 && sm.weight.n === 1 && sm.weight.prevAvg === 109.5 && sm.weight.prevN === 2 && sm.weight.change === -1.5, sm.weight);
  check("週報睡眠：平均 7 小時、上床 00:15、打瞌睡 1 天、CPAP 有戴 1 晚（其餘未記錄）", sm.sleep.avgHours === 7 && sm.sleep.bedtimeAvg === "00:15" && sm.sleep.napDays === 1 && sm.sleep.cpapYes === 1 && sm.sleep.cpapNo === 0 && sm.sleep.energyAvg === 6, sm.sleep);
  check("週報飲食：只有「記完且熱量完整」的那天納入平均（1 天 1300 kcal）、沒標記的與沒估熱量的不算；外食 1 餐", sm.meals.loggedDays === 3 && sm.meals.completeDays === 1 && sm.meals.avgKcal === 1300 && sm.meals.avgProtein === 70 && sm.meals.eatOut === 1, sm.meals);
  check("週報運動：2 次 150 分鐘、打球 1 次 120 分、強度只算有填的", sm.exercise.sessions === 2 && sm.exercise.minutes === 150 && sm.exercise.pickleMinutes === 120 && sm.exercise.otherMinutes === 30 && sm.exercise.rpeAvg === 7, sm.exercise);
  check("週報血壓：只算本週（不含 11/10）、平均 135/75、偏高 1 次", sm.bp.n === 2 && sm.bp.avgSys === 135 && sm.bp.avgDia === 75 && sm.bp.highCount === 1, sm.bp);
  const empty = wk.buildWeeklySummary({ inbody: [], sleep: [], meals: [], exercise: [], bp: [] }, "2026-11-16");
  const emptyText = wk.weeklySummaryText(empty);
  check("週報：整週沒資料 → 全部是「未記錄」或 0 次，平均不是 0", empty.weight.avg === null && empty.sleep.avgHours === null && empty.meals.avgKcal === null && empty.bp.avgSys === null && emptyText.includes("本週平均 未記錄 kg") && emptyText.includes("weekly-review"), emptyText);
  check("週報提醒：量得太少／記完天數太少會提醒", wk.weeklyHints(empty).length >= 2 && wk.weeklyHints(sm).some(t => t.includes("只量了 1 次")));
  const realEnsure2 = be.ensureSheet, realGet2 = be.getSheet;
  let touched2 = 0;
  be.ensureSheet = () => { touched2++; throw new Error("不該碰到分頁"); };
  be.getSheet = be.ensureSheet;
  check("教練備註：非週一、壞日期、備註超過 2000 字都丟錯且沒碰分頁", [{ weekStart: "2026-11-17", note: "a" }, { weekStart: "x", note: "a" }, { weekStart: "2026-11-16", note: "a".repeat(2001) }].every(o => throws(() => be.addWeekReview(o))) && touched2 === 0, touched2);
  be.ensureSheet = realEnsure2; be.getSheet = realGet2;
}

console.log("訓練：動作庫與菜單");
{
  const trCtx = loadFrontend(["training-library.js", "training-logic.js", "training-svg.js"]);
  // 頂層 const 不會掛在 context 上，用 runInContext 取
  const tr = new Proxy(trCtx, { get: (c, k) => (k in c ? c[k] : vm.runInContext(String(k), c)) });
  const T = tr.WORKOUT_TEMPLATES, EX = tr.EXERCISES;
  check("訓練：A–E 五套菜單", ["A", "B", "C", "D", "E"].every(k => T[k]));
  check("訓練：每套菜單原定總時間＝20 分鐘", Object.values(T).every(t => tr.templateSeconds(t) === 1200), Object.values(T).map(t => [t.id, tr.templateSeconds(t)]));
  const missing = Object.values(T).flatMap(t => tr.templateExerciseIds(t).filter(id => !EX[id]).map(id => `${t.id}:${id}`));
  check("訓練：菜單引用的動作（含替代動作）都在動作庫", missing.length === 0, missing);
  const bad = Object.values(EX).filter(e => !e.nameZh || !e.nameEn || !tr.TRAINING_CATEGORIES[e.category] || !["reps", "time"].includes(e.mode)
    || !e.dose || !Array.isArray(e.cues) || !e.cues.length || !Array.isArray(e.mistakes) || !Array.isArray(e.safety) || !e.pickleball
    || !["none", "low", "high"].includes(e.footLoad) || (e.equipment || []).some(q => !tr.TRAINING_EQUIPMENT[q]));
  check("訓練：每個動作都有名稱、類別、劑量、要領、常見錯誤、安全、球場用途、足部負荷", bad.length === 0, bad.map(e => e.id));
  check("訓練：替代動作都存在", Object.values(EX).every(e => (e.alternatives || []).every(a => EX[a])));
  check("訓練：動作 id 與鍵一致", Object.entries(EX).every(([k, e]) => e.id === k));
  const noArt = Object.values(EX).filter(e => !tr.trainingSvg(tr.exerciseArtKey(e))).map(e => e.id)
    .concat(Object.values(T).filter(t => t.concept && !tr.trainingSvg(t.concept)).map(t => t.id));
  check("訓練：每個動作（含暖身、緩和）都有圖解", noArt.length === 0, noArt);
  check("訓練：圖解是 SVG、有替代文字、不引用外部圖片（完整版與小圖）", Object.keys(tr.TRAINING_SVG).every(k => [false, true].every(compact => { const s = tr.trainingSvg(k, { compact }); return s.startsWith("<svg") && /aria-label="[^"]+"/.test(s) && !/https?:|<image/.test(s.replace('xmlns="http://www.w3.org/2000/svg"', "")); })));
  check("訓練：動態版（兩格疊合或補第二姿勢、SMIL）有動畫、不引用外部圖片；除概念圖外每張都有", (() => {
    const keys = Object.keys(tr.TRAINING_SVG).filter(k => k !== "chain");
    const anims = keys.map(k => [k, tr.trainingSvgAnim(k)]);
    const ok = anims.filter(([, a]) => a);
    return ok.length === keys.length && ok.every(([, a]) => a.svg.startsWith("<svg") && a.svg.includes("<animate") && /aria-label="[^"]+"/.test(a.svg) && !/https?:|<image/.test(a.svg.replace('xmlns="http://www.w3.org/2000/svg"', "")))
      && ["A1", "A2", "B1", "D1"].every(k => tr.trainingSvgAnim(k) && tr.trainingSvgAnim(k).mode === "morph") && tr.trainingSvgAnim("A3").mode === "morph";
  })());
  check("訓練：示範影片的動作都存在、影片 id 格式正確、只連 YouTube；自選動作列出可選的影片", Object.entries(tr.EXERCISE_VIDEOS).every(([k, v]) => EX[k] && /^[\w-]{11}$/.test(v.yt))
    && Object.entries(tr.EXERCISE_VIDEO_SAME).every(([a, b]) => EX[a] && tr.EXERCISE_VIDEOS[b])
    && Object.values(EX).every(e => tr.exerciseVideos(e).every(v => v.url.startsWith("https://www.youtube.com/watch?v="))) && tr.exerciseVideos(EX.E5).length === 3);
  trCtx.escapeHtml = trCtx.escapeHtml || String; // 正式版在 shared.js
  const noVideo = Object.values(EX).filter(e => !tr.exerciseVideos(e).length).map(e => e.id).sort();
  check("訓練：除了 C4、C5、D3、CD_EASY、R2、R6、T1～T6，每個動作都有示範影片（刻意不放的也不能誤放）", noVideo.join() === "C4,C5,CD_EASY,D3,R2,R6,T1,T2,T3,T4,T5,T6", noVideo);
  // 新制（自選大項）的動作：編號開頭 L／P／T／K／R／S
  const flex = Object.values(EX).filter(e => /^[LPTKRS]\d$/.test(e.id));
  check("訓練：新制動作 32 個（L3、P3、T7、K7、R7、S5）", ["L3", "P3", "T7", "K7", "R7", "S5"].every(x => flex.filter(e => e.id[0] === x[0]).length === Number(x[1])) && flex.length === 32, flex.map(e => e.id));
  check("訓練：新制動作的進階步驟不叫人跳（App 會把它當建議顯示）", flex.every(e => !/跳/.test(e.progression || "")), flex.filter(e => /跳/.test(e.progression || "")).map(e => e.id));
  check("訓練：新制動作除了伸展都有降階與進階；追球動作與有氧踏步是高足部負荷", flex.every(e => e.id[0] === "S" || (e.regression && e.progression))
    && ["T1", "T2", "T3", "T4", "T5", "T6", "T7", "R1", "R2", "R3", "R6", "K4", "K5"].every(id => EX[id].footLoad === "high"));
  check("訓練：第一期菜單（A–E）沒有引用新制動作", Object.values(T).every(t => tr.templateExerciseIds(t).every(id => !flex.some(e => e.id === id))));
  check("訓練：影片連結另開視窗、逐步模式靠 data-act 暫停；放大畫面與逐步模式都有放", Object.values(EX).every(e => {
    const n = tr.exerciseVideos(e).length, h = tr.exerciseVideoHtml(e), links = h.match(/<a [^>]*>/g) || [];
    return links.length === n && links.every(l => l.includes('data-act="video"') && l.includes('target="_blank"') && l.includes('rel="noopener noreferrer"'));
  }) && ["training.js", "training-player.js"].every(f => read(f).includes("${exerciseVideoHtml(e)}")));
  const armFrames = [...tr.trainingSvgAnim("E1").svg.matchAll(/values="([^"]*)"/g)].map(m => m[1].split(";")).filter(v => v[0].startsWith("82,76 114,"));
  check("訓練：E1 動態版手臂沿弧線翻過去，途中不會縮成一點", armFrames.length > 0 && armFrames.every(v => v.length > 6 && v.every(p => {
    const [sh, , hand] = p.split(" ").map(q => q.split(",").map(Number)); return Math.hypot(hand[0] - sh[0], hand[1] - sh[1]) > 30;
  })));
  check("訓練：P3 動態版的前臂途中不會縮成一點", (() => {
    const mv = [...tr.trainingSvgAnim("P3").svg.matchAll(/<polyline class="to"[^>]*><animate attributeName="points" values="([^"]*)"/g)].map(m => m[1].split(";").map(v => v.split(" ").map(q => q.split(",").map(Number)))).filter(f => f[0].length === 3);
    const len = p => Math.hypot(p[2][0] - p[1][0], p[2][1] - p[1][1]), mid = (a, b) => a.map((q, i) => q.map((n, k) => (n + b[i][k]) / 2));
    return mv.length >= 2 && mv.every(f => f.length === 10 && f.every((p, i) => len(p) >= 15 && (!i || len(mid(f[i - 1], p)) >= 15)));
  })());
  check("訓練：T4、T5 動態版換腳時任何一格都至少一腳踩地（不能看起來像在跳）", ["T4", "T5"].every(id => {
    // 腿是 hip,膝,踝,腳尖 四點的 polyline；取遠側（to-far）與近側（to）各一條，比每一格較低的那隻腳踝
    const legs = cls => [...tr.trainingSvgAnim(id).svg.matchAll(new RegExp(`<polyline class="${cls}"[^>]*><animate attributeName="points" values="([^"]*)"`, "g"))].map(m => m[1].split(";").map(v => v.split(" ").map(q => q.split(",").map(Number)))).find(f => f[0].length === 4);
    const near = legs("to"), far = legs("to-far");
    return near && far && near.length > 6 && near.every((v, i) => Math.max(v[2][1], far[i][2][1]) >= 186);
  }));
  check("訓練：E3 動態版有放大要對準的紅色部位", tr.trainingSvgAnim("E3").svg.includes("tr-anim-focus") && tr.trainingSvgAnim("E3").hasTarget);
  check("訓練：小圖沒有數字標記與說明、高度 200", Object.keys(tr.TRAINING_SVG).every(k => { const s = tr.trainingSvg(k, { compact: true }); return !s.includes('class="tbadge"') && !s.includes('class="ttitle"') && s.includes('viewBox="0 0 340 200"'); }));
  check("訓練：每週固定一 A、三 B、四 C、六 D、日 E", JSON.stringify(tr.TRAINING_WEEKDAY_TEMPLATE) === JSON.stringify({ 0: "E", 1: "A", 3: "B", 4: "C", 6: "D" }) && Object.values(T).every(t => tr.TRAINING_WEEKDAY_TEMPLATE[t.day] === t.id));
  check("訓練：8 週主題、RPE 上限 4,4,5,5,6,6,7,5", tr.TRAINING_PHASES.map(p => p.rpeCap).join() === "4,4,5,5,6,6,7,5" && tr.TRAINING_PHASES.every((p, i) => p.week === i + 1));
  check("訓練：需要固定點的動作都有不需固定點的替代", Object.values(EX).filter(e => e.needsAnchor).every(e => (e.alternatives || []).some(a => EX[a] && !EX[a].needsAnchor)));
}

console.log("訓練新制：自選大項的排程與抽動作");
const FLEX_PROG = { id: "f1", startDate: "2027-02-01", weeks: 52, pickleDays: "", status: "active", libraryVersion: "flex-2027.1" };
{
  const F = loadFrontend(["training-library.js", "training-logic.js", "training-draw.js"]);
  const g = k => vm.runInContext(k, F);
  const EX = g("EXERCISES"), MENU = g("TRAINING_FLEX_MENU"), LABEL = g("TRAINING_FLEX_LABEL"), RULES = g("FLEX_RULES");
  const cats = Object.keys(MENU);
  check("新制：6 個大項的代號與名稱前後端一致、版本字串以 flex- 開頭", JSON.stringify(LABEL) === JSON.stringify(be.TRAINING_FLEX_CATEGORIES_) && cats.join() === Object.keys(LABEL).join()
    && g("TRAINING_FLEX_LIBRARY").startsWith(be.TRAINING_FLEX_PREFIX) && g("TRAINING_FLEX_PREFIX") === be.TRAINING_FLEX_PREFIX && g("TRAINING_FLEX_WEEKS") === be.TRAINING_FLEX_WEEKS && g("TRAINING_FLEX_BLOCK") === be.TRAINING_FLEX_BLOCK);
  check("新制：抽選池 56 個不重複、動作與暖身都存在、每項至少 6 個、主項在池裡", (() => {
    const all = cats.flatMap(c => MENU[c].pool);
    return all.length === 56 && new Set(all).size === 56 && cats.every(c => { const m = MENU[c]; return m.pool.length >= 6 && [...m.pool, ...m.warmup, ...(m.fillers || []), ...(m.skipWhenPain || []), ...(m.seatedWarmup || []), ...(m.painOnly ? [m.painOnly, m.painOnlyNeck] : [])].every(id => EX[id]) && m.mains.every(id => m.pool.includes(id)) && [0, 2].includes(m.mains.length); });
  })());
  check("新制：核心最多 1 個高足部負荷，換主項也擋；預設主項都沒問題", F.flexMainsProblem("CORE", ["K4", "K5"]).includes("最多 1 個") && F.flexMainsProblem("CORE", ["E4", "K5"]) === "" && F.flexMainsProblem("LEG", ["D1", "A3"]) === "" && F.flexMainsProblem("LEG", ["A1", "A1"]).includes("不能一樣") && cats.every(c => !MENU[c].mains.length || F.flexMainsProblem(c, MENU[c].mains) === "") && read("training-flex.js").includes("flexMainsProblem(c, now)"));
  check("新制：抽選池沒有已退出的 C4、C5、E5", !cats.some(c => MENU[c].pool.some(id => ["C4", "C5", "E5"].includes(id))));

  // 排程：前後端每天一致（整年、含選大項／打球／兩者／別的計畫）
  const picks = [{ programId: "f1", date: "2027-02-01", category: "LEG" }, { programId: "f1", date: "2027-02-03", category: "CORE" }, { programId: "f1", date: "2027-03-01", category: "CARDIO" }, { programId: "x", date: "2027-02-05", category: "LEG" }, { programId: "f1", date: "2027-02-06", category: "壞掉" }, { programId: "f1", date: "2027-02-07", category: "constructor" }];
  const ovs = [{ programId: "f1", date: "2027-02-02", action: "pickleOn" }, { programId: "f1", date: "2027-02-03", action: "pickleOn" }, { programId: "x", date: "2027-02-04", action: "pickleOn" }];
  const dates = F.trainingProgramDates(FLEX_PROG), day = d => F.trainingDay(FLEX_PROG, ovs, d, picks);
  check("新制：後端 trainingDay_ 與前端整年每天一致", dates.length === 364 && dates.every(d => { const f = day(d), b = be.trainingDay_(FLEX_PROG, ovs, d, picks); return ["week", "templateId", "pickle", "active", "block", "testWeek", "flex"].every(k => f[k] === b[k]); }));
  check("新制：沒選的日子沒有安排；壞掉的大項、別的計畫不算", !day("2027-02-04").active && !day("2027-02-05").active && !day("2027-02-06").active && day("2027-02-02").pickle && day("2027-02-02").templateId === "");
  check("新制：第 1、5、9 週是測試週，每 4 週一段", [1, 5, 9].every(w => day(F.trDateAdd("2027-02-01", (w - 1) * 7)).testWeek) && [2, 3, 4, 6].every(w => !day(F.trDateAdd("2027-02-01", (w - 1) * 7)).testWeek) && day("2027-02-28").block === 1 && day("2027-03-01").block === 2);
  check("新制：期間外是 null", F.trainingDay(FLEX_PROG, [], "2027-01-31", picks) === null && F.trainingDay(FLEX_PROG, [], "2028-01-31", picks) === null);
  check("新制：首頁文字", F.trainingHabitLabel(day("2027-02-01")) === "今日訓練・下肢穩定" && F.trainingHabitLabel(day("2027-02-03")) === "今日訓練・核心＋打球" && F.trainingHabitLabel(day("2027-02-02")) === "今日訓練・打球" && F.trainingHabitLabel(day("2027-02-04")) === "");

  // 抽動作：固定亂數跑大量組合
  const rngOf = seed => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const bad = [];
  let secs = {};
  cats.forEach(c => ["normal", "reduced", "increased"].forEach(choice => [null, 1, 3, 4].forEach(pain => {
    for (let n = 0; n < 60; n++) {
      const rng = rngOf(n * 97 + 5), d = F.drawFlex({ category: c, choice, date: "2027-02-10", pain, sessions: [], rng });
      const ids = d.items.map(i => i.id), es = ids.map(id => EX[id]), high = es.filter(e => e.footLoad === "high").length, lat = es.filter(e => e.lateral).length;
      const seated = c === "CARDIO" && pain >= 3, m = MENU[c];
      const okIds = new Set(m.pool.concat(m.fillers || []));
      let ok = new Set(ids).size === ids.length && ids.every(id => okIds.has(id));
      if (seated) ok = ok && ids.join() === "R5";
      else {
        ok = ok && ids.length === RULES.count[choice];
        if (choice === "reduced") ok = ok && high <= 1 && lat === 0;
        else ok = ok && (c !== "LEG" || (high <= 3 && lat <= 2)) && (c !== "CARDIO" || high <= 2) && (c !== "CORE" || (high <= 1 && es.filter(e => e.support).length <= 2)) && (c !== "CHASE" || (ids.length - high >= 2 && lat <= 3)) && m.mains.every(id => d.items.some(i => i.id === id && i.main));
        if (pain >= 3) ok = ok && !ids.some(id => ["L1", "D5", "K4", "K5"].includes(id));
      }
      const plan = F.buildFlexPlan(d), sec = F.planSeconds(plan), steps = F.buildPlayerSteps(plan);
      const want = seated ? 780 : c === "CARDIO" ? { normal: 1200, reduced: 780, increased: 1380 }[choice] : { normal: 1200, reduced: 1020, increased: 1380 }[choice];
      ok = ok && sec === want && F.playerStepsSeconds(steps) === want && plan.templateId === c;
      if (!ok) bad.push([c, choice, pain, n, ids, sec]);
      const sw = seated ? null : F.swapFlex(d, ids[ids.length - 1], { date: "2027-02-10", pain, sessions: [], rng });
      if (sw) {
        const s2 = sw.items.map(i => i.id), e2 = s2.map(id => EX[id]), L = F.flexLimits(c, choice);
        if (s2.length !== ids.length || new Set(s2).size !== s2.length || s2.includes(ids[ids.length - 1]) || e2.filter(e => e.footLoad === "high").length > L.maxHigh || e2.filter(e => e.lateral).length > L.maxLateral || d.items.length !== ids.length) bad.push(["swap", c, choice, s2]);
      }
    }
  })));
  check("新制：4320 次抽選都符合（數量、不重複、主項在、足部負荷與側向上限、時間 20／17／23 分，有氧 20／13／23 分）；換一個也符合", bad.length === 0, bad.slice(0, 3));
  check("新制：抽選有變化、同一個亂數結果相同", (() => { const run = s => F.drawFlex({ category: "POWER", choice: "normal", date: "2027-02-10", pain: 0, sessions: [], rng: rngOf(s) }).items.map(i => i.id).join(); return run(3) === run(3) && new Set(Array.from({ length: 30 }, (_, i) => run(i * 31 + 1))).size > 5; })());
  check("新制：大項或選項不對回傳 null；換到沒得換回傳 null", F.drawFlex({ category: "A", choice: "normal", date: "2027-02-10" }) === null && F.drawFlex({ category: "LEG", choice: "rest", date: "2027-02-10" }) === null
    && (() => { let d = F.drawFlex({ category: "CORE", choice: "increased", date: "2027-02-10", sessions: [], rng: rngOf(1) }); let n = 0; while (d && n < 20) { d = F.swapFlex(d, d.items[5].id, { date: "2027-02-10", sessions: [], rng: rngOf(n + 2) }); n++; } return d === null && n > 1; })());

  // 權重
  const ses = (date, templateId, items, extra) => Object.assign({ programId: "f1", date, templateId, status: "completed", choice: "normal", adjustedJson: JSON.stringify({ items: Object.keys(items).map(id => ({ id, part: "main" })) }), actualJson: JSON.stringify({ items: Object.fromEntries(Object.entries(items).map(([k, q]) => [k, { quality: q, skipped: q === "skip" }])) }) }, extra);
  const H = F.flexHistory([ses("2027-01-10", "B", { B2: "stable" }), ses("2027-02-03", "POWER", { P1: "unstable", P2: "stable", A5: "skip" }), ses("2027-02-10", "POWER", { P3: "unstable" })], "2027-02-10", "POWER");
  check("新制：權重＝不穩 3 倍、超過 14 天或沒做過 2 倍、上次同大項做過減半；第一期紀錄也算；當天與跳過的不算", F.flexWeight("P1", H, "2027-02-10") === 1.5 && F.flexWeight("P2", H, "2027-02-10") === 0.5 && F.flexWeight("B2", H, "2027-02-10") === 2 && F.flexWeight("P3", H, "2027-02-10") === 2 && F.flexWeight("A5", H, "2027-02-10") === 2);
  check("新制：上次不穩的動作標簡單版做法", (() => { const p = F.buildFlexPlan({ category: "POWER", choice: "normal", items: [{ id: "P1", main: false }, { id: "P2", main: false }] }, H).items; return p.find(i => i.id === "P1").easy && p.find(i => i.id === "P1").note.includes(EX.P1.regression) && !p.find(i => i.id === "P2").easy; })());
  check("新制：菜單的劑量是複製的，改了不影響動作庫", (() => { const p = F.buildFlexPlan({ category: "LEG", choice: "normal", items: [{ id: "A1", main: true }] }); p.items.find(i => i.id === "A1").dose.reps = 99; return EX.A1.dose.reps === 8; })());

  check("新制：存檔裡有不認得的動作就略過，全都不認得回傳 null", ["LEG", "CHASE", "CARDIO"].every(c => { const id = MENU[c].pool[0]; return F.buildFlexPlan({ category: c, choice: "normal", items: [{ id: "XX" }, { id }] }).items.filter(i => i.part === "main").map(i => i.id).join() === id && F.buildFlexPlan({ category: c, choice: "normal", items: [{ id: "XX" }] }) === null; })
    && F.swapFlex({ category: "LEG", choice: "normal", items: [{ id: "XX" }, { id: "A1" }], swapped: [] }, "A1", { date: "2027-02-10", sessions: [], rng: rngOf(1) }) !== null);
  check("新制：左右踏開或側移的動作都標 lateral（減量才抽不到）", ["T1", "T2", "T3", "T7", "R1", "A4", "D2", "D3"].every(id => EX[id].lateral));
  // 主項
  const mains = [{ programId: "f1", block: 2, category: "LEG", exerciseIds: "D1,A3" }, { programId: "f1", block: "4", category: "LEG", exerciseIds: "A1,XX" }];
  check("新制：主項＝這段的設定 → 沿用最近一段 → 預設；動作不存在就回預設", [1, 2, 3, 4].map(b => F.flexMains(mains, "f1", b, "LEG").join("+")).join() === "A1+D3,D1+A3,D1+A3,A1+D3" && F.flexMains(mains, "x", 3, "LEG").join() === "A1,D3" && F.flexMains([], "f1", 1, "CARDIO").length === 0);

  // 增量條件：基準全部符合，逐條弄壞一項
  const okIn = { warnings: [], pain: 1, fatigue: "normal", poorSleep: false, sleepQuality: 4, morningChange: "same" };
  const inc = o => F.canIncrease(Object.assign({ input: okIn, date: "2027-02-10", day: { testWeek: false }, yesterday: null, sessions: [], on: true }, o)); // 開關關著時的行為另外檢查
  const ball = (m, r) => ({ date: "2027-02-09", status: "pickleball", templateId: "", pickleJson: JSON.stringify({ minutes: m, rpe: r }) });
  check("新制：條件都符合才能增量", inc({}).ok && inc({ sessions: [ses("2027-02-09", "CORE", { K1: "stable" }), ses("2027-02-03", "LEG", { A1: "stable" }, { choice: "increased" })] }).ok && inc({ sessions: [ball(60, 5)] }).ok);
  const no = { 疼痛沒填: { input: { ...okIn, pain: "" } }, "疼痛 3": { input: { ...okIn, pain: 3 } }, 有點累: { input: { ...okIn, fatigue: "tired" } }, 睡不好: { input: { ...okIn, poorSleep: true } }, 晨起較痛: { input: { ...okIn, morningChange: "worse" } }, 警訊: { input: { ...okIn, warnings: ["chest"] } },
    測試週: { day: { testWeek: true } }, 昨天下肢: { sessions: [ses("2027-02-09", "LEG", { A1: "stable" })] }, 昨天追球: { sessions: [ses("2027-02-09", "CHASE", { T1: "stable" })] }, "打球 90 分": { sessions: [ball(90, 4)] }, "打球 RPE 7": { sessions: [ball(40, 7)] },
    昨天沒記: { yesterday: { templateId: "", pickle: true } }, "7 天內增量過": { sessions: [ses("2027-02-04", "CORE", { K1: "stable" }, { choice: "increased" })] } };
  const leak = Object.keys(no).filter(k => { const r = inc(no[k]); return r.ok || !r.reasons.length; });
  check("新制：13 種情況各自都會擋下增量", leak.length === 0, leak);

  check("新制：增量總開關關著時，條件都符合也不能增量，並說明原因", RULES.increaseOn === false && !inc({ on: undefined }).ok && inc({ on: undefined }).reasons.join().includes("先關閉") && !inc({ input: { ...okIn, neck: true } }).ok);

  // 肩頸不舒服、足底負荷的排法：所有大項 × 方案 × 疼痛
  const fitBad = [];
  cats.forEach(c => ["normal", "reduced"].forEach(choice => [1, 4].forEach(pain => [false, true].forEach(neck => {
    for (let n = 0; n < 60; n++) {
      const d = F.drawFlex({ category: c, choice, date: "2027-02-10", pain, neck, sessions: [], rng: rngOf(n * 89 + 3) }), ids = d.items.map(i => i.id), es = ids.map(id => EX[id]);
      const want = c === "CARDIO" && pain >= 3 ? 1 : neck && c === "CARDIO" ? { normal: 4, reduced: 3 }[choice] : RULES.count[choice];
      const plan = F.buildFlexPlan(d), sw = F.swapFlex(d, ids[0], { date: "2027-02-10", pain, sessions: [], rng: rngOf(n + 1) });
      const ok = ids.length === want && !es.some((e, i) => e.footLoad === "high" && es[i + 1] && es[i + 1].footLoad === "high")
        && (!neck || (!es.some(e => e.neck) && !plan.items.some(i => i.id === "W_SHOULDER") && !(sw && sw.items.some(i => EX[i.id].neck))))
        && F.flexDrawFits(d, { category: c, choice, pain, neck }) && plan.items.filter(i => i.part === "warmup").length === 3;
      if (!ok) fitBad.push([c, choice, pain, neck, ids]);
    }
  }))));
  check("新制：肩頸不舒服時不抽要撐地、推拉、抱頭、舉手的動作（換一個也不會），暖身不繞肩，數量仍足夠；高足部負荷不會連著做", fitBad.length === 0, fitBad.slice(0, 3));
  check("新制：撐地、推拉、抱頭的動作都有標 neck；撐地的另外標 support", ["L3", "B2", "B3", "B4", "B5", "P1", "P2", "P3", "K1", "K2", "K3", "K4", "K5", "K6", "R3", "R4", "R5", "E1", "S4", "S5"].every(id => EX[id].neck) && ["K1", "K2", "K3", "K5"].every(id => EX[id].support));
  check("新制：沒勾肩頸時抽的，勾了之後要重抽（就算剛好沒抽到肩頸動作，暖身也要換）", (() => { const d = { category: "LEG", choice: "normal", items: ["A1", "D3", "A3", "D5", "A2"].map(id => ({ id })) }, o = { category: "LEG", choice: "normal", pain: 1 }; return F.flexDrawFits(d, o) && !F.flexDrawFits(d, { ...o, neck: true }) && F.flexDrawFits({ ...d, neck: true }, { ...o, neck: true }); })());
  check("新制：肩頸不舒服時死蟲式註明只動腳", F.buildFlexPlan({ category: "CORE", choice: "normal", neck: true, items: [{ id: "E4" }] }).items.find(i => i.id === "E4").note.includes("只動腳"));
  check("新制：足底不適的有氧，暖身與緩和都坐著；暖身都不是高足部負荷", (() => { const it = F.buildFlexPlan(F.drawFlex({ category: "CARDIO", choice: "normal", date: "2027-02-10", pain: 4, sessions: [] })).items; return it.filter(i => i.part === "warmup").every(i => i.note === "坐著做" && EX[i.id].footLoad === "none") && it.find(i => i.part === "cooldown").note.includes("坐著"); })());
  check("新制：每站 90 秒做得完（次數取上限 × 節奏秒數，留換邊時間）", ["LEG", "POWER", "CORE"].every(c => MENU[c].pool.concat(MENU[c].fillers || []).every(id => { const d = (MENU[c].doses && MENU[c].doses[id]) || EX[id].dose; if (!d.reps) return true; const t = (EX[id].tempo.match(/\d+(?=\s*秒)/g) || []).reduce((a, b) => a + Number(b), 0); return [].concat(d.reps).slice(-1)[0] * t * (d.perSide ? 2 : 1) <= 80; })));
  check("新制：要出力憋得住氣的動作都提醒呼吸", ["LEG", "POWER", "CORE"].every(c => MENU[c].pool.every(id => !["A1", "D1", "D4", "A2", "B1", "B2", "B3", "B4", "B5", "P1", "P2", "P3", "L3", "E4", "K1", "K2", "K3", "K4", "K5", "K6", "K7"].includes(id) || /呼吸|吐氣|憋氣/.test([EX[id].tempo, ...EX[id].cues, ...EX[id].safety].join()))));
  check("新制：從地墊換到站或坐才提醒慢慢起身", F.flexGetUp("E4", "B3") && F.flexGetUp("K7", "A5") && !F.flexGetUp("E4", "K1") && !F.flexGetUp("A1", "D3") && !F.flexGetUp("", "A1"));
  check("新制：當天提醒——打球久隔天、連兩天練腿；其他大項不提醒", F.flexDayHints("LEG", null, ball(120, 5)).length === 1 && F.flexDayHints("CHASE", { templateId: "LEG" }, null).length === 1 && F.flexDayHints("CORE", { templateId: "LEG" }, ball(120, 8)).length === 0);
  const wk = (...a) => a.map(([category, pickle], i) => ({ date: F.trDateAdd("2027-02-08", i), category: category || "", pickle: !!pickle }));
  check("新制：排一週的提醒——照建議排沒有提醒；連練腿、沒有氧、太多天會提醒；空的一週不吵", F.flexWeekHints(wk(["LEG"], [], ["POWER"], ["CARDIO"], ["CHASE"], ["", 1], []), null).length === 0
    && F.flexWeekHints(wk(["LEG"], ["CHASE"]), null).length === 2 && F.flexWeekHints(wk(["LEG", 1], ["CARDIO"], ["", 1], ["CHASE"]), null).length === 2 && F.flexWeekHints(wk([], []), null).length === 0
    && F.flexWeekHints(wk(["LEG"], ["CARDIO"]), { date: "2027-02-07", category: "CHASE", pickle: false }).length === 1);
}

console.log("訓練新制：畫面用的判斷、首頁、唯讀");
{
  const F = loadFrontend(["training-library.js", "training-logic.js", "training-draw.js"]);
  const g = k => vm.runInContext(k, F);
  const ids = (...a) => a.map(id => ({ id }));
  const fits = (draw, o) => F.flexDrawFits(draw, { category: "LEG", choice: "normal", pain: 1, ...o });
  const leg = { category: "LEG", choice: "normal", items: ids("A1", "D3", "A3", "L1", "D5") }; // 只看還在不在池裡、數量對不對
  check("新制：抽過的動作還能用嗎——方案、大項變了、疼痛 3 以上含站姿提踵、數量不對都要重抽", fits(leg) && !fits(leg, { choice: "reduced" }) && !fits(leg, { category: "CORE" }) && !fits(leg, { pain: 3 }) && !fits({ ...leg, items: ids("A1") }) && !fits(null));
  const card = { category: "CARDIO", choice: "reduced", items: ids("R1", "R2", "R3", "R4") }, seat = { category: "CARDIO", choice: "reduced", items: ids("R5") };
  check("新制：有氧在疼痛 3 以上只認坐姿那一套，疼痛降下來要重抽", !fits(card, { category: "CARDIO", choice: "reduced", pain: 3 }) && fits(seat, { category: "CARDIO", choice: "reduced", pain: "4" }) && !fits(seat, { category: "CARDIO", choice: "reduced", pain: 1 }));
  const opt = (...a) => F.flexChoiceOptions(...a).map(o => o[0]).join();
  check("新制：方案——符合條件才有增量、警訊只能停止、做完的紀錄固定原本方案", opt("NORMAL", true, "") === "normal,reduced,increased,rest" && opt("NORMAL", false, "") === "normal,reduced,rest" && opt("STOP", true, "") === "stop" && opt("REST", false, "increased") === "increased");
  check("新制：建議休息時只能減量或休息，不給正常版", opt("REST", false, "") === "reduced,rest" && opt("REDUCED", false, "") === "normal,reduced,rest");
  check("新制：能補登的天數前後端一致；週曆短名稱六項都有", g("FLEX_BACKFILL_DAYS") === be.TRAINING_PICK_BACKFILL_DAYS && Object.keys(g("FLEX_SHORT")).join() === Object.keys(g("TRAINING_FLEX_LABEL")).join());
  const lock = (date, templateId, pickle, session) => { const l = F.flexDayLock({ date, day: { templateId, pickle }, session, today: "2027-02-10" }); return [!!l.cat, !!l.ball].join(); };
  check("新制：哪些日子能改（跟後端同一套）——未來都可改；過去排過的不行、沒排的 7 天內可補；有紀錄的不行、略過可以", lock("2027-02-11", "LEG", true) === "false,false" && lock("2027-02-09", "LEG", false) === "true,false" && lock("2027-02-09", "", true) === "false,true" && lock("2027-02-03", "", false) === "false,false" && lock("2027-02-02", "", false) === "true,true"
    && lock("2027-02-10", "LEG", true, { status: "completed", templateId: "LEG", pickleJson: '{"minutes":60}' }) === "true,true" && lock("2027-02-10", "LEG", false, { status: "skipped", templateId: "LEG" }) === "false,false" && lock("2027-02-10", "", true, { status: "pickleball", templateId: "", pickleJson: "" }) === "false,false");

  // 首頁：只看選過的日子；沒選不中斷、排了沒做會中斷、跟第一期接得上
  const T = { id: "training", frequency: "daily", target: 1 };
  const old = { id: "p1", startDate: "2026-12-07", weeks: 8, pickleDays: "", status: "completed", lastDate: "2027-01-31" };
  const home = (today, done, picks) => { const h = loadFrontend(["shared.js", "training-logic.js", "app.js"], "// ====== Boot ======", today + "T12:00:00");
    vm.runInContext(`applyData(${JSON.stringify({ trainingProgram: FLEX_PROG, trainingPast: [old], trainingOverrides: [], trainingPicks: picks.map(([date, category]) => ({ programId: "f1", date, category })), habitLogs: done.map(k => ({ habitId: "training", periodKey: k, count: 1 })) })});`, h); return h; };
  const P = [["2027-02-01", "LEG"], ["2027-02-03", "CORE"], ["2027-02-06", "CARDIO"]];
  const h = home("2027-02-06", ["2027-01-30", "2027-01-31", "2027-02-01", "2027-02-03", "2027-02-06"], P);
  check("新制首頁：選了大項的日子才出現今日訓練，沒選的不出現", h.habitActiveOn(T, "2027-02-03") && !h.habitActiveOn(T, "2027-02-04") && h.trainingHabitLabel(h.trainingDayOn("2027-02-03")) === "今日訓練・核心");
  check("新制首頁：沒選的日子不中斷，且接得上第一期（5 次）", h.computeStreak(T) === 5 && h.computeHabitStats(T).longest === 5, [h.computeStreak(T), h.computeHabitStats(T)]);
  check("新制首頁：排了沒做會中斷", home("2027-02-06", ["2027-01-31", "2027-02-01", "2027-02-06"], P).computeStreak(T) === 1);

  const js = read("training.js"), fx = read("training-flex.js"), tl = read("training-tools.js"), html = read("training.html");
  check("訓練頁：寫入一律走 trWrite（看以前的紀錄時擋下）", ![js, fx, tl, read("training-player.js")].some(s => /[^.\w]api\("(?!get)/.test(s)) && /if \(tr\.viewId\) return Promise\.reject/.test(js));
  // 只打球的紀錄修改時，選單要有「只打球」，不然會回退成「完成」
  vm.runInContext(js.slice(js.indexOf("function statusOptions"), js.indexOf("function renderRecordForm")), F);
  const st = d => F.statusOptions({ active: true, ...d }, "normal").map(o => o[0]);
  check("訓練頁：居家＋打球的日子，結果可以是只打球（第一期、新制都要）；沒打球的日子沒有這項", st({ templateId: "A", pickle: true }).includes("pickleball") && st({ flex: true, templateId: "LEG", pickle: true }).includes("pickleball") && !st({ templateId: "A" }).includes("pickleball") && !st({ flex: true, templateId: "LEG" }).includes("pickleball") && F.defaultStatus({ active: true, templateId: "A", pickle: true }, "normal") === "completed");
  check("訓練頁：載入順序——抽選規則在畫面之前、新制畫面在 training.js 之後", ["training-library.js", "training-logic.js", "training-draw.js", "training.js", "training-flex.js"].map(f => html.indexOf(`src="${f}?`)).every((n, i, a) => n > 0 && (!i || n > a[i - 1])));
  // 每個檔案都是全域函式：同一頁撞名，後載入的會蓋掉前面的
  const dup = (() => { const seen = {}, out = []; [...html.matchAll(/<script src="([\w-]+\.js)/g)].forEach(m => [...read(m[1]).matchAll(/^(?:async )?function (\w+)/gm)].forEach(f => { if (seen[f[1]]) out.push(`${f[1]}（${seen[f[1]]}、${m[1]}）`); seen[f[1]] = m[1]; })); return out; })();
  check("訓練頁：各檔案的函式沒有撞名", dup.length === 0, dup);
  check("訓練頁：toggle 的條件不直接用可能是 undefined 的 day.flex", !/toggle\([^;]*\|\| day\.flex\)/.test(js));
}

console.log("訓練新制：統計、跨期測試、進階建議、主項");
{
  const F = loadFrontend(["shared.js", "training-library.js", "training-logic.js", "training-draw.js", "training-stats.js", "training-progress.js"], "// ====== Auth flow");
  const g = k => vm.runInContext(k, F), MENU = g("TRAINING_FLEX_MENU"), EX = g("EXERCISES");
  const P = FLEX_PROG, old = { id: "p1", startDate: "2026-12-07", weeks: 8, libraryVersion: "2026-12.6", status: "completed" };
  const at = (w, d) => F.trDateAdd(P.startDate, (w - 1) * 7 + d);
  const S = (date, templateId, marks, o = {}) => ({ programId: "f1", date, templateId, status: "completed", choice: "normal", minutes: 20, rpe: 4, painBefore: 1, painMorning: "", painAfter: "", morningChange: "same", suggestion: "NORMAL", pickleJson: "",
    plannedJson: JSON.stringify({ items: Object.keys(marks).map(id => ({ id, part: "main", ...(o.easy ? { easy: true } : {}) })) }), actualJson: JSON.stringify({ items: Object.fromEntries(Object.entries(marks).map(([k, q]) => [k, q === "skip" ? { quality: "", skipped: true } : { quality: q, skipped: false }])) }), ...o });

  // 每週統計與圖的範圍
  const win = F.flexStatsWindow(P, 10), rows = F.flexStatRows(win, [S(at(10, 0), "LEG", {}, { rpe: 7 }), S(at(10, 1), "LEG", {}, { painBefore: "" }), S(at(10, 2), "CARDIO", {}, { rpe: 4, painAfter: 2, pickleJson: '{"minutes":60}' }), S(at(10, 3), "CORE", {}, { status: "skipped", painBefore: 4 }), S(at(1, 0), "LEG", {})], at(10, 6));
  const last = rows[rows.length - 1];
  check("新制統計：只看最近 8 週（W3–W10），標籤仍是第幾週；開始不滿 8 週從 W1 起", win.startDate === at(3, 0) && win.weeks === 8 && rows[0].week === 3 && last.week === 10 && F.flexStatsWindow(P, 2).weekOffset === 0 && F.flexStatsWindow(P, 2).weeks === 8);
  const endWin = F.flexStatsWindow(P, 2, true);
  check("新制統計：已結束的計畫停在最後一週，不列後面沒練的週", endWin.weeks === 2 && F.flexStatRows(endWin, [], at(20, 0)).map(r => r.week).join() === "1,2" && F.flexStatsWindow(P, 10, true).weeks === 8);
  check("新制統計：居家次數、各大項、打球、超過上限；略過不算次數但疼痛要算；沒記疼痛是空不是 0", last.home === 3 && last.cats.LEG === 2 && last.cats.CARDIO === 1 && !last.cats.CORE && last.balls === 1 && last.over === 1 && last.painMax === 4 && rows[0].painMax === null && rows[0].home === 0, last);
  check("新制統計：還沒到的週不列", F.flexStatRows(F.flexStatsWindow(P, 2), [], at(2, 3)).length === 2);
  const pts = F.trainingRpePoints(win, [S(at(10, 0), "CARDIO", {}, { rpe: 5 }), S(at(10, 1), "LEG", {}, { rpe: 6 })]);
  check("新制 RPE：上限跟著大項走（有氧 5 超過、下肢 6 沒有），週次正確", pts[0].over && !pts[1].over && pts[0].week === 10 && F.trainingWeekStats(win, [])[0].week === 3 && F.trainingRpeChart(win, pts).svg.includes(">W10<"));

  // 跨期測試
  const T = (programId, weekIndex, date, testKey, value, side = "", cond = {}) => ({ programId, weekIndex, date, testKey, side, value, conditionsJson: JSON.stringify(cond) });
  const tests = [T("p1", 1, "2026-12-08", "chairStand", 10), T("p1", 8, "2027-01-28", "chairStand", 14, "", { shoes: "A" }), T("p1", 4, "2026-12-30", "wallCatch", 9), T("p1", 8, "2027-01-28", "twoBall", 12), T("f1", 5, at(5, 1), "chairStand", 16, "", { shoes: "B" }), T("f1", 1, at(1, 2), "crossCatch", 8), T("f1", 5, at(5, 1), "crossCatch", 7), T("zz", 1, "2026-01-01", "chairStand", 99)];
  const ser = (o = {}) => F.trainingTestSeries(o.tests || tests, [P, old], o.id || "f1", o.upto), one = (l, k, side = "") => l.find(t => t.key === k).series.find(x => x.side === side);
  const cs = one(ser(), "chairStand"), cc = one(ser(), "crossCatch"), wc = one(ser(), "wallCatch");
  check("跨期測試：基準是第一期最後一次（W8），依日期接到新制；條件不同會標", cs.points.map(p => p.value).join() === "10,14,16" && cs.base.value === 14 && cs.diff === 2 && cs.differs.join() === "鞋子", cs);
  check("跨期測試：W8 沒測就用更早那次；只有基準時不算變化；新項目拿第一次當基準", wc.base.value === 9 && wc.diff === null && cc.base.value === 8 && cc.diff === -1 && one(ser(), "singleLeg", "L").base === null);
  const twin = { ...P, id: "f2" }, same = [T("f1", 1, at(1, 1), "chairStand", 10), T("f2", 1, at(1, 2), "chairStand", 20)], tw = id => F.trainingTestSeries(same, [P, twin], id).find(t => t.key === "chairStand").series[0];
  check("跨期測試：同一天開始的兩份計畫看建立順序，前一份看不到後一份的測試", tw("f1").points.length === 1 && tw("f1").base.value === 10 && tw("f2").base.value === 10 && tw("f2").diff === 10);
  const aba = ser({ tests: ["A", "B", "A"].map((shoes, i) => T("f1", 1 + i * 4, at(1 + i * 4, 1), "chairStand", 10 + i, "", { shoes })) }).find(t => t.key === "chairStand");
  check("跨期測試：頭尾條件一樣、中間不同也要在圖上標", aba.series[0].differs.length === 0 && aba.series[0].mixed.join() === "鞋子" && F.trainingTestTrendChart(aba).includes("中間有幾次條件不同"));
  check("跨期測試：雙球換手停測但舊數字還在；看第一期時不會混進後來的資料", ser().find(t => t.key === "twoBall").retired && one(ser(), "twoBall").points.length === 1 && one(ser({ id: "p1" }), "chairStand").points.length === 2 && one(ser({ upto: "2027-02-10" }), "chairStand").latest.value === 14);
  check("跨期測試：前端項目後端都收、單位一致；第一期的測試項目不變", g("FLEX_TESTS").every(t => be.TRAINING_TEST_KEYS[t.key] === t.unit) && g("PERFORMANCE_TESTS").length === 5 && !g("FLEX_TESTS").some(t => t.key === "twoBall"));
  check("跨期測試：圖畫得出來、沒測過的項目不畫", F.trainingTestTrendChart(ser().find(t => t.key === "chairStand")).includes("<svg") && F.trainingTestTrendChart(ser().find(t => t.key === "singleLeg")) === "");

  // 進階建議：基準情況全部符合，逐條弄壞都不能進階
  const good = () => [S(at(2, 1), "LEG", { A1: "stable" }), S(at(3, 1), "LEG", { A1: "stable" }), S(at(3, 3), "CORE", { K1: "ok" })];
  const run = (sessions, o = {}) => F.suggestFlexProgression({ program: P, programs: [old, P], sessions, tests: [], progressions: [], mains: [], week: 3, today: at(3, 6), ...o });
  const prog = r => r.items.filter(i => i.scope === "exercise" && i.state === "Progress").map(i => i.targetId).join();
  const mod = (i, o) => { const a = good(); a[i] = { ...a[i], ...o }; return a; };
  const base = run(good());
  check("新制進階：條件都符合才建議，只給第一步", prog(base) === "A1" && base.state === "Progress" && base.items.find(i => i.targetId === "A1").change === F.pgFirstStep(EX.A1.progression) && base.items.find(i => i.targetId === "LEG").state === "Progress", base);
  const later = o => run([...good(), S(at(3, 4), "LEG", { A1: "stable" }, { actualJson: "", ...o })]);
  const drop2 = [T("p1", 8, "2027-01-28", "chairStand", 14), T("p1", 8, "2027-01-28", "wallCatch", 14), T("f1", 1, at(1, 1), "chairStand", 12), T("f1", 1, at(1, 1), "wallCatch", 12)];
  const why = (r, id) => r.items.find(i => i.targetId === id).reasons.join();
  check("新制進階：隔天沒記錄不說恢復正常，並提醒自己確認；隔天有記錄就不提醒", !why(base, "A1").includes("恢復正常") && why(base, "A1").includes("隔天沒記錄")
    && (() => { const r = run([...good(), S(at(2, 2), "CORE", {}), S(at(3, 2), "CORE", {})]); return prog(r) === "A1" && !why(r, "A1").includes("隔天沒記錄"); })());
  check("新制進階：不穩之後沒勾，不會讓降階消失", run([S(at(2, 1), "LEG", { A1: "unstable" }), S(at(3, 1), "LEG", { A1: "unstable" }), good()[2], S(at(3, 4), "LEG", { A1: "stable" }, { actualJson: "" })]).items.find(i => i.targetId === "A1").state === "Regress");
  const bad = {
    "最近一次沒勾": later({}), "最近一次減量又沒勾": later({ choice: "reduced", status: "reduced" }), "最近一次沒勾也沒記 RPE": later({ rpe: "" }),
    "上一段測試退步、這段漏測": run([S(at(5, 1), "LEG", { A1: "stable" }), S(at(6, 1), "LEG", { A1: "stable" }), S(at(6, 3), "CORE", { K1: "ok" })], { week: 6, today: at(6, 6), tests: drop2 }),
    "只有一次穩": run(good().slice(1)), "其中一次普通": run([S(at(2, 1), "LEG", { A1: "ok" }), ...good().slice(1)]), "最近一次不穩": run([good()[0], S(at(3, 1), "LEG", { A1: "unstable" }), good()[2]]),
    "超過 28 天": run([S(at(2, 1), "LEG", { A1: "stable" }), S(at(7, 1), "LEG", { A1: "stable" }), S(at(7, 3), "CORE", { K1: "ok" })], { week: 7, today: at(7, 6) }),
    "其中一次減量": run(mod(0, { choice: "reduced", status: "reduced" })), "其中一次簡單版": run([S(at(2, 1), "LEG", { A1: "stable" }, { easy: true }), ...good().slice(1)]),
    "沒記 RPE": run(mod(0, { rpe: "" })), "上次 RPE 超標": run(mod(0, { rpe: 7 })), "這週 RPE 超標": run(mod(2, { rpe: 6 })),
    "上次足底沒記": run(mod(0, { painBefore: "" })), "上次足底 3": run(mod(0, { painAfter: 3 })), "這週足底 3": run(mod(2, { painBefore: 3 })), "這週足底都沒記": run(good().map((s, i) => (i ? { ...s, painBefore: "" } : s))),
    "起床較痛": run(mod(2, { morningChange: "worse" })), "隔天恢復不好": run([...good(), S(at(2, 2), "", {}, { status: "rest", suggestion: "REST" })]),
    "這週只做一次": run(good().slice(0, 2)), "有警訊": run(mod(2, { warnings: "chest" })), "今天剛做完": run(good(), { today: at(3, 1) }),
    "這週有動作要降階": run([...good(), S(at(2, 4), "POWER", { B1: "unstable" }), S(at(3, 5), "POWER", { B1: "unstable" })]),
    "這週跳過": run([...good().slice(0, 1), S(at(2, 4), "LEG", { A1: "stable" }), S(at(3, 1), "LEG", { A1: "skip" }), good()[2]]),
    "測試週": run([S(at(4, 1), "LEG", { A1: "stable" }), S(at(5, 1), "LEG", { A1: "stable" }), S(at(5, 3), "CORE", { K1: "ok" })], { week: 5, today: at(5, 6) }),
    "測試兩項退步": run(good(), { tests: drop2 }),
    "別的計畫的紀錄": run(good().map((s, i) => (i ? s : { ...s, programId: "p1" }))),
  };
  const leak = Object.keys(bad).filter(k => bad[k].state === "Progress" || bad[k].items.some(i => i.state === "Progress")); // 整週、大項、動作都不能是進階
  check(`新制進階：${Object.keys(bad).length} 種情況各自都不會建議進階`, leak.length === 0, leak);
  check("新制進階：警訊→先休息、兩次不穩→降階並擋下整週", bad["有警訊"].state === "Rest" && bad["這週有動作要降階"].items.find(i => i.targetId === "B1").state === "Regress" && run(mod(2, { painBefore: 5 })).state === "Rest");
  const many = [S(at(2, 1), "LEG", { D2: "stable", A3: "stable", D3: "stable" }), S(at(3, 1), "LEG", { D2: "stable", A3: "stable", D3: "stable" }), good()[2]];
  const conf = (id, w) => ({ programId: "f1", weekIndex: w, scope: "exercise", targetId: id, state: "Progress" });
  check("新制進階：多個符合時只選一個、主項優先（換了主項跟著換）", prog(run(many)) === "D3" && prog(run(many, { mains: [{ programId: "f1", block: 1, category: "LEG", exerciseIds: "A3,A1" }] })) === "A3");
  check("新制進階：這週已確認過就不再選別的；確認後要重新累積 2 次", prog(run(many, { progressions: [conf("A3", 3)] })) === "A3" && prog(run(many, { progressions: [conf("B1", 3)] })) === "" && prog(run(good(), { progressions: [conf("A1", 2)] })) === "");
  check("新制進階：建議的格式後端都收（大項代號、動作代號、狀態）", base.items.every(i => ["template", "exercise"].includes(i.scope) && (i.scope === "exercise" ? /^[A-Za-z0-9_]{1,20}$/.test(i.targetId) : be.TRAINING_FLEX_CATEGORIES_[i.targetId]) && be.PROGRESSION_STATES.includes(i.state)));

  // 主項：任兩個都抽得滿
  const short = [];
  Object.keys(MENU).filter(c => MENU[c].mains.length).forEach(c => MENU[c].pool.forEach((a, i) => MENU[c].pool.slice(i + 1).forEach(b => ["normal", "reduced", "increased"].forEach(choice => [1, 3].forEach(pain => {
    if ((choice === "increased" && pain >= 3) || F.flexMainsProblem(c, [a, b])) return; // 畫面上不能存的組合
    const d = F.drawFlex({ category: c, choice, date: at(2, 0), pain, mains: [a, b], sessions: [] });
    if (d.items.length !== g("FLEX_RULES").count[choice] || (choice !== "reduced" && pain < 3 && d.items.filter(x => x.main).length !== 2)) short.push([c, a, b, choice, pain].join("/"));
  })))));
  check("換主項：畫面上能存的任 2 個都抽得滿，正常與增量時 2 個都在", short.length === 0, short.slice(0, 5));
  const rec = F.flexExerciseRecord([...good(), S(at(3, 5), "LEG", { A1: "skip" }), S(at(1, 0), "LEG", { A1: "stable" })], "f1", at(2, 0), at(3, 6));
  check("換主項：只算期間內做過的次數，沒做的不算", rec.A1.done === 2 && rec.A1.stable === 2 && rec.K1.ok === 1, rec);
}

console.log("訓練新制：後端存檔（記憶體試算表）");
{
  const keep = ["SpreadsheetApp", "todayStr_", "getSleepData", "getExerciseData", "getBloodPressureData", "markHabitProgress_", "clearDailyHabitLog_"].map(k => [k, be[k]]);
  const tables = {};
  const mk = () => { const g = []; return { g, getLastRow: () => g.length, getLastColumn: () => (g[0] || []).length, setFrozenRows() {}, deleteRow: n => { g.splice(n - 1, 1); }, getDataRange: () => ({ getValues: () => g.map(r => r.slice()) }),
    getRange: (r, c, nr = 1, nc = 1) => ({ getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => (g[r - 1 + i] || [])[c - 1 + j] ?? "")), setNumberFormat() { return this; },
      setValue(v) { g[r - 1][c - 1] = v; }, setValues(v) { v.forEach((row, i) => { g[r - 1 + i] = g[r - 1 + i] || []; row.forEach((x, j) => { g[r - 1 + i][c - 1 + j] = x; }); }); } }) }; };
  be.SpreadsheetApp = { getActiveSpreadsheet: () => ({ getSheetByName: n => tables[n] || null, insertSheet: n => (tables[n] = mk()) }) };
  be.getSleepData = be.getExerciseData = be.getBloodPressureData = () => [];
  const ticks = []; be.markHabitProgress_ = (id, d) => ticks.push("+" + d); be.clearDailyHabitLog_ = (id, d) => ticks.push("-" + d);
  const today = d => { be.todayStr_ = () => d; };
  const throws = (fn, text) => { try { fn(); return false; } catch (e) { return !text || String(e).includes(text); } };
  const rows = n => (tables[n] ? tables[n].g.length - 1 : 0);
  today("2027-01-31");
  check("後端新制：固定打球日、超過 52 週會擋；舊制仍是最多 26 週", throws(() => be.createTrainingProgram({ startDate: "2027-02-01", libraryVersion: "flex-2027.1", pickleDays: "2" })) && throws(() => be.createTrainingProgram({ startDate: "2027-02-01", libraryVersion: "flex-2027.1", weeks: 53 })) && throws(() => be.createTrainingProgram({ startDate: "2027-02-01", libraryVersion: "2026-12.5", weeks: 27 })));
  const id = be.createTrainingProgram({ startDate: "2027-02-01", libraryVersion: "flex-2027.1" }).programs[0].id;
  check("後端新制：開計畫預設 52 週", be.getTraining().programs[0].weeks === 52);
  const set = items => be.setTrainingPicks({ programId: id, items: JSON.stringify(items) });
  const D = (date, category, pickle) => ({ date, category, pickle });
  let t = set([D("2027-02-01", "LEG", false), D("2027-02-02", "", true), D("2027-02-03", "CORE", true), D("2027-02-04", "", false)]);
  check("後端新制：一次排一週，大項進 TrainingPicks、打球進 TrainingOverrides，空的那天不留列", t.picks.length === 2 && t.overrides.length === 2 && rows("TrainingPicks") === 2);
  set([D("2027-02-01", "LEG", false), D("2027-02-03", "CORE", true)]);
  check("後端新制：同樣的內容再送一次不會重複", rows("TrainingPicks") === 2 && rows("TrainingOverrides") === 2);
  t = set([D("2027-02-03", "POWER", false)]);
  check("後端新制：改大項是更新同一列、取消打球會刪掉", rows("TrainingPicks") === 2 && t.picks.find(k => k.date === "2027-02-03").category === "POWER" && !t.overrides.some(o => o.date === "2027-02-03"));
  const snap = () => JSON.stringify([tables.TrainingPicks.g, tables.TrainingOverrides.g]);
  const before = snap();
  check("後端新制：有一天不合格就整批不寫（重複、期間外、大項不對、日期不對、少帶大項或打球）", [[D("2027-02-05", "LEG"), D("2027-02-05", "CORE")], [D("2027-02-05", "LEG"), D("2027-01-30", "LEG")], [D("2027-02-05", "LEG"), D("2027-02-06", "A")], [D("2027-02-05", "LEG"), D("2027-02-31", "LEG")], [], [D("2027-02-05", "LEG"), null], [D("2027-02-05", "LEG"), { date: "2027-02-01" }], [D("2027-02-05", "LEG"), { date: "2027-02-01", category: "LEG" }], [D("2027-02-05", "LEG"), { date: "2027-02-01", pickle: true }], [D("2027-02-05", "LEG"), D("2027-02-01", "LEG", "壞")]].every(x => throws(() => set(x))) && snap() === before);
  check("後端新制：舊制的改期、打球設定不能用在新制", throws(() => be.setTrainingPickle({ programId: id, date: "2027-02-05", mode: "on" })) && throws(() => be.setTrainingMove({ programId: id, date: "2027-02-01", mode: "cancel" })));

  today("2027-02-01");
  const draw = (category, ids, choice = "normal") => JSON.stringify({ v: 1, category, choice, items: ids.map(x => ({ id: x, main: false })), swapped: [] });
  const saveDraw = (date, category, planJson) => be.saveTrainingDraw({ programId: id, date, category, planJson });
  t = saveDraw("2027-02-01", "LEG", draw("LEG", ["A1", "D3", "A3", "D1", "D5"]));
  check("後端新制：抽到的動作存在當天那一列", JSON.parse(t.picks.find(k => k.date === "2027-02-01").planJson).items.length === 5 && rows("TrainingPicks") === 2);
  const swapped = set([D("2027-02-01", "CORE", false)]).picks.find(k => k.date === "2027-02-01");
  check("後端新制：換大項後，之前抽的動作作廢", swapped.category === "CORE" && swapped.planJson === "" && set([D("2027-02-01", "LEG", false)]).picks.find(k => k.date === "2027-02-01").planJson === "");
  check("後端新制：抽選格式不對、重複、大項不符、還沒到、沒選的日子都擋", throws(() => saveDraw("2027-02-01", "LEG", draw("LEG", ["A1", "A1"]))) && throws(() => saveDraw("2027-02-01", "LEG", draw("LEG", ["<b>"]))) && throws(() => saveDraw("2027-02-01", "LEG", draw("LEG", ["A1"], "rest"))) && throws(() => saveDraw("2027-02-01", "LEG", draw("LEG", []))) && throws(() => saveDraw("2027-02-01", "CORE", draw("CORE", ["K1"])), "已經改了") && throws(() => saveDraw("2027-02-03", "POWER", draw("POWER", ["B1"])), "還沒到") && throws(() => saveDraw("2027-02-01", "LEG", "{壞")));
  const save = o => be.saveTrainingDay(Object.assign({ programId: id, date: "2027-02-01", kind: "home", templateId: "LEG", status: "completed", choice: "normal", minutes: 20, rpe: 5 }, o));
  check("後端新制：存一天——舊代號、舊選項、大項不符、沒排的日子、沒排打球卻記打球都擋", throws(() => save({ templateId: "A" })) && throws(() => save({ choice: "recovery" })) && throws(() => save({ templateId: "CORE" }), "已經改了") && throws(() => { today("2027-02-04"); save({ date: "2027-02-04" }); }, "還沒選") && throws(() => { today("2027-02-01"); save({ pickleJson: '{"minutes":60}' }); }, "沒有排打球") && rows("TrainingSessions") === 0);
  today("2027-02-01");
  check("後端新制：測試週不能存增量；版本字串前後有空白也照新制規則擋", throws(() => save({ choice: "increased", painBefore: 0 }), "測試週") && rows("TrainingSessions") === 0 && throws(() => be.createTrainingProgram({ startDate: "2028-06-01", libraryVersion: " flex-2027.1", pickleDays: "2" }), "固定打球日"));
  save({});
  const exRow = () => { const g = tables.ExerciseLog.g, h = g[0]; return g.slice(1).map(r => Object.fromEntries(h.map((k, i) => [k, r[i]]))); };
  check("後端新制：存一天，ExerciseLog 寫肌力與中文大項、習慣打卡", rows("TrainingSessions") === 1 && exRow().length === 1 && exRow()[0].type === "strength" && exRow()[0].note === "居家訓練 下肢穩定" && ticks.join() === "+2027-02-01");
  check("後端新制：已記錄的日子不能改大項、不能重抽，但可以再加打球", throws(() => set([D("2027-02-01", "CORE", false)]), "已經有紀錄") && throws(() => saveDraw("2027-02-01", "LEG", draw("LEG", ["A1"])), "不能重抽") && set([D("2027-02-01", "LEG", true)]).overrides.some(o => o.date === "2027-02-01"));
  save({ kind: "both", pickleJson: '{"minutes":60,"rpe":5}' });
  check("後端新制：居家與打球各寫一筆運動；記了打球就不能取消打球", exRow().length === 2 && throws(() => set([D("2027-02-01", "LEG", false)]), "不能取消打球"));
  today("2027-02-05");
  check("後端新制：過去的日子不能改掉或刪掉，沒排的可以補登，超過 7 天不行", throws(() => set([D("2027-02-03", "", false)]), "已經過了") && throws(() => set([D("2027-02-02", "", false)]), "已經過了") && set([D("2027-02-04", "CHASE", false)]).picks.length === 3 && throws(() => { today("2027-02-15"); set([D("2027-02-05", "CORE", false)]); }, "7 天內"));
  today("2027-02-05"); save({ date: "2027-02-04", templateId: "CHASE" });
  check("後端新制：追球算低衝擊", exRow().some(r => r.date === "2027-02-04" && r.type === "lowimpact" && r.note === "居家訓練 追球與腳步"));

  const M = (block, category, exerciseIds) => be.setTrainingMains({ programId: id, block, category, exerciseIds });
  M(1, "LEG", "A1,D1"); M(1, "LEG", "D1,A3");
  check("後端新制：主項同一段同大項只留一列；格式、重複、沒有主項的大項、過去的段都擋", rows("TrainingMains") === 1 && be.getTraining().mains[0].exerciseIds === "D1,A3" && throws(() => M(1, "LEG", "A1")) && throws(() => M(1, "LEG", "A1,A1")) && throws(() => M(1, "CARDIO", "R1,R2")) && throws(() => M(14, "LEG", "A1,D1")) && throws(() => { today("2027-03-02"); M(1, "LEG", "A1,D3"); }, "過去"));
  check("後端新制：跨身低接測試可以存；進階建議認得新大項、不認舊代號", be.saveTrainingTests({ programId: id, weekIndex: 1, date: "2027-02-02", items: '[{"testKey":"crossCatch","side":"","value":"12"}]' }).tests.length === 1 && be.confirmProgression({ programId: id, weekIndex: 2, items: '[{"scope":"template","targetId":"LEG","state":"Maintain"}]' }).progressions.length === 1 && throws(() => be.confirmProgression({ programId: id, weekIndex: 2, items: '[{"scope":"template","targetId":"A","state":"Maintain"}]' })));

  today("2027-02-09"); set([D("2027-02-09", "CORE", false)]);
  const inc = o => save(Object.assign({ date: "2027-02-09", templateId: "CORE", choice: "increased" }, o));
  check("後端新制：增量要填足底疼痛且小於 3 才存得進去", throws(() => inc({}), "先填") && throws(() => inc({ painBefore: 3 }), "3 以上") && inc({ painBefore: 2 }).sessions.find(s => s.date === "2027-02-09").choice === "increased");
  check("後端新制：已存的增量紀錄可以補正疼痛分數；原本不是增量的紀錄照樣擋", inc({ painBefore: 4 }).sessions.find(s => s.date === "2027-02-09").painBefore === 4 && rows("TrainingSessions") > 0 && inc({ painBefore: "" }) && inc({ choice: "normal", painBefore: 4 }) && throws(() => inc({ painBefore: 4 }), "3 以上") && inc({ painBefore: 2 }));
  const n0 = exRow().length; today("2027-02-09");
  check("後端新制：只排打球的日子不能存成居家訓練，記打球或略過可以", throws(() => save({ date: "2027-02-02", templateId: "" }), "沒有排居家") && throws(() => save({ date: "2027-02-02", templateId: "", kind: "pickleball", status: "pickleball" }), "沒有排居家") && exRow().length === n0
    && save({ date: "2027-02-02", templateId: "", kind: "pickleball", status: "pickleball", choice: "", minutes: "", pickleJson: '{"minutes":60,"rpe":5}' }) && exRow().length === n0 + 1);
  const home = be.getData(["training"]);
  check("後端新制：首頁資料只帶日期與大項，不帶抽到的動作", home.trainingPicks.length === 4 && home.trainingPicks.every(k => Object.keys(k).join() === "programId,date,category"));
  check("後端新制：桌布的今日訓練只在有排的日子出現", be.trainingActiveOn_("2027-02-03") && be.trainingActiveOn_("2027-02-02") && !be.trainingActiveOn_("2027-02-06"));
  be.endTrainingProgram(id, "completed");
  const past = be.getData(["training"]);
  check("後端新制：結束後變成舊的一期，仍帶版本與選過的大項（連續統計要用）；結束後不能再排", past.trainingPast[0].libraryVersion === "flex-2027.1" && past.trainingPicks.length === 4 && throws(() => set([D("2027-03-03", "LEG", false)]), "已經結束"));
  keep.forEach(([k, v]) => { be[k] = v; });
}

console.log("訓練：排程、評估、降量（前後端同一條規則）");
{
  const tl = loadFrontend(["training-library.js", "training-logic.js"]);
  const g = k => vm.runInContext(k, tl);
  const prog = { id: "p1", startDate: "2026-12-07", weeks: 8, pickleDays: "2,5", status: "active" };
  const days = tl.trainingProgramDates(prog).map(d => tl.trainingDay(prog, [], d));
  check("排程：12/07 開始 56 天，到 2027-01-31", days.length === 56 && days[55].date === "2027-01-31");
  check("排程：40 次居家（A–E 各 8）、16 次打球", days.filter(d => d.templateId).length === 40 && days.filter(d => d.pickle).length === 16
    && ["A", "B", "C", "D", "E"].every(t => days.filter(d => d.templateId === t).length === 8));
  check("排程：W1＝12/07–12/13，週一是 A；12/31→1/1 跨年週次正確", days[0].templateId === "A" && days[0].week === 1 && days[6].week === 1 && days[7].week === 2
    && tl.trainingDay(prog, [], "2026-12-31").week === 4 && tl.trainingDay(prog, [], "2027-01-01").week === 4 && tl.trainingDay(prog, [], "2027-01-01").pickle);
  check("排程：期間外是 null", tl.trainingDay(prog, [], "2026-12-06") === null && tl.trainingDay(prog, [], "2027-02-01") === null && tl.trainingDay(null, [], "2026-12-08") === null);
  const off = [{ programId: "p1", date: "2026-12-08", action: "pickleOff" }];
  const d8 = tl.trainingDay(prog, off, "2026-12-08");
  check("打球取消：12/08 變空白日（不出現今日訓練）", d8.pickle === false && d8.active === false && d8.pickleDefault === true);
  const on = [{ programId: "p1", date: "2026-12-09", action: "pickleOn" }];
  const d9 = tl.trainingDay(prog, on, "2026-12-09");
  check("加開打球：週三同時有 B 與打球、B 是選做", d9.templateId === "B" && d9.pickle && d9.homeOptional);
  check("別的計畫的例外不影響", tl.trainingDay(prog, [{ programId: "p2", date: "2026-12-08", action: "pickleOff" }], "2026-12-08").pickle === true);
  // 前後端同一條規則（整期每天 + 例外）
  const beDays = tl.trainingProgramDates(prog).map(d => be.trainingDay_(prog, off.concat(on), d));
  check("排程：後端 trainingDay_ 與前端 trainingDay 每天一致", tl.trainingProgramDates(prog).every((d, i) => {
    const f = tl.trainingDay(prog, off.concat(on), d), b = beDays[i];
    return f.week === b.week && f.templateId === b.templateId && f.pickle === b.pickle && f.active === b.active;
  }));
  check("後端：今日訓練只在有安排的日子出現", be.habitActiveToday_({ id: "training" }, true, false, false) === false && be.habitActiveToday_({ id: "training" }, true, false, true) === true && be.habitActiveToday_({ id: "x" }, true, false, false) === true);
  check("首頁標籤：打球日／居家（週次）", tl.trainingHabitLabel(tl.trainingDay(prog, [], "2026-12-08")) === "今日訓練・打球日" && tl.trainingHabitLabel(days[17]) === "今日訓練・C 反應協調（W3）");

  const dr = o => tl.decideReadiness(Object.assign({ warnings: [], pain: null, fatigue: "normal", poorSleep: false, morningChange: "same" }, o));
  check("評估：警訊＋其他條件 → STOP（原因全部列出）", dr({ warnings: ["chest"], pain: 6 }).decision === "STOP" && dr({ warnings: ["chest"], pain: 6 }).reasons.length === 2);
  check("評估：足底 2→NORMAL、3→REDUCED、4→REDUCED、5→REST", [[2, "NORMAL"], [3, "REDUCED"], [4, "REDUCED"], [5, "REST"]].every(([p, d]) => dr({ pain: p }).decision === d));
  check("評估：非常累→REST、有點累→REDUCED、睡不好→REDUCED、晨起較痛→REDUCED", dr({ fatigue: "exhausted" }).decision === "REST" && dr({ fatigue: "tired" }).decision === "REDUCED"
    && dr({ poorSleep: true }).decision === "REDUCED" && dr({ morningChange: "worse" }).decision === "REDUCED" && dr({ sleepQuality: 2 }).decision === "REDUCED" && dr({ sleepQuality: 3 }).decision === "NORMAL");
  check("評估：疼痛未記錄不是 0，也不觸發", dr({ pain: null }).decision === "NORMAL" && dr({ pain: "" }).decision === "NORMAL");
  check("安排打球日：計畫週日期、選的天跟現況的差異、肌力日同天打球與超過 2 天的提醒", (() => {
    const prog = { id: "p1", startDate: "2026-12-07", weeks: 8, pickleDays: "" };
    const wk = tl.pickleWeekDates(prog, "2026-12-13"); // 週日仍在 W1
    if (wk.length !== 7 || wk[0] !== "2026-12-07" || wk[6] !== "2026-12-13") return false;
    if (tl.pickleWeekDates(prog, "2026-12-06").length !== 0 || tl.pickleWeekDates(prog, "2027-02-01").length !== 0) return false;
    const none = tl.pickleWeekPlan(prog, [], wk, new Set());
    if (none.changes.length || none.warnings.length) return false;
    const ok = tl.pickleWeekPlan(prog, [], wk, new Set(["2026-12-08", "2026-12-11"])); // 二、五＝沒有居家菜單的日子之一與 A 無關：二無菜單、五無菜單
    if (ok.changes.length !== 2 || ok.warnings.length) return false;
    const heavy = tl.pickleWeekPlan(prog, [], wk, new Set(["2026-12-09"])); // 三＝B
    if (!heavy.warnings.some(w => w.includes("B") && w.includes("12/09"))) return false;
    const three = tl.pickleWeekPlan(prog, [], wk, new Set(["2026-12-08", "2026-12-10", "2026-12-11"]));
    if (!three.warnings.some(w => w.includes("3 天"))) return false;
    const on = [{ programId: "p1", date: "2026-12-08", action: "pickleOn" }]; // 已經設了二打球，再取消＝一筆變更
    const off = tl.pickleWeekPlan(prog, on, wk, new Set());
    return off.changes.length === 1 && off.changes[0].want === false;
  })());
  check("晨起較痛連續天數", tl.morningWorseStreak([{ date: "2026-12-08", morningChange: "worse" }, { date: "2026-12-09", morningChange: "worse" }, { date: "2026-12-10", morningChange: "worse" }, { date: "2026-12-07", morningChange: "same" }], "2026-12-10") === 3);

  const EX = g("EXERCISES");
  const rest = tl.buildDayPlan("A", "rest");
  check("降量：休息只留不用腳的動作", rest.items.every(i => EX[i.id].footLoad === "none"));
  const red = tl.buildDayPlan("D", "reduced");
  check("降量：側向動作拿掉、輪數 2→1、次數約減半", red.items.filter(i => i.removed).map(i => i.id).join() === "D2,D3" && red.rounds === 1
    && red.items.find(i => i.id === "D1").dose.reps === 3 && red.items.find(i => i.id === "D5").dose.reps === 6);
  check("降量：不改原定（原定仍是 20 分鐘、2 輪）", tl.planSeconds(tl.buildDayPlan("D", "normal")) === 1200 && tl.buildDayPlan("D", "normal").rounds === 2);
  check("改做恢復＝E 菜單", tl.buildDayPlan("B", "recovery").templateId === "E" && tl.planSeconds(tl.buildDayPlan("B", "recovery")) === 1200);
  check("每套原定都是 20 分鐘（含 C／E 分段）", ["A", "B", "C", "D", "E"].every(t => tl.planSeconds(tl.buildDayPlan(t, "normal")) === 1200));

  // 訓練：邊界情況
  const pa = tl.buildDayPlan("B", "normal"), pb = tl.buildDayPlan("B", "normal");
  check("菜單快照：劑量是複製的，不跟動作庫或別的快照共用", pa.items.filter(i => i.perRound).every(i => i.dose !== EX[i.id].dose && i.dose !== pb.items.find(x => x.id === i.id).dose)
    && (pb.items.find(i => i.id === "B1").dose.reps[0] = 99, EX.B1.dose.reps[0] === 8 && pa.items.find(i => i.id === "B1").dose.reps[0] === 8));
  const d8off = tl.trainingDay(prog, off, "2026-12-08"), dPk = tl.trainingDay(prog, [], "2026-12-08");
  check("空白日：只能選做 E 或休息，選休息不會被改成恢復", tl.dayChoiceOptions(d8off, "NORMAL").map(o => o[0]).join() === "recovery,rest"
    && tl.effectiveChoice(d8off, "rest") === "rest" && tl.effectiveChoice(d8off, "normal") === "recovery" && tl.effectiveChoice(days[0], "normal") === "normal");
  check("純打球日：可選照常打球／打輕一點／休息；STOP 只能停止", tl.dayChoiceOptions(dPk, "NORMAL").map(o => o[0]).join() === "normal,reduced,rest" && tl.dayChoiceOptions(dPk, "STOP").map(o => o[0]).join() === "stop");

  // 首頁：今日訓練習慣列只在有安排的日子出現
  const home = loadFrontend(["shared.js", "training-logic.js", "app.js"], "// ====== Boot ======", "2026-12-08T12:00:00");
  vm.runInContext(`state.trainingProgram = ${JSON.stringify(prog)}; state.trainingOverrides = ${JSON.stringify(off)};`, home);
  check("首頁：12/08 打球取消 → 今日訓練不出現；12/09 出現；計畫外不出現", !home.habitActiveOn({ id: "training", frequency: "daily" }, "2026-12-08")
    && home.habitActiveOn({ id: "training", frequency: "daily" }, "2026-12-09") && !home.habitActiveOn({ id: "training", frequency: "daily" }, "2027-02-01"));
}

console.log("訓練：開下一期後，連續統計要連以前各期一起算");
{
  const p1 = { id: "p1", startDate: "2026-12-07", weeks: 8, pickleDays: "", status: "completed" };
  const p2 = { id: "p2", startDate: "2027-01-11", weeks: 8, pickleDays: "", status: "active" };
  // 第一期做了兩週（一三四六日，共 10 次）後提早結束；第二期第一週做了週一、漏週三、做週四，今天週五
  const w1 = ["2026-12-07", "2026-12-09", "2026-12-10", "2026-12-12", "2026-12-13", "2026-12-14", "2026-12-16", "2026-12-17", "2026-12-19", "2026-12-20"];
  const sessions = [...w1].reverse().map(date => ({ programId: "p1", date, status: "completed" }));
  const realRows = be.trainingRows_;
  const reads = [];
  let programs = [p1, p2];
  be.trainingRows_ = name => { reads.push(name); return name === "TrainingPrograms" ? programs : name === "TrainingSessions" ? sessions : [{ programId: "p1", date: "x" }, { programId: "p2", date: "x" }, { programId: "gone", date: "x" }]; };
  const data = JSON.parse(JSON.stringify(be.getData(["training"])));
  check("後端 getData：帶舊的一期（到最後一筆紀錄）與兩期的例外", data.trainingProgram.id === "p2" && data.trainingPast.length === 1 && data.trainingPast[0].lastDate === "2026-12-20" && data.trainingOverrides.map(o => o.programId).join() === "p1,p2", data);
  programs = [p2]; reads.length = 0;
  const only = be.getData(["training"]);
  check("後端 getData：沒有舊的一期時不讀 TrainingSessions", only.trainingPast.length === 0 && !reads.includes("TrainingSessions") && only.trainingOverrides.length === 1);
  check("後端：完全沒紀錄的舊一期不帶", be.pastTrainingPrograms_([p1], []).length === 0);
  be.trainingRows_ = realRows;

  const T = { id: "training", frequency: "daily", target: 1 };
  const load = (today, done, d) => {
    const h = loadFrontend(["shared.js", "training-logic.js", "app.js"], "// ====== Boot ======", today + "T12:00:00");
    vm.runInContext(`applyData(${JSON.stringify({ ...d, trainingOverrides: [], habitLogs: done.map(k => ({ habitId: "training", periodKey: k, count: 1 })) })});`, h);
    return h;
  };
  const h = load("2027-01-15", [...w1, "2027-01-11", "2027-01-14"], data);
  check("歷史最長：第一期 10 次接第二期第一次＝11，漏一天後目前連續 1", h.computeHabitStats(T).longest === 11 && h.computeStreak(T) === 1, [h.computeHabitStats(T), h.computeStreak(T)]);
  const gap = load("2027-01-15", [...w1.filter(d => d !== "2026-12-16"), "2027-01-11", "2027-01-14"], data);
  check("歷史最長：第一期中間漏做仍然會斷（6 次）", gap.computeHabitStats(T).longest === 6, gap.computeHabitStats(T));
  check("畫面：舊的一期的日子不會讓今日訓練習慣列出現", !h.habitActiveOn(T, "2026-12-14") && h.habitActiveOn(T, "2026-12-14", true) && !h.habitActiveOn(T, "2026-12-21", true));
  const oldBe = load("2027-01-15", ["2027-01-11"], { trainingProgram: p2 });
  check("後端還沒部署新版（沒有 trainingPast）時不會壞", oldBe.computeHabitStats(T).longest === 1);
}

console.log("訓練：review 修正（首頁防呆、後端讀取不建分頁、測試驗證）");
{
  const noLogic = loadFrontend(["shared.js", "app.js"], "// ====== Boot ======");
  let ok = true;
  try { ok = noLogic.habitActiveOn({ id: "h1", frequency: "daily" }, "2026-12-08") === true && noLogic.habitActiveOn({ id: "training", frequency: "daily" }, "2026-12-08") === false; } catch (e) { ok = false; }
  check("首頁：training-logic.js 沒載入時一般習慣照常、今日訓練不出現（不丟錯）", ok);

  let inserted = 0;
  const realSS = be.SpreadsheetApp;
  be.SpreadsheetApp = { getActiveSpreadsheet: () => ({ getSheetByName: () => null, insertSheet: () => { inserted++; } }) };
  check("後端：讀取路徑沒有 Training 分頁時當成沒資料、不建分頁", be.activeTrainingProgram_() === null && be.trainingRows_("TrainingSessions").length === 0 && be.trainingActiveOn_("2026-12-08") === false && inserted === 0);
  be.SpreadsheetApp = realSS;

  const realRows = be.trainingRows_, realTests = be.trainingTestsSheet_;
  let touched = 0;
  be.trainingRows_ = name => name === "TrainingPrograms" ? [{ id: "p1", startDate: "2026-12-07", weeks: 8, pickleDays: "2,5", status: "active" }] : [];
  be.trainingTestsSheet_ = () => { touched++; throw new Error("不該碰到分頁"); };
  const item = v => JSON.stringify(v);
  check("成果測試：日期不在這一期 → 丟錯、沒碰分頁", throws(() => be.saveTrainingTests({ programId: "p1", weekIndex: 1, date: "2026-12-01", items: item([{ testKey: "chairStand", side: "", value: "12" }]) })) && touched === 0);
  check("成果測試：同一請求重複項目 → 丟錯、沒碰分頁", throws(() => be.saveTrainingTests({ programId: "p1", weekIndex: 1, date: "2026-12-08", items: item([{ testKey: "chairStand", side: "", value: "12" }, { testKey: "chairStand", side: "", value: "13" }]) })) && touched === 0);
  be.trainingRows_ = realRows; be.trainingTestsSheet_ = realTests;
  check("ExerciseLog：只認得訓練頁寫的列（手動記的同類型不會被當成訓練列刪掉）", be.isTrainingExerciseRow_("strength", "居家訓練 A") && be.isTrainingExerciseRow_("lowimpact", "居家訓練 E") && be.isTrainingExerciseRow_("pickleball", "訓練頁記錄")
    && !be.isTrainingExerciseRow_("pickleball", "") && !be.isTrainingExerciseRow_("lowimpact", "散步") && !be.isTrainingExerciseRow_("walk", "居家訓練"));
}

console.log("訓練 P2：改期／取消、逐步模式");
{
  const tl = loadFrontend(["training-library.js", "training-logic.js"]);
  const prog = { id: "p1", startDate: "2026-12-07", weeks: 8, pickleDays: "2,5", status: "active" };
  const mv = [{ programId: "p1", date: "2026-12-07", action: "move", newDate: "2026-12-08" }, { programId: "p1", date: "2026-12-09", action: "cancel" }];
  const d7 = tl.trainingDay(prog, mv, "2026-12-07"), d8 = tl.trainingDay(prog, mv, "2026-12-08"), d9 = tl.trainingDay(prog, mv, "2026-12-09");
  check("改期：12/07 的 A 改到 12/08 → 原日空白、新日有 A（不是選做）", d7.templateId === "" && d7.movedTo === "2026-12-08" && !d7.active && d8.templateId === "A" && d8.movedFrom === "2026-12-07" && d8.pickle && !d8.homeOptional);
  check("取消：12/09 的 B 取消 → 空白、不出現今日訓練", d9.templateId === "" && d9.cancelled && !d9.active);
  const all = tl.trainingProgramDates(prog).map(d => tl.trainingDay(prog, mv, d));
  check("改期不改總數、取消少一次：居家 39 次", all.filter(d => d.templateId).length === 39);
  check("改期候選：今天以後、這期內、沒有居家菜單（打球日）；自己這一筆的例外不算", (() => {
    const c = tl.moveCandidates(prog, mv, "2026-12-07", "2026-12-07");
    return c.includes("2026-12-08") && c.includes("2026-12-11") && !c.includes("2026-12-10") && !c.includes("2026-12-07") && c.includes("2026-12-09") === true;
  })());
  check("後端 trainingDay_ 與前端（含改期／取消）每天一致", tl.trainingProgramDates(prog).every(d => {
    const f = tl.trainingDay(prog, mv, d), b = be.trainingDay_(prog, mv, d);
    return f.templateId === b.templateId && f.active === b.active && f.pickle === b.pickle && (f.movedFrom || "") === (b.movedFrom || "");
  }));
  check("改到同一天的兩筆：先到的那筆有效，後面的不覆蓋", (() => {
    const two = [{ programId: "p1", date: "2026-12-07", action: "move", newDate: "2026-12-08" }, { programId: "p1", date: "2026-12-10", action: "move", newDate: "2026-12-08" }];
    return tl.trainingDay(prog, two, "2026-12-08").templateId === "A" && be.trainingDay_(prog, two, "2026-12-08").templateId === "A";
  })());

  const ok = ["A", "B", "C", "D", "E"].every(t => ["normal", "reduced", "recovery"].every(ch => { const p = tl.buildDayPlan(t, ch); return tl.playerStepsSeconds(tl.buildPlayerSteps(p)) === tl.planSeconds(p); }));
  check("逐步模式：每套菜單（原定、降量、恢復）步驟秒數加總＝菜單時間", ok);
  const a3 = tl.buildPlayerSteps(tl.buildDayPlan("A", "normal")).find(s => s.id === "A3");
  check("逐步模式：分左右的時間型動作＝右 20、換邊 5、左 20、休息 45", a3.phases.map(p => p.kind + p.seconds).join() === "work20,switch5,work20,rest45");
  const steps = tl.buildPlayerSteps(tl.buildDayPlan("B", "reduced"));
  check("逐步模式：降量 1 輪、拿掉的動作不出現；暖身在前、緩和在後", steps.filter(s => s.part === "main").length === 5 && steps[0].part === "warmup" && steps[steps.length - 1].part === "cooldown"
    && tl.buildPlayerSteps(tl.buildDayPlan("D", "reduced")).every(s => !["D2", "D3"].includes(s.id)));
  const c1 = tl.buildPlayerSteps(tl.buildDayPlan("C", "normal")).find(s => s.id === "C1");
  check("逐步模式：C 分段練 30 休 30 交替", c1.phases.length === 6 && c1.phases[0].kind === "work" && c1.phases[1].kind === "rest");
  check("逐步模式結果摘要：穩／普通／不穩數量與跳過", tl.summarizeActual({ items: { A1: { quality: "stable" }, A2: { quality: "stable" }, A3: { quality: "unstable" }, A4: { skipped: true } } }) === "穩 2・不穩 1・跳過 A4" && tl.summarizeActual(null) === "");

  // 後端 setTrainingMove：驗證不過不碰分頁
  const realRows = be.trainingRows_, realOv = be.trainingOverridesSheet_, realToday = be.todayStr_;
  let touched = 0;
  be.todayStr_ = () => "2026-12-07";
  be.trainingRows_ = name => name === "TrainingPrograms" ? [prog] : name === "TrainingSessions" ? [{ programId: "p1", date: "2026-12-10", status: "completed" }] : [];
  be.trainingOverridesSheet_ = () => { touched++; throw new Error("不該碰到分頁"); };
  check("改期驗證：改到有菜單的日子／過去／這期外、改已有紀錄的日子 → 丟錯且沒碰分頁",
    throws(() => be.setTrainingMove({ programId: "p1", date: "2026-12-07", mode: "move", newDate: "2026-12-09" }))
    && throws(() => be.setTrainingMove({ programId: "p1", date: "2026-12-07", mode: "move", newDate: "2026-12-06" }))
    && throws(() => be.setTrainingMove({ programId: "p1", date: "2026-12-07", mode: "move", newDate: "2027-03-01" }))
    && throws(() => be.setTrainingMove({ programId: "p1", date: "2026-12-10", mode: "cancel" }))
    && throws(() => be.setTrainingMove({ programId: "p1", date: "2026-12-08", mode: "cancel" })) && touched === 0);
  be.trainingRows_ = realRows; be.trainingOverridesSheet_ = realOv; be.todayStr_ = realToday;
}

console.log("訓練 P3：儀表板統計、成果比較、InBody 四肢分段");
{
  const ts = loadFrontend(["shared.js", "training-library.js", "training-logic.js", "training-stats.js"], "// ====== Auth flow");
  const P = new Proxy(ts, { get: (c, k) => (k in c ? c[k] : vm.runInContext(String(k), c)) });
  const prog = { id: "p1", startDate: "2026-12-07", weeks: 8, pickleDays: "2,5", status: "active" };
  // 合成資料（不是任何人的真實數值）
  const sessions = [
    { programId: "p1", date: "2026-12-07", status: "completed", templateId: "A", minutes: 20, rpe: 3, painMorning: 1, painBefore: 2, painAfter: "" },
    { programId: "p1", date: "2026-12-08", status: "pickleball", templateId: "", minutes: "", rpe: "", pickleJson: JSON.stringify({ minutes: 120, rpe: 6 }), painMorning: "", painBefore: "", painAfter: 3 },
    { programId: "p1", date: "2026-12-09", status: "completed", templateId: "B", minutes: 25, rpe: 6, painMorning: 2, painBefore: 2, painAfter: 2 },
    { programId: "p1", date: "2026-12-10", status: "rest", templateId: "C", minutes: "", rpe: "" },
    { programId: "p1", date: "2026-12-11", status: "skipped", templateId: "", minutes: 99, rpe: 9 },
    { programId: "p1", date: "2026-12-14", status: "reduced", templateId: "A", minutes: 12, rpe: "", painMorning: 0 },
    { programId: "p2", date: "2026-12-14", status: "completed", templateId: "A", minutes: 500, rpe: 10 },
    { programId: "p1", date: "2027-03-01", status: "completed", templateId: "A", minutes: 500, rpe: 10 },
  ];
  const ws = P.trainingWeekStats(prog, sessions);
  check("每週分鐘：居家只算完成類、打球另計、略過／別的計畫／期間外不算；沒紀錄的週 recorded=0", ws.length === 8 && ws[0].home === 45 && ws[0].pickle === 120 && ws[0].recorded === 4 && ws[1].home === 12 && ws[1].pickle === 0 && ws[2].recorded === 0, ws.slice(0, 3));
  const pts = P.trainingRpePoints(prog, sessions);
  check("RPE 點：居家與打球分開；空白 RPE 不畫（不是 0）；略過不算；W2 以前的 B 日 RPE 6 > 上限 4 → over", pts.length === 3 && pts.filter(p => p.kind === "home").length === 2 && pts.filter(p => p.kind === "pickle").length === 1
    && pts.find(p => p.date === "2026-12-09" && p.kind === "home").over === true && pts.find(p => p.date === "2026-12-07").over === false && !pts.some(p => p.date === "2026-12-14"), pts);
  const pain = P.trainingPainSeries(prog, sessions);
  check("疼痛：空白＝null（不是 0）；0 是真的 0；沒有紀錄的日子全是 null", pain.length === 56 && pain[0].morning === 1 && pain[0].after === null && pain[7].morning === 0 && pain[1].morning === null && pain[1].after === 3 && pain[20].before === null);
  const segs = P.trSegments([1, 2, null, 3, null, null, 4, 5]);
  check("疼痛折線：缺值處斷開（不連過去）", segs.length === 3 && segs[0].length === 2 && segs[1].length === 1 && segs[2].length === 2 && segs[2][0].i === 6);
  const painChart = P.trainingPainChart(prog, pain), rpeChart = P.trainingRpeChart(prog, pts), minChart = P.trainingMinutesChart(ws);
  check("圖：都是 SVG、有替代文字、沒有外部資源；RPE 圖有居家（圓）與打球（菱形）兩種形狀、超標有外圈；疼痛圖三條線形狀不同", [painChart.svg, rpeChart.svg, minChart.svg].every(x => x.startsWith("<svg") && /aria-label="[^"]+"/.test(x) && !/https?:|<image/.test(x.replace('xmlns="http://www.w3.org/2000/svg"', "")))
    && /<circle[^>]+fill="var\(--series-systolic\)"/.test(rpeChart.svg) && rpeChart.svg.includes("<polygon") && rpeChart.over === 1 && rpeChart.svg.includes('stroke="var(--danger)"')
    && /<rect[^>]+width="7.2"/.test(painChart.svg) && painChart.svg.includes("<polygon") && painChart.legend.includes("stroke-dasharray=\"6 3\"") && painChart.counts.morning === 3 && painChart.counts.after === 2, painChart.counts);
  check("每週分鐘圖：沒紀錄的週標「—」", (minChart.svg.match(/>—</g) || []).length === 6);

  const dist = P.trainingCategorySeconds(), T = P.WORKOUT_TEMPLATES;
  check("菜單時間分布：每套菜單各類別秒數加總＝菜單時間（planSeconds＝1200）、每週合計＝5 套相加", Object.keys(T).every(id => Object.values(dist.byTemplate[id]).reduce((a, b) => a + b, 0) === P.planSeconds(P.buildDayPlan(id, "normal"))) && Object.values(dist.weekly).reduce((a, b) => a + b, 0) === 6000, dist.weekly);
  check("菜單時間分布：類別都是 TRAINING_CATEGORIES 裡的；圖與清單的文字有類別名稱和分鐘（不靠顏色）、不出現 35/25/20/15/5 設計權重", Object.keys(dist.weekly).every(k => k in P.TRAINING_CATEGORIES) && (c => c.list.includes("下肢肌力與穩定") && c.list.includes("分鐘／週") && !/35|設計權重/.test(c.list))(P.trainingCategoryChart(dist)));

  // 成果比較：缺值不畫、不算進步；條件不同要標示
  const cond = o => JSON.stringify(o);
  const tests = [
    { programId: "p1", weekIndex: 1, testKey: "chairStand", side: "", value: 12, conditionsJson: cond({ shoes: "A", chair: "45" }) },
    { programId: "p1", weekIndex: 8, testKey: "chairStand", side: "", value: 15, conditionsJson: cond({ shoes: "B", chair: "45" }) },
    { programId: "p1", weekIndex: 1, testKey: "singleLeg", side: "L", value: 10, conditionsJson: cond({ support: "finger" }) },
    { programId: "p1", weekIndex: 1, testKey: "singleLeg", side: "R", value: 14, conditionsJson: cond({ support: "finger" }) },
    { programId: "p1", weekIndex: 4, testKey: "singleLeg", side: "L", value: 18, conditionsJson: cond({}) },
    { programId: "p1", weekIndex: 4, testKey: "wallCatch", side: "", value: "", conditionsJson: "" },
    { programId: "p1", weekIndex: 4, testKey: "twoBall", side: "", value: 9, conditionsJson: "" },
    { programId: "p2", weekIndex: 1, testKey: "lateralStick", side: "", value: 7, conditionsJson: "" },
  ];
  const cmp = P.trainingTestComparison(tests, "p1", [1, 4, 8]);
  const by = k => cmp.find(c => c.key === k);
  check("成果比較：W1 與 W8 都有值才有變化（+3）；鞋子不同要標示、椅高相同不標", by("chairStand").series[0].diff === 3 && by("chairStand").series[0].toWeek === 8 && by("chairStand").differs.join() === "鞋子", by("chairStand"));
  check("成果比較：單腳站左右分開；右腳只有 W1 → 變化 null（缺值不算進步）、左腳 W1→W4 +8；沒填的 W8 是 null 不是 0", by("singleLeg").series.length === 2 && by("singleLeg").series[1].diff === null && by("singleLeg").series[0].diff === 8 && by("singleLeg").series[0].toWeek === 4 && by("singleLeg").series[0].values[2] === null);
  check("成果比較：支撐條件有的週沒記 → 標「沒記」不是「不同」；空白值（wallCatch）= null；W1 缺值的項目沒有變化；別的計畫不混進來", by("singleLeg").missing.join() === "單腳站支撐" && by("singleLeg").differs.length === 0 && by("wallCatch").series[0].values.every(v => v === null) && by("twoBall").series[0].diff === null && by("lateralStick").series[0].values.every(v => v === null));
  const figs = P.trainingTestCharts(cmp, [1, 4, 8]);
  check("成果比較圖：每項一張；沒測的週標「—」；條件不同有文字警示；單腳站有左腳／右腳文字", (figs.match(/<figure/g) || []).length === 5 && figs.includes("測量條件不同（鞋子）") && figs.includes("左腳") && figs.includes("右腳") && /W1 沒測|W8 沒測/.test(figs) && figs.includes(">—<"));

  // 四肢分段
  const row = { date: "2026-12-14", muscleArmL: 3.0, muscleArmR: 3.3, muscleTrunk: 24, muscleLegL: 9, muscleLegR: 9, refArmL: 95, refArmR: "", fatArmL: 1.5, fatArmR: 1.5, fatTrunk: 10, fatLegL: 3, fatLegR: 4 };
  const sg = P.inbodySegments(row);
  check("分段：空白＝null（不是 0）、有值轉數字", sg.muscle.ArmL === 3 && sg.ref.ArmR === null && sg.ref.Trunk === null && sg.fat.LegR === 4);
  check("分段：沒有任何分段數值的紀錄（舊資料、只有體重）不算有分段；列表只取有分段的、新的在前", !P.hasInbodySegments({ date: "2026-11-01", weight: 110 }) && !P.hasInbodySegments(null) && P.hasInbodySegments(row)
    && P.inbodySegmentRows([{ date: "2026-12-01", weight: 1 }, row, { date: "2026-12-20", fatLegL: 2 }]).map(r => r.date).join() === "2026-12-20,2026-12-14");
  const sym = P.segmentSymmetry(3, 3.3);
  check("左右比較：差距與百分比；缺一邊不比較", sym.diff === -0.3 && sym.pct === 9.1 && P.segmentSymmetry(3, null) === null && P.segmentSymmetry(0, 0).pct === 0, sym);
  const sh = P.segmentFatShares(sg.fat);
  check("分區脂肪：五區加總與比例（加總 20）；缺任何一區就不算比例", sh.sum === 20 && Math.abs(sh.shares.reduce((a, b) => a + b, 0) - 1) < 1e-9 && P.segmentFatShares(Object.assign({}, sg.fat, { LegL: null })) === null);
  const bf = P.bodyFigureSvg(sg), bp = P.bodyPairsSvg(sg), br = P.bodyRefSvg(sg), bfat = P.bodyFatSvg(sg);
  check("身體圖：全是 SVG、有替代文字、數值寫在圖上（不只靠顏色）；沒填的區塊標「—」或「未填」；五區沒填滿不畫環", [bf, bp.svg, br, bfat.bars, bfat.donut].every(x => x.startsWith("<svg") && /aria-label="[^"]+"/.test(x)) && bf.includes("3 kg") && bf.includes("參考 95%") && br.includes("未填")
    && bp.text[0].includes("右邊多 0.3 kg") && bfat.complete && !P.bodyFatSvg(Object.assign({}, sg, { fat: Object.assign({}, sg.fat, { Trunk: null }) })).complete);

  // 後端：分段欄位另立，沒補表頭時一般記體重照常成功
  const hdrBase = ["id", "date", "weight", "height", "bmi", "bodyFat", "fatMass", "skeletalMuscle", "muscleMass", "bodyWater", "protein", "bmr", "visceralFat", "bodyAge", "whr", "createdAt"];
  check("後端分段欄位：15 個、名稱與前端一致；INBODY_FIELDS 不含它們", be.INBODY_SEGMENT_FIELDS.length === 15 && be.INBODY_SEGMENT_FIELDS.join() === P.INBODY_SEGMENT_KEYS.join() && !be.INBODY_SEGMENT_FIELDS.some(f => be.INBODY_FIELDS.includes(f)));
  check("後端：沒填分段 → 只檢查基本欄位；填了（含無效文字）才加上 15 欄", be.inbodyFieldsFor_({ date: "d", weight: 1 }).length === be.INBODY_FIELDS.length && be.inbodyFieldsFor_({ weight: 1, muscleArmL: "" }).length === be.INBODY_FIELDS.length
    && be.inbodyFieldsFor_({ weight: 1, fatLegR: 1.5 }).length === be.INBODY_FIELDS.length + 15 && be.inbodyFieldsFor_({ weight: 1, refTrunk: "abc" }).length === be.INBODY_FIELDS.length + 15);
  const mkSheet = (headers, rows) => ({
    getLastColumn: () => headers.length, getLastRow: () => rows.length + 1,
    getDataRange: () => ({ getValues: () => [headers.slice()].concat(rows.map(r => r.slice())) }),
    getRange: (r, c, nr, nc) => ({ getValues: () => [headers.slice(0, nc || headers.length)], setNumberFormat() {}, setValues: v => { if (r - 2 < rows.length && r > 1) rows[r - 2] = v[0]; else rows.push(v[0]); }, setValue() {} }),
  });
  const realGet2 = be.getSheet, realMark = be.markHabitProgress_, realGid = be.getInBodyData;
  const writes = []; be.markHabitProgress_ = () => {}; be.getInBodyData = () => "ok";
  let rows = [], hdr = hdrBase.slice();
  be.getSheet = n => { if (n !== "InBody") throw new Error("unexpected sheet " + n); const sh = mkSheet(hdr, rows); const gr = sh.getRange; sh.getRange = (...a) => { const o = gr(...a); const sv = o.setValues; o.setValues = v => { writes.push(v[0]); sv(v); }; return o; }; return sh; };
  let r1 = null; try { r1 = be.addInBodyReading({ date: "2026-12-14", weight: 108.5, height: 175 }); } catch (e) { r1 = e.message; }
  check("後端：InBody 沒補分段表頭時，記體重（addInBodyReading 沒填分段）照常成功", r1 === "ok" && rows.length === 1, r1);
  let r2 = null; try { r2 = be.upsertHealthRow_("InBody", be.INBODY_FIELDS, { date: "2026-12-15", weight: 108 }); } catch (e) { r2 = e.message; }
  check("後端：今日健康記體重走的 upsertHealthRow_(INBODY_FIELDS) 沒補表頭照常成功（新增一列）", r2 === true && rows.length === 2, r2);
  check("後端：addDailyHealth 寫體重的路徑不碰分段欄位", !/SEGMENT/.test((() => { const t = read("apps-script/Code.gs"); const i = t.indexOf("function addDailyHealth("); return t.slice(i, t.indexOf("\n}\n", i)); })()));
  const before = rows.length, wBefore = writes.length;
  let r3 = null; try { r3 = be.addInBodyReading({ date: "2026-12-16", weight: 108, muscleArmL: 3.1 }); } catch (e) { r3 = e.message; }
  check("後端：填了分段但沒補 15 個表頭 → 丟錯（點名缺哪欄）、沒寫入任何列", typeof r3 === "string" && r3.includes("muscleArmL") && rows.length === before && writes.length === wBefore, r3);
  hdr = hdrBase.concat(be.INBODY_SEGMENT_FIELDS);
  rows = rows.map(r => r.concat(be.INBODY_SEGMENT_FIELDS.map(() => "")));
  let r4 = null; try { r4 = be.addInBodyReading({ date: "2026-12-16", weight: 108, muscleArmL: 3.1, refLegR: "96", fatTrunk: "" }); } catch (e) { r4 = e.message; }
  const newRow = rows[rows.length - 1];
  check("後端：補了表頭後分段照存（沒填的欄位留空白、不是 0）", r4 === "ok" && newRow[hdr.indexOf("muscleArmL")] === 3.1 && newRow[hdr.indexOf("refLegR")] === 96 && newRow[hdr.indexOf("fatTrunk")] === "" && newRow[hdr.indexOf("muscleArmR")] === "", newRow);
  const bad = [{ muscleArmL: "abc" }, { refTrunk: "-5" }, { fatLegL: "1,0" }].map(o => { const n = rows.length; let ok = false; try { be.addInBodyReading(Object.assign({ date: "2026-12-17", weight: 108 }, o)); } catch (e) { ok = true; } return ok && rows.length === n; });
  check("後端：分段數值無效（文字、負數、錯誤千分位）→ 丟錯且不寫入", bad.every(Boolean), bad);
  be.getSheet = realGet2; be.markHabitProgress_ = realMark; be.getInBodyData = realGid;

  // 頁面
  const html = read("training.html");
  check("訓練頁：身體分頁、儀表板、成果比較圖的容器與固定三條注意事項都在；training-stats.js 有載入", ["trDashCard", "trTestCharts", "trBodyCard", 'data-tab="body"'].every(x => html.includes(x)) && html.includes("training-stats.js")
    && ["不等於肌肉占體重的百分比", "不等於正式的全身脂肪量", "肌肉量不能代表肌力，也不是醫療判斷"].every(x => html.includes(x)));
  check("訓練頁不顯示 35/25/20/15/5 設計權重", !/35\s*[\/／]\s*25/.test(html + read("training.js") + read("training-stats.js")));
}

console.log("訓練 P4：反應工具、進階建議、開下一期");
{
  const f4 = loadFrontend(["shared.js", "training-library.js", "training-logic.js", "training-stats.js", "training-progress.js"], "// ====== Auth flow");
  const F = new Proxy(f4, { get: (c, k) => (k in c ? c[k] : vm.runInContext(String(k), c)) });
  // ---- 反應測試統計（合成數字）----
  const st = F.reactionStats([300, 200, 400, 250], 2);
  check("反應統計：平均（四捨五入）、最快、中位數（偶數個取中間兩個平均）、提前點擊次數", st.n === 4 && st.avgMs === 288 && st.bestMs === 200 && st.medianMs === 275 && st.falseStarts === 2, st);
  check("反應統計：奇數個取中間值", F.reactionStats([310, 200, 500], 0).medianMs === 310);
  check("反應統計：無效值（0、負數、NaN、null）不算，全沒有 → null", F.reactionStats([0, -5, NaN, null, 250], 0).n === 1 && F.reactionStats([], 3) === null && F.reactionStats([0, null], 1) === null);
  check("反應統計：提前點擊只計次，不進平均（times 裡沒有它）", F.reactionStats([300, 300], 5).avgMs === 300 && F.reactionStats([300, 300], 5).falseStarts === 5);
  check("後端與前端的簡單反應統計算法一致", (() => { const t = [312, 205, 411, 250, 299, 380, 221, 260, 330, 275]; const b = be.reactionStatsFromTimes_(t, 1), a = F.reactionStats(t, 1); return b.avgMs === a.avgMs && b.bestMs === a.bestMs && b.medianMs === a.medianMs && b.falseStarts === 1; })());
  check("等待時間 1.5–4 秒（邊界）", F.reactionWaitMs(() => 0) === 1500 && F.reactionWaitMs(() => 0.9999999) <= 4000 && F.reactionWaitMs(() => 0.9999999) >= 3999);
  check("四方向三種難度的間隔與後端一致（入門 2.5–4、進階 1.5–2.5、快速 0.9–1.6）", Object.keys(F.REACTION_CHOICE_LEVELS).every(k => F.REACTION_CHOICE_LEVELS[k].min === be.REACTION_CHOICE_MODES[k][0] && F.REACTION_CHOICE_LEVELS[k].max === be.REACTION_CHOICE_MODES[k][1])
    && F.REACTION_CHOICE_LEVELS.easy.min === 2.5 && F.REACTION_CHOICE_LEVELS.easy.max === 4 && F.REACTION_CHOICE_LEVELS.mid.min === 1.5 && F.REACTION_CHOICE_LEVELS.fast.max === 1.6 && F.REACTION_CHOICE_SECONDS === 30);
  let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const okSched = Object.keys(F.REACTION_CHOICE_LEVELS).every(k => {
    const lv = F.REACTION_CHOICE_LEVELS[k];
    for (let run = 0; run < 50; run++) {
      const s = F.choiceSchedule(k, 30, rnd);
      if (!s.length || s[0].atMs !== 0 || s.some(x => x.atMs >= 30000 || x.pos < 0 || x.pos > 3)) return false;
      for (let i = 1; i < s.length; i++) { const d = s[i].atMs - s[i - 1].atMs; if (d < lv.min * 1000 - 2 || d > lv.max * 1000 + 2 || s[i].pos === s[i - 1].pos) return false; }
    }
    return true;
  });
  check("四方向排程：第一個指令在 0 秒、都在 30 秒內、間隔落在該難度範圍、位置不連續重複", okSched);
  check("四方向排程：難度越快指令數越多；未知難度回傳空", F.choiceSchedule("fast", 30, () => 0.5).length > F.choiceSchedule("mid", 30, () => 0.5).length && F.choiceSchedule("mid", 30, () => 0.5).length > F.choiceSchedule("easy", 30, () => 0.5).length && F.choiceSchedule("nope", 30).length === 0);
  check("成功率：沒填成功失誤＝null（不是 0）；0＋0＝null", F.reactionRate({ success: "", miss: "" }) === null && F.reactionRate({ success: 0, miss: 0 }) === null && F.reactionRate({ success: 8, miss: 2 }) === 80);
  check("歷史：依日期由舊到新、只取該工具、statsJson 展開", (() => { const h = F.reactionHistory([{ tool: "simple", date: "2026-12-10", statsJson: '{"avgMs":300}', createdAt: "b" }, { tool: "catch", date: "2026-12-09" }, { tool: "simple", date: "2026-12-08", statsJson: "{bad", createdAt: "a" }], "simple"); return h.length === 2 && h[0].date === "2026-12-08" && h[0].stats === null && h[1].stats.avgMs === 300; })());
  const chart = F.reactionTrendChart([{ date: "2026-12-08", stats: { avgMs: 300, bestMs: 220 } }, { date: "2026-12-10", stats: { avgMs: 280, bestMs: null } }]);
  check("趨勢圖：有 svg、替代文字註明含裝置延遲、缺值（最快 null）不畫成 0；沒資料回空", chart.n === 2 && /<svg/.test(chart.svg) && chart.svg.includes("含裝置延遲") && !/>0</.test(chart.svg.replace(/<text[^>]*>[0-9]+<\/text>/g, m => m)) && F.reactionTrendChart([]).n === 0);

  // ---- 進階建議 ----
  const prog = { id: "p1", startDate: "2026-12-07", weeks: 8, pickleDays: "2,5", status: "active" };
  const T = F.WORKOUT_TEMPLATES;
  const offs = { A: 0, B: 2, C: 3, D: 5, E: 6 };
  const items = (t, q) => { const o = {}; (T[t].stations || T[t].blocks.map(b => b.id)).forEach(id => { o[id] = { quality: q }; }); return JSON.stringify({ items: o }); };
  const mkWeek = (w, over = {}, q = "stable") => Object.entries(offs).map(([t, o]) => Object.assign({
    programId: "p1", date: F.trDateAdd("2026-12-07", (w - 1) * 7 + o), templateId: t, status: "completed", rpe: 3, painMorning: 1, painBefore: 1, painAfter: 1, morningChange: "same", minutes: 20, suggestion: "NORMAL", actualJson: items(t, q),
  }, typeof over === "function" ? over(t) : over));
  const run = (sessions, week, extra = {}) => F.suggestProgression(Object.assign({ program: prog, overrides: [], sessions, tests: [], week, today: F.trDateAdd("2026-12-07", week * 7) }, extra));
  const progressOf = r => r.items.filter(i => i.state === "Progress");
  const base = mkWeek(1).concat(mkWeek(2));
  const r0 = run(base, 2);
  check("進階：條件都符合 → 整週只有一個動作 Progress（一次只調一個變因）、所屬菜單也 Progress、change 是進階文字的第一步", progressOf(r0).filter(i => i.scope === "exercise").length === 1 && progressOf(r0).filter(i => i.scope === "template").length === 1
    && r0.state === "Progress" && r0.items.find(i => i.scope === "exercise" && i.state === "Progress").change === "先把下降拉到 4 秒", r0.items.map(i => i.targetId + i.state));
  check("進階：其餘也符合的動作維持，並說明一次只調一項", r0.items.filter(i => i.scope === "exercise" && i.state === "Maintain" && i.reasons.some(x => x.includes("一次只調一個變因"))).length >= 3);
  check("進階：每一項都有合法狀態與原因陣列", r0.items.every(i => ["Progress", "Maintain", "Regress", "Recovery", "Rest"].includes(i.state) && Array.isArray(i.reasons) && i.reasons.length > 0 && ["template", "exercise"].includes(i.scope)));
  check("進階：完成率 100% 但動作只是「普通」→ 不 Progress（完成率高不能單獨觸發）", progressOf(run(mkWeek(1, {}, "ok").concat(mkWeek(2, {}, "ok")), 2)).length === 0);
  check("進階：動作穩但完成率不到 80%（3 完成＋2 降量）→ 不 Progress", progressOf(run(mkWeek(1).concat(mkWeek(2, t => (t === "D" || t === "E" ? { status: "reduced" } : {}))), 2)).length === 0);
  check("進階：依評估休息不算缺課（4 完成＋1 休息 → 4/4）→ 可以進階", progressOf(run(mkWeek(1).concat(mkWeek(2, t => (t === "E" ? { status: "rest", actualJson: "" } : {}))), 2)).length > 0);
  check("進階：完成率剛好 80%（4 完成＋1 降量 → 4/5）→ 可以進階；79% 以下不行（見上一條 3/5）", (() => { const r = run(mkWeek(1).concat(mkWeek(2, t => (t === "E" ? { status: "reduced" } : {}))), 2); return r.stats.rate === 0.8 && progressOf(r).length > 0; })());
  // 進階建議：邊界情況
  check("進階：整週都沒記足底疼痛 → 不進階並說明（沒記錄不是沒痛）", (() => { const r = run(mkWeek(1).concat(mkWeek(2, { painMorning: "", painBefore: "", painAfter: "" })), 2); return progressOf(r).length === 0 && r.blockers.some(b => b.includes("沒有記足底疼痛")); })());
  check("進階：肌力日都沒記 RPE → 不進階並說明", (() => { const r = run(mkWeek(1).concat(mkWeek(2, t => (["A", "B", "D"].includes(t) ? { rpe: "" } : {}))), 2); return progressOf(r).length === 0 && r.blockers.some(b => b.includes("RPE")); })());
  check("進階：「略過」那天記的疼痛 3 與晨起較痛照樣算 → 不進階", (() => { const skipDay = { programId: "p1", date: F.trDateAdd("2026-12-07", 7 + 1), templateId: "", status: "skipped", painMorning: 3, morningChange: "worse" }; const r = run(mkWeek(1).concat(mkWeek(2), [skipDay]), 2); return progressOf(r).length === 0 && r.stats.painMax === 3 && r.stats.morningWorse === 1; })());
  check("進階文字只取下一步：「；」「，再」切開、「A → B → C」只留「A → B」", F.pgFirstStep("先把下降拉到 4 秒；穩了再胸前抱輕物") === "先把下降拉到 4 秒" && F.pgFirstStep("先換較緊的帶子，再加快節奏。") === "先換較緊的帶子"
    && F.pgFirstStep("雙手扶 → 指尖輕扶 → 不扶 30 秒（支撐物仍在旁邊）。") === "雙手扶 → 指尖輕扶");
  const rpeCapW2 = F.TRAINING_PHASES[1].rpeCap;
  check("RPE 剛好等於上限 → 可以進階；超過上限 1 → 不進階並說明", progressOf(run(mkWeek(1).concat(mkWeek(2, t => (t === "B" ? { rpe: rpeCapW2 } : {}))), 2)).length > 0
    && (() => { const r = run(mkWeek(1).concat(mkWeek(2, t => (t === "B" ? { rpe: rpeCapW2 + 1 } : {}))), 2); return progressOf(r).length === 0 && r.blockers.some(b => b.includes("RPE")) && r.items.filter(i => i.scope === "template").every(i => i.reasons.some(x => x.includes("原因見上方"))); })());
  check("RPE 超過上限只算主要肌力日（A／B／D）；C 日 RPE 高不擋", progressOf(run(mkWeek(1).concat(mkWeek(2, t => (t === "C" ? { rpe: 9 } : {}))), 2)).length > 0);
  check("足底疼痛 2 可以進階、3 不行（練前／練後／晨起任一個）", progressOf(run(mkWeek(1).concat(mkWeek(2, t => (t === "A" ? { painAfter: 2 } : {}))), 2)).length > 0
    && ["painAfter", "painBefore", "painMorning"].every(k => progressOf(run(mkWeek(1).concat(mkWeek(2, t => (t === "A" ? { [k]: 3 } : {}))), 2)).length === 0));
  check("晨起比平常痛 → 不能進階（就算疼痛數字 < 3）", progressOf(run(mkWeek(1).concat(mkWeek(2, t => (t === "A" ? { morningChange: "worse" } : {}))), 2)).length === 0);
  check("第 1 週一律不進階（建立基準）", progressOf(run(mkWeek(1), 1)).length === 0);
  check("資料不足（這週只有 1 次居家完成）→ 全部 Maintain、原因寫資料不足", (() => { const r = run(mkWeek(1).concat(mkWeek(2).slice(0, 1)), 2); return r.items.every(i => i.state === "Maintain") && r.state === "Maintain" && r.items.filter(i => i.scope === "template").every(i => i.reasons.some(x => x.includes("資料不足"))); })());
  check("完全沒有資料 → Maintain（不會丟錯）", (() => { const r = run([], 3); return r.state === "Maintain" && r.items.every(i => i.state === "Maintain"); })());
  const w8 = run(mkWeek(7).concat(mkWeek(8)), 8, { today: "2027-02-01" });
  check("W8 一律 Regress（降量驗收），沒有任何 Progress", w8.state === "Regress" && w8.items.length > 0 && w8.items.every(i => i.state === "Regress") && progressOf(w8).length === 0);
  check("W8 資料不足也是 Regress（不是 Maintain）", run([], 8, { today: "2027-02-01" }).items.every(i => i.state === "Regress"));
  check("疼痛 5 或有停止／警訊 → Rest（比 W8 的降量更保守）", run(mkWeek(2, t => (t === "A" ? { painBefore: 5 } : {})), 2).state === "Rest"
    && run(mkWeek(2, t => (t === "B" ? { status: "stopped", warnings: "chest" } : {})), 2).items.every(i => i.state === "Rest")
    && run(mkWeek(8, t => (t === "A" ? { warnings: "dizzy" } : {})), 8, { today: "2027-02-01" }).state === "Rest");
  const day = t => F.trDateAdd("2026-12-07", 7 + offs[t]);
  check("隔天恢復差 2 次（練完隔天評估休息）→ Recovery；1 次只擋進階", (() => {
    // 週三 B → 週四 C、週六 D → 週日 E 是相鄰的兩對：後一天的評估是 REST 就算前一天練完恢復不好
    const two = mkWeek(1).concat(mkWeek(2, t => (["C", "E"].includes(t) ? { suggestion: "REST" } : {})));
    const one = mkWeek(1).concat(mkWeek(2, t => (t === "C" ? { suggestion: "REST" } : {})));
    const rc = run(two, 2), r1 = run(one, 2);
    return rc.state === "Recovery" && rc.items.every(i => i.state === "Recovery") && r1.state !== "Recovery" && progressOf(r1).length === 0 && r1.blockers.some(b => b.includes("隔天恢復"));
  })() && day("A") === "2026-12-14");
  check("起床第一步連續 3 天比平常痛 → Recovery", run(mkWeek(2, t => (["B", "C"].includes(t) ? { morningChange: "worse" } : {})).concat([{ programId: "p1", date: "2026-12-15", templateId: "", status: "pickleball", morningChange: "worse", pickleJson: '{"minutes":60}' }]), 2).state === "Recovery");
  check("連續兩次不穩 → 該動作與菜單 Regress、change 是降階文字、整週不進階", (() => {
    const s = mkWeek(1, {}, "stable").map(x => (x.templateId === "A" ? Object.assign(x, { actualJson: JSON.stringify({ items: { A1: { quality: "unstable" }, A2: { quality: "stable" } } }) }) : x))
      .concat(mkWeek(2, {}, "stable").map(x => (x.templateId === "A" ? Object.assign(x, { actualJson: JSON.stringify({ items: { A1: { quality: "unstable" }, A2: { quality: "stable" } } }) }) : x)));
    const r = run(s, 2), a1 = r.items.find(i => i.scope === "exercise" && i.targetId === "A1"), tA = r.items.find(i => i.scope === "template" && i.targetId === "A");
    return a1.state === "Regress" && a1.change === F.EXERCISES.A1.regression && tA.state === "Regress" && progressOf(r).length === 0 && r.state === "Regress";
  })());
  check("只有最近一次不穩 → Maintain（不降階），而且不進階", (() => {
    const s = mkWeek(1).concat(mkWeek(2).map(x => (x.templateId === "A" ? Object.assign(x, { actualJson: JSON.stringify({ items: { A1: { quality: "unstable" } } }) }) : x)));
    const a1 = run(s, 2).items.find(i => i.scope === "exercise" && i.targetId === "A1");
    return a1.state === "Maintain" && a1.reasons.some(x => x.includes("不穩"));
  })());
  check("跳過的動作不算穩、也不進階", (() => {
    const s = mkWeek(1).concat(mkWeek(2).map(x => (x.templateId === "A" ? Object.assign(x, { actualJson: JSON.stringify({ items: { A1: { skipped: true } } }) }) : x)));
    const a1 = run(s, 2).items.find(i => i.scope === "exercise" && i.targetId === "A1");
    return a1.state === "Maintain";
  })());
  const wk34 = mkWeek(3).concat(mkWeek(4));
  const tv = (w, k, v, side = "") => ({ programId: "p1", weekIndex: w, testKey: k, side, value: v });
  check("W4 週：W4 測試還沒記 → 不進階；記了、沒退步 → 可以進階；W4 有 2 項比 W1 低 → 不進階", progressOf(run(wk34, 4)).length === 0
    && progressOf(run(wk34, 4, { tests: [tv(1, "chairStand", 10), tv(4, "chairStand", 12)] })).length > 0
    && progressOf(run(wk34, 4, { tests: [tv(1, "chairStand", 10), tv(4, "chairStand", 9), tv(1, "twoBall", 20), tv(4, "twoBall", 18)] })).length === 0
    && progressOf(run(wk34, 4, { tests: [tv(1, "chairStand", 10), tv(4, "chairStand", 9), tv(1, "twoBall", 20), tv(4, "twoBall", 21)] })).length > 0);
  check("確認過 Progress 之後，要在新做法下再穩定 2 次才會再建議（只看確認之後的週）", (() => {
    const conf = [{ programId: "p1", weekIndex: 2, scope: "exercise", targetId: "A1", state: "Progress" }];
    const all = [1, 2, 3, 4, 5].flatMap(w => mkWeek(w));
    const get = (w, c) => run(all, w, { progressions: c }).items.find(i => i.scope === "exercise" && i.targetId === "A1");
    return get(2, []).state === "Progress" && get(3, conf).state === "Maintain" && get(3, conf).reasons.some(x => x.includes("至少")) && get(5, conf).state === "Progress" && get(3, []).state === "Progress";
  })());
  check("別的計畫的紀錄不影響、skipped 紀錄不算", progressOf(run(base.map(x => Object.assign({}, x, { programId: "p2" })), 2)).length === 0 && progressOf(run(base.map(x => Object.assign({}, x, { status: "skipped" })), 2)).length === 0);
  // ---- 已確認的建議、菜單卡提示 ----
  const rows = [{ programId: "p1", weekIndex: 2, scope: "exercise", targetId: "A1", state: "Progress" }, { programId: "p1", weekIndex: 3, scope: "exercise", targetId: "A1", state: "Maintain" }, { programId: "p2", weekIndex: 1, scope: "exercise", targetId: "A1", state: "Regress" }];
  check("提示：取更早週裡最近一次的確認、別期不算、同週以後不算", F.progressionHint(rows, "p1", 3, "exercise", "A1").state === "Progress" && F.progressionHint(rows, "p1", 4, "exercise", "A1").state === "Maintain" && F.progressionHint(rows, "p1", 2, "exercise", "A1") === null && F.progressionHint(rows, "p1", 5, "exercise", "A2") === null);
  check("提示文字：「上週確認：A1 可以進階（…）」；Maintain 不提示；降階帶降階文字", F.progressionHintText(rows[0], 3) === "上週確認：A1 可以進階（先把下降拉到 4 秒）" && F.progressionHintText(rows[0], 5).startsWith("W2 確認：A1 可以進階")
    && F.progressionHintText(rows[1], 4) === "" && F.progressionHintText({ weekIndex: 2, scope: "exercise", targetId: "A1", state: "Regress" }, 3).includes("加高椅面")
    && F.progressionHintText({ weekIndex: 2, scope: "template", targetId: "A", state: "Rest" }, 3) === "上週確認：A 菜單 先休息");
  check("已確認查詢：依期、週、範圍、對象", F.progressionConfirmed(rows, "p1", 2, "exercise", "A1") === rows[0] && F.progressionConfirmed(rows, "p1", 2, "exercise", "A2") === null);

  // ---- 後端：ReactionLog／ProgressionLog／開下一期 ----
  const realRows4 = be.trainingRows_, realWrite = be.trainingWriteRow_, realToday4 = be.todayStr_, realGT = be.getTraining, realRS = be.reactionLogSheet_, realPS = be.progressionLogSheet_, realPrS = be.trainingProgramsSheet_;
  let sheetsTouched = 0; const written = [];
  be.todayStr_ = () => "2026-12-21"; be.getTraining = () => "ok";
  be.reactionLogSheet_ = () => { sheetsTouched++; return { name: "R" }; };
  be.trainingWriteRow_ = (sh, idx, obj) => { written.push(Object.assign({ _sheet: sh && sh.name }, obj)); };
  const times10 = [312, 205, 411, 250, 299, 380, 221, 260, 330, 275];
  const tryR = o => { try { be.addReactionLog(Object.assign({ date: "2026-12-21" }, o)); return null; } catch (e) { return e.message; } };
  const bad = [
    { tool: "x" }, { tool: "simple", statsJson: JSON.stringify({ times: times10.slice(0, 9), falseStarts: 0 }) }, { tool: "simple", statsJson: JSON.stringify({ times: times10.concat([300]), falseStarts: 0 }) },
    { tool: "simple", statsJson: JSON.stringify({ times: times10.slice(0, 9).concat(["abc"]), falseStarts: 0 }) }, { tool: "simple", statsJson: JSON.stringify({ times: times10.slice(0, 9).concat([0]), falseStarts: 0 }) },
    { tool: "simple", statsJson: JSON.stringify({ times: times10, falseStarts: -1 }) }, { tool: "simple" }, { tool: "simple", date: "2026-12-22", statsJson: JSON.stringify({ times: times10, falseStarts: 0 }) },
    { tool: "choice", mode: "nope", durationSec: 30, commands: 12 }, { tool: "choice", mode: "easy", durationSec: 30 }, { tool: "choice", mode: "easy", durationSec: 30, commands: 12, success: 10, miss: 5 },
    { tool: "choice", mode: "easy", durationSec: 30, commands: 12, success: 10 }, { tool: "choice", mode: "easy", durationSec: 30, commands: 12, success: "1,0", miss: 1 },
    { tool: "catch", mode: "C5", durationSec: 30, success: 1, miss: 1 }, { tool: "catch", mode: "C1", durationSec: 30, success: 1 }, { tool: "catch", mode: "C1", durationSec: 30, success: -1, miss: 0 }, { tool: "catch", mode: "C1", success: 1, miss: 1 },
  ];
  const badRes = bad.map(tryR);
  check("反應紀錄驗證：未知工具、不是 10 次、無效毫秒、負的提前點擊、未來日期、缺指令數、成功加失誤超過指令數、只填一邊、拋接缺失誤或動作不對 → 都丟錯", badRes.every(x => typeof x === "string"), badRes);
  check("驗證不過時不碰分頁、不寫入（ReactionLog 只在寫入成功前才建立）", sheetsTouched === 0 && written.length === 0);
  check("簡單反應：寫入 10 次、commands=10、統計由後端重算（不信前端的平均）", (() => {
    const e = tryR({ tool: "simple", statsJson: JSON.stringify({ times: times10, falseStarts: 2, avgMs: 1 }) }); const w = written[written.length - 1], s = JSON.parse(w.statsJson);
    return e === null && w.tool === "simple" && w.commands === 10 && s.avgMs === 294 && s.bestMs === 205 && s.falseStarts === 2 && w.success === "" && w._sheet === "R";
  })());
  check("四方向：成功／失誤可以都空白（＝沒填，不是 0）、填了就存整數", tryR({ tool: "choice", mode: "fast", durationSec: 30, commands: 20, success: "", miss: "" }) === null && written[written.length - 1].success === "" && written[written.length - 1].commands === 20
    && tryR({ tool: "choice", mode: "mid", durationSec: 30, commands: 15, success: "12", miss: "3" }) === null && written[written.length - 1].success === 12 && written[written.length - 1].miss === 3 && written[written.length - 1].mode === "mid");
  check("拋接計數：成功失誤都是整數（0 可以）", tryR({ tool: "catch", mode: "C3", durationSec: 60, success: "14", miss: "0" }) === null && written[written.length - 1].miss === 0 && written[written.length - 1].mode === "C3" && written[written.length - 1].durationSec === 60);
  // ProgressionLog
  be.trainingRows_ = n => n === "TrainingPrograms" ? [prog] : [];
  const hdrP = be.PROGRESSION_HEADERS, pgRows = [];
  be.progressionLogSheet_ = () => ({ name: "P", getDataRange: () => ({ getValues: () => [hdrP.slice()].concat(pgRows.map(r => r.slice())) }) });
  be.trainingWriteRow_ = (sh, idx, obj) => { const row = hdrP.map((h, i) => (Object.prototype.hasOwnProperty.call(obj, h) ? obj[h] : idx ? pgRows[idx - 2][i] : "")); if (idx) pgRows[idx - 2] = row; else pgRows.push(row); };
  const conf1 = (o, items) => { try { be.confirmProgression(Object.assign({ programId: "p1", weekIndex: 2, items: JSON.stringify(items || [{ scope: "exercise", targetId: "A1", state: "Progress", reasons: "穩" }]) }, o)); return null; } catch (e) { return e.message; } };
  const badP = [conf1({ programId: "zz" }), conf1({ weekIndex: 9 }), conf1({ weekIndex: 4 }), conf1({}, [{ scope: "exercise", targetId: "A1", state: "Go", reasons: "" }]), conf1({}, [{ scope: "template", targetId: "A1", state: "Maintain" }]),
    conf1({}, [{ scope: "x", targetId: "A", state: "Maintain" }]), conf1({}, [{ scope: "exercise", targetId: "A 1", state: "Maintain" }]), conf1({}, []), conf1({}, [{ scope: "template", targetId: "A", state: "Rest" }, { scope: "template", targetId: "A", state: "Maintain" }]), conf1({ items: "{bad" })];
  check("確認建議驗證：找不到計畫、週次越界、還沒到的週、未知狀態、菜單字母不對、範圍不對、動作 id 不合法、空清單、重複對象、壞 JSON → 都丟錯且沒寫入", badP.every(x => typeof x === "string") && pgRows.length === 0, badP);
  check("確認建議：寫入一列；同一週同一對象再確認＝更新那一列（不新增）", conf1({}) === null && pgRows.length === 1 && pgRows[0][hdrP.indexOf("state")] === "Progress" && pgRows[0][hdrP.indexOf("weekIndex")] === 2
    && conf1({}, [{ scope: "exercise", targetId: "A1", state: "Maintain", reasons: "改了" }]) === null && pgRows.length === 1 && pgRows[0][hdrP.indexOf("state")] === "Maintain" && pgRows[0][hdrP.indexOf("reasons")] === "改了"
    && conf1({ weekIndex: 3 }) === null && pgRows.length === 2 && typeof pgRows[0][0] === "string" && pgRows[0][0] === pgRows[0][0]);
  // 開下一期
  const ended = { id: "p0", name: "匹克球 8 週", startDate: "2026-12-07", weeks: 8, pickleDays: "2,5", status: "completed" };
  be.trainingRows_ = n => n === "TrainingPrograms" ? [ended] : n === "TrainingSessions" ? [{ programId: "p0", date: "2026-12-20", status: "completed" }, { programId: "p0", date: "2026-12-10", status: "completed" }] : [];
  be.trainingProgramsSheet_ = () => ({ name: "PR" });
  const wlen = written.length;
  const np = d => { try { be.createTrainingProgram({ startDate: d, weeks: 8, pickleDays: "2,5", libraryVersion: "2026-12.1", name: "匹克球 8 週（第 2 期）" }); return null; } catch (e) { return e.message; } };
  be.trainingWriteRow_ = (sh, idx, obj) => { written.push(Object.assign({ _sheet: sh && sh.name }, obj)); };
  check("開下一期：開始日不能早於或等於上一期最後一筆紀錄；之後的日子可以，新一期是 active、名稱帶期數、舊的一期不動", np("2026-12-20") && np("2026-12-10") && written.length === wlen
    && np("2026-12-21") === null && written.length === wlen + 1 && written[written.length - 1].status === "active" && written[written.length - 1].name === "匹克球 8 週（第 2 期）" && written[written.length - 1].startDate === "2026-12-21" && ended.status === "completed");
  be.trainingRows_ = n => n === "TrainingPrograms" ? [ended, { id: "p1", status: "active", startDate: "2027-01-04", weeks: 8 }] : [];
  check("開下一期：已經有進行中的一期時還是不能再開", np("2027-03-01") === "已經有進行中的計畫，要先結束才能開新的一期" || /已經有進行中/.test(np("2027-03-01") || ""));
  be.trainingRows_ = realRows4; be.trainingWriteRow_ = realWrite; be.todayStr_ = realToday4; be.getTraining = realGT; be.reactionLogSheet_ = realRS; be.progressionLogSheet_ = realPS; be.trainingProgramsSheet_ = realPrS;
  const gtSrc = read("apps-script/Code.gs"); const gt = gtSrc.slice(gtSrc.indexOf("function getTraining()"), gtSrc.indexOf("function createTrainingProgram"));
  check("getTraining 一併回傳 reactions／progressions，而且走讀取路徑（不建分頁）", /reactions: trainingRows_\("ReactionLog"\)/.test(gt) && /progressions: trainingRows_\("ProgressionLog"\)/.test(gt) && !/ensureSheet|Sheet_\(\)/.test(gt.replace(/getSleepData|getExerciseData|getBloodPressureData/g, "")));
  check("新分頁欄位寫死且登記在 Code.gs 開頭清單", be.REACTION_HEADERS.join("|") === "id|date|tool|mode|durationSec|commands|success|miss|statsJson|createdAt" && be.PROGRESSION_HEADERS.join("|") === "id|programId|weekIndex|scope|targetId|state|reasons|confirmedAt|createdAt"
    && gtSrc.includes("ReactionLog*: id | date | tool | mode | durationSec | commands | success | miss | statsJson | createdAt") && gtSrc.includes("ProgressionLog*: id | programId | weekIndex | scope | targetId | state | reasons | confirmedAt | createdAt"));

  // ---- 頁面 ----
  const html4 = read("training.html"), js4 = read("training.js"), tools4 = read("training-tools.js");
  check("訓練頁：工具分頁與三個工具、進階建議區塊都在；固定寫明「螢幕點擊反應時間，含裝置延遲，不等於球場反應能力」與四方向的不宣稱真實反應時間", ["data-tab=\"tools\"", "trToolsCard", "trTool-simple", "trTool-choice", "trTool-catch", "trProgCard", "trSetupTitle", "trPlanHint"].every(x => html4.includes(x))
    && html4.includes("螢幕點擊反應時間，含裝置延遲，不等於球場反應能力") && html4.includes("不是測得的真實肢體反應時間") && F.REACTION_DISCLAIMER.includes("不等於球場反應能力"));
  check("訓練頁：training-progress.js 在 training.js 之前、training-tools.js 在 training.js 之後載入", html4.indexOf("training-progress.js") < html4.indexOf("training.js?") && html4.indexOf("training-tools.js") > html4.indexOf("training.js?"));
  check("工具計時用時間戳（performance.now／timeStamp），不是累加；離開分頁會中斷（stopTools）", /performance\.now/.test(tools4) && /timeStamp/.test(tools4) && /function stopTools/.test(tools4) && /stopTools\(\)/.test(js4) && /visibilitychange/.test(tools4));
  check("工具與進階建議的送出：存檔表單用 setFormBusy、刪除與確認用 withRowLock、Sheet 來的值跳脫", (tools4.match(/setFormBusy\(form, true\)/g) || []).length >= 3 && /withRowLock/.test(tools4) && /withRowLock/.test(js4) && /escapeHtml\(pgItemName/.test(js4) && /trToolEsc\(r\.mode\)/.test(tools4));
}

console.log("訓練：P2–P4 review 修正（改期、逐步模式、首頁標籤、週分鐘、表單 id、分段匯入）");
{
  const tl = loadFrontend(["training-library.js", "training-logic.js"]);
  const prog = { id: "p1", startDate: "2026-12-07", weeks: 8, pickleDays: "2,5", status: "active" };
  const moved = [{ programId: "p1", date: "2026-12-07", action: "move", newDate: "2026-12-08" }];
  check("首頁標籤：改到打球日的菜單不寫「選做」；打球日剛好有固定菜單才寫選做", !tl.trainingHabitLabel(tl.trainingDay(prog, moved, "2026-12-08")).includes("選做")
    && tl.trainingHabitLabel(tl.trainingDay({ ...prog, pickleDays: "1" }, [], "2026-12-07")).includes("選做"));

  // 後端：不能改到已有紀錄的日子
  const realRows = be.trainingRows_, realOv = be.trainingOverridesSheet_, realToday = be.todayStr_;
  let touched = 0;
  be.todayStr_ = () => "2026-12-07";
  be.trainingRows_ = name => name === "TrainingPrograms" ? [prog] : name === "TrainingSessions" ? [{ programId: "p1", date: "2026-12-08", status: "pickleball" }] : [];
  be.trainingOverridesSheet_ = () => { touched++; throw new Error("不該碰到分頁"); };
  check("改期：要改去的日子已經有紀錄（例如只記了打球）→ 丟錯、沒碰分頁", throws(() => be.setTrainingMove({ programId: "p1", date: "2026-12-07", mode: "move", newDate: "2026-12-08" })) && touched === 0);
  be.trainingRows_ = realRows; be.trainingOverridesSheet_ = realOv; be.todayStr_ = realToday;

  // 每週分鐘：完成但沒填分鐘 → missing，不能當成 0
  const st = loadFrontend(["shared.js", "training-library.js", "training-logic.js", "training-stats.js"], "// ====== Auth flow");
  const ws = st.trainingWeekStats(prog, [{ programId: "p1", date: "2026-12-07", status: "completed", minutes: "" }, { programId: "p1", date: "2026-12-09", status: "completed", minutes: 20 }]);
  check("每週分鐘：完成但沒填分鐘記成「不完整」，圖上標「+?」而不是當 0", ws[0].missing === 1 && ws[0].home === 20 && st.trainingMinutesChart(ws).svg.includes("20+?"));

  // 訓練頁 HTML：id 不能重複（拋接的失誤按鈕和輸入框曾共用 id，存到錯的值）
  const ids = [...read("training.html").matchAll(/\sid="([^"]+)"/g)].map(m => m[1]);
  const dup = ids.filter((x, i) => ids.indexOf(x) !== i);
  check("training.html 沒有重複的 id", dup.length === 0, dup);

  // 健康頁四肢分段：真的跑 health-body.js 產生欄位對應的那段，15 個輸入框都對到後端的鍵
  const hb = read("health-body.js");
  const gen = /\["muscle", "ref", "fat"\]\.forEach[\s\S]*?\}\)\);/.exec(hb);
  const map = {};
  if (gen) vm.runInNewContext(gen[0], { FIELD_MAP: map });
  const segKeys2 = [...(/var INBODY_SEGMENT_FIELDS = \[([^\]]*)\]/.exec(read("apps-script/Code.gs")) || [, ""])[1].matchAll(/"(\w+)"/g)].map(m => m[1]);
  check("體組成四肢分段：health-body.js 實際產生的 15 個輸入框 id → 欄位，跟後端 15 欄一模一樣，且頁面都有那個輸入框", !!gen && Object.keys(map).length === 15
    && JSON.stringify(Object.values(map).sort()) === JSON.stringify(segKeys2.slice().sort()) && Object.keys(map).every(id => read("health.html").includes(`id="${id}"`)), map);

  // 逐步模式（在假的 DOM 下跑真的 training-player.js）
  const pl = loadFrontend(["shared.js", "training-library.js", "training-logic.js", "training-svg.js", "training-player.js"], "// ====== Auth flow");
  pl.setInterval = () => 1; pl.clearInterval = () => {};
  const P = k => vm.runInContext(k, pl);
  const plan = pl.buildDayPlan("A", "normal");
  pl.openPlayer(plan, null, () => {});
  const idxOf = (id, nth = 0) => P("trPlayer.steps").map((s, i) => s.id === id ? i : -1).filter(i => i >= 0)[nth];
  // 跳過 A4 兩輪，再回到第 2 輪 A4 做完
  P(`trPlayer.si = ${idxOf("A4", 0)}; trPlayer.pi = 0; startPhase(); skipStep();`);
  P(`trPlayer.si = ${idxOf("A4", 1)}; trPlayer.pi = 0; startPhase(); skipStep();`);
  const skippedBefore = P("trPlayer.items.A4.skipped");
  P(`trPlayer.si = ${idxOf("A4", 1)}; trPlayer.pi = 0; startPhase(); markWorked();`);
  check("逐步模式：跳過後回來做完 → 不再算跳過", skippedBefore === true && P("trPlayer.items.A4.skipped") === false && P("trPlayer.items.A4.worked") === true);
  // 「做完了」縮短這一站，回上一個重做時恢復原本時間
  P(`trPlayer.si = ${idxOf("A1", 0)}; trPlayer.pi = 0; startPhase(); trPlayer.phaseEnd = Date.now() + 70000; repsDone();`);
  const shortened = P("trPlayer.steps[" + idxOf("A1", 0) + "].phases[0].seconds");
  P("prevStep();");
  check("逐步模式：按「做完了」只改這一次；回上一個重做時恢復原本 90 秒", shortened <= 21 && P("curStep().id") === "A1" && P("curStep().phases[0].seconds") === 90 && P("curStep().phases.length") === 1);
  // 背景回來：照時間戳一段一段補上（C1：練 30／休 30 交替）
  const pc = pl.buildDayPlan("C", "normal");
  pl.openPlayer(pc, null, () => {});
  P(`trPlayer.si = ${P("trPlayer.steps").findIndex(s => s.id === "C1")}; trPlayer.pi = 0; startPhase(); trPlayer.phaseEnd = Date.now() - 70000; trPlayer.lastTick = Date.now();`);
  for (let i = 0; i < 6; i++) P("playerTick();");
  const left = P("phaseLeftMs()");
  check("逐步模式：背景跨過好幾段，回來照時間軸補上（落在第 4 段休息、剩約 20 秒）", P("trPlayer.pi") === 3 && P("curPhase().kind") === "rest" && left > 15000 && left <= 20500, { pi: P("trPlayer.pi"), left });
  // 提早結束：正在做的這段做了 5 秒以上算有做；有選穩不穩的算有做
  pl.openPlayer(plan, null, () => {});
  P(`trPlayer.si = ${idxOf("A2", 0)}; trPlayer.pi = 0; startPhase(); trPlayer.phaseEnd = Date.now() + 60000; trPlayer.items.A3.quality = "ok"; finishPlayer();`);
  check("逐步模式：提早結束時，正在做的動作（做了 30 秒）與有選穩不穩的動作都不算跳過；沒碰的才算", P("trPlayer.items.A2.skipped") === false && P("trPlayer.items.A3.skipped") === false && P("trPlayer.items.A5.skipped") === true);
}

async function checkDiscordWorker() {
  console.log("Discord Worker：簽章、權限、日期、回覆");
  const w = await import("../discord-worker/worker.mjs");
  const keys = await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"]);
  const env = {
    DISCORD_PUBLIC_KEY: Buffer.from(await crypto.subtle.exportKey("raw", keys.publicKey)).toString("hex"),
    USER_ME: "1", USER_WIFE: "2", APPS_SCRIPT_URL: "https://backend.test/exec", BOT_KEY: "k",
  };
  const realFetch = globalThis.fetch;
  // 送一個互動進 Worker，回傳它的回應與對外請求
  const send = async (payload, { tamper = false, google, backend = { ok: true, data: { messages: ["A", "B"] } } } = {}) => {
    const body = JSON.stringify(payload), ts = "1700000000", sent = [], jobs = [];
    const sig = Buffer.from(await crypto.subtle.sign({ name: "Ed25519" }, keys.privateKey, Buffer.from(ts + body))).toString("hex");
    globalThis.fetch = async (url, o) => {
      sent.push({ url: String(url), method: o.method, body: JSON.parse(o.body) });
      if (String(url).startsWith("https://places.googleapis.com/")) return google;
      if (backend === "down" && String(url).startsWith(env.APPS_SCRIPT_URL)) throw new Error("network");
      return String(url).startsWith(env.APPS_SCRIPT_URL) ? Response.json(backend) : new Response("{}");
    };
    try {
      const res = await w.default.fetch(new Request("https://w.test", { method: "POST", body: tamper ? body + " " : body, headers: { "X-Signature-Ed25519": sig, "X-Signature-Timestamp": ts } }), env, { waitUntil: p => jobs.push(p) });
      await Promise.all(jobs);
      return { status: res.status, json: res.status === 200 ? await res.json() : null, sent };
    } finally { globalThis.fetch = realFetch; }
  };
  const cmd = (id, date) => ({ type: 2, application_id: "app", token: "tok", member: { user: { id } }, data: { name: "行程", options: date === undefined ? [] : [{ name: "日期", value: date }] } });
  const unsigned = await w.default.fetch(new Request("https://w.test", { method: "POST", body: "{}" }), env, {});
  check("簽章：沒有簽章或內容被改過 → 401", unsigned.status === 401 && (await send({ type: 1 }, { tamper: true })).status === 401);
  check("Discord 檢查網址（PING）→ PONG", (await send({ type: 1 })).json.type === 1);
  const stranger = await send(cmd("999"));
  check("其他人 → 拒絕，且不碰後端", stranger.json.data.content.includes("沒有使用權限") && stranger.json.data.flags === 64 && stranger.sent.length === 0);
  const good = await send(cmd("2", "2027-01-05"));
  check("查詢：先回處理中，回覆整個頻道都看得到，帶 BOT_KEY 查那天，第一則改原訊息、其餘另發", good.json.type === 5 && !good.json.data?.flags && good.sent[1].url.endsWith("/webhooks/app/tok/messages/@original") && good.sent[2].url.endsWith("/webhooks/app/tok") && good.sent.slice(1).every(r => !(r.body.flags & 64)) && good.sent[0].body.date === "2027-01-05" && good.sent[0].body.botKey === "k" && good.sent[1].method === "PATCH" && good.sent[1].body.content === "A" && good.sent[2].method === "POST" && good.sent[2].body.content === "B", good.sent);
  check("沒填日期＝台北的今天（UTC 16:00 起算隔天）", (await send(cmd("1"))).sent[0].body.date === w.taipeiToday() && w.taipeiToday(new Date("2026-12-31T16:00:00Z")) === "2027-01-01");
  const bad = await send(cmd("1", "明天"));
  check("日期只收 2027-01-05 格式，不存在的日期也擋", bad.json.type === 4 && bad.sent.length === 0 && w.parseDay("2027-02-30") === null && w.parseDay("2027-13-01") === null && w.parseDay("2027/1/5") === null && w.parseDay(" 2028-02-29 ") === "2028-02-29");
  const denied = await send(cmd("1"), { backend: { ok: false, error: "unauthorized" } });
  check("後端拒絕 → 頻道裡看得到原因", denied.sent[1].body.content.includes("BOT_KEY"));

  const open = async name => (await send({ ...cmd("1"), data: { name } })).json;
  const forms = [await open("新增行程"), await open("新增旅遊")];
  const owners = forms[0].data.components.find(c => c.component.custom_id === "owner").component.options;
  check("表單：各 5 欄、日期預填今天、欄位說明長度合規", forms.every(f => f.type === 9 && f.data.components.length === 5 && f.data.components.every(c => c.type === 18 && c.label.length <= 45 && (c.description || "").length <= 100) && f.data.components[1].component.value === w.taipeiToday()));
  check("表單對象：預設一起，選項與後端 PET_NAMES 一致", owners.filter(o => o.default).map(o => o.value).join() === "shared" && owners.map(o => o.value).join() === ["shared", "me", "wife", ...be.PET_NAMES].join());
  const submit = (id, form, v, opts) => send({ type: 5, application_id: "app", token: "tok", member: { user: { id } }, data: { custom_id: form, components: Object.entries(v).map(([k, x]) => ({ type: 18, component: k === "owner" ? { type: 3, custom_id: k, values: [x] } : { type: 4, custom_id: k, value: x } })) } }, opts);
  const evForm = { title: "看牙醫", date: "2027-01-05", time: "19：00－2030", owner: "me", notes: "" };
  const added = await submit("2", "event", evForm);
  check("送出行程表單：先回處理中，後端收到拆好的時間與對象", added.json.type === 5 && JSON.stringify(added.sent[0].body) === JSON.stringify({ action: "addBotEvent", title: "看牙醫", date: "2027-01-05", time: "19:00", endTime: "20:30", owner: "me", notes: "", botKey: "k" }), added.sent[0]);
  const trip = await submit("1", "trip", { title: "東京", date: "2026-12-30", endDate: "2027-01-03", owner: "shared", notes: "" });
  check("送出旅遊表單：後端收到起訖日", trip.sent[0].body.action === "addBotTrip" && trip.sent[0].body.endDate === "2027-01-03");
  const wrong = await submit("1", "event", { ...evForm, time: "晚上七點" });
  const wrongTrip = await submit("1", "trip", { title: "東京", date: "2027-01-03", endDate: "2027-01-01", owner: "me", notes: "" });
  check("格式錯：不碰後端、只給本人看、說明原因", [wrong, wrongTrip].every(r => r.sent.length === 0 && r.json.data.flags === 64) && wrong.json.data.content.includes("時間請用") && wrongTrip.json.data.content.includes("結束日不能早於開始日"));
  const press = (r, id = "1") => send({ type: 3, application_id: "app", token: "tok", member: { user: { id } }, data: { custom_id: r.json.data.components[0].components[0].custom_id }, message: { embeds: r.json.data.embeds } });
  const fieldsOf = r => Object.fromEntries(r.json.data.components.map(c => [c.component.custom_id, c.component.options ? c.component.options.find(o => o.default).value : c.component.value]));
  const again = await press(wrong);
  check("修正後重送：填對的帶回來，只有錯的那格留空並提示剛才填的", again.json.type === 9 && again.json.data.custom_id === "event" && JSON.stringify(fieldsOf(again)) === JSON.stringify({ title: "看牙醫", date: "2027-01-05", owner: "me" }) && again.json.data.components[2].description.includes("晚上七點"), again.json);
  const two = await submit("1", "trip", { title: "東京", date: "1/5", endDate: "1/8", owner: "咪嚕", notes: "多行\n備註" });
  const twoAgain = await press(two);
  check("修正後重送：同時錯兩格就兩格都留空，對象與多行備註保留", JSON.stringify(fieldsOf(twoAgain)) === JSON.stringify({ title: "東京", owner: "咪嚕", notes: "多行\n備註" }));
  const longest = await submit("1", "event", { title: "長".repeat(200), date: "2027-01-05", time: "長".repeat(20), owner: "me", notes: "長".repeat(1000) });
  check("修正後重送：最長的內容也不超過 Discord 上限", longest.json.data.embeds[0].fields.every(f => f.value.length <= 1024) && (await press(longest)).json.data.components.every(c => (c.description || "").length <= 100));
  check("修正後重送：其他人按 → 拒絕", (await press(wrong, "999")).json.type === 4);
  const dm = (id, extra) => ({ application_id: "app", token: "tok", user: { id }, ...extra });
  const bpCmd = { type: 2, data: { name: "血壓" } };
  const bpForm = await send(dm("1", bpCmd));
  check("/血壓：本人私訊 → 開表單", bpForm.json.type === 9 && bpForm.json.data.components.length === 5);
  const bpSubmit = v => ({ type: 5, data: { custom_id: "bp", components: Object.entries(v).map(([k, x]) => ({ type: 18, component: k === "period" ? { type: 3, custom_id: k, values: [x] } : { type: 4, custom_id: k, value: x } })) } });
  const bpValues = { date: "2027-01-05", period: "evening", bp: "111／77", pulse: "66", notes: "" };
  const bpButton = { type: 3, data: { custom_id: "retry:bp:bp" }, message: { embeds: [] } };
  const refused = [];
  for (const p of [bpCmd, bpSubmit(bpValues), bpButton]) { refused.push(await send(dm("2", p))); refused.push(await send(dm("1", { ...p, guild_id: "g" }))); }
  check("/血壓：太太、或在伺服器裡 → 指令、送表單、按鈕都拒絕且不碰後端", refused.length === 6 && refused.every(r => r.json.type === 4 && r.json.data.flags === 64 && r.sent.length === 0));
  const bpOk = await send(dm("1", bpSubmit(bpValues)));
  check("/血壓：送出 → 後端收到拆好的數值", JSON.stringify(bpOk.sent[0].body) === JSON.stringify({ action: "addBotBloodPressure", date: "2027-01-05", period: "evening", systolic: 111, diastolic: 77, pulse: "66", notes: "", botKey: "k" }), bpOk.sent[0]);
  const bpBad = await send(dm("1", bpSubmit({ ...bpValues, bp: "77/111", pulse: "66" })));
  const bpAgain = await send(dm("1", { type: 3, data: { custom_id: bpBad.json.data.components[0].components[0].custom_id }, message: { embeds: bpBad.json.data.embeds } }));
  check("/血壓：前後顛倒 → 不寫入，重送時只有血壓留空、時段保留", bpBad.sent.length === 0 && JSON.stringify(fieldsOf(bpAgain)) === JSON.stringify({ date: "2027-01-05", period: "evening", pulse: "66" }));
  const badPulse = [];
  for (const pulse of ["", "7", "abc"]) badPulse.push(await send(dm("1", bpSubmit({ ...bpValues, pulse }))));
  check("/血壓：脈搏必填（跟網頁一致）且要在合理範圍", badPulse.every(r => r.sent.length === 0 && r.json.data.content.includes("脈搏")));
  const accepts = f => { try { f(); return true; } catch { return false; } };
  const edges = [[29, 25], [30, 20], [30, 19], [300, 200], [301, 200], [250, 201]];
  check("血壓範圍：Worker 跟後端 addBloodPressureReading 的上下限一致", edges.every(([s, d]) => !!w.parseBloodPressure(`${s}/${d}`) === accepts(() => {
    const src = String(be.addBloodPressureReading);
    const range = label => { const m = new RegExp(label + '", \\{ int: true, min: (\\d+), max: (\\d+)').exec(src); return { int: true, min: +m[1], max: +m[2] }; };
    be.numArg_(s, "收縮壓", range("收縮壓")); be.numArg_(d, "舒張壓", range("舒張壓"));
  })));
  check("血壓解析", JSON.stringify(w.parseBloodPressure("111 77")) === '{"systolic":111,"diastolic":77}' && ["11177", "111", "111/", "400/80", "80/80", "111/77/66", "abc"].every(t => w.parseBloodPressure(t) === null));
  const def = t => JSON.stringify(w.bloodPressureDefaults(new Date(t)));
  check("/血壓 預填（台北時間）：早上＝起床、晚上＝睡前、凌晨＝昨天睡前", def("2027-01-04T23:00:00Z") === '{"date":"2027-01-05","period":"morning"}' && def("2027-01-05T14:00:00Z") === '{"date":"2027-01-05","period":"evening"}' && def("2027-01-05T17:00:00Z") === '{"date":"2027-01-05","period":"evening"}');
  const slSubmit = v => ({ type: 5, data: { custom_id: "sleep", components: Object.entries(v).map(([k, x]) => ({ type: 18, component: ["cpap", "quality"].includes(k) ? { type: 3, custom_id: k, values: [x] } : { type: 4, custom_id: k, value: x } })) } });
  const slValues = { date: "2027-01-05", bedtime: "130", wakeTime: "0830", cpap: "no", quality: "3" };
  const slForm = await send(dm("1", { type: 2, data: { name: "睡眠" } }));
  check("/睡眠：開表單，日期預填今天，CPAP 與品質不預選", slForm.json.data.components.length === 5 && slForm.json.data.components[0].component.value === w.taipeiToday() && slForm.json.data.components.slice(3).every(c => c.component.options.every(o => !o.default)));
  const slSent = await send(dm("1", slSubmit(slValues)));
  check("/睡眠：送出 → 時間補成 HH:mm", JSON.stringify(slSent.sent[0].body) === JSON.stringify({ action: "addBotSleep", date: "2027-01-05", bedtime: "01:30", wakeTime: "08:30", cpap: "no", quality: "3", botKey: "k" }), slSent.sent[0]);
  const slBad = await send(dm("1", slSubmit({ ...slValues, wakeTime: "2560" })));
  const slAgain = await send(dm("1", { type: 3, data: { custom_id: slBad.json.data.components[0].components[0].custom_id }, message: { embeds: slBad.json.data.embeds } }));
  check("/睡眠：填錯重送，只有起床時間留空、選過的選項保留", slBad.sent.length === 0 && JSON.stringify(fieldsOf(slAgain)) === JSON.stringify({ date: "2027-01-05", bedtime: "130", cpap: "no", quality: "3" }), slAgain.json);
  check("/睡眠：上床＝起床在 Worker 就擋；時數上限交給後端判斷", (await send(dm("1", slSubmit({ ...slValues, wakeTime: "0130" })))).sent.length === 0 && (await send(dm("1", slSubmit({ ...slValues, wakeTime: "1800" })))).sent[0].body.wakeTime === "18:00");
  const slRefused = [];
  for (const p of [{ type: 2, data: { name: "睡眠" } }, slSubmit(slValues), { type: 3, data: { custom_id: "retry:sleep:date" }, message: { embeds: [] } }]) { slRefused.push(await send(dm("2", p))); slRefused.push(await send(dm("1", { ...p, guild_id: "g" }))); }
  check("/睡眠：太太、或在伺服器裡 → 指令、送表單、按鈕都拒絕且不碰後端", slRefused.length === 6 && slRefused.every(r => r.json.type === 4 && r.json.data.flags === 64 && r.sent.length === 0));
  const late = await send(dm("1", slSubmit(slValues)), { backend: { ok: false, error: "Error: 睡眠時數不合理" } });
  const lateRetry = late.sent[2].body;
  const lateAgain = await send(dm("1", { type: 3, data: { custom_id: lateRetry.components[0].components[0].custom_id }, message: { embeds: lateRetry.embeds } }));
  check("後端擋下 → 說明原因，另附只有本人看得到的重送按鈕，內容全部帶回", late.sent.length === 3 && late.sent[1].body.content === "⚠️ 睡眠時數不合理" && !late.sent[1].body.embeds && late.sent[2].method === "POST" && lateRetry.flags === 64 && JSON.stringify(fieldsOf(lateAgain)) === JSON.stringify({ ...slValues }), late.sent);
  check("沒收到回應或密鑰不符時不附重送按鈕（可能已寫入，或重送也沒用）", (await send(dm("1", slSubmit(slValues)), { backend: "down" })).sent.length === 2 && (await send(dm("1", slSubmit(slValues)), { backend: { ok: false, error: "unauthorized" } })).sent.length === 2);
  // 體組成截圖（數字都是假的）
  const card = (col, row, name, value) => { const x = col ? 520 : 75, y = 300 + row * 300; return [[name, x + 65, y, x + 200, y + 32], ...(value === undefined ? [] : [[value, x, y + 65, x + 120, y + 110]])]; };
  const shot = (...cards) => ({ width: 920, words: [["15:58", 90, 60, 200, 90], ...cards.flat()] });
  const one = (...c) => w.parseBodyImages([shot(card(...c))]).values;
  const shots = [
    shot(card(0, 0, "體重", "70.5kg"), card(1, 0, "ご體脂率", "22.0%"), card(0, 1, "骨骼肌重", "30.1kg"), card(1, 1, "骨骼肌率", "42.7%"), card(0, 2, "標準體重", "65.0kg"), card(1, 2, "內臟脂肪", "8"), card(0, 3, "體脂肪量")),
    shot(card(0, 0, "體脂肪量", "15.5kg"), card(1, 0, "去脂體重", "55.0kg"), card(0, 1, "扁軀幹肌肉量", "23.1kg"), card(1, 1, "%7右腿肌肉比率", "98.0%"), card(0, 2, "基礎代謝率", "1550kcal"), card(1, 2, "身體年齡", "40歲"), card(0, 3, "推測腰臀比", "0.9")),
  ];
  const wantBody = { weight: 70.5, bodyFat: 22, skeletalMuscle: 30.1, visceralFat: 8, fatMass: 15.5, muscleTrunk: 23.1, refLegR: 98, bmr: 1550, bodyAge: 40, whr: 0.9 };
  const sorted = o => JSON.stringify(Object.entries(o).sort());
  check("體組成判讀：圖示雜字黏在名稱前仍認得、相似名稱不混淆、被切掉的卡片略過、圖片順序不影響", [shots, [...shots].reverse()].every(x => sorted(w.parseBodyImages(x).values) === sorted(wantBody)), w.parseBodyImages(shots));
  check("體組成判讀：沒把握就不採用（標準體重認錯字、左手肌肉量認錯字、漏小數點、單位不符、逗號）", [[0, 0, "標淮體重", "65.0kg"], [0, 0, "左于肌肉量", "3.3kg"], [0, 0, "體重", "705kg"], [0, 0, "推測腰臀比", "09"], [0, 0, "體脂肪量", "22.0%"], [0, 0, "體重", "70,5kg"]].every(c => Object.keys(one(...c)).length === 0));
  const clash = w.parseBodyImages([shot(card(0, 0, "體重", "70.5kg")), shot(card(0, 0, "體重", "76.5kg"))]);
  check("體組成判讀：兩張截圖數字不同 → 不採用並點名；字詞拆開也接得回來", clash.values.weight === undefined && clash.conflicts.join() === "體重" && w.parseBodyImages([{ width: 920, words: [["體", 140, 300, 170, 332], ["重", 172, 300, 200, 332], ["kg", 180, 378, 210, 408], ["70", 75, 365, 120, 410], [".5", 122, 365, 160, 410]] }]).values.weight === 70.5);
  check("體組成核對：正常數值不提醒，對不起來才提醒", w.bodyWarnings({ weight: 70.5, bodyFat: 22, fatMass: 15.5, muscleMass: 52, muscleTrunk: 23 }).length === 0 && w.bodyWarnings({ weight: 70.5, bodyFat: 22, fatMass: 25.5, muscleMass: 82, fatTrunk: 30 }).length === 3);
  const codeFields = [...be.INBODY_FIELDS, ...be.INBODY_SEGMENT_FIELDS].filter(f => !["height", "bmi"].includes(f));
  const bodyCmd = { type: 2, data: { name: "體組成" } };
  const bodyForm = await send(dm("1", bodyCmd));
  check("/體組成：開表單，日期不預填、可一次選 10 張圖", bodyForm.json.type === 9 && bodyForm.json.data.components[0].component.value === undefined && bodyForm.json.data.components[1].component.type === 19 && bodyForm.json.data.components[1].component.max_values === 10);
  const url = "https://cdn.discordapp.com/ephemeral-attachments/1/2/a.png";
  const scanSubmit = date => ({ type: 5, data: { custom_id: "body|scan", resolved: { attachments: { 11: { url: url + "?1" }, 12: { url: url + "?2" } } }, components: [{ type: 18, component: { type: 4, custom_id: "date", value: date } }, { type: 18, component: { type: 19, custom_id: "images", values: ["11", "12"] } }] } });
  const scan = (date, images = shots) => send(dm("1", scanSubmit(date)), { backend: { ok: true, data: { images } } });
  const scanned = await scan("2026-12-30"), preview = scanned.sent[1].body;
  const labels = p => p.components[0].components.map(b => b.label).join();
  check("/體組成：送出 → 只給本人看，後端收到圖片網址；先列數值不寫入，未讀到的列出來", scanned.json.type === 5 && scanned.json.data.flags === 64 && scanned.sent.length === 2 && JSON.stringify(scanned.sent[0].body) === JSON.stringify({ action: "getBotImageText", urls: [url + "?1", url + "?2"], botKey: "k" }) && preview.embeds[0].title === "體組成 2026-12-30" && preview.embeds[0].fields[0].value.includes("體重：70.5") && preview.content.includes("未讀到") && preview.content.includes("蛋白質量") && labels(preview) === "確認登記,修改,取消", scanned.sent);
  const bodyPress = (step, p = preview, opts) => send(dm("1", { type: 3, data: { custom_id: "body|" + step }, message: { content: p.content, embeds: p.embeds } }), opts);
  const saved = await bodyPress("save");
  check("/體組成：按確認 → 送出的就是畫面上的數值，完成後數值從訊息消失", saved.sent[0].body.action === "addBotBody" && saved.sent[0].body.date === "2026-12-30" && sorted(saved.sent[0].body.values) === sorted(wantBody) && saved.sent[1].body.embeds.length === 0 && saved.sent[1].body.components.length === 0, saved.sent);
  check("/體組成：按確認 → 立刻顯示登記中並收起按鈕，不能連點", saved.json.type === 7 && saved.json.data.content.includes("登記中") && saved.json.data.components.length === 0, saved.json);
  const rejected = await bodyPress("save", preview, { backend: { ok: false, error: "Error: 測試擋下" } });
  check("/體組成：確認時被後端擋下 → 數值與按鈕改回原樣，並說明原因", rejected.sent.length === 3 && rejected.sent[1].method === "PATCH" && rejected.sent[1].body.content === preview.content && sorted(rejected.sent[1].body.embeds) === sorted(preview.embeds) && labels(rejected.sent[1].body) === "確認登記,修改,取消" && rejected.sent[2].method === "POST" && rejected.sent[2].body.flags === 64 && rejected.sent[2].body.content.includes("測試擋下"), rejected.sent);
  const editor = await bodyPress("edit"), editText = editor.json.data.components[1].component.value;
  check("/體組成：修改表單列出全部 26 項，名稱與 Code.gs 的欄位一一對應", editText.split("\n").length === 26 && sorted(w.parseBodyLines(editText).values) === sorted(wantBody) && sorted(Object.keys(w.parseBodyLines(editText.replace(/^(\S+).*$/gm, "$1 1")).values)) === sorted(codeFields));
  const edit = (date, values) => send(dm("1", { type: 5, data: { custom_id: "body|edited", components: [["date", date], ["values", values]].map(([k, value]) => ({ type: 18, component: { type: 4, custom_id: k, value } })) }, message: { embeds: preview.embeds } }));
  const fixed = (await edit("2026-12-29", editText.replace("體重 70.5", "體重：71.2").replace("身體年齡 40", "身體年齡 四十") + "\n備註 1")).json;
  check("/體組成：修改後重新核對，看不懂的那行不採用並點名，仍未寫入", fixed.type === 7 && fixed.data.embeds[0].title.endsWith("2026-12-29") && fixed.data.embeds[0].fields[0].value.includes("體重：71.2") && fixed.data.embeds[0].fields[0].value.includes("身體年齡：—") && fixed.data.content.includes("身體年齡 四十") && fixed.data.content.includes("備註 1"), fixed);
  const noDate = (await scan("12/30")).sent[1].body, noWeight = (await edit("2026-12-30", "體脂率 22")).json.data;
  check("/體組成：日期格式錯或沒有體重 → 沒有確認鈕，數值保留可修改", labels(noDate) === "修改,取消" && noDate.embeds[0].fields[0].value.includes("70.5") && labels(noWeight) === "修改,取消" && (await bodyPress("save", noDate)).sent.length === 0);
  const empty = await scan("2026-12-30", [shot()]), noVision = await send(dm("1", scanSubmit("2026-12-30")), { backend: { ok: false, error: "Error: 還沒設定 VISION_KEY" } });
  check("/體組成：不是體組成截圖、後端不能辨識 → 說明原因、沒有按鈕", empty.sent[1].body.content.includes("找不到體組成") && noVision.sent[1].body.content.includes("VISION_KEY") && !empty.sent[1].body.components && !noVision.sent[1].body.components);
  check("/體組成：確認時沒收到回應 → 請人到健康頁看", (await bodyPress("save", preview, { backend: "down" })).sent[1].body.content.includes("健康頁"));
  check("/體組成：取消 → 不碰後端，數值消失", (await bodyPress("cancel")).sent.length === 0 && (await bodyPress("cancel")).json.data.embeds.length === 0);
  const bodyRefused = [];
  for (const p of [bodyCmd, scanSubmit("2026-12-30"), ...["save", "edit"].map(x => ({ type: 3, data: { custom_id: "body|" + x }, message: { embeds: preview.embeds } }))]) { bodyRefused.push(await send(dm("2", p))); bodyRefused.push(await send(dm("1", { ...p, guild_id: "g" }))); }
  check("/體組成：太太、或在伺服器裡 → 全部拒絕且不碰後端", bodyRefused.length === 8 && bodyRefused.every(x => x.json.type === 4 && x.json.data.flags === 64 && x.sent.length === 0));
  // 帳單（數字都是假的）。每行 [x, y, 文字]，tilt 是照片的傾斜
  const paper = (rows, tilt = 0.04) => ({ width: 2000, words: rows.flatMap(([x, y, text]) => {
    let at = x;
    return (text.match(/[\d,.]+|[A-Za-z]+|[^\dA-Za-z]/g) || []).map(t => {
      const size = [...t].reduce((n, ch) => n + (ch.charCodeAt(0) > 255 ? 30 : 15), 0), top = y + (at + size / 2) * tilt;
      at += size;
      return [t, at - size, Math.round(top), at, Math.round(top + 30)];
    });
  }) });
  const electricBill = [[100, 60, "應繳總金額"], [900, 60, "繳費資訊"], [100, 100, "****3600元"], [100, 200, "電價種類："], [500, 200, "非營業用"], [100, 240, "用電地址：某某路1號"], [100, 280, "底度"], [700, 280, "40"], [100, 320, "經常度數"], [685, 320, "800"], [100, 360, "公共分攤戶數"], [700, 360, "50"],
    [900, 200, "流動電費"], [1300, 200, "3500.2元"], [900, 300, "應繳總金額"], [1300, 300, "3,600元"], [1500, 240, "應繳總金額"], [1800, 240, "3,600"], [1500, 300, "當期每度平均電價"], [1800, 300, "4.50元"], [100, 800, "計費期間："], [400, 800, "115/06/17至115/08/16"]];
  const waterBill = [[1000, 40, "115年09月"], [100, 200, "用水地址：某某路1號"], [100, 300, "水表號碼："], [800, 300, "C12345"], [100, 340, "本期用水度數："], [900, 340, "25"], [100, 380, "本戶分攤總表度/戶數："], [800, 380, "2/戶數50"], [100, 420, "總用水度數"], [900, 440, "27"], [100, 460, "TotalDegrees："], [100, 500, "用水計費期間"], [640, 520, "1150704/1150903"], [100, 540, "Duration："], [100, 580, "下次抄表/收費日期："], [640, 580, "1151104/1151111"],
    [1100, 300, "水費項目小計："], [1700, 300, "356.0"], [1100, 340, "代徵費款小計："], [1700, 340, "100.0"], [1100, 380, "應繳總金額(元)TotalAmountDue："], [1700, 380, "456.0"]];
  const gasBill = [[100, 200, "裝置地址：某某路1號"], [100, 260, "收費年月：115年10月"], [1000, 260, "去年同期計費度：22"], [100, 320, "上期累計度：100S"], [550, 320, "本期累計度：120S"], [1000, 320, "本期計費度：20"], [100, 380, "上期計費日：115年07月24日"], [550, 380, "本期計費日：115年09月25日"], [100, 500, "基本費"], [500, 500, "200"], [100, 540, "從量費"], [500, 540, "212"], [100, 580, "調整價差"], [530, 580, "0"], [100, 700, "應繳總金額(元)"], [450, 700, "：412"]];
  const swap = (rows, from, to) => rows.map(([x, y, t]) => [x, y, t === from ? to : t]);
  const read1 = (rows, tilt) => w.parseBillImage(paper(rows, tilt));
  const want3 = [[electricBill, { type: "electric", month: "2026-08", months: "2", amount: "3600", usage: "800" }], [waterBill, { type: "water", month: "2026-09", months: "2", amount: "456", usage: "27" }], [gasBill, { type: "gas", month: "2026-10", months: "2", amount: "412", usage: "20" }]];
  check("帳單判讀：水、電、瓦斯，平放與歪斜都讀對，驗算過就沒有提醒", want3.every(([rows, v]) => [-0.1, -0.03, 0, 0.04, 0.1].every(t => { const r = read1(rows, t); return JSON.stringify(r.values) === JSON.stringify(v) && !r.notes.length; })), want3.map(([rows]) => read1(rows)));
  const off = (rows, from, to) => read1(swap(rows, from, to));
  const wrongE = off(electricBill, "800", "820"), wrongW = off(waterBill, "27", "21"), wrongG = off(gasBill, "本期計費度：20", "本期計費度：26"), wrongA = off(waterBill, "456.0", "466.0"), wrongM = off(gasBill, "收費年月：115年10月", "收費年月：115年01月");
  check("帳單判讀：認錯一個字 → 驗算不過就不採用並說明，不會填錯", [wrongE, wrongW, wrongG].every(r => r.values.usage === "" && r.notes.join().includes("用量讀到")) && wrongA.values.amount === "" && wrongM.values.month === "", [wrongE, wrongW, wrongG, wrongA, wrongM]);
  check("帳單判讀：同一個金額印兩次卻讀到不同數字 → 不採用", off([...electricBill, [1500, 400, "應繳總金額"], [1800, 400, "3,500"]], "", "").values.amount === "");
  check("帳單判讀：瓦斯含設備費 → 提醒改成用量相關的金額，不自動扣", (r => r.values.amount === "1412" && r.notes.join().includes("412"))(off(gasBill, "：412", "：1412")));
  check("帳單判讀：沒有數字可以驗算 → 提醒特別核對", off(electricBill, "4.50元", "").notes.join().includes("特別核對"));
  const billCmd = { type: 2, data: { name: "帳單" } };
  const billUp = await send(dm("1", billCmd));
  check("/帳單：開上傳表單，一次一張", billUp.json.type === 9 && billUp.json.data.components[0].component.type === 19 && billUp.json.data.components[0].component.max_values === 1);
  const billScan = { type: 5, data: { custom_id: "bill|scan", resolved: { attachments: { 11: { url } } }, components: [{ type: 18, component: { type: 19, custom_id: "images", values: ["11"] } }] } };
  const scanBill = rows => send(dm("1", billScan), { backend: { ok: true, data: { images: [paper(rows)] } } });
  const billSeen = await scanBill(waterBill), bp1 = billSeen.sent[1].body;
  check("/帳單：先列數值不寫入、只給本人看，照片上的地址不出現", billSeen.json.data.flags === 64 && billSeen.sent.length === 2 && billSeen.sent[0].body.action === "getBotImageText" && labels(bp1) === "確認登記,修改,取消" && JSON.stringify(bp1.embeds[0].fields.map(f => f.value)) === '["水費","2026-09","2","456","27"]' && !JSON.stringify(bp1).includes("某某路"), bp1);
  const unknown = await scanBill([[100, 100, "電信費帳單"], [100, 200, "應繳總金額"], [500, 200, "499"]]);
  check("/帳單：不是水電瓦斯 → 說明、沒有按鈕", unknown.sent[1].body.content.includes("認不出") && !unknown.sent[1].body.components);
  const billPress = (step, p = bp1, opts) => send(dm("1", { type: 3, data: { custom_id: "bill|" + step }, message: { content: p.content, embeds: p.embeds } }), opts);
  const billSave = await billPress("save");
  check("/帳單：按確認 → 立刻收起按鈕，送出畫面上的數值，完成後數值消失", billSave.json.type === 7 && billSave.json.data.components.length === 0 && sorted(billSave.sent[0].body) === sorted({ action: "addBotBill", type: "water", billingMonth: "2026-09", months: "2", amount: "456", usage: "27", replace: false, botKey: "k" }) && billSave.sent[1].body.embeds.length === 0, billSave.sent);
  const dup = (await billPress("save", bp1, { backend: { ok: true, data: { existing: { amount: 300, usage: "" } } } })).sent[1].body;
  const renew = await billPress("replace", dup);
  check("/帳單：這個月已記過 → 列出原本的數值再問一次，按更新才帶 replace", labels(dup) === "更新那一筆,修改,取消" && dup.content.includes("金額 300") && !dup.content.includes("用量 ，") && renew.sent[0].body.replace === true && renew.sent[0].body.amount === "456", dup);
  const billNo = await billPress("save", bp1, { backend: { ok: false, error: "Error: 測試擋下" } });
  check("/帳單：被後端擋下 → 數值與按鈕改回來並說明", labels(billNo.sent[1].body) === "確認登記,修改,取消" && billNo.sent[1].body.embeds[0].fields.length === 5 && billNo.sent[2].body.content.includes("測試擋下"));
  check("/帳單：確認時沒收到回應 → 請人到帳單頁看", (await billPress("save", bp1, { backend: "down" })).sent[1].body.content.includes("帳單頁"));
  const billEdit = await billPress("edit");
  check("/帳單：修改表單帶入畫面上的數值", JSON.stringify(fieldsOf(billEdit)) === JSON.stringify({ type: "water", month: "2026-09", months: "2", amount: "456", usage: "27" }));
  const billFix = v => send(dm("1", { type: 5, data: { custom_id: "bill", components: Object.entries({ type: "gas", month: "2026-10", months: "2", amount: "412", usage: "", ...v }).map(([k, x]) => ({ type: 18, component: k === "type" ? { type: 3, custom_id: k, values: [x] } : { type: 4, custom_id: k, value: x } })) }, message: { embeds: bp1.embeds } }));
  const fixedBill = await billFix({}), badBill = await billFix({ month: "10月" }), noValue = await billFix({ amount: "" });
  check("/帳單：修改後重新核對、不碰後端；格式錯或沒有金額也沒有用量 → 沒有確認鈕", fixedBill.json.type === 7 && fixedBill.sent.length === 0 && labels(fixedBill.json.data) === "確認登記,修改,取消" && fixedBill.json.data.content.includes("未讀到：用量") && [badBill, noValue].every(r => labels(r.json.data) === "修改,取消") && (await billPress("save", badBill.json.data)).sent.length === 0);
  check("/帳單：取消 → 不碰後端，數值消失", (r => r.sent.length === 0 && r.json.data.embeds.length === 0)(await billPress("cancel")));
  const billRefused = [];
  for (const p of [billCmd, billScan, ...["save", "replace", "edit"].map(x => ({ type: 3, data: { custom_id: "bill|" + x }, message: { embeds: bp1.embeds } }))]) { billRefused.push(await send(dm("2", p))); billRefused.push(await send(dm("1", { ...p, guild_id: "g" }))); }
  check("/帳單：太太、或在伺服器裡 → 全部拒絕且不碰後端", billRefused.length === 10 && billRefused.every(x => x.json.type === 4 && x.json.data.flags === 64 && x.sent.length === 0));
  // 行程衝突：提示 → 按鈕 → 表單
  const cf = { id: "11111111-2222-3333-4444-555555555555", title: "看牙醫", date: "2027-01-05", time: "19:00", endTime: "20:00", recurring: false };
  const ask = async (conflicts, v = evForm) => (await submit("1", "event", v, { backend: { ok: true, data: { messages: ["⚠️ 衝突"], conflicts } } })).sent[1];
  const prompt = await ask([cf]);
  const buttons = prompt.body.components[0].components;
  check("衝突提示：改寫原訊息、看得到要新增的那筆、三顆按鈕", prompt.method === "PATCH" && prompt.body.flags === 0 && prompt.body.embeds[0].fields.some(x => x.value === "看牙醫") && buttons.map(x => x.label).join() === "更改原有行程,都保留,取消" && buttons.every(x => x.custom_id.length <= 100));
  const many2 = await ask([cf, { ...cf, id: "b", title: "開會" }, { ...cf, id: "c", recurring: true }, { ...cf, id: "d" }, { ...cf, id: "e" }]);
  const onlyRecurring = await ask([{ ...cf, recurring: true }]);
  check("衝突提示：多筆時按鈕寫明是哪一筆、最多 5 顆；循環行程沒有更改按鈕並說明去網頁改", many2.body.components[0].components.length === 5 && many2.body.components[0].components[1].label === "更改「開會」" && onlyRecurring.body.components[0].components.length === 2 && onlyRecurring.body.content.includes("網頁"));
  const click = (customId, extra = {}, opts) => send({ application_id: "app", token: "tok", member: { user: { id: "2" } }, message: { id: "msg1", embeds: prompt.body.embeds }, type: 3, data: { custom_id: customId }, ...extra }, opts);
  const same = { title: "看牙醫", date: "2027-01-05", time: "19:00", endTime: "20:30", owner: "me", promptId: "msg1" };
  const keep = await click("conflict|keep");
  const pick = (o, keys) => JSON.stringify(Object.fromEntries(keys.map(k => [k, o[k]])));
  check("都保留：帶回原本填的內容強制新增，完成後按鈕消失", keep.json.type === 6 && keep.sent[0].body.action === "addBotEvent" && keep.sent[0].body.force === true && pick(keep.sent[0].body, Object.keys(same)) === JSON.stringify(same) && keep.sent[1].method === "PATCH" && keep.sent[1].body.components.length === 0 && keep.sent[1].body.embeds.length === 0, keep.sent);
  const cancel = await click("conflict|cancel");
  check("取消：不碰後端，按鈕消失", cancel.json.type === 7 && cancel.sent.length === 0 && cancel.json.data.components.length === 0);
  const moveForm = await click(buttons[0].custom_id);
  check("更改原有行程：表單只有日期與時間，帶入原行程的", moveForm.json.type === 9 && JSON.stringify(fieldsOf(moveForm)) === JSON.stringify({ date: "2027-01-05", time: "19:00-20:00" }));
  const submitMove = (time, opts) => click("", { type: 5, data: { custom_id: moveForm.json.data.custom_id, components: [["date", "2027-01-06"], ["time", time]].map(([k, value]) => ({ type: 18, component: { type: 4, custom_id: k, value } })) } }, opts);
  const mv = await submitMove("1000-1100");
  const want = { action: "moveBotEvent", moveId: cf.id, moveDate: "2027-01-06", moveTime: "10:00", moveEndTime: "11:00", fromDate: "2027-01-05", fromTime: "19:00", fromEndTime: "20:00", ...same };
  check("更改原有行程：送出時帶原行程的新舊時間與要新增的那筆", mv.json.type === 6 && pick(mv.sent[0].body, Object.keys(want)) === JSON.stringify(want) && !mv.sent[0].body.force, mv.sent[0]);
  const mvBad = await submitMove("2500");
  const mvRejected = await submitMove("1000", { backend: { ok: false, error: "Error: 原有行程剛才被改過了" } });
  const mvDown = await submitMove("1000", { backend: "down" });
  check("更改原有行程：格式錯不碰後端；後端擋下時按鈕保留、只跟按的人說；沒回應就收掉按鈕並請人先查", mvBad.sent.length === 0 && mvBad.json.data.flags === 64 && mvRejected.sent.length === 2 && mvRejected.sent[1].method === "POST" && mvRejected.sent[1].body.flags === 64 && mvDown.sent[1].method === "PATCH" && mvDown.sent[1].body.components.length === 0 && mvDown.sent[1].body.content.includes("先用 /行程 查"));
  check("衝突按鈕：其他人按 → 拒絕", (await click("conflict|keep", { member: { user: { id: "999" } } })).sent.length === 0);
  check("其他人送表單 → 拒絕", (await submit("999", "event", evForm)).sent.length === 0);
  // 找店
  const G = (name, rating, userRatingCount, openNow, extra) => ({ displayName: { text: name }, rating, userRatingCount, currentOpeningHours: { openNow, weekdayDescriptions: ["日", "一", "二", "三", "四", "五", "六"].map(d => `星期${d}: 11:00 – 2${"日一二三四五六".indexOf(d)}:00`) }, businessStatus: "OPERATIONAL", types: ["ramen_restaurant", "food"], googleMapsUri: "https://maps.google.com/?cid=1", ...extra });
  const placeCmd = (name, options, extra) => ({ ...cmd("2"), channel_id: "c1", data: { name, options: Object.entries(options).map(([k, value]) => ({ name: k, value })) }, ...extra });
  const google = [G("少評論", 5, 5, true), G("休息的名店", 4.8, 3000, false), G("好店*", 4.5, 900, true, { priceRange: { startPrice: { currencyCode: "TWD", units: "200" }, endPrice: { units: "400" } } }), G("普通", 4.1, 200, true), G("倒了", 4.9, 5000, true, { businessStatus: "CLOSED_PERMANENTLY" })];
  env.GOOGLE_MAPS_KEY = "gkey";
  const find = await send(placeCmd("找店", { 地點: "民生社區" }), { google: Response.json({ places: google }) });
  const gReq = find.sent.find(r => r.url.includes("places.googleapis")), botReq = find.sent.find(r => r.url.startsWith(env.APPS_SCRIPT_URL));
  const said = find.sent.filter(r => r.url.includes("discord.com")).map(r => r.body.content);
  check("/找店：沒填想找什麼＝餐廳，只打一次 Google，同時查存過的店", find.json.type === 5 && find.sent.filter(r => r.url.includes("googleapis")).length === 1 && gReq.body.textQuery === "民生社區 餐廳" && botReq.body.action === "getBotPlaces" && botReq.body.includeVisited === true && said.length === 4 && said[1] === "A" && said[3].includes("Google Maps"), said);
  const last = said[3];
  check("/找店：營業中優先、評論太少與已歇業的不列、價格與今天營業時間、特殊符號不變成格式", last.indexOf("好店\\*") < last.indexOf("普通") && last.indexOf("普通") < last.indexOf("休息的名店") && !last.includes("少評論") && !last.includes("倒了") && last.includes("$200–400") && (last.match(/(營業中|休息中) 11:00/g) || []).length === 3 && last.includes("**[好店\\*](<https://maps.google.com/?cid=1>)**\n⭐ 4.5（900 則）｜$200–400｜營業中 11:00"), last);
  const spots = [...google, G("台北市民生社區", 4.9, 9000, true, { types: ["community_center"] }), G("某公園", 4.9, 8000, true, { types: ["park"] })];
  const listed = async options => (await send(placeCmd("找店", options), { google: Response.json({ places: spots }) })).sent.map(r => r.body.content || "").join();
  const [food, sights] = [await listed({ 地點: "民生社區" }), await listed({ 地點: "民生社區", 想找什麼: "景點" })];
  check("/找店：沒指定時只列吃的；找景點時不列地點本身", food.includes("好店") && !food.includes("台北市民生社區") && !food.includes("某公園") && sights.includes("某公園") && !sights.includes("台北市民生社區"));
  const ordered = [...Array.from({ length: 10 }, (_, i) => G("燒肉" + i, 4.2, 300, true)), G("高分火鍋", 4.9, 9000, true)];
  const top5 = async options => (await send(placeCmd("找店", options), { google: Response.json({ places: ordered }) })).sent.map(r => r.body.content || "").join();
  check("/找店：有填想找什麼時只從最相關的 10 間挑，沒填時全部比評分", !(await top5({ 地點: "大直", 想找什麼: "燒肉" })).includes("高分火鍋") && (await top5({ 地點: "大直" })).includes("高分火鍋"));
  check("/找店：高評價不到 3 間時放寬並說明", w.rankPlaces(google.slice(0, 2)).relaxed && w.rankPlaces(google.slice(0, 2)).top.length === 2);
  const wide = await send(placeCmd("找店", { 地點: "台".repeat(50) }), { google: Response.json({ places: Array.from({ length: 20 }, () => G("*".repeat(200), 4.5, 900, true, { shortFormattedAddress: "_".repeat(200), googleMapsUri: "https://maps.google.com/?" + "x".repeat(300) })) }) });
  check("/找店：內容很長時每則仍在 Discord 上限內", wide.sent.filter(r => r.url.includes("discord.com")).every(r => r.body.content.length <= 2000));
  const quota = (await send(placeCmd("找店", { 地點: "民生社區" }), { google: new Response("{}", { status: 429 }) })).sent.map(r => r.body.content || "").join();
  const half = (await send(placeCmd("找店", { 地點: "民生社區" }), { backend: "down", google: Response.json({ places: google }) })).sent.map(r => r.body.content || "").join();
  delete env.GOOGLE_MAPS_KEY;
  const noKey = await send(placeCmd("找店", { 地點: "民生社區" }));
  check("/找店：額度用完、後端連不上、沒設金鑰時，另一邊照常顯示", quota.includes("次數用完") && quota.includes("A") && half.includes("連不上後端") && half.includes("好店") && !noKey.sent.some(r => r.url.includes("googleapis")) && noKey.sent.some(r => r.body.content === "A"));
  const mine = await send(placeCmd("想吃的店", { 想找什麼: "拉麵" }));
  check("/想吃的店：只查後端", mine.sent[0].body.keyword === "拉麵" && mine.sent[0].body.area === "" && !mine.sent[0].body.includeVisited && !mine.sent.some(r => r.url.includes("googleapis")));
  const plForm = await send(placeCmd("新增想吃的店", {}));
  const plValues = { name: "戊燒肉", region: "台北市 中山區", tags: "燒肉、聚餐", note: "", mapUrl: "戊燒肉 https://maps.app.goo.gl/abc" };
  const plSent = await submit("2", "place", plValues);
  const plBad = await submit("2", "place", { ...plValues, mapUrl: "戊燒肉" });
  check("/新增想吃的店：開 5 欄表單，分享內容只取網址，沒有網址時可修正重送", plForm.json.type === 9 && plForm.json.data.components.length === 5 && plForm.json.data.components.every(c => (c.description || "").length <= 100) && plSent.sent[0].body.action === "addBotPlace" && plSent.sent[0].body.mapUrl === "https://maps.app.goo.gl/abc" && plSent.sent[0].body.region === "台北市 中山區" && plBad.sent.length === 0 && fieldsOf(await press(plBad)).name === "戊燒肉");
  check("/新增想吃的店：後端沒回應 → 請人用 /想吃的店 查", (await submit("2", "place", plValues, { backend: "down" })).sent[1].body.content.includes("先用 /想吃的店 查"));
  Object.assign(env, { PLACES_CHANNEL_ID: "c1", CALENDAR_CHANNEL_ID: "c2" });
  const astray = [await send(placeCmd("找店", { 地點: "x" }, { channel_id: "c2" })), await send(placeCmd("想吃的店", {}, { channel_id: "c2" })), await send(placeCmd("行程", {}))];
  check("頻道限制：用錯頻道只提示本人該去哪、不查資料；對的頻道與私訊指令照常", astray.every((r, i) => r.sent.length === 0 && r.json.data.flags === 64 && r.json.data.content.includes(i < 2 ? "<#c1>" : "<#c2>")) && (await send(placeCmd("想吃的店", {}))).sent.length > 0 && (await send(dm("1", { type: 2, data: { name: "血壓" } }))).json.type === 9);
  delete env.PLACES_CHANNEL_ID; delete env.CALENDAR_CHANNEL_ID;
  check("新增時後端沒回應 → 請人先查，不叫人直接重試", (await submit("1", "event", evForm, { backend: "down" })).sent[1].body.content.includes("先用 /行程 查"));
  const range = t => JSON.stringify(w.parseTimeRange(t));
  check("時間解析", range("") === '{"time":"","endTime":""}' && range("11:00-1500") === '{"time":"11:00","endTime":"15:00"}' && range("1900") === '{"time":"19:00","endTime":""}' && range("900-1030") === '{"time":"09:00","endTime":"10:30"}' && range("19-21") === '{"time":"19:00","endTime":"21:00"}' && range("9:00") === '{"time":"09:00","endTime":""}' && range("19:00 ~ 20:30") === '{"time":"19:00","endTime":"20:30"}' && ["20:00-19:00", "19:00-19:00", "24:00", "2500", "19:60", "1960", "19:00-", "-19:00", "9-10-11", "19000", "7點"].every(t => w.parseTimeRange(t) === null));
}

checkDiscordWorker().catch(err => check("Discord Worker 檢查執行失敗：" + err.message, false)).then(() => {
  console.log(failed ? `\n${failed} 項失敗` : "\n全部通過");
  process.exit(failed ? 1 : 0);
});
