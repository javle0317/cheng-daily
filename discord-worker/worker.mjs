/**
 * Discord Bot 的入口（Cloudflare Worker）：驗證 Discord 簽章與使用者，再轉給 Apps Script。
 * 整份貼進 Cloudflare 的線上編輯器部署，設定步驟見 README「Discord Bot」。
 *
 * 環境變數（值不寫進 repo）：
 *   DISCORD_PUBLIC_KEY  Developer Portal 的公開金鑰
 *   USER_ME / USER_WIFE 兩人的 Discord 使用者 ID，其他人一律拒絕
 *   APPS_SCRIPT_URL     Apps Script 的 /exec 網址（同 shared.js 的 WEBAPP_URL）
 *   BOT_KEY             跟 Apps Script 指令碼屬性的 BOT_KEY 相同
 */

const DISCORD_API = "https://discord.com/api/v10";
const EPHEMERAL = 64;        // 只有下指令的人看得到
const SUPPRESS_EMBEDS = 4;   // 不展開連結預覽
const BACKEND_TIMEOUT_MS = 20000; // 回應後最多只能再跑約 30 秒，要留時間回報錯誤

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

    // Discord 要求 3 秒內回應，Apps Script 不一定來得及：先回「處理中」，有結果再補上
    const later = params => {
      ctx.waitUntil(runBackend(interaction, params, env));
      return Response.json({ type: 5 });
    };

    if (interaction.type === 2) {
      const today = taipeiToday();
      switch (interaction.data.name) {
        case "行程": {
          const date = parseDay(interaction.data.options?.find(o => o.name === "日期")?.value || today);
          return date ? later({ action: "getBotSchedule", date }) : reply("日期請用 2027-01-05 這種格式，不填就是今天");
        }
        case "新增行程": return Response.json(eventForm(today));
        case "新增旅遊": return Response.json(tripForm(today));
      }
      return reply("還不支援這個指令");
    }

    if (interaction.type === 5) {
      const read = { event: readEvent, trip: readTrip }[interaction.data.custom_id];
      if (!read) return reply("還不支援這個表單");
      const values = formValues(interaction);
      const { error, params } = read(values);
      // 送出後表單就關了，把填過的內容還給使用者，不用重打
      if (error) return reply(`⚠️ 沒有新增：${error}\n\n你剛才填的：\n${Object.values(values).filter(Boolean).join("\n")}`.slice(0, 1900));
      return later(params);
    }
    return reply("還不支援這個操作");
  },
};

// ====== 表單（Discord 一張最多 5 欄）======

// 值要跟 Code.gs 的 owner 一致（me／wife／shared 與 PET_NAMES）
const OWNERS = [["一起", "shared"], ["承承", "me"], ["君君", "wife"], ["林萌", "林萌"], ["咪嚕", "咪嚕"]];

function textField(id, label, { description, value, required = false, max, long = false } = {}) {
  return { type: 18, label, description, component: { type: 4, custom_id: id, style: long ? 2 : 1, value, required, max_length: max } };
}

function ownerField() {
  const options = OWNERS.map(([label, value], i) => ({ label, value, default: i === 0 }));
  return { type: 18, label: "對象", component: { type: 3, custom_id: "owner", options } };
}

function eventForm(today) {
  return { type: 9, data: { custom_id: "event", title: "新增行程", components: [
    textField("title", "標題", { required: true, max: 200 }),
    textField("date", "日期", { description: "格式 2027-01-05", value: today, required: true, max: 10 }),
    textField("time", "時間", { description: "19:00 或 19:00-20:30，空白＝全天", max: 20 }),
    ownerField(),
    textField("notes", "備註", { max: 1000, long: true }),
  ] } };
}

function tripForm(today) {
  return { type: 9, data: { custom_id: "trip", title: "新增旅遊／外宿", components: [
    textField("title", "標題", { required: true, max: 200 }),
    textField("date", "開始日", { description: "格式 2027-01-05", value: today, required: true, max: 10 }),
    textField("endDate", "結束日", { description: "含當天，空白＝只有一天", max: 10 }),
    ownerField(),
    textField("notes", "備註", { max: 1000, long: true }),
  ] } };
}

function formValues(interaction) {
  const values = {};
  for (const { component } of interaction.data.components) {
    values[component.custom_id] = String((component.values ? component.values[0] : component.value) ?? "").trim();
  }
  return values;
}

function readEvent({ title, date, time, owner, notes }) {
  if (!title) return { error: "標題不能空白" };
  if (!parseDay(date)) return { error: "日期請用 2027-01-05 這種格式" };
  const range = parseTimeRange(time);
  if (!range) return { error: "時間請用 19:00 或 19:00-20:30，結束要晚於開始" };
  return { params: { action: "addBotEvent", title, date, ...range, owner, notes } };
}

function readTrip({ title, date, endDate, owner, notes }) {
  if (!title) return { error: "標題不能空白" };
  if (!parseDay(date) || (endDate && !parseDay(endDate))) return { error: "日期請用 2027-01-05 這種格式" };
  if (endDate && endDate < date) return { error: "結束日不能早於開始日" };
  return { params: { action: "addBotTrip", title, date, endDate, owner, notes } };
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

async function runBackend(interaction, params, env) {
  let messages;
  try {
    messages = (await callBackend(env, params)).messages;
  } catch (err) {
    console.error(err.message);
    messages = [`⚠️ ${err.message}`];
  }
  const webhook = `${DISCORD_API}/webhooks/${interaction.application_id}/${interaction.token}`;
  await sendDiscord("PATCH", `${webhook}/messages/@original`, messages[0]);
  for (const text of messages.slice(1)) await sendDiscord("POST", webhook, text);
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
    if (params.action.startsWith("add")) throw new Error("沒收到後端回應，不確定有沒有新增成功。請先用 /行程 查那天，沒有再重新新增");
    throw new Error(err.name === "TimeoutError" ? "後端太久沒回應，請再試一次" : "連不上後端，請稍後再試");
  }
  if (json.ok) return json.data;
  if (json.error === "unauthorized") throw new Error("後端拒絕，請確認兩邊的 BOT_KEY 相同、Code.gs 已重新部署");
  throw new Error(`後端沒有完成：${String(json.error).replace(/^Error: /, "")}`);
}

async function sendDiscord(method, url, content) {
  const res = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ content, flags: SUPPRESS_EMBEDS, allowed_mentions: { parse: [] } }),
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

// "19:00"、"19:00-20:30"（全形、9:00 也收）→ { time, endTime }；空白＝全天；看不懂或結束沒有晚於開始回 null
export function parseTimeRange(input) {
  const text = String(input ?? "").normalize("NFKC").replace(/\s/g, "");
  if (!text) return { time: "", endTime: "" };
  const m = /^(\d{1,2}:\d{2})(?:[-–~](\d{1,2}:\d{2}))?$/.exec(text);
  if (!m) return null;
  const [time, endTime] = [m[1], m[2] || ""].map(t => t && t.padStart(5, "0"));
  const valid = t => /^([01]\d|2[0-3]):[0-5]\d$/.test(t);
  if (!valid(time) || (endTime && (!valid(endTime) || endTime <= time))) return null;
  return { time, endTime };
}
