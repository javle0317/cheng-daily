// ====== 訓練頁「今日」分頁：睡眠登記 ======
// 獨立一張卡片，不放在評估卡裡：評估卡在存完紀錄、休息日、沒有進行中計畫時會隱藏，睡眠每天都要能記。
// 寫入走 addDailyHealth（只送 sleep；後端會順便幫「今日健康」習慣打卡），刪除走 deleteSleep。
// 缺資料一律是「未記錄」，不當 0。

// ---- 純邏輯（回歸檢查會單獨載入這一段）----
function hhmmToMin(t) {
  const m = /^(\d{2}):(\d{2})$/.exec(String(t || ""));
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

// 從 start 到 wake 的睡眠時數（跨午夜 +24h；後端 sleepHours_ 是同一套規則，後端的值才是存進 Sheet 的）
function sleepHoursOf(start, wake) {
  const a = hhmmToMin(start), b = hhmmToMin(wake);
  if (a === null || b === null) return null;
  let diff = b - a;
  if (diff <= 0) diff += 24 * 60;
  return Math.round((diff / 60) * 100) / 100;
}

// 上床時間的平均：換成從 18:00 起算的分鐘數再平均，才不會被午夜切斷；沒有紀錄回傳 null
function avgBedtime(records) {
  const mins = records.map(r => hhmmToMin(r.bedtime)).filter(v => v !== null).map(m => (m < 18 * 60 ? m + 6 * 60 : m - 18 * 60));
  if (!mins.length) return null;
  const total = Math.round(mins.reduce((a, b) => a + b, 0) / mins.length + 18 * 60) % (24 * 60);
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

// 到 endDate 為止 7 天（含當天）的摘要；只算有記的日子，整週沒記回傳空字串
function sleepWeekText(records, endDate) {
  const start = trDateAdd(endDate, -6);
  const rows = records.filter(r => String(r.date) >= start && String(r.date) <= endDate);
  if (!rows.length) return "";
  const hours = rows.filter(r => r.hours !== "" && r.hours != null).map(r => Number(r.hours)).filter(Number.isFinite);
  const bed = avgBedtime(rows);
  return [`近 7 天記了 ${rows.length} 天`,
    hours.length ? `平均 ${Math.round((hours.reduce((a, b) => a + b, 0) / hours.length) * 10) / 10} 小時` : "",
    bed ? `平均上床 ${bed}` : ""].filter(Boolean).join("・");
}

// ====== UI ======
// type="time" 換成 24 小時制下拉（shared.js），要在綁事件之前換
initTimeSelects();
const trSl = { editing: false };
const slTrue = v => v === true || v === "true" || v === "TRUE";

// 每次 render() 都會呼叫；看以前的紀錄、未來的日子不顯示
function renderSleepCard() {
  const ds = tr.date, today = todayStr();
  const show = (tr.tab === "day" || !tr.program) && !tr.viewId && ds <= today;
  $t("trSleepCard").classList.toggle("hidden", !show);
  if (!show) return;
  const s = sleepFor(ds);
  // 沒有進行中的計畫時沒有「‹ ›」換日列，改用這裡的日期欄
  $t("trSlDateRow").classList.toggle("hidden", !!tr.program);
  $t("trSlDate").max = today;
  $t("trSlDate").value = ds;
  const form = $t("trSleepForm");
  if (form.dataset.date !== ds) { trSl.editing = false; fillSleepForm(ds); } // 同一天重畫不重填，免得丟掉還沒存的輸入
  form.classList.toggle("hidden", !!s && !trSl.editing);
  $t("trSlSaved").classList.toggle("hidden", !s || trSl.editing);
  if (s) {
    $t("trSlText").textContent = [`${s.hours !== "" ? `${s.hours} 小時` : "時數未記錄"}（${s.bedtime} → ${s.wakeTime}）`,
      s.quality !== "" ? `品質 ${s.quality}/5` : "", s.energy !== "" ? `精神 ${s.energy}/10` : "",
      s.cpap ? `CPAP ${s.cpap === "yes" ? "有戴" : "沒戴"}` : "", s.note || ""].filter(Boolean).join("・");
  }
  const week = sleepWeekText(tr.sleep, ds);
  $t("trSlWeek").textContent = week;
  $t("trSlWeek").classList.toggle("hidden", !week);
}

function fillSleepForm(ds) {
  const s = sleepFor(ds);
  $t("trSleepForm").dataset.date = ds;
  $t("trSlBed").value = s ? s.bedtime : "";
  $t("trSlWake").value = s ? s.wakeTime : "";
  $t("trSlAsleep").value = s ? s.sleepTime : "";
  $t("trSlQuality").value = s ? String(s.quality) : "";
  $t("trSlEnergy").value = s ? String(s.energy) : "";
  $t("trSlCpap").value = s ? s.cpap : "";
  $t("trSlNap").checked = !s || slTrue(s.nap); // 還沒記錄的日子預設勾選
  $t("trSlNote").value = s ? s.note : "";
  updateSleepPreview();
}

function updateSleepPreview() {
  const bed = $t("trSlBed").value, wake = $t("trSlWake").value, asleep = $t("trSlAsleep").value;
  const h = bed && wake ? sleepHoursOf(asleep || bed, wake) : null;
  $t("trSlPreview").textContent = h === null ? "" : h > 16 ? "⚠️ 睡眠超過 16 小時，請確認上床與起床時間" : `約 ${h} 小時（${asleep ? "從入睡算起" : "從上床算起"}）`;
}

// 套用後端回來的睡眠。只重畫睡眠卡片與評估，不整頁重畫：整頁重畫會把還沒存的訓練紀錄還原。
// 評估建議若跟著變，回到建議的選項（跟改評估輸入一樣）。
function applySleep(list, ds) {
  const suggested = () => (tr.ready[ds] ? decideReadiness(readinessInput(ds)).decision : ""); // 沒有計畫時不會有評估輸入
  const before = suggested();
  tr.sleep = list || [];
  const changed = suggested() !== before;
  if (changed) tr.ready[ds].choice = "";
  const form = $t("trSleepForm");
  if (form.dataset.date === ds) { trSl.editing = false; form.dataset.date = ""; } // 重新從資料帶；等回應時已換到別天就不動那天的輸入
  renderSleepCard();
  if (tr.date !== ds || $t("trReadyCard").classList.contains("hidden")) return;
  const day = dayOn(ds);
  renderReadiness(day, sessionOn(ds));
  if (changed) onReadyChange();
}

$t("trSleepForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const form = e.target, ds = form.dataset.date;
  const bed = $t("trSlBed").value, wake = $t("trSlWake").value;
  if (!bed || !wake) { showToast("要填上床與起床時間", { error: true }); return; }
  const sleep = {
    bedtime: bed, wakeTime: wake, sleepTime: $t("trSlAsleep").value, quality: $t("trSlQuality").value,
    energy: $t("trSlEnergy").value, cpap: $t("trSlCpap").value, nap: $t("trSlNap").checked, note: $t("trSlNote").value.trim(),
  };
  setFormBusy(form, true);
  try {
    const data = await trWrite("addDailyHealth", { date: ds, sleep: JSON.stringify(sleep) });
    applySleep(data.sleep, ds);
    showToast("睡眠已儲存");
  } catch (err) {
    showToast("儲存失敗：" + err.message, { error: true });
  } finally {
    setFormBusy(form, false);
  }
});

$t("trSlEdit").addEventListener("click", () => { trSl.editing = true; fillSleepForm(tr.date); renderSleepCard(); });
$t("trSlDelete").addEventListener("click", () => {
  const ds = tr.date, s = sleepFor(ds);
  if (!s) return;
  withRowLock($t("trSlSaved"), async () => {
    if (!(await showConfirm(`確定刪除 ${fmtDay(ds)} 的睡眠紀錄？`))) return;
    try {
      applySleep(await trWrite("deleteSleep", { id: s.id }), ds);
      showToast("已刪除睡眠紀錄");
    } catch (err) {
      showToast("刪除失敗：" + err.message, { error: true });
    }
  });
});
$t("trSlDate").addEventListener("change", () => {
  const v = $t("trSlDate").value;
  if (v && v <= todayStr()) tr.date = v;
  renderSleepCard();
});
["trSlBed", "trSlWake", "trSlAsleep"].forEach(id => $t(id).addEventListener("input", updateSleepPreview));
