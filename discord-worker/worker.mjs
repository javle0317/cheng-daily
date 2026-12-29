/**
 * Discord Bot 的入口（Cloudflare Worker）：驗證 Discord 簽章與使用者，再轉給 Apps Script。
 * 整份貼進 Cloudflare 的線上編輯器部署，設定步驟見 README「Discord Bot」。
 *
 * 環境變數（值不寫進 repo）：
 *   DISCORD_PUBLIC_KEY  Developer Portal 的公開金鑰
 *   USER_ME / USER_WIFE 兩人的 Discord 使用者 ID，其他人一律拒絕
 *   APPS_SCRIPT_URL     Apps Script 的 /exec 網址（同 shared.js 的 WEBAPP_URL）
 *   BOT_KEY             跟 Apps Script 指令碼屬性的 BOT_KEY 相同
 *   GOOGLE_MAPS_KEY     選填，/找店 用的 Google 金鑰（Places API (New)）；沒設就只列存過的店
 *   PLACES_CHANNEL_ID / CALENDAR_CHANNEL_ID  選填，找店／行程指令限定的頻道 ID；沒設就不限
 */

const DISCORD_API = "https://discord.com/api/v10";
const EPHEMERAL = 64;        // 只有下指令的人看得到
const SUPPRESS_EMBEDS = 4;   // 不展開連結預覽
const BACKEND_TIMEOUT_MS = 20000; // 回應後最多只能再跑約 30 秒，要留時間回報錯誤

const PLACES_URL = "https://places.googleapis.com/v1/places:searchText";
const GOOGLE_TIMEOUT_MS = 10000;

// 指令 → 限定頻道的環境變數。私訊指令不在這裡
const COMMAND_CHANNEL = {
  行程: "CALENDAR_CHANNEL_ID", 新增行程: "CALENDAR_CHANNEL_ID", 新增旅遊: "CALENDAR_CHANNEL_ID",
  找店: "PLACES_CHANNEL_ID", 想吃的店: "PLACES_CHANNEL_ID", 新增想吃的店: "PLACES_CHANNEL_ID",
};

