# cheng-daily（承日常）

個人生活小助手：待辦、習慣、行事曆、健康、帳單、練字。純靜態 HTML/JS（GitHub Pages）+ 單一 Google Apps Script 後端（`apps-script/Code.gs`）+ Google Sheet。完整慣例、部署步驟與回歸檢查見 README.md，改程式前先看一下，這裡只列最容易踩的：

- 每頁先定義 `window.loadPageData` 再呼叫 `initAuth()`；API 一律 POST，不用 GET 寫入。
- 送出期間鎖控制項：表單用 `setFormBusy`，列表項目用 `withRowLock`。`setFormBusy` 另外會標 `data-busy`，`shared.js` 的 capture 階段守門員會擋掉忙碌表單的 submit（即使別的程式——重畫畫面時的 `updateXxxValidity` 之類——把按鈕改回可按，也不會重複送出）；不要在送出期間自己去改送出鈕的 `disabled` 以外的狀態。
- 名稱欄位太長要用 `...` 省略：加 `.truncate`（`.item-text` 已內建）；hover 補 title、手機點擊展開由 `shared.js` 統一處理，不要每頁自己寫。
- 改了 js/css，commit 前要更新 HTML 的 `?v=`（pre-commit hook 會做；hook 不跟著 repo，新環境先跑 `sh scripts/install-hooks.sh`）。
- 改了 `Code.gs`：要手動貼進 Apps Script 重新部署新版本，並同步 `BACKEND_VERSION` 與 `shared.js` 的 `BACKEND_MIN_VERSION`。
- 新增頁面：在 `shared.js` 的 `APP_NAV` 加一筆並在該頁 `<body>` 加 `data-page`（全站共用導覽；不要每頁自己手寫連結）。
- 純邏輯有回歸檢查：`node scripts/regression-check.js`。
- 寫死在程式裡的家庭專屬值（人名、寵物名、習慣 id、銀行、年齡／目標體重…）列在 README 的「新手改名清單」；新增這類寫死的值時，同步補進那份清單。
- 本機預覽：`python3 -m http.server 8791`（`.claude/launch.json`）。
- 做完一項改動：**直接 commit 並 push 到 main**，不用再問（Dean 直接在線上檢查）。commit 前先跑 `node scripts/regression-check.js`。
- 文件跟著程式走：改了行為、版面、欄位、慣例，同一個 commit 內一併更新 README.md（對應段落）與本檔相關條目，避免文件飄移；純內部重構不用。

- 鎖定畫面桌布頁 `wallpaper.html/js`：獨立頁（不載入 shared.js／app.js、不進 `APP_NAV`），用後端唯讀動作 `getWallpaperData` 加 Script Property `WALLPAPER_TOKEN`（不是 `PASSWORD`）；改了月曆／行程／習慣的判斷規則時記得這邊（`Code.gs` 的 `getWallpaperData_`）也要同步。

- 裝潢報價頁 `renovation.html/js`：一次性專案，資料（商家、金額）要保密，只放 Sheet（`RenoItems`／`RenoQuoteLog`，`ensureSheet` 建立），不要把報價資料寫進 repo 的靜態檔。匯入格式在 skill 的 `references/renovation.md`；做完不需要時，整套（頁面、`APP_NAV` 一筆、後端 Reno 區塊、skill 參考檔）可以一起移除。

