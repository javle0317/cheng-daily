# cheng-daily（承日常）

個人生活小助手。純靜態 HTML/JS（GitHub Pages）+ 單一 Google Apps Script 後端（`apps-script/Code.gs`）+ Google Sheet。
這裡只列最容易踩的規則；**功能怎麼運作、欄位、版面都在 README.md，改某一塊之前先讀對應段落**。

## 工作流程
- 做完一項改動：跑 `node scripts/regression-check.js`，過了就**直接 commit 並 push 到 main**，不用再問（Dean 直接在線上檢查）。
- 文件跟著程式走：改了行為、版面、欄位、慣例，同一個 commit 更新 README.md；細節寫 README，本檔只放「會踩雷」的規則。純內部重構不用。
- 改了 js/css，commit 前要更新 HTML 的 `?v=`（pre-commit hook 會做；新環境先跑 `sh scripts/install-hooks.sh`）。
- 改了 `Code.gs`：同步 `BACKEND_VERSION` 與 `shared.js` 的 `BACKEND_MIN_VERSION`，並提醒 Dean 手動貼進 Apps Script 重新部署。
- 本機預覽：`python3 -m http.server 8791`（`.claude/launch.json`）。

## 保密
repo 是公開的。真實的健康、訓練紀錄、裝潢報價（商家、金額）**只放 Sheet**，不寫進任何 repo 檔案。

## 前端
- 每頁先定義 `window.loadPageData` 再呼叫 `initAuth()`；API 一律 POST，不用 GET 寫入。
- 送出期間鎖控制項：表單用 `setFormBusy`，列表項目用 `withRowLock`。送出期間除了送出鈕的 `disabled`，不要自己改其他狀態。
- 太長的名稱加 `.truncate`（`.item-text` 已內建）；title 與點擊展開由 `shared.js` 統一處理，不要每頁自己寫。
- 新增頁面：`shared.js` 的 `APP_NAV` 加一筆，該頁 `<body>` 加 `data-page`；不要手寫導覽連結。
- 新增寫死的家庭專屬值（人名、寵物名、習慣 id、銀行、年齡／目標體重…）時，補進 README「新手改名清單」。

## Google Sheet 分頁
- **全新的分頁**用 `ensureSheet(名稱, 表頭陣列)` 自動建立，並把「分頁名稱＋欄位」寫進 `Code.gs` 開頭的清單註解；名稱與欄位順序之後不能改。
- **既有分頁**（Events、Habits、HabitLog、InBody、LabResults…）用 `getSheet`，缺分頁或缺欄位就丟錯；不要改成自動建立或自動補欄位，避免資料寫錯位置。要加欄位就請 Dean 手動補在表頭最後面。
- 寫入純文字（日期、數字、使用者輸入）要防自動轉型與公式：`setNumberFormat("@")`、`appendRowSafe_`／`setTextSafe_`。

## 要一起改的地方
- **習慣哪天出現**（暫停、`skipOnTrip` 旅遊略過、訓練日）：前端 `habitActiveOn`／`isHabitPaused` ↔ 後端 `habitActiveToday_`／`isTripDay_`／`pausedHabitIds_`。
- **月曆／行程／習慣的判斷規則** ↔ 桌布頁的 `getWallpaperData_`。桌布頁（`wallpaper.html/js`）獨立，不載入 shared.js／app.js、不進 `APP_NAV`，只認 `WALLPAPER_TOKEN`（不是 `PASSWORD`）。
- **訓練排程**：`training-logic.js` 的 `trainingDay` ↔ `Code.gs` 的 `trainingDay_`；新制（`libraryVersion` 以 `flex-` 開頭）的大項代號 `TRAINING_FLEX_LABEL` ↔ `TRAINING_FLEX_CATEGORIES_`。第一期的舊規則要留著，舊紀錄與連續統計還在用。
- **特殊習慣 id** 寫死在程式裡，要跟 Sheet 的 Habits 那一列一致（行為見 README「習慣的呈現與連續統計」與各功能段落）：
  - 前後端都有：`CHALLENGE_HABIT_ID`、`HEALTH_HABIT_ID`（`app.js`）、`TRAINING_HABIT_ID`（`training-logic.js`）
  - 只在 `app.js`：`PRACTICE_HABIT_ID`、`LANG_HABIT_ID`；只在 `Code.gs`：`BODY_HABIT_ID`