export default {
  async fetch(request, env, ctx) {
    if (request.method !== "POST") return new Response("ok");
    const body = await request.text();
    if (!(await verifySignature(request, body, env.DISCORD_PUBLIC_KEY))) {
      return new Response("invalid request signature", { status: 401 });
    }

    const interaction = JSON.parse(body);
    if (interaction.type === 1) return Response.json({ type: 1 }); // Discord 檢查網址
    const userId = (interaction.member?.user || interaction.user)?.id;
    if (!userId || ![env.USER_ME, env.USER_WIFE].includes(userId)) return reply("你沒有使用權限");

    // 健康資料只給本人，而且只在私訊裡
    const blocked = form => (!form.privateToMe ? null
      : userId !== env.USER_ME ? reply("你沒有使用權限")
      : interaction.guild_id ? reply("這個指令請私訊 Bot 使用") : null);

    // Discord 要求 3 秒內回應，Apps Script 不一定來得及：先回「處理中」，有結果再補上
    const later = (params, retry) => {
      ctx.waitUntil(runBackend(interaction, params, env, { retry }));
      return Response.json({ type: 5 });
    };
    // 同上，但結果改寫在按鈕所在的那則訊息
    const laterInPlace = params => {
      ctx.waitUntil(runBackend(interaction, params, env, { inPlace: true }));
      return Response.json({ type: 6 });
    };

    if (interaction.type === 2) {
      const today = taipeiToday();
      const channel = env[COMMAND_CHANNEL[interaction.data.name]]?.trim();
      if (channel && interaction.channel_id !== channel) return reply(`這個指令請到 <#${channel}> 使用`);
      const option = name => String(interaction.data.options?.find(o => o.name === name)?.value ?? "").trim();
      switch (interaction.data.name) {
        case "行程": {
          const date = parseDay(interaction.data.options?.find(o => o.name === "日期")?.value || today);
          return date ? later({ action: "getBotSchedule", date }) : reply("日期請用 2027-01-05 這種格式，不填就是今天");
        }
        case "新增行程": return openForm("event", { date: today });
        case "新增旅遊": return openForm("trip", { date: today });
        case "想吃的店": return later({ action: "getBotPlaces", area: option("地點"), keyword: option("想找什麼") });
        case "新增想吃的店": return openForm("place", {});
        case "找店": {
          const area = option("地點");
          if (!area) return reply("請填地點，例如 民生社區");
          ctx.waitUntil(runPlaceSearch(interaction, area, option("想找什麼"), env));
          return Response.json({ type: 5 });
        }
        case "血壓": return blocked(FORMS.bp) || openForm("bp", bloodPressureDefaults());
        case "睡眠": return blocked(FORMS.sleep) || openForm("sleep", { date: today });
      }
      return reply("還不支援這個指令");
    }

    const conflict = [3, 5].includes(interaction.type) ? parseConflictId(interaction.data.custom_id) : null;
    if (conflict) {
      const added = { ...FORMS.event.params(valuesFromMessage("event", interaction.message)), promptId: interaction.message.id };
      if (interaction.type === 5) {
        const { date, time } = formValues(interaction);
        const range = parseTimeRange(time);
        if (!parseDay(date) || !range) return reply("⚠️ 還沒更改：日期請用 2027-01-05，時間請用 1900 或 1900-2030。請再按一次按鈕");
        return laterInPlace({
          ...added, action: "moveBotEvent", moveId: conflict.id, moveDate: date, moveTime: range.time, moveEndTime: range.endTime,
          fromDate: conflict.date, fromTime: conflict.time, fromEndTime: conflict.endTime,
        });
      }
      if (conflict.choice === "keep") return laterInPlace({ ...added, force: true });
      if (conflict.choice === "move") return openMoveForm(interaction.data.custom_id, conflict);
      return Response.json({ type: 7, data: { content: "已取消，沒有新增", embeds: [], components: [] } });
    }

    if (interaction.type === 5) {
      const form = FORMS[interaction.data.custom_id];
      if (!form) return reply("還不支援這個表單");
      const refusal = blocked(form);
      if (refusal) return refusal;
      const values = formValues(interaction);
      const errors = form.check(values);
      if (Object.keys(errors).length) {
        return Response.json({ type: 4, data: retryMessage(interaction.data.custom_id, values, errors) });
      }
      return later(form.params(values), message => retryMessage(interaction.data.custom_id, values, { "": message }));
    }

    // 「修正後重送」按鈕
    if (interaction.type === 3) {
      const [kind, formId, badIds = ""] = interaction.data.custom_id.split(":");
      if (kind === "retry" && FORMS[formId]) return blocked(FORMS[formId]) || openForm(formId, valuesFromMessage(formId, interaction.message), badIds.split(","));
    }
    return reply("還不支援這個操作");
  },
};

// ====== 表單（Discord 一張最多 5 欄）======

// 值要跟 Code.gs 的 owner 一致（me／wife／shared 與 PET_NAMES）
const OWNERS = [["一起", "shared"], ["承承", "me"], ["君君", "wife"], ["林萌", "林萌"], ["咪嚕", "咪嚕"]];

const TITLE = { id: "title", label: "標題", required: true, max: 200 };
const OWNER = { id: "owner", label: "對象", options: OWNERS };
const NOTES = { id: "notes", label: "備註", max: 1000, long: true };
const DATE_HINT = "格式 2027-01-05";