- 訓練頁 `training.html/js`：通用內容 `training-library.js`、規則 `training-logic.js`（首頁也載入，判斷「今日訓練」哪天出現）、逐步模式 `training-player.js`、原創圖解 `training-svg.js`（畫法約定見 README「訓練」）。repo 是公開的，個人訓練資料只放 Sheet。圖表與統計（儀表板、成果比較、身體分頁）是 `training-stats.js`（純函式＋手寫 SVG，狀態不能只靠顏色；缺值不畫、不當 0）。「身體」分頁讀 InBody 的四肢分段 15 欄（`INBODY_SEGMENT_FIELDS`，手動補在表頭最後面；**不要併進 `INBODY_FIELDS`**——只有這次真的填了分段才檢查那 15 個表頭，不然沒補表頭會連記體重都失敗；`.claude/skills/cheng-daily-import/references/body.md` 收這 15 個鍵）。「工具」分頁（`training-tools.js` 畫面與計時、統計與指令排程在 `training-stats.js`、Sheet `ReactionLog`）三個反應工具只是螢幕點擊與自己數的次數，**不能宣稱測到真實肢體反應時間**，簡單反應畫面固定寫明「螢幕點擊反應時間，含裝置延遲，不等於球場反應能力」；計時用時間戳。週曆的「進階建議」（`training-progress.js` 的 `suggestProgression`，純函式）只是建議，要使用者按「確認」才寫 `ProgressionLog`；完成率高不能單獨觸發進階、整週最多一個動作 Progress、W8 一律降量、疼痛 ≥ 3／晨起較痛／RPE 超標不得 Progress，改規則要連回歸檢查一起改；這一期菜單固定，確認不會自動改劑量。結束這一期後同一個建立表單會變成「開下一期」（預設帶上一期打球星期，開始日要在舊紀錄之後）。動作庫（含原創 SVG 圖解，沒有圖片檔）全在 repo，會越加越多：每期開始前跟 AI 討論想練什麼、先從現有動作挑、不夠才提新動作，欄位約定與流程見 README「動作庫的長期做法」（有跳／單腳承重／跨步一律 `footLoad: "high"`；影片、網紅的劑量與效果宣稱不採用、說明用自己的話寫；下架不要刪，改標 `retired`，欄位第一次需要時再加）。改動作或菜單要更新 `TRAINING_LIBRARY_VERSION`；改排程規則時 `training-logic.js` 的 `trainingDay` 與 `Code.gs` 的 `trainingDay_` 要一起改（回歸檢查逐日比對）。

## 新增 Google Sheet 分頁的規則（已有 ensureSheet）
- 新功能需要「全新的分頁」時，用 `ensureSheet(名稱, 表頭陣列)`（`apps-script/Code.gs`，在 `getSheet` 旁邊）：找不到分頁就自己建立、寫入表頭、凍結第一列，已存在的分頁完全不動。這樣不用請 Dean 手動建分頁與表頭（cheng-lingo 的 `sheet_` 是同樣做法）。
- 既有的分頁（Events、Habits、HabitLog、InBody、LabResults…）仍然用 `getSheet`：缺分頁或缺欄位就丟錯，不要悄悄用欄位對不上的表寫入，避免資料寫錯位置。不要把既有分頁改成自動建立或自動補欄位。
- 用 `ensureSheet` 建的分頁，要把「分頁名稱＋欄位」寫進 `Code.gs` 開頭的分頁清單註解；分頁名稱與欄位是程式寫死的，不能改名或調整順序。
- 寫入純文字（日期、數字、使用者輸入）時照既有慣例處理（`setNumberFormat("@")`、使用者輸入過 `safeText_` 類的處理），避免 Sheet 自動轉型或把 `= + - @` 開頭當公式。

## 有特殊行為的習慣（id 寫死在程式裡，要跟 Sheet 的 Habits 那一列一致）
- `CHALLENGE_HABIT_ID`：每日運動挑戰，抽卡／完成回傳朋友的挑戰站，不能直接勾選（`Code.gs` 與 `app.js` 兩邊都有）。
- `PRACTICE_HABIT_ID`：練字，列上多「字」連結到 lingo 字帖頁（只在 `app.js`）。
- `LANG_HABIT_ID`：語言練習，列上多「語」連結到 lingo，打卡是手動的（只在 `app.js`）。
- `BODY_HABIT_ID`：週活動，登記「新的一天」的體組成會自動打卡，同天補填不重複計次（只在 `Code.gs`，`addInBodyReading`）。
- `TRAINING_HABIT_ID`（`training`，要在 Habits 分頁手動加那一列）：今日訓練，只在訓練計畫有安排的日子出現、不能直接勾，列上「練」連到 `training.html#day=…`；存當天結果（`saveTrainingDay`）自動打卡（`training-logic.js` 與 `Code.gs` 兩邊都有）。
- `HEALTH_HABIT_ID`（`daily-health`，要在 Habits 分頁手動加那一列）：今日健康，列上多「記」連結到 `health.html#today`；儲存今日健康（`addDailyHealth`）會自動打卡（`Code.gs` 與 `app.js` 兩邊都有）。

