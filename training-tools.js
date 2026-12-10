// ====== 訓練頁「工具」分頁：簡單反應測試、四方向選擇反應、拋接計數器 ======
// 統計與指令排程在 training-stats.js（純函式、回歸檢查會測）；這裡只有畫面與計時。
// 計時一律用時間戳（performance.now／事件的 timeStamp）算，不靠 setInterval 累加；離開畫面或切到背景就中斷這一次（不計成績）。
// 這些都是「螢幕點擊」與「自己數的次數」：不是測得的肢體反應時間，也不是球場反應能力。
// 載入順序：在 training.js 之後（用到它的 tr／$t／applyTraining／render；頂層只綁事件，函式都等登入後才被呼叫）。
// 已知限制（不特別處理）：iPhone 沒有震動、鎖屏不會響。存檔：addReactionLog（ReactionLog 分頁）。

const trTool = {
  tool: "simple",
  rt: { phase: "idle", times: [], falseStarts: 0, timer: 0, t0: null, last: null },
  ch: { level: "easy", phase: "idle", schedule: [], t0: 0, timer: 0, shown: 0, commands: 0 },
  ca: { item: "C1", seconds: 30, phase: "idle", t0: 0, timer: 0, log: [], saveSec: 30 },
};
const trToolEsc = v => escapeHtml(String(v));
const trToolNow = () => (typeof performance !== "undefined" ? performance.now() : Date.now());

function stopTools() {
  const { rt, ch, ca } = trTool;
  trReleaseAwake();
  try { speechSynthesis.cancel(); } catch (e) { /* ignore */ }
  clearTimeout(rt.timer); clearInterval(ch.timer); clearInterval(ca.timer);
  if (rt.phase === "waiting" || rt.phase === "go") { rt.phase = "interrupted"; }
  if (ch.phase === "countdown" || ch.phase === "run") { ch.phase = "idle"; }
  if (ca.phase === "countdown" || ca.phase === "run") { ca.phase = "idle"; ca.log = []; }
}
document.addEventListener("visibilitychange", () => {
  if (document.hidden && typeof tr !== "undefined" && tr.tab === "tools") { stopTools(); renderTools(); }
});

function renderTools() {
  $t("trToolsCard").classList.remove("hidden");
  $t("trToolsSound").textContent = soundOn() ? "聲音：開（點一下關）" : "聲音：關（點一下開）";
  document.querySelectorAll("#trToolSwitch .seg-btn").forEach(b => b.classList.toggle("on", b.dataset.tool === trTool.tool));
  ["simple", "choice", "catch"].forEach(k => $t("trTool-" + k).classList.toggle("hidden", k !== trTool.tool));
  if (trTool.tool === "simple") { rtRender(); renderRtHistory(); }
  if (trTool.tool === "choice") { chRender(); renderChHistory(); }
  if (trTool.tool === "catch") { caRender(); renderCaHistory(); }
}
$t("trToolsBack").addEventListener("click", () => { stopTools(); location.hash = "day=" + tr.date; });
$t("trToolsSound").addEventListener("click", () => { try { localStorage.setItem(SOUND_KEY, soundOn() ? "off" : "on"); } catch (err) { /* ignore */ } renderTools(); });
$t("trToolSwitch").addEventListener("click", e => {
  const b = e.target.closest(".seg-btn"); if (!b || b.dataset.tool === trTool.tool) return;
  stopTools();
  trTool.tool = b.dataset.tool;
  renderTools();
});

// ---- 歷史列表（共用）----
function toolHistoryList(rows, text, empty) {
  if (!rows.length) return `<p class="tr-info-line">${empty}</p>`;
  return `<ul class="tr-hist">${rows.slice().reverse().slice(0, 10).map(r => `<li data-lock-key="reaction-${trToolEsc(r.id)}"><span>${text(r)}</span><button type="button" class="ghost-btn tr-hist-del" data-del="${trToolEsc(r.id)}" aria-label="刪除這筆">刪除</button></li>`).join("")}</ul>`;
}
document.querySelector(".tr-tools").addEventListener("click", async e => {
  const b = e.target.closest("[data-del]"); if (!b) return;
  if (!(await showConfirm("刪掉這筆紀錄？"))) return;
  await withRowLock(b, async () => {
    try { applyTraining(await api("deleteReactionLog", { id: b.dataset.del })); render(); showToast("刪掉了"); }
    catch (err) { showToast("刪除失敗：" + err.message, { error: true }); }
  });
});
const toolRate = r => { const p = reactionRate(r); return p === null ? "" : `（成功率 ${p}%）`; };
const toolDate = r => trToolEsc(String(r.date).slice(5).replace("-", "/"));