// options 的欄位是選單（[顯示文字, 值]，預設第一個；mustPick＝不預選，一定要自己選），其他是文字欄。
// check 回傳 { 欄位 id: 錯誤說明 }，沒有錯就是空物件
const FORMS = {
  event: {
    title: "新增行程",
    fields: [
      TITLE,
      { id: "date", label: "日期", hint: DATE_HINT, required: true, max: 10 },
      { id: "time", label: "時間", hint: "1900 或 1900-2030（冒號可省略），空白＝全天", max: 20 },
      OWNER,
      NOTES,
    ],
    check({ title, date, time }) {
      const errors = {};
      if (!title) errors.title = "標題不能空白";
      if (!parseDay(date)) errors.date = "日期請用 2027-01-05 這種格式";
      if (!parseTimeRange(time)) errors.time = "時間請用 1900 或 1900-2030，結束要晚於開始";
      return errors;
    },
    params: ({ title, date, time, owner, notes }) => ({ action: "addBotEvent", title, date, ...parseTimeRange(time), owner, notes }),
  },
  trip: {
    title: "新增旅遊／外宿",
    fields: [
      TITLE,
      { id: "date", label: "開始日", hint: DATE_HINT, required: true, max: 10 },
      { id: "endDate", label: "結束日", hint: "含當天，空白＝只有一天", max: 10 },
      OWNER,
      NOTES,
    ],
    check({ title, date, endDate }) {
      const errors = {};
      if (!title) errors.title = "標題不能空白";
      if (!parseDay(date)) errors.date = "開始日請用 2027-01-05 這種格式";
      if (endDate && !parseDay(endDate)) errors.endDate = "結束日請用 2027-01-05 這種格式";
      else if (endDate && !errors.date && endDate < date) errors.endDate = "結束日不能早於開始日";
      return errors;
    },
    params: ({ title, date, endDate, owner, notes }) => ({ action: "addBotTrip", title, date, endDate, owner, notes }),
  },
  place: {
    title: "新增想吃的店",
    fields: [
      { id: "name", label: "店名", required: true, max: 100 },
      { id: "region", label: "地區", hint: "例如 台北市 中山區；國外寫 日本 東京 新宿", max: 60 },
      { id: "tags", label: "標籤", hint: "用頓號或逗號分開，例如 燒肉、聚餐", max: 200 },
      { id: "note", label: "備註", hint: "特色餐點、要不要訂位…", max: 1000, long: true },
      { id: "mapUrl", label: "地圖連結", hint: "Google 地圖按「分享」複製的內容", max: 1000 },
    ],
    check({ name, mapUrl }) {
      const errors = {};
      if (!name) errors.name = "店名不能空白";
      if (mapUrl && !findUrl(mapUrl)) errors.mapUrl = "地圖連結要有 https:// 開頭的網址";
      return errors;
    },
    params: ({ name, region, tags, note, mapUrl }) => ({ action: "addBotPlace", name, region, tags, note, mapUrl: findUrl(mapUrl) }),
  },
  bp: {
    title: "登記血壓",
    privateToMe: true,
    fields: [
      { id: "date", label: "日期", hint: DATE_HINT, required: true, max: 10 },
      { id: "period", label: "時段", options: [["起床", "morning"], ["睡前", "evening"]] },
      { id: "bp", label: "血壓", hint: "收縮壓/舒張壓，例如 120/80", required: true, max: 10 },
      { id: "pulse", label: "脈搏", required: true, max: 3 },
      { id: "notes", label: "備註", max: 200 },
    ],
    check({ date, bp, pulse }) {
      const errors = {};
      if (!parseDay(date)) errors.date = "日期請用 2027-01-05 這種格式";
      if (!parseBloodPressure(bp)) errors.bp = "血壓請用 120/80 這種格式，收縮壓在前";
      if (!/^\d+$/.test(pulse) || +pulse < 20 || +pulse > 300) errors.pulse = "脈搏請填 20～300 的整數";
      return errors;
    },
    params: ({ date, period, bp, pulse, notes }) => ({ action: "addBotBloodPressure", date, period, ...parseBloodPressure(bp), pulse, notes }),
  },
  sleep: {
    title: "登記睡眠",
    privateToMe: true,
    fields: [
      { id: "date", label: "日期", hint: "起床那天，" + DATE_HINT, required: true, max: 10 },
      { id: "bedtime", label: "上床時間", hint: "24 小時制，例如 2330 或 0130", required: true, max: 5 },
      { id: "wakeTime", label: "起床時間", hint: "24 小時制，例如 0830", required: true, max: 5 },
      { id: "cpap", label: "CPAP", options: [["有使用", "yes"], ["沒使用", "no"]], mustPick: true },
      { id: "quality", label: "睡眠品質", options: [["1 很差", "1"], ["2 差", "2"], ["3 普通", "3"], ["4 好", "4"], ["5 很好", "5"]], mustPick: true },
    ],
    check({ date, bedtime, wakeTime }) {
      const errors = {};
      const bed = parseTime(toHalfWidth(bedtime)), wake = parseTime(toHalfWidth(wakeTime));
      if (!parseDay(date)) errors.date = "日期請用 2027-01-05 這種格式";
      if (!bed) errors.bedtime = "上床時間請用 2330 這種格式";
      if (!wake) errors.wakeTime = "起床時間請用 0830 這種格式";
      // 時數上限由後端判斷：它可能從網頁填過的實際入睡時間算，這裡不知道
      if (bed && bed === wake) errors.wakeTime = "起床時間不能跟上床時間一樣";
      return errors;
    },
    params: ({ date, bedtime, wakeTime, cpap, quality }) => ({
      action: "addBotSleep", date, bedtime: parseTime(toHalfWidth(bedtime)), wakeTime: parseTime(toHalfWidth(wakeTime)), cpap, quality,
    }),
  },
};

