# Daily Hub

一頁式每日目標 / 行事曆看板。純靜態前端（GitHub Pages），資料存在 Google Sheet，
用 Google Apps Script 當輕量後端做密碼驗證與讀寫。

## 部署步驟

### 1. 建立 Google Sheet

新增一個 Google Sheet，依下面的清單建立所有分頁（共 12 個：Goals、Habits、HabitLog、Events、RecurringEvents、RecurringExceptions、BloodPressure、InBody、LabResults、LabExtra、CreditCardBills、ShoppingList，加上你自己用的其他分頁不影響）。每個分頁第一列貼上表頭（直接複製下面表格的欄位名稱，漏一欄會在寫入時報「缺少欄位」）：

**Goals**（今日待辦，一次性手動輸入的項目）

| id | date | text | done | createdAt |
|----|------|------|------|-----------|

**Habits**（習慣定義，例如「工作日每天手沖咖啡」）

| id | name | frequency | workdaysOnly | target | createdAt | skipOnTrip |
|----|------|-----------|--------------|--------|-----------|------------|

- `frequency`：`daily` / `weekly` / `monthly`
- `workdaysOnly`：`TRUE`/`FALSE`，只有 `daily` 會用到（`TRUE` 代表週末跟國定假日
  都不出現，假日清單來自 Google 內建的台灣假期公開行事曆，見 `Code.gs` 的
  `getHolidays_()`；只排除國定假日，不處理個人請假這類臨時例外）
- `skipOnTrip`：`TRUE`/`FALSE`/空白，只有 `daily` 會用到，編輯習慣的「旅遊期間略過」勾選。`TRUE`＝承承或一起旅遊（`Trips`）的日子這個習慣不顯示、不計入、不斷連續（跟 `workdaysOnly` 各自獨立，兩個都勾就是「工作日且沒旅遊」才要做）；`FALSE`／空白＝不略過，**跟 `workdaysOnly` 沒有連動**（舊習慣要略過旅遊，得自己編輯勾一次）。**這欄是後來加的，已存在的 Habits 要手動在表頭最後面補上 `skipOnTrip`**（沒補的話新增習慣照常能用，但編輯習慣會丟「缺少 skipOnTrip 欄位」）。前端 `habitActiveOn`、後端 `habitActiveToday_` 是同一條規則（BACKEND 2026-11-17.5）
- `target`：目標次數，`daily` 固定是 1；`weekly`/`monthly` 是建立當下設定的固定值（週最多 5、月不超過 10 較合理，
  圓點最多畫 10 個）。編輯習慣可以改 target，過去期別會用新 target 重新判斷達標
- 不需要的習慣可以直接刪除；暫時不做就用「暫停」：編輯習慣視窗按「暫停這個習慣」，不再顯示於每日／每週／每月清單與桌布，紀錄與細節都保留，習慣區塊最下面「已暫停」按「恢復」就回來（存在 `HabitPaused` 分頁：`habitId | pausedAt`，`ensureSheet` 自動建立；`setHabitPaused`，BACKEND 2026-11-17.2）。暫停期間沒打卡的日子，恢復後連續天數會從頭算

**HabitLog**（習慣的完成紀錄）

| id | habitId | periodKey | count | createdAt | exercise | synced |
|----|---------|-----------|-------|-----------|----------|--------|

- `exercise`、`synced` 只有「每日運動挑戰」那個習慣（`CHALLENGE_HABIT_ID`）會用到，
  其他習慣留空：`exercise` 是抽到的運動，`synced` 表示完成是否已成功回傳給朋友的
  挑戰站。這個習慣不走一般勾選，改由首頁「每日運動挑戰」卡片的抽卡/完成打卡處理
  （`drawChallenge` / `completeChallenge`）。
- 連線設定放 Apps Script「專案設定 → 指令碼屬性」：`CHALLENGE_URL`（朋友的 web app
  網址）、`CHALLENGE_PLAYER`（玩家名稱）、`CHALLENGE_PIN`（密碼）。不要寫進程式，
  repo 是公開的。沒設 `CHALLENGE_URL` 時抽卡/完成會直接報錯。
- 朋友的 API 約定（POST，body 是 JSON 字串）：
  - `draw`：`{action:"draw", player, pin, date}` → 回傳
    `{"mine":{"date","player","ex","name","amount","done"}}`，我們顯示 `name・amount`
    （例如「伏地挺身（可跪姿）・3 組 × 5 下」）存進 HabitLog 的 `exercise` 欄；同一天
    不可重複呼叫。
  - `done`：`{action:"done", player, pin, date, done:true}`，要能重複送同樣內容不出錯。
  - 失敗一律回 `{error:"訊息"}`（訊息會直接顯示給使用者）。

- `periodKey`：`daily` 是當天日期；`weekly` 是那一週週一的日期；`monthly` 是
  `yyyy-MM`
- `count`：該週期目前完成次數，跟對應 Habit 的 `target` 比較來判斷是否達標；
  網頁上每點一次會 +1，超過 `target` 會歸零（方便點錯復原）

**Events**

| id | date | owner | time | title | notes | createdAt | amount | hideFromCalendar | endTime |
|----|------|-------|------|-------|-------|-----------|--------|------------------|---------|

- `amount`：選填的花費金額（**已不在畫面上使用**：首頁花費統計與事件視窗的金額欄都移除了；舊資料保留不動，寵物花費改記在 PetLog）
- `endTime`：選填，`HH:mm`，結束時間（要有 `time`、同一天內晚於 `time`，不處理跨日）；不填，同步到 Google 時用預設 1 小時
- `hideFromCalendar`：`TRUE` 代表這筆只是記帳（例如買貓砂），不出現在行事曆與每日通知；預設 `FALSE`

`owner` 是 `me` / `wife` / `shared` / 寵物名字（見 `Code.gs` 的 `PET_NAMES`）其中一個，
用來標記這筆是誰的（人的行程或寵物照護紀錄現在是同一張表）。網頁上顯示的名稱、
icon、顏色可以跟這些內部值不一樣（例如 `me` 顯示成「承承」），改 [app.js](app.js)
的 `OWNER_META` 跟 `index.html` 的 `#eventOwner` 下拉選項文字即可，不用動 Sheet 或
`Code.gs`。

**RecurringEvents**（循環行程，固定週期規則，例如「每週三打球」「每月15號幫咪嚕點藥」）

| id | owner | title | time | notes | frequency | dayOfWeek | dayOfMonth | createdAt | endDate | endTime |
|----|-------|-------|------|-------|-----------|-----------|------------|-----------|---------|---------|

- `frequency`：`weekly` / `monthly`
- `dayOfWeek`：0-6（0=日、1=一...6=六），只有 `weekly` 用得到
- `dayOfMonth`：1-31，只有 `monthly` 用得到
- `endTime`：選填，`HH:mm`，每次行程的結束時間（規則同 Events 的 `endTime`；注意跟 `endDate` 截止日不同）
- `owner`：跟 Events 一樣的值域
- `endDate`：選填，`yyyy-MM-dd`，截止日當天（含）仍會出現、之後不再展開；空白 = 無限期。
  新增時可以不填，之後點循環行程清單的那一列，在編輯視窗裡補登、修改或清除
- 只存規則本身，不會預先展開成很多列——前端跟 `sendDailyNotifications` 都是
  即時判斷「今天符不符合」，改規則不用擔心舊資料沒同步；不想要整條規則了就直接
  刪除（網頁上刪除按鈕會先跳確認彈窗），只是某一次不算則用下面的
  RecurringExceptions

**RecurringExceptions**（循環行程的「跳過這一次」紀錄，規則本身不動）

| id | recurringId | date | createdAt |
|----|-------------|------|-----------|

- `recurringId` 對應 RecurringEvents 的 `id`，`date` 是被跳過的那一天
  （yyyy-MM-dd）
- 展開規則判斷「今天符不符合」時，會先排除掉這裡有紀錄的 (recurringId, date)
  組合——目前網頁上只能新增跳過紀錄（點當日事件裡的循環行程，在編輯視窗按「只跳過這一次」），沒有「復原」
  的介面，想復原要自己去 Sheet 刪那一列

**Trips**（旅遊／寵物外宿等「跨天」行程；`ensureSheet` 自動建立，欄位寫死在 `TRIP_HEADERS`，不能改名或調順序）

| id | owner | title | date | endDate | notes | createdAt |
|----|-------|-------|------|---------|-------|-----------|

- `date` 是開始日、`endDate` 是結束日（含當天），單日填同一天；`owner` 是 `me`／`wife`／`shared` 或寵物名字（寵物＝外宿，圖示 🏨，其餘 ✈️）
- 網頁首頁「旅遊／外宿」卡片（＋ 新增，點一列編輯／刪除）；行事曆那幾天格子底部有對象顏色的色帶，點那天的事件清單會出現「東京（第 2 天／共 5 天）」
- **習慣聯動**：`owner` 是 `me`／`shared` 的旅遊期間，勾了「旅遊期間略過」（`Habits.skipOnTrip`，空白＝不略過）的每日習慣不顯示、不計入、不斷連續。君君或寵物的行程不影響；每週／每月習慣不套用
- **同步到 Google 行事曆**：每筆旅遊是一個跨天的全天事件（標題 `[對象] 標題`，key 是 `t:<id>`；Google 的全天事件結束日是「不含」，程式已換算）。新增／修改／刪除旅遊會標記待同步，跟一般事件同一套對帳。目前不進每日通知
- 同一天有好幾筆旅遊／外宿（例如人和寵物）時，日曆色帶依序切段，每段是各自對象的顏色
- 新增了後端動作 `addTrip`／`updateTrip`／`deleteTrip`（BACKEND 2026-11-17.3 起含 Google 行事曆同步，要重新貼 Code.gs 部署新版本）

**BloodPressure**（血壓量測紀錄，獨立頁面 `health.html`）

| id | date | period | systolic | diastolic | pulse | createdAt | note |
|----|------|--------|----------|-----------|-------|-----------|------|

- `period`：`morning` / `evening`
- `note`：選填的短備註（≤200 字），記「懷疑偏高的原因」（晚餐吃火鍋、喝了咖啡）。**要手動在表頭最後面加 `note` 欄**；後端依表頭名稱寫入，有填備註卻沒有這一欄會報錯（不悄悄丟掉）。同一天同時段會量好幾次，備註寫一次就好：列表把該時段所有備註合併顯示在第一筆底下，新增表單遇到該時段已有備註會提示不用重寫
- **一列代表一次量測**，不是一天一列——早上量兩次就是兩列，想刪掉某一次直接
  刪那一列，跟 Events 的新增/刪除邏輯一樣
- 這張表**不會**出現在主頁面用的 `getData()` 回傳裡，有自己專屬的
  `getBloodPressureData`/`addBloodPressureReading`/`deleteBloodPressureReading`
  三個 action，確保主頁面的操作速度不受血壓資料量增長影響

**InBody**（體組成紀錄，健康頁「體組成」分頁；設備其實是 Tokuyo 體脂計，Sheet 分頁名稱沿用 InBody）

| id | date | weight | height | bmi | bodyFat | fatMass | skeletalMuscle | muscleMass | bodyWater | protein | bmr | visceralFat | bodyAge | whr | createdAt |
|----|------|--------|--------|-----|---------|---------|----------------|------------|-----------|---------|-----|-------------|---------|-----|-----------|

**四肢分段（選填，訓練頁「身體」分頁用）**：在 InBody 表頭**最後面**手動補 15 欄（舊資料不回補，空白＝沒量）：`muscleArmL`、`muscleArmR`、`muscleTrunk`、`muscleLegL`、`muscleLegR`（各區肌肉量 kg）、`refArmL`、`refArmR`、`refTrunk`、`refLegL`、`refLegR`（儀器的相對參考值 %，不是肌肉占體重的 %）、`fatArmL`、`fatArmR`、`fatTrunk`、`fatLegL`、`fatLegR`（各區脂肪，照儀器的單位）。後端把它們另立成 `INBODY_SEGMENT_FIELDS`（不在 `INBODY_FIELDS` 裡）：**只有這次請求真的填了任何分段數值才檢查這 15 個表頭**，沒補表頭時記體重（含今日健康的 `addDailyHealth`）和一般體組成照常成功；填了分段卻缺表頭會丟錯並點名缺哪一欄、不寫入任何列。分段數值要是非負數字（無效文字、負數丟錯），沒填的欄位保留空白不是 0。健康頁體組成的新增表單有收合區「四肢分段（選填）」，貼上匯入（見 skill 的 `body.md`）也收這 15 個鍵。（BACKEND 2026-12-01.2）

- 只有 `date`、`weight` 必填，其他可留空；寫入依「表頭名稱」，欄位順序不影響
- 終極目標體重（90 kg）設在 `health-charts.js` 的 `HEALTH_GOALS`、實際年齡寫在 `health-body.js` 最上面的 `ACTUAL_AGE`
- 分級：BMI 用國健署成人標準；體脂率、腰臀比用男性標準；內臟脂肪 1-9 標準、10-14 偏高、15+ 高；身體年齡跟實際年齡（`health-body.js` 的 `ACTUAL_AGE`）比。體脂計報告裡其他欄位（礦物質、肌肉率、皮下脂肪、健康評分…）刻意不放（四肢分段另外收在最後 15 欄，見上一段）：不是從體重算出來的衍生值就是日常很少看

**SleepLog**（睡眠，健康頁「今日」分頁；分頁自動建立，欄位寫死在 `SLEEP_HEADERS`）

| id | date | bedtime | sleepTime | wakeTime | hours | quality | energy | cpap | nap | note | createdAt |
|----|------|---------|-----------|----------|-------|---------|--------|------|-----|------|-----------|

- 一天一列，`date` 是**起床那天**；同一天再送＝覆蓋。`bedtime`／`wakeTime` 必填（`HH:mm`），`sleepTime`（實際入睡）、`quality`（1–5）、`energy`（白天精神 1–10）、`cpap`（yes／no）選填，空白＝未記錄、不是 0。`nap`（打瞌睡）**預設是有**：網頁新的一天預先勾選，當天還沒有紀錄時，匯入或 Discord 沒給也當有，明確給 `false`（或取消勾選）才是沒有；當天已有紀錄時，沒給就保留原本的值；所以週報的打瞌睡天數包含沒特別確認過的日子
- 上床／起床／入睡在畫面上是 24 小時制的「時」「分」下拉（`shared.js` 的 `initTimeSelects`，全站統一；分鐘每 5 分一格，已存的非 5 的倍數時間會臨時補一個選項）。**新頁面只要有 `type="time"` 就要呼叫它**，回歸檢查會擋
- `hours` 由後端算（有入睡時間就從入睡算，否則從上床算；起床不晚於起點就視為跨午夜 +24h；超過 16 小時丟錯）。時間與日期欄存成純文字，避免 Sheets 自動轉型

**MealLog**（餐點，健康頁「今日」分頁；分頁自動建立，欄位寫死在 `MEAL_HEADERS`）

| id | date | meal | desc | protein | kcal | eatOut | sugarDrink | note | complete | createdAt |
|----|------|------|------|---------|------|--------|------------|------|----------|-----------|

- `meal` 是 breakfast／lunch／dinner／snack；`desc` 必填；`protein`（g）、`kcal` 是**估計值**、可留空（空白＝未估計）。同一天某個餐別重送＝覆蓋那個餐別（點心可多筆，重送整批覆蓋）
- `complete`：「這天的餐都記完了」（同一天的列同值）。**沒勾的日子不納入每日熱量／蛋白質平均**，因為少拍一餐會讓平均偏低；列表上會標「未標記記完」
- **今日健康單一入口**：`addDailyHealth` 一次送 `sleep`、`weight`、`meals`（至少一項），全部驗證過才寫；體重寫進 InBody（同天合併，新的一天一樣會幫週活動習慣打卡），不另開體重表。讀取走 `getDailyHealth`（睡眠＋餐點），刪除走 `deleteSleep`／`deleteMeal`
- 成功後後端會幫「今日健康」習慣打卡（`HEALTH_HABIT_ID = "daily-health"`）。**要自己在 Sheet 的 Habits 分頁加一列**：`id` = `daily-health`、名稱「今日健康」、`frequency` = daily、`target` = 1；沒加就不打卡、也沒有習慣列上的「記」連結，其他功能照常
- **貼上匯入是「合併」不是覆蓋**：只改 JSON 裡有給的項目，其他欄位（已存的睡眠、體重、其他餐、「記完了」勾選）保持原樣，所以睡眠、每一餐可以分開匯入。早／午／晚餐＝匯入的那一餐取代表單同一餐（有舊內容會提醒）；點心＝加到原本的點心後面（熱量相加，同樣內容貼兩次不重複加，`mergeSnack`）。同一天不會重新載入表單，免得丟掉還沒儲存的輸入
- 統計只用「有紀錄」的日子：沒記的日子是「未記錄」；熱量與蛋白質平均只算「每餐都有估計值」的完整日子，有餐點沒估熱量的日子列表上熱量後面標「+」
- 目標（`health-charts.js` 的 `HEALTH_GOALS`）：終極目標體重 90 kg、**8 週計畫**（起始日 2026-11-12、起始體重、目標區間分開設）、每日熱量 2,200 kcal、蛋白質 120–140 g。這是參考值、不是醫療處方，記滿兩週後可依吃進熱量＋體重趨勢調整