// ====== 簡單反應測試 ======
function rtRender() {
  const { rt } = trTool, pad = $t("trRtPad");
  const msgs = {
    idle: ["點一下開始", `一組 ${REACTION_SIMPLE_COUNT} 次。畫面變色（文字變成「現在點！」）才點；太早點不算成績。`],
    waiting: ["等待…", "先不要點"],
    go: ["現在點！", ""],
    early: ["太早了，這次不算", "點一下再來一次"],
    interrupted: ["中斷了，這次不算", "點一下再來一次"],
    shown: [`${rt.last} 毫秒`, "點一下繼續"],
    done: [`完成 ${REACTION_SIMPLE_COUNT} 次`, ""],
  };
  const m = msgs[rt.phase] || msgs.idle;
  pad.className = "tr-rt-pad tr-rt-" + rt.phase;
  pad.disabled = rt.phase === "done";
  $t("trRtMain").textContent = m[0];
  $t("trRtSub").textContent = m[1];
  $t("trRtProg").textContent = `有效 ${rt.times.length} / ${REACTION_SIMPLE_COUNT} 次・提前點擊 ${rt.falseStarts} 次（不計成績）`;
  const stats = rt.phase === "done" ? reactionStats(rt.times, rt.falseStarts) : null;
  $t("trRtResult").classList.toggle("hidden", !stats);
  if (stats) $t("trRtStats").innerHTML = `<b>平均 ${stats.avgMs} 毫秒</b>・最快 ${stats.bestMs}・中位數 ${stats.medianMs}・提前點擊 ${stats.falseStarts} 次`;
  $t("trRtSave").classList.toggle("hidden", !stats);
  $t("trRtReset").classList.toggle("hidden", !rt.times.length && !rt.falseStarts && rt.phase === "idle");
}
function rtPress(e) {
  const { rt } = trTool;
  if (["idle", "shown", "early", "interrupted"].includes(rt.phase)) {
    rt.phase = "waiting";
    clearTimeout(rt.timer);
    rt.timer = setTimeout(() => {
      rt.phase = "go"; rt.t0 = null;
      rtRender();
      requestAnimationFrame(ts => { if (rt.phase === "go") rt.t0 = ts; }); // 畫面真的更新的那一幀開始算
    }, reactionWaitMs());
  } else if (rt.phase === "waiting") {
    clearTimeout(rt.timer);
    rt.falseStarts++; rt.phase = "early";
  } else if (rt.phase === "go") {
    if (rt.t0 === null) return;
    const ms = Math.max(1, Math.round((e && e.timeStamp ? e.timeStamp : trToolNow()) - rt.t0));
    rt.times.push(ms); rt.last = ms;
    rt.phase = rt.times.length >= REACTION_SIMPLE_COUNT ? "done" : "shown";
  } else return;
  rtRender();
}
$t("trRtPad").addEventListener("pointerdown", e => { e.preventDefault(); rtPress(e); });
$t("trRtPad").addEventListener("keydown", e => { if ((e.key === " " || e.key === "Enter") && !e.repeat) { e.preventDefault(); rtPress(e); } });
function rtReset() {
  clearTimeout(trTool.rt.timer);
  trTool.rt = { phase: "idle", times: [], falseStarts: 0, timer: 0, t0: null, last: null };
  rtRender();
}
$t("trRtReset").addEventListener("click", rtReset);
$t("trRtForm").addEventListener("submit", async e => {
  e.preventDefault();
  const form = e.currentTarget, { rt } = trTool;
  if (rt.phase !== "done") return;
  setFormBusy(form, true);
  try {
    applyTraining(await api("addReactionLog", { date: todayStr(), tool: "simple", statsJson: JSON.stringify({ times: rt.times, falseStarts: rt.falseStarts }) }));
    rtReset(); render();
    showToast("這組存好了");
  } catch (err) { $t("trRtMsg").textContent = err.message; }
  finally { setFormBusy(form, false); }
});
function renderRtHistory() {
  const rows = reactionHistory(tr.reactions, "simple");
  const chart = reactionTrendChart(rows);
  $t("trRtChart").innerHTML = chart.n ? chart.svg + chart.legend + `<p class="tr-info-line">每組一個點，最近 ${chart.n} 組；數字越低越快。換裝置或螢幕、手指離螢幕的距離不同，數字就不能直接比。</p>` : "";
  $t("trRtList").innerHTML = toolHistoryList(rows, r => {
    const s = r.stats || {};
    return `${toolDate(r)}　平均 ${trToolEsc(s.avgMs ?? "—")} 毫秒・最快 ${trToolEsc(s.bestMs ?? "—")}・中位數 ${trToolEsc(s.medianMs ?? "—")}・提前點擊 ${trToolEsc(s.falseStarts ?? 0)} 次`;
  }, "還沒有存過的測試。");
}