// 手機分享常連店名一起複製，只取網址
function findUrl(text) {
  return /https?:\/\/\S+/i.exec(text || "")?.[0] || "";
}

// 中午前預設起床、之後預設睡前；凌晨 4 點前當作昨天睡前
export function bloodPressureDefaults(now = new Date()) {
  const hour = (now.getUTCHours() + 8) % 24;
  if (hour < 4) return { date: taipeiToday(new Date(now.getTime() - 86400000)), period: "evening" };
  return { date: taipeiToday(now), period: hour < 12 ? "morning" : "evening" };
}

// badIds 的欄位留空，說明改成顯示剛才填的內容
function openForm(formId, values, badIds = []) {
  const { title, fields } = FORMS[formId];
  const components = fields.map(f => {
    if (f.options) {
      const selected = f.options.some(o => o[1] === values[f.id]) ? values[f.id] : f.mustPick ? null : f.options[0][1];
      const options = f.options.map(([label, value]) => ({ label, value, default: value === selected }));
      return { type: 18, label: f.label, component: { type: 3, custom_id: f.id, options } };
    }
    const bad = badIds.includes(f.id);
    const hint = bad && values[f.id] ? `剛才填「${values[f.id].slice(0, 20)}」。${f.hint || ""}` : f.hint;
    return { type: 18, label: f.label, description: hint, component: {
      type: 4, custom_id: f.id, style: f.long ? 2 : 1, required: !!f.required, max_length: f.max, value: (!bad && values[f.id]) || undefined,
    } };
  });
  return Response.json({ type: 9, data: { custom_id: formId, title, components } });
}

function formValues(interaction) {
  const values = {};
  for (const { component } of interaction.data.components) {
    values[component.custom_id] = String((component.values ? component.values[0] : component.value) ?? "").trim();
  }
  return values;
}

// Discord 不能在送出表單後直接再開表單，要由按鈕開。
// errors 是 { 欄位 id: 說明 }，重開時那幾格留空；後端擋下時不知道是哪一格，id 用空字串＝全部帶回。
// 填過的內容放在訊息的 embed 欄位，按按鈕時 Discord 會把訊息一起送回來，不用另外存。
function retryMessage(formId, values, errors) {
  return {
    flags: EPHEMERAL,
    content: "⚠️ 還沒新增：\n" + Object.values(errors).map(e => "• " + e).join("\n"),
    embeds: [valuesEmbed(formId, values)],
    components: [{ type: 1, components: [{ type: 2, style: 1, label: "修正後重送", custom_id: `retry:${formId}:${Object.keys(errors).join(",")}` }] }],
  };
}

function valuesEmbed(formId, values, title) {
  const label = f => (f.options ? f.options.find(o => o[1] === values[f.id])?.[0] : values[f.id]);
  return { title, fields: FORMS[formId].fields.filter(label).map(f => ({ name: f.label, value: label(f) })) };
}

function valuesFromMessage(formId, message) {
  const values = {};
  for (const { name, value } of message?.embeds?.[0]?.fields || []) {
    const field = FORMS[formId].fields.find(f => f.label === name);
    if (field) values[field.id] = field.options ? field.options.find(o => o[0] === value)?.[1] : value;
  }
  return values;
}

// ====== 找店 ======
// 存過的店（後端）和 Google 各查各的，一邊失敗不影響另一邊。Google 的結果只顯示、不儲存（條款限制）。

async function runPlaceSearch(interaction, area, keyword, env) {
  const failed = err => { console.error(err.message); return [`⚠️ ${err.message}`]; };
  const [saved, google] = await Promise.all([
    callBackend(env, { action: "getBotPlaces", area, keyword, includeVisited: true }).then(d => d.messages, failed),
    searchGoogle(env, `${area} ${keyword || "餐廳"}`).then(places => [googleMessage(pickRelevant(places, area, keyword))], failed),
  ]);
  const webhook = `${DISCORD_API}/webhooks/${interaction.application_id}/${interaction.token}`;
  const [first, ...rest] = [`🔎 **${plain(area)}｜${plain(keyword || "餐廳")}**`, ...saved, ...google];
  await sendDiscord("PATCH", `${webhook}/messages/@original`, { content: first });
  for (const content of rest) await sendDiscord("POST", webhook, { content });
}

