// ====== 訓練：逐步模式（一次一個動作＋計時）======
// 步驟由 training-logic.js 的 buildPlayerSteps 產生；這裡管畫面、計時、聲音與記下穩不穩。
// 計時一律用「階段結束的時間戳」算，離開畫面或鎖屏回來仍正確。

const trPlayer = {
  steps: [], si: 0, pi: 0, phaseEnd: 0, paused: false, pausedLeft: 0, timer: null,
  startedAt: "", activeMs: 0, lastTick: 0, items: {}, onFinish: null, beeped: {}, audio: null,
};
const SOUND_KEY = "trainingSound";
function soundOn() { try { return localStorage.getItem(SOUND_KEY) !== "off"; } catch (e) { return true; } }

function playerBeep(freq = 880, ms = 120) {
  if (!soundOn()) return;
  try {
    trPlayer.audio = trPlayer.audio || new (window.AudioContext || window.webkitAudioContext)();
    const ctx = trPlayer.audio, o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.value = freq; o.connect(g); g.connect(ctx.destination);
    g.gain.setValueAtTime(0.18, ctx.currentTime); g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + ms / 1000);
    o.start(); o.stop(ctx.currentTime + ms / 1000);
  } catch (e) { /* 不支援就安靜 */ }
}

// 語音只在聲音開著時念；iPhone 要在點擊之後第一次念才會解鎖，所以「開始」時先念一次。
function trSpeak(text) {
  if (!soundOn() || typeof speechSynthesis === "undefined") return;
  try {
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "zh-TW"; u.rate = 1.05;
    speechSynthesis.speak(u);
  } catch (e) { /* 不支援就安靜 */ }
}
// 練的時候不要讓螢幕自己暗掉／鎖起來（不支援的瀏覽器就算了）
const trWake = { lock: null };
async function trKeepAwake() {
  try { if (navigator.wakeLock && !trWake.lock) { trWake.lock = await navigator.wakeLock.request("screen"); trWake.lock.addEventListener("release", () => { trWake.lock = null; }); } } catch (e) { trWake.lock = null; }
}
function trReleaseAwake() { try { if (trWake.lock) trWake.lock.release(); } catch (e) { /* ignore */ } trWake.lock = null; }
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible") return;
  const p = document.getElementById("trPlayer");
  if ((p && !p.classList.contains("hidden")) || trWake.want) trKeepAwake();
});

// 隨機方向的動作（C4、C5）：由 App 隨機念方向。C5 預設開、C4 預設關（有搭檔就用搭檔放球）。
const VOICE_DIR = { C4: false, C5: true };
function voiceDirOn(id) { return Object.prototype.hasOwnProperty.call(VOICE_DIR, id) && VOICE_DIR[id]; }
function setupCue() {
  const s = curStep(), ph = curPhase();
  trPlayer.cue = null; trPlayer.cuePos = -1;
  if (s && ph && ph.kind === "work" && voiceDirOn(s.id) && typeof choiceSchedule === "function") {
    trPlayer.cue = { schedule: choiceSchedule("easy", ph.seconds), next: 0 };
  }
}
function cueTick(left) {
  const cue = trPlayer.cue, ph = curPhase();
  if (!cue || !ph) return;
  const el = ph.seconds * 1000 - left;
  let due = -1;
  while (cue.next < cue.schedule.length && cue.schedule[cue.next].atMs <= el) { due = cue.schedule[cue.next].pos; cue.next++; }
  if (due >= 0 && left > 1200) {
    trPlayer.cuePos = due;
    trSpeak(REACTION_POSITIONS[due]);
    const el2 = document.getElementById("tpCue"); if (el2) el2.textContent = "▶ " + REACTION_POSITIONS[due];
  }
}