// ====== 四方向選擇反應 ======
function chRender() {
  const { ch } = trTool;
  document.querySelectorAll("#trChLevel .seg-btn").forEach(b => { b.classList.toggle("on", b.dataset.v === ch.level); b.disabled = ch.phase === "countdown" || ch.phase === "run"; });
  const lv = REACTION_CHOICE_LEVELS[ch.level];
  $t("trChRange").textContent = `${lv.label}：指令間隔約 ${lv.min}–${lv.max} 秒、每回合 ${REACTION_CHOICE_SECONDS} 秒。動作品質穩定才加速。`;
  const running = ch.phase === "run", counting = ch.phase === "countdown";
  const cur = running ? ch.shown - 1 : -1;
  const pos = cur >= 0 && ch.schedule[cur] ? ch.schedule[cur].pos : -1;
  $t("trChGrid").innerHTML = REACTION_POSITIONS.map((name, i) => `<div class="tr-ch-cell${i === pos ? " on" : ""}" data-pos="${i}">${i === pos ? "<b>●</b>" : ""}<span>${name}</span></div>`).join("");
  $t("trChGrid").classList.toggle("tr-ch-idle", !running);
  $t("trChStart").classList.toggle("hidden", running || counting || ch.phase === "done");
  $t("trChAbort").classList.toggle("hidden", !(running || counting));
  $t("trChForm").classList.toggle("hidden", ch.phase !== "done");
  $t("trChStatus").textContent = ch.phase === "done" ? `時間到：這回合共 ${ch.commands} 個指令。` : counting ? `準備…${ch.count}（${ch.prep} 秒準備，可以先放好手機）` : running ? `剩 ${Math.max(0, Math.ceil(REACTION_CHOICE_SECONDS - (trToolNow() - ch.t0) / 1000))} 秒・第 ${ch.shown} 個指令` : "按開始後先準備，格子亮起（或聽到方向）就移動過去、碰到對應的目標。";
  if (ch.phase === "done") { $t("trChCommands").textContent = ch.commands; $t("trChSuccess").max = ch.commands; $t("trChMiss").max = ch.commands; }
}
function chStart() {
  const ch = trTool.ch;
  stopTools();
  ch.prep = Number($t("trChPrep").value) || 5; ch.spoken = 0;
  trSpeak("準備"); trKeepAwake();
  ch.phase = "countdown"; ch.count = ch.prep; ch.shown = 0; ch.commands = 0; ch.schedule = choiceSchedule(ch.level, REACTION_CHOICE_SECONDS);
  const cd0 = trToolNow();
  clearInterval(ch.timer);
  ch.timer = setInterval(() => {
    const now = trToolNow();
    if (ch.phase === "countdown") {
      const left = ch.prep - Math.floor((now - cd0) / 1000);
      if (left <= 0) { ch.phase = "run"; ch.t0 = now; }
      else ch.count = left;
    }
    if (ch.phase === "run") {
      const el = now - ch.t0;
      ch.shown = ch.schedule.filter(s => s.atMs <= el).length;
      if (ch.shown > ch.spoken && ch.phase === "run" && el < REACTION_CHOICE_SECONDS * 1000) { ch.spoken = ch.shown; trSpeak(REACTION_POSITIONS[ch.schedule[ch.shown - 1].pos]); }
      if (el >= REACTION_CHOICE_SECONDS * 1000) {
        clearInterval(ch.timer); ch.phase = "done"; ch.commands = ch.schedule.length;
        trSpeak("時間到，共 " + ch.commands + " 個指令"); trReleaseAwake();
        $t("trChSuccess").value = ""; $t("trChMiss").value = ""; $t("trChMsg").textContent = "";
      }
    }
    chRender();
  }, 100);
  chRender();
}
$t("trChStart").addEventListener("click", chStart);
$t("trChAbort").addEventListener("click", () => { stopTools(); chRender(); });
$t("trChLevel").addEventListener("click", e => { const b = e.target.closest(".seg-btn"); if (!b || b.disabled) return; trTool.ch.level = b.dataset.v; if (trTool.ch.phase === "done") trTool.ch.phase = "idle"; chRender(); });
$t("trChMiss").addEventListener("input", () => { const m = $t("trChMiss").value.trim(); if (/^\d+$/.test(m) && Number(m) <= trTool.ch.commands) $t("trChSuccess").value = trTool.ch.commands - Number(m); });
$t("trChAllOk").addEventListener("click", () => { $t("trChSuccess").value = trTool.ch.commands; $t("trChMiss").value = 0; $t("trChForm").requestSubmit(); });
$t("trChForm").addEventListener("submit", async e => {
  e.preventDefault();
  const form = e.currentTarget, ch = trTool.ch;
  if (ch.phase !== "done") return;
  const s = $t("trChSuccess").value.trim(), m = $t("trChMiss").value.trim();
  if ((s === "") !== (m === "")) { $t("trChMsg").textContent = "成功與失誤要一起填，或都留空"; return; }
  if (s !== "" && (!/^\d+$/.test(s) || !/^\d+$/.test(m))) { $t("trChMsg").textContent = "成功與失誤要是整數"; return; }
  if (s !== "" && Number(s) + Number(m) > ch.commands) { $t("trChMsg").textContent = `成功加失誤不能超過指令數 ${ch.commands}`; return; }
  setFormBusy(form, true);
  try {
    applyTraining(await api("addReactionLog", { date: todayStr(), tool: "choice", mode: ch.level, durationSec: REACTION_CHOICE_SECONDS, commands: ch.commands, success: s, miss: m }));
    ch.phase = "idle";
    render();
    showToast("這回合存好了");
  } catch (err) { $t("trChMsg").textContent = err.message; }
  finally { setFormBusy(form, false); }
});
function renderChHistory() {
  $t("trChList").innerHTML = toolHistoryList(reactionHistory(tr.reactions, "choice"), r => {
    const lv = REACTION_CHOICE_LEVELS[r.mode];
    return `${toolDate(r)}　${trToolEsc(lv ? lv.label : r.mode)}・${trToolEsc(r.durationSec)} 秒・指令 ${trToolEsc(r.commands)}${r.success === "" ? "（沒填成功／失誤）" : `・成功 ${trToolEsc(r.success)}／失誤 ${trToolEsc(r.miss)}${toolRate(r)}`}`;
  }, "還沒有存過的回合。");
}