// 每次查詢只打一次 API。欄位決定計費等級（目前是 Enterprise），加欄位前先查價格
async function searchGoogle(env, textQuery) {
  if (!env.GOOGLE_MAPS_KEY) throw new Error("還沒設定 GOOGLE_MAPS_KEY，只能列出存過的店");
  let res;
  try {
    res = await fetch(PLACES_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": env.GOOGLE_MAPS_KEY.trim(),
        "X-Goog-FieldMask": ["displayName", "rating", "userRatingCount", "priceLevel", "priceRange", "currentOpeningHours",
          "googleMapsUri", "businessStatus", "types", "attributions"].map(f => "places." + f).join(","),
      },
      body: JSON.stringify({ textQuery, languageCode: "zh-TW", regionCode: "TW", pageSize: 20 }),
      signal: AbortSignal.timeout(GOOGLE_TIMEOUT_MS),
    });
    if (res.ok) return (await res.json()).places || [];
  } catch {
    throw new Error("連不上 Google Maps，請稍後再試");
  }
  if (res.status === 429) throw new Error("Google Maps 的查詢次數用完了，請明天再試");
  throw new Error(`Google Maps 查詢失敗（${res.status}），請確認金鑰正確、已啟用 Places API (New)`);
}

// Google 會把地點本身（例如「台北市民生社區」活動中心）也當結果。
// 沒指定想找什麼時只留吃的；有指定時只排除名稱就是那個地點的。
function isWanted(p, area, keyword) {
  if ((p.types || []).some(t => /(^|_)(restaurant|cafe|coffee_shop|bakery|bar|meal_takeaway|food_court)$/.test(t))) return true;
  const key = text => toHalfWidth(text).replace(/臺/g, "台");
  return !!keyword && !key(p.displayName?.text).endsWith(key(area));
}

// Google 回傳的順序就是相關度。有指定想找什麼時只留前 10 間，不然高分但不相關的會排到前面（找燒肉出現火鍋）。
function pickRelevant(places, area, keyword) {
  const wanted = places.filter(p => isWanted(p, area, keyword));
  return keyword ? wanted.slice(0, 10) : wanted;
}

// 評論少的往平均拉，避免 5 則評論的 5.0 排第一。4.0 分且 100 則以上的不到 3 間時才放寬。
export function rankPlaces(places) {
  const score = p => ((p.rating || 0) * (p.userRatingCount || 0) + 4 * 200) / ((p.userRatingCount || 0) + 200);
  const open = p => (p.currentOpeningHours?.openNow ? 1 : 0);
  const running = places.filter(p => !p.businessStatus || p.businessStatus === "OPERATIONAL");
  const good = running.filter(p => p.rating >= 4 && p.userRatingCount >= 100);
  const relaxed = good.length < 3;
  const top = (relaxed ? running : good).sort((a, b) => open(b) - open(a) || score(b) - score(a)).slice(0, 5);
  return { top, relaxed };
}

function googleMessage(places, now = new Date()) {
  const { top, relaxed } = rankPlaces(places);
  // 「Google Maps」是規定的來源標示，不能翻譯或改寫
  if (!top.length) return "**Google Maps** 找不到符合的地方，換個地點或說法試試";
  const notes = "營業中優先，再依評分與評論數排序" + (relaxed ? "；高評價的不多，已放寬條件" : "");
  let text = `**Google Maps** 推薦\n-# ${notes}`;
  for (const p of top) {
    const block = "\n\n" + googleBlock(p, now);
    if (text.length + block.length > 1950) break;
    text += block;
  }
  return text;
}

// 每間兩行，店名就是地圖連結；地址、電話點進地圖看
function googleBlock(p, now) {
  const today = "星期" + "日一二三四五六"[new Date(now.getTime() + 8 * 3600000).getUTCDay()];
  const hours = p.currentOpeningHours;
  const line = hours?.weekdayDescriptions?.find(d => d.startsWith(today))?.slice(today.length).replace(/^[:：]\s*/, "").slice(0, 80);
  const state = hours?.openNow === undefined ? "" : hours.openNow ? "營業中" : "休息中";
  const name = plain(p.displayName?.text);
  return [
    p.googleMapsUri ? `**[${name}](<${p.googleMapsUri}>)**` : `**${name}**`,
    [
      p.rating ? `⭐ ${p.rating}（${p.userRatingCount || 0} 則）` : "還沒有評分",
      priceText(p),
      [state, /\d/.test(line) && line].filter(Boolean).join(" "), // 公休日的「休息」不用再寫一次
    ].filter(Boolean).join("｜"),
    p.attributions?.length && "資料來源：" + p.attributions.map(a => plain(a.provider)).join("、"),
  ].filter(Boolean).join("\n");
}