- **Discord Bot**：`discord-worker/worker.mjs` ↔ `Code.gs` 的 `dispatchBot_`；只認 `BOT_KEY`（不是 `PASSWORD`）。指令定義在 `scripts/register-discord-commands.mjs`。改了 Worker 要提醒 Dean 重新貼到 Cloudflare。使用者 ID、公開金鑰、Token 不進 repo。
- **體組成欄位**：`Code.gs` 的 `INBODY_FIELDS`／`INBODY_SEGMENT_FIELDS` ↔ Worker 的 `BODY_GROUPS`（`/體組成` 截圖判讀）。沒把握就列為未讀到、一定要本人確認才寫入，不要改成自動寫入。
- **帳單照片**：Worker 的 `parseBillImage`（`/帳單`）↔ skill 的 `references/utilities.md`（每個欄位取帳單上的哪個數字）；種類 `BILL_TYPES` ↔ `Code.gs` 的 `UTILITY_TYPES`。驗算不過就不採用，不要放寬（唯一例外：瓦斯總額跟三項費用不同，可能是設備費，保留總額並提醒）；不可以把照片上的其他文字（姓名、地址、電號）顯示或記錄出來。
- **旅遊同步 Google 行事曆**：Google 全天事件的結束日「不含」當天，要 +1／-1 換算。

## 健康
- 缺資料是「未記錄」，不畫、不當 0；不做醫療診斷。目標值集中在 `health-charts.js` 的 `HEALTH_GOALS`。
- 四肢分段 15 欄（`INBODY_SEGMENT_FIELDS`）**不要併進 `INBODY_FIELDS`**，不然沒補表頭時連記體重都會失敗。
- 睡眠在訓練頁登記（`training-sleep.js`），健康頁沒有「今日」分頁；餐點、每週回顧的前端已移除，後端動作與 Sheet 分頁保留，不要當成沒用到而刪掉。

## 訓練（`training*.js`）
- 第一期與新制共用 `training.js`：改共用函式時兩邊都要看（`day.flex` 分流，新制畫面在 `training-flex.js`）。寫入一律用 `trWrite`，不要直接 `api(...)`；取某天的安排用 `dayOn(日期)`。
完整規則見 README「訓練」。
- 改動作或第一期菜單要更新 `TRAINING_LIBRARY_VERSION`；改新制菜單（`TRAINING_FLEX_MENU`）改的是 `TRAINING_FLEX_LIBRARY`（一定以 `flex-` 開頭）；動作下架不要刪，改標 `retired`（欄位第一次需要時再加）。
- 新動作先從現有動作庫挑，不夠才加；有跳／單腳承重／跨步一律 `footLoad: "high"`。影片、網紅的劑量與效果宣稱不採用，說明用自己的話寫。圖解只用原創 SVG。
- 進階建議（`suggestProgression`）只是建議，使用者按「確認」才寫入，也不會自動改劑量。安全底線：完成率高不能單獨觸發進階、整週最多一個動作 Progress、W8 一律降量（新制沒有 W8，改成測試週不進階，規則在 `suggestFlexProgression`）、疼痛 ≥ 3／晨起較痛／RPE 超標不得 Progress。改規則要連回歸檢查一起改。
- 反應工具**不能宣稱測到真實肢體反應時間**，畫面上的「螢幕點擊反應時間，含裝置延遲，不等於球場反應能力」要保留。計時用時間戳。
- 圖表狀態不能只靠顏色區分。

## 「貼上匯入」JSON
使用者傳報告、帳單、截圖、店名、食譜、報價單時，產出 JSON 給他貼。**格式只有一份來源：`.claude/skills/cheng-daily-import/`**，改欄位或規則就改那裡，不要抄回本檔；回歸檢查會驗證範例。改完提醒 Dean 跑 `sh scripts/package-skill.sh` 重新上傳 Claude app。

## 與 cheng-lingo 的關係
姊妹專案在 `../cheng-lingo`（英日語練習，獨立後端與 Sheet）。**兩邊不聯動**：daily 只有「字」「語」兩個連結連過去，語言練習是手動打卡；字帖在 lingo，食譜在這裡。