// ====== 拋接計數器（C1～C4）======
function caRender() {
  const { ca } = trTool;
  const sel = $t("trCaItem");
  if (!sel.options.length) sel.innerHTML = ["C1", "C2", "C3", "C4"].map(id => `<option value="${id}">${id} ${escapeHtml(EXERCISES[id].nameZh)}</option>`).join("");
  sel.value = ca.item;
  $t("trCaSeconds").value = String(ca.seconds);
  const running = ca.phase === "run", counting = ca.phase === "countdown", busy = running || counting;
  sel.disabled = busy; $t("trCaSeconds").disabled = busy; $t("trCaAnnounce").disabled = busy;
  const ok = ca.log.filter(x => x === "ok").length, miss = ca.log.length - ok;
  $t("trCaStart").classList.toggle("hidden", busy || ca.phase === "done");
  $t("trCaStage").classList.toggle("hidden", !busy);
  $t("trCaForm").classList.toggle("hidden", ca.phase !== "done");
  const left = Math.max(0, Math.ceil(ca.seconds - (trToolNow() - ca.t0) / 1000));
  $t("trCaClock").textContent = counting ? ca.count : running ? left : "";
  $t("trCaLabel").textContent = counting ? "準備" : "剩餘秒數";
  $t("trCaCount").textContent = `成功 ${ok}・失誤 ${miss}`;
  $t("trCaOk").disabled = !running; $t("trCaMiss").disabled = !running; $t("trCaUndo").disabled = !running || !ca.log.length;
  $t("trCaHint").textContent = ca.phase === "done" ? "" : busy ? "" : "選動作與秒數，按開始倒數 3 秒。每次拋接按一下「成功」或「失誤」。";
}
function caFinish(early) {
  const ca = trTool.ca;
  clearInterval(ca.timer);
  ca.saveSec = early ? Math.max(1, Math.min(ca.seconds, Math.round((trToolNow() - ca.t0) / 1000))) : ca.seconds;
  ca.phase = "done";
  trSpeak("時間到"); trReleaseAwake();
  const ok = ca.log.filter(x => x === "ok").length;
  $t("trCaSuccess").value = ok; $t("trCaMissInput").value = ca.log.length - ok; $t("trCaMsg").textContent = "";
  $t("trCaResult").textContent = `${ca.item}・${ca.saveSec} 秒：成功 ${ok}・失誤 ${ca.log.length - ok}（按錯可以在下面改）`;
  caRender();
}
$t("trCaStart").addEventListener("click", () => {
  const ca = trTool.ca;
  stopTools();
  trSpeak("準備"); trKeepAwake();
  ca.every = Number($t("trCaAnnounce").value) || 0;
  ca.item = $t("trCaItem").value; ca.seconds = Number($t("trCaSeconds").value) || 30; ca.log = []; ca.phase = "countdown"; ca.count = 3;
  const cd0 = trToolNow();
  ca.timer = setInterval(() => {
    const now = trToolNow();
    if (ca.phase === "countdown") {
      const left = 3 - Math.floor((now - cd0) / 1000);
      if (left <= 0) { ca.phase = "run"; ca.t0 = now; ca.said = 0; trSpeak("開始"); } else ca.count = left;
    }
    if (ca.phase === "run" && now - ca.t0 >= ca.seconds * 1000) { caFinish(false); return; }
    if (ca.phase === "run" && ca.every) {
      const el = Math.floor((now - ca.t0) / 1000), k = Math.floor(el / ca.every);
      if (k > ca.said) { ca.said = k; const rest = ca.seconds - k * ca.every; if (rest > 0) trSpeak("剩 " + rest + " 秒"); }
    }
    caRender();
  }, 100);
  caRender();
});
$t("trCaOk").addEventListener("click", () => { if (trTool.ca.phase === "run") { trTool.ca.log.push("ok"); caRender(); } });
$t("trCaMiss").addEventListener("click", () => { if (trTool.ca.phase === "run") { trTool.ca.log.push("miss"); caRender(); } });
$t("trCaUndo").addEventListener("click", () => { if (trTool.ca.phase === "run") { trTool.ca.log.pop(); caRender(); } });
$t("trCaEnd").addEventListener("click", () => { if (trTool.ca.phase === "run") caFinish(true); else { stopTools(); caRender(); } });
$t("trCaItem").addEventListener("change", e => { trTool.ca.item = e.target.value; });
$t("trCaSeconds").addEventListener("change", e => { trTool.ca.seconds = Number(e.target.value) || 30; });
$t("trCaForm").addEventListener("submit", async e => {
  e.preventDefault();
  const form = e.currentTarget, ca = trTool.ca;
  if (ca.phase !== "done") return;
  const s = $t("trCaSuccess").value.trim(), m = $t("trCaMissInput").value.trim();
  if (!/^\d+$/.test(s) || !/^\d+$/.test(m)) { $t("trCaMsg").textContent = "成功與失誤都要是整數（沒有就填 0）"; return; }
  setFormBusy(form, true);
  try {
    applyTraining(await api("addReactionLog", { date: todayStr(), tool: "catch", mode: ca.item, durationSec: ca.saveSec, success: s, miss: m }));
    ca.phase = "idle"; ca.log = [];
    render();
    showToast("這次存好了");
  } catch (err) { $t("trCaMsg").textContent = err.message; }
  finally { setFormBusy(form, false); }
});
function renderCaHistory() {
  $t("trCaList").innerHTML = toolHistoryList(reactionHistory(tr.reactions, "catch"), r =>
    `${toolDate(r)}　${trToolEsc(r.mode)}・${trToolEsc(r.durationSec)} 秒・成功 ${trToolEsc(r.success)}／失誤 ${trToolEsc(r.miss)}${toolRate(r)}`, "還沒有存過的紀錄。");
}
