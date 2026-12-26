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
    if (interaction.type !== 2) return reply("還不支援這個操作");

    const userId = (interaction.member?.user || interaction.user)?.id;
    if (!userId || ![env.USER_ME, env.USER_WIFE].includes(userId)) return reply("你沒有使用權限");
    if (interaction.data.name !== "行程") return reply("還不支援這個指令");

    const input = interaction.data.options?.find(o => o.name === "日期")?.value;
    const date = parseDay(input, taipeiToday());
    if (!date) return reply("日期請用 2027-01-05 這種格式，不填就是今天");

    // Discord 要求 3 秒內回應，Apps Script 不一定來得及：先回「處理中」，查到再補上
    ctx.waitUntil(sendSchedule(interaction, date, env));
    return Response.json({ type: 5 });
  },
};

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

async function sendSchedule(interaction, date, env) {
  let messages;
  try {
    messages = (await callBackend(env, { action: "getBotSchedule", date })).messages;
  } catch (err) {
    console.error(err.message);
    messages = [`⚠️ 讀取失敗：${err.message}`];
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
    throw new Error(err.name === "TimeoutError" ? "後端太久沒回應，請再試一次" : "連不上後端，請稍後再試");
  }
  if (json.ok) return json.data;
  if (json.error === "unauthorized") throw new Error("後端拒絕，請確認兩邊的 BOT_KEY 相同、Code.gs 已重新部署");
  throw new Error("後端發生錯誤");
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

// 只收 2027-01-05 這種格式，沒填＝今天；格式不對或日期不存在回 null
export function parseDay(input, today) {
  const text = String(input ?? "").trim();
  if (!text) return today;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
  const date = new Date(text + "T00:00:00Z");
  return !isNaN(date) && date.toISOString().slice(0, 10) === text ? text : null;
}