// plan：buildDayPlan 的結果；prev：之前存過的 actual（重做時帶入穩不穩）；onFinish(actual)
function openPlayer(plan, prev, onFinish) {
  // 每一步保留原本的階段：「做完了」只改這一次播放的階段，回上一個重做時用原本的
  trPlayer.steps = buildPlayerSteps(plan).map((s, i, all) => ({ ...s, origPhases: s.phases.map(p => ({ ...p })), getUp: !!TRAINING_FLEX_LABEL[plan.templateId] && i > 0 && flexGetUp(all[i - 1].id, s.id) }));
  if (!trPlayer.steps.length) return;
  trPlayer.si = 0; trPlayer.pi = 0; trPlayer.paused = false; trPlayer.activeMs = 0; trPlayer.beeped = {};
  trPlayer.startedAt = new Date().toISOString();
  trPlayer.items = {};
  trPlayer.steps.filter(s => s.part === "main").forEach(s => {
    const old = prev && prev.items && prev.items[s.id];
    trPlayer.items[s.id] = { quality: old ? old.quality || "" : "", skipped: false, worked: false };
  });
  trPlayer.onFinish = onFinish;
  playerBeep(660, 80); // 在使用者點擊時先響一下，iPhone 才會解鎖後面的聲音
  trSpeak("開始"); trKeepAwake();
  document.getElementById("trPlayer").classList.remove("hidden");
  document.body.classList.add("tr-player-open");
  startPhase();
  clearInterval(trPlayer.timer);
  trPlayer.lastTick = Date.now();
  trPlayer.timer = setInterval(playerTick, 250);
}

function curStep() { return trPlayer.steps[trPlayer.si]; }
function curPhase() { const s = curStep(); return s && s.phases[trPlayer.pi]; }

// from：這一段從什麼時候開始算（預設現在；計時自然跑完時用上一段的結束時間，背景跨過好幾段回來也能接上）
function startPhase(from) {
  const ph = curPhase();
  if (!ph) return;
  trPlayer.phaseEnd = (from || Date.now()) + ph.seconds * 1000;
  trPlayer.pausedLeft = ph.seconds * 1000;
  trPlayer.beeped = {};
  setupCue();
  renderPlayer();
}

function phaseLeftMs() { return trPlayer.paused ? trPlayer.pausedLeft : Math.max(0, trPlayer.phaseEnd - Date.now()); }

function playerTick() {
  const now = Date.now();
  // 暫停以外經過的時間都算訓練時間（鎖屏期間計時照走，人通常還在練）
  if (!trPlayer.paused) trPlayer.activeMs += now - trPlayer.lastTick;
  trPlayer.lastTick = now;
  if (trPlayer.paused) return;
  const left = phaseLeftMs();
  const sec = Math.ceil(left / 1000);
  const ph = curPhase();
  if (ph && sec <= 3 && sec >= 1 && !trPlayer.beeped[sec]) { trPlayer.beeped[sec] = true; playerBeep(sec === 1 ? 990 : 740, 70); }
  cueTick(left);
  if (left <= 0) {
    const late = now - trPlayer.phaseEnd;
    if (late < 1500) playerBeep(520, 220); // 背景回來一次補好幾段時不要連響
    nextPhase(trPlayer.phaseEnd);
    return;
  }
  renderTimer();
}

function markWorked() {
  const s = curStep(), ph = curPhase();
  if (s && s.part === "main" && ph && (ph.kind === "work" || ph.kind === "reps") && trPlayer.items[s.id]) {
    trPlayer.items[s.id].worked = true;
    trPlayer.items[s.id].skipped = false; // 跳過後又回來做完：算有做
  }
}

function nextPhase(from) {
  markWorked();
  const s = curStep();
  if (trPlayer.pi < s.phases.length - 1) { trPlayer.pi++; startPhase(from); return; }
  nextStep(from);
}
function restoreStep(s) { s.phases = s.origPhases.map(p => ({ ...p })); }
function nextStep(from) {
  if (trPlayer.si < trPlayer.steps.length - 1) { trPlayer.si++; trPlayer.pi = 0; restoreStep(curStep()); startPhase(from); return; }
  finishPlayer();
}
function prevStep() {
  if (trPlayer.pi === 0 && trPlayer.si > 0) trPlayer.si--;
  trPlayer.pi = 0;
  restoreStep(curStep());
  startPhase();
}