**ExerciseLog**（運動，健康頁「今日」分頁；分頁自動建立，欄位寫死在 `EXERCISE_HEADERS`）

| id | date | type | minutes | rpe | kcal | note | createdAt |
|----|------|------|---------|-----|------|------|-----------|

- `type` 是 pickleball／lowimpact／strength／walk／other；`minutes` 必填整數；`rpe`（1–10）、`kcal`（估計消耗）選填。同一天同 type 重送＝覆蓋。表單固定一列打球、一列其他運動；打球沒填消耗時前端自動帶入粗估（每分鐘 3.75 kcal，`pickleKcalEstimate`，6 人一面場輪替、約 110 kg）
- 運動消耗只是參考，**不加進每日熱量預算**（每日 2,200 kcal 的估算已包含每週 2 次打球）

**WeekReview**（每週回顧的教練備註，健康頁「今日」分頁；分頁自動建立，欄位寫死在 `WEEK_REVIEW_HEADERS`）

| id | weekStart | note | createdAt |
|----|-----------|------|-----------|

- `weekStart` 是該週**週一**，一週一列，重送＝覆蓋、備註空白＝刪除；`note` 最長 2000 字。內容是 Claude 分析後使用者貼回來的文字
- **每週回顧**（`health-weekly.js`）：週一到週日為一週，頁面算體重（週平均與變化）、睡眠、飲食（只算標記「記完」的日子）、運動、血壓（讀血壓分頁）並寫出計算依據；「複製本週摘要」產生只含日期與數字的純文字，貼給 Claude（skill 的 `references/weekly-review.md` 規定分析步驟：先看資料夠不夠、兩週以上才反推實際消耗、最多 2 個建議），再把教練備註貼回存起來。不經任何第三方服務，資料每次由使用者決定要不要貼
- 純邏輯 `buildWeeklySummary`／`weeklySummaryText` 有回歸檢查

**LabResults**（驗血，健康頁「驗血」分頁）

| id | date | glucose | hba1c | cholesterol | ldl | hdl | triglyceride | ast | alt | creatinine | egfr | uricAcid | tsh | ck | bun | sodium | potassium | createdAt |
|----|------|---------|-------|-------------|-----|-----|--------------|-----|-----|------------|------|----------|-----|----|-----|--------|-----------|-----------|

- 除 `date` 外都可留空（每次驗血不一定每項都有）；一列 = 一次抽血
- 參考範圍與分級邏輯寫在 `health-labs.js` 的 `ITEMS`（參考範圍採 Dean 驗血報告上的標示，分級另參考
  ADA、台灣血脂指引、KDIGO 等，依男性）。要加新項目：Sheet 加欄位、`Code.gs` 的 `LAB_FIELDS`
  加 key、`ITEMS` 加一筆
- 這兩張表跟 BloodPressure 一樣不經過主頁面的 `getData()`
- 若部署到舊版後端而產生同一天重複的列，請直接到 Sheet 手動合併（保留一列、刪掉其他）；前端偵測到同一天出現多筆會彈窗提醒。曾經用過的一次性合併函式 `mergeDuplicateHealthRows` 已移除，要參考到 git 歷史找
- 同一天已經有紀錄時，新增會**合併更新**：只覆蓋這次有填的欄位，沒填的保留（InBody、LabResults 按日期；LabExtra 按日期+項目名稱）；前端會先跳確認。要整天刪掉再重建用 ✕
- 分級依據（2026-10-03 查證過）：BMI 用國健署成人標準；血糖/HbA1c 用 ADA；總膽固醇/三酸甘油酯/HDL 用台灣血脂指引；
  eGFR 用 KDIGO 分期。**自己推估、非正式指引**的：AST/ALT/肌酸酐/BUN/尿酸/TSH/CK 的「注意/偏高」分界、
  HDL 35 以下的「過低」、腰臀比 1.0 的「過高」、體脂率 10–20/20–25 的細分（國健署只定 25% 以上肥胖）、
  內臟脂肪與身體年齡（廠商算法）、其他項目的 15%/50% 分級。LDL 目標預設 130（一般成人），可在驗血頁切換 115/100/70（存在該裝置 localStorage）

**LabExtra**（驗血「其他項目」：報告上有、`LabResults` 沒列的項目，例如鈉、鉀、血紅素、尿蛋白）

| id | date | name | value | unit | refLow | refHigh | createdAt |
|----|------|------|-------|------|--------|---------|-----------|

- 一個項目一列；同名稱的項目會在畫面上自動接成同一條趨勢線
- `refLow` / `refHigh` 是那份報告上印的參考範圍，可只填一邊或都不填；分級就用這個範圍判斷
  （範圍內 🟢、超出 15% 以內 🟡、超出 50% 以內 🟠、更多 🔴），不需要我們懂每個項目的醫學意義
- 某項目如果發現每次都會驗，可以升級成 `LabResults` 的固定項目（補完整醫學分級）

**CreditCardBills**（信用卡帳單，獨立頁面 `bills.html`）

| id | bank | billingMonth | date | fullAmount | lowestAmount | paidAmount | createdAt |
|----|------|--------------|------|------------|--------------|------------|-----------|

- `bank`：固定幾家銀行（聯邦/國泰/中信/富邦/兆豐/玉山），之後開新卡再加
- `billingMonth`：帳單年月（yyyy-MM），`date` 是繳費截止日
- **先新增（帳單全額/最低應繳/截止日），收到繳費後再回來補 `paidAmount`**——
  帳單紀錄旁邊的 💰 按鈕只改這一個欄位，跟 Events 補登花費金額的按鈕是同一套
  寫法。剩餘未繳（`remain`）不存，前端用 `fullAmount - paidAmount` 即時算
- 這張表也不會出現在主頁面的 `getData()` 回傳裡，理由跟 BloodPressure 一樣

**Recipes**（食譜，獨立頁面 `recipes.html`；分頁由後端 `ensureSheet` 自動建立，不用手動建）

| id | name | tags | ingredients | steps | notes | rating | cookCount | lastCookedAt | createdAt |
|----|------|------|-------------|-------|-------|--------|-----------|--------------|-----------|

- `tags`：逗號分隔的文字（最多 10 個、每個 ≤20 字）；`ingredients`／`steps` 一行一項／一步；`rating` 0–5（0＝未評分）
- 編輯（`updateRecipe`）只改名稱／標籤／食材／步驟／備註，不動評分與煮過次數；評分（`setRecipeRating`）與「煮過 +1」（`markRecipeCooked`，同時記 `lastCookedAt`）各自獨立
- 這張表不會出現在主頁面的 `getData()` 回傳裡，用 `getRecipes`；欄位名稱與順序寫死在 `Code.gs` 的 `RECIPE_HEADERS`，不能改

**PetLog**（寵物購買／就醫紀錄，獨立頁面 `pets.html`；分頁由後端 `ensureSheet` 自動建立，不用手動建）

| id | pet | type | date | title | amount | note | sourceEventId | createdAt | finishedAt |
|----|-----|------|------|-------|--------|------|---------------|-----------|------------|

- `pet`：`PET_NAMES` 其中之一（前端在 `shared.js`、後端在 `Code.gs`，兩邊都要加）；`type`：`food` 飼料／`litter` 貓砂／`vet` 看醫生／`medicine` 用藥疫苗／`grooming` 美容／`daycare` 安親／`other`（寫死在 `PET_LOG_TYPES`）
- `title` 是品項或就醫原因（「主食罐 12 入」「耳朵發炎」）；`amount` 選填；`sourceEventId` 是從舊 Events 搬來時的來源事件 id，用來避免重複搬
- 跟 Events 的分工：Events 的寵物事件是**行事曆預約／提醒**（會同步到 Google 行事曆，當天進每日通知），PetLog 是**實際發生的歷史**（買了什麼、看了什麼），用來算間隔
- `note`：備註，依類型提示不同（看醫生＝醫囑／重要事項，飼料＝到期日等）
- `finishedAt`：飼料／罐罐／貓砂的**用完日**（空白＝還沒用完）；這欄是後來加的，**已存在的 PetLog 要手動在表頭最後面補上 `finishedAt`**，沒補時其他功能照常，只有按「用完了」會報錯要你補欄位（新建的分頁自動就有）
- 欄位名稱與順序寫死在 `PET_LOG_HEADERS`，不能改

**PetSkipped**（寵物「待登記」清單裡按「略過」的事件；分頁自動建立）

| id | eventId | createdAt |
|----|---------|-----------|

- 只記事件 id，之後那些事件不再出現在待登記與首頁紅點；原事件完全不動

**PetLabs**（寵物驗血，寵物頁「驗血」分頁；分頁自動建立）

| id | pet | date | name | value | unit | refLow | refHigh | createdAt |
|----|-----|------|------|-------|------|--------|---------|-----------|

- 一個項目一列，**自帶那份報告上印的參考範圍**（寵物的範圍依物種與檢驗所不同，所以不寫死；做法跟人用驗血的 `LabExtra` 一樣）；同寵物同一天同名稱再新增＝更新那一列
- 項目名稱要**每次一致**（ALT、BUN…），歷史報告才接成同一條趨勢線；個人化設定也是依名稱對應

**PetLabPrefs**（某隻寵物某個驗血項目的個人化設定；分頁自動建立）

| id | pet | name | mode | refLow | refHigh | note | createdAt |
|----|-----|------|------|--------|---------|------|-----------|

- `mode=ok`「醫師說無妨」：照樣標出偏高／偏低，但改成中性的 ⚪（不用紅黃橘警示）；`mode=range`：用這隻的自訂範圍取代報告上的範圍（套用在這個項目的所有歷史資料）
- 設定與刪除不動原始數據，隨時可以取消回到報告上的標示

**UtilityBills**（水電瓦斯分項追蹤，帳單頁 `bills.html` 的「水電瓦斯」卡片；分頁自動建立）

| id | type | billingMonth | months | amount | note | createdAt | usage |
|----|------|--------------|--------|--------|------|-----------|-------|

- **`amount` 與 `usage` 至少要填一個**：只有用量（金額留空）＝帳單附註的歷史用量（瓦斯單的「去年同期計費度」、水費單底下前 6 期的用水度數），用量圖與「去年同月」會用到，金額圖與單價圖自動略過、列表標示「只有用量」
- `usage`：用量（度，選填；水電瓦斯帳單上都是「度」）。**這欄是後來加的，已存在的 UtilityBills 要手動在表頭最後面補上 `usage`**；沒補時沒填用量照常新增、填了用量會報錯要你補欄位（新建的分頁自動就有）
- `type`：`water`／`electric`／`gas`（寫死在 `UTILITY_TYPES`，網路、電信、訂閱先不記）；`billingMonth` 是帳單上的計費月份（yyyy-MM，期間結束月）；`months` 是計費月數（台灣水電、台北瓦斯都是兩個月一期，預設 2；1–12）
- **同類型同月份只有一筆**：再新增（或匯入）一次＝更新那一筆，沒給的金額、用量、備註保留原值（保留金額時計費月數也保留），要清空請用編輯；編輯時改成別筆已有的月份會報錯
- 趨勢用**每月均攤＝amount ÷ months**（`utilMonthlyAvg`），兩個月一期和一個月一期才比得起來；**這些金額不加進信用卡帳單的任何總額**（水電多半已經刷卡，會重複）

**Places**（想吃的店，食譜頁「想吃的店」分頁；分頁自動建立）

| id | name | country | city | area | tags | source | note | dishes | mapUrl | status | rating | visitedAt | review | createdAt |
|----|------|---------|------|------|------|--------|------|--------|--------|--------|--------|-----------|--------|-----------|

- **只有 `name` 必填**，其餘之後再補（可以請 Claude 整理「第二層」JSON 批次匯入）。地區是三層：`country` 國家 → `city` 縣市／城市 → `area` 區域或商圈（自由輸入，篩選選項只列實際記過的，所以出國也不用改程式）
- `status`：`want` 想去／`visited` 去過了；去過了才有 `rating`（0–5）、`visitedAt`、`review`（心得）；改回想去會清掉評分與日期、保留心得
- `mapUrl`：**Google 地圖的店家連結**（在 Google 地圖按「分享」複製的連結）；沒填就不顯示地圖鈕，**不自動組搜尋連結**。`source` 是 IG／YouTube 來源連結。兩個連結都只收 `http(s)://` 開頭
- **不記營業時間**（會變動、容易過期）；建議時段、要排隊、只收現金等寫在 `note`
- 批次匯入（`importPlaces`）依店名比對（忽略空白與大小寫；兩邊都有填縣市時縣市也要一致）：找到＝**只補空白欄位**（勾「覆蓋已有內容」才覆蓋，標籤取聯集），找不到＝新增；全部驗證過才寫

**ShoppingList**（「清單」，不綁日期、處理完就勾掉再清除；分購物/想法兩個分類）

| id | item | done | createdAt | category |
|----|------|------|-----------|----------|

`category` 是 `shopping` 或 `idea`，空白視為 `shopping`（舊資料不用補）。

第一列填欄位名稱（跟上面一樣），下面留空即可。

> 這份資料原本是從一個獨立的 pets Google Sheet 搬過來、先放在自己的 Pets 分頁，
> 後來又併回 Events（owner 填寵物名字）。用過的一次性搬移／補值函式都已經跑完並
> 從 `Code.gs` 移除，需要參考的話到 git 歷史紀錄找
> `migrateFromPetsSheet` / `fillBlankEventOwners` / `migratePetsIntoEvents`。

### 2. 設定 Apps Script

1. Sheet 選單「擴充功能 → Apps Script」
2. 把 `apps-script/Code.gs` 的內容整個貼進去（覆蓋預設的 `Code.gs`）
3. 左側「專案設定」→ 「指令碼屬性」（Script Properties）→ 新增這幾筆
   （值都自己記住，不要寫進任何程式碼或 commit 裡）：
   - `PASSWORD` — 網頁前端的密碼
   - `DISCORD_WEBHOOK_URL` — 每日通知要發到的 Discord 頻道 Webhook 網址（頻道設定 → 整合 → Webhook）。拿到的人都能發訊息到頻道，當密碼保管
   - `BOT_KEY` — Discord Bot 用的密鑰（見下方「Discord Bot」），不是 Discord 的 Bot Token
   - `VISION_KEY` — 選填，Google Cloud Vision 的 API 金鑰，給 Discord 的 `/體組成`、`/帳單` 辨識圖片用
   - `LINE_TOKEN` — LINE Messaging API 的 channel access token
   - `LINE_MY_ID` — 你的 LINE 使用者 ID
   - `LINE_WIFE_ID` — 太太的 LINE 使用者 ID

### 3. 部署成 Web App

1. 右上角「部署」→「新增部署作業」
2. 類型選「網頁應用程式」
3. 執行身分：「我」
4. 具有存取權的使用者：「所有人」
5. 部署後複製那組 `https://script.google.com/macros/s/.../exec` 網址

### 4. 接上前端

把上一步的網址貼到 [shared.js](shared.js) 最上面的 `WEBAPP_URL`（所有頁面共用），然後 commit + push。

> 之後每次改 `Code.gs` 存檔，網頁不會自動吃到新版——要到「部署 → 管理部署作業 →
> 編輯（鉛筆圖示）→ 版本選『新版本』→ 部署」，網址不變但會套用最新程式碼。