## 習慣暫停
`HabitPaused` 分頁（`ensureSheet`）。暫停＝前端 `isHabitPaused` 過濾、後端桌布 `pausedHabitIds_` 過濾；Habits 的欄位不動。刪習慣時一併清掉暫停列。

## 旅遊／外宿（跨天行程）
`Trips` 分頁（`ensureSheet`，`TRIP_HEADERS`）、首頁「旅遊／外宿」卡片。`me`／`shared` 的旅遊期間讓勾了 `skipOnTrip` 的每日習慣略過（空白＝不略過，跟 `workdaysOnly` 無連動）：前端判斷集中在 `app.js` 的 `habitActiveOn`，後端桌布頁用 `habitActiveToday_`＋`isTripDay_`，兩邊規則要一致。`Habits.skipOnTrip` 是後來加的欄位，已存在的 Habits 要手動補表頭。會同步成 Google 行事曆的跨天全天事件（`desiredCalendarEvents_` 第 5 個參數 trips、key `t:<id>`；Google 全天結束日不含，要 +1／-1 換算）。尚未進 LINE 提醒。

## 與 cheng-lingo 的關係
姊妹專案在 `../cheng-lingo`（英日語練習，獨立 Sheet / Apps Script，網址 https://javle0317.github.io/cheng-lingo/）。
- 語言練習：**不聯動**。練習在 lingo 做（自己抽卡、自己看進度），daily 的語言練習習慣就是一般的手動打卡習慣（`LANG_HABIT_ID` 那一列只多一個「語」連結連到 lingo）。想分成英文、日文各一個習慣，直接在 Sheet 的 Habits 分頁加列即可（不需要改程式）。之前的抽卡／同步（`drawLanguageCard`、`syncLanguageCard`、`LANG_URL` / `LANG_TOKEN`）已經拿掉。
- 字帖已搬到 lingo（`copybook.html`）；首頁「練字」習慣的「字」連結連過去（語言在字帖頁內切換）。Sheet 的 `Copybook` 分頁已沒用，可刪。
- 食譜留在這個專案（`recipes.html/js` + Sheet 分頁 `Recipes`），已完成；內容用「貼上匯入」（格式見下）。
- 完整計畫：`~/.claude/plans/sideproject-cheng-daily-github-dazzling-catmull.md`。

## 減重追蹤（健康頁「今日」分頁）
睡眠＋體重＋餐點共用一個入口（`health-today.js`、後端 `addDailyHealth`，Sheet `SleepLog`／`MealLog`）；餐點照片不進 App，由 Claude 估熱量／蛋白質後產 JSON 貼上匯入（skill 的 `references/daily-health.md`）。每週回顧（`health-weekly.js`、Sheet `WeekReview`）頁面只算數字，解讀交給 Claude：使用者貼「【每週健康摘要】」時照 skill 的 `references/weekly-review.md` 分析。目標值（終極體重、8 週計畫、每日熱量與蛋白質）集中在 `health-charts.js` 的 `HEALTH_GOALS`。缺資料是「未記錄」不是 0；不做醫療診斷。真實健康資料只放 Sheet，不進 repo。

## 「貼上匯入」JSON 格式（體組成、驗血、寵物驗血、水電瓦斯、想吃的店、食譜、裝潢報價、每日健康）
使用者傳報告、帳單、截圖、店名、食譜時，要照 App 的匯入格式產出 JSON 給他貼。**格式與規則只有一份來源：`.claude/skills/cheng-daily-import/`**（`SKILL.md` 判斷是哪一種、列共通規則；`references/*.md` 是各種格式）。這個專案裡的 Claude Code 會自動載入它；Claude app 用的是同一份打包成的 `.skill`（`sh scripts/package-skill.sh` 重新打包後上傳）。
- **改了匯入欄位或規則，就改那份 skill**（不要把格式再抄回這個檔案）；回歸檢查會用 App 真正的匯入解析程式驗證 skill 裡的範例 JSON，改了卻漏改會直接失敗。
- 修改後記得提醒 Dean 重新打包上傳 Claude app 的 skill。
