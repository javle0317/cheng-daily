// 把斜線指令註冊到 Discord：node scripts/register-discord-commands.mjs
// 指令的名稱、說明或參數改了才要重跑。Bot Token 在提示時貼上，不顯示也不存檔。
import readline from "node:readline";
import { Writable } from "node:stream";

// 只出現在伺服器
const GUILD_COMMANDS = [
  {
    name: "行程",
    description: "查某一天的行程",
    options: [{ type: 3, name: "日期", description: "格式 2027-01-05，不填＝今天", required: false }],
  },
  { name: "新增行程", description: "開表單新增一筆行程" },
  { name: "新增旅遊", description: "開表單新增旅遊或寵物外宿（可跨天）" },
];

// 只出現在跟 Bot 的私訊（contexts 1＝BOT_DM）；私訊指令只能註冊成全域
const DM_COMMANDS = [
  { name: "血壓", description: "登記自己的血壓", contexts: [1], integration_types: [0] },
  { name: "睡眠", description: "登記自己的睡眠", contexts: [1], integration_types: [0] },
];

function askToken() {
  process.stdout.write("貼上 Bot Token 後按 Enter（畫面不會顯示）：");
  const muted = new Writable({ write: (chunk, enc, done) => done() });
  const rl = readline.createInterface({ input: process.stdin, output: muted, terminal: true });
  return new Promise(resolve => rl.question("", answer => { rl.close(); console.log(); resolve(answer.trim()); }));
}

async function api(token, method, path, body) {
  const res = await fetch("https://discord.com/api/v10" + path, {
    method,
    headers: { Authorization: `Bot ${token}`, "Content-Type": "application/json", "User-Agent": "DiscordBot (https://discord.com, 1.0)" },
    body: body && JSON.stringify(body),
  });
  if (res.status === 401) throw new Error("Bot Token 不正確（到 Developer Portal 的 Bot 頁重設後再試）");
  if (!res.ok) throw new Error(`Discord 回應 ${res.status}：${await res.text()}`);
  return res.json();
}

try {
  const token = await askToken();
  if (!token) throw new Error("沒有輸入 Bot Token");
  const app = await api(token, "GET", "/applications/@me");
  const guilds = await api(token, "GET", "/users/@me/guilds");
  if (guilds.length !== 1) throw new Error(`Bot 應該只在一個伺服器裡，目前是 ${guilds.length} 個`);
  const done = await api(token, "PUT", `/applications/${app.id}/guilds/${guilds[0].id}/commands`, GUILD_COMMANDS);
  const doneDm = await api(token, "PUT", `/applications/${app.id}/commands`, DM_COMMANDS);
  const names = list => list.map(c => "/" + c.name).join("、");
  console.log(`已註冊到「${guilds[0].name}」：${names(done)}`);
  console.log(`已註冊到私訊：${names(doneDm)}`);
} catch (err) {
  console.error("失敗：" + err.message);
  process.exitCode = 1;
}