### 5. 設定每日通知的觸發條件

`sendDailyNotifications()` 不會被網頁呼叫，需要另外設定「每天自動跑一次」：

1. Apps Script 編輯器左側**時鐘圖示「觸發條件」**
2. 右下角「新增觸發條件」
3. 選取執行的函式：`sendDailyNotifications`
4. 選取活動來源：「時間驅動」→「日計時器」→ 選一個時段（例如上午 8-9 點）
5. 儲存（第一次也會跳授權視窗，允許即可）

發送方式（當天沒有行程就不發）：

- **有設 `DISCORD_WEBHOOK_URL`**：合併成一則發到 Discord 頻道，分「一起（含寵物）／承承／君君」三段，頻道裡的人都看得到彼此的個人行程。超過 Discord 單則上限時在行程之間切成多則。
- **沒設，或 Discord 重試後仍發送失敗**：改用 LINE，共同與寵物行程發給兩人，個人行程只發給本人。
- Discord 失敗、LINE 也沒設定時，這次執行會標成失敗，Apps Script 依觸發條件的通知設定寄信。

訊息裡的事件發送前會先照 `time` 排序（全天事件在最前面，之後由早到晚，同一時間維持原本順序，`sortEventsByTime_`）；寵物與共同事件合併成同一則，合併後再排。

### 6. 啟用 GitHub Pages

Repo 的 Settings → Pages → Source 選 `main` 分支 `/ (root)`，存檔後會得到一個公開網址
（例如 `https://<你的帳號>.github.io/<repo 名稱>/`）。血壓記錄是獨立的
`health.html`（跟 `index.html` 共用 `shared.js`/`style.css`），GitHub Pages 會
自動一起部署，不用額外設定，從主頁面右上角的 ❤️ 連過去即可。

## 新手改名清單（拿這個 repo 做自己的版本）

這個 repo 原本是一個家庭自用的版本，有些名字、ID、網址是寫死在程式裡的。Fork（或 Use as template）之後，照下面逐項改成自己的；沒改也不會壞，只是會看到別人家的名字或失去某些特殊行為。**不要沿用原作者的 Sheet、`WEBAPP_URL`、密碼**：你要有自己的 Sheet、自己的 Apps Script 部署（上面「部署步驟」1～6）。

### 一定要改

| 項目 | 在哪裡 | 要做什麼 |
|---|---|---|
| 後端網址 | [shared.js](shared.js) 最上面的 `WEBAPP_URL` | 換成你自己部署出來的 `.../exec`（步驟 4）。不換就會連到別人的後端 |
| Script Properties | Apps Script「指令碼屬性」 | 至少設 `PASSWORD`；要桌布頁再設 `WALLPAPER_TOKEN`；要每日通知再設 `DISCORD_WEBHOOK_URL`，或 `LINE_TOKEN`／`LINE_MY_ID`／`LINE_WIFE_ID`（都沒設就不會發通知）；要 Discord Bot 再設 `BOT_KEY`；要用 `/體組成`、`/帳單` 再設 `VISION_KEY`；不需要的功能（`CHALLENGE_*`、`CALENDAR_ID`）不設 = 功能關閉 |
| 練字／語言的連結 | [app.js](app.js) 的 `LINGO_URL` | 指向原作者的英日語練習站。沒有自己的就把它指到你想連的網址，或到 `app.js` 用到 `LINGO_URL` 的地方（習慣列的「字」「語」連結）拿掉 |

### 家人與寵物名字

人物與寵物的名字／圖示／顏色在好幾處，**要一起改，不然下拉選單、圖表、後端驗證會對不上**：

- [app.js](app.js) 最上面的 `OWNER_META`（`me`／`wife`／寵物各一筆的 `label`、`icon`、`color`）。
- [shared.js](shared.js) 的 `PET_NAMES`、`PET_ICON`，以及 [apps-script/Code.gs](apps-script/Code.gs) 的 `PET_NAMES`（兩邊要一致；沒有寵物就留空陣列，寵物頁可以不用）。
- [index.html](index.html) 的三組擁有者下拉選單（新增事件、新增循環行程、新增旅遊／外宿各一組）。
- `Code.gs` 的 `CAL_OWNER_LABELS`（同步到 Google 行事曆時事件前面的標籤）。
- [discord-worker/worker.mjs](discord-worker/worker.mjs) 的 `OWNERS`（Discord 新增表單的對象選單）。
- **`me`／`wife` 這兩個值不要改**：它們是存在 Sheet 的資料 key，只改畫面上的 `label` 就好（你自己就是 `me`，另一半是 `wife`）。
- 改了寵物名字，[scripts/regression-check.js](scripts/regression-check.js) 裡的測試資料也寫死了「林萌」「咪嚕」，記得一起換，不然回歸檢查會失敗。

### 有特殊行為的習慣 ID

幾個習慣的 id 寫死在程式裡，要跟**你自己 Sheet 的 Habits 那一列**一致才會有特殊行為（運動挑戰、練字連結、語言連結、週活動自動打卡）：

- [app.js](app.js)：`CHALLENGE_HABIT_ID`、`LANG_HABIT_ID`、`PRACTICE_HABIT_ID`、`HEALTH_HABIT_ID`；[training-logic.js](training-logic.js)：`TRAINING_HABIT_ID`（要跟 `Code.gs` 同名常數一致）
- [apps-script/Code.gs](apps-script/Code.gs)：`CHALLENGE_HABIT_ID`、`BODY_HABIT_ID`、`HEALTH_HABIT_ID`、`TRAINING_HABIT_ID`（`app.js` 與 `Code.gs` 的 `HEALTH_HABIT_ID` 要相同）（`app.js` 與 `Code.gs` 的 `CHALLENGE_HABIT_ID` 要相同）

不需要這些功能就**不用改**：新 Sheet 裡沒有這些 id，它們就不會觸發，習慣都當一般習慣用。要的話：先在 Habits 分頁建好那個習慣，把它的 `id` 貼進對應常數。運動挑戰需要另一個朋友的挑戰站（`CHALLENGE_*`），沒有就別設。

### 個人數值與標準

- [health-charts.js](health-charts.js) 的 `HEALTH_GOALS`：終極目標體重、8 週計畫（起始日、起始體重、目標區間）、每日熱量與蛋白質參考值（健康頁「今日」分頁與體組成頁都讀這裡）。
- [health-body.js](health-body.js)：`ACTUAL_AGE`（實際年齡，生日過了手動更新）；體脂率、腰臀比的分級用的是**男性**標準，女性要改該檔的分級門檻。
- [health-labs.js](health-labs.js)：驗血參考範圍採原作者自己報告上的範圍，改成你的報告單範圍（匯入時報告上有的範圍會優先）。
- 血壓警示門檻在 [health.js](health.js)，依你的醫師建議調整。
- 時區與假日：`Code.gs` 的 `TIME_ZONE`（預設 `Asia/Taipei`）、`HOLIDAY_CALENDAR_ID`（預設台灣國定假日；不在台灣要換成當地的 Google 假日行事曆）。

### 信用卡銀行清單

[bills.html](bills.html) 有兩處寫死銀行：新增帳單的「銀行」下拉，以及帳單紀錄的篩選下拉（含「已停用」那幾個）。換成你的銀行；Sheet 裡存的是銀行名稱字串，所以名稱前後要一致。

### 名稱與外觀

- App 名稱「承日常」：[manifest.webmanifest](manifest.webmanifest) 的 `name`／`short_name`，以及每個 `.html` 的 `<title>`、`apple-mobile-web-app-title`、鎖定畫面的 `<h1>`（用編輯器全域取代即可）。
- 圖示：改 [icons/icon.svg](icons/icon.svg) 後跑 `sh scripts/make-icons.sh` 重新產生各尺寸 PNG（需要本機 Chrome）。Discord Bot 頭像是另一張 [icons/discord-bot.svg](icons/discord-bot.svg)（畫的是家裡的柴犬與布偶貓），同一支腳本產生。
- 行事曆同步建立的 Google 行事曆叫「承日常」（見下方「同步到 Google 行事曆」），可以改名，ID 放 `CALENDAR_ID`。

### 可以整段拿掉的東西

- 裝潢報價頁（`renovation.html/js`、`APP_NAV` 一筆、`Code.gs` 的 Reno 區塊）：一次性專案，不需要就一起移除（見「裝潢報價」）。
- 寵物頁、血壓／體組成／驗血、食譜與想吃的店：不用的話從 `shared.js` 的 `APP_NAV` 拿掉那一筆就不會出現在導覽（對應的 Sheet 分頁可以不建）。
- `.claude/skills/cheng-daily-import/`（匯入格式的 skill）與 [CLAUDE.md](CLAUDE.md) 是原作者的工作筆記，裡面有原作者家庭的脈絡；你可以改成自己的，或整個刪掉。

### 改完要做的檢查

1. `node scripts/regression-check.js` 要全過。
2. `sh scripts/install-hooks.sh`（pre-commit 會自動更新 `?v=` 版本參數）。
3. 本機預覽：`python3 -m http.server 8791`，用你自己的密碼登入，各頁走一遍。
4. **這個 repo 是公開的**：Sheet ID、密碼、token、真實資料都不要寫進程式或 commit，一律放 Script Properties 或 Sheet。

## 快取版本參數

HTML 裡 `style.css` 和各個 `.js` 的網址都帶 `?v=時間戳`，避免改版後瀏覽器/GitHub Pages
還在用舊檔。更新方式：

- 第一次在新電腦上 clone 之後，跑一次 `sh scripts/install-hooks.sh` 安裝 pre-commit
  hook，之後只要 commit 有改到根目錄的 `.js` / `.css`，就會自動更新版本參數並一起 commit。
- 也可以手動跑 `sh scripts/bump-version.sh`。
- 注意：`apps-script/Code.gs` 不在這個機制內，那個要手動貼進 Apps Script 並重新部署。

## 前端開發守則

**所有會呼叫後端（`api(...)`）的操作，等待回應期間一律要鎖住對應的控制項，回來前不能再操作。** 後端（Apps Script）有延遲，沒鎖的話使用者會連點，造成重複請求、畫面與資料不一致（例如勾選框已翻轉但刪除線還沒更新、取消勾選又被當成新增）。

- 表單送出：用 `setFormBusy(form, true/false)`，會鎖住表單內所有輸入框、下拉、按鈕。記得先讀完欄位值再鎖，`finally` 裡解鎖。
- 列表項目的操作（勾選、刪除、改金額、跳過…）：用 `withRowLock(el, async () => {...})` 包住 `api` 呼叫，會鎖住那一列所有控制項並加上 `.pending` 樣式。需要確認/輸入的對話框（`showConfirm`/`showPrompt`）放在鎖之前。
- 勾選框要樂觀更新（先同步 `done` 樣式），失敗時還原 `checked` 與樣式。
- 之後新增任何欄位或按鈕，只要會送後端，都照這個規則做。

**紀錄列表一律只先列最近幾筆，其餘「顯示更多」展開。** `shared.js` 的 `limitRows(key, rows, limit)` ＋ `appendShowMore(container, key, total, limit, rerender, unit)`（展開狀態記在頁面記憶體、重畫後保持，`key` 區分不同列表）。已套用：水電瓦斯帳單（5 筆）、健康今日每日紀錄（10 天）、血壓（7 天）、體組成（10 筆）、人與寵物驗血（5 次）。新增會一直變長的紀錄列表照這個做；已用月份／類型篩選、本來就只看一個月的（信用卡帳單、寵物花費）不需要。

**名稱過長一律單行 `...` 省略，不撐版面。** `style.css` 的 `.truncate`、`.item-text`、`.reno-vendor-name` 已套用；新的名稱欄位加 `.truncate`（flex 子元素要有 `min-width: 0`，已含在該 class）。電腦滑過時 `shared.js` 會自動補 `title` 顯示全名；手機（`hover: none`）點一下展開／再點收合（`.expanded`），在按鈕、連結、`[role=button]`、`.clickable`、`#shoppingList` 內不攔截。裝潢商家卡的標題列本身是按鈕，所以展開商家後直接顯示全名。

## 密碼保護的原理

前端不會做假的驗證邏輯（那種在瀏覽器看原始碼就能繞過）。所有讀寫都要帶密碼呼叫
Apps Script，密碼比對在 Apps Script 這一端做，沒有正確密碼就完全拿不到資料。
GitHub Pages 產生的網址任何人拿到連結都能打開，密碼是實際擋人的那一關。
Repo 目前是公開的（免費方案的 Pages 需要），所以**原始碼與 git 歷史裡不能放任何真實資料**
（健康數值、帳單、密碼、網址以外的金鑰）：資料只存在 Google Sheet，程式碼只放邏輯。
一次性搬移／匯入資料的函式跑完就整段刪掉，不要留在 `Code.gs` 裡 commit。
另有唯讀的 `WALLPAPER_TOKEN`（只給鎖定畫面桌布頁，見下方「鎖定畫面桌布」），外洩也只能讀到當月行程與今日未完成習慣。
Discord Bot 用的 `BOT_KEY` 同樣是獨立密鑰，只能呼叫 `BOT_ACTIONS` 列的動作（查行程、新增行程與旅遊、登記血壓、睡眠、體組成與水電瓦斯帳單、辨識 Discord 上傳的圖片、查與新增想吃的店）。其中睡眠與體組成會更新同一天既有的那一列，帳單在本人再確認一次後會更新同月份那一列，行程可以改既有那筆的日期與時間，其他都只新增；不能刪除，也不能讀行程、旅遊與想吃的店以外的資料。

## 鎖定畫面桌布（wallpaper.html）

給 iOS 捷徑截圖、當鎖定畫面桌布用的獨立頁面：固定深色，上方約 24% 留空給 iOS 時鐘與小工具，下面是當月月曆（有行程的日子點一點、國定假日與週日紅字）、今日行程、今天還沒完成的每日練習（運動挑戰顯示抽到的內容）。

- 資料：後端唯讀動作 `getWallpaperData`（`Code.gs` 的 `getWallpaperData_`），**只認 Script Property `WALLPAPER_TOKEN`**，不接受 `PASSWORD`，也不能拿這個 token 呼叫其他動作。token 自己取一串長亂碼，第一次開頁面貼進去，只存在該瀏覽器的 localStorage，不放網址。
- 頁面不載入 `shared.js`／`app.js`（它們會綁登入表單），獨立的 `wallpaper.js`；載入完成後 `<body data-ready="1">`（失敗是 `error`，token 錯會清掉重新輸入）。
- 捷徑：打開 URL → 等待 5 秒 → 拍攝螢幕快照 → 裁切圖片（X 148／Y 350／寬 909／高 1970，以 1179×2556 的截圖為準：去掉瀏覽器上下工具列，並讓比例等於螢幕，鎖定畫面才不會被放大裁掉）→ 儲存到專用相簿。「打開 URL」用預設瀏覽器，token 要在同一個瀏覽器貼過。新版 iOS 的捷徑不一定有可靠的「設定桌布」動作，備案是把截圖存進專用相簿，鎖定畫面用「照片輪播」。

## 同步到 Google 行事曆（單向：App → Google）

App 裡的事件（含循環行程）會自動出現在 Google 的「承日常」行事曆，手機原生行事曆、提醒都能用。**單向**：App 是來源，
在 Google 那邊改標題／時間，下次同步會被 App 的內容蓋回來（想改請在 App 改）。沒設定 `CALENDAR_ID` 時整個功能關閉，其他一切照舊。

**同步什麼**：旅遊／外宿（跨天全天事件，見 Trips）；一次性事件（有填時間 = 定時事件，長度用 `endTime`、沒填結束時間就預設 1 小時；沒填時間 = 全天事件，備註放說明欄）；循環行程**展開成單次事件**，
只維護今天起 120 天（扣掉「跳過這一次」的日子、遵守截止日）；標題 `[承承] 看牙醫`。標了「不顯示在行事曆」的純記帳事件不同步。