// 次數型：做完了 → 這站剩下的時間變成休息
function repsDone() {
  const ph = curPhase();
  if (!ph || ph.kind !== "reps") return;
  markWorked();
  const left = Math.round(phaseLeftMs() / 1000);
  const s = curStep();
  s.phases = [...s.phases.slice(0, trPlayer.pi + 1).map((p, i) => i === trPlayer.pi ? { ...p, seconds: Math.max(1, ph.seconds - left) } : p), ...(left > 1 ? [{ kind: "rest", seconds: Math.min(left, ph.seconds - 1) }] : [])];
  nextPhase();
}

function togglePause() {
  if (trPlayer.paused) { trPlayer.paused = false; trPlayer.phaseEnd = Date.now() + trPlayer.pausedLeft; trPlayer.lastTick = Date.now(); } // 暫停的時間不算訓練時間
  else { trPlayer.pausedLeft = phaseLeftMs(); trPlayer.paused = true; }
  renderPlayer();
}

function skipStep() {
  const s = curStep();
  if (s.part === "main" && trPlayer.items[s.id] && !trPlayer.items[s.id].worked) {
    // 這個動作每一輪都沒做到才算跳過（例如第 1 輪做了、第 2 輪跳過，仍算有做）
    const laterSame = trPlayer.steps.slice(trPlayer.si + 1).some(x => x.id === s.id);
    if (!laterSame) trPlayer.items[s.id].skipped = true;
  }
  nextStep();
}

function finishPlayer() {
  clearInterval(trPlayer.timer);
  // 提早結束：正在做的這一段做了 5 秒以上就算有做
  const ph = curPhase();
  if (ph && (ph.kind === "work" || ph.kind === "reps") && ph.seconds * 1000 - phaseLeftMs() >= 5000) markWorked();
  // 有選穩不穩的動作一定是做過的；其他沒做到的才算跳過
  Object.values(trPlayer.items).forEach(v => { if (v.quality) v.worked = true; v.skipped = !v.worked; });
  renderSummary();
}

function closePlayer() {
  clearInterval(trPlayer.timer);
  document.getElementById("trPlayer").classList.add("hidden");
  document.body.classList.remove("tr-player-open");
  trReleaseAwake();
  try { speechSynthesis.cancel(); } catch (e) { /* ignore */ }
}

