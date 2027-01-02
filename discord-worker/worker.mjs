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
        case "體組成": return blocked(BODY) || openBodyUpload();
        case "帳單": return blocked(FORMS.bill) || openBillUpload();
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

    if ([3, 5].includes(interaction.type) && interaction.data.custom_id.startsWith("body|")) {
      const refusal = blocked(BODY);
      if (refusal) return refusal;
      const step = interaction.data.custom_id.split("|")[1];
      if (step === "scan") {
        ctx.waitUntil(runScan(interaction, env, images => {
          const found = parseBodyImages(images);
          if (!Object.keys(found.values).length) throw new Error("找不到體組成的數值，請確認是 Tokuyo App 的「測量結果」截圖");
          return bodyPreview({ date: parseDay(formValues(interaction).date), ...found });
        }));
        return Response.json({ type: 5, data: { flags: EPHEMERAL } });
      }
      const shown = bodyFromMessage(interaction.message);
      if (step === "edit") return openBodyEdit(shown);
      if (step === "edited") {
        const { date, values } = formValues(interaction);
        const edited = parseBodyLines(values);
        return Response.json({ type: 7, data: bodyPreview({ date: parseDay(date), ...edited }) });
      }
      if (step === "save" && shown.date && shown.values.weight) {
        // 寫入要幾秒：先收起按鈕並顯示登記中，不然看起來像沒反應、會想連點
        const restore = { ...bodyPreview(shown), content: interaction.message.content };
        ctx.waitUntil(runBackend(interaction, { action: "addBotBody", date: shown.date, values: shown.values }, env, { inPlace: true, restore }));
        return Response.json({ type: 7, data: { content: "⏳ 登記中，請稍等…", components: [] } });
      }
      return Response.json({ type: 7, data: { content: "已取消，沒有登記", embeds: [], components: [] } });
    }

    if ([3, 5].includes(interaction.type) && interaction.data.custom_id.split("|")[0] === "bill") {
      const refusal = blocked(FORMS.bill);
      if (refusal) return refusal;
      const step = interaction.data.custom_id.split("|")[1]; // 修改表單的 custom_id 只有 "bill"
      if (step === "scan") {
        ctx.waitUntil(runScan(interaction, env, ([image]) => {
          const { values, notes } = parseBillImage(image);
          return billPreview(values, notes);
        }));
        return Response.json({ type: 5, data: { flags: EPHEMERAL } });
      }
      if (interaction.type === 5) return Response.json({ type: 7, data: billPreview(formValues(interaction)) });
      const shown = billFromMessage(interaction.message);
      if (step === "edit") return openForm("bill", shown);
      if (["save", "replace"].includes(step) && !Object.keys(FORMS.bill.check(shown)).length) {
        ctx.waitUntil(runBackend(interaction, { ...FORMS.bill.params(shown), replace: step === "replace" }, env, {
          inPlace: true, onExisting: existing => billPreview(shown, billNotes(interaction.message), existing),
          // 被擋下時文字照舊，按鈕也要是原本那顆（登記或更新）
          restore: { ...billPreview(shown, [], step === "replace" ? { amount: "", usage: "" } : undefined), content: interaction.message.content },
        }));
        return Response.json({ type: 7, data: { content: "⏳ 登記中，請稍等…", components: [] } });
      }
      return Response.json({ type: 7, data: { content: "已取消，沒有登記", embeds: [], components: [] } });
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

const BILL_TYPES = [["水費", "water"], ["電費", "electric"], ["瓦斯", "gas"]]; // 值同 Code.gs 的 UTILITY_TYPES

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
  bill: {
    title: "修改帳單",
    privateToMe: true,
    fields: [
      { id: "type", label: "種類", options: BILL_TYPES, mustPick: true },
      { id: "month", label: "帳單月份", hint: "收費年月，格式 2027-01", required: true, max: 7 },
      { id: "months", label: "計費月數", hint: "水、電、瓦斯通常是 2", required: true, max: 2 },
      { id: "amount", label: "金額", hint: "只填數字", max: 9 },
      { id: "usage", label: "用量", hint: "幾度，只填數字", max: 9 },
    ],
    check({ type, month, months, amount, usage }) {
      const errors = {};
      if (!BILL_TYPES.some(t => t[1] === type)) errors.type = "請選帳單種類";
      if (!/^20\d\d-(0[1-9]|1[0-2])$/.test(month)) errors.month = "帳單月份請用 2027-01 這種格式";
      if (!/^([1-9]|1[0-2])$/.test(months)) errors.months = "計費月數請填 1～12";
      if (amount && !/^\d+(\.\d+)?$/.test(amount)) errors.amount = "金額只能填數字";
      if (usage && !/^\d+(\.\d+)?$/.test(usage)) errors.usage = "用量只能填數字";
      if (!amount && !usage) errors.amount = "金額和用量至少要有一個";
      return errors;
    },
    params: ({ type, month, months, amount, usage }) => ({ action: "addBotBill", type, billingMonth: month, months, amount, usage }),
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

// ====== 體組成截圖 ======
// 上傳截圖 → 後端認字 → 這裡用名稱找數值 → 本人核對後才寫入。
// 原則：沒把握就當「未讀到」，不猜。數值只放在本人看得到的訊息裡，不另外存。

const BODY = { privateToMe: true };

const BODY_PARTS = [["左手", "ArmL"], ["右手", "ArmR"], ["軀幹", "Trunk"], ["左腿", "LegL"], ["右腿", "LegR"]];
const partFields = (suffix, prefix, unit) => BODY_PARTS.map(([zh, part]) => [zh + suffix, prefix + part, unit]);

// 核對訊息的三欄：[截圖上的名稱, Code.gs 的欄位, 單位]。單位是 kg、% 與「小數」的項目，截圖上一定有小數點
const BODY_GROUPS = [
  ["全身", [
    ["體重", "weight", "kg"], ["體脂率", "bodyFat", "%"], ["體脂肪量", "fatMass", "kg"], ["骨骼肌重", "skeletalMuscle", "kg"],
    ["肌肉量", "muscleMass", "kg"], ["身體水分量", "bodyWater", "kg"], ["蛋白質量", "protein", "kg"], ["基礎代謝率", "bmr", "kcal"],
    ["內臟脂肪", "visceralFat", ""], ["身體年齡", "bodyAge", "歲"], ["推測腰臀比", "whr", "小數"],
  ]],
  ["四肢肌肉", [...partFields("肌肉量", "muscle", "kg"), ...partFields("肌肉比率", "ref", "%")]],
  ["四肢脂肪", partFields("脂肪量", "fat", "kg")],
];
const BODY_FIELDS = BODY_GROUPS.flatMap(([, fields]) => fields);

// 不登記但要認得的名稱，不然「標準體重」會被當成「體重」
const BODY_IGNORED = ["標準體重", "去脂體重", "體重控制", "肌肉控制", "脂肪控制", "肌肉率", "骨骼肌率", "身體水分率", "蛋白質率", "皮下脂肪量", "皮下脂肪率"];
const BODY_NAMES = [...BODY_FIELDS.map(f => f[0]), ...BODY_IGNORED].sort((a, b) => b.length - a.length);

// 卡片圖示常被認成雜字黏在名稱前面，所以只比對結尾。
// 「體重」「肌肉量」本身是別的名稱的結尾：前面還有中文字就可能是別項認錯字，不採用。
function bodyField(text) {
  const clean = toHalfWidth(text).replace(/内/g, "內");
  const name = BODY_NAMES.find(n => clean.endsWith(n));
  if (!name) return null;
  if (["體重", "肌肉量"].includes(name) && /\p{Script=Han}$/u.test(clean.slice(0, -name.length))) return null;
  return BODY_FIELDS.find(f => f[0] === name) || null;
}

// 數字與單位要整段符合，少了小數點（22.5 讀成 225）也不採用
function bodyNumber(text, unit) {
  const m = /^(\d+(?:\.\d+)?)(kg|kcal|%|歲)?$/i.exec(toHalfWidth(text));
  if (!m || (m[2] && m[2].toLowerCase() !== unit)) return null;
  if (["kg", "%", "小數"].includes(unit) && !m[1].includes(".")) return null;
  return Number(m[1]);
}

// 同一半邊（畫面是左右兩欄卡片）、高度重疊的字詞接成一行
function bodyLines({ width, words }) {
  const lines = [];
  const items = words.map(([text, x0, y0, x1, y1]) => ({ text, x0, y: (y0 + y1) / 2, h: y1 - y0, right: (x0 + x1) / 2 > width / 2 }));
  for (const w of items.sort((a, b) => a.y - b.y)) {
    const line = lines.find(l => l.right === w.right && Math.abs(l.y - w.y) < 0.5 * Math.max(l.h, w.h));
    if (line) line.words.push(w);
    else lines.push({ right: w.right, y: w.y, h: w.h, words: [w] });
  }
  return lines.map(l => ({ right: l.right, y: l.y, text: l.words.sort((a, b) => a.x0 - b.x0).map(w => w.text).join("") }));
}

// 多張截圖合併；同一項在兩張讀到不同數字就不採用 → { values, conflicts, guessedWeight }
export function parseBodyImages(images) {
  const values = {}, conflicts = new Set();
  for (const image of images) {
    const lines = bodyLines(image);
    for (const label of lines) {
      const field = bodyField(label.text);
      if (!field) continue;
      const [name, key, unit] = field;
      // 數值在名稱正下方，距離約畫面寬度的 9%；下一張卡片在 33%
      const below = lines.filter(l => l.right === label.right && l.y > label.y && l.y - label.y < image.width * 0.16 && /^\d/.test(toHalfWidth(l.text)))
        .sort((a, b) => a.y - b.y)[0];
      const value = below ? bodyNumber(below.text, unit) : null;
      if (value === null) continue;
      if (key in values && values[key] !== value) conflicts.add(name);
      values[key] = value;
    }
  }
  for (const [name, key] of BODY_FIELDS) if (conflicts.has(name)) delete values[key];
  // 圖示被認成中文字時「體重」會被當成別項而沒讀到：改找截圖上唯一符合「體重 × 體脂率 ＝ 體脂肪量」的公斤數
  let guessedWeight = false;
  if (!values.weight && !conflicts.has("體重") && values.bodyFat && values.fatMass) {
    const numbers = images.flatMap(image => bodyLines(image).map(l => bodyNumber(l.text, "kg"))).filter(n => n !== null);
    const fits = new Set(numbers.filter(n => Math.abs(n * values.bodyFat / 100 - values.fatMass) <= 0.05 + n * 0.0005)); // 兩個數字都只印到小數一位
    if (fits.size === 1) { values.weight = [...fits][0]; guessedWeight = true; }
  }
  return { values, conflicts: [...conflicts], guessedWeight };
}

// 數字之間對不起來時提醒核對，不擋
export function bodyWarnings(v) {
  const warnings = [];
  const sum = prefix => BODY_PARTS.reduce((t, [, part]) => t + (v[prefix + part] || 0), 0);
  if (v.weight && (v.weight < 30 || v.weight > 250)) warnings.push("體重不在 30～250");
  if (v.bodyFat > 75) warnings.push("體脂率超過 75");
  if (v.weight && v.bodyFat && v.fatMass && Math.abs(v.weight * v.bodyFat / 100 - v.fatMass) > 0.5) warnings.push("體重 × 體脂率跟體脂肪量對不起來");
  const heavy = v.weight ? BODY_FIELDS.filter(([, key, unit]) => unit === "kg" && key !== "weight" && v[key] >= v.weight).map(f => f[0]) : [];
  if (heavy.length) warnings.push(heavy.join("、") + "比體重還重");
  if (v.muscleMass && sum("muscle") > v.muscleMass + 0.5) warnings.push("四肢與軀幹肌肉量加起來超過全身");
  if (v.fatMass && sum("fat") > v.fatMass + 0.5) warnings.push("四肢與軀幹脂肪量加起來超過全身");
  return warnings;
}

// 修改表單的內容，一行一項「體重 70.5」；刪掉或留空＝不登記那項
export function parseBodyLines(text) {
  const values = {}, badLines = [], seen = new Set();
  for (const line of String(text || "").split("\n")) {
    if (!line.trim()) continue;
    const m = /^(\S+?)(?:\s*[:：]\s*|\s+|$)(.*)$/.exec(line.normalize("NFKC").trim());
    const field = BODY_FIELDS.find(f => f[0] === m?.[1]);
    const value = (m?.[2] || "").trim();
    if (field && !seen.has(field[1]) && (!value || /^\d+(\.\d+)?$/.test(value))) {
      seen.add(field[1]);
      if (value) values[field[1]] = Number(value);
    } else {
      if (field) delete values[field[1]];
      badLines.push(line.trim().slice(0, 30));
    }
  }
  return { values, badLines };
}

function openBodyUpload() {
  return Response.json({ type: 9, data: { custom_id: "body|scan", title: "登記體組成", components: [
    // 不預填今天：截圖常是之後才傳的，記錯日期很難發現
    { type: 18, label: "哪一天量的", description: DATE_HINT, component: { type: 4, custom_id: "date", style: 1, required: true, max_length: 10 } },
    { type: 18, label: "測量結果截圖", description: "同一次測量的截圖一起選，順序不限，最多 10 張", component: {
      type: 19, custom_id: "images", min_values: 1, max_values: 10, required: true, file_types: ["image"] } },
  ] } });
}

function openBodyEdit({ date, values }) {
  return Response.json({ type: 9, data: { custom_id: "body|edited", title: "修改體組成", components: [
    { type: 18, label: "哪一天量的", description: DATE_HINT, component: { type: 4, custom_id: "date", style: 1, required: true, max_length: 10, value: date || undefined } },
    { type: 18, label: "數值", description: "一行一項，名稱和數字中間空一格；沒有的留空", component: {
      type: 4, custom_id: "values", style: 2, required: true, max_length: 2000, value: BODY_FIELDS.map(([name, key]) => `${name} ${values[key] ?? ""}`).join("\n") } },
  ] } });
}

// 核對訊息。日期放在 embed 標題、數值放在欄位，按按鈕時 Discord 會整則送回來
function bodyPreview({ date, values, conflicts = [], badLines = [], guessedWeight }) {
  const missing = BODY_FIELDS.filter(f => !(f[1] in values)).map(f => f[0]);
  const notes = [
    !date && "日期要用 2027-01-05 這種格式，請按「修改」補上",
    !values.weight && "沒有體重，不能登記，請按「修改」補上",
    guessedWeight && `「體重」那格沒認出來，${values.weight} 是用體脂率和體脂肪量驗算找到的，請特別核對`,
    conflicts.length && `不同截圖讀到的數字不一樣：${conflicts.join("、")}`,
    badLines.length && `這幾行看不懂，沒有採用：${badLines.map(plain).join("、")}`.slice(0, 600),
    missing.length && `未讀到：${missing.join("、")}`,
    ...bodyWarnings(values).map(w => w + "，請核對"),
  ].filter(Boolean);
  const button = (label, step, style) => ({ type: 2, style, label, custom_id: "body|" + step });
  return {
    flags: EPHEMERAL,
    content: ["**還沒登記，請跟截圖核對**", ...notes.map(n => "⚠️ " + n), "-# 同一天已有紀錄時會更新那一筆，未讀到的項目不動"].join("\n"),
    embeds: [{
      title: `體組成 ${date || "（未填日期）"}`,
      fields: BODY_GROUPS.map(([name, fields]) => ({ name, inline: true, value: fields.map(([zh, key]) => `${zh}：${values[key] ?? "—"}`).join("\n") })),
    }],
    components: [{ type: 1, components: [
      ...(date && values.weight ? [button("確認登記", "save", 1)] : []), button("修改", "edit", 2), button("取消", "cancel", 2),
    ] }],
  };
}

function bodyFromMessage(message) {
  const embed = message?.embeds?.[0];
  const lines = (embed?.fields || []).map(f => f.value).join("\n").replace(/—/g, "");
  return { date: parseDay(String(embed?.title || "").replace("體組成 ", "")), values: parseBodyLines(lines).values };
}

// 上傳的圖片交給後端認字，build(認出的字詞) 產生核對訊息
async function runScan(interaction, env, build) {
  const original = `${DISCORD_API}/webhooks/${interaction.application_id}/${interaction.token}/messages/@original`;
  const { attachments = {} } = interaction.data.resolved || {};
  const ids = interaction.data.components.map(c => c.component).find(c => c.custom_id === "images")?.values || [];
  let data;
  try {
    const { images } = await callBackend(env, { action: "getBotImageText", urls: ids.map(id => attachments[id]?.url).filter(Boolean) });
    data = build(images);
  } catch (err) {
    console.error(err.message);
    data = { content: `⚠️ ${err.message}` };
  }
  await sendDiscord("PATCH", original, data);
}

// ====== 水電瓦斯帳單照片 ======
// 紙本是拍的，會歪斜，所以先估傾斜、把字詞接回一行，再用名稱找右邊的數字。
// 原則同體組成：沒把握就不採用。帳單上有別的數字可以驗算的（每度電價、指針、小計），對不起來也不採用。
// 照片裡有姓名、地址、電號：只取要登記的幾個數字，其他文字不顯示、不寫進日誌。

const BILL_WORDS = {
  water: ["用水地址", "水表號碼", "總用水度數", "用水計費期間", "水費項目小計", "污水下水道"],
  electric: ["用電地址", "電價種類", "經常度數", "流動電費", "饋線代號", "每度平均電價"],
  gas: ["裝置地址", "本期累計度", "本期計費度", "從量費", "調整價差", "上期計費日"],
};

// 每個字詞往右接最近的鄰居 → 一串一串的字詞。key 是要比較的高度（y＝原圖、flat＝拉平後）
function chainWords(words, key) {
  const sorted = [...words].sort((a, b) => a.x0 - b.x0);
  const taken = new Set(), chains = [], next = new Map();
  sorted.forEach((w, i) => {
    let best = null;
    for (let j = i + 1; j < sorted.length && sorted[j].x0 < w.x1 + 1.5 * w.h; j++) {
      const n = sorted[j], h = Math.min(w.h, n.h);
      if (taken.has(n) || n.x0 < w.x1 - 0.5 * h || Math.abs(n[key] - w[key]) > 0.45 * h) continue;
      if (!best || n.x0 < best.x0) best = n;
    }
    if (best) { taken.add(best); next.set(w, best); }
  });
  for (const w of sorted) {
    if (taken.has(w)) continue;
    const chain = [];
    for (let c = w; c; c = next.get(c)) chain.push(c);
    chains.push(chain);
  }
  return chains;
}

// 傾斜在照片各處不一樣（透視），用長的字串估「位置 → 斜率」的平面：斜率 = a + b·x + c·y
function fitSlope(chains) {
  let samples = [];
  for (const chain of chains) {
    const first = chain[0], last = chain[chain.length - 1], span = last.x - first.x;
    if (chain.length > 2 && span > 5 * first.h) samples.push({ x: (first.x + last.x) / 2, y: (first.y + last.y) / 2, s: (last.y - first.y) / span, w: span });
  }
  if (!samples.length) return [0, 0, 0];
  const bySlope = [...samples].sort((p, q) => p.s - q.s);
  const middle = bySlope[bySlope.length >> 1].s;
  samples = samples.filter(p => Math.abs(p.s - middle) < 0.06); // 接錯行的會差很多
  if (samples.length < 8) return [middle, 0, 0];
  const m = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
  for (const p of samples) {
    const v = [1, p.x / 1000, p.y / 1000, p.s];
    for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) m[r][c] += p.w * v[r] * v[c];
  }
  for (let i = 0; i < 3; i++) {
    if (Math.abs(m[i][i]) < 1e-6) return [middle, 0, 0];
    for (let r = 0; r < 3; r++) {
      if (r === i) continue;
      const k = m[r][i] / m[i][i];
      for (let c = i; c < 4; c++) m[r][c] -= k * m[i][c];
    }
  }
  return [m[0][3] / m[0][0], m[1][3] / m[1][1] / 1000, m[2][3] / m[2][2] / 1000];
}

function billSegments({ words }) {
  const items = words.map(([text, x0, y0, x1, y1]) => ({ text: toHalfWidth(text), x0, x1, x: (x0 + x1) / 2, y: (y0 + y1) / 2, h: Math.max(y1 - y0, 1) })).filter(w => w.text);
  const [a, b, c] = fitSlope(chainWords(items, "y"));
  for (const w of items) w.flat = w.y - (a + c * w.y) * w.x - b * w.x * w.x / 2;
  return chainWords(items, "flat").map(chain => ({
    text: chain.map(w => w.text).join(""), x0: chain[0].x0, x1: chain[chain.length - 1].x1,
    y: chain.reduce((t, w) => t + w.flat, 0) / chain.length, h: chain.map(w => w.h).sort((p, q) => p - q)[chain.length >> 1],
  }));
}

// 名稱後面的文字：同一串裡接著的優先，沒有才找右邊同一行的。
// twoLine：名稱下面還有一行英文、數字印在兩行中間（水費單）
function billTexts(segments, label, { twoLine = false } = {}) {
  const found = [];
  for (const s of segments) {
    const at = s.text.indexOf(label);
    if (at < 0) continue;
    const rest = s.text.slice(at + label.length).replace(/^\(元\)/, "").replace(/^[A-Za-z()$:：.]+/, "");
    if (rest) { found.push(rest); continue; }
    const off = o => (twoLine ? o.y - s.y - 0.6 * s.h : o.y - s.y);
    const right = segments.filter(o => o !== s && o.x0 > s.x1 - 0.5 * s.h && Math.abs(off(o)) < (twoLine ? 0.9 : 0.6) * s.h && /[\d\u4e00-\u9fff]/.test(o.text)).sort((p, q) => p.x0 - q.x0);
    if (!right.length) continue;
    const near = right.filter(o => o.x0 < right[0].x1).sort((p, q) => Math.abs(off(p)) - Math.abs(off(q)))[0];
    found.push(near.text + right.filter(o => o.x0 >= near.x1).map(o => "｜" + o.text).join(""));
  }
  return found;
}

// 同一個名稱在帳單上出現好幾次時，讀到的數字要都一樣才採用 → { value, times }
// 整數超過 5 位或 0 開頭的是電號、水號這類編號，不是金額或度數
function billNumber(segments, label, options) {
  const numbers = billTexts(segments, label, options).map(t => /^[:：$*]*(-?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)(?:元|度|S)?(?:｜|$)/.exec(t)).filter(Boolean).map(m => m[1].replace(/,/g, "")).filter(t => /^-?(0|[1-9]\d{0,4})(\.\d+)?$/.test(t)).map(Number);
  return new Set(numbers).size === 1 ? { value: numbers[0], times: numbers.length } : { value: null, times: 0 };
}

const rocMonth = (year, month) => (+month >= 1 && +month <= 12 ? `${+year + 1911}-${month}` : "");
// 不存在的日期（9/31）回 NaN，表示認錯字了
const rocDay = (y, m, d) => {
  const day = new Date(Date.UTC(+y + 1911, m - 1, +d));
  return day.getUTCMonth() === m - 1 && day.getUTCDate() === +d ? day.getTime() : NaN;
};

// 照片的字詞 → { values: 表單的值, notes: 要提醒核對的事 }
export function parseBillImage(image) {
  const segments = billSegments(image);
  const all = segments.map(s => s.text).join("\n");
  const number = (label, options) => billNumber(segments, label, options).value;
  const scores = Object.entries(BILL_WORDS).map(([type, list]) => [list.filter(w => all.includes(w)).length, type]).sort((p, q) => q[0] - p[0]);
  if (scores[0][0] < 2 || scores[0][0] === scores[1][0]) throw new Error("認不出是哪一種帳單，請確認照片清楚、整張帳單都有拍到（目前支援水費、電費、瓦斯）");
  const type = scores[0][1], notes = [];
  const total = billNumber(segments, "應繳總金額");
  let amount = Number.isInteger(total.value) ? total.value : null, usage, usageCheck = null, amountCheck = total.times > 1 || null;
  let month = "", period = null;
  // check：true＝驗算過、false＝對不起來、null＝沒有數字可以驗算
  const same = (...numbers) => (numbers.includes(null) ? null : numbers[0] === numbers.slice(1).reduce((t, n) => t + n, 0));

  if (type === "electric") {
    usage = number("經常度數");
    const price = number("每度平均電價");
    const fits = n => Math.abs(amount / n - price) < 0.006;
    if (amount && price) {
      if (usage) usageCheck = fits(usage);
      if (!usageCheck) {
        // 這幾行印得很擠，名稱可能認歪：改找整張帳單唯一符合「金額 ÷ 度數 ＝ 每度平均電價」的數字
        const candidates = new Set(image.words.map(w => toHalfWidth(w[0]).replace(/,/g, "")).filter(t => /^\d{2,5}$/.test(t)).map(Number).filter(fits));
        if (candidates.size === 1) {
          const read = usage;
          usage = [...candidates][0];
          usageCheck = true;
          notes.push(`「經常度數」${read === null ? "沒讀到" : `讀到 ${read}，跟每度平均電價對不起來`}，用量 ${usage} 是用電價反推找到的，請特別核對`);
        }
      }
    }
    period = /(1\d\d)\/(\d\d)\/(\d\d)至(1\d\d)\/(\d\d)\/(\d\d)/.exec(all);
    if (period) month = rocMonth(period[4], period[5]); // 電費單沒印收費年月，用計費期間的最後一天
  } else if (type === "water") {
    usage = number("總用水度數", { twoLine: true });
    const shared = /^(\d+)\/戶數/.exec(billTexts(segments, "戶數:")[0] || "");
    usageCheck = usage === null ? null : same(usage, number("本期用水度數"), shared ? +shared[1] : all.includes("分攤") ? null : 0);
    amountCheck = same(amount, number("水費項目小計"), number("代徵費款小計")) ?? amountCheck;
    period = /^(1\d\d)(\d\d)(\d\d)｜?\/｜?(1\d\d)(\d\d)(\d\d)/.exec(billTexts(segments, "用水計費期間", { twoLine: true })[0] || "");
    const printed = /^(1\d\d)年(\d\d)月$/m.exec(all);
    if (printed) month = rocMonth(printed[1], printed[2]);
    else if (period) month = rocMonth(period[4], period[5]);
  } else {
    usage = number("本期計費度");
    usageCheck = same(number("本期累計度"), number("上期累計度"), usage);
    const printed = /^(1\d\d)年(\d\d)月/.exec(billTexts(segments, "收費年月")[0] || "");
    if (printed) month = rocMonth(printed[1], printed[2]);
    const day = label => /^(1\d\d)年(\d\d)月(\d\d)日/.exec(billTexts(segments, label)[0] || "");
    const from = day("上期計費日"), to = day("本期計費日");
    if (from && to) period = [0, ...from.slice(1), ...to.slice(1)];
    const fees = ["基本費", "從量費", "調整價差"].map(label => number(label));
    const regular = fees.includes(null) ? null : fees[0] + fees[1] + fees[2];
    if (amount !== null && regular !== null) {
      if (regular === amount) amountCheck = true;
      else notes.push(`基本費＋從量費＋調整價差是 ${regular}，跟應繳總額 ${amount} 不同；有設備費或前期未繳時，金額請改成 ${regular}`);
    }
  }

  if (usageCheck === false) { notes.push(`用量讀到 ${usage}，跟帳單上其他數字對不起來，沒有採用`); usage = null; }
  else if (usage !== null && usageCheck === null) notes.push("用量沒有其他數字可以驗算，請特別核對");
  if (amountCheck === false) { notes.push(`金額讀到 ${amount}，跟小計加起來不一樣，沒有採用`); amount = null; }
  else if (amount !== null && amountCheck === null) notes.push("金額沒有其他數字可以驗算，請特別核對");
  const days = period ? (rocDay(...period.slice(4, 7)) - rocDay(...period.slice(1, 4))) / 86400000 : 0;
  const months = days >= 25 && days <= 36 ? 1 : 2; // 台灣水電、台北瓦斯都是兩個月一期，讀不到就用 2
  if (month && period) {
    // 期間長度要合理；帳單月份要是計費期間結束的當月或下個月
    const gap = +month.slice(0, 4) * 12 + +month.slice(5) - ((+period[4] + 1911) * 12 + +period[5]);
    if (!(months === 1 || (days >= 50 && days <= 75)) || gap < 0 || gap > 1) { notes.push(`帳單月份讀到 ${month}，跟計費期間對不起來，沒有採用`); month = ""; }
  } else if (month) notes.push("帳單月份沒有其他日期可以對照，請特別核對");
  return { values: { type, month, months: String(months), amount: String(amount ?? ""), usage: String(usage ?? "") }, notes };
}

// 從核對訊息讀回數值
function billFromMessage(message) {
  const fields = String(message?.embeds?.[0]?.description || "").split("\n").map(line => {
    const at = line.indexOf("：");
    return { name: line.slice(0, at), value: line.slice(at + 1) };
  });
  return { type: "", month: "", months: "", amount: "", usage: "", ...valuesFromMessage("bill", { embeds: [{ fields }] }) };
}

// 核對訊息上的判讀提醒，再次確認時要留著（其他幾行 billPreview 會重新產生）
function billNotes(message) {
  return String(message?.content || "").split("\n").filter(line => line.startsWith("⚠️ ")).map(line => line.slice(3))
    .filter(note => !/^(未讀到：|這個月已經記過|還不能登記)/.test(note));
}

function openBillUpload() {
  return Response.json({ type: 9, data: { custom_id: "bill|scan", title: "登記水電瓦斯帳單", components: [
    { type: 18, label: "帳單照片", description: "一次一張帳單（水費、電費或瓦斯），整張拍清楚", component: {
      type: 19, custom_id: "images", min_values: 1, max_values: 1, required: true, file_types: ["image"] } },
  ] } });
}

// 核對訊息。existing＝後端說這個月已經記過，要再按一次才更新
function billPreview(values, notes = [], existing) {
  const errors = Object.values(FORMS.bill.check(values));
  const missing = FORMS.bill.fields.filter(f => !values[f.id]).map(f => f.label);
  const old = existing && [existing.amount !== "" && `金額 ${existing.amount}`, existing.usage !== "" && `用量 ${existing.usage}`].filter(Boolean).join("、");
  const lines = [
    existing && `這個月已經記過（${old}），要更新成下面的數值嗎？`,
    missing.length && `未讀到：${missing.join("、")}`, ...notes, ...(missing.length ? [] : errors),
    errors.length && "還不能登記，請按「修改」補上",
  ].filter(Boolean);
  const button = (label, step, style) => ({ type: 2, style, label, custom_id: "bill|" + step });
  return {
    flags: EPHEMERAL,
    content: ["**還沒登記，請跟帳單核對**", ...lines.map(n => "⚠️ " + n), ...(existing ? ["-# 留空的項目保留原本的數值"] : [])].join("\n"),
    // 一項一行：embed 的欄位在手機上會排得很長
    embeds: [{ title: "水電瓦斯帳單", description: valuesEmbed("bill", values).fields.map(f => `${f.name}：${f.value}`).join("\n") }],
    components: [{ type: 1, components: [
      ...(errors.length ? [] : [existing ? button("更新那一筆", "replace", 1) : button("確認登記", "save", 1)]), button("修改", "edit", 2), button("取消", "cancel", 2),
    ] }],
  };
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
// restore：按下時已經先收起按鈕的訊息，被擋下時用它改回原樣。
// onExisting(既有那筆)：後端說已經有資料、還沒寫入時，產生再確認一次的訊息。
async function runBackend(interaction, params, env, { retry, inPlace = false, restore, onExisting } = {}) {
  const webhook = `${DISCORD_API}/webhooks/${interaction.application_id}/${interaction.token}`;
  const original = `${webhook}/messages/@original`;
  const clear = inPlace ? { embeds: [], components: [] } : {};
  let data;
  try {
    data = await callBackend(env, params);
  } catch (err) {
    console.error(err.message);
    const content = `⚠️ ${err.message}`;
    if (inPlace && err.rejected) {
      if (restore) await sendDiscord("PATCH", original, restore);
      return sendDiscord("POST", webhook, { content, flags: EPHEMERAL });
    }
    await sendDiscord("PATCH", original, { content, ...clear });
    if (err.rejected && retry) await sendDiscord("POST", webhook, retry(err.message));
    return;
  }
  if (data.existing) return sendDiscord("PATCH", original, onExisting(data.existing));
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
      const where = ["addBotBloodPressure", "addBotBody"].includes(params.action) ? "到網頁的健康頁看"
        : params.action === "addBotSleep" ? "到網頁的訓練頁看睡眠"
        : params.action === "addBotBill" ? "到網頁的帳單頁看水電瓦斯"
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