**怎麼運作**（`Code.gs` 的「同步到 Google 行事曆」那一段）：「對帳」——算出 App 裡應該有的事件，跟行事曆上**帶本 App 標記**
（CalendarEvent tag `dh`）的現有事件比對，只做差異。**只管理有標記的事件**，別人在這個行事曆手動加的完全不碰。
寫入事件時只設旗標 `CAL_DIRTY`（不拖慢 App）；每 5 分鐘的觸發器有旗標才對帳，每天 4 點再完整對帳一次（把循環行程視窗往前滾）。
安全保險：沒確認資料表讀取正常、期望事件又全空卻要刪超過 5 筆時會中止（疑似讀取異常）；三個分頁都讀到、表頭正常（`data.verified`）只是真的沒事件了（例如刪掉最後一條循環行程）則照常刪除。同步失敗時狀態視窗優先顯示失敗原因（即使待同步旗標還在），再補一句會自動重試。
失敗了旗標保留、下一輪自動重試。首頁行事曆卡片右下角只有一個很小的 ☁️，點開才看得到狀態與「預覽」「立即同步」（預覽結果直接顯示在同一個視窗）；只有同步失敗時圖示會變 ⚠️ 並多一行紅字。純通知的訊息視窗用 `showAlert`（只有「知道了」），需要選擇才用 `showConfirm`（確定／取消）。
純函式（`desiredCalendarEvents_`、`planCalendarSync_`）有回歸測試，`reconcileWith_` 用假的行事曆測過建立／更新／刪除／冪等。

**設定步驟（一次性）**
1. Google 日曆新增行事曆「承日常」→ 設定 → 與特定使用者共用 → 加太太的 email（**不要設成公開**）。給它一個和其他行事曆不同的顏色。
2. 該行事曆設定頁最下面「整合行事曆」複製**行事曆 ID**。
3. Apps Script「專案設定 → 指令碼屬性」新增 `CALENDAR_ID`＝那個 ID。
4. 貼新版 `Code.gs`。編輯器依序執行：`authorizeCalendar`（跳出授權視窗，允許讀寫行事曆）→ `installCalendarTriggers`（建立兩個觸發器，可重複執行）。**這兩個是一次性函式，Dean 已經執行完、已從 `Code.gs` 移除**（授權與觸發器會留著；要重新設定時到 git 歷史找回，`git log -S installCalendarTriggers`）。
5. 重新部署新版本。首頁按「預覽」看會同步哪些事件，沒問題再按「立即同步」。
6. 太太在她的 Google 日曆接受分享。**建議先用一個測試行事曆跑一輪**，確認手機上看到的沒問題，再把 `CALENDAR_ID` 換成正式的。

**看不到「承日常」時**：Google 日曆 App／網頁預設會顯示。iPhone／Mac 內建的日曆 App 要到
`calendar.google.com/calendar/u/0/syncselect` 把「承日常」勾起來才會同步過去（太太也一樣）。新建的行事曆預設沒有通知，
提醒的預設值（定時事件前幾分鐘、全天事件前一天幾點）還沒決定，之後再討論，現在同步出去的事件不帶提醒。

**要退場或重來**：執行 `clearSyncedCalendarEvents`，只刪帶標記的事件，再重新同步。

**跟公司行程有沒有衝突**：App 不讀公司行事曆（資安與個人帳號權限的考量）。建議把工作帳號和個人帳號加到同一台手機／Mac 的日曆 App，
兩邊的行程會疊在同一個畫面、不同顏色，有重疊一眼看得到。之後如果公司允許對外共用「只顯示忙碌／空閒」，
有兩個可以再加的做法：把「承日常」以只顯示忙碌的方式共用給工作帳號；或讓 App 讀取公司行事曆的忙碌／空閒（不存任何內容）在新增行程時提示衝突。
**第二階段**（還沒做）：唯讀讀取 Google 行事曆（Dean 指定的幾個行事曆 ID）顯示在首頁日曆，排除本 App 同步出去的事件。

## Discord Bot（`discord-worker/`）

在 Discord 伺服器打 `/行程` 查今天，`/行程 日期:2027-01-05` 查那一天（日期只收這種格式）。回覆在頻道裡，兩人都看得到；內容跟每日通知同一套（`scheduleLines_`：排除只記帳、展開循環行程），分「一起／承承／君君」三段；另外 `/行程` 會在最上面多列涵蓋那天的旅遊／外宿（日期範圍、第幾天，`tripLines_`），每日通知沒有這段。

新增用表單，兩人都能用，也能幫對方或寵物新增；成功後在頻道回覆新增的內容，寫進同一份 Sheet、照常同步 Google 行事曆：

- `/新增行程`：標題、日期（預填今天）、時間（`1900` 或 `1900-2030`，冒號可省略、只寫小時也行，空白＝全天）、對象、備註。
  - 成功後直接列出那天全部的行程（同 `/行程`）。
  - **時間衝突**時先不寫入，列出原有行程並附按鈕：「更改原有行程」（只改原行程的日期與時間，改完一併新增新的那筆，還有衝突會再問一次）、「都保留」、「取消」。規則在 `conflictingEvents_`：時間有重疊就算，沒填結束時間當 1 小時，全天與只記帳不算；承承與君君各自的行程不互相衝突，一起與寵物的行程跟兩人都比。循環行程只提示，要到網頁改。只有 Discord 會檢查，網頁新增不會。
  - 提示之後原行程被改過或刪除就不覆蓋；同一則提示只能新增一次（兩人同時按也不會重複）。
- `/新增旅遊`：標題、開始日、結束日（含當天，空白＝一天）、對象、備註。

格式錯誤不會寫入，只回給填的人，並附「修正後重送」按鈕：按了重開表單，填對的都帶回來，只有錯的那格留空；通過 Worker 但被後端擋下時（例如睡眠超過 16 小時）也會附按鈕，內容全部帶回（填過的內容放在那則訊息的 embed 裡，不另外儲存）。後端沒回應時不確定有沒有寫入，會請人先用 `/行程` 查過再重填。循環行程、其他修改、刪除、寵物紀錄與金額在網頁做。

`/血壓`：只出現在跟 Bot 的私訊，而且只認 `USER_ME`（Worker 的 `privateToMe`）。填日期、時段、血壓（`120/80`）、脈搏、備註，寫進 BloodPressure；日期與時段依現在時間預填（中午前＝起床，之後＝睡前，凌晨 4 點前＝昨天睡前）。成功只回「已登記」，數值不留在聊天記錄；填錯時的「修正後重送」訊息會暫時帶著填過的內容。

`/睡眠`：同樣只在私訊、只認本人。填起床那天的日期、上床、起床（`2330`，冒號可省略）、CPAP、睡眠品質（後兩個不預選，避免沒看就送出）。同一天再送會更新這幾項，網頁填過的精神、備註、打瞌睡會保留；上床時間改了才清掉舊的入睡時間。跟網頁一樣會幫「今日健康」習慣打卡。

`/體組成`：同樣只在私訊、只認本人。上傳 Tokuyo App 的「測量結果」截圖（一次最多 10 張，順序不限），Bot 列出讀到的數值，**按「確認登記」才寫入**。不用 AI 模型：Google Cloud Vision 認字（`getBotImageText_`），再用固定規則配對（Worker 的 `parseBodyImages`）。

- 日期不預填：截圖上沒有測量日期，而且常是之後才傳。
- 配對規則：名稱正下方、同一半邊的數字。卡片圖示常被認成雜字黏在名稱前面，所以只比對名稱結尾；要避開的相似名稱列在 `BODY_IGNORED`。Tokuyo 改版時改這裡。
- **沒把握就列為「未讀到」，不猜**：單位不符、該有小數點卻沒有、兩張截圖讀到不同數字都不採用。數字彼此對不起來（例如體重 × 體脂率跟體脂肪量）只提醒、不擋。
- 按「確認登記」後立刻顯示「登記中」並收起按鈕（寫入要幾秒，避免連點）；被後端擋下時按鈕與數值會改回來，並說明原因。
- 「修改」開表單，一行一項（`體重 70.5`），留空＝不登記那項；改完會再列一次。沒有體重或日期不對就沒有確認鈕。
- 身高沿用最近一次的並算 BMI；同一天已有紀錄時更新那一筆，未讀到的項目保留原值；新的一天會幫「週活動」打卡（跟網頁一樣）。
- 圖片經過 Discord 與 Google，我們這邊不存檔；核對訊息只有本人看得到，登記或取消後數值就從訊息移除。

`/帳單`：同樣只在私訊、只認本人。上傳一張水費（臺北自來水）、電費（台電）或瓦斯（大台北瓦斯）帳單的照片，Bot 判斷種類並列出帳單月份、計費月數、金額、用量，**按「確認登記」才寫入** UtilityBills。認字同 `/體組成`，規則在 Worker 的 `parseBillImage`；每個欄位取哪個數字照 skill 的 `references/utilities.md`。

- 照片歪斜沒關係：先用長字串估傾斜（`fitSlope`），把字詞接回一行，再找名稱右邊的數字。躺著或顛倒的照片由後端 `visionWords_` 轉正。
- **帳單上有別的數字就拿來驗算，對不起來就不採用**：電費用量＝金額 ÷ 每度平均電價；水費用量＝本期用水＋分攤、金額＝兩個小計；瓦斯用量＝本期－上期累計度、金額＝基本費＋從量費＋調整價差；月份要跟計費期間接得上。沒有數字可以驗算時會提醒特別核對。
- 瓦斯總額跟三項費用不同（有設備費、前期未繳）時只提醒該改成多少，不自動扣。
- 同種類同月份已經記過：先不寫入，列出原本的數值，按「更新那一筆」才更新，留空的項目保留原值。
- 照片會經過 Discord 與 Google，我們這邊不存檔；上面的姓名、地址、電號不顯示、不記錄、不寫進 Sheet。水費單附的前 6 期用水度數不讀。

找店（兩人都能用，回覆在頻道裡）：

- `/想吃的店`：列出 Places 裡還沒去過的，可填地點、想找什麼（比對店名、標籤、餐點、備註）縮小範圍，最多 10 間、新加的在前（`getBotPlaces_`）。
- `/新增想吃的店`：表單填店名（必填）、地區、標籤、備註、地圖連結，寫進 Places（`addBotPlace_`）。地區由 `parseRegion_` 拆成國家／縣市／區域（`台北中山` 也行，國外寫 `日本 東京 新宿`），沒寫國家當台灣；地圖連結可以貼整段分享文字，只取網址。同名又同縣市的店已存過就擋下。編輯、刪除、標記去過了在網頁做。
- `/找店`：地點必填（例如 `民生社區`，同名的地方要加城市）；想找什麼選填（`咖啡廳`、`景點`…），不填＝餐廳。先列「你們存過的」（含去過的），再列 Google Maps 推薦最多 5 間；一邊失敗不影響另一邊。
  - 排版刻意精簡：Google 每間兩行、存過的店最多三行，店名就是地圖連結，地址與電話點進地圖看。
  - 存過的店是文字比對：存的區域是「松山區」時，找「民生社區」對不到。
  - Google 會把地點本身也當結果，`isWanted` 負責排除：沒填想找什麼時只留餐飲類，有填時排除名稱就是那個地點的，並只從 Google 排序最相關的前 10 間挑（`pickRelevant`）。
  - 推薦規則在 Worker 的 `rankPlaces`：排除歇業，只留 4.0 分以上且 100 則評論以上（不到 3 間才放寬並註明），營業中優先，再依評分與評論數排序（評論少的往平均拉）。
  - 直接呼叫 Google Places API (New) 的 Text Search，一次查詢算一次用量。結果**只顯示、不存進 Sheet**（Google 條款不允許複製保存店名、地址），「Google Maps」標示也不能翻譯或拿掉。

流程：Discord → Cloudflare Worker（`discord-worker/worker.mjs`）→ Apps Script（`dispatchBot_`）→ Sheet。Apps Script 讀不到 Discord 的簽章標頭，所以要有 Worker 這一層：驗簽章、只放行兩人的使用者 ID、檢查表單格式、3 秒內先回「處理中」，有結果再補上內容。

設定（Bot 已加入伺服器、Worker 已建立之後）：

1. 產生一串長亂碼當 `BOT_KEY`（例如 `openssl rand -hex 32`），存進 Apps Script 指令碼屬性，`Code.gs` 重新部署。
2. Cloudflare Worker → Edit code，貼上整份 `discord-worker/worker.mjs` → Deploy。
3. Worker → Settings → Variables and Secrets，加上這五個（值不進 repo）：`DISCORD_PUBLIC_KEY`、`USER_ME`、`USER_WIFE`、`APPS_SCRIPT_URL`（同 `shared.js` 的 `WEBAPP_URL`）、`BOT_KEY`（選 Secret，跟第 1 步相同）。
4. Discord Developer Portal → General Information → Interactions Endpoint URL 填 Worker 網址並儲存；Discord 會當場驗證，前三步沒做好會存不了。
5. `node scripts/register-discord-commands.mjs`，照提示貼 Bot Token。指令的名稱、說明或參數改了才要重跑。
6. 頭像（選填）：把 [icons/discord-bot.png](icons/discord-bot.png)（布偶貓趴在柴犬頭上，1024×1024，Discord 會裁成圓形）上傳到 Developer Portal → General Information 的 App Icon；Bot 頁的 Icon 沒跟著換就在那裡再傳一次。每日通知走 Webhook，頭像要另外在頻道設定 → 整合 → Webhook 換。改圖：改 `icons/discord-bot.svg` 後跑 `sh scripts/make-icons.sh`，再重新上傳。

體組成截圖與帳單照片（選填，加在 Apps Script 的指令碼屬性）：