function fmtClock(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

const PHASE_LABEL = { work: "動作", reps: "做次數", rest: "休息", switch: "換邊" };

function renderPlayer() {
  const s = curStep(), ph = curPhase(), e = EXERCISES[s.id];
  const box = document.getElementById("trPlayerBody");
  const total = trPlayer.steps.length;
  const resting = ph.kind === "rest" || ph.kind === "switch";
  const next = trPlayer.steps[trPlayer.si + 1];
  const where = s.part === "main" && s.round ? `第 ${s.round}/${s.rounds} 輪・第 ${s.station}/${s.stations} 站` : { warmup: "暖身", cooldown: "緩和", main: "主訓練" }[s.part];
  const q = trPlayer.items[s.id];
  box.innerHTML = `
    <div class="tp-top">
      <span>${escapeHtml(where)}</span><span>${trPlayer.si + 1} / ${total}</span>
    </div>
    <div class="tp-bar"><span style="width:${Math.round(trPlayer.si / total * 100)}%"></span></div>
    <div class="tp-art${resting ? " tp-art-rest" : ""}">${(() => { const an = trainingSvgAnim(exerciseArtKey(e)); return an ? `<div class="tp-anim">${an.svg}</div>` : trainingSvg(exerciseArtKey(e)); })() || `<div class="tp-noart">${escapeHtml(e.nameZh)}</div>`}</div>
    <div class="tp-name">${escapeHtml(e.nameZh)} <span class="tr-ex-en">${escapeHtml(e.nameEn)}</span></div>
    <div class="tp-dose">${escapeHtml(doseText(s.dose))}${s.part === "main" && s.round ? "／輪" : ""}${e.tempo ? `・${escapeHtml(e.tempo)}` : ""}</div>
    ${s.easy ? `<div class="tp-easy">${escapeHtml(s.easy)}</div>` : ""}
    ${s.getUp && trPlayer.pi === 0 ? `<div class="tp-easy">先側身坐起來，再慢慢站起來；頭暈就先坐著，按暫停。</div>` : ""}
    <div class="tp-phase tp-ph-${ph.kind}">
      <div class="tp-ph-label">${PHASE_LABEL[ph.kind]}${ph.side ? `・${escapeHtml(ph.side)}` : ""}${trPlayer.paused ? "（暫停）" : ""}</div>
      <div id="tpClock" class="tp-clock">${fmtClock(phaseLeftMs())}</div>
      ${Object.prototype.hasOwnProperty.call(VOICE_DIR, s.id) ? `<div class="tp-voice"><div id="tpCue" class="tp-cue" aria-live="off">${voiceDirOn(s.id) ? (ph.kind === "work" && trPlayer.cuePos >= 0 ? "▶ " + REACTION_POSITIONS[trPlayer.cuePos] : "等指令") : ""}</div><button type="button" class="ghost-btn" data-act="vdir">${voiceDirOn(s.id) ? "語音方向：開（點一下關）" : "有搭檔放球就不用開・點一下開啟語音方向"}</button></div>` : ""}
      ${ph.kind === "reps" ? `<div class="tp-hint">做完 ${escapeHtml(doseText(s.dose))} 就按「做完了」，剩下的時間休息</div>` : ""}
    </div>
    ${resting && next ? `<div class="tp-next">下一個：${escapeHtml(EXERCISES[next.id].nameZh)}・${escapeHtml(doseText(next.dose))}</div>` : ""}
    ${q ? `<div class="tp-quality" role="radiogroup" aria-label="這個動作做得穩不穩">
      <span>這個動作：</span>${Object.entries(TRAINING_QUALITY_LABEL).map(([k, t]) => `<button type="button" class="tr-choice tp-q${q.quality === k ? " on" : ""}" data-q="${k}">${t}</button>`).join("")}
    </div>` : ""}
    <details class="tp-cues"><summary>要領與安全</summary><ul>${e.cues.concat(e.safety).map(x => `<li>${escapeHtml(x)}</li>`).join("")}</ul></details>
    <div class="tp-controls">
      <button type="button" class="ghost-btn" data-act="prev" aria-label="上一個">⏮</button>
      <button type="button" class="add-primary tp-main" data-act="${ph.kind === "reps" && !trPlayer.paused ? "done" : "pause"}">${ph.kind === "reps" && !trPlayer.paused ? "做完了" : trPlayer.paused ? "繼續" : "暫停"}</button>
      ${ph.kind === "reps" && !trPlayer.paused ? `<button type="button" class="ghost-btn" data-act="pause" aria-label="暫停">⏸</button>` : ""}
      <button type="button" class="ghost-btn" data-act="skip" aria-label="跳過這個">⏭</button>
    </div>
    <div class="tp-foot">
      <button type="button" class="ghost-btn" data-act="sound">${soundOn() ? "聲音：開" : "聲音：關"}</button>
      <button type="button" class="ghost-btn" data-act="end">結束</button>
    </div>
    ${exerciseVideoHtml(e)}`; // 影片放按鈕下面，才不會把暫停／結束擠出畫面
}

function renderTimer() {
  const el = document.getElementById("tpClock");
  if (el) el.textContent = fmtClock(phaseLeftMs());
}

function renderSummary() {
  const box = document.getElementById("trPlayerBody");
  const mins = Math.max(1, Math.round(trPlayer.activeMs / 60000));
  const rows = Object.entries(trPlayer.items).map(([id, v]) => `
    <div class="tp-sum-row" data-id="${id}">
      <span class="tp-sum-name">${escapeHtml(EXERCISES[id].nameZh)}${v.skipped ? "<span class=\"tp-skip\">（跳過）</span>" : ""}</span>
      <span class="tp-sum-q">${Object.entries(TRAINING_QUALITY_LABEL).map(([k, t]) => `<button type="button" class="tr-choice tp-q${v.quality === k ? " on" : ""}" data-q="${k}" data-id="${id}">${t}</button>`).join("")}</span>
    </div>`).join("");
  box.innerHTML = `
    <div class="tp-done-title">做完了 👏</div>
    <p class="tr-info-line">實際訓練約 ${mins} 分鐘（不含暫停）。每個動作穩不穩可以在這裡補或改，之後進階建議會參考。</p>
    <div class="tp-sum">${rows || "<p class=\"tr-info-line\">這套沒有需要評穩定度的主訓練動作。</p>"}</div>
    <div class="tp-controls">
      <button type="button" class="add-primary tp-main" data-act="use">帶回去記錄（還要按「存下這天」）</button>
    </div>
    <div class="tp-foot"><button type="button" class="ghost-btn" data-act="discard">不用這次的結果</button></div>`;
}

function playerActual() {
  const items = {};
  Object.entries(trPlayer.items).forEach(([id, v]) => { items[id] = { quality: v.quality || "", skipped: !!v.skipped }; });
  return { startedAt: trPlayer.startedAt, endedAt: new Date().toISOString(), activeSec: Math.round(trPlayer.activeMs / 1000), items };
}

document.getElementById("trPlayerBody").addEventListener("click", async (e) => {
  const qb = e.target.closest("[data-q]");
  if (qb) {
    const id = qb.dataset.id || curStep().id;
    const it = trPlayer.items[id];
    if (it) it.quality = it.quality === qb.dataset.q ? "" : qb.dataset.q;
    qb.parentElement.querySelectorAll("[data-q]").forEach(b => b.classList.toggle("on", b === qb && it.quality === qb.dataset.q));
    return;
  }
  const b = e.target.closest("[data-act]");
  if (!b) return;
  const act = b.dataset.act;
  if (act === "pause") togglePause();
  else if (act === "video" && !trPlayer.paused) { // 看影片：點下去當場暫停（開 YouTube 時頁面可能馬上被凍結），畫面等連結開了再重畫
    trPlayer.pausedLeft = phaseLeftMs(); trPlayer.paused = true;
    setTimeout(() => { if (trPlayer.paused) renderPlayer(); }, 0);
  }
  else if (act === "done") repsDone();
  else if (act === "skip") skipStep();
  else if (act === "prev") prevStep();
  else if (act === "vdir") { const id = curStep().id; VOICE_DIR[id] = !VOICE_DIR[id]; setupCue(); renderPlayer(); }
  else if (act === "sound") { try { localStorage.setItem(SOUND_KEY, soundOn() ? "off" : "on"); } catch (err) { /* ignore */ } renderPlayer(); }
  else if (act === "end") {
    const wasPaused = trPlayer.paused;
    if (!wasPaused) togglePause();
    if (await showConfirm("提早結束？做到的部分會帶回去記錄。")) finishPlayer();
    else if (!wasPaused) togglePause();
  }
  else if (act === "use") { const a = playerActual(); closePlayer(); if (trPlayer.onFinish) trPlayer.onFinish(a); }
  else if (act === "discard") { if (await showConfirm("不用這次逐步模式的結果？")) closePlayer(); }
});

// 切回畫面時立刻校正（計時本來就以時間戳算，這裡只是馬上重畫，不等下一個 tick）
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && !document.getElementById("trPlayer").classList.contains("hidden")) {
    renderTimer();
  }
});