function priceText({ priceRange, priceLevel }) {
  const { startPrice, endPrice } = priceRange || {};
  if (startPrice?.units) {
    const currency = startPrice.currencyCode === "TWD" ? "$" : startPrice.currencyCode + " ";
    return `${currency}${startPrice.units}${endPrice?.units ? "–" + endPrice.units : " 起"}`;
  }
  const level = ["INEXPENSIVE", "MODERATE", "EXPENSIVE", "VERY_EXPENSIVE"].indexOf(String(priceLevel).replace("PRICE_LEVEL_", ""));
  return "$".repeat(level + 1);
}

// 外來文字：截短，並避免被當成 Discord 格式
function plain(text) {
  return String(text ?? "").replace(/\s+/g, " ").slice(0, 60).replace(/[\\*_~`|[\]<>]/g, "\\$&");
}

// ====== 行程衝突的提示 ======
// 要新增的那筆放在訊息的 embed，原有行程的 id 與時間放在按鈕的 custom_id（上限 100 字），都不另外存。

function conflictMessage(params, { messages, conflicts }) {
  const time = params.endTime ? `${params.time}-${params.endTime}` : params.time;
  const button = (label, id, style = 2) => ({ type: 2, style, label, custom_id: id });
  const movable = conflicts.filter(c => !c.recurring)
    .map(c => ({ ...c, customId: ["conflict", "move", c.id, c.date, c.time, c.endTime].join("|") }))
    .filter(c => c.customId.length <= 100).slice(0, 3);
  const hint = conflicts.some(c => c.recurring) ? "\n循環行程要到網頁更改。" : "";
  return {
    flags: 0,
    content: messages[0] + hint,
    embeds: [valuesEmbed("event", { ...params, time }, "要新增的行程")],
    components: [{ type: 1, components: [
      ...movable.map(c => button(conflicts.length > 1 ? `更改「${c.title}」` : "更改原有行程", c.customId, 1)),
      button("都保留", "conflict|keep"),
      button("取消", "conflict|cancel"),
    ] }],
  };
}

function parseConflictId(customId) {
  const [kind, choice, id, date, time, endTime] = customId.split("|");
  return kind === "conflict" ? { choice, id, date, time, endTime } : null;
}

function openMoveForm(customId, { date, time, endTime }) {
  return Response.json({ type: 9, data: { custom_id: customId, title: "更改原有行程的時間", components: [
    { type: 18, label: "日期", description: DATE_HINT, component: { type: 4, custom_id: "date", style: 1, required: true, max_length: 10, value: date } },
    { type: 18, label: "時間", description: "1900 或 1900-2030（冒號可省略），空白＝全天", component: {
      type: 4, custom_id: "time", style: 1, required: false, max_length: 20, value: endTime ? `${time}-${endTime}` : time } },
  ] } });
}

function reply(content) {
  return Response.json({ type: 4, data: { content, flags: EPHEMERAL } });
}

export async function verifySignature(request, body, publicKeyHex) {
  try {
    const signature = hexToBytes(request.headers.get("X-Signature-Ed25519"));
    const timestamp = request.headers.get("X-Signature-Timestamp");
    if (!timestamp) return false;
    const key = await crypto.subtle.importKey("raw", hexToBytes(publicKeyHex.trim()), { name: "Ed25519" }, false, ["verify"]);
    return await crypto.subtle.verify({ name: "Ed25519" }, key, signature, new TextEncoder().encode(timestamp + body));
  } catch {
    return false;
  }
}

function hexToBytes(hex) {
  if (!/^([0-9a-f]{2})+$/i.test(hex || "")) throw new Error("bad hex");
  return Uint8Array.from(hex.match(/../g), h => parseInt(h, 16));
}

// retry(說明) 產生「修正後重送」訊息，只有後端明確擋下（沒寫入）時才附。
// inPlace：結果改寫按鈕所在的訊息；後端明確擋下時保留按鈕，原因只給按的人看。
async function runBackend(interaction, params, env, { retry, inPlace = false } = {}) {
  const webhook = `${DISCORD_API}/webhooks/${interaction.application_id}/${interaction.token}`;
  const original = `${webhook}/messages/@original`;
  const clear = inPlace ? { embeds: [], components: [] } : {};
  let data;
  try {
    data = await callBackend(env, params);
  } catch (err) {
    console.error(err.message);
    const content = `⚠️ ${err.message}`;
    if (inPlace && err.rejected) return sendDiscord("POST", webhook, { content, flags: EPHEMERAL });
    await sendDiscord("PATCH", original, { content, ...clear });
    if (err.rejected && retry) await sendDiscord("POST", webhook, retry(err.message));
    return;
  }
  if (data.conflicts) return sendDiscord("PATCH", original, conflictMessage(params, data));
  await sendDiscord("PATCH", original, { content: data.messages[0], ...clear });
  for (const text of data.messages.slice(1)) await sendDiscord("POST", webhook, { content: text });
}

async function callBackend(env, params) {
  let json;
  try {
    const res = await fetch(env.APPS_SCRIPT_URL, {
      method: "POST",
      body: JSON.stringify({ ...params, botKey: env.BOT_KEY }),
      signal: AbortSignal.timeout(BACKEND_TIMEOUT_MS),
    });
    json = await res.json();
  } catch (err) {
    // 新增時沒收到回應，資料可能已經寫進去了，不能直接叫人重試
    if (!params.action.startsWith("get")) {
      const where = ["addBotBloodPressure", "addBotSleep"].includes(params.action) ? "到網頁的健康頁看"
        : params.action === "addBotPlace" ? "用 /想吃的店 查" : "用 /行程 查那天";
      throw new Error(`沒收到後端回應，不確定有沒有新增成功。請先${where}，沒有再重新新增`);
    }
    throw new Error(err.name === "TimeoutError" ? "後端太久沒回應，請再試一次" : "連不上後端，請稍後再試");
  }
  if (json.ok) return json.data;
  if (json.error === "unauthorized") throw new Error("後端拒絕，請確認兩邊的 BOT_KEY 相同、Code.gs 已重新部署");
  throw Object.assign(new Error(String(json.error).replace(/^Error: /, "")), { rejected: true });
}

async function sendDiscord(method, url, data) {
  const res = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ flags: SUPPRESS_EMBEDS, allowed_mentions: { parse: [] }, ...data }),
  });
  if (!res.ok) console.error(`Discord 回覆失敗，狀態碼 ${res.status}`); // 網址含 token，不記錄
}

export function taipeiToday(now = new Date()) {
  return new Date(now.getTime() + 8 * 3600000).toISOString().slice(0, 10);
}

// 只收 2027-01-05 這種格式；格式不對或日期不存在回 null
export function parseDay(input) {
  const text = String(input ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
  const date = new Date(text + "T00:00:00Z");
  return !isNaN(date) && date.toISOString().slice(0, 10) === text ? text : null;
}

// "120/80"（也收空格分開）→ { systolic, diastolic }；超出 Code.gs 的合理範圍或前後顛倒回 null
export function parseBloodPressure(input) {
  const m = /^(\d{2,3})(?:\s*\/\s*|\s+)(\d{2,3})$/.exec(String(input ?? "").normalize("NFKC").trim());
  if (!m) return null;
  const [systolic, diastolic] = [+m[1], +m[2]];
  return systolic >= 30 && systolic <= 300 && diastolic >= 20 && diastolic <= 200 && diastolic < systolic ? { systolic, diastolic } : null;
}

// 冒號可省略："1900"、"900"、"11:00-1500"、"19-21" 都補成 HH:mm → { time, endTime }；
// 空白＝全天；看不懂或結束沒有晚於開始回 null
export function parseTimeRange(input) {
  const text = toHalfWidth(input);
  if (!text) return { time: "", endTime: "" };
  const parts = text.split(/[-–—~]/).map(parseTime);
  if (parts.length > 2 || parts.includes(null)) return null;
  const [time, endTime = ""] = parts;
  return endTime && endTime <= time ? null : { time, endTime };
}

function toHalfWidth(input) {
  return String(input ?? "").normalize("NFKC").replace(/\s/g, "");
}

function parseTime(text) {
  const m = /^(\d{1,2})(?::?(\d{2}))?$/.exec(text);
  if (!m || +m[1] > 23 || +(m[2] || 0) > 59) return null;
  return `${m[1].padStart(2, "0")}:${m[2] || "00"}`;
}