- `VISION_KEY`：在 Google Cloud 專案綁定帳單、啟用 Cloud Vision API，建立 API 金鑰並限制只能用 Cloud Vision API。一張圖算一次，[每月前 1,000 次免費](https://cloud.google.com/vision/pricing)。沒設時 `/體組成`、`/帳單` 會說明還沒設定，其他功能不受影響。

找店與分頻道（選填，都加在 Worker 的 Variables and Secrets）：

- `GOOGLE_MAPS_KEY`（選 Secret）：Google 的金鑰，沒設時 `/找店` 只列存過的店。先試用可以申請 [Maps Demo Key](https://developers.google.com/maps/demo-key)（個人 Google 帳號、不用綁卡、每個 API 每天 100 次，條款限測試用）；長期使用要換成有綁帳單的正式金鑰，限制只能用 Places API (New)，並在 Google Cloud 的 Quotas 把 Text Search 每日上限設成 32 次以下（每月免費 1,000 次；預算通知不會擋用量）。
- `PLACES_CHANNEL_ID`：`/找店`、`/想吃的店`、`/新增想吃的店` 限定的頻道；`CALENDAR_CHANNEL_ID`：`/行程`、`/新增行程`、`/新增旅遊` 限定的頻道。在別的頻道用只會提示該去哪裡，沒設就不限制。頻道 ID：Discord 設定 → 進階 → 開啟開發者模式，再對頻道按右鍵 → 複製頻道 ID。每日通知發到哪個頻道由 `DISCORD_WEBHOOK_URL` 決定，跟這裡無關。

改了 `worker.mjs` 要重做第 2 步，push 不會自動部署。

## 練字字帖

字帖已搬到 cheng-lingo（`copybook.html`，內容在該專案的 `data/copybook.json`，另有日文五十音）。首頁「練字」習慣列的「字」連結直接連過去（中文、英文、日文在字帖頁內切換）。
舊的 Sheet `Copybook` 分頁已經沒有程式在讀，可以自行刪除或留著當備份。

## 視覺主題與主畫面（App）

**主題「藏青・黃銅」**：暖米色底、藏青主色、黃銅點綴、磚紅當活潑色、深綠表示完成／達標；標題用宋體（Noto Serif TC，Google Fonts），內文維持系統字體。
- **換色只改一個地方**：[style.css](style.css) 最上面的 `:root`（日間）與 `@media (prefers-color-scheme: dark)`（夜間）兩組變數（`--bg`、`--card-bg`、`--text`、`--accent`、`--brass`、`--pop`、`--ok`、`--on-accent`…）。
  元件樣式在檔案最後面「視覺主題」那一段（雙線卡片、❦ 標題裝飾、圓形勾選框、連續天數膠囊、黃銅 focus 外圈）。
- 健康燈號（`--status-*`）是醫學語意、血壓圖系列色（`--series-*`）要彼此好分辨，**不跟著主題走**。對象標籤顏色在 `app.js` 的 `OWNER_META`（要在日夜背景都看得清楚，用中間色調）。
- `scripts/regression-check.js` 會檢查色票對比（WCAG ≥ 4.5），改色後跑一次。
- 品牌名稱「承日常」（分頁標題、鎖定畫面、App 名稱）；專案／repo 名稱仍是 Daily Hub / cheng-daily。

**Safari 加到主畫面（全螢幕 App）**：每頁 `<head>` 有 `apple-mobile-web-app-capable`、App 標題、`theme-color`（日夜各一）、`apple-touch-icon`、`manifest.webmanifest`、
`viewport-fit=cover`；`.app`、Toast、彈窗用 `env(safe-area-inset-*)` 避開動態島與 Home 指示條。手感：去掉點擊閃光、`overscroll-behavior`、手機上輸入欄 16px（避免聚焦時自動放大）。
- 圖示：[icons/icon.svg](icons/icon.svg)（印章・承：藏青底、磚紅略傾斜印章、象牙色「承」、黃銅細線），`sh scripts/make-icons.sh` 用本機 Chrome 輸出 180／192／512／32 的 PNG（要連網載入宋體）。
  **換圖示或名稱後，要把 iPhone 主畫面舊的捷徑刪掉重新加**，iPhone 只在加入那一刻讀一次圖示。
- 狀態列樣式先用 `default`（最保險；iPhone 17 Pro 的實際顏色沒有驗證過）。若頂端顏色不協調，可改 `black-translucent` 並做藏青頂欄（白字）。
- 全螢幕 App 的行為：登入資料與 Safari 分開（首次要重新輸入密碼）；`target=_blank` 的外部連結（地圖）會跳去 Safari；字帖（在 cheng-lingo）列印在 Mac 做。

## 健康頁的版面

- **進頁面先看資料**：血壓、體組成、驗血三個分頁最上面各有一顆「＋ 記一筆血壓／記錄體組成／新增驗血」，新增表單在彈窗裡（`#bpFormModal`、`#bodyFormModal`、`#labFormModal`，欄位 id 與送出邏輯沒變；貼上匯入也在彈窗裡）。成功才關閉彈窗，錯誤用 Toast（`z-index` 已調到彈窗之上）。
- 分頁籤用線條圖示，數據方塊兩欄（寬螢幕四欄）整齊排、數字用宋體，血壓圖的系列色跟新主題（藍／磚紅／深綠，日夜各一組），分級色帶的文字標籤放大並留出右邊空間。
- 體組成頁的趨勢圖是「一張圖 + 下拉」（跟驗血同一種做法）：上面的數據方塊可以點，點了下方圖表切到那一項（選中的方塊有外框），下拉另外有沒有方塊的項目（體脂重量、肌肉量、體水分、蛋白質、基礎代謝率）。上次選的項目記在 localStorage（`bodyChartKey`）。圖表工具 `drawTimeChart` 在 `health-charts.js`，`highlightLast` 會放大最新一點。
- 過去驗血表單中間一大片空白是版面 bug：直排的表單（`.entry-form-rows`）同時設了 `flex-wrap: wrap`，會把某個項目撐高；現在直排表單一律 `nowrap`。

## 信用卡帳單與清單（購物／想法）的版面

- 帳單頁：進頁面先看「待繳款」與圖表；「＋ 新增帳單」開彈窗（欄位有標籤：銀行、帳單年月、繳費截止日、全額、最低應繳；`#billFormModal`）。待繳款卡片的 💰 改成「登記已繳／修改已繳」文字鈕（`.pay-btn`）。帳單紀錄一次只顯示一個月份：月份下拉（`#billListMonth`，`yyyy年MM月`，新到舊）由資料產生，預設最新月份，只列目前銀行篩選下有資料的月份（選的月份不存在就退回最新）。
- 清單彈窗（`#shoppingModal`）標題去掉 emoji（頂端已有線條圖示）；想法的輸入框很高，「新增」鈕靠底對齊。
- 清單項目可以編輯：每一筆有 ✏️（已完成的不顯示），開 `#listEditModal`（購物項目 2 行、想法 6 行的文字框），後端 `updateShoppingItem` 只改 `item` 欄（勾選與分類不動）。帳單「已繳金額 = 全額」就視為繳清、鎖定不能再改（前端不顯示按鈕、後端也擋，但仍可刪除）。

## 食譜頁的版面

- 進頁面是搜尋框（比對名稱與食材）＋標籤下拉（資料中實際出現的標籤，有新標籤自動多一個選項）＋排序（最近新增／評分高到低／煮最多次），下面是食譜卡片，點名稱展開食材、步驟、備註。
- 卡片上：★ 評分（再點同一顆清除）、「煮過 +1」、✏️ 編輯（同一個彈窗 `#recipeFormModal`）、✕ 刪除。
- **貼上匯入**（只在新增時出現，跟健康頁同一個做法）：把整理好的 JSON 填進表單，不送出，核對後再按「新增」。格式見 `.claude/skills/cheng-daily-import/`。

## 寵物頁的版面

- 頂端切換寵物（記在 localStorage `petSel`），「概況」每個有紀錄的類型一塊：上次幾天前、共幾次、**平均間隔**（相鄰兩次日期差的平均，最多取最近 6 個間隔；少於 2 個不同日期不算）、飼料／貓砂另有「下次約幾月幾日」，看醫生顯示最近一次原因（`petIntervalStats`）。
- 「紀錄」依月份（有資料的月份，新到舊）與類型篩選，顯示該月與該年合計；新增／編輯同一個彈窗 `#petLogModal`。
- **待登記**（寵物頁按鈕「待登記（N）」；原本叫「整理舊紀錄」，現在是常駐的收件匣）：列出行事曆裡寵物**已經發生**（日期到了）、**還沒登記到寵物紀錄**、也沒按過「略過」的事件，預設只列有花費或標題看得出飼料／貓砂／醫／藥…的，勾「顯示全部寵物事件」可列出其他。每列有猜好的類型（可改）與勾選，「搬進寵物紀錄」寫進 PetLog（`importPetEvents`，全部驗證過才寫、已搬過的略過）；「略過勾選的」（`skipPetEvents`，記在 `PetSkipped` 分頁）＝不用登記，之後不再列出。原事件都不動。預約過了、事件上沒勾「登記到寵物紀錄」的，就靠這個清單補上，不用記得回去編輯事件。
- **首頁紅點**：首頁寵物圖示右上角顯示待登記的件數（9 以上顯示 9+），載入首頁與新增／編輯／刪除事件後更新（`refreshPetPending`，讀 `getPetPendingInfo` 取已登記與已略過的 id，用 `shared.js` 的 `migrationCandidates` 算；後端還沒更新或讀不到就不顯示）。
- **驗血分頁**（順序：趨勢圖在最上面，下面是各項目最近一次）：每個項目最近一次一塊（依狀況差的排前面；**項目多時預設只列需要注意的（偏高偏低、且沒標成醫師說無妨），其他收起，按「顯示全部 N 項」展開**；點方塊會捲回上面看趨勢圖）、項目趨勢圖（x 軸日期，跨年沒問題，色帶取最後一次的範圍）、與上次／整體的比較說明、依日期的歷史列表。新增彈窗每個項目一列（名稱、數值、單位、範圍下限／上限），也能「貼上匯入」（JSON 格式見 `.claude/skills/cheng-daily-import/`）；分級共用函式（`classifyRange`、`compareHealth`、`renderLabExplain`）在 `health-charts.js`，人用驗血 `health-labs.js` 與寵物 `pets-labs.js` 共用。「個人化設定」鈕（趨勢圖旁）設定「醫師說無妨」或自訂範圍。
- **用完了**（飼料、貓砂）：列上的「用完了」鈕記用完日（`setPetLogFinished`，不能早於購買日；已用完的顯示「✅ 用完於 … 用了 N 天」，點了可改日期或清空）。概況多「未用完 N 件（最久放了 D 天）」與「平均 N 天用完」（`petUsageStats`）。

## 匯入 JSON 的 skill（Claude app 也能用）

- 八種「貼上匯入」格式（體組成、人的驗血、寵物驗血、水電瓦斯、想吃的店、食譜、裝潢報價、每日健康）的整理規則放在 **`.claude/skills/cheng-daily-import/`**（`SKILL.md` 判斷是哪一種並列共通規則，`references/*.md` 各一種格式）。這是**唯一的來源**：專案裡的 Claude Code 自動載入；Claude app 用的是同一份打包出來的檔案。
- **打包**：`sh scripts/package-skill.sh` → `dist/cheng-daily-import.skill`（zip，`dist/` 不進 git）。**上傳**：Claude app（網頁／桌面／手機）設定 → Capabilities（功能）→ Skills → 上傳這個檔案；格式有改就重新打包、重新上傳覆蓋。是否能在手機對話使用要看方案與「程式碼執行與檔案建立」有沒有開；用起來 skill 沒有出現的話，到桌面版（含 Cowork）試試，或直接對 Claude 說「用承日常匯入這個 skill」。
- **測試**：上傳後在新對話丟一張體脂計截圖或一張帳單，看它是否直接給出符合格式的 JSON 區塊（而不是開始問你格式）。
- **不會漂移**：回歸檢查會把每個參考檔的範例 JSON 丟給 App 真正的匯入解析程式（`parsePetLabImport`、`parseUtilImport`、`parsePlacesImport`、`parseRecipeImport`，體組成與驗血對照欄位清單）；改了匯入欄位或規則卻忘了改 skill，測試會失敗。

## 輸入框不記憶以前填過的值

- `shared.js` 的 `disableInputHistory()`：每個頁面載入時把所有 `input`／`textarea`／`form` 補上 `autocomplete="off"`（已經自己寫了的、密碼欄不動），之後動態新增的輸入框由 `MutationObserver` 補上，所以**新增欄位不用記得自己加**。瀏覽器輸入框下方「以前填過的值」的下拉就不會再出現。
- `<datalist>`（食譜的標籤建議、寵物驗血的項目名稱）是刻意提供的建議，不受影響，仍然會出現。

## 食譜頁的「想吃的店」分頁

- 食譜頁有兩個分頁：「食譜」「想吃的店」（導覽那顆圖示叫「飲食」；分頁記在 localStorage `foodTab`）。`places.js` 由 `recipes.js` 的 `loadPageData` 呼叫 `loadPlaces()`（讀不到不影響食譜）。
- 新增只要店名（「更多欄位」收合、國家預設台灣）；平常看**想去**，可切換去過了／全部。篩選：搜尋（店名、餐點、備註、標籤、地區）＋國家→縣市→區域**連動**（只列有資料的；只有一個國家時不顯示國家那層）＋標籤。
- 卡片：地區、標籤、特色餐點、備註；「📍 地圖」（有 `mapUrl` 才有）、「🔗 來源」；「去過了」開小視窗填日期、評分、心得（已去過的顯示星星與心得，可改回想去）。
- **🎲 今天吃什麼**：在目前篩選出來的「想去」裡隨機挑一家（盡量不連續抽到同一家），可再抽。
- 批次匯入在新增彈窗最上面（貼 JSON、檢查、確認新增幾家／補充幾家後一次送出；格式見 `.claude/skills/cheng-daily-import/`）。

## 送出中的防重複

- 表單送出時 `setFormBusy(form, true)` 會鎖住所有控制項、送出鈕變「處理中…」，並在表單上標 `data-busy="1"`。**就算別的程式把送出鈕改回可按**（例如剛好完成的資料載入重畫畫面，順手呼叫 `updateXxxValidity` 把它重新點亮），也不會重複送出：`shared.js` 在 document 的 capture 階段攔下 busy 表單的 `submit`（`blockBusySubmit`，連 Enter 也擋），CSS `form[data-busy="1"] button` 也讓它不能點、看起來是停用的。寫入請求本來就會在前端排隊（`api()` 的 `writeChain`），所以沒有這層保護時，連按幾次會排成好幾筆重複的寫入。
- 列表項目的操作用 `withRowLock`（鎖在資料上，重畫後仍然有效）。

## 全站功能導覽

- 定義只有一份：`shared.js` 的 `APP_NAV`（首頁、健康、帳單、寵物、訓練、裝潢、食譜）；每個頁面的 `<body data-page="…">` 告訴它現在在哪一頁。**首頁**的表頭是只有圖示的一排（清單、健康、帳單、寵物、食譜、登出，`#navIcons` 由 `initAppNav` 填入）；**其他頁面**在表頭下面多一列「圖示＋文字」的導覽（`.app-nav`，貼在畫面上方不隨頁面捲走），目前這一頁反白。取代了以前每頁的「← 返回」。
- **新增頁面**：在 `APP_NAV` 加一筆（key、href、label、圖示 svg）、該頁 `<body>` 加 `data-page`，所有頁面就同步多一個入口。回歸檢查會確認 6 個頁面都有 `data-page`、`APP_NAV` 的每個連結都指到存在的檔案。
- 首頁寵物圖示上的「待登記」紅點（`petPendingDot`）也是由導覽產生，件數由 `app.js` 的 `refreshPetPending` 更新（只有首頁會算）。

## 水電瓦斯卡片的版面（帳單頁）

- 在「帳單紀錄」**上面**（年度圖表之後；帳單紀錄會一直變長，放下面會被推到看不到），三個切換（水費／電費／瓦斯，記在 localStorage `utilType`）、每月均攤趨勢圖（`drawTimeChart`，**預設只畫最近 6 期（雙月一期＝一年），資料超過時圖下方有「顯示全部 N 期」切換**，tooltip 顯示原金額、用量與月數；**有填用量的類型多一排切換：月均金額（金額÷計費月數）／月均用量（用量÷計費月數）／每度單價（金額÷用量）**；「月均」就是把一期帳單攤到每個月，兩個月一期的和一個月一期的才比得起來）、摘要（最近一期、比前一期、最近 6 期平均）、**年對年表**（`utilYoY`：跟著目前的切換——月均金額／月均用量／每度單價——列出最近 6 期裡找得到去年同月的每一期，今年、去年、變化 ▲▼%，▲橘色、▼綠色只是方向不評好壞；沒有去年同期的期別不列）、帳單列表（最近 5 筆，趨勢圖已經看得到最近 6 期；更早的按鈕展開）。新增／編輯同一個彈窗 `#utilModal`；換類型時新增會帶入常見月數（三種預設都是 2 個月）。彈窗最上面有「批次貼上匯入（歷史帳單）」：貼 JSON、檢查通過、確認筆數後一次送出（`addUtilityBills`，全部驗證過才寫、同類型同月份＝更新、批次內重複或有任何壞資料整批不寫；格式見 `.claude/skills/cheng-daily-import/`）。程式在 `utilities.js`，由 `bills.js` 的 `loadPageData` 呼叫 `loadUtilityBills()`（水電瓦斯讀不到不影響信用卡帳單）。

## 事件／循環行程的新增與編輯（彈窗）

**約定：多欄位的實體（事件、循環行程）用彈窗新增與編輯；單欄快速輸入（待辦、購物清單）留在列表上；健康與帳單頁的表單不動。**

- 事件：「今日事件」標題旁的 ＋ 新增（日期預設是目前選的那天）；點列表裡的一筆編輯、刪除（要確認）。**事件對象是寵物時，視窗會多一個「要登記到寵物紀錄嗎？」勾選**（勾了出現類型與金額）：存事件的同一個請求裡一起寫進 PetLog（後端 `addEventWithPetLog_`／`updateEventWithPetLog_`，先驗證再寫、PetLog 的 `sourceEventId`＝事件 id，同一個事件只會登記一次）；**還沒到的日期（預約）不能勾**，發生之後編輯那個事件再勾。**寵物的循環行程**在當天（或之前的日子）那一列多一顆「🐾 記到寵物紀錄」，開小視窗選類型／金額後記一筆（`sourceEventId`＝`rec_規則id_日期`，同一次不會記兩遍）。事件視窗已經沒有「花費」與「只記帳」欄位（寵物的購買／就醫花費改記在寵物頁的 PetLog）；`Events` 的 `amount`、`hideFromCalendar` 欄位仍保留、既有資料照舊生效（`hideFromCalendar=true` 的事件仍不顯示在行事曆與 LINE），編輯舊事件時前端會把原值原樣帶回去（不然後端會當成清空）。首頁的花費統計卡片已經移除（逐筆記帳不做：刷卡等最後都進信用卡帳單，重複記、對不起來）。
- 循環行程：標題旁 ＋ 新增；點列表那一列、或點「今日事件」裡的循環行程，開編輯視窗。**編輯 = 改整條規則，之後每一次都變**（過去的不重算）；從當日事件點進來時多一顆「只跳過這一次」。不支援「只改某一次」。
- 後端 `updateEvent`、`updateRecurringEvent` 依表頭名稱只改傳進來的欄位（`updateRowByHeaders_`），驗證跟新增一樣（驗證不過整筆不寫）；寫入後標記待同步，Google 行事曆沿用對帳（key 不變 → 更新，不是刪掉重建）。
- 錯誤顯示在視窗裡（Toast 的層級比視窗低會被蓋住）。視窗的 HTML 在 `index.html`（`#eventModal`、`#recurringModal`），邏輯在 `app.js` 的「事件／循環行程 編輯視窗」。
- 列表上不再有 💰、✕、⏭️、📅 小按鈕；改金額、刪除、跳過都在視窗裡。（`setEventAmount`、`setRecurringEndDate` 後端 action 仍保留，目前沒有網頁入口。）

## 裝潢報價（`renovation.html/js`）

一次性、跨好幾個月的專案：把設計師／廠商的報價單整理成 JSON 貼進來（格式見 `.claude/skills/cheng-daily-import/references/renovation.md`），頁面依商家列出品項，原價、優惠價、小計一目了然，並算出總額。資料有保密需求（商家與金額），**只放 Sheet、要密碼才讀，不要寫進 repo 的靜態檔**。

- 分頁（`ensureSheet` 自動建立，欄位見 `Code.gs` 開頭清單）：`RenoItems`（一個品項一列的現況）、`RenoQuoteLog`（每次報價內容有變就多記一列，不覆蓋＝history；`vendor`／`name` 冗餘存一份，品項刪了紀錄仍看得懂）。
- 價格是**單價**，小計＝數量 × 單價；優惠價沒填 = 沒優惠（用原價）、原價沒填 = 只有成交價；價格可為負數（「整單折讓」這類品項）。統計一律**不含「備選」**。
- 匯入（`importRenoQuote`）依「商家＋品項名稱」比對：沒有就新增（第 1 輪）、價格／數量／單位／備註有變就更新現況並記下一輪、完全沒變略過（前端 `renoImportPlan` 先預覽，跟後端規則一致）。同一商家的名稱兩邊要寫一樣，不然會被當新品項。
- **總覽**（`renoCertainty`）：依品項狀態分「確定／還在變」——已簽約、已付款算確定，報價中算估算（備選不計）。大字是「預估總額」（報價總額 ~ 加上工程預留變動後的上限；`RENO_BUFFER` 15%，只加在類別「裝潢」的報價中品項）、已付、已確定未付、還在變（預估尚餘，區間）。已付款先沖確定的部分，多出來才沖估算。類別列帶狀態標籤：估算中（有報價中品項）、已確定、已結清（全確定且付清）；已結清的類別收成一行。原價總額、省下、各狀態合計仍收在「更多」。
- **商家小卡預設收合**：只顯示「商家名＋類別＋優惠後總額」（有付款紀錄就多一行已付／尚餘，沒有就顯示原價／省下），點標題列展開看類別、付款與品項（展開狀態只記在頁面記憶體，重新整理會收合；商家下拉選了單一商家時直接展開）。類別下拉與「刪除商家」在展開後的第一列。
- 狀態：報價中／已簽約／已付款／備選（`setRenoStatus`，網頁上逐項改；後端也收多個 id）；總覽有「已簽約＋已付款」、已付、待付。商家 2 家以上時列表上方有商家下拉選單（全部／單一商家；總覽仍是全部商家合計）。品項後的 ⓘ 看該品項每一輪報價與變動；刪品項連同它的紀錄一起刪，也可整家刪（`deleteRenoItem`／`deleteRenoVendor`）。
- **付款**：每家商家卡片上列付款紀錄（類型：定金／期款／尾款／其他，金額、日期可空、備註），按「＋ 付款」新增、✕ 刪除；分頁 `RenoPayments`（`ensureSheet`，`addRenoPayment`／`deleteRenoPayment`，刪商家時一併刪）。**尚餘＝該商家品項總額（不含備選）− 付款合計**，多付顯示為「多付」；總覽有全部商家的已付／尚餘（`renoPaySummary`）。付款也可以隨匯入 JSON 帶進來（選填 `payments` 陣列，`importRenoQuote` 第 6 個參數；單上寫了已付的訂金才放，同商家／類型／金額／日期不重複記，驗證不過整批不寫），平常補記就用網頁的「＋ 付款」；跟品項的「已簽約／已付款」狀態是各自獨立的兩件事（狀態是這個品項的進度，付款是實際付出去的錢）。
- **類別**（裝潢／家具／家電／其他，`RENO_CATEGORIES`，前後端各一份）是**商家層級**：存在分頁 `RenoVendors`（`vendor | category | updatedAt`，`ensureSheet`），沒有那一列＝裝潢，所以舊資料不用動。匯入 JSON 可帶選填的 `category`（只要第一次給，之後沒給就維持；`importRenoQuote` 的第 5 個參數），商家卡片名稱旁的下拉可隨時改（`setRenoCategory`）。總覽在有 2 種以上類別時，會多列每個類別的優惠價（原價）、已付、尚餘（`renoCategorySummary`）；列表上方多一個類別下拉，選了之後商家下拉只列該類別的商家。刪商家時一併刪類別那一列。
- **重複品項只顯示最新**：Sheet 若有同商家、同名（忽略空白、全形半形、大小寫）的重複列，前端 `renoDedupeItems` 合併成一個，以 `updatedAt` 最新那列為準（報價紀錄比品項列新時，價格以紀錄為準）；改狀態、刪除會連舊列一起處理。ⓘ 的版本列表（`renoVersions`）合併所有舊列的紀錄，依時間重新編號，最新標「（最新）」，舊版另外標示「最新版比這一輪多／少多少」。Sheet 裡的重複列本身不會被刪，要清可以手動刪舊的那列。
- 沒有網頁手動新增／編輯品項（修錯字或改價就重新匯入）。BACKEND 2026-10-21.5。

## 習慣的呈現與連續統計

- **習慣區塊不跟著行事曆選的日期走**：永遠是「今天」；卡片標題列的 ‹ › 可往前補打卡（最多 7 天，`HABIT_BACKFILL_DAYS`），補登時顯示「補登 M/D」、卡片加框並出現提示，按「今天」回來。未來日期前後端都擋（`toggleHabitLog` 丟「還沒到的日期不能打卡」，BACKEND 2026-10-19.1）。
- **習慣細節（ⓘ）**：編輯習慣的視窗有「細節」欄（選填，最多 2000 字，可換行，例如該做到什麼、步驟）；有填的習慣列上會出現 ⓘ，點了開彈窗顯示。細節存在獨立分頁 `HabitNotes`（`habitId | detail | updatedAt`，`ensureSheet` 自動建立，一個習慣一列，清空就刪列；刪習慣時一併刪），前端 `state.habitNotes`，`updateHabit` 多收 `detail`（BACKEND 2026-10-21.1）。
- 每日：左邊 checkbox；🔥 = 目前連續天數，點開看歷史最長、本月完成次數。
- 每週／每月：左邊圓形 `＋`（達標後變 `✓`，再按一次會先確認再歸零）；第二行是「本期圓點（做了幾次／目標幾次）」
  加「最近 6 期長條」（最右邊粗框是目前這一期，全滿 = 達標）；🔥 = 目前連續週數／月數，點 🔥 或長條展開詳情。
  整列不是點擊區，避免誤觸。
- 規則：這一期（今天／本週／本月）還沒達標**不算斷**，從上一期往回數；更早任何一期沒達標才斷。
  程式在 [app.js](app.js) 的 `computeStreak`（每日）與 `computePeriodStreak` / `computePeriodStats` / `getPeriodHistory`（週月）。
- **有特殊行為的習慣**（id 寫死在程式裡，要跟 Sheet 的 Habits 那一列一致）：每日運動挑戰（`CHALLENGE_HABIT_ID`，兩邊都有，抽卡／完成回傳、不能直接勾選）；練字（`PRACTICE_HABIT_ID`，列上多一個「字」連結到 cheng-lingo 字帖頁）；語言練習（`LANG_HABIT_ID`，多一個「語」連結到 cheng-lingo，打卡是手動的）；週活動（`BODY_HABIT_ID`，只在後端）：登記「新的一天」的體組成就自動幫這一週打卡（`addInBodyReading` → `markHabitProgress_`；同一天補填不重複計次，週目標大於 1 時累計到達標為止，不會歸零；仍可手動點）。
- 手機窄螢幕（≤480px）的版面規則在 [style.css](style.css) 最後面的 `@media`；首頁 header 有 `.multi` 才會換行，
  健康／帳單頁只有一個登出鈕，維持左右並排。

## API 傳輸與寫入規則

- **全部用 POST**：前端 `api()`（[shared.js](shared.js)）把 `{action, password, ...參數}` 轉成 JSON 字串放 body，
  `Content-Type: text/plain`（避免瀏覽器的 CORS 預檢，Apps Script 不處理 OPTIONS）；後端 `doPost`
  自己 `JSON.parse`。密碼與健康資料不會出現在網址／瀏覽器歷史。後端的 `doGet` 一律回「請改用 POST」，
  所以寫入不能用 GET 觸發。
- **後端寫入全域鎖**：`handleRequest` 對所有不是 `get` 開頭的 action 先取 `LockService` 腳本鎖（最多等 30 秒），
  整段「讀列號 → 寫入」序列化，不會因為列號位移寫錯列。⚠️ 這個鎖**不能重入**，action 函式裡面不要再自己
  `getScriptLock()`。
- **寫入只回傳異動的集合**：主頁面的寫入 action 用 `getData(["goals"])` 這種形式只回傳自己動到的資料，前端
  `applyData` 只覆蓋回傳裡有的欄位；登入時 `getData` 整包讀（清單 `shoppingList` 除外，開 📝 才載入）。
- **前端寫入排隊**：`api()` 對寫入（不是 `get` 開頭）一個接一個送，回應一定照操作順序到達，快速連點不會
  讓舊回應蓋掉新畫面。讀取不排隊。
- **文字寫入防公式**：任何帶使用者文字的寫入一律走 `appendRowSafe_` / `setTextSafe_`（`=`、`+`、`-`、`@` 開頭的
  字串會先把那格設成純文字），不要直接 `sheet.appendRow` / `range.setValue` 寫字串。
- **數字一律嚴格解析**：前端 `parseStrictNumber`；後端所有使用者輸入的數字（金額、帳單、血壓、次數、星期/日期、目標）
  都走 `numArg_`（底層 `parseNumStrict_`）：允許千分位 `1,000`，`abc`／`12abc` 直接回錯誤訊息，不會存成 0 或截斷。
  不要在 `Code.gs` 用 `parseFloat` / `parseInt` 解析輸入（回歸腳本會檢查）。
- **欄位型別（寫入前先驗證）**：後端每個寫入 action 都依欄位型別過一遍輸入，驗證不過就回錯誤訊息、不寫入。
  新增欄位時先決定它是哪一型，用對應的函式（`Code.gs`「欄位型別」那一段有同樣的對照）：

  | 型別 | 函式 | 用在哪些欄位 |
  |------|------|--------------|
  | 數字 | `numArg_` | 事件／帳單／已繳金額、血壓與脈搏（整數、有合理範圍）、體組成與驗血數值（`parseNumStrict_`，≥0 不設上限）、習慣目標次數（整數 1–31）、循環行程的星期（0–6）與日期（1–31） |
  | 文字 | `textArg_` | 待辦／事件／行程標題、習慣名稱、清單內容、備註、銀行名稱、驗血項目名稱與單位（必填與否、長度上限各自設定；另有公式防護） |
  | 日期 | `dateArg_` | 待辦與事件日期、血壓日期、帳單截止日、跳過日期、循環截止日（yyyy-MM-dd，會檢查真的存在，如 2/30 無效） |
  | 月份 | `monthArg_` | 帳單月份（yyyy-MM） |
  | 時間 | `timeArg_` | 事件與行程時間（HH:mm，可空白） |
  | 列舉 | `enumArg_` | owner、habit／循環行程的 frequency、血壓 period |
  | 布林 | `boolArg_` | workdaysOnly、hideFromCalendar |

  銀行名稱刻意只當必填文字、不限定清單（開新卡不用改後端）。
- **處理中的鎖跟著資料走**：寫入排隊時，前一筆回來會重畫整份清單；列的 `data-lock-key`（`goal:id`、`item:id`、
  `habit:id|週期`）讓還在處理中的那一筆重畫後仍被鎖住（`lockIfPending`），完成前用 `releasePending(li)` 釋放。
  新增會重畫清單的操作時，在 render 設 `li.dataset.lockKey` 並呼叫 `lockIfPending(li)`。待辦、清單、習慣、事件、循環行程、帳單、
  健康紀錄的刪除都已接上。
- **背景載入不能蓋掉新寫入**：健康頁各分頁的 state 有 `version`，寫入回應 +1；背景載入拿到結果時 version 變了就丟掉。
- 每個 API 的耗時會記在瀏覽器 console 的 `apiTimings`，覺得慢時先看這個再決定要不要加快取。

## 回歸檢查

改動登入、日期切換、匯入或寫入流程之後：

```bash
node scripts/regression-check.js
```

會檢查數字解析、跳脫、習慣連續天數、公式防護、驗血項目驗證、每一種習慣列都能渲染（刪了變數卻漏改用法會讓登入後整頁讀不出來，畫面顯示成「密碼錯誤」）、登記體組成自動幫週活動打卡的週期與計次（純邏輯，不連網路）。畫面流程要在瀏覽器手動
過一遍：

1. **登入**：輸入錯誤密碼 → 留在登入頁並顯示錯誤、不進畫面；正確密碼 → 進入；按登出 → 回到登入頁，
   重新登入前看不到上一個人的資料、沒有殘留彈窗。（健康頁、帳單頁、首頁都要試）
2. **日期切換**：首頁日曆點另一天、按「今天」→ 待辦、事件跟著換，**習慣不動**（永遠今天）；習慣卡的 ‹ 往前補登，› 不能超過今天，最多 7 天。
3. **匯入**：健康頁驗血、體組成各貼兩份不同的報告 → 第二份不會殘留第一份的數值；貼 `"1,000"` 變 1000；
   無效數字、重複項目會在訊息列出。
4. **寫入衝突**：兩個分頁／裝置同時快速新增、勾選、刪除 → 沒有重複列、沒有勾錯列；輸入以 `=1+1` 開頭的
   文字（待辦、清單、驗血其他項目名稱）→ Sheet 裡原樣顯示成文字，不是 2。

## 訓練（匹克球 8 週居家訓練，`training.html`）

- **頁面**：`training.html`（導覽「訓練」），五個分頁（今日、週曆、成果測試、身體、工具）：**今日**（‹ › 換日；每日評估 → 建議與原因 → 選擇照原計畫／降量／改做 E／休息 → 當天菜單含小圖，點小圖放大看完整圖解與要領 → 記錄結果）、**週曆**（8×7 格，每格是那天的菜單字母或「球」加結果記號 ✓ ↓ 恢 休 略 停 ✕，點格子進那天；居家完成率與打球分開算，依評估休息不算缺課）、**成果測試**（W1／W4／W8，空白＝沒測、不當 0；變化只在 W1 和之後某次都有值才顯示；記測量條件）。網址 `#day=yyyy-MM-dd`、`#week`、`#tests`、`#body`、`#tools` 直接開對應畫面。
- **一期 8 週內容固定**，要換內容就結束這一期、開新的一期（週曆最下面「結束這一期」）。同時只有一個進行中的計畫。
- **排程不預先存**：開始日＋每週固定（一 A、三 B、四 C、六 D、日 E）＋預設打球星期（建立時勾，預設二、五）即時算（`training-logic.js` 的 `trainingDay`，後端 `trainingDay_` 同一條規則、回歸檢查逐日比對）。**打球日可單日切換**：今日畫面「這天沒打球／這天有打球」，存在 `TrainingOverrides`（pickleOff／pickleOn；切回預設＝刪掉那一列）。取消的打球日＝空白日（不出現今日訓練、不算缺課，可選做 E 或 C）；加開的打球日跟居家菜單同一天時，菜單標「選做」。
- **每日評估**（`decideReadiness`）：STOP（任一警訊）＞ REST（足底 ≥ 5、非常累）＞ REDUCED（足底 3–4、有點累、睡不好或睡眠品質 ≤ 2、起床第一步比平常痛）＞ NORMAL；原因全部列出。睡眠從「今日健康」的 SleepLog 帶入；昨天的運動與最近血壓只顯示不觸發。起床比平常痛連續 3 天會提醒就醫。這是保守的負荷建議，不是醫療判斷。
- **降量**（`buildDayPlan`）：降量＝側向動作拿掉、2 輪改 1 輪、次數約減半（C／E 分段時間減半）；休息＝只留不用腳的坐姿協調（選做）；改做恢復＝E 菜單。原定菜單與調整後菜單都存快照（`plannedJson`／`adjustedJson`），調整不會改到原定。
- **存一天**（`saveTrainingDay`）：每天一列（同一天重送＝更新）。同時把居家訓練（A／B／D＝strength、C／E／恢復＝lowimpact，note「居家訓練 X」）和打球分鐘（note「訓練頁記錄」）寫進 `ExerciseLog`（每週回顧會算到）：每次存之前先刪掉這天**由訓練頁寫的**那幾列（`isTrainingExerciseRow_` 依 note 判斷），所以改成休息／略過、A 改 E、拿掉打球都不會殘留；在健康頁手動記的不受這一步影響（但同一天同類型仍是只留一筆，`writeExercise_` 的既有規則）。結果不是「略過」就幫「今日訓練」習慣打卡；改成略過會取消那天的打卡（`clearDailyHabitLog_`）。還沒到的日子不能記錄。
- **結果選項**：有居家菜單的日子是完成／降量完成／改做恢復／依評估休息／略過，同一天也有打球時多一項「只打球（居家沒做）」；**純打球日**是有打球（要填分鐘）／依評估休息（沒打）／沒打（略過）；評估是停止時只能記停止。打球取消的空白日只能「選做 E」或「休息」。換日期時表單會清空，不會把前一天的備註、RPE、疼痛帶過去。
- **首頁從別頁按「上一頁」回來**：瀏覽器可能直接拿快取的舊畫面，看不到剛在訓練頁／健康頁存的自動打卡；`app.js` 監聽 `pageshow`（`persisted`）時會重新讀一次資料。
- **首頁「今日訓練」習慣**（`TRAINING_HABIT_ID = "training"`，`training-logic.js` 與 `Code.gs` 各一份）：**要自己在 Sheet 的 Habits 分頁加一列**：`id` = `training`、名稱「今日訓練」、`frequency` = daily、`target` = 1。只在計畫裡有安排的日子出現（前端 `habitActiveOn`、後端桌布 `habitActiveToday_` 第 4 個參數），列上顯示當天菜單與週次（例如「今日訓練・A 下肢穩定（W2）」），不能直接勾（點勾選框或「練」帶去訓練頁那一天），存結果後自動打勾。沒加那一列就沒有習慣列，訓練頁照常可用。**連續天數跨期計算**：目前連續與歷史最長會連已結束的各期一起算（後端 `getData` 的 `trainingPast`，BACKEND 2026-12-24.1），兩期之間休息的日子不算斷；沒有另外存結束日，所以舊的一期只算到最後一筆紀錄，之後沒做的日子（提早結束、或期末最後幾天沒記）不算漏做。習慣列要不要出現仍只看進行中的那一期。
- **Sheet 分頁**（都 `ensureSheet`，欄位見 `Code.gs` 開頭；**只在寫入動作裡建立**，讀取路徑（`getData`、桌布、`getTraining`）用 `trainingRows_`，分頁還不存在就當沒資料）：`TrainingPrograms`、`TrainingOverrides`、`TrainingSessions`（評估、建議、選擇、菜單快照、結果；足底疼痛晨起／練前／練後各一欄，空白＝未記錄）、`TrainingTests`、`ReactionLog`（反應工具）、`ProgressionLog`（確認過的進階建議）。後端動作：`getTraining`（含近 45 天的睡眠、運動、血壓，以及 reactions／progressions）、`createTrainingProgram`、`endTrainingProgram`、`setTrainingPickle`、`saveTrainingDay`、`saveTrainingTests`、`setTrainingMove`（BACKEND 2026-12-01.1）、`addReactionLog`、`deleteReactionLog`、`confirmProgression`（BACKEND 2026-12-01.4）。成果測試：日期要在這一期期間內、同一次送出不能有重複項目；畫面上修改已測過的那週會沿用原本的測試日期，清空已存的值會先確認再刪；計畫還沒開始時預設 W1。
- **安排打球日**（今日分頁最上面，`pickleWeekDates`／`pickleWeekPlan` 在 `training-logic.js`，純函式、回歸檢查會測）：打球不固定在哪天時，不用綁預設星期——建立一期時打球星期預設留空，每週（週日會自動展開、預設看「下週」）勾 1–2 天、按「儲存這週打球日」，一天一天送 `setTrainingPickle`（不需要新後端、不用重新部署）。勾的是「有打球」，沒勾＝沒打；已過的日子不能在這裡改（單日仍可在今日分頁用「改成有／沒打球」）。勾選時即時提醒（只是建議、仍可存）：打球日剛好是 A／B／D 肌力日（打球當天會變選做，可「改到別天」）、一週超過 2 天。
- **逐步模式**（`training-player.js`，菜單卡上「▶ 開始逐步模式」）：全螢幕一次一個動作，上面是完整圖解，下面是大字計時。步驟由 `buildPlayerSteps` 產生（各步秒數加總＝菜單時間，回歸檢查比對）：每站 90 秒，時間型分左右＝右 n 秒、換邊 5 秒、左 n 秒、剩下休息；次數型整站一段，按「做完了」剩下的時間變休息；C／E 分段依練／休秒數交替。暫停／繼續、⏮ 上一個、⏭ 跳過、結束；最後 3 秒短嗶、換階段長嗶（聲音開關記在 localStorage `trainingSound`）。計時用時間戳算，離開畫面再回來仍正確；鎖屏不會響、iPhone 沒有震動（已知限制，不特別處理）。每個主訓練動作可以按「穩／普通／不穩」，做完有總結可補改，「帶回去記錄」只會把實際分鐘與穩不穩填進表單（還沒存：畫面會提示要再按「存下這天」，按了才會記錄並幫首頁的今日訓練打勾），存下這天時寫進 `actualJson`（`{ startedAt, endedAt, activeSec, items: { 動作id: { quality, skipped } } }`；`summarizeActual` 顯示成「穩 3・不穩 1・跳過 A4」）。
- **居家菜單改期／取消**（今日畫面「改到別天」「取消這次」「恢復」）：存在 `TrainingOverrides`（action `move`：date＝原本的日子、newDate＝新日子；`cancel`），後端 `setTrainingMove`。只能改到今天以後、這一期內、那天沒有居家菜單的日子（`moveCandidates`，通常是打球日）；已經有紀錄的日子不能改或取消（「略過」不算：沒做的那次可以改到別天或取消）；也不能改到已經有紀錄的日子；有別的菜單改進來的日子不能恢復。改過來的菜單不算「選做」；取消的那次不算缺課（不在完成率分母），週曆顯示「→」或「取消」。
- **計畫儀表板**（週曆分頁，在週曆下面；`training-stats.js`，統計函式是純函式、回歸檢查會測）：① 八週 RPE：每週計畫上限（`TRAINING_PHASES[].rpeCap`）畫成階梯線，實際 RPE 畫成點（居家＝圓、打球＝菱形；肌力日 A／B／D 超過當週上限的居家點外面多一圈，並在圖下用文字寫「有 N 次超過」）；② 每週分鐘：堆疊長條，居家（只算完成／降量完成／改做恢復）與打球（斜線）分開、沒有紀錄的週標「—」；③ 足底疼痛趨勢：晨起（圓、實線）／練前（方、虛線）／練後（三角、點線），空白＝未記錄、畫成斷點、不當 0，3 與 5 兩條虛線是每日評估的降量與休息門檻；④ 菜單時間分布：各套菜單與標準週（A–E 各一次、原定菜單）依各站秒數 × 動作類別（`EXERCISES[].category`）算出來，列出類別名稱與分鐘（**不顯示** 35/25/20/15/5 那組設計權重，沒有出處）。
- **成果測試比較圖**（成果測試分頁，表格下面）：每個項目一張小圖，W1／W4／W8 並排、單腳站左右各一組；沒測的週不畫柱、標「—」，變化只在 W1 和之後最近一次都有值時才算（缺值不算進步）；各週「測量條件」（鞋子、椅高、球種、單腳站支撐，依測試項目只比有關的欄位）不同就標「⚠ 測量條件不同，變化僅供參考」，有的週沒記就標「有幾週沒記…」。
- **身體分頁**（`#body`，讀 `getInBodyData`，只取有分段數值的紀錄，可選日期）：人形分區 SVG（手、軀幹、腿五區，標出肌肉量與儀器參考值；正面圖，畫面左側＝被量者的右側）、左右肌肉量比較（手、腿各用自己的比例尺，文字寫出差多少）、分區相對參考值長條（虛線 100＝儀器基準）、分區脂肪長條＋環形（五區沒填滿就不畫環）。**固定顯示三條注意事項**：儀器參考值不等於肌肉占體重的百分比；分區脂肪加總不等於正式全身脂肪量；肌肉量不能代表肌力，也不是醫療判斷。沒有分段資料時顯示說明與怎麼補。分區脂肪的單位依儀器（程式假設五區同一單位才畫比例環）。
- 圖表只用 SVG、顏色吃 `style.css` 的主題變數（日夜都可讀）；狀態不只靠顏色：序列用不同形狀／線型、長條與測試圖的數字直接標在圖上（RPE 與疼痛的點太密，數字放在點的提示裡，圖下另有文字摘要）、圖下有文字說明。畫面窄時 viewBox 用 400 寬（字才不會縮到看不清）。
- **反應工具**（`#tools`「工具」分頁，`training-tools.js` 畫面與計時、統計與指令排程在 `training-stats.js`、後端 `addReactionLog`／`deleteReactionLog`、Sheet `ReactionLog`，BACKEND 2026-12-01.4）：三個工具都只是「螢幕點擊」與「自己數的次數」，**不是測得的肢體反應時間**。① **簡單反應測試**：點一下開始 → 等 1.5–4 秒（隨機）→ 畫面變色、文字變「現在點！」才點；變色前點算「提前點擊」，不計成績、只記次數；一組 10 次有效，算平均、最快、中位數（`reactionStats`，後端 `reactionStatsFromTimes_` 重算一次、不信前端；回歸檢查比對兩邊與邊界）；存了之後畫歷史趨勢（平均＝圓實線、最快＝方虛線，最近 12 組）；畫面固定寫「螢幕點擊反應時間，含裝置延遲，不等於球場反應能力」。② **四方向選擇反應**：左上／右上／左下／右下隨機出現（不會連續同一個位置），難度入門 2.5–4 秒、進階 1.5–2.5 秒、快速 0.9–1.6 秒（`REACTION_CHOICE_LEVELS`，後端 `REACTION_CHOICE_MODES` 要一致），每回合 30 秒，倒數 3 秒後開始，記指令數；結束後自己輸入成功與失誤（可以都留空＝沒數，不是 0；成功加失誤不能超過指令數）。③ **拋接計數器**（C1～C4）：選動作與 30／60 秒，倒數 3 秒，「成功」「失誤」兩顆大按鈕（可復原上一次、提早結束），結束後可修正再存次數。計時都用時間戳（`performance.now`／事件 `timeStamp`）算；離開工具分頁或切到背景會中斷這一次（不計）。**不用碰手機的用法**：今天的菜單上 C1～C5 每個動作都有按鈕直接開對應工具（網址 `#tools=choice`、`#tools=catch-C1`，工具頁有「‹ 回今天的菜單」）；聲音開著（工具頁與逐步模式共用同一個開關，`localStorage` `trainingSound`）時，四方向工具用語音念方向（`trSpeak`，`speechSynthesis` zh-TW）、準備時間可選 3／5／10／15 秒，結束念「時間到」；結束後只要填「失誤數」（成功＝指令數－失誤，自動算）或按「全部做到，直接存」。逐步模式遇到 C5（預設開）與 C4（預設關，有搭檔就用搭檔放球）會在做的那段時間自動隨機念方向（入門速度，`VOICE_DIR`／`setupCue`），畫面也大字顯示。練的時候用 Screen Wake Lock 讓螢幕不暗（不支援就略過）；拋接計數也會語音報開始與時間到，並可選每 5／10／15 秒語音報剩餘時間（預設 10 秒），可以不按、做完再填。已知限制：iPhone 沒有震動、鎖屏不會響、靜音開關可能擋掉 WebAudio 嗶聲（語音通常仍會念），不特別處理。歷史列表每筆可刪除。
- **進階建議**（週曆分頁，儀表板下面，每週一個可展開區塊；`training-progress.js` 的 `suggestProgression`，純函式、回歸檢查有邊界）：每個菜單（A–E）與每個有逐步模式紀錄的動作給出 `Progress`（可以進階）／`Maintain`（維持）／`Regress`（先降階）／`Recovery`（多留恢復）／`Rest`（先休息）其中一種並附原因。規則：**完成率高不能單獨觸發進階**——要同時居家完成率 ≥ 80%（「完成」÷（該做的 − 依評估休息／停止））、該動作最近 2 次逐步模式（含上週）都是「穩」、RPE 沒超過當週上限（只看 A／B／D）、足底疼痛（晨起／練前／練後）都 < 3、起床第一步沒有比平常痛、隔天恢復沒問題、不是第 1 週、W4 週要先有 W4 測試且 W4 沒有 2 項以上比 W1 低；**整週最多一個動作 Progress**（一次只調一個變因），change 只取該動作 `progression` 文字的第一步；有動作連兩次不穩 → 該動作與所屬菜單 Regress、整週不進階；疼痛 ≥ 5 或有警訊／停止 → Rest；隔天恢復差 ≥ 2 次或晨起連 3 天比平常痛 → Recovery；**W8 一律降量：沒有更保守的 Rest／Recovery 時給 Regress（Rest、Recovery 比降階更保守，所以優先）**；這週居家完成記錄少於 2 次＝資料不足，不進階（某動作最近 2 次都「不穩」仍會建議降階，偏安全）；這週完全沒記足底疼痛、或肌力日完全沒記 RPE，也不進階（沒記錄不能當成符合條件）；「略過」那天記的疼痛與晨起變化照樣算。某動作之前確認過 Progress，要在確認之後的週再穩定 2 次才會再建議。**只是建議**：使用者按「確認」（單項或「確認這週全部」）才寫進 `ProgressionLog`（`confirmProgression`，同一期同一週同一對象重送＝更新；可以「改確認為現在的建議」）；這一期菜單內容固定，確認**不會**自動改劑量，只在之後的菜單卡上提示（例如「上週確認：A1 可以進階（先把下降拉到 4 秒）」，Maintain 不提示）。不是醫療建議。
- **開下一期**：週曆最下面「結束這一期」之後，頁面回到建立計畫的表單，標題變成「開下一期」，顯示上一期的日期與居家完成數；打球星期預設不勾（每週用「安排打球日」決定），開始日預設：固定菜單是之後的第一個週一，新制是這週一（那天之後已有紀錄就是下一個週一）（要在所有舊紀錄的最後一天之後，後端 `createTrainingProgram` 也會擋）；新的一期用同一份動作庫與菜單，名稱帶期數（「匹克球 8 週（第 2 期）」）；舊紀錄全部留在 Sheet，用「以前的紀錄」唯讀打開。做過一期之後，表單預設是「自選大項」（新制），也可以切回「8 週固定菜單」；後端版本太舊時不能開始新制。
- **以前的紀錄**（唯讀）：週曆分頁最下面、或沒有進行中的計畫時的表單下面，列出已結束的計畫；點了用原本的畫面打開（`tr.viewId`），上方有提示列與「回到現在」。寫入按鈕全部隱藏（`.tr-readonly`），而且這一頁的寫入一律走 `trWrite`，檢視中會直接擋下。換到新制後，用網址打開舊計畫的日子會出現連結。

- **新制：自選大項＋抽動作**（預計 2027-02-01 換制，第一期照舊）：
  - **畫面**（[training-flex.js](training-flex.js)；評估、菜單、記錄卡片跟第一期共用 `training.js`，用 `day.flex` 分流）：**今日**＝選大項、可加打球 → 身體狀況（新制多一個「肩頸不舒服」）→ 選正常／減量／增量（不能增量會列原因；建議「休息」時只給減量與休息）→ 抽動作（可「換一個」；方案、大項、疼痛或肩頸變了要重抽，`flexDrawFits`）→ 逐步模式或自己勾穩／普通／不穩／沒做 → 存下這天。**週曆**＝排一週（這週／下週，一次儲存；週日預設下週；提醒不擋）、每週紀錄、以前的紀錄。沒有「工具」分頁。
  - **每週統計**（週曆分頁「最近 8 週」，`flexStatsWindow`／`flexStatRows` 在 `training-stats.js`）：不看完成率，列每週居家次數（目標 4 次）、各大項、打球、足底最高分（沒記寫「沒記」，不當 0），下面是 RPE、分鐘、足底疼痛圖（跟第一期共用圖表函式）。RPE 上限跟著大項走，超過的點加外圈。
  - **成果測試**（每 4 週一次：W1、W5、W9…，`FLEX_TESTS`、`trainingTestSeries`）：椅子起立、單腳站、牆壁接球、側向煞停，加上 30 秒跨身低接（踏步版）；雙球換手停測，舊數字留在圖上。跨期依日期排成一條，**基準＝這份計畫之前最後一次測到的值**（第一期 W8），之前沒測過的項目用第一次。圖上任何幾次測量條件不同都會標示。測試週還沒記時，今日分頁會提醒。
  - **換主項**（成果測試分頁「固定主項」，存 `TrainingMains`）：下肢、動力、追球、核心各 2 個，以 4 週為一段，沒改就沿用；列出最近 4 週做了幾次、穩／普通／不穩各幾次（`flexExerciseRecord`）。已經抽好的那天不受影響；選了沒存就跨到新的 4 週，會要求重選。
  - **進階建議**（`suggestFlexProgression`，`training-progress.js`；每週一個區塊，列最近 8 週）：不看完成率。動作要進階，必須最近 28 天內最近 2 次都「穩」，而且那 2 次都不是減量或簡單版、有記 RPE 且沒超過大項上限、有記足底疼痛且 < 3、隔天沒有恢復不好的紀錄（隔天沒記不擋，但會提醒自己確認）；做了沒勾穩不穩也算一次，不能跳過去用更早的「穩」；整週也要符合：不是測試週、居家至少 2 次、RPE 沒超標、足底有記且 < 3、起床沒有較痛、每項最近一次測試沒有 2 項以上比前一次低（漏測不會解除）、沒有動作要先降階。整週最多一個動作進階，主項優先；確認後要重新累積 2 次。警訊或疼痛 ≥ 5 → 先休息；隔天恢復不好 2 次以上或起床連 3 天較痛 → 多留恢復。確認過的進階／降階，之後抽到那個動作會提醒（之後再確認「維持」也照樣提醒）。
  - **已有紀錄的日子**：做完的紀錄，菜單與方案固定，可以改數字與穩不穩（增量紀錄也能補正疼痛分數）；記錯了可以把結果改成略過／休息／只打球，但會先確認，因為實際分鐘與逐項結果會清掉；記成休息／停止後又想練，可以在「修改紀錄」抽動作（後端不收重抽，所以先留在這台，存紀錄時一起存進 `plannedJson`）。做的菜單存 `plannedJson`，`adjustedJson` 留空。
  - **怎麼分辨**：計畫的 `libraryVersion` 以 `flex-` 開頭就走新規則（`isFlexProgram`／`isFlexProgram_`），一次開 52 週。`trainingDay(program, overrides, ds, picks)` 新舊共用，新制看 `TrainingPicks` 那天選的大項與 `pickleOn`；沒選也沒打球＝沒安排，不出現在首頁、不斷連續。每 4 週一段（`block`），每段第一週是測試週（`testWeek`）。
  - **大項**：`LEG` 下肢穩定、`POWER` 動力與上肢、`CHASE` 追球與腳步、`CORE` 核心、`CARDIO` 在家有氧、`STRETCH` 伸展恢復；打球另外記。每項的抽選池、預設主項、做法、RPE 上限在 `training-library.js` 的 `TRAINING_FLEX_MENU`。
  - **抽選**（[training-draw.js](training-draw.js)，純函式、亂數可指定）：先放 2 個主項，其餘依權重抽（上次不穩 3 倍、超過 14 天或沒做過 2 倍、上次同大項做過減半）；正常 5 個、減量 4 個、增量 6 個。高足部負荷的上限：下肢 3 個、有氧 2 個、核心 1 個，追球至少 2 個不是高負荷；換主項超過上限會擋（`flexMainsProblem`）。抽完會把高足部負荷跟其他動作穿插（`flexOrder`），所以主項不一定排最前面。核心用手撐住身體的動作（`support`）最多 2 個；側向下肢最多 2 個、追球最多 3 個；減量不抽側向、高足部負荷最多 1 個。本來的動作不夠才用 `fillers` 補。足底疼痛 ≥ 3：不抽站姿與坐姿提踵、側腹提膝、慢速登山跑，有氧整段改坐姿踏步出拳（暖身、緩和也坐著）。**肩頸不舒服**：不抽標了 `neck` 的動作（撐地、推拉、抱頭、舉手）、暖身不繞肩、死蟲式只動腳；有氧動作不夠，改成正常 4 個、減量 3 個，足底也不適時改坐姿交替踏步。這個勾選存在抽到的動作裡，紀錄則寫進 `reasons`（沒有自己的欄位）。有氧與伸展沒有主項。
  - **增量**（`canIncrease`）**目前整個關著**（`FLEX_RULES.increaseOn`，Dean 確認可以負荷的強度後才改成 true）。打開後要全部符合：評估正常、沒有肩頸不舒服、足底疼痛有填且 < 3、不是測試週、昨天沒練下肢或追球、昨天打球沒到 90 分鐘或 RPE 7、昨天排了下肢、追球或打球的話有記錄（沒記不知道負荷；其他大項沒記不影響）、最近 7 天沒增量過。只多一個動作。門檻是自己估的，集中在 `FLEX_RULES`。後端 `saveTrainingDay` 再擋一次底線：測試週、足底疼痛沒填或 ≥ 3 不能存成增量。
  - **存檔**：`setTrainingPicks`（一次最多 14 天，每天都要帶齊大項與打球，全部驗證過才寫；已記錄的不能改大項，記「略過」的不算、可以改也可以重抽，跟第一期改期一樣；過去的只能補登 7 天內原本沒排的）、`saveTrainingDraw`（抽到的動作，換裝置也一樣；有紀錄就不能重抽；後端只檢查格式，前端讀到不認得的動作會略過）、`setTrainingMains`（某 4 週某大項的 2 個主項，沒設定就沿用上一段）。`saveTrainingDay`、`saveTrainingTests`（多 `crossCatch` 跨身低接）、`confirmProgression` 新舊共用。追球、有氧、伸展寫進 `ExerciseLog` 算 `lowimpact`，其他算 `strength`。
- **通用內容**在 [training-library.js](training-library.js)：動作庫 `EXERCISES`（中英名稱、類別、劑量、節奏、要領、常見錯誤、安全、球場用途、降階／進階、替代動作、`footLoad` 足部負荷、`lateral` 側向）、菜單 `WORKOUT_TEMPLATES`（A–E，每套原定 20 分鐘）、每週固定 `TRAINING_WEEKDAY_TEMPLATE`（一 A、三 B、四 C、六 D、日 E；打球日由計畫設定）、8 週主題 `TRAINING_PHASES`（RPE 上限）、成果測試 `PERFORMANCE_TESTS`。改了內容要更新 `TRAINING_LIBRARY_VERSION`。**只放通用內容**：開始日、紀錄、評估、測試等個人資料一律只在 Sheet。
- **動作庫的長期做法（會越加越多）**：動作庫、菜單、圖解全部放在 repo 裡（[training-library.js](training-library.js) 的 `EXERCISES`、[training-svg.js](training-svg.js) 的 `TRAINING_SVG`），**沒有圖片檔**，圖都是程式畫的原創 SVG；所以加動作＝改這兩個檔，commit 進 repo 就有版本紀錄。repo 是公開的：動作庫只放通用內容，個人資料（紀錄、評估、測試）一律只放 Sheet。
  - **每一期開始前的流程**：① 跟 AI（Claude 或其他 AI 都行）聊這一期想練什麼、器材、身體狀況、上一期的紀錄與測試；② 請 AI 先從現有動作庫挑，不夠才提議新動作；③ 新動作請 AI 照下面的欄位約定產出（連同圖解），Dean 看過再收進 repo；④ 挑好的動作排成這一期的菜單（每套 20 分鐘、`footLoad`／`lateral` 標好才會被每日評估自動降量）；⑤ 更新 `TRAINING_LIBRARY_VERSION` 後開新一期（舊紀錄存的是當時的菜單快照，不受影響）。
  - **新動作的欄位約定**（`EXERCISES` 一筆）：`id`（英文大寫字母＋數字，同一類用同一個前綴；暖身／緩和 `W_`／`CD_`）、中英文名稱、`category`（`TRAINING_CATEGORIES` 其一）、`muscles`、`equipment`（`TRAINING_EQUIPMENT` 的 key，新器材要先補進去）、`mode`／`dose`、`tempo`、`cues`、`mistakes`、`safety`、`pickleball`（球場用途）、**`footLoad`**（none／low／high，**有跳、單腳承重、移動跨步一律 high**）、側向動作加 `lateral: true`、要撐地／推拉／抱頭／舉手加 `neck: true`（用手撐住身體再加 `support: true`）、出力的動作要提醒不憋氣、有降階／進階／替代的補上 `regression`／`progression`／`alternatives`。要領與安全用自己的話寫，**不抄影片或文章原文**；來源（網路影片、網紅）的說法沒經過驗證時，劑量與效果宣稱不採用，只取動作本身。
  - **圖解**：每個動作要有 `TRAINING_SVG` 一筆（或用 `illustration` 共用別的圖）；兩格圖「左起始、右做到底」寫法一致，動態版才會變形（見下一條）。回歸檢查會擋：缺欄位、缺圖、引用不存在的動作、每套菜單不是 20 分鐘。
  - **新制的動作**（編號 L 下肢、P 動力與上肢、T 追球與腳步、K 核心、R 在家有氧、S 伸展，共 32 個）：給 2027-02 起的「自選大項＋抽動作」用，第一期菜單沒有引用，換制前畫面上看不到。一律是不跳的版本，**進階步驟也不能寫跳躍版**（App 會把它當建議顯示，回歸檢查會擋）；追球（T）是自己放球，不宣稱練到比賽反應。
  - **規模變大之後**：目前約 60 個動作、一個檔案夠用。超過約 100 個、或 `training-svg.js` 難以維護時，再依類別拆檔（`training-library-lower.js` 之類），拆檔要同步 HTML 的 script 與 `scripts/regression-check.js` 的 `loadFrontend` 清單；不要提早拆。動作要「下架」時不要刪（舊紀錄的快照可能還在引用），改標 `retired: true` 並從菜單拿掉（程式目前還沒有這個欄位，第一次要下架時再加，並讓動作選單略過它）。
- **示範影片**（`training-library.js` 的 `EXERCISE_VIDEOS`）：圖解是練的時候瞄一眼用，影片是第一次學的時候看。放大畫面與逐步模式（按鈕下方）有「▶ 看示範影片」，另開 YouTube，不嵌入；逐步模式點下去當場暫停計時（不能延後，開 YouTube 時頁面可能馬上被凍結）。影片只看動作，次數與時間照菜單；跟我們做法不同的寫在 `note`，要從中間看的用 `start`（秒）。足踝活動、輕度轉髖、坐姿交替踏步共用別的動作的影片（`EXERCISE_VIDEO_SAME`），E5 列出 C1～C3 三支。加影片前要看過畫面、確認動作一致且沒有多出跳躍或衝刺，找不到就不放（目前 C4、C5、D3、CD_EASY、R2、R6、T1～T6 沒有）。影片下架就換一支；真的找不到而刪掉時，回歸檢查的「沒有影片」名單要一起改。
- **動作圖解**在 [training-svg.js](training-svg.js)：原創 SVG，不引用外部圖片，顏色吃主題變數（日夜都可讀）。畫法約定：腿藍、手臂金、軀幹灰、深色外框＋關節圓點；遠側手腳淡色；紅色＝主要用力部位；金色數字＝姿勢重點（對應圖下說明）；金色虛線＝對齊參考線。`trainingSvg(key)` 是完整版（標題、數字、說明；放大與逐步模式用），`trainingSvg(key, { compact: true })` 是小圖（只留人形、紅色部位、箭頭，高 200；列表辨認用）；沒畫的回傳 `null`。**動態版** `trainingSvgAnim(key)`：把「左＝起始、右＝做到底」兩格疊成一格，用 SMIL 讓每段肢體與器材從起始慢慢移到做到底再回來（6 秒一圈：起始停→移動→到底停→回來）；兩格元素順序一致的逐元素變形（`morph`），不一致的退回兩格淡入淡出（`fade`），單格的圖（A3、C 系列、E6）靠 `TRAINING_SVG_POSE2[key]` 補「另一個姿勢」（同座標系、元素順序要和原圖一樣）再變形；兩格但不是「左變右」的圖（E2 前後擺＋畫圈、E3 坐姿＋腳踝特寫）再加 `TRAINING_SVG_POSE1[key]` 指定動態版的起始姿勢（放大畫面的標題也就只寫「對照圖」，不寫「起始 → 做到底」）；肢體大幅轉動、直線變形會縮成一點的（E1 手臂翻書）用 `TRAINING_SVG_VIA[key]` 補中途姿勢；從上往下看（E1，直向畫、有墊子和枕頭，橫著畫會像跪趴）與特寫（E3）不畫地面線（`TSVG_ANIM_NO_GROUND`）；概念圖（`chain`）沒有動態版（回傳 `null`）。暖身／緩和也有圖：慢速踏步與呼吸（`CD_EASY`）畫吸氣鼓肚、吐氣放掉；足踝活動、輕度轉髖用 `illustration` 共用 E3、B2_ALT；原地踏步、徒手髖鉸鏈、肩繞圈、呼吸是新畫的。引導線、箭頭、虛線軌跡不做配對變形，只在對應姿勢淡入淡出。新增圖解時兩格要用同一份寫法、元素順序一致，才會是順的變形；箭頭放 `tsvgArrow`、紅色部位走 `target`（會在到底時淡入）。動作彈窗最上方是動態圖（播放／暫停、拖動時間軸停在任一格、放大 1×／2×／3× 並用手指拖曳，放大時先對準紅色部位；系統設定「減少動態」時停在到底姿勢），下面仍是原本的對照圖；逐步模式的圖也是動態版。動作的圖解 key 用 `exerciseArtKey(e)`（預設＝動作 id）。每個動作（含暖身、緩和）都有圖。
- 回歸檢查：每套菜單＝20 分鐘、菜單引用的動作都存在、動作欄位齊全、需要固定點的動作都有替代、圖解都畫得出來且沒有外部圖片。

## 未來可以加的東西

需要先做決定才能動工的：

- Google 行事曆第二階段（唯讀讀取 Google 行事曆顯示在 App、公司忙碌／空閒衝突提示）——見上面「同步到 Google 行事曆」

## 時間輸入（24 小時制）

`<input type="time">` 的顯示格式跟著瀏覽器／系統（常是上午／下午 12 小時制），網頁沒辦法強制，所以 `shared.js` 的 `initTimeSelects()` 把頁面上
所有 `type="time"` 換成「時」「分」兩個下拉（00–23、每 5 分鐘），一律 24 小時制；換掉後同 id 的元素仍有 `.value`（`"HH:mm"` 或 `""`），
其他程式照舊用 `.value` 讀寫。舊資料的分鐘不是 5 的倍數（08:32、23:59）時，設定 `.value` 會臨時補一個該分鐘的選項（`data-extra`，下次設值時移除），不然讀回會變空字串、編輯事件只改標題就存成全天事件。新增含時間的輸入欄位時，直接寫 `<input type="time">`，頁面載入時會自動換成這個。
