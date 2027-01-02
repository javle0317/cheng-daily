/**
 * Daily Hub 後端，貼到 Google Sheet 綁定的 Apps Script 專案。部署與觸發器設定見 README.md。
 *
 * Script Properties（值不寫進 repo）：
 *   PASSWORD         網頁前端的密碼
 *   WALLPAPER_TOKEN  桌布頁專用的唯讀 token，只能呼叫 getWallpaperData
 *   DISCORD_WEBHOOK_URL  每日行程通知要發到的 Discord 頻道 Webhook（沒設就走 LINE）
 *   BOT_KEY          Discord Bot（discord-worker/）專用的密鑰，只能呼叫 dispatchBot_ 裡的動作；不是 Discord 的 Bot Token
 *   VISION_KEY       Google Cloud Vision 的 API 金鑰，Discord /體組成、/帳單 辨識圖片用（沒設就不能用這兩個指令）
 *   LINE_TOKEN       LINE Messaging API 的 channel access token（Discord 沒設或發送失敗時用）
 *   LINE_MY_ID / LINE_WIFE_ID  兩人的 LINE 使用者 ID
 *   CHALLENGE_URL / CHALLENGE_PLAYER / CHALLENGE_PIN  每日運動挑戰站的網址、玩家名稱、密碼
 *   CALENDAR_ID      同步用的 Google 行事曆 id（沒設就不同步）
 *   （CAL_DIRTY / CAL_LAST_SYNC / CAL_LAST_ERROR 由同步程式自己寫）
 *
 * Sheet 分頁與欄位（標 * 的由 ensureSheet 自動建立；新分頁要登記在這裡，欄位說明見 README）：
 *   Goals: id | date | text | done | createdAt
 *   Events: id | date | owner | time | title | notes | createdAt | amount | hideFromCalendar | endTime
 *     owner 是 me／wife／shared 或寵物名字；hideFromCalendar＝TRUE 只記帳，不進行事曆與每日通知
 *   Habits: id | name | frequency | workdaysOnly | target | createdAt | skipOnTrip
 *     frequency 是 daily／weekly／monthly；skipOnTrip 空白＝FALSE
 *   HabitNotes*: habitId | detail | updatedAt
 *   HabitPaused*: habitId | pausedAt（有這一列＝暫停中）
 *   HabitLog: id | habitId | periodKey | count | createdAt | exercise | synced
 *     periodKey 是當天／該週週一／該月（規則見 app.js 的 getPeriodKey）；exercise、synced 只有運動挑戰用
 *   RecurringEvents: id | owner | title | time | notes | frequency | dayOfWeek | dayOfMonth | createdAt | endDate | endTime
 *     只存規則，哪天出現由前後端即時算（app.js 的 matchesRecurringRule）；endDate 含當天，空白＝無限期
 *   RecurringExceptions: id | recurringId | date | createdAt
 *   Trips*: id | owner | title | date | endDate | notes | createdAt（endDate 含當天，單日填同一天）
 *   ShoppingList: id | item | done | createdAt | category（shopping／idea，空白＝shopping）
 *   BloodPressure: id | date | period | systolic | diastolic | pulse | createdAt | note
 *   InBody: id | date | weight | height | bmi | bodyFat | fatMass | skeletalMuscle | muscleMass |
 *     bodyWater | protein | bmr | visceralFat | bodyAge | whr | createdAt
 *     選填的四肢分段 15 欄（手動補在表頭最後面，有填分段才檢查）：
 *     muscleArmL | muscleArmR | muscleTrunk | muscleLegL | muscleLegR |
 *     refArmL | refArmR | refTrunk | refLegL | refLegR |
 *     fatArmL | fatArmR | fatTrunk | fatLegL | fatLegR
 *   LabResults: id | date | glucose | hba1c | cholesterol | ldl | hdl | triglyceride | ast | alt |
 *     creatinine | egfr | uricAcid | tsh | ck | bun | sodium | potassium | createdAt
 *   LabExtra: id | date | name | value | unit | refLow | refHigh | createdAt（LabResults 沒列的驗血項目）
 *   CreditCardBills: id | bank | billingMonth | date | fullAmount | lowestAmount | paidAmount | createdAt
 *   UtilityBills*: id | type | billingMonth | months | amount | note | createdAt | usage
 *     type 是 water／electric／gas；同 type＋billingMonth 只有一筆；amount 與 usage 至少一個
 *   Recipes*: id | name | tags | ingredients | steps | notes | rating | cookCount | lastCookedAt | createdAt（rating 0＝未評分）
 *   Places*: id | name | country | city | area | tags | source | note | dishes | mapUrl | status | rating | visitedAt | review | createdAt
 *     status 是 want／visited
 *   RenoItems*: id | vendor | name | qty | unit | listPrice | dealPrice | status | note | createdAt | updatedAt
 *     價格是單價；status 是 quoted／signed／paid／dropped
 *   RenoQuoteLog*: id | itemId | vendor | name | round | date | qty | unit | listPrice | dealPrice | note | createdAt（只新增不覆蓋）
 *   RenoPayments*: id | vendor | kind | amount | date | note | createdAt（kind 是 deposit／installment／final／other）
 *   RenoVendors*: vendor | category | updatedAt（沒有那一列＝裝潢）
 *   SleepLog*: id | date | bedtime | sleepTime | wakeTime | hours | quality | energy | cpap | nap | note | createdAt
 *     一天一列，date＝起床那天；hours 由後端算
 *   MealLog*: id | date | meal | desc | protein | kcal | eatOut | sugarDrink | note | complete | createdAt
 *     meal 是 breakfast／lunch／dinner／snack；protein、kcal 空白＝未估計；complete＝這天的餐都記完了（同一天同值）
 *   ExerciseLog*: id | date | type | minutes | rpe | kcal | note | createdAt
 *     type 是 pickleball／lowimpact／strength／walk／other；同一天同 type 一列
 *   WeekReview*: id | weekStart | note | createdAt（weekStart 是該週週一，一週一列）
 *   TrainingPrograms*: id | name | libraryVersion | startDate | weeks | pickleDays | status | note | createdAt
 *     pickleDays 如「2,5」（0＝日）；status 是 active／completed／archived，同時只有一個 active
 *   TrainingOverrides*: id | programId | date | action | newDate | reason | createdAt
 *     action 是 pickleOff／pickleOn／move／cancel
 *   TrainingPicks*: id | programId | date | category | planJson | createdAt | updatedAt
 *     新制（libraryVersion 以 flex- 開頭的計畫）每天選的居家大項，一天一列；planJson 是抽到的動作，還沒抽就空白
 *   TrainingMains*: id | programId | block | category | exerciseIds | createdAt
 *     新制每 4 週（block）每個大項的 2 個主項，如「A1,D3」；沒有列就沿用上一段或前端的預設
 *   TrainingSessions*: id | programId | date | kind | templateId | libraryVersion | painMorning | morningChange | painBefore | painAfter |
 *     fatigue | poorSleep | warnings | suggestion | reasons | choice | plannedJson | adjustedJson | actualJson | status |
 *     minutes | rpe | pickleJson | note | createdAt | updatedAt
 *     一天一列；疼痛空白＝未記錄；status 是 completed／reduced／recovery／rest／skipped／stopped／pickleball
 *   TrainingTests*: id | programId | weekIndex | date | testKey | side | value | unit | conditionsJson | note | createdAt
 *   ReactionLog*: id | date | tool | mode | durationSec | commands | success | miss | statsJson | createdAt
 *     tool 是 simple／choice／catch；success、miss 空白＝沒填
 *   ProgressionLog*: id | programId | weekIndex | scope | targetId | state | reasons | confirmedAt | createdAt
 *     scope 是 template／exercise；state 是 Progress／Maintain／Regress／Recovery／Rest
 *   PetLog*: id | pet | type | date | title | amount | note | sourceEventId | createdAt | finishedAt
 *     sourceEventId 用來避免重複登記；finishedAt 空白＝還沒用完
 *   PetSkipped*: id | eventId | createdAt（待登記清單按「略過」的事件）
 *   PetLabs*: id | pet | date | name | value | unit | refLow | refHigh | createdAt
 *   PetLabPrefs*: id | pet | name | mode | refLow | refHigh | note | createdAt（mode 是 ok 醫師說無妨／range 自訂範圍）
 *
 * 國定假日讀 Google 公開行事曆（getHolidays_），首次執行要授權 Calendar。
 */

var PET_NAMES = ["林萌", "咪嚕"]; // 之後又養新寵物，這裡加名字就好

// 密碼與資料一律放 POST body，不放網址（會留在瀏覽器歷史與各種紀錄裡）；GET 一律拒絕。
function doGet(e) {
  return respond({ ok: false, error: "請改用 POST" });
}

function doPost(e) {
  var p;
  try {
    p = JSON.parse(e.postData.contents);
  } catch (err) {
    return respond({ ok: false, error: "bad request" });
  }
  return handleRequest(p || {});
}

function handleRequest(p) {
  try {
    // 鎖定畫面桌布頁專用：只認唯讀的 WALLPAPER_TOKEN（不能用來呼叫其他動作），讀取不用鎖。
    if (p.action === "getWallpaperData") {
      var wt = PropertiesService.getScriptProperties().getProperty("WALLPAPER_TOKEN");
      if (!wt || p.token !== wt) return respond({ ok: false, error: "unauthorized" });
      return respond({ ok: true, data: getWallpaperData_() });
    }
    // Discord Bot 的動作只認 BOT_KEY，其他動作只認 PASSWORD，互不通用；使用者身分由 discord-worker 檢查。
    var isBot = BOT_ACTIONS.indexOf(p.action) !== -1;
    var stored = PropertiesService.getScriptProperties().getProperty(isBot ? "BOT_KEY" : "PASSWORD");
    if (!stored || (isBot ? p.botKey : p.password) !== stored) {
      return respond({ ok: false, error: "unauthorized" });
    }

    // 所有寫入動作（不是 get 開頭的）一律序列化：整段「讀列號→寫入」不被別的請求插進來，
    // 才不會因為列號位移寫錯列、或兩邊同時新增造成重複。讀取不用鎖。
    var lock = null;
    if (String(p.action).indexOf("get") !== 0) {
      lock = LockService.getScriptLock();
      lock.waitLock(30000);
    }
    try {
      return isBot ? dispatchBot_(p) : dispatch_(p);
    } finally {
      if (lock) lock.releaseLock();
    }
  } catch (err) {
    return respond({ ok: false, error: String(err) });
  }
}

var BOT_ACTIONS = ["getBotSchedule", "addBotEvent", "moveBotEvent", "addBotTrip", "addBotBloodPressure", "addBotSleep", "getBotPlaces", "addBotPlace",
  "getBotImageText", "addBotBody", "addBotBill"];

// 每個動作都回 { messages: [要貼到 Discord 的文字] }
function dispatchBot_(p) {
  switch (p.action) {
    case "getBotSchedule":
      return respond({ ok: true, data: getBotSchedule_(p.date) });
    case "addBotEvent":
      return respond({ ok: true, data: addBotEvent_(p) });
    case "moveBotEvent":
      return respond({ ok: true, data: moveBotEvent_(p) });
    case "addBotTrip":
      return respond({ ok: true, data: addBotTrip_(p) });
    case "addBotBloodPressure":
      return respond({ ok: true, data: addBotBloodPressure_(p) });
    case "addBotSleep":
      return respond({ ok: true, data: addBotSleep_(p) });
    case "getBotPlaces":
      return respond({ ok: true, data: getBotPlaces_(p) });
    case "addBotPlace":
      return respond({ ok: true, data: addBotPlace_(p) });
    case "getBotImageText":
      return respond({ ok: true, data: getBotImageText_(p) });
    case "addBotBody":
      return respond({ ok: true, data: addBotBody_(p) });
    case "addBotBill":
      return respond({ ok: true, data: addBotBill_(p) });
  }
}

function dispatch_(p) {
  {
    switch (p.action) {
      case "getData":
        return respond({ ok: true, data: getData(p.keys ? String(p.keys).split(",") : undefined) });
      case "addGoal":
        return respond({ ok: true, data: addGoal(p.date, p.text) });
      case "toggleGoal":
        return respond({ ok: true, data: toggleGoal(p.id) });
      case "deleteGoal":
        return respond({ ok: true, data: deleteGoal(p.id) });
      case "addEvent":
        if (p.petLogType) return respond({ ok: true, data: addEventWithPetLog_(p) });
        return respond({
          ok: true,
          data: addEvent(p.date, p.time, p.title, p.notes, p.owner, p.amount, p.hideFromCalendar, p.endTime),
        });
      case "deleteEvent":
        return respond({ ok: true, data: deleteEvent(p.id) });
      case "updateEvent":
        if (p.petLogType) return respond({ ok: true, data: updateEventWithPetLog_(p) });
        return respond({ ok: true, data: updateEvent(p) });
      case "updateRecurringEvent":
        return respond({ ok: true, data: updateRecurringEvent(p) });
      case "setEventAmount":
        return respond({ ok: true, data: setEventAmount(p.id, p.amount) });
      case "addHabit":
        return respond({ ok: true, data: addHabit(p.name, p.frequency, p.workdaysOnly, p.target, p.skipOnTrip) });
      case "drawChallenge":
        return respond({ ok: true, data: drawChallenge() });
      case "completeChallenge":
        return respond({ ok: true, data: completeChallenge() });
      case "toggleHabitLog":
        return respond({ ok: true, data: toggleHabitLog(p.habitId, p.periodKey, p.target) });
      case "updateHabit":
        return respond({ ok: true, data: updateHabit(p.id, p.name, p.workdaysOnly, p.target, p.detail, p.skipOnTrip) });
      case "setHabitPaused":
        return respond({ ok: true, data: setHabitPaused(p.id, p.paused) });
      case "deleteHabit":
        return respond({ ok: true, data: deleteHabit(p.id) });
      case "addRecurringEvent":
        return respond({
          ok: true,
          data: addRecurringEvent(
            p.owner, p.title, p.time, p.notes, p.frequency, p.dayOfWeek, p.dayOfMonth, p.endDate, p.endTime
          ),
        });
      case "setRecurringEndDate":
        return respond({ ok: true, data: setRecurringEndDate(p.id, p.endDate) });
      case "deleteRecurringEvent":
        return respond({ ok: true, data: deleteRecurringEvent(p.id) });
      case "addRecurringException":
        return respond({ ok: true, data: addRecurringException(p.recurringId, p.date) });
      case "deleteRecurringException":
        return respond({ ok: true, data: deleteRecurringException(p.id) });
      case "addTrip":
        return respond({ ok: true, data: addTrip(p) });
      case "updateTrip":
        return respond({ ok: true, data: updateTrip(p) });
      case "deleteTrip":
        return respond({ ok: true, data: deleteTrip(p.id) });
      case "addShoppingItem":
        return respond({ ok: true, data: addShoppingItem(p.item, p.category) });
      case "toggleShoppingItem":
        return respond({ ok: true, data: toggleShoppingItem(p.id) });
      case "updateShoppingItem":
        return respond({ ok: true, data: updateShoppingItem(p.id, p.item) });
      case "clearDoneShoppingItems":
        return respond({ ok: true, data: clearDoneShoppingItems(p.category) });
      case "deleteShoppingItem":
        return respond({ ok: true, data: deleteShoppingItem(p.id) });
      case "getBloodPressureData":
        return respond({ ok: true, data: getBloodPressureData() });
      case "addBloodPressureReading":
        return respond({
          ok: true,
          data: addBloodPressureReading(p.date, p.period, p.systolic, p.diastolic, p.pulse, p.note),
        });
      case "deleteBloodPressureReading":
        return respond({ ok: true, data: deleteBloodPressureReading(p.id) });
      case "getInBodyData":
        return respond({ ok: true, data: getInBodyData() });
      case "addInBodyReading":
        return respond({ ok: true, data: addInBodyReading(p) });
      case "deleteInBodyReading":
        return respond({ ok: true, data: deleteInBodyReading(p.id) });
      case "getDailyHealth":
        return respond({ ok: true, data: getDailyHealth() });
      case "addDailyHealth":
        return respond({ ok: true, data: addDailyHealth(p) });
      case "getWeekReviews":
        return respond({ ok: true, data: getWeekReviews() });
      case "addWeekReview":
        return respond({ ok: true, data: addWeekReview(p) });
      case "deleteExercise":
        return respond({ ok: true, data: deleteExercise(p.id) });
      case "deleteMeal":
        return respond({ ok: true, data: deleteMeal(p.id) });
      case "getSleepData":
        return respond({ ok: true, data: getSleepData() });
      case "addSleep":
        return respond({ ok: true, data: addSleep(p) });
      case "deleteSleep":
        return respond({ ok: true, data: deleteSleep(p.id) });
      case "getLabData":
        return respond({ ok: true, data: getLabData() });
      case "addLabEntry":
        return respond({ ok: true, data: addLabEntry(p) });
      case "deleteLabDay":
        return respond({ ok: true, data: deleteLabDay(p.date) });
      case "getCalendarSyncStatus":
        return respond({ ok: true, data: getCalendarSyncStatus() });
      case "syncCalendarNow":
        return respond({ ok: true, data: syncCalendarNow(p.dryRun) });
      case "getCreditCardBills":
        return respond({ ok: true, data: getCreditCardBills() });
      case "addCreditCardBill":
        return respond({
          ok: true,
          data: addCreditCardBill(p.bank, p.billingMonth, p.date, p.fullAmount, p.lowestAmount),
        });
      case "setCreditCardBillPaid":
        return respond({ ok: true, data: setCreditCardBillPaid(p.id, p.paidAmount) });
      case "deleteCreditCardBill":
        return respond({ ok: true, data: deleteCreditCardBill(p.id) });
      case "getPetData":
        return respond({ ok: true, data: getPetData() });
      case "getPetPendingInfo":
        return respond({ ok: true, data: getPetPendingInfo() });
      case "skipPetEvents":
        return respond({ ok: true, data: skipPetEvents(p.ids) });
      case "addPetLog":
        return respond({ ok: true, data: addPetLog(p) });
      case "updatePetLog":
        return respond({ ok: true, data: updatePetLog(p) });
      case "setPetLogFinished":
        return respond({ ok: true, data: setPetLogFinished(p.id, p.finishedAt) });
      case "addPetLabEntry":
        return respond({ ok: true, data: addPetLabEntry(p) });
      case "deletePetLabDay":
        return respond({ ok: true, data: deletePetLabDay(p.pet, p.date) });
      case "setPetLabPref":
        return respond({ ok: true, data: setPetLabPref(p) });
      case "clearPetLabPref":
        return respond({ ok: true, data: clearPetLabPref(p.pet, p.name) });
      case "deletePetLog":
        return respond({ ok: true, data: deletePetLog(p.id) });
      case "importPetEvents":
        return respond({ ok: true, data: importPetEvents(p.items) });
      case "getReno":
        return respond({ ok: true, data: getReno() });
      case "importRenoQuote":
        return respond({ ok: true, data: importRenoQuote(p.vendor, p.date, p.note, p.items, p.category, p.payments) });
      case "setRenoCategory":
        return respond({ ok: true, data: setRenoCategory(p.vendor, p.category) });
      case "setRenoStatus":
        return respond({ ok: true, data: setRenoStatus(p.ids, p.status) });
      case "addRenoPayment":
        return respond({ ok: true, data: addRenoPayment(p) });
      case "deleteRenoPayment":
        return respond({ ok: true, data: deleteRenoPayment(p.id) });
      case "deleteRenoItem":
        return respond({ ok: true, data: deleteRenoItem(p.id) });
      case "deleteRenoVendor":
        return respond({ ok: true, data: deleteRenoVendor(p.vendor) });
      case "getUtilityBills":
        return respond({ ok: true, data: getUtilityBills() });
      case "addUtilityBill":
        return respond({ ok: true, data: addUtilityBill(p) });
      case "addUtilityBills":
        return respond({ ok: true, data: addUtilityBills(p.items) });
      case "updateUtilityBill":
        return respond({ ok: true, data: updateUtilityBill(p) });
      case "deleteUtilityBill":
        return respond({ ok: true, data: deleteUtilityBill(p.id) });
      case "getPlaces":
        return respond({ ok: true, data: getPlaces() });
      case "addPlace":
        return respond({ ok: true, data: addPlace(p) });
      case "updatePlace":
        return respond({ ok: true, data: updatePlace(p) });
      case "setPlaceVisit":
        return respond({ ok: true, data: setPlaceVisit(p) });
      case "deletePlace":
        return respond({ ok: true, data: deletePlace(p.id) });
      case "importPlaces":
        return respond({ ok: true, data: importPlaces(p.items, p.overwrite) });
      case "getTraining":
        return respond({ ok: true, data: getTraining() });
      case "createTrainingProgram":
        return respond({ ok: true, data: createTrainingProgram(p) });
      case "endTrainingProgram":
        return respond({ ok: true, data: endTrainingProgram(p.id, p.status) });
      case "setTrainingPickle":
        return respond({ ok: true, data: setTrainingPickle(p) });
      case "setTrainingMove":
        return respond({ ok: true, data: setTrainingMove(p) });
      case "setTrainingPicks":
        return respond({ ok: true, data: setTrainingPicks(p) });
      case "saveTrainingDraw":
        return respond({ ok: true, data: saveTrainingDraw(p) });
      case "setTrainingMains":
        return respond({ ok: true, data: setTrainingMains(p) });
      case "saveTrainingDay":
        return respond({ ok: true, data: saveTrainingDay(p) });
      case "saveTrainingTests":
        return respond({ ok: true, data: saveTrainingTests(p) });
      case "addReactionLog":
        return respond({ ok: true, data: addReactionLog(p) });
      case "deleteReactionLog":
        return respond({ ok: true, data: deleteReactionLog(p.id) });
      case "confirmProgression":
        return respond({ ok: true, data: confirmProgression(p) });
      case "getRecipes":
        return respond({ ok: true, data: getRecipes() });
      case "addRecipe":
        return respond({ ok: true, data: addRecipe(p) });
      case "updateRecipe":
        return respond({ ok: true, data: updateRecipe(p) });
      case "markRecipeCooked":
        return respond({ ok: true, data: markRecipeCooked(p.id) });
      case "setRecipeRating":
        return respond({ ok: true, data: setRecipeRating(p.id, p.rating) });
      case "deleteRecipe":
        return respond({ ok: true, data: deleteRecipe(p.id) });
      default:
        return respond({ ok: false, error: "unknown action" });
    }
  }
}

// 後端行為改了、前端依賴時，跟 shared.js 的 BACKEND_MIN_VERSION 一起更新；前端發現後端較舊會提醒部署。
var BACKEND_VERSION = "2027-01-02.1";

function respond(obj) {
  obj.v = BACKEND_VERSION;
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON
  );
}

var TIME_ZONE = "Asia/Taipei"; // 寫死，不依賴這個 Apps Script 專案本身的時區設定

// Google 公開的台灣國定假日行事曆，不處理補班日。
var HOLIDAY_CALENDAR_ID = "zh-tw.taiwan#holiday@group.v.calendar.google.com";

function getHolidays_() {
  var cache = CacheService.getScriptCache();
  var cached = cache.get("holidays");
  if (cached) return JSON.parse(cached);

  var cal = CalendarApp.getCalendarById(HOLIDAY_CALENDAR_ID);
  var start = new Date();
  start.setDate(start.getDate() - 400); // 涵蓋 computeStreak 往回算 365 天需要的範圍
  var end = new Date();
  end.setDate(end.getDate() + 60);
  var holidays = cal.getEvents(start, end).map(function (ev) {
    return {
      date: Utilities.formatDate(ev.getStartTime(), TIME_ZONE, "yyyy-MM-dd"),
      name: ev.getTitle(),
    };
  });

  cache.put("holidays", JSON.stringify(holidays), 21600); // 快取 6 小時，行事曆很少變動
  return holidays;
}

function getSheet(name) {
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);
  if (!sheet) throw new Error("找不到分頁: " + name);
  return sheet;
}

// 「新」分頁專用：找不到就建立並寫表頭；已存在的完全不動。
// 既有分頁用 getSheet：缺分頁或缺欄位就丟錯，避免資料寫錯位置。
function ensureSheet(name, headers) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function sheetToObjects(sheet) {
  var values = sheet.getDataRange().getValues();
  var headers = values.shift();
  return values.map(function (row) {
    var obj = {};
    headers.forEach(function (h, i) {
      var v = row[i];
      if (Object.prototype.toString.call(v) === "[object Date]") {
        if (h === "time" || h === "endTime" || h === "bedtime" || h === "sleepTime" || h === "wakeTime") {
          v = Utilities.formatDate(v, TIME_ZONE, "HH:mm");
        } else if (h === "date" || h === "periodKey" || h === "endDate" || h === "lastCookedAt" || h === "finishedAt" || h === "visitedAt" || h === "weekStart") {
          // Sheets 可能把 periodKey 轉成日期型態，要轉回文字，否則比對不到既有列而重複新增。
          v = Utilities.formatDate(v, TIME_ZONE, "yyyy-MM-dd");
        } else if (h === "billingMonth") {
          v = Utilities.formatDate(v, TIME_ZONE, "yyyy-MM");
        } else {
          v = Utilities.formatDate(v, TIME_ZONE, "yyyy-MM-dd HH:mm:ss");
        }
      }
      obj[h] = v;
    });
    return obj;
  });
}

// keys 省略＝全部；寫入動作只回傳自己動到的集合，前端 applyData 只覆蓋有回傳的欄位。
var DATA_SHEETS_ = {
  goals: "Goals", events: "Events", habits: "Habits", habitLogs: "HabitLog",
  recurringEvents: "RecurringEvents", recurringExceptions: "RecurringExceptions", shoppingList: "ShoppingList",
};

function getData(keys) {
  var out = {};
  Object.keys(DATA_SHEETS_).forEach(function (k) {
    if (!keys || keys.indexOf(k) >= 0) out[k] = sheetToObjects(getSheet(DATA_SHEETS_[k]));
  });
  if (!keys || keys.indexOf("habitNotes") >= 0) out.habitNotes = sheetToObjects(habitNotesSheet_());
  if (!keys || keys.indexOf("habitPaused") >= 0) out.habitPaused = sheetToObjects(habitPausedSheet_());
  if (!keys || keys.indexOf("trips") >= 0) out.trips = sheetToObjects(tripsSheet_());
  // 首頁「今日訓練」用：進行中的計畫，加上以前各期的期間與例外（只給連續統計）
  if (!keys || keys.indexOf("training") >= 0) {
    var programs = trainingRows_("TrainingPrograms");
    var tp = programs.filter(function (p) { return p.status === "active"; })[0] || null;
    // 還沒有舊的一期時不用讀 TrainingSessions（那張表比較大）
    var past = programs.some(function (p) { return p.status !== "active"; }) ? pastTrainingPrograms_(programs, trainingRows_("TrainingSessions")) : [];
    var ids = past.concat(tp || []).map(function (p) { return p.id; });
    out.trainingProgram = tp;
    out.trainingPast = past;
    out.trainingOverrides = ids.length ? trainingRows_("TrainingOverrides").filter(function (o) { return ids.indexOf(o.programId) >= 0; }) : [];
    // 新制每天選的大項：首頁只要日期與大項，不帶抽到的動作；沒有新制計畫就不讀這張表
    out.trainingPicks = past.concat(tp || []).some(isFlexProgram_) ? trainingRows_("TrainingPicks").filter(function (k) { return ids.indexOf(k.programId) >= 0; })
      .map(function (k) { return { programId: k.programId, date: k.date, category: k.category }; }) : [];
  }
  if (!keys || keys.indexOf("holidays") >= 0) out.holidays = getHolidaysSafe_();
  return out;
}

// 假日抓取失敗就當作沒有假日資料，不能讓整個 App 掛掉。
function getHolidaysSafe_() {
  try {
    return getHolidays_();
  } catch (err) {
    Logger.log("getHolidays_ 失敗，假日功能暫時停用：" + err);
    return [];
  }
}

function addGoal(date, text) {
  var sheet = getSheet("Goals");
  appendRowSafe_(sheet, [Utilities.getUuid(), dateArg_(date, "待辦"), textArg_(text, "待辦內容", { required: true, max: 500 }), false, new Date()]);
  return getData(["goals"]);
}

function toggleGoal(id) {
  var sheet = getSheet("Goals");
  var values = sheet.getDataRange().getValues();
  for (var i = 1; i < values.length; i++) {
    if (values[i][0] === id) {
      sheet.getRange(i + 1, 4).setValue(!values[i][3]);
      break;
    }
  }
  return getData(["goals"]);
}

function deleteGoal(id) {
  var sheet = getSheet("Goals");
  var values = sheet.getDataRange().getValues();
  for (var i = values.length - 1; i >= 1; i--) {
    if (values[i][0] === id) {
      sheet.deleteRow(i + 1);
      break;
    }
  }
  return getData(["goals"]);
}

// 結束時間（選填）：要有開始時間、而且同一天內晚於開始時間（不處理跨日）。不填就是空字串，同步到 Google 時用預設長度。
function endTimeArg_(time, endTime, label) {
  var start = timeArg_(time, label);
  var end = timeArg_(endTime, label + "結束");
  if (end && !start) throw new Error(label + "要先填開始時間才能填結束時間");
  if (end && end <= start) throw new Error(label + "的結束時間要晚於開始時間");
  return end;
}

// 寫入一筆事件並回傳它的 id（addEvent 與「同時登記到寵物紀錄」共用）
function addEventRow_(date, time, title, notes, owner, amount, hideFromCalendar, endTime) {
  var sheet = getSheet("Events");
  var end = endTimeArg_(time, endTime, "事件");
  var id = Utilities.getUuid();
  appendRowSafe_(sheet, [
    id,
    dateArg_(date, "事件"),
    enumArg_(owner, "對象", ["me", "wife", "shared"].concat(PET_NAMES), { emptyValue: "" }),
    timeArg_(time, "事件"),
    textArg_(title, "事件標題", { required: true, max: 200 }),
    textArg_(notes, "備註", { max: 2000 }),
    new Date(),
    numArg_(amount, "金額", { emptyValue: "", min: 0 }),
    boolArg_(hideFromCalendar),
    end,
  ]);
  markCalendarDirty_();
  return id;
}

function addEvent(date, time, title, notes, owner, amount, hideFromCalendar, endTime) {
  addEventRow_(date, time, title, notes, owner, amount, hideFromCalendar, endTime);
  return getData(["events"]);
}

// 依「表頭名稱」改某一列（id 在第一欄）：只改有傳的欄位，文字走 setTextSafe_（公式防護）。
// 找不到 id、表頭缺欄位都丟錯，不會寫一半。
function updateRowByHeaders_(sheetName, id, fields) {
  var sheet = getSheet(sheetName);
  var values = sheet.getDataRange().getValues();
  var headers = values[0];
  Object.keys(fields).forEach(function (k) {
    if (headers.indexOf(k) < 0) throw new Error(sheetName + " 缺少欄位 " + k + "，請先在表頭補上");
  });
  for (var i = 1; i < values.length; i++) {
    if (values[i][0] === id) {
      Object.keys(fields).forEach(function (k) {
        var range = sheet.getRange(i + 1, headers.indexOf(k) + 1);
        var v = fields[k];
        if (typeof v === "string") setTextSafe_(range, v); else range.setValue(v);
      });
      return;
    }
  }
  throw new Error("找不到這一筆（可能已經被刪除），請重新整理");
}

// 編輯事件（網頁的編輯視窗）：欄位驗證跟新增一樣，驗證都過了才寫
function updateEvent(p) {
  var id = textArg_(p.id, "事件", { required: true, max: 100 });
  var time = timeArg_(p.time, "事件");
  var fields = {
    date: dateArg_(p.date, "事件"),
    owner: enumArg_(p.owner, "對象", ["me", "wife", "shared"].concat(PET_NAMES), { emptyValue: "" }),
    time: time,
    title: textArg_(p.title, "事件標題", { required: true, max: 200 }),
    notes: textArg_(p.notes, "備註", { max: 2000 }),
    amount: numArg_(p.amount, "金額", { emptyValue: "", min: 0 }),
    hideFromCalendar: boolArg_(p.hideFromCalendar),
    endTime: endTimeArg_(p.time, p.endTime, "事件"),
  };
  updateRowByHeaders_("Events", id, fields);
  markCalendarDirty_();
  return getData(["events"]);
}

// 編輯循環行程：改整條規則（之後每一次都變）
function updateRecurringEvent(p) {
  var id = textArg_(p.id, "循環行程", { required: true, max: 100 });
  var frequency = enumArg_(p.frequency, "頻率", ["weekly", "monthly"]);
  var fields = {
    owner: enumArg_(p.owner, "對象", ["me", "wife", "shared"].concat(PET_NAMES), { emptyValue: "" }),
    title: textArg_(p.title, "行程標題", { required: true, max: 200 }),
    time: timeArg_(p.time, "行程"),
    notes: textArg_(p.notes, "備註", { max: 2000 }),
    frequency: frequency,
    dayOfWeek: frequency === "weekly" ? numArg_(p.dayOfWeek, "星期", { int: true, min: 0, max: 6 }) : "",
    dayOfMonth: frequency === "monthly" ? numArg_(p.dayOfMonth, "日期", { int: true, min: 1, max: 31 }) : "",
    endDate: dateArg_(p.endDate, "截止日", { optional: true }),
    endTime: endTimeArg_(p.time, p.endTime, "行程"),
  };
  updateRowByHeaders_("RecurringEvents", id, fields);
  markCalendarDirty_();
  return getData(["recurringEvents"]);
}

// ===== 旅遊／外宿（跨天行程）=====
var TRIP_HEADERS = ["id", "owner", "title", "date", "endDate", "notes", "createdAt"];
function tripsSheet_() { return ensureSheet("Trips", TRIP_HEADERS); }

function tripFields_(p) {
  var start = dateArg_(p.date, "開始");
  var end = dateArg_(p.endDate, "結束", { optional: true }) || start;
  if (end < start) throw new Error("結束日不能早於開始日");
  return {
    owner: enumArg_(p.owner, "對象", ["me", "wife", "shared"].concat(PET_NAMES)),
    title: textArg_(p.title, "標題", { required: true, max: 200 }),
    date: start,
    endDate: end,
    notes: textArg_(p.notes, "備註", { max: 2000 }),
  };
}

function addTrip(p) {
  var f = tripFields_(p);
  appendRowSafe_(tripsSheet_(), [Utilities.getUuid(), f.owner, f.title, f.date, f.endDate, f.notes, new Date()]);
  markCalendarDirty_();
  return getData(["trips"]);
}

function updateTrip(p) {
  tripsSheet_();
  updateRowByHeaders_("Trips", textArg_(p.id, "旅遊", { required: true, max: 100 }), tripFields_(p));
  markCalendarDirty_();
  return getData(["trips"]);
}

function deleteTrip(id) {
  var sheet = tripsSheet_();
  var values = sheet.getDataRange().getValues();
  for (var i = values.length - 1; i >= 1; i--) {
    if (values[i][0] === id) { sheet.deleteRow(i + 1); break; }
  }
  markCalendarDirty_();
  return getData(["trips"]);
}

// 習慣今天要不要出現：僅工作日 → 要是工作日；旅遊期間略過（skipOnTrip＝TRUE，空白＝FALSE）→ 不能在旅遊。前端 habitActiveOn 是同一條規則
function habitActiveToday_(h, isWorkday, onTrip, trainingActive) {
  if (h.id === TRAINING_HABIT_ID && !trainingActive) return false; // 「今日訓練」只在計畫裡有安排的日子出現
  var wd = h.workdaysOnly === true || String(h.workdaysOnly).toUpperCase() === "TRUE";
  var skip = h.skipOnTrip === true || String(h.skipOnTrip).toUpperCase() === "TRUE";
  return (!wd || isWorkday) && !(skip && onTrip);
}

// 這天是不是「自己（me／shared）在旅遊」：僅工作日的習慣在這種日子要略過
function isTripDay_(trips, ds) {
  return trips.some(function (t) {
    return (t.owner === "me" || t.owner === "shared") && ds >= String(t.date) && ds <= String(t.endDate || t.date);
  });
}

function deleteEvent(id) {
  var sheet = getSheet("Events");
  var values = sheet.getDataRange().getValues();
  for (var i = values.length - 1; i >= 1; i--) {
    if (values[i][0] === id) {
      sheet.deleteRow(i + 1);
      break;
    }
  }
  markCalendarDirty_();
  return getData(["events"]);
}

function setEventAmount(id, amount) {
  var sheet = getSheet("Events");
  var values = sheet.getDataRange().getValues();
  var headers = values[0];
  var amountCol = headers.indexOf("amount") + 1;
  var newAmount = numArg_(amount, "金額", { emptyValue: "", min: 0 });
  for (var i = 1; i < values.length; i++) {
    if (values[i][0] === id) {
      sheet.getRange(i + 1, amountCol).setValue(newAmount);
      break;
    }
  }
  return getData(["events"]);
}

function addRecurringEvent(owner, title, time, notes, frequency, dayOfWeek, dayOfMonth, endDate, endTime) {
  var sheet = getSheet("RecurringEvents");
  var end = endTimeArg_(time, endTime, "行程");
  appendRowSafe_(sheet, [
    Utilities.getUuid(),
    enumArg_(owner, "對象", ["me", "wife", "shared"].concat(PET_NAMES), { emptyValue: "" }),
    textArg_(title, "行程標題", { required: true, max: 200 }),
    timeArg_(time, "行程"),
    textArg_(notes, "備註", { max: 2000 }),
    enumArg_(frequency, "頻率", ["weekly", "monthly"]),
    numArg_(dayOfWeek, "星期", { emptyValue: "", int: true, min: 0, max: 6 }),
    numArg_(dayOfMonth, "日期", { emptyValue: "", int: true, min: 1, max: 31 }),
    new Date(),
    dateArg_(endDate, "截止日", { optional: true }),
    end,
  ]);
  markCalendarDirty_();
  return getData(["recurringEvents"]);
}

// 事後補登/修改/清除（傳空字串）循環行程的截止日。截止日當天仍會出現，之後就不展開。
function setRecurringEndDate(id, endDate) {
  var sheet = getSheet("RecurringEvents");
  var values = sheet.getDataRange().getValues();
  var col = values[0].indexOf("endDate") + 1;
  if (!col) throw new Error("RecurringEvents 缺少 endDate 欄位，請先在表頭補上");
  if (endDate && !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) throw new Error("截止日格式錯誤");
  for (var i = 1; i < values.length; i++) {
    if (values[i][0] === id) {
      sheet.getRange(i + 1, col).setValue(endDate || "");
      break;
    }
  }
  markCalendarDirty_();
  return getData(["recurringEvents"]);
}

function deleteRecurringEvent(id) {
  var sheet = getSheet("RecurringEvents");
  var values = sheet.getDataRange().getValues();
  for (var i = values.length - 1; i >= 1; i--) {
    if (values[i][0] === id) {
      sheet.deleteRow(i + 1);
      break;
    }
  }
  markCalendarDirty_();
  return getData(["recurringEvents"]);
}

function addRecurringException(recurringId, date) {
  var sheet = getSheet("RecurringExceptions");
  appendRowSafe_(sheet, [Utilities.getUuid(), textArg_(recurringId, "循環行程", { required: true, max: 100 }), dateArg_(date, "跳過的"), new Date()]);
  markCalendarDirty_();
  return getData(["recurringExceptions"]);
}

function deleteRecurringException(id) {
  var sheet = getSheet("RecurringExceptions");
  var values = sheet.getDataRange().getValues();
  for (var i = values.length - 1; i >= 1; i--) {
    if (values[i][0] === id) {
      sheet.deleteRow(i + 1);
      break;
    }
  }
  markCalendarDirty_();
  return getData(["recurringExceptions"]);
}

// 清單分類：shopping／idea；category 空白視為 shopping。
function normalizeListCategory_(c) {
  return c === "idea" ? "idea" : "shopping";
}

function addShoppingItem(item, category) {
  var sheet = getSheet("ShoppingList");
  appendRowSafe_(sheet, [Utilities.getUuid(), textArg_(item, "項目", { required: true, max: 5000 }), false, new Date(), normalizeListCategory_(category)]);
  return getData(["shoppingList"]);
}

// 編輯清單項目的內容（購物項目或想法；分類、勾選狀態不動）
function updateShoppingItem(id, item) {
  var text = textArg_(item, "項目", { required: true, max: 5000 });
  updateRowByHeaders_("ShoppingList", textArg_(id, "項目", { required: true, max: 100 }), { item: text });
  return getData(["shoppingList"]);
}

// 清除某個分類底下所有已勾選的項目
function clearDoneShoppingItems(category) {
  var sheet = getSheet("ShoppingList");
  var values = sheet.getDataRange().getValues();
  var headers = values[0];
  var catIdx = headers.indexOf("category");
  var target = normalizeListCategory_(category);
  for (var i = values.length - 1; i >= 1; i--) {
    var rowCat = normalizeListCategory_(catIdx >= 0 ? values[i][catIdx] : "");
    var done = values[i][2] === true || values[i][2] === "TRUE";
    if (done && rowCat === target) sheet.deleteRow(i + 1);
  }
  return getData(["shoppingList"]);
}

function toggleShoppingItem(id) {
  var sheet = getSheet("ShoppingList");
  var values = sheet.getDataRange().getValues();
  for (var i = 1; i < values.length; i++) {
    if (values[i][0] === id) {
      sheet.getRange(i + 1, 3).setValue(!values[i][2]);
      break;
    }
  }
  return getData(["shoppingList"]);
}

function deleteShoppingItem(id) {
  var sheet = getSheet("ShoppingList");
  var values = sheet.getDataRange().getValues();
  for (var i = values.length - 1; i >= 1; i--) {
    if (values[i][0] === id) {
      sheet.deleteRow(i + 1);
      break;
    }
  }
  return getData(["shoppingList"]);
}

// 血壓有專屬 action，不回傳 getData()，避免主頁面讀用不到的資料。
function getBloodPressureData() {
  return sheetToObjects(getSheet("BloodPressure"));
}

function addBloodPressureReading(date, period, systolic, diastolic, pulse, note) {
  var sheet = getSheet("BloodPressure");
  var vals = {
    id: Utilities.getUuid(),
    date: dateArg_(date, "血壓"),
    period: enumArg_(period, "時段", ["morning", "evening"]),
    systolic: numArg_(systolic, "收縮壓", { int: true, min: 30, max: 300 }),
    diastolic: numArg_(diastolic, "舒張壓", { int: true, min: 20, max: 200 }),
    pulse: numArg_(pulse, "脈搏", { emptyValue: "", int: true, min: 20, max: 300 }),
    createdAt: new Date(),
    note: textArg_(note, "備註", { max: 200 }),
  };
  // 依表頭名稱放值；有填備註卻沒有 note 欄就丟錯
  var headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  if (vals.note && headers.indexOf("note") < 0) throw new Error("BloodPressure 分頁缺少 note 欄，請先在表頭最後面補上 note");
  appendRowSafe_(sheet, headers.map(function (h) { return Object.prototype.hasOwnProperty.call(vals, h) ? vals[h] : ""; }));
  return getBloodPressureData();
}

function deleteBloodPressureReading(id) {
  var sheet = getSheet("BloodPressure");
  var values = sheet.getDataRange().getValues();
  for (var i = values.length - 1; i >= 1; i--) {
    if (values[i][0] === id) {
      sheet.deleteRow(i + 1);
      break;
    }
  }
  return getBloodPressureData();
}

// ====== 健康頁：體重（InBody）與驗血 ======
// 獨立 action，不經過 getData()；依表頭名稱寫入，數值可留空（InBody 必填 weight；驗血至少一項）。
var INBODY_FIELDS = ["weight", "height", "bmi", "bodyFat", "fatMass", "skeletalMuscle", "muscleMass",
  "bodyWater", "protein", "bmr", "visceralFat", "bodyAge", "whr"];
// 四肢分段（選填）。不能併進 INBODY_FIELDS（每次寫入都檢查全部表頭）：
// 有填分段才檢查這 15 欄，沒補表頭時記體重照常成功。
var INBODY_SEGMENT_FIELDS = ["muscleArmL", "muscleArmR", "muscleTrunk", "muscleLegL", "muscleLegR",
  "refArmL", "refArmR", "refTrunk", "refLegL", "refLegR", "fatArmL", "fatArmR", "fatTrunk", "fatLegL", "fatLegR"];

// 這次請求有沒有填任何分段數值（無效文字也算「有填」，讓它被驗證擋下，而不是悄悄略過）
function inbodyHasSegment_(p) {
  return INBODY_SEGMENT_FIELDS.some(function (f) { return parseNumStrict_(p[f]) !== null; });
}
// 這次要寫／檢查的欄位：基本欄位，有填分段才加上那 15 個
function inbodyFieldsFor_(p) {
  return inbodyHasSegment_(p) ? INBODY_FIELDS.concat(INBODY_SEGMENT_FIELDS) : INBODY_FIELDS;
}
var LAB_FIELDS = ["glucose", "hba1c", "cholesterol", "ldl", "hdl", "triglyceride", "ast", "alt",
  "creatinine", "egfr", "uricAcid", "tsh", "ck", "bun", "sodium", "potassium"];

// 嚴格解析數字：允許千分位 "1,000"，空白回傳 null，"12abc" 這種夾雜文字的回傳 NaN
// （不用 parseFloat，它會把 "12abc" 截成 12、"1,000" 截成 1）
function parseNumStrict_(v) {
  if (v === undefined || v === null) return null;
  if (typeof v === "number") return isFinite(v) ? v : NaN;
  var t = String(v).trim();
  if (t === "") return null;
  if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) t = t.replace(/,/g, "");
  var n = Number(t);
  return isFinite(n) ? n : NaN;
}

// ====== 欄位型別（輸入進來先驗證再寫入）======
// 寫入前依欄位型別驗證（README「欄位型別」有對照表）：numArg_／textArg_／dateArg_／monthArg_／timeArg_／enumArg_／boolArg_

function textArg_(v, label, opts) {
  opts = opts || {};
  var t = v === undefined || v === null ? "" : String(v).trim();
  if (t === "") {
    if (opts.required) throw new Error(label + "不能空白");
    return "";
  }
  var max = opts.max || 500;
  if (t.length > max) throw new Error(label + "太長（最多 " + max + " 字）");
  return t;
}

function dateArg_(v, label, opts) {
  opts = opts || {};
  var t = v === undefined || v === null ? "" : String(v).trim();
  if (t === "" && opts.optional) return "";
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t);
  var d = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
  if (!m || d.getFullYear() !== Number(m[1]) || d.getMonth() !== Number(m[2]) - 1 || d.getDate() !== Number(m[3])) {
    throw new Error(label + "日期格式錯誤（要 yyyy-MM-dd）");
  }
  return t;
}

function monthArg_(v, label) {
  var t = v === undefined || v === null ? "" : String(v).trim();
  var m = /^(\d{4})-(\d{2})$/.exec(t);
  if (!m || Number(m[2]) < 1 || Number(m[2]) > 12) throw new Error(label + "月份格式錯誤（要 yyyy-MM）");
  return t;
}

function timeArg_(v, label) {
  var t = v === undefined || v === null ? "" : String(v).trim();
  if (t === "") return "";
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(t)) throw new Error(label + "時間格式錯誤（要 HH:mm）");
  return t;
}

function enumArg_(v, label, allowed, opts) {
  var t = v === undefined || v === null ? "" : String(v).trim();
  if (t === "" && opts && opts.emptyValue !== undefined) return opts.emptyValue;
  if (allowed.indexOf(t) < 0) throw new Error(label + "不是有效的選項");
  return t;
}

function boolArg_(v) {
  return v === true || v === "true" || v === "TRUE";
}

// 嚴格解析數字，無效就丟錯。
// opts: emptyValue（空白時的回傳值；沒給就是必填）、int、min、max
function numArg_(v, label, opts) {
  opts = opts || {};
  var n = parseNumStrict_(v);
  if (n === null) {
    if (opts.emptyValue !== undefined) return opts.emptyValue;
    throw new Error(label + "請填數字");
  }
  if (isNaN(n)) throw new Error(label + "「" + v + "」不是有效數字");
  if (opts.int && Math.floor(n) !== n) throw new Error(label + "必須是整數");
  if (opts.min !== undefined && n < opts.min) throw new Error(label + "不能小於 " + opts.min);
  if (opts.max !== undefined && n > opts.max) throw new Error(label + "不能大於 " + opts.max);
  return n;
}

// 公式防護：= + - @、Tab、換行開頭的字串會被當公式執行，先設純文字格式再寫。
// 使用者文字一律走這兩個函式，不要直接 appendRow／setValue。
function needsTextGuard_(v) {
  return typeof v === "string" && /^[=+\-@\t\r]/.test(v);
}

function appendRowSafe_(sheet, row) {
  var r = sheet.getLastRow() + 1;
  row.forEach(function (v, i) {
    if (needsTextGuard_(v)) sheet.getRange(r, i + 1).setNumberFormat("@");
  });
  sheet.getRange(r, 1, 1, row.length).setValues([row]);
}

function setTextSafe_(range, v) {
  if (needsTextGuard_(v)) range.setNumberFormat("@");
  range.setValue(v);
}

function appendHealthRow_(sheetName, fields, p) {
  var sheet = getSheet(sheetName);
  var headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  fields.forEach(function (f) {
    if (headers.indexOf(f) < 0) throw new Error(sheetName + " 缺少欄位 " + f + "，請先在表頭補上");
  });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(p.date || ""))) throw new Error("日期格式錯誤");
  var row = headers.map(function (h) {
    if (h === "id") return Utilities.getUuid();
    if (h === "date") return p.date;
    if (h === "createdAt") return new Date();
    if (fields.indexOf(h) >= 0) {
      var n = parseNumStrict_(p[h]);
      if (n === null) return "";
      if (isNaN(n)) throw new Error(h + " 不是有效數字");
      return n;
    }
    return "";
  });
  appendRowSafe_(sheet, row);
}

// 同一天已有紀錄：只更新這次有填的欄位；沒有才新增。回傳 true＝新增（呼叫端據此打卡）。
function upsertHealthRow_(sheetName, fields, p) {
  var sheet = getSheet(sheetName);
  var values = sheet.getDataRange().getValues();
  var headers = values[0];
  fields.forEach(function (f) {
    if (headers.indexOf(f) < 0) throw new Error(sheetName + " 缺少欄位 " + f + "，請先在表頭補上");
  });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(p.date || ""))) throw new Error("日期格式錯誤");
  fields.forEach(function (f) {
    if (isNaN(parseNumStrict_(p[f]))) throw new Error(f + " 不是有效數字");
  });
  var dateCol = headers.indexOf("date");
  if (dateCol >= 0) {
    for (var i = 1; i < values.length; i++) {
      if (normalizeDateCell_(values[i][dateCol]) !== String(p.date)) continue;
      // 合併好整列一次寫回
      var row = values[i].slice();
      fields.forEach(function (f) {
        var col = headers.indexOf(f);
        var n = parseNumStrict_(p[f]);
        if (col >= 0 && n !== null) row[col] = n;
      });
      sheet.getRange(i + 1, 1, 1, row.length).setValues([row]);
      return false;
    }
  }
  appendHealthRow_(sheetName, fields, p);
  return true;
}

function deleteRowById_(sheetName, id) {
  var sheet = getSheet(sheetName);
  var values = sheet.getDataRange().getValues();
  for (var i = values.length - 1; i >= 1; i--) {
    if (values[i][0] === id) {
      sheet.deleteRow(i + 1);
      break;
    }
  }
}

function getInBodyData() {
  return sheetToObjects(getSheet("InBody"));
}

// 週活動習慣：登記體組成就幫它打卡（只有後端用到這個 id，前端不需要特別處理）。
var BODY_HABIT_ID = "b11a50b5-d7b5-44a5-b00e-674c2e832491";

function addInBodyReading(p) {
  if (!p.weight) throw new Error("請填體重");
  if (inbodyHasSegment_(p)) {
    // 分段數值不能是負的（沒填的欄位保留空白，不是 0）
    INBODY_SEGMENT_FIELDS.forEach(function (f) { numArg_(p[f], f, { emptyValue: "", min: 0 }); });
  }
  var created = upsertHealthRow_("InBody", inbodyFieldsFor_(p), p);
  // 只有「新的一天」才打卡：同一天補填、修改不重複計次。打卡失敗不能讓登記本身失敗
  if (created) {
    try { markHabitProgress_(BODY_HABIT_ID, p.date); } catch (e) { Logger.log("週活動打卡失敗：" + e.message); }
  }
  return getInBodyData();
}

// 依習慣的頻率算出 dateStr 所屬的 periodKey（規則同 app.js 的 getPeriodKey：週一日期／yyyy-MM／當天）
function periodKeyFor_(frequency, dateStr) {
  if (frequency === "monthly") return dateStr.slice(0, 7);
  if (frequency !== "weekly") return dateStr;
  var d = new Date(Number(dateStr.slice(0, 4)), Number(dateStr.slice(5, 7)) - 1, Number(dateStr.slice(8, 10)));
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); // 退回到週一
  return Utilities.formatDate(d, TIME_ZONE, "yyyy-MM-dd");
}

// 習慣在該週期記一次：target=1 存在就算完成；target>1 累計到目標為止，不歸零。
// 習慣不存在就略過。呼叫端已持有全域鎖。
function markHabitProgress_(habitId, dateStr) {
  var habit = sheetToObjects(getSheet("Habits")).filter(function (h) { return h.id === habitId; })[0];
  if (!habit) return;
  var key = periodKeyFor_(habit.frequency, dateStr);
  var target = Number(habit.target) || 1;
  var sheet = getSheet("HabitLog");
  var values = sheet.getDataRange().getValues();
  for (var i = 1; i < values.length; i++) {
    var rowKey = values[i][2];
    if (Object.prototype.toString.call(rowKey) === "[object Date]") rowKey = Utilities.formatDate(rowKey, TIME_ZONE, "yyyy-MM-dd");
    if (values[i][1] !== habitId || String(rowKey) !== key) continue;
    var count = Number(values[i][3]) || 0;
    if (count < target) sheet.getRange(i + 1, 4).setValue(target === 1 ? 1 : count + 1);
    return;
  }
  appendRowSafe_(sheet, [Utilities.getUuid(), habitId, key, 1, new Date()]);
}

function deleteInBodyReading(id) {
  deleteRowById_("InBody", id);
  return getInBodyData();
}

// 驗血分兩張表：LabResults（固定項目，一次抽血一列）跟 LabExtra（其他項目，一個項目一列）。
// 讀寫都回傳 { results, extras }。
function getLabData() {
  return {
    results: sheetToObjects(getSheet("LabResults")),
    extras: sheetToObjects(getSheet("LabExtra")),
  };
}

function normalizeDateCell_(v) {
  if (Object.prototype.toString.call(v) === "[object Date]") {
    return Utilities.formatDate(v, TIME_ZONE, "yyyy-MM-dd");
  }
  return String(v);
}

// 其他項目整批驗證、同名去重（以最後一筆為準）；驗證不過就丟錯，呼叫端要在寫入任何東西之前先呼叫
function normalizeLabExtras_(extras) {
  var byName = {}, order = [];
  extras.forEach(function (x) {
    var name = textArg_(x.name, "項目名稱", { max: 100 });
    if (!name) return;
    var value = parseNumStrict_(x.value);
    var lowN = parseNumStrict_(x.refLow), highN = parseNumStrict_(x.refHigh);
    if (value === null || isNaN(value)) throw new Error("「" + name + "」的數值不是有效數字");
    if (isNaN(lowN) || isNaN(highN)) throw new Error("「" + name + "」的參考範圍不是有效數字");
    if (!(name in byName)) order.push(name);
    byName[name] = { name: name, value: value, unit: textArg_(x.unit, "單位", { max: 30 }), low: lowN === null ? "" : lowN, high: highN === null ? "" : highN };
  });
  return { byName: byName, order: order };
}

// p.extra 是 JSON 字串：[{name, value, unit, refLow, refHigh}, ...]
function addLabEntry(p) {
  var extras = [];
  if (p.extra) {
    try { extras = JSON.parse(p.extra); } catch (e) { throw new Error("其他項目格式錯誤"); }
  }
  var anyFixed = LAB_FIELDS.some(function (f) { return p[f] !== undefined && p[f] !== ""; });
  if (!anyFixed && !extras.length) throw new Error("至少要填一個項目");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(p.date || ""))) throw new Error("日期格式錯誤");

  var normalized = normalizeLabExtras_(extras);
  var byName = normalized.byName, order = normalized.order;

  if (anyFixed) upsertHealthRow_("LabResults", LAB_FIELDS, p);

  if (extras.length) {
    var sheet = getSheet("LabExtra");
    var headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
    ["date", "name", "value", "unit", "refLow", "refHigh"].forEach(function (h) {
      if (headers.indexOf(h) < 0) throw new Error("LabExtra 缺少欄位 " + h + "，請先在表頭補上");
    });
    var existing = sheet.getDataRange().getValues();
    var dateCol = headers.indexOf("date"), nameCol = headers.indexOf("name");
    order.forEach(function (name) {
      var x = byName[name];
      // 同一天同名稱的項目：更新那一列
      for (var i = 1; i < existing.length; i++) {
        if (normalizeDateCell_(existing[i][dateCol]) === String(p.date) && String(existing[i][nameCol]) === name) {
          headers.forEach(function (h, c) {
            if (h === "value") sheet.getRange(i + 1, c + 1).setValue(x.value);
            if (h === "unit") setTextSafe_(sheet.getRange(i + 1, c + 1), x.unit);
            if (h === "refLow") sheet.getRange(i + 1, c + 1).setValue(x.low);
            if (h === "refHigh") sheet.getRange(i + 1, c + 1).setValue(x.high);
          });
          return;
        }
      }
      var row = headers.map(function (h) {
        if (h === "id") return Utilities.getUuid();
        if (h === "date") return p.date;
        if (h === "name") return x.name;
        if (h === "value") return x.value;
        if (h === "unit") return x.unit;
        if (h === "refLow") return x.low;
        if (h === "refHigh") return x.high;
        if (h === "createdAt") return new Date();
        return "";
      });
      appendRowSafe_(sheet, row);
    });
  }
  return getLabData();
}

// 刪掉某一天的所有驗血紀錄（固定項目 + 其他項目）
function deleteLabDay(date) {
  ["LabResults", "LabExtra"].forEach(function (name) {
    var sheet = getSheet(name);
    var values = sheet.getDataRange().getValues();
    var dateCol = values[0].indexOf("date");
    if (dateCol < 0) return;
    for (var i = values.length - 1; i >= 1; i--) {
      if (normalizeDateCell_(values[i][dateCol]) === String(date)) sheet.deleteRow(i + 1);
    }
  });
  return getLabData();
}

// 專屬 action，不回傳 getData()。
function getCreditCardBills() {
  return sheetToObjects(getSheet("CreditCardBills"));
}

function addCreditCardBill(bank, billingMonth, date, fullAmount, lowestAmount) {
  var sheet = getSheet("CreditCardBills");
  appendRowSafe_(sheet, [
    Utilities.getUuid(),
    textArg_(bank, "銀行", { required: true, max: 20 }),
    monthArg_(billingMonth, "帳單"),
    dateArg_(date, "截止"),
    numArg_(fullAmount, "帳單全額", { min: 0 }),
    numArg_(lowestAmount, "最低應繳", { emptyValue: 0, min: 0 }),
    "", // paidAmount 先留空，收到帳單當下通常還沒繳
    new Date(),
  ]);
  return getCreditCardBills();
}

function setCreditCardBillPaid(id, paidAmount) {
  var sheet = getSheet("CreditCardBills");
  var values = sheet.getDataRange().getValues();
  var headers = values[0];
  var paidCol = headers.indexOf("paidAmount") + 1;
  var fullCol = headers.indexOf("fullAmount") + 1;
  var newPaid = numArg_(paidAmount, "已繳金額", { emptyValue: "", min: 0 });
  for (var i = 1; i < values.length; i++) {
    if (values[i][0] === id) {
      // 已繳金額等於帳單全額就視為繳清，鎖定不能再改（前端也會擋，這裡是最後防線）
      var currentPaid = values[i][paidCol - 1];
      if (currentPaid !== "" && Number(currentPaid) === Number(values[i][fullCol - 1])) {
        throw new Error("這筆帳單已繳清，不能再修改");
      }
      sheet.getRange(i + 1, paidCol).setValue(newPaid);
      break;
    }
  }
  return getCreditCardBills();
}

function deleteCreditCardBill(id) {
  var sheet = getSheet("CreditCardBills");
  var values = sheet.getDataRange().getValues();
  for (var i = values.length - 1; i >= 1; i--) {
    if (values[i][0] === id) {
      sheet.deleteRow(i + 1);
      break;
    }
  }
  return getCreditCardBills();
}

// 習慣的「細節」（該做到什麼、步驟）放獨立分頁，不動 Habits 的欄位
function habitNotesSheet_() {
  return ensureSheet("HabitNotes", ["habitId", "detail", "updatedAt"]);
}

// 空字串 = 刪掉那一列
function setHabitNote_(habitId, detail) {
  var text = textArg_(detail, "習慣細節", { max: 2000 });
  var sheet = habitNotesSheet_();
  var values = sheet.getDataRange().getValues();
  for (var i = values.length - 1; i >= 1; i--) {
    if (values[i][0] === habitId) {
      if (!text) { sheet.deleteRow(i + 1); return; }
      setTextSafe_(sheet.getRange(i + 1, 2), text);
      sheet.getRange(i + 1, 3).setValue(new Date());
      return;
    }
  }
  if (text) appendRowSafe_(sheet, [habitId, text, new Date()]);
}

// 暫停習慣：不動 Habits 的欄位，另放 HabitPaused 分頁。暫停期間不顯示、不進桌布；紀錄與細節都保留，恢復就回來。
var HABIT_PAUSED_HEADERS = ["habitId", "pausedAt"];
function habitPausedSheet_() { return ensureSheet("HabitPaused", HABIT_PAUSED_HEADERS); }

function pausedHabitIds_() {
  var ids = {};
  sheetToObjects(habitPausedSheet_()).forEach(function (r) { if (r.habitId) ids[String(r.habitId)] = true; });
  return ids;
}

function setHabitPaused(id, paused) {
  id = textArg_(id, "習慣", { required: true, max: 100 });
  var exists = getSheet("Habits").getDataRange().getValues().some(function (r, i) { return i > 0 && r[0] === id; });
  if (!exists) throw new Error("找不到這個習慣");
  if (boolArg_(paused)) {
    if (!pausedHabitIds_()[id]) appendRowSafe_(habitPausedSheet_(), [id, new Date()]);
  } else {
    clearHabitPaused_(id);
  }
  return getData(["habitPaused"]);
}

function clearHabitPaused_(id) {
  var sheet = habitPausedSheet_();
  var values = sheet.getDataRange().getValues();
  for (var i = values.length - 1; i >= 1; i--) if (values[i][0] === id) sheet.deleteRow(i + 1);
}

function addHabit(name, frequency, workdaysOnly, target, skipOnTrip) {
  var sheet = getSheet("Habits");
  var hasSkipCol = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].indexOf("skipOnTrip") >= 0;
  frequency = enumArg_(frequency, "頻率", ["daily", "weekly", "monthly"]);
  var finalTarget = frequency === "daily" ? 1 : numArg_(target, "目標次數", { emptyValue: 1, int: true, min: 1, max: 31 });
  appendRowSafe_(sheet, [
    Utilities.getUuid(),
    textArg_(name, "習慣名稱", { required: true, max: 200 }),
    frequency,
    boolArg_(workdaysOnly),
    finalTarget,
    new Date(),
  ].concat(hasSkipCol ? [frequency === "daily" ? boolArg_(skipOnTrip) : ""] : []));
  return getData(["habits"]);
}

// 不開放改 frequency：periodKey 格式依頻率而定，改了舊紀錄會對不上。daily 的 target 固定 1。
function updateHabit(id, name, workdaysOnly, target, detail, skipOnTrip) {
  var sheet = getSheet("Habits");
  var skipCol = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].indexOf("skipOnTrip") + 1;
  if (skipOnTrip !== undefined && !skipCol) throw new Error("Habits 缺少 skipOnTrip 欄位，請先在表頭最後面補上");
  var skipVal = skipOnTrip === undefined ? undefined : boolArg_(skipOnTrip);
  var newName = textArg_(name, "習慣名稱", { required: true, max: 200 });
  if (detail !== undefined) textArg_(detail, "習慣細節", { max: 2000 }); // 先驗證，不過就整筆不寫
  var values = sheet.getDataRange().getValues();
  for (var i = 1; i < values.length; i++) {
    if (values[i][0] === id) {
      var frequency = values[i][2];
      var finalTarget = frequency === "daily" ? 1 : numArg_(target, "目標次數", { emptyValue: 1, int: true, min: 1, max: 31 });
      setTextSafe_(sheet.getRange(i + 1, 2), newName);
      sheet.getRange(i + 1, 4).setValue(frequency === "daily" ? boolArg_(workdaysOnly) : values[i][3]);
      sheet.getRange(i + 1, 5).setValue(finalTarget);
      if (skipVal !== undefined && frequency === "daily") sheet.getRange(i + 1, skipCol).setValue(skipVal);
      if (detail !== undefined) setHabitNote_(id, detail);
      break;
    }
  }
  return getData(["habits", "habitNotes"]);
}

function deleteHabit(id) {
  var sheet = getSheet("Habits");
  var values = sheet.getDataRange().getValues();
  for (var i = values.length - 1; i >= 1; i--) {
    if (values[i][0] === id) {
      sheet.deleteRow(i + 1);
      setHabitNote_(id, "");
      clearHabitPaused_(id);
      break;
    }
  }
  return getData(["habits", "habitNotes", "habitPaused"]);
}

// 靠 handleRequest 的全域鎖避免重複新增；LockService 不能重入，這裡不要再鎖。
// target=1：沒有列就新增，有就刪掉「所有」符合的列（順便清掉重複列）。
// target>1：遞增，超過目標歸零。
function toggleHabitLog(habitId, periodKey, target) {
  if (habitId === CHALLENGE_HABIT_ID) throw new Error("每日運動挑戰請用抽卡/完成打卡，不能直接勾選");
  if (!/^\d{4}-\d{2}(-\d{2})?$/.test(String(periodKey))) throw new Error("週期格式錯誤");
  // 還沒到的日期（每日習慣）、還沒到的週（週一起始日）、還沒到的月份不能打卡：打卡記的是已經做了的事
  var todayKey = todayStr_();
  if (String(periodKey).length === 10 ? String(periodKey) > todayKey : String(periodKey) > todayKey.slice(0, 7)) throw new Error("還沒到的日期不能打卡");
  {
    var sheet = getSheet("HabitLog");
    var values = sheet.getDataRange().getValues();
    var maxTarget = numArg_(target, "目標次數", { emptyValue: 1, int: true, min: 1, max: 31 });

    var matchingRows = [];
    for (var i = 1; i < values.length; i++) {
      var rowKey = values[i][2];
      // periodKey 可能被轉成 Date，先轉回字串再比對，否則會重複新增
      if (Object.prototype.toString.call(rowKey) === "[object Date]") {
        rowKey = Utilities.formatDate(rowKey, TIME_ZONE, "yyyy-MM-dd");
      }
      if (values[i][1] === habitId && String(rowKey) === String(periodKey)) {
        matchingRows.push(i);
      }
    }

    if (maxTarget === 1) {
      if (matchingRows.length > 0) {
        for (var j = matchingRows.length - 1; j >= 0; j--) {
          sheet.deleteRow(matchingRows[j] + 1);
        }
      } else {
        appendRowSafe_(sheet, [Utilities.getUuid(), habitId, periodKey, 1, new Date()]);
      }
      return getData(["habitLogs"]);
    }

    if (matchingRows.length > 0) {
      var rowIndex = matchingRows[0];
      var next = (Number(values[rowIndex][3]) || 0) + 1;
      if (next > maxTarget) next = 0;
      sheet.getRange(rowIndex + 1, 4).setValue(next);
      return getData(["habitLogs"]);
    }

    appendRowSafe_(sheet, [Utilities.getUuid(), habitId, periodKey, 1, new Date()]);
    return getData(["habitLogs"]);
  }
}

// ====== 每日運動挑戰 ======
// 朋友的挑戰站有自己的 API。一天一列 HabitLog（CHALLENGE_HABIT_ID），exercise＝抽到的運動、synced＝已回傳。
//   抽卡：先寫 count=0 佔位再呼叫 draw，失敗就刪掉佔位列。draw 同一天不能重複呼叫，結果要立刻存。
//   完成：先記 count=1 再送 done；成功標 synced=TRUE（鎖定），失敗還原成 count=0。
var CHALLENGE_HABIT_ID = "85bf9ff2-7233-4b66-a301-f5a0c3ac36a6";

// draw 的回應：{"mine":{"date","player","ex","name":"伏地挺身（可跪姿）","amount":"3 組 × 5 下","done":false}}
// 顯示用字串＝name・amount
function formatChallengeExercise_(res) {
  var m = (res && res.mine) || res || {};
  var name = String(m.name || "").trim();
  var amount = String(m.amount || "").trim();
  return amount ? name + "・" + amount : name;
}

function callChallengeApi_(payload) {
  var props = PropertiesService.getScriptProperties();
  var url = props.getProperty("CHALLENGE_URL");
  if (!url) throw new Error("尚未設定 CHALLENGE_URL（指令碼屬性）");
  var body = {
    player: props.getProperty("CHALLENGE_PLAYER"),
    pin: props.getProperty("CHALLENGE_PIN"),
  };
  Object.keys(payload).forEach(function (k) { body[k] = payload[k]; });
  var res = UrlFetchApp.fetch(url, {
    method: "post",
    contentType: "text/plain",
    payload: JSON.stringify(body),
    muteHttpExceptions: true,
    followRedirects: true,
  });
  var json;
  try {
    json = JSON.parse(res.getContentText());
  } catch (e) {
    throw new Error("運動挑戰站回應格式錯誤（HTTP " + res.getResponseCode() + "）：" + res.getContentText().slice(0, 200));
  }
  if (json.error) throw new Error(String(json.error));
  return json;
}

// 回傳今天（台北時間）那一列在 HabitLog 的位置（1-based row），沒有就回 0
function findChallengeRow_(sheet, today, habitId) {
  habitId = habitId || CHALLENGE_HABIT_ID;
  var values = sheet.getDataRange().getValues();
  for (var i = 1; i < values.length; i++) {
    var key = values[i][2];
    if (Object.prototype.toString.call(key) === "[object Date]") {
      key = Utilities.formatDate(key, TIME_ZONE, "yyyy-MM-dd");
    }
    if (values[i][1] === habitId && String(key) === today) return i + 1;
  }
  return 0;
}

function challengeCols_(sheet) {
  var headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  var cols = {};
  ["habitId", "periodKey", "count", "exercise", "synced"].forEach(function (h) {
    cols[h] = headers.indexOf(h) + 1;
  });
  if (!cols.exercise || !cols.synced) throw new Error("HabitLog 缺少 exercise / synced 欄位，請先在表頭補上");
  return cols;
}

function drawChallenge() {
  {
    var sheet = getSheet("HabitLog");
    var cols = challengeCols_(sheet);
    var today = Utilities.formatDate(new Date(), TIME_ZONE, "yyyy-MM-dd");
    // 今天已經有列（例如另一個裝置先抽了）就直接回傳現況，不重抽
    if (findChallengeRow_(sheet, today)) return getData(["habitLogs"]);

    var width = sheet.getLastColumn();
    var row = [];
    for (var c = 0; c < width; c++) row.push("");
    row[0] = Utilities.getUuid();
    row[cols.habitId - 1] = CHALLENGE_HABIT_ID;
    row[cols.periodKey - 1] = today;
    row[cols.count - 1] = 0;
    var createdAtCol = sheet.getRange(1, 1, 1, width).getValues()[0].indexOf("createdAt");
    if (createdAtCol >= 0) row[createdAtCol] = new Date();
    appendRowSafe_(sheet, row);
    var rowIndex = sheet.getLastRow();

    var exercise;
    try {
      var res = callChallengeApi_({ action: "draw", date: today });
      exercise = formatChallengeExercise_(res);
      if (!exercise) throw new Error("運動挑戰站沒有回傳運動內容");
    } catch (err) {
      sheet.deleteRow(rowIndex); // 抽卡失敗，拿掉佔位列，使用者可以重抽
      throw err;
    }
    try {
      setTextSafe_(sheet.getRange(rowIndex, cols.exercise), exercise);
    } catch (err) {
      // 朋友那邊已經抽成功、但我們寫入失敗：draw 不能重複呼叫，把結果放進錯誤訊息讓人可以手動補
      throw new Error("抽到「" + exercise + "」，但記錄失敗，請手動填到 HabitLog 的 exercise 欄");
    }
    return getData(["habitLogs"]);
  }
}

function completeChallenge() {
  {
    var sheet = getSheet("HabitLog");
    var cols = challengeCols_(sheet);
    var today = Utilities.formatDate(new Date(), TIME_ZONE, "yyyy-MM-dd");
    var rowIndex = findChallengeRow_(sheet, today);
    if (!rowIndex) throw new Error("今天還沒抽卡");
    var exercise = sheet.getRange(rowIndex, cols.exercise).getValue();
    if (!exercise) throw new Error("今天的運動還沒抽到");
    var wasDone = Number(sheet.getRange(rowIndex, cols.count).getValue()) >= 1;
    var synced = sheet.getRange(rowIndex, cols.synced).getValue();
    if (wasDone && (synced === true || synced === "TRUE")) return getData(["habitLogs"]); // 已同步，鎖死

    sheet.getRange(rowIndex, cols.count).setValue(1);
    sheet.getRange(rowIndex, cols.synced).setValue("");
    try {
      callChallengeApi_({ action: "done", date: today, done: true });
    } catch (err) {
      // 第一次送失敗就還原成未完成讓使用者重送；已經是「完成但未同步」的重新同步失敗則維持原狀
      if (!wasDone) sheet.getRange(rowIndex, cols.count).setValue(0);
      throw err;
    }
    sheet.getRange(rowIndex, cols.synced).setValue(true);
    return getData(["habitLogs"]);
  }
}

/**
 * 每日行程通知，由時間驅動的觸發條件執行（設定見 README.md）。
 * 有設 DISCORD_WEBHOOK_URL：合併成一則發到 Discord 頻道，分「一起（含寵物）／承承／君君」三段。
 * 沒設或發送失敗：改用 LINE，共同與寵物行程發給兩人，個人行程只發給本人。
 */
function sendDailyNotifications() {
  var props = PropertiesService.getScriptProperties();
  var todayStr = Utilities.formatDate(new Date(), TIME_ZONE, "yyyy-MM-dd");
  var lines = scheduleLines_(todayStr);
  if (!lines.shared.length && !lines.me.length && !lines.wife.length) {
    Logger.log("今天沒有行程，不發通知");
    return;
  }

  var webhookUrl = props.getProperty("DISCORD_WEBHOOK_URL");
  if (webhookUrl) {
    if (sendDiscord_(webhookUrl, discordScheduleMessages_("每日提醒 " + todayStr, lines))) return;
    Logger.log("Discord 發送失敗，改用 LINE");
  }
  var sentByLine = sendDailyLine_(props, todayStr, lines.shared, lines.me, lines.wife);
  // 兩邊都沒送出就讓這次執行失敗，Apps Script 才會寄失敗通知
  if (webhookUrl && !sentByLine) throw new Error("每日通知沒有送出：Discord 發送失敗，LINE 也沒有設定");
}

// 某天的行程（排除 hideFromCalendar、展開循環規則並略過例外），循環行程多帶 recurring: true
function eventsOn_(dateStr) {
  var dateObj = new Date(dateStr + "T00:00:00");
  var skipped = {};
  sheetToObjects(getSheet("RecurringExceptions")).forEach(function (ex) {
    if (ex.date === dateStr) skipped[ex.recurringId] = true;
  });
  return sheetToObjects(getSheet("Events")).filter(function (e) {
    return e.date === dateStr && !e.hideFromCalendar;
  }).concat(sheetToObjects(getSheet("RecurringEvents")).filter(function (r) {
    return matchesRecurringRule_(r, dateObj, dateStr) && !skipped[r.id];
  }).map(function (r) { return Object.assign({ recurring: true }, r); }));
}

// 某天的行程文字，每日通知與 Discord 的 /行程 共用。寵物併在 shared；各組依時間排序，全天在前。
function scheduleLines_(dateStr) {
  var events = eventsOn_(dateStr);
  var linesOf = function (test) { return sortEventsByTime_(events.filter(test)).map(formatEventLine_); };
  return {
    shared: linesOf(function (e) { return e.owner === "shared" || PET_NAMES.indexOf(e.owner) !== -1; }),
    me: linesOf(function (e) { return e.owner === "me"; }),
    wife: linesOf(function (e) { return e.owner === "wife"; }),
  };
}

// 涵蓋某天的旅遊／外宿，例如「✈️ [一起] 東京（1/3–1/7，第 2 天／共 5 天）」
function tripLines_(dateStr) {
  return sheetToObjects(tripsSheet_()).filter(function (t) {
    return dateStr >= String(t.date) && dateStr <= String(t.endDate || t.date);
  }).map(function (t) { return formatTripLine_(t, dateStr); });
}

// 有給 dateStr 才寫那天是第幾天
function formatTripLine_(t, dateStr) {
  var start = String(t.date);
  var end = String(t.endDate || t.date);
  var short = function (ds) { return Number(ds.slice(5, 7)) + "/" + Number(ds.slice(8, 10)); };
  var dayNo = function (ds) { return (Date.parse(ds + "T00:00:00Z") - Date.parse(start + "T00:00:00Z")) / 86400000 + 1; };
  var line = "✈️ " + calTitle_(t.owner, t.title);
  if (end > start) {
    line += "（" + short(start) + "–" + short(end) + "，" + (dateStr ? "第 " + dayNo(dateStr) + " 天／" : "") + "共 " + dayNo(end) + " 天）";
  }
  return line + (t.notes ? "\n📍 " + t.notes : "");
}

function dateWithWeekday_(dateStr) {
  return dateStr + "（" + "日一二三四五六".charAt(calWeekday_(dateStr)) + "）";
}

// 時間重疊的行程。沒填結束時間當作 CAL_DURATION_MIN 分鐘；全天的不算。
// me 與 wife 各自的行程不互相衝突，其他對象（一起、寵物）跟兩人都比。
function conflictingEvents_(ev, exceptId) {
  var range = function (e) {
    var start = hhmmToMinutes_(e.time);
    if (start === null) return null;
    var end = hhmmToMinutes_(e.endTime);
    return { start: start, end: end === null ? start + CAL_DURATION_MIN : end };
  };
  var personal = function (owner) { return owner === "me" || owner === "wife"; };
  var mine = range(ev);
  if (!mine) return [];
  return sortEventsByTime_(eventsOn_(ev.date).filter(function (e) {
    var other = range(e);
    if (!other || (exceptId && e.id === exceptId)) return false;
    if (personal(ev.owner) && personal(e.owner) && ev.owner !== e.owner) return false;
    return mine.start < other.end && other.start < mine.end;
  }));
}

function eventBrief_(e) {
  var owner = CAL_OWNER_LABELS[e.owner] || e.owner || CAL_OWNER_LABELS.shared;
  return "【" + owner + "】" + shortTitle_(e.title) + " " + timeRangeText_(e) + (e.recurring ? "（循環行程）" : "");
}

function timeRangeText_(e) {
  return e.time ? e.time + (e.endTime ? "–" + e.endTime : "") : "全天";
}

function shortTitle_(title) {
  var t = String(title || "");
  return t.length > 40 ? t.slice(0, 39) + "…" : t;
}

// promptId 是衝突提示那則訊息的 id：同一則只能新增一次，兩人同時按也不會重複
function assertPromptOpen_(promptId) {
  if (promptId && CacheService.getScriptCache().get("botPrompt:" + promptId)) throw new Error("這則提示已經處理過了");
}

// 有衝突而且沒帶 force 就不寫入，回 conflicts 讓 discord-worker 附按鈕。
function addBotEvent_(p) {
  assertPromptOpen_(p.promptId);
  dateArg_(p.date, "事件");
  endTimeArg_(p.time, p.endTime, "事件");
  var conflicts = boolArg_(p.force) ? [] : conflictingEvents_(p);
  if (conflicts.length) {
    var shown = conflicts.slice(0, 5).map(function (e) { return "• " + eventBrief_(e); });
    if (conflicts.length > shown.length) shown.push("• 還有 " + (conflicts.length - shown.length) + " 筆");
    return {
      messages: ["⚠️ **" + dateWithWeekday_(p.date) + " 這個時間已經有行程，還沒新增**\n" + shown.join("\n")],
      conflicts: conflicts.map(function (e) {
        return { id: e.id, title: shortTitle_(e.title), date: p.date, time: e.time, endTime: e.endTime || "", recurring: !!e.recurring };
      }),
    };
  }
  addEventRow_(p.date, p.time, p.title, p.notes, p.owner, "", false, p.endTime);
  if (p.promptId) CacheService.getScriptCache().put("botPrompt:" + p.promptId, "1", 21600);
  // 新增完直接列出那天全部的行程
  var messages = getBotSchedule_(p.date).messages;
  messages[0] = "✅ 已新增「" + shortTitle_(p.title) + "」\n\n" + messages[0];
  return { messages: messages };
}

// 改原有行程的時間，再照 addBotEvent_ 新增原本要加的那筆（還有衝突就再提示一次）。
// from* 是提示當時的時間：不一樣代表那筆後來被改過，不覆蓋。
function moveBotEvent_(p) {
  assertPromptOpen_(p.promptId);
  var to = { date: dateArg_(p.moveDate, "事件"), time: timeArg_(p.moveTime, "事件"), endTime: endTimeArg_(p.moveTime, p.moveEndTime, "事件") };
  var old = sheetToObjects(getSheet("Events")).filter(function (e) { return e.id === p.moveId; })[0];
  if (!old) throw new Error("找不到原有行程，可能已經被刪除");
  if (old.date !== p.fromDate || String(old.time || "") !== p.fromTime || String(old.endTime || "") !== p.fromEndTime) {
    throw new Error("原有行程剛才被改過了，請重新用 /新增行程");
  }
  updateRowByHeaders_("Events", p.moveId, to);
  markCalendarDirty_();
  var moved = Object.assign({}, old, to);
  var text = "✅ 已更改「" + shortTitle_(old.title) + "」為 " + dateWithWeekday_(to.date) + " " + timeRangeText_(to);
  var clash = conflictingEvents_(moved, old.id);
  if (clash.length) text += "\n（注意：新時間跟 " + eventBrief_(clash[0]) + (clash.length > 1 ? " 等 " + clash.length + " 筆" : "") + " 重疊）";
  var result = addBotEvent_(p);
  result.messages[0] = text + "\n" + result.messages[0];
  return result;
}

function addBotTrip_(p) {
  addTrip(p);
  return { messages: discordScheduleMessages_("✅ 已新增旅遊 " + dateWithWeekday_(p.date), { trips: [formatTripLine_(p)] }) };
}

function getBotSchedule_(date) {
  var dateStr = String(date || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) throw new Error("日期格式錯誤");
  var lines = scheduleLines_(dateStr);
  lines.trips = tripLines_(dateStr);
  var title = "行程 " + dateWithWeekday_(dateStr);
  var empty = !lines.trips.length && !lines.shared.length && !lines.me.length && !lines.wife.length;
  return { messages: empty ? ["**" + title + "**\n\n這天沒有行程"] : discordScheduleMessages_(title, lines) };
}

// 回覆會留在聊天記錄裡，不帶數值
function addBotBloodPressure_(p) {
  addBloodPressureReading(p.date, p.period, p.systolic, p.diastolic, p.pulse, p.notes);
  return { messages: ["✅ 已登記 " + dateWithWeekday_(p.date) + (p.period === "morning" ? "起床" : "睡前") + "血壓"] };
}

// writeSleep_ 會覆蓋整列：Discord 表單沒有的欄位沿用當天已存的值。上床時間改了，舊的入睡時間就不能再用。
function addBotSleep_(p) {
  var old = getSleepData().filter(function (r) { return r.date === p.date; })[0] || {};
  writeSleep_(sleepFields_({
    date: p.date, bedtime: p.bedtime, wakeTime: p.wakeTime, cpap: p.cpap, quality: p.quality,
    sleepTime: old.bedtime === p.bedtime ? old.sleepTime : "", energy: old.energy, nap: old.nap, note: old.note,
  }));
  try { markHabitProgress_(HEALTH_HABIT_ID, p.date); } catch (e) { Logger.log("今日健康打卡失敗：" + e.message); }
  return { messages: ["✅ 已登記 " + dateWithWeekday_(p.date) + "睡眠"] };
}

// Discord 上傳的圖片 → Google Cloud Vision 認字。只回每個字詞的文字與位置，配對欄位在 discord-worker 做。
// 圖片不存檔。只抓 Discord 的網址，避免被拿來抓別的地方。
function getBotImageText_(p) {
  var key = PropertiesService.getScriptProperties().getProperty("VISION_KEY");
  if (!key) throw new Error("還沒設定 VISION_KEY（指令碼屬性），不能辨識圖片");
  var urls = p.urls || [];
  if (!urls.length || urls.length > 10) throw new Error("圖片要 1～10 張");
  urls.forEach(function (u) {
    if (!/^https:\/\/(cdn\.discordapp\.com|media\.discordapp\.net)\//.test(String(u))) throw new Error("只能辨識從 Discord 上傳的圖片");
  });
  var files = UrlFetchApp.fetchAll(urls.map(function (u) { return { url: u, muteHttpExceptions: true }; }));
  // 一張一個請求：Vision 單次請求有大小上限
  var results = UrlFetchApp.fetchAll(files.map(function (f) {
    if (f.getResponseCode() !== 200) throw new Error("讀不到上傳的圖片，請重新上傳");
    if (f.getContent().length > 7000000) throw new Error("圖片太大（上限約 7 MB），請裁切或改傳截圖"); // Vision 單次請求上限 10 MB，編碼後會變大
    return {
      url: "https://vision.googleapis.com/v1/images:annotate",
      method: "post",
      contentType: "application/json",
      headers: { "X-Goog-Api-Key": key.trim() },
      payload: JSON.stringify({ requests: [{
        image: { content: Utilities.base64Encode(f.getContent()) },
        features: [{ type: "DOCUMENT_TEXT_DETECTION" }],
        imageContext: { languageHints: ["zh-Hant", "en"] },
      }] }),
      muteHttpExceptions: true,
    };
  }));
  return { images: results.map(function (r) {
    if (r.getResponseCode() !== 200) {
      throw new Error("圖片辨識失敗（" + r.getResponseCode() + "），請確認 VISION_KEY 正確、已啟用 Cloud Vision API 並綁定帳單");
    }
    var res = (JSON.parse(r.getContentText()).responses || [])[0] || {};
    if (res.error) throw new Error("有圖片無法辨識，請確認是清楚的 JPG 或 PNG");
    return visionWords_(res.fullTextAnnotation);
  }) };
}

// { width, words: [[文字, 左, 上, 右, 下]] }，單位是像素。座標是 0 時 Vision 會省略。
// 手機照片可能是躺著的：依文字方向（第一個頂點 → 第二個頂點）把座標轉正
function visionWords_(annotation) {
  var page = ((annotation || {}).pages || [])[0];
  if (!page) return { width: 0, words: [] };
  var words = [], turns = [0, 0, 0, 0]; // 文字朝右、朝下、朝左、朝上各有幾個
  (page.blocks || []).forEach(function (b) {
    (b.paragraphs || []).forEach(function (g) {
      (g.words || []).forEach(function (w) {
        var v = w.boundingBox.vertices;
        var xs = v.map(function (c) { return c.x || 0; }), ys = v.map(function (c) { return c.y || 0; });
        if (w.symbols.length > 1) {
          var dx = xs[1] - xs[0], dy = ys[1] - ys[0];
          turns[Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? 0 : 2) : (dy > 0 ? 1 : 3)]++;
        }
        words.push([w.symbols.map(function (c) { return c.text; }).join(""),
          Math.min.apply(null, xs), Math.min.apply(null, ys), Math.max.apply(null, xs), Math.max.apply(null, ys)]);
      });
    });
  });
  var turn = turns.indexOf(Math.max.apply(null, turns)), W = page.width, H = page.height;
  if (turn === 0) return { width: W, words: words };
  return { width: turn === 2 ? W : H, words: words.map(function (w) {
    if (turn === 1) return [w[0], w[2], W - w[3], w[4], W - w[1]];
    if (turn === 2) return [w[0], W - w[3], H - w[4], W - w[1], H - w[2]];
    return [w[0], H - w[4], w[1], H - w[2], w[3]];
  }) };
}

// 截圖上沒有身高：同一天那筆有就用那筆的，沒有就沿用最近一次的，BMI 一起算（跟網頁表單一樣）
function addBotBody_(p) {
  dateArg_(p.date, "體組成");
  var given = p.values || {};
  var reading = { date: p.date };
  INBODY_FIELDS.concat(INBODY_SEGMENT_FIELDS).forEach(function (f) {
    var n = numArg_(given[f], f, { emptyValue: "", min: 0 });
    if (n !== "") reading[f] = n;
  });
  if (!reading.weight) throw new Error("沒有體重，不能登記");
  var rows = getInBodyData().map(function (r) {
    return { date: normalizeDateCell_(r.date), height: parseNumStrict_(r.height) };
  });
  var sameDay = rows.filter(function (r) { return r.date === p.date; })[0];
  var last = rows.filter(function (r) { return r.height > 0; })
    .sort(function (a, b) { return a.date < b.date ? 1 : -1; })[0];
  var height = (sameDay && sameDay.height) || (last && last.height);
  if (height) {
    reading.height = height;
    reading.bmi = Math.round(reading.weight / Math.pow(height / 100, 2) * 10) / 10;
  }
  addInBodyReading(reading);
  return { messages: ["✅ 已" + (sameDay ? "更新 " : "登記 ") + dateWithWeekday_(p.date) + "體組成"] };
}

// 這個月已經記過就先不寫入，回傳既有的數值讓人再確認一次；replace 才更新（留空的項目保留原值）
function addBotBill_(p) {
  var f = utilityHasValue_(utilityFields_(p));
  var old = getUtilityBills().filter(function (r) { return r.type === f.type && normalizeMonthCell_(r.billingMonth) === f.billingMonth; })[0];
  if (old && p.replace !== true) return { existing: { amount: old.amount, usage: old.usage === undefined ? "" : old.usage } };
  addUtilityBill(f);
  return { messages: ["✅ 已" + (old ? "更新 " : "登記 ") + f.billingMonth + " " + { water: "水費", electric: "電費", gas: "瓦斯" }[f.type]] };
}

// Discord 一則上限 2000 字，超過就在行程之間切開（留空間給 Bot 在最前面加「已新增」「已更改」）
var DISCORD_MAX_CHARS = 1700;

// lines 的每一組都可以省略；每日通知不帶 trips（不含旅遊）
function discordScheduleMessages_(title, lines) {
  var blocks = [];
  ["trips", "shared", "me", "wife"].forEach(function (group) {
    (lines[group] || []).forEach(function (line, i) {
      blocks.push((i === 0 ? "**【" + (CAL_OWNER_LABELS[group] || "旅遊／外宿") + "】**\n" : "") + line);
    });
  });
  var messages = [];
  var current = "**" + title + "**";
  blocks.forEach(function (block) {
    var text = block.length > DISCORD_MAX_CHARS ? block.slice(0, DISCORD_MAX_CHARS - 1) + "…" : block;
    if (current.length + 2 + text.length > DISCORD_MAX_CHARS) {
      messages.push(current);
      current = text;
    } else {
      current += "\n\n" + text;
    }
  });
  messages.push(current);
  return messages;
}

// 全部送出才回 true。被限流（429）、Discord 端錯誤（5xx）或連線失敗會重試，每則最多 3 次。
// Webhook 網址等同密碼，而連線錯誤的訊息可能帶網址，所以只記錄狀態碼。
function sendDiscord_(webhookUrl, messages) {
  return messages.every(function (text) {
    for (var attempt = 1; attempt <= 3; attempt++) {
      var code = 0;
      try {
        code = UrlFetchApp.fetch(webhookUrl, {
          method: "post",
          contentType: "application/json",
          // flags 4＝不展開連結預覽；allowed_mentions 避免行程文字變成標記所有人
          payload: JSON.stringify({ content: text, flags: 4, allowed_mentions: { parse: [] } }),
          muteHttpExceptions: true,
        }).getResponseCode();
      } catch (err) { /* 連線失敗，code 維持 0 */ }
      if (code >= 200 && code < 300) return true;
      Logger.log("Discord 第 " + attempt + " 次發送失敗，狀態碼 " + code);
      if (code !== 0 && code !== 429 && code < 500) return false;
      if (attempt < 3) Utilities.sleep(attempt * 5000);
    }
    return false;
  });
}

// 沒設定 LINE 時回 false
function sendDailyLine_(props, todayStr, sharedLines, meLines, wifeLines) {
  var token = props.getProperty("LINE_TOKEN");
  var myId = props.getProperty("LINE_MY_ID");
  var wifeId = props.getProperty("LINE_WIFE_ID");
  if (!token || !myId || !wifeId) {
    Logger.log("LINE 設定不完整，請確認 Script Properties 有 LINE_TOKEN / LINE_MY_ID / LINE_WIFE_ID");
    return false;
  }

  var header = "【每日提醒】\n日期：" + todayStr + "\n\n";

  if (sharedLines.length > 0) {
    var sharedMsg = header + sharedLines.join("\n\n");
    [myId, wifeId].forEach(function (id) {
      sendLinePush_(token, id, sharedMsg);
    });
  }

  if (meLines.length > 0) {
    sendLinePush_(token, myId, "【個人提醒】\n日期：" + todayStr + "\n\n" + meLines.join("\n\n"));
  }

  if (wifeLines.length > 0) {
    sendLinePush_(token, wifeId, "【個人提醒】\n日期：" + todayStr + "\n\n" + wifeLines.join("\n\n"));
  }
  return true;
}

// 桌布用的精簡資料（唯讀）。行程規則與 sendDailyNotifications 一致（排除 hideFromCalendar、展開循環規則並略過例外）。
function getWallpaperData_() {
  var todayStr = Utilities.formatDate(new Date(), TIME_ZONE, "yyyy-MM-dd");
  var y = Number(todayStr.slice(0, 4));
  var m = Number(todayStr.slice(5, 7));
  var daysInMonth = new Date(y, m, 0).getDate();
  var monthPrefix = todayStr.slice(0, 7);

  var events = sheetToObjects(getSheet("Events")).filter(function (e) { return !e.hideFromCalendar; });
  var rules = sheetToObjects(getSheet("RecurringEvents"));
  var skipped = {};
  sheetToObjects(getSheet("RecurringExceptions")).forEach(function (ex) {
    skipped[ex.recurringId + "|" + ex.date] = true;
  });

  var days = {};
  var today = [];
  for (var d = 1; d <= daysInMonth; d++) {
    var ds = monthPrefix + "-" + (d < 10 ? "0" + d : d);
    var dateObj = new Date(ds + "T00:00:00");
    var list = events.filter(function (e) { return e.date === ds; }).map(function (e) {
      return { owner: e.owner, time: e.time, endTime: e.endTime, title: e.title };
    });
    rules.forEach(function (r) {
      if (matchesRecurringRule_(r, dateObj, ds) && !skipped[r.id + "|" + ds]) {
        list.push({ owner: r.owner, time: r.time, endTime: r.endTime, title: r.title });
      }
    });
    if (list.length) days[ds] = list.length;
    if (ds === todayStr) today = sortEventsByTime_(list);
  }

  var holidayDates = {};
  getHolidaysSafe_().forEach(function (h) { holidayDates[h.date] = h.name; });
  var isWorkday = new Date(todayStr + "T00:00:00").getDay() % 6 !== 0 && !holidayDates[todayStr];
  var onTrip = isTripDay_(sheetToObjects(tripsSheet_()), todayStr);
  var trainingActive = trainingActiveOn_(todayStr);

  var logs = sheetToObjects(getSheet("HabitLog"));
  var pausedIds = pausedHabitIds_();
  var habits = sheetToObjects(getSheet("Habits")).filter(function (h) {
    if (h.frequency !== "daily" || pausedIds[String(h.id)]) return false;
    var wd = h.workdaysOnly === true || String(h.workdaysOnly).toUpperCase() === "TRUE";
    return habitActiveToday_(h, isWorkday, onTrip, trainingActive);
  }).map(function (h) {
    var count = 0, exercise = "";
    logs.forEach(function (l) {
      if (l.habitId === h.id && String(l.periodKey) === todayStr) {
        count = Number(l.count) || 0;
        exercise = l.exercise || "";
      }
    });
    var name = h.id === CHALLENGE_HABIT_ID && exercise ? exercise : h.name;
    return { name: name, done: count >= Number(h.target || 1) };
  });

  return {
    today: todayStr,
    holidays: holidayDates,
    days: days,
    events: today,
    pendingHabits: habits.filter(function (h) { return !h.done; }).map(function (h) { return h.name; }),
    habitTotal: habits.length,
  };
}

// 依 time 由早到晚排，全天在前；穩定排序，不改動傳入的陣列。
function sortEventsByTime_(events) {
  return events
    .map(function (e, i) { return { e: e, i: i, t: e.time ? String(e.time) : "" }; })
    .sort(function (a, b) { return a.t < b.t ? -1 : a.t > b.t ? 1 : a.i - b.i; })
    .map(function (x) { return x.e; });
}

function matchesRecurringRule_(rule, dateObj, dateStr) {
  // 有設截止日的話，截止日當天（含）之後就不再出現
  if (rule.endDate && dateStr > String(rule.endDate)) return false;
  if (rule.frequency === "weekly") {
    return dateObj.getDay() === Number(rule.dayOfWeek);
  }
  if (rule.frequency === "monthly") {
    return dateObj.getDate() === Number(rule.dayOfMonth);
  }
  return false;
}

function formatEventLine_(e) {
  var isPet = PET_NAMES.indexOf(e.owner) !== -1;
  var line = (isPet ? "🐾 " + e.owner + "：" : "📅 ") + (e.title || "");
  if (e.time) line += "\n⏰ 時間：" + e.time + (e.endTime ? "–" + e.endTime : "");
  if (e.notes) line += "\n📍 " + e.notes;
  return line;
}

function sendLinePush_(token, userId, text) {
  var options = {
    method: "post",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + token,
    },
    payload: JSON.stringify({
      to: userId,
      messages: [{ type: "text", text: text }],
    }),
  };
  UrlFetchApp.fetch("https://api.line.me/v2/bot/message/push", options);
}


// ====== 同步到 Google 行事曆（單向：App → Google）======
// 目標行事曆是 Script Properties 的 CALENDAR_ID，沒設定＝功能關閉。
// 對帳：比對 App 應有的事件與行事曆上帶標記（tag "dh"）的事件，只做差異；沒標記的事件完全不碰。
// 寫入時只設旗標 CAL_DIRTY，由 calendarSyncTick（每 5 分鐘）對帳；calendarSyncDaily 每天完整對帳，把循環行程的視窗往前滾。

var CAL_TAG = "dh";
var CAL_DURATION_MIN = 60;      // 有時間的事件預設長度（分鐘）
var CAL_PAST_DAYS = 7;          // 對帳視窗：今天往前幾天（更早的不動）
var CAL_RECUR_DAYS = 120;       // 循環行程往後展開幾天
var CAL_ONEOFF_DAYS = 365;      // 一次性事件往後同步幾天
var CAL_OWNER_LABELS = { me: "承承", wife: "君君", shared: "一起" };

function calendarId_() {
  return PropertiesService.getScriptProperties().getProperty("CALENDAR_ID") || "";
}

function markCalendarDirty_() {
  try {
    if (calendarId_()) PropertiesService.getScriptProperties().setProperty("CAL_DIRTY", "1");
  } catch (e) { /* 旗標寫不進去不能影響原本的寫入 */ }
}

// yyyy-MM-dd 加減天數（用 UTC 計算，不受時區影響）
function calAddDays_(dateStr, days) {
  var p = String(dateStr).split("-");
  var d = new Date(Date.UTC(Number(p[0]), Number(p[1]) - 1, Number(p[2]) + days));
  return d.getUTCFullYear() + "-" + ("0" + (d.getUTCMonth() + 1)).slice(-2) + "-" + ("0" + d.getUTCDate()).slice(-2);
}

function calWeekday_(dateStr) {
  var p = String(dateStr).split("-");
  return new Date(Date.UTC(Number(p[0]), Number(p[1]) - 1, Number(p[2]))).getUTCDay();
}

function calTitle_(owner, title) {
  var label = CAL_OWNER_LABELS[owner] || (PET_NAMES.indexOf(owner) !== -1 ? owner : "");
  return (label ? "[" + label + "] " : "") + String(title || "");
}

// HH:mm 加分鐘（不跨日，超過就停在 23:59）
function calAddMinutes_(hhmm, minutes) {
  var p = String(hhmm).split(":");
  var total = Math.min(Number(p[0]) * 60 + Number(p[1]) + minutes, 23 * 60 + 59);
  return ("0" + Math.floor(total / 60)).slice(-2) + ":" + ("0" + (total % 60)).slice(-2);
}

// 事件在 Google 上的結束時間：有填就用，沒填用預設長度；全天事件（沒開始時間）沒有結束時間
function calEndTime_(time, endTime) {
  if (!time) return "";
  return endTime ? String(endTime) : calAddMinutes_(time, CAL_DURATION_MIN);
}

// 純函式：App 裡「應該出現在 Google 行事曆上」的事件清單。
// 回傳 [{ key, title, date, time, description }]；time 為空 = 全天事件。
function desiredCalendarEvents_(events, rules, exceptions, todayStr, trips) {
  var out = [];
  var from = calAddDays_(todayStr, -CAL_PAST_DAYS);
  var oneOffTo = calAddDays_(todayStr, CAL_ONEOFF_DAYS);
  var recurTo = calAddDays_(todayStr, CAL_RECUR_DAYS);

  (events || []).forEach(function (e) {
    var hidden = e.hideFromCalendar === true || e.hideFromCalendar === "TRUE" || e.hideFromCalendar === "true";
    var date = String(e.date || "");
    if (hidden || !e.id || date < from || date > oneOffTo) return;
    out.push({ key: "e:" + e.id, title: calTitle_(e.owner, e.title), date: date, time: e.time ? String(e.time) : "", endTime: calEndTime_(e.time, e.endTime), description: String(e.notes || "") });
  });

  // 旅遊／寵物外宿：跨天的全天事件（endDate＝結束日含當天，單日時留空）
  (trips || []).forEach(function (t) {
    var start = String(t.date || ""), end = String(t.endDate || start);
    if (!t.id || !start || end < from || start > oneOffTo) return;
    out.push({ key: "t:" + t.id, title: calTitle_(t.owner, t.title), date: start, endDate: end > start ? end : "", time: "", endTime: "", description: String(t.notes || "") });
  });

  var skipped = {};
  (exceptions || []).forEach(function (x) { skipped[x.recurringId + "|" + x.date] = true; });
  (rules || []).forEach(function (r) {
    if (!r.id) return;
    for (var d = from; d <= recurTo; d = calAddDays_(d, 1)) {
      if (r.endDate && d > String(r.endDate)) break;
      var hit = r.frequency === "weekly" ? calWeekday_(d) === Number(r.dayOfWeek)
        : r.frequency === "monthly" ? Number(d.slice(8, 10)) === Number(r.dayOfMonth) : false;
      if (!hit || skipped[r.id + "|" + d]) continue;
      out.push({ key: "r:" + r.id + ":" + d, title: calTitle_(r.owner, r.title), date: d, time: r.time ? String(r.time) : "", endTime: calEndTime_(r.time, r.endTime), description: String(r.notes || "") });
    }
  });
  return out;
}

// 純函式：期望清單 vs 行事曆上帶標記的現有事件（[{key, title, date, time, description, ref}]）→ 要做的差異。
// 同一個 key 在行事曆上出現多次（不該發生）時，多的算要刪除。
function planCalendarSync_(desired, existing) {
  var byKey = {};
  var plan = { create: [], update: [], del: [], unchanged: 0 };
  (existing || []).forEach(function (ex) {
    if (byKey[ex.key]) plan.del.push(ex); else byKey[ex.key] = ex;
  });
  var wanted = {};
  (desired || []).forEach(function (d) {
    wanted[d.key] = true;
    var ex = byKey[d.key];
    if (!ex) { plan.create.push(d); return; }
    var same = ex.title === d.title && ex.date === d.date && (ex.endDate || "") === (d.endDate || "") && ex.time === d.time && ex.endTime === d.endTime && ex.description === d.description;
    if (same) plan.unchanged++; else plan.update.push({ existing: ex, desired: d });
  });
  Object.keys(byKey).forEach(function (k) { if (!wanted[k]) plan.del.push(byKey[k]); });
  return plan;
}

// ---- 以下碰 CalendarApp，薄薄一層（測試時用假的 cal 物件） ----

function calStart_(d) {
  return new Date(d.date + "T" + d.time + ":00+08:00"); // 台灣沒有日光節約，固定 +08:00
}

function calEnd_(d) {
  return new Date(d.date + "T" + d.endTime + ":00+08:00");
}

function calDay_(dateStr) {
  var p = dateStr.split("-");
  return new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2])); // 全天事件用「日期」，依腳本時區
}

function readExistingCalendarEvents_(cal, todayStr) {
  var from = calDay_(calAddDays_(todayStr, -CAL_PAST_DAYS));
  var to = calDay_(calAddDays_(todayStr, CAL_ONEOFF_DAYS + 2));
  var out = [];
  cal.getEvents(from, to).forEach(function (ev) {
    var key = ev.getTag(CAL_TAG);
    if (!key) return; // 不是本 App 同步出去的，不碰
    var allDay = ev.isAllDayEvent();
    var startDay = allDay ? Utilities.formatDate(ev.getAllDayStartDate(), Session.getScriptTimeZone(), "yyyy-MM-dd") : "";
    // 全天事件的結束日在 Google 是「不含」的（隔天 0 點），換成含當天；單日留空
    var lastDay = allDay ? calAddDays_(Utilities.formatDate(ev.getAllDayEndDate(), Session.getScriptTimeZone(), "yyyy-MM-dd"), -1) : "";
    out.push({
      key: key,
      title: ev.getTitle(),
      endDate: allDay && lastDay > startDay ? lastDay : "",
      date: allDay ? startDay : Utilities.formatDate(ev.getStartTime(), TIME_ZONE, "yyyy-MM-dd"),
      time: allDay ? "" : Utilities.formatDate(ev.getStartTime(), TIME_ZONE, "HH:mm"),
      endTime: allDay ? "" : Utilities.formatDate(ev.getEndTime(), TIME_ZONE, "HH:mm"),
      description: ev.getDescription() || "",
      ref: ev,
    });
  });
  return out;
}

function createCalendarEvent_(cal, d) {
  var ev;
  if (d.time) {
    ev = cal.createEvent(d.title, calStart_(d), calEnd_(d), { description: d.description });
  } else {
    ev = d.endDate
      ? cal.createAllDayEvent(d.title, calDay_(d.date), calDay_(calAddDays_(d.endDate, 1)), { description: d.description }) // 結束日在 Google 是「不含」
      : cal.createAllDayEvent(d.title, calDay_(d.date), { description: d.description });
  }
  ev.setTag(CAL_TAG, d.key);
  return ev;
}

function applyCalendarPlan_(cal, plan) {
  plan.create.forEach(function (d) { createCalendarEvent_(cal, d); });
  plan.update.forEach(function (u) {
    var ex = u.existing, d = u.desired;
    if (!!ex.time !== !!d.time) { // 全天 ↔ 定時 互換：刪掉重建
      ex.ref.deleteEvent();
      createCalendarEvent_(cal, d);
      return;
    }
    ex.ref.setTitle(d.title);
    ex.ref.setDescription(d.description);
    if (d.time) {
      ex.ref.setTime(calStart_(d), calEnd_(d));
    } else if (ex.date !== d.date || (ex.endDate || "") !== (d.endDate || "")) {
      if (d.endDate) ex.ref.setAllDayDates(calDay_(d.date), calDay_(calAddDays_(d.endDate, 1)));
      else ex.ref.setAllDayDate(calDay_(d.date));
    }
  });
  plan.del.forEach(function (ex) { ex.ref.deleteEvent(); });
}

function summarizePlan_(plan, dryRun) {
  var short = function (d) { return d.date + (d.endDate ? "～" + d.endDate : "") + (d.time ? " " + d.time + (d.endTime ? "–" + d.endTime : "") : "") + " " + d.title; };
  return {
    dryRun: !!dryRun,
    created: plan.create.length, updated: plan.update.length, deleted: plan.del.length, unchanged: plan.unchanged,
    preview: {
      create: plan.create.slice(0, 30).map(short),
      update: plan.update.slice(0, 30).map(function (u) { return short(u.desired); }),
      del: plan.del.slice(0, 30).map(short),
    },
  };
}

// 對帳（cal 可注入，測試用）。dryRun 只算不動。
function reconcileWith_(cal, data, todayStr, dryRun) {
  var desired = desiredCalendarEvents_(data.events, data.rules, data.exceptions, todayStr, data.trips);
  var existing = readExistingCalendarEvents_(cal, todayStr);
  var plan = planCalendarSync_(desired, existing);
  // 保險：資料沒確認讀取正常（data.verified）、desired 全空卻要刪一堆事件時中止，避免清空行事曆。
  if (!dryRun && !data.verified && !desired.length && plan.del.length > 5) throw new Error("對帳會刪除全部 " + plan.del.length + " 個事件，疑似資料表讀取異常，已中止");
  if (!dryRun) applyCalendarPlan_(cal, plan);
  return summarizePlan_(plan, dryRun);
}

function reconcileCalendar_(dryRun) {
  var id = calendarId_();
  if (!id) throw new Error("還沒設定 CALENDAR_ID（Apps Script 指令碼屬性）");
  var cal = CalendarApp.getCalendarById(id);
  if (!cal) throw new Error("找不到這個行事曆，請確認 CALENDAR_ID，以及這個帳號有編輯權限");
  var props = PropertiesService.getScriptProperties();
  var todayStr = Utilities.formatDate(new Date(), TIME_ZONE, "yyyy-MM-dd");
  var data = {
    events: sheetToObjects(getSheet("Events")),
    rules: sheetToObjects(getSheet("RecurringEvents")),
    exceptions: sheetToObjects(getSheet("RecurringExceptions")),
    trips: sheetToObjects(tripsSheet_()),
  };
  // 三個分頁都找得到、表頭第一格是 id，才算「成功讀到資料」（getSheet 讀不到會直接丟錯，不會走到這裡）
  data.verified = ["Events", "RecurringEvents", "RecurringExceptions"].every(function (n) {
    return getSheet(n).getRange(1, 1).getValue() === "id";
  });
  try {
    var res = reconcileWith_(cal, data, todayStr, dryRun);
    if (!dryRun) {
      props.setProperty("CAL_LAST_SYNC", new Date().toISOString());
      props.deleteProperty("CAL_LAST_ERROR");
      props.deleteProperty("CAL_DIRTY");
    }
    return res;
  } catch (err) {
    if (!dryRun) props.setProperty("CAL_LAST_ERROR", String(err && err.message ? err.message : err));
    throw err;
  }
}

// 網頁用：立即同步（可帶 dryRun=true 先預覽）
function syncCalendarNow(dryRun) {
  return reconcileCalendar_(dryRun === true || dryRun === "true");
}

function getCalendarSyncStatus() {
  var props = PropertiesService.getScriptProperties();
  return {
    enabled: !!calendarId_(),
    dirty: props.getProperty("CAL_DIRTY") === "1",
    lastSyncAt: props.getProperty("CAL_LAST_SYNC") || "",
    lastError: props.getProperty("CAL_LAST_ERROR") || "",
  };
}

// 時間觸發器。沒有走 handleRequest，要自己搶同一把鎖。
function runCalendarSyncSafely_(onlyIfDirty) {
  if (!calendarId_()) return;
  if (onlyIfDirty && PropertiesService.getScriptProperties().getProperty("CAL_DIRTY") !== "1") return;
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return; // 有人正在寫入，下一輪再說
  try {
    reconcileCalendar_(false);
  } catch (err) {
    Logger.log("行事曆同步失敗：" + err);
  } finally {
    lock.releaseLock();
  }
}
function calendarSyncTick() { runCalendarSyncSafely_(true); }
function calendarSyncDaily() { runCalendarSyncSafely_(false); }

// ---- 手動執行的函式 ----
// 退場或重來用：刪掉行事曆上所有帶本 App 標記的事件（手動加的不動）
function clearSyncedCalendarEvents() {
  var cal = CalendarApp.getCalendarById(calendarId_());
  var todayStr = Utilities.formatDate(new Date(), TIME_ZONE, "yyyy-MM-dd");
  var n = 0;
  cal.getEvents(calDay_(calAddDays_(todayStr, -400)), calDay_(calAddDays_(todayStr, 800))).forEach(function (ev) {
    if (ev.getTag(CAL_TAG)) { ev.deleteEvent(); n++; }
  });
  return "已刪除 " + n + " 個同步出去的事件";
}

// ====== 食譜（recipes.html）======
// 欄位與順序寫死，不能改名或調整。
var RECIPE_HEADERS = ["id", "name", "tags", "ingredients", "steps", "notes", "rating", "cookCount", "lastCookedAt", "createdAt"];

function recipeSheet_() {
  return ensureSheet("Recipes", RECIPE_HEADERS);
}

function getRecipes() {
  return sheetToObjects(recipeSheet_());
}

// 標籤：逗號（全形半形都收）分隔，去空白、去重，最多 10 個、每個 ≤20 字，存成 "a,b"
function tagsArg_(v) {
  var raw = v === undefined || v === null ? "" : String(v);
  var seen = {};
  var tags = [];
  raw.split(/[,，、]/).forEach(function (t) {
    t = t.trim();
    if (t === "" || seen[t]) return;
    if (t.length > 20) throw new Error("標籤「" + t.slice(0, 8) + "…」太長（最多 20 字）");
    seen[t] = true;
    tags.push(t);
  });
  if (tags.length > 10) throw new Error("標籤最多 10 個");
  return tags.join(",");
}

function recipeFields_(p) {
  return {
    name: textArg_(p.name, "食譜名稱", { required: true, max: 100 }),
    tags: tagsArg_(p.tags),
    ingredients: textArg_(p.ingredients, "食材", { max: 5000 }),
    steps: textArg_(p.steps, "步驟", { max: 5000 }),
    notes: textArg_(p.notes, "備註", { max: 2000 }),
  };
}

function addRecipe(p) {
  var f = recipeFields_(p);
  appendRowSafe_(recipeSheet_(), [
    Utilities.getUuid(), f.name, f.tags, f.ingredients, f.steps, f.notes,
    0, // rating：0 = 未評分
    0, // cookCount
    "", // lastCookedAt
    new Date(),
  ]);
  return getRecipes();
}

// 編輯只改內容欄位，不動評分與煮過次數
function updateRecipe(p) {
  var id = textArg_(p.id, "食譜", { required: true, max: 100 });
  updateRowByHeaders_("Recipes", id, recipeFields_(p));
  return getRecipes();
}

function findRecipeRow_(id) {
  id = textArg_(id, "食譜", { required: true, max: 100 });
  var sheet = recipeSheet_();
  var values = sheet.getDataRange().getValues();
  for (var i = 1; i < values.length; i++) {
    if (values[i][0] === id) return { sheet: sheet, row: i + 1, values: values[i] };
  }
  throw new Error("找不到這道食譜（可能已經被刪除），請重新整理");
}

function markRecipeCooked(id) {
  var r = findRecipeRow_(id);
  var count = Number(r.values[RECIPE_HEADERS.indexOf("cookCount")]) || 0;
  r.sheet.getRange(r.row, RECIPE_HEADERS.indexOf("cookCount") + 1).setValue(count + 1);
  var today = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "yyyy-MM-dd");
  r.sheet.getRange(r.row, RECIPE_HEADERS.indexOf("lastCookedAt") + 1).setNumberFormat("@").setValue(today); // 純文字，免得被轉成日期
  return getRecipes();
}

function setRecipeRating(id, rating) {
  var n = numArg_(rating, "評分", { int: true, min: 0, max: 5 });
  var r = findRecipeRow_(id);
  r.sheet.getRange(r.row, RECIPE_HEADERS.indexOf("rating") + 1).setValue(n);
  return getRecipes();
}

function deleteRecipe(id) {
  var r = findRecipeRow_(id);
  r.sheet.deleteRow(r.row);
  return getRecipes();
}

// ====== 寵物頁（pets.html）======
// 欄位與順序寫死，不能改名或調整。
var PET_LOG_HEADERS = ["id", "pet", "type", "date", "title", "amount", "note", "sourceEventId", "createdAt", "finishedAt"];
var PET_LOG_TYPES = ["food", "litter", "vet", "medicine", "grooming", "daycare", "other"];
var PET_SKIP_HEADERS = ["id", "eventId", "createdAt"];

function petLogSheet_() {
  return ensureSheet("PetLog", PET_LOG_HEADERS);
}

function getPetData() {
  return {
    log: sheetToObjects(petLogSheet_()),
    labs: sheetToObjects(ensureSheet("PetLabs", PET_LAB_HEADERS)),
    prefs: sheetToObjects(ensureSheet("PetLabPrefs", PET_LAB_PREF_HEADERS)),
    skipped: sheetToObjects(ensureSheet("PetSkipped", PET_SKIP_HEADERS)),
  };
}

// 首頁紅點用（比 getPetData 輕）：已登記的來源事件 id、按過「略過」的事件 id
function getPetPendingInfo() {
  var done = [];
  var logValues = petLogSheet_().getDataRange().getValues();
  var srcCol = logValues[0].indexOf("sourceEventId");
  if (srcCol >= 0) for (var i = 1; i < logValues.length; i++) if (logValues[i][srcCol]) done.push(String(logValues[i][srcCol]));
  var skipValues = ensureSheet("PetSkipped", PET_SKIP_HEADERS).getDataRange().getValues();
  var evCol = skipValues[0].indexOf("eventId");
  var skipped = [];
  if (evCol >= 0) for (var j = 1; j < skipValues.length; j++) if (skipValues[j][evCol]) skipped.push(String(skipValues[j][evCol]));
  return { done: done, skipped: skipped };
}

// 待登記清單裡「這些不用登記」：記下事件 id，之後不再列出（原事件不動）
function skipPetEvents(ids) {
  if (typeof ids === "string") {
    try { ids = JSON.parse(ids); } catch (e) { throw new Error("略過清單格式錯誤"); }
  }
  if (!ids || !ids.length) throw new Error("沒有要略過的項目");
  if (ids.length > 300) throw new Error("一次最多略過 300 筆");
  var clean = ids.map(function (id) { return textArg_(id, "事件", { required: true, max: 100 }); });
  var sheet = ensureSheet("PetSkipped", PET_SKIP_HEADERS);
  var values = sheet.getDataRange().getValues();
  var evCol = values[0].indexOf("eventId");
  var have = {};
  for (var i = 1; i < values.length; i++) have[String(values[i][evCol])] = true;
  clean.forEach(function (id) {
    if (have[id]) return;
    have[id] = true;
    appendRowSafe_(sheet, [Utilities.getUuid(), id, new Date()]);
  });
  return getPetData();
}

function petLogFields_(p) {
  return {
    pet: enumArg_(p.pet, "寵物", PET_NAMES),
    type: enumArg_(p.type, "類型", PET_LOG_TYPES),
    date: dateArg_(p.date, "紀錄"),
    title: textArg_(p.title, "品項／原因", { required: true, max: 100 }),
    amount: numArg_(p.amount, "金額", { emptyValue: "", min: 0 }),
    note: textArg_(p.note, "備註", { max: 500 }),
  };
}

// 依表頭名稱放值（沒有 finishedAt 欄也能寫入）
function appendPetLogRow_(sheet, f, sourceEventId) {
  var headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  var vals = {
    id: Utilities.getUuid(), pet: f.pet, type: f.type, date: f.date, title: f.title, amount: f.amount,
    note: f.note, sourceEventId: sourceEventId || "", createdAt: new Date(), finishedAt: "",
  };
  appendRowSafe_(sheet, headers.map(function (h) { return Object.prototype.hasOwnProperty.call(vals, h) ? vals[h] : ""; }));
}

function addPetLog(p) {
  var f = petLogFields_(p);
  // 從循環行程的某一次記進來時帶 sourceEventId（rec_規則id_日期），同一次不能記兩遍
  var src = textArg_(p.sourceEventId, "來源", { max: 100 });
  if (src && petLogHasSource_(src)) throw new Error("這一次已經登記到寵物紀錄了");
  appendPetLogRow_(petLogSheet_(), f, src);
  return getPetData();
}

function updatePetLog(p) {
  petLogSheet_(); // 確保分頁存在（updateRowByHeaders_ 用 getSheet）
  updateRowByHeaders_("PetLog", textArg_(p.id, "紀錄", { required: true, max: 100 }), petLogFields_(p));
  return getPetData();
}

// 標記用完日（飼料、罐罐、貓砂用）；空白＝清除（還沒用完）。用完日不能早於購買日
function setPetLogFinished(id, finishedAt) {
  id = textArg_(id, "紀錄", { required: true, max: 100 });
  var day = dateArg_(finishedAt, "用完", { optional: true });
  var sheet = petLogSheet_();
  var values = sheet.getDataRange().getValues();
  var headers = values[0];
  var col = headers.indexOf("finishedAt");
  if (col < 0) throw new Error("PetLog 分頁缺少 finishedAt 欄，請先在表頭最後面補上 finishedAt");
  var dateCol = headers.indexOf("date");
  for (var i = 1; i < values.length; i++) {
    if (values[i][0] !== id) continue;
    var bought = normalizeDateCell_(values[i][dateCol]);
    if (day && day < bought) throw new Error("用完日不能早於購買日（" + bought + "）");
    sheet.getRange(i + 1, col + 1).setNumberFormat("@").setValue(day);
    return getPetData();
  }
  throw new Error("找不到這筆紀錄（可能已經被刪除），請重新整理");
}

function deletePetLog(id) {
  id = textArg_(id, "紀錄", { required: true, max: 100 });
  var sheet = petLogSheet_();
  var values = sheet.getDataRange().getValues();
  for (var i = values.length - 1; i >= 1; i--) {
    if (values[i][0] === id) {
      sheet.deleteRow(i + 1);
      break;
    }
  }
  return getPetData();
}

// 寵物事件搬進 PetLog：[{eventId, pet, type, date, title, amount, note}]。
// 全部驗證過才寫；sourceEventId 已存在的略過。原事件不動。
function importPetEvents(items) {
  if (typeof items === "string") {
    try { items = JSON.parse(items); } catch (e) { throw new Error("搬移資料格式錯誤"); }
  }
  if (!items || !items.length) throw new Error("沒有要搬移的項目");
  if (items.length > 300) throw new Error("一次最多搬 300 筆");
  var parsed = items.map(function (it) {
    return { eventId: textArg_(it.eventId, "來源事件", { required: true, max: 100 }), fields: petLogFields_(it) };
  });
  var sheet = petLogSheet_();
  var values = sheet.getDataRange().getValues();
  var srcCol = PET_LOG_HEADERS.indexOf("sourceEventId");
  var have = {};
  for (var i = 1; i < values.length; i++) if (values[i][srcCol]) have[String(values[i][srcCol])] = true;
  parsed.forEach(function (x) {
    if (have[x.eventId]) return;
    have[x.eventId] = true;
    appendPetLogRow_(sheet, x.fields, x.eventId);
  });
  return getPetData();
}

// ====== 寵物驗血（PetLabs／PetLabPrefs）======
// 一個項目一列，自帶那份報告上印的參考範圍（寵物的範圍依物種與檢驗所不同，不寫死）。
var PET_LAB_HEADERS = ["id", "pet", "date", "name", "value", "unit", "refLow", "refHigh", "createdAt"];
var PET_LAB_PREF_HEADERS = ["id", "pet", "name", "mode", "refLow", "refHigh", "note", "createdAt"];
var PET_LAB_PREF_MODES = ["ok", "range"];

// 整批驗證（任何一筆不合格就丟錯，呼叫端要在寫入任何東西之前先呼叫）。回傳 [{name, value, unit, low, high}]
function normalizePetLabItems_(items) {
  if (typeof items === "string") {
    try { items = JSON.parse(items); } catch (e) { throw new Error("驗血項目格式錯誤"); }
  }
  if (!items || !items.length) throw new Error("至少要有一個項目");
  if (items.length > 80) throw new Error("一次最多 80 個項目");
  var seen = {};
  return items.map(function (it) {
    var name = textArg_(it.name, "項目名稱", { required: true, max: 40 });
    if (seen[name]) throw new Error("項目「" + name + "」重複了");
    seen[name] = true;
    var low = numArg_(it.refLow, name + " 參考下限", { emptyValue: "" });
    var high = numArg_(it.refHigh, name + " 參考上限", { emptyValue: "" });
    if (low !== "" && high !== "" && low > high) throw new Error(name + " 的參考下限不能大於上限");
    return { name: name, value: numArg_(it.value, name + " 的數值"), unit: textArg_(it.unit, name + " 的單位", { max: 20 }), low: low, high: high };
  });
}

function addPetLabEntry(p) {
  var pet = enumArg_(p.pet, "寵物", PET_NAMES);
  var date = dateArg_(p.date, "驗血");
  var items = normalizePetLabItems_(p.items);
  var sheet = ensureSheet("PetLabs", PET_LAB_HEADERS);
  var values = sheet.getDataRange().getValues();
  var headers = values[0];
  var col = function (h) { return headers.indexOf(h); };
  ["pet", "date", "name", "value", "unit", "refLow", "refHigh"].forEach(function (h) {
    if (col(h) < 0) throw new Error("PetLabs 缺少欄位 " + h + "，請先在表頭補上");
  });
  items.forEach(function (x) {
    // 同一隻同一天同名稱：更新那一列（同一份報告重貼不會重複）
    for (var i = 1; i < values.length; i++) {
      if (String(values[i][col("pet")]) === pet && normalizeDateCell_(values[i][col("date")]) === date && String(values[i][col("name")]) === x.name) {
        sheet.getRange(i + 1, col("value") + 1).setValue(x.value);
        setTextSafe_(sheet.getRange(i + 1, col("unit") + 1), x.unit);
        sheet.getRange(i + 1, col("refLow") + 1).setValue(x.low);
        sheet.getRange(i + 1, col("refHigh") + 1).setValue(x.high);
        return;
      }
    }
    var vals = { id: Utilities.getUuid(), pet: pet, date: date, name: x.name, value: x.value, unit: x.unit, refLow: x.low, refHigh: x.high, createdAt: new Date() };
    appendRowSafe_(sheet, headers.map(function (h) { return Object.prototype.hasOwnProperty.call(vals, h) ? vals[h] : ""; }));
  });
  return getPetData();
}

function deletePetLabDay(pet, date) {
  pet = enumArg_(pet, "寵物", PET_NAMES);
  date = dateArg_(date, "驗血");
  var sheet = ensureSheet("PetLabs", PET_LAB_HEADERS);
  var values = sheet.getDataRange().getValues();
  var headers = values[0];
  var petCol = headers.indexOf("pet"), dateCol = headers.indexOf("date");
  for (var i = values.length - 1; i >= 1; i--) {
    if (String(values[i][petCol]) === pet && normalizeDateCell_(values[i][dateCol]) === date) sheet.deleteRow(i + 1);
  }
  return getPetData();
}

// 個人化設定：mode=ok「醫師說無妨」（照樣顯示偏高／偏低，但不當警示）、mode=range 自訂這隻的範圍（取代報告上的範圍）。
// 同一隻同一個項目只有一筆，重設就更新。
function setPetLabPref(p) {
  var pet = enumArg_(p.pet, "寵物", PET_NAMES);
  var name = textArg_(p.name, "項目名稱", { required: true, max: 40 });
  var mode = enumArg_(p.mode, "設定類型", PET_LAB_PREF_MODES);
  var low = numArg_(p.refLow, "範圍下限", { emptyValue: "" });
  var high = numArg_(p.refHigh, "範圍上限", { emptyValue: "" });
  if (mode === "range" && low === "" && high === "") throw new Error("自訂範圍至少要填下限或上限");
  if (low !== "" && high !== "" && low > high) throw new Error("範圍下限不能大於上限");
  if (mode === "ok") { low = ""; high = ""; }
  var note = textArg_(p.note, "備註", { max: 200 });
  var sheet = ensureSheet("PetLabPrefs", PET_LAB_PREF_HEADERS);
  var values = sheet.getDataRange().getValues();
  var headers = values[0];
  var vals = { pet: pet, name: name, mode: mode, refLow: low, refHigh: high, note: note };
  for (var i = 1; i < values.length; i++) {
    if (String(values[i][headers.indexOf("pet")]) === pet && String(values[i][headers.indexOf("name")]) === name) {
      Object.keys(vals).forEach(function (h) {
        if (headers.indexOf(h) < 0) return;
        var r = sheet.getRange(i + 1, headers.indexOf(h) + 1);
        if (typeof vals[h] === "string") setTextSafe_(r, vals[h]); else r.setValue(vals[h]);
      });
      return getPetData();
    }
  }
  vals.id = Utilities.getUuid();
  vals.createdAt = new Date();
  appendRowSafe_(sheet, headers.map(function (h) { return Object.prototype.hasOwnProperty.call(vals, h) ? vals[h] : ""; }));
  return getPetData();
}

function clearPetLabPref(pet, name) {
  pet = enumArg_(pet, "寵物", PET_NAMES);
  name = textArg_(name, "項目名稱", { required: true, max: 40 });
  var sheet = ensureSheet("PetLabPrefs", PET_LAB_PREF_HEADERS);
  var values = sheet.getDataRange().getValues();
  var headers = values[0];
  for (var i = values.length - 1; i >= 1; i--) {
    if (String(values[i][headers.indexOf("pet")]) === pet && String(values[i][headers.indexOf("name")]) === name) sheet.deleteRow(i + 1);
  }
  return getPetData();
}

// ====== 睡眠（SleepLog）======
// 一天一列，date＝起床那天；重送＝覆蓋。
// 時數由後端算：從入睡（沒填用上床）到起床，起床不晚於起點視為跨午夜。
// 時間存純文字 HH:mm，避免被 Sheets 轉型。
var SLEEP_HEADERS = ["id", "date", "bedtime", "sleepTime", "wakeTime", "hours", "quality", "energy", "cpap", "nap", "note", "createdAt"];
var SLEEP_CPAP = ["yes", "no"];

function sleepSheet_() {
  return ensureSheet("SleepLog", SLEEP_HEADERS);
}

function hhmmToMinutes_(t) {
  var m = /^(\d{2}):(\d{2})$/.exec(String(t));
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

// 起點到起床的時數（小數兩位）；起床 <= 起點視為跨午夜。兩者相同＝0 小時不合理，丟錯。
function sleepHours_(startHHmm, wakeHHmm) {
  var a = hhmmToMinutes_(startHHmm), b = hhmmToMinutes_(wakeHHmm);
  if (a === null || b === null) throw new Error("睡眠時間格式錯誤（要 HH:mm）");
  var diff = b - a;
  if (diff <= 0) diff += 24 * 60;
  if (diff === 0 || diff > 16 * 60) throw new Error("睡眠時數不合理（超過 16 小時），請確認上床與起床時間");
  return Math.round((diff / 60) * 100) / 100;
}

function sleepFields_(p) {
  var bed = timeArg_(p.bedtime, "上床");
  var wake = timeArg_(p.wakeTime, "起床");
  if (!bed) throw new Error("上床時間不能空白");
  if (!wake) throw new Error("起床時間不能空白");
  var asleep = timeArg_(p.sleepTime, "入睡");
  var start = asleep || bed;
  return {
    date: dateArg_(p.date, "睡眠"),
    bedtime: bed,
    sleepTime: asleep,
    wakeTime: wake,
    hours: sleepHours_(start, wake),
    quality: numArg_(p.quality, "睡眠品質", { emptyValue: "", int: true, min: 1, max: 5 }),
    energy: numArg_(p.energy, "白天精神", { emptyValue: "", int: true, min: 1, max: 10 }),
    cpap: enumArg_(p.cpap, "CPAP", SLEEP_CPAP, { emptyValue: "" }),
    // 使用者的習慣是每天都會打瞌睡：沒給＝有，明確給 false 才是沒有
    nap: p.nap === undefined || p.nap === null || p.nap === "" ? true : boolArg_(p.nap),
    note: textArg_(p.note, "備註", { max: 200 }),
  };
}

function getSleepData() {
  return sheetToObjects(sleepSheet_());
}

function addSleep(p) {
  writeSleep_(sleepFields_(p));
  return getSleepData();
}

// 寫入（或覆蓋同一天）一列睡眠；呼叫端已驗證過欄位並持有全域鎖
function writeSleep_(f) {
  var sheet = sleepSheet_();
  var values = sheet.getDataRange().getValues();
  var headers = values[0];
  var dateCol = headers.indexOf("date");
  var existingRow = 0;
  for (var i = 1; i < values.length; i++) {
    if (normalizeDateCell_(values[i][dateCol]) === f.date) { existingRow = i + 1; break; }
  }
  var row = headers.map(function (h) {
    if (h === "id") return existingRow ? values[existingRow - 1][headers.indexOf("id")] : Utilities.getUuid();
    if (h === "createdAt") return existingRow ? values[existingRow - 1][headers.indexOf("createdAt")] : new Date();
    return Object.prototype.hasOwnProperty.call(f, h) ? f[h] : "";
  });
  var r = existingRow || sheet.getLastRow() + 1;
  // 日期與時間欄先設成純文字格式，避免被轉型；備註若以 = + - @ 開頭也一併防護
  row.forEach(function (v, idx) {
    var h = headers[idx];
    if (h === "date" || h === "bedtime" || h === "sleepTime" || h === "wakeTime" || needsTextGuard_(v)) sheet.getRange(r, idx + 1).setNumberFormat("@");
  });
  sheet.getRange(r, 1, 1, row.length).setValues([row]);
}

function deleteSleep(id) {
  id = textArg_(id, "睡眠紀錄", { required: true, max: 100 });
  sleepSheet_(); // 確保分頁存在
  deleteRowById_("SleepLog", id);
  return getSleepData();
}

// ====== 飲食（MealLog）與「今日健康」單一入口 ======
// addDailyHealth 一次送 sleep、weight、meals 等（至少一項），全部驗證過才寫。
// 體重寫進 InBody（同天合併）；成功後幫「今日健康」打卡。
var MEAL_HEADERS = ["id", "date", "meal", "desc", "protein", "kcal", "eatOut", "sugarDrink", "note", "complete", "createdAt"];
var MEAL_TYPES = ["breakfast", "lunch", "dinner", "snack"];
var HEALTH_HABIT_ID = "daily-health"; // Habits 分頁裡「今日健康」那一列的 id（要手動在 Sheet 加一列，見 README）

function mealSheet_() {
  return ensureSheet("MealLog", MEAL_HEADERS);
}

function getMealData() {
  return sheetToObjects(mealSheet_());
}

function mealFields_(m, date) {
  m = m || {};
  var f = {
    date: date,
    meal: enumArg_(m.meal, "餐別", MEAL_TYPES),
    desc: textArg_(m.desc, "餐點描述", { required: true, max: 300 }),
    protein: numArg_(m.protein, "蛋白質", { emptyValue: "", min: 0, max: 500 }),
    kcal: numArg_(m.kcal, "熱量", { emptyValue: "", min: 0, max: 6000 }),
    eatOut: boolArg_(m.eatOut),
    sugarDrink: boolArg_(m.sugarDrink),
    note: textArg_(m.note, "備註", { max: 200 }),
  };
  return f;
}

function parseJsonArg_(v, label) {
  if (typeof v !== "string") return v;
  if (v.trim() === "") return undefined;
  try { return JSON.parse(v); } catch (e) { throw new Error(label + "資料格式錯誤"); }
}

function getDailyHealth() {
  return { sleep: getSleepData(), meals: getMealData(), exercise: getExerciseData() };
}

// ====== 每週回顧的教練備註（WeekReview）======
var WEEK_REVIEW_HEADERS = ["id", "weekStart", "note", "createdAt"];

function weekReviewSheet_() {
  return ensureSheet("WeekReview", WEEK_REVIEW_HEADERS);
}

function getWeekReviews() {
  return sheetToObjects(weekReviewSheet_());
}

// weekStart 必須是週一；備註空白＝刪除那一週的備註
function addWeekReview(p) {
  var weekStart = dateArg_(p.weekStart, "週起始");
  var d = new Date(Number(weekStart.slice(0, 4)), Number(weekStart.slice(5, 7)) - 1, Number(weekStart.slice(8, 10)));
  if (d.getDay() !== 1) throw new Error("週起始日必須是星期一");
  var note = textArg_(p.note, "備註", { max: 2000 });
  var sheet = weekReviewSheet_();
  var values = sheet.getDataRange().getValues();
  var headers = values[0];
  var wc = headers.indexOf("weekStart");
  for (var i = values.length - 1; i >= 1; i--) {
    if (normalizeDateCell_(values[i][wc]) === weekStart) sheet.deleteRow(i + 1);
  }
  if (note !== "") {
    var vals = { id: Utilities.getUuid(), weekStart: weekStart, note: note, createdAt: new Date() };
    var row = headers.map(function (h) { return Object.prototype.hasOwnProperty.call(vals, h) ? vals[h] : ""; });
    var r = sheet.getLastRow() + 1;
    row.forEach(function (v, idx) {
      if (headers[idx] === "weekStart" || needsTextGuard_(v)) sheet.getRange(r, idx + 1).setNumberFormat("@");
    });
    sheet.getRange(r, 1, 1, row.length).setValues([row]);
  }
  return getWeekReviews();
}

// ====== 運動（ExerciseLog）======
// 運動消耗只是參考（估計值），不會加進每日熱量預算；沒記的日子是「未記錄」。
var EXERCISE_HEADERS = ["id", "date", "type", "minutes", "rpe", "kcal", "note", "createdAt"];
var EXERCISE_TYPES = ["pickleball", "lowimpact", "strength", "walk", "other"];

function exerciseSheet_() {
  return ensureSheet("ExerciseLog", EXERCISE_HEADERS);
}

function getExerciseData() {
  return sheetToObjects(exerciseSheet_());
}

function exerciseFields_(x, date) {
  x = x || {};
  return {
    date: date,
    type: enumArg_(x.type, "運動類型", EXERCISE_TYPES),
    minutes: numArg_(x.minutes, "運動時間（分鐘）", { int: true, min: 1, max: 600 }),
    rpe: numArg_(x.rpe, "自覺強度", { emptyValue: "", int: true, min: 1, max: 10 }),
    kcal: numArg_(x.kcal, "運動消耗", { emptyValue: "", min: 0, max: 5000 }),
    note: textArg_(x.note, "運動備註", { max: 200 }),
  };
}

function writeExercise_(date, fs) {
  var sheet = exerciseSheet_();
  var values = sheet.getDataRange().getValues();
  var headers = values[0];
  var dc = headers.indexOf("date"), tc = headers.indexOf("type");
  var replacing = {};
  fs.forEach(function (f) { replacing[f.type] = true; });
  for (var i = values.length - 1; i >= 1; i--) {
    if (normalizeDateCell_(values[i][dc]) === date && replacing[String(values[i][tc])]) sheet.deleteRow(i + 1);
  }
  fs.forEach(function (f) {
    var vals = Object.assign({ id: Utilities.getUuid(), createdAt: new Date() }, f);
    var row = headers.map(function (h) { return Object.prototype.hasOwnProperty.call(vals, h) ? vals[h] : ""; });
    var r = sheet.getLastRow() + 1;
    row.forEach(function (v, idx) {
      if (headers[idx] === "date" || needsTextGuard_(v)) sheet.getRange(r, idx + 1).setNumberFormat("@");
    });
    sheet.getRange(r, 1, 1, row.length).setValues([row]);
  });
}

function deleteExercise(id) {
  id = textArg_(id, "運動紀錄", { required: true, max: 100 });
  exerciseSheet_();
  deleteRowById_("ExerciseLog", id);
  return getExerciseData();
}

// 「這天的餐都記完了」：同一天所有餐點列寫同一個值
function setMealsComplete_(date, flag) {
  var sheet = mealSheet_();
  var values = sheet.getDataRange().getValues();
  var headers = values[0];
  var dc = headers.indexOf("date"), cc = headers.indexOf("complete");
  if (cc < 0) return;
  for (var i = 1; i < values.length; i++) {
    if (normalizeDateCell_(values[i][dc]) === date) sheet.getRange(i + 1, cc + 1).setValue(flag);
  }
}

function addDailyHealth(p) {
  var date = dateArg_(p.date, "");
  var sleep = parseJsonArg_(p.sleep, "睡眠");
  var meals = parseJsonArg_(p.meals, "餐點");
  var weightRaw = p.weight;
  var hasSleep = !!(sleep && (sleep.bedtime || sleep.wakeTime));
  var weight = numArg_(weightRaw, "體重", { emptyValue: "", min: 20, max: 400 });
  var hasWeight = weight !== "";
  var hasMeals = !!(meals && meals.length);
  var exercise = parseJsonArg_(p.exercise, "運動");
  var hasExercise = !!(exercise && exercise.length);
  if (!hasSleep && !hasWeight && !hasMeals && !hasExercise) throw new Error("睡眠、體重、餐點、運動至少要填一項");
  if (exercise && exercise.length > 6) throw new Error("一天最多 6 筆運動");
  var hasCompleteParam = p.mealsComplete !== undefined && p.mealsComplete !== "";
  var mealsComplete = boolArg_(p.mealsComplete);
  if (meals && meals.length > 12) throw new Error("一天最多 12 筆餐點");
  // 先全部驗證，過了才寫（任何一項有問題整份不寫）
  var sleepF = hasSleep ? sleepFields_(Object.assign({}, sleep, { date: date })) : null;
  var mealFs = hasMeals ? meals.map(function (m) { return mealFields_(m, date); }) : [];
  var seen = {};
  mealFs.forEach(function (f) {
    if (f.meal === "snack") return;
    if (seen[f.meal]) throw new Error("同一天的" + f.meal + "不能重複，請合併成一筆");
    seen[f.meal] = true;
  });
  var exFs = hasExercise ? exercise.map(function (x) { return exerciseFields_(x, date); }) : [];
  var exSeen = {};
  exFs.forEach(function (f) {
    if (exSeen[f.type]) throw new Error("同一天同一種運動不能重複，請合併成一筆");
    exSeen[f.type] = true;
  });
  if (hasWeight) {
    // 先檢查 InBody 缺欄位，避免睡眠寫了體重卻失敗
    var ibHeaders = getSheet("InBody").getRange(1, 1, 1, getSheet("InBody").getLastColumn()).getValues()[0];
    if (ibHeaders.indexOf("weight") < 0) throw new Error("InBody 缺少欄位 weight，請先在表頭補上");
  }
  if (sleepF) writeSleep_(sleepF);
  if (hasWeight) {
    var created = upsertHealthRow_("InBody", INBODY_FIELDS, { date: date, weight: weight });
    if (created) {
      try { markHabitProgress_(BODY_HABIT_ID, date); } catch (e) { Logger.log("週活動打卡失敗：" + e.message); }
    }
  }
  if (mealFs.length) writeMeals_(date, mealFs);
  if (hasCompleteParam) setMealsComplete_(date, mealsComplete);
  if (exFs.length) writeExercise_(date, exFs);
  try { markHabitProgress_(HEALTH_HABIT_ID, date); } catch (e) { Logger.log("今日健康打卡失敗：" + e.message); }
  return { sleep: getSleepData(), meals: getMealData(), exercise: getExerciseData(), inbody: getInBodyData() };
}

// 同一天送了哪個餐別（含 snack），那個餐別的舊列就整批覆蓋（先刪舊列再新增）；沒送的餐別不動
function writeMeals_(date, mealFs) {
  var sheet = mealSheet_();
  var values = sheet.getDataRange().getValues();
  var headers = values[0];
  var dc = headers.indexOf("date"), mc = headers.indexOf("meal");
  var replacing = {};
  mealFs.forEach(function (f) { replacing[f.meal] = true; });
  for (var i = values.length - 1; i >= 1; i--) {
    if (normalizeDateCell_(values[i][dc]) === date && replacing[String(values[i][mc])]) sheet.deleteRow(i + 1);
  }
  mealFs.forEach(function (f) {
    var vals = Object.assign({ id: Utilities.getUuid(), createdAt: new Date() }, f);
    var row = headers.map(function (h) { return Object.prototype.hasOwnProperty.call(vals, h) ? vals[h] : ""; });
    var r = sheet.getLastRow() + 1;
    row.forEach(function (v, idx) {
      if (headers[idx] === "date" || needsTextGuard_(v)) sheet.getRange(r, idx + 1).setNumberFormat("@");
    });
    sheet.getRange(r, 1, 1, row.length).setValues([row]);
  });
}

function deleteMeal(id) {
  id = textArg_(id, "餐點", { required: true, max: 100 });
  mealSheet_();
  deleteRowById_("MealLog", id);
  return getMealData();
}

// ====== 水電瓦斯分項追蹤（UtilityBills）======
// 只看趨勢，不加進信用卡帳單總額（會重複計算）。
var UTILITY_HEADERS = ["id", "type", "billingMonth", "months", "amount", "note", "createdAt", "usage"];
var UTILITY_TYPES = ["water", "electric", "gas"];

function utilitySheet_() {
  return ensureSheet("UtilityBills", UTILITY_HEADERS);
}

function getUtilityBills() {
  return sheetToObjects(utilitySheet_());
}

function normalizeMonthCell_(v) {
  if (Object.prototype.toString.call(v) === "[object Date]") return Utilities.formatDate(v, TIME_ZONE, "yyyy-MM");
  return String(v);
}

function utilityFields_(p) {
  return {
    type: enumArg_(p.type, "類型", UTILITY_TYPES),
    billingMonth: monthArg_(p.billingMonth, "帳單"),
    months: numArg_(p.months, "計費月數", { int: true, min: 1, max: 12 }),
    amount: numArg_(p.amount, "金額", { emptyValue: "", min: 0 }),
    note: textArg_(p.note, "備註", { max: 100 }),
    usage: numArg_(p.usage, "用量", { emptyValue: "", min: 0 }),
  };
}

// 金額與用量至少要有一個（只有用量＝帳單附註的歷史用量，金額留空）
function utilityHasValue_(f) {
  if (f.amount === "" && f.usage === "") throw new Error("金額和用量至少要填一個");
  return f;
}

// 沒有 usage 欄：沒填用量照常寫；有填就報錯要求補欄位
function utilityFieldsForSheet_(f, headers) {
  if (headers.indexOf("usage") >= 0) return f;
  if (f.usage !== "") throw new Error("UtilityBills 分頁缺少 usage 欄，請先在表頭最後面補上 usage");
  var g = {};
  Object.keys(f).forEach(function (k) { if (k !== "usage") g[k] = f[k]; });
  return g;
}

// 找同類型同月份的那一列（排除 exceptId），回傳列號或 0
function findUtilityRow_(values, headers, type, month, exceptId) {
  var tc = headers.indexOf("type"), mc = headers.indexOf("billingMonth"), ic = headers.indexOf("id");
  for (var i = 1; i < values.length; i++) {
    if (String(values[i][tc]) === type && normalizeMonthCell_(values[i][mc]) === month && values[i][ic] !== exceptId) return i + 1;
  }
  return 0;
}

// 同類型同月份已有就更新那一筆；這次沒給的金額、用量、備註保留原值（要清空請用編輯）
function addUtilityBill(p) {
  var f = utilityHasValue_(utilityFields_(p));
  var sheet = utilitySheet_();
  var values = sheet.getDataRange().getValues();
  var headers = values[0];
  var existing = findUtilityRow_(values, headers, f.type, f.billingMonth, "");
  var writable = utilityFieldsForSheet_(f, headers);
  if (existing) {
    var row = values[existing - 1];
    var changes = {};
    Object.keys(writable).forEach(function (k) { if (writable[k] !== "") changes[k] = writable[k]; });
    // 保留原金額時計費月數也保留，不然每月均攤會算錯
    if (f.amount === "" && row[headers.indexOf("amount")] !== "") delete changes.months;
    updateRowByHeaders_("UtilityBills", row[headers.indexOf("id")], changes);
    return getUtilityBills();
  }
  var vals = { id: Utilities.getUuid(), type: f.type, billingMonth: f.billingMonth, months: f.months, amount: f.amount, note: f.note, createdAt: new Date(), usage: f.usage };
  appendRowSafe_(sheet, headers.map(function (h) { return Object.prototype.hasOwnProperty.call(vals, h) ? vals[h] : ""; }));
  return getUtilityBills();
}

// 批次新增：全部驗證過才寫；同批重複就整批不寫，已有的同類型同月份＝更新
function addUtilityBills(items) {
  if (typeof items === "string") {
    try { items = JSON.parse(items); } catch (e) { throw new Error("匯入資料格式錯誤"); }
  }
  if (!items || !items.length) throw new Error("沒有要匯入的帳單");
  if (items.length > 150) throw new Error("一次最多匯入 150 筆");
  var seen = {};
  var parsed = items.map(function (it) {
    var f = utilityHasValue_(utilityFields_(it));
    var key = f.type + "|" + f.billingMonth;
    if (seen[key]) throw new Error("匯入資料裡 " + f.billingMonth + " 的這個類型重複了");
    seen[key] = true;
    return f;
  });
  var headers = utilitySheet_().getDataRange().getValues()[0];
  parsed.forEach(function (f) { utilityFieldsForSheet_(f, headers); }); // 有填用量卻沒有 usage 欄就在寫入之前丟錯
  parsed.forEach(function (f) { addUtilityBill(f); });
  return getUtilityBills();
}

function updateUtilityBill(p) {
  var id = textArg_(p.id, "帳單", { required: true, max: 100 });
  var f = utilityHasValue_(utilityFields_(p));
  var sheet = utilitySheet_();
  var values = sheet.getDataRange().getValues();
  if (findUtilityRow_(values, values[0], f.type, f.billingMonth, id)) throw new Error("這個類型的 " + f.billingMonth + " 已經有一筆帳單了");
  updateRowByHeaders_("UtilityBills", id, utilityFieldsForSheet_(f, values[0]));
  return getUtilityBills();
}

function deleteUtilityBill(id) {
  id = textArg_(id, "帳單", { required: true, max: 100 });
  var sheet = utilitySheet_();
  var values = sheet.getDataRange().getValues();
  for (var i = values.length - 1; i >= 1; i--) {
    if (values[i][0] === id) {
      sheet.deleteRow(i + 1);
      break;
    }
  }
  return getUtilityBills();
}

// ====== 裝潢報價 ======
// RenoItems 是現況；內容有變就在 RenoQuoteLog 多記一列。匯入依「商家＋品項名稱」比對。
// 價格是單價，可為負數（整單折讓）；原價、優惠價至少一個。
var RENO_ITEM_HEADERS = ["id", "vendor", "name", "qty", "unit", "listPrice", "dealPrice", "status", "note", "createdAt", "updatedAt"];
var RENO_LOG_HEADERS = ["id", "itemId", "vendor", "name", "round", "date", "qty", "unit", "listPrice", "dealPrice", "note", "createdAt"];
var RENO_STATUSES = ["quoted", "signed", "paid", "dropped"];

function renoItemsSheet_() { return ensureSheet("RenoItems", RENO_ITEM_HEADERS); }
function renoLogSheet_() { return ensureSheet("RenoQuoteLog", RENO_LOG_HEADERS); }

var RENO_PAYMENT_HEADERS = ["id", "vendor", "kind", "amount", "date", "note", "createdAt"];
var RENO_PAY_KINDS = ["deposit", "installment", "final", "other"];
function renoPaymentsSheet_() { return ensureSheet("RenoPayments", RENO_PAYMENT_HEADERS); }

var RENO_CATEGORIES = ["裝潢", "家具", "家電", "其他"];
function renoVendorsSheet_() { return ensureSheet("RenoVendors", ["vendor", "category", "updatedAt"]); }

function getReno() {
  return {
    items: sheetToObjects(renoItemsSheet_()), log: sheetToObjects(renoLogSheet_()),
    payments: sheetToObjects(renoPaymentsSheet_()), vendors: sheetToObjects(renoVendorsSheet_()),
  };
}

// 類別是商家層級的（一家商家一個類別）；沒有那一列＝裝潢
function setRenoCategory_(vendor, category) {
  var sheet = renoVendorsSheet_();
  var values = sheet.getDataRange().getValues();
  for (var i = 1; i < values.length; i++) {
    if (values[i][0] === vendor) {
      sheet.getRange(i + 1, 2).setValue(category);
      sheet.getRange(i + 1, 3).setValue(new Date());
      return;
    }
  }
  appendRowSafe_(sheet, [vendor, category, new Date()]);
}

function setRenoCategory(vendor, category) {
  setRenoCategory_(textArg_(vendor, "商家", { required: true, max: 100 }), enumArg_(category, "類別", RENO_CATEGORIES));
  return getReno();
}

function addRenoPayment(p) {
  var vendor = textArg_(p.vendor, "商家", { required: true, max: 100 });
  var kind = enumArg_(p.kind, "付款類型", RENO_PAY_KINDS);
  var amount = numArg_(p.amount, "金額", {});
  if (amount === 0) throw new Error("金額不能是 0");
  var date = dateArg_(p.date, "付款", { optional: true });
  var note = textArg_(p.note, "備註", { max: 200 });
  appendRowSafe_(renoPaymentsSheet_(), [Utilities.getUuid(), vendor, kind, amount, date, note, new Date()]);
  return getReno();
}

function deleteRenoPayment(id) {
  id = textArg_(id, "付款", { required: true, max: 100 });
  deleteRenoRows_(renoPaymentsSheet_(), 0, function (v) { return v === id; });
  return getReno();
}

function renoFields_(it, label) {
  if (!it || typeof it !== "object") throw new Error(label + "格式錯誤");
  var f = {
    name: textArg_(it.name, label + "品項名稱", { required: true, max: 200 }),
    qty: numArg_(it.qty, label + "數量", { emptyValue: 1, min: 0 }),
    unit: textArg_(it.unit, label + "單位", { max: 20 }),
    listPrice: numArg_(it.listPrice, label + "原價", { emptyValue: "" }),
    dealPrice: numArg_(it.dealPrice, label + "優惠價", { emptyValue: "" }),
    note: textArg_(it.note, label + "備註", { max: 500 }),
    status: enumArg_(it.status, label + "狀態", RENO_STATUSES, { emptyValue: "" }),
  };
  if (f.listPrice === "" && f.dealPrice === "") throw new Error(label + "原價和優惠價至少要填一個");
  return f;
}

function renoSame_(row, f) {
  return Number(row.qty) === f.qty && String(row.unit) === f.unit &&
    String(row.listPrice) === String(f.listPrice) && String(row.dealPrice) === String(f.dealPrice) &&
    String(row.note) === f.note && (f.status === "" || String(row.status) === f.status);
}

function importRenoQuote(vendor, date, note, items, category, payments) {
  if (typeof items === "string") {
    try { items = JSON.parse(items); } catch (e) { throw new Error("匯入資料格式錯誤"); }
  }
  if (!items || !items.length) throw new Error("沒有要匯入的品項");
  if (items.length > 300) throw new Error("一次最多匯入 300 個品項");
  var v = textArg_(vendor, "商家", { required: true, max: 100 });
  var d = dateArg_(date, "報價日期");
  var roundNote = textArg_(note, "這一輪的備註", { max: 500 });
  var cat = enumArg_(category, "類別", RENO_CATEGORIES, { emptyValue: "" }); // 沒給就不動（新商家預設＝裝潢）
  var seen = {};
  var parsed = items.map(function (it, i) {
    var f = renoFields_(it, "第 " + (i + 1) + " 筆");
    if (seen[f.name]) throw new Error("「" + f.name + "」在這份報價裡重複了");
    seen[f.name] = true;
    return f;
  });
  var pays = renoPaymentFields_(payments);
  var itemSheet = renoItemsSheet_();
  var logSheet = renoLogSheet_();
  var existing = sheetToObjects(itemSheet);
  var rounds = {};
  sheetToObjects(logSheet).forEach(function (l) { rounds[l.itemId] = Math.max(rounds[l.itemId] || 0, Number(l.round) || 0); });
  var now = new Date();
  parsed.forEach(function (f) {
    var row = existing.filter(function (r) { return r.vendor === v && r.name === f.name; })[0];
    var id;
    if (!row) {
      id = Utilities.getUuid();
      appendRowSafe_(itemSheet, [id, v, f.name, f.qty, f.unit, f.listPrice, f.dealPrice, f.status || "quoted", f.note, now, now]);
    } else {
      if (renoSame_(row, f)) return;
      id = row.id;
      var fields = { qty: f.qty, unit: f.unit, listPrice: f.listPrice, dealPrice: f.dealPrice, note: f.note, updatedAt: now };
      if (f.status) fields.status = f.status;
      updateRowByHeaders_("RenoItems", id, fields);
    }
    rounds[id] = (rounds[id] || 0) + 1;
    appendRowSafe_(logSheet, [Utilities.getUuid(), id, v, f.name, rounds[id], d, f.qty, f.unit, f.listPrice, f.dealPrice, f.note || roundNote, now]);
  });
  if (cat) setRenoCategory_(v, cat);
  addRenoPaymentsDedup_(v, pays);
  return getReno();
}

// 匯入時順便帶的付款（單上有定金／已付款時）：先全部驗證，不過就整批不寫
function renoPaymentFields_(payments) {
  if (typeof payments === "string" && payments) {
    try { payments = JSON.parse(payments); } catch (e) { throw new Error("付款資料格式錯誤"); }
  }
  if (!payments) return [];
  if (!Array.isArray(payments)) throw new Error("付款資料格式錯誤");
  if (payments.length > 50) throw new Error("一次最多匯入 50 筆付款");
  return payments.map(function (x, i) {
    var label = "第 " + (i + 1) + " 筆付款";
    var amount = numArg_(x && x.amount, label + "金額", {});
    if (amount === 0) throw new Error(label + "金額不能是 0");
    return {
      kind: enumArg_(x && x.kind, label + "類型", RENO_PAY_KINDS),
      amount: amount,
      date: dateArg_(x && x.date, label, { optional: true }),
      note: textArg_(x && x.note, label + "備註", { max: 200 }),
    };
  });
}

// 同一商家、同類型、同金額、同日期視為同一筆，重複匯入同一份單子不會記兩次
function addRenoPaymentsDedup_(vendor, pays) {
  if (!pays.length) return;
  var sheet = renoPaymentsSheet_();
  var existing = sheetToObjects(sheet);
  pays.forEach(function (x) {
    var dup = existing.some(function (e) {
      return e.vendor === vendor && e.kind === x.kind && Number(e.amount) === x.amount && String(e.date) === x.date;
    });
    if (dup) return;
    appendRowSafe_(sheet, [Utilities.getUuid(), vendor, x.kind, x.amount, x.date, x.note, new Date()]);
    existing.push({ vendor: vendor, kind: x.kind, amount: x.amount, date: x.date });
  });
}

function setRenoStatus(ids, status) {
  if (typeof ids === "string") {
    try { ids = JSON.parse(ids); } catch (e) { ids = [ids]; }
  }
  if (!Array.isArray(ids) || !ids.length) throw new Error("沒有指定品項");
  var st = enumArg_(status, "狀態", RENO_STATUSES);
  renoItemsSheet_();
  ids.forEach(function (id) {
    updateRowByHeaders_("RenoItems", textArg_(id, "品項", { required: true, max: 100 }), { status: st, updatedAt: new Date() });
  });
  return getReno();
}

function deleteRenoRows_(sheet, colIndex, match) {
  var values = sheet.getDataRange().getValues();
  for (var i = values.length - 1; i >= 1; i--) {
    if (match(values[i][colIndex])) sheet.deleteRow(i + 1);
  }
}

function deleteRenoItem(id) {
  id = textArg_(id, "品項", { required: true, max: 100 });
  deleteRenoRows_(renoItemsSheet_(), 0, function (v) { return v === id; });
  deleteRenoRows_(renoLogSheet_(), 1, function (v) { return v === id; });
  return getReno();
}

function deleteRenoVendor(vendor) {
  var v = textArg_(vendor, "商家", { required: true, max: 100 });
  deleteRenoRows_(renoItemsSheet_(), 1, function (x) { return x === v; });
  deleteRenoRows_(renoLogSheet_(), 2, function (x) { return x === v; });
  deleteRenoRows_(renoPaymentsSheet_(), 1, function (x) { return x === v; });
  deleteRenoRows_(renoVendorsSheet_(), 0, function (x) { return x === v; });
  return getReno();
}

// ====== 事件 → 寵物紀錄（新增／編輯寵物事件時勾「登記到寵物紀錄」）======
function todayStr_() {
  return Utilities.formatDate(new Date(), TIME_ZONE, "yyyy-MM-dd");
}

function petLogHasSource_(sourceEventId) {
  var values = petLogSheet_().getDataRange().getValues();
  var col = values[0].indexOf("sourceEventId");
  if (col < 0) return false;
  for (var i = 1; i < values.length; i++) if (String(values[i][col]) === sourceEventId) return true;
  return false;
}

// 把事件欄位整理成 PetLog 欄位並驗證（寫入事件之前先呼叫）。還沒到的預約不能登記。
function petLogFieldsFromEvent_(p) {
  var owner = String(p.owner === undefined || p.owner === null ? "" : p.owner).trim();
  if (PET_NAMES.indexOf(owner) < 0) throw new Error("只有寵物的事件可以登記到寵物紀錄");
  var date = dateArg_(p.date, "事件");
  if (date > todayStr_()) throw new Error("這個事件還沒到（" + date + "），等發生之後再登記到寵物紀錄");
  return petLogFields_({ pet: owner, type: p.petLogType, date: date, title: p.title, amount: p.petLogAmount, note: p.notes });
}

// 同一個事件只登記一次：已經有 sourceEventId 就略過。回傳 "created" 或 "exists"
function registerPetLogForEvent_(eventId, fields) {
  if (petLogHasSource_(eventId)) return "exists";
  appendPetLogRow_(petLogSheet_(), fields, eventId);
  return "created";
}

function addEventWithPetLog_(p) {
  var fields = petLogFieldsFromEvent_(p); // 先驗證
  var id = addEventRow_(p.date, p.time, p.title, p.notes, p.owner, p.amount, p.hideFromCalendar, p.endTime);
  var out = getData(["events"]);
  out.petLogged = registerPetLogForEvent_(id, fields);
  return out;
}

function updateEventWithPetLog_(p) {
  var fields = petLogFieldsFromEvent_(p); // 先驗證
  updateEvent(p);
  var out = getData(["events"]);
  out.petLogged = registerPetLogForEvent_(textArg_(p.id, "事件", { required: true, max: 100 }), fields);
  return out;
}

// ====== 想吃的店（食譜頁的「想吃的店」分頁）======
// 欄位與順序寫死，不能改名或調整。只有 name 必填。
var PLACE_HEADERS = ["id", "name", "country", "city", "area", "tags", "source", "note", "dishes", "mapUrl", "status", "rating", "visitedAt", "review", "createdAt"];
var PLACE_STATUS = ["want", "visited"];

function placeSheet_() {
  return ensureSheet("Places", PLACE_HEADERS);
}

function getPlaces() {
  return { places: sheetToObjects(placeSheet_()) };
}

// Discord 查想吃的店（唯讀）。area 比對地區、keyword 比對店名／標籤／餐點／備註，都可空白。
// 預設只列想去的；includeVisited（/找店 用）連去過的一起列，找不到時回空的 messages。
var BOT_PLACES_MAX = 10;

function getBotPlaces_(p) {
  var area = placeSearchKey_(textArg_(p.area, "地區", { max: 50 }));
  var keyword = placeSearchKey_(textArg_(p.keyword, "想找什麼", { max: 50 }));
  var found = getPlaces().places.filter(function (r) {
    return (p.includeVisited || r.status !== "visited") && placeInArea_(r, area) &&
      placeSearchKey_([r.name, r.tags, r.dishes, r.note].join("|")).indexOf(keyword) !== -1;
  }).reverse(); // 新加的在前面
  if (!found.length) return { messages: p.includeVisited ? [] : ["**想吃的店**\n\n沒有符合的店"] };

  var text = "**" + (p.includeVisited ? "你們存過的" : "想吃的店") + "**（" + found.length + " 間）";
  var shown = 0;
  while (shown < found.length && shown < BOT_PLACES_MAX) {
    var block = "\n\n" + placeBlock_(found[shown]);
    if (text.length + block.length > DISCORD_MAX_CHARS) break;
    text += block;
    shown++;
  }
  if (shown < found.length) text += "\n\n還有 " + (found.length - shown) + " 間，可以加上地區或想找什麼來縮小範圍";
  return { messages: [text] };
}

// Discord 新增想吃的店。同名的店（兩邊都有縣市時縣市也要一樣）已經存過就擋下，不補欄位
function addBotPlace_(p) {
  var region = parseRegion_(p.region);
  var place = { name: p.name, country: region.country, city: region.city, area: region.area, tags: p.tags, note: p.note, mapUrl: p.mapUrl };
  var name = placeSearchKey_(p.name), city = placeSearchKey_(region.city);
  var same = getPlaces().places.filter(function (r) {
    var other = placeSearchKey_(r.city);
    return placeSearchKey_(r.name) === name && (!city || !other || city === other);
  })[0];
  if (same) throw new Error("「" + same.name + "」已經存過了" + (same.status === "visited" ? "（去過了）" : "") + "，要補資料請到網頁編輯；不同分店請在店名加上分店名");
  addPlace(place);
  return { messages: ["✅ 已新增想吃的店\n\n" + placeBlock_(placeContent_(place))] };
}

// 縣市統一成跟網頁一樣的寫法，篩選才會歸在一起。新竹、嘉義分不出市或縣，照輸入的存
var TW_CITIES_ = ["台北市", "新北市", "桃園市", "台中市", "台南市", "高雄市", "基隆市", "新竹市", "新竹縣", "嘉義市", "嘉義縣", "苗栗縣",
  "彰化縣", "南投縣", "雲林縣", "屏東縣", "宜蘭縣", "花蓮縣", "台東縣", "澎湖縣", "金門縣", "連江縣"];
var FOREIGN_COUNTRIES_ = ["日本", "韓國", "泰國", "越南", "香港", "澳門", "中國", "新加坡", "馬來西亞", "美國"];

// 「台北市 中山區」「台北中山」「中山區」「日本 東京 新宿」→ { country, city, area }
function parseRegion_(v) {
  var text = textArg_(v, "地區", { max: 60 }).replace(/臺/g, "台");
  var parts = text.split(/\s+/).filter(String);
  if (parts[0] === "台灣") parts.shift();
  if (!parts.length) return { country: "台灣", city: "", area: "" };
  if (parts.length > 2 || FOREIGN_COUNTRIES_.indexOf(parts[0]) !== -1) {
    return { country: parts[0], city: parts[1] || "", area: parts.slice(2).join(" ") };
  }
  var joined = parts.join("");
  var full = TW_CITIES_.filter(function (c) { return joined.indexOf(c) === 0; })[0];
  if (full) return { country: "台灣", city: full, area: joined.slice(full.length) };
  var short = TW_CITIES_.filter(function (c) { return joined.indexOf(c.slice(0, 2)) === 0; });
  if (short.length) return { country: "台灣", city: short.length === 1 ? short[0] : joined.slice(0, 2), area: joined.slice(2) };
  if (parts.length === 1) return { country: "台灣", city: "", area: parts[0] };
  return { country: "", city: parts[0], area: parts[1] };
}

function placeSearchKey_(v) {
  return String(v === undefined || v === null ? "" : v).replace(/\s/g, "").replace(/臺/g, "台").toLowerCase();
}

// 「大安」對得到「大安區」，「台北大安」也對得到區域是「大安區」的店
function placeInArea_(r, area) {
  if (placeSearchKey_([r.country, r.city, r.area].join("")).indexOf(area) !== -1) return true;
  var own = placeSearchKey_(r.area);
  if (own.length > 2) own = own.replace(/[區市鄉鎮]$/, "");
  return own.length >= 2 && area.indexOf(own) !== -1;
}

function placeBlock_(r) {
  var cut = function (v, max) { var t = String(v || "").replace(/\s+/g, " ").trim(); return t.length > max ? t.slice(0, max - 1) + "…" : t; };
  var where = [r.city, r.area].filter(String).join(" ");
  var tags = String(r.tags || "").split(",").filter(String).join("、");
  var name = cut(r.name, 60).replace(/[\[\]]/g, "\\$&"); // 店名當連結文字，方括號要跳脫
  var visited = r.status === "visited" ? "（去過了" + (Number(r.rating) ? " " + r.rating + "★" : "") + "）" : "";
  var lines = ["**" + (r.mapUrl ? "[" + name + "](<" + r.mapUrl + ">)" : name) + "**" + visited];
  var about = [where, cut(tags, 60)].filter(String).join("｜");
  var detail = [r.dishes && "🍽️ " + cut(r.dishes, 80), r.note && "📝 " + cut(r.note, 80)].filter(Boolean).join("｜");
  if (about) lines.push(about);
  if (detail) lines.push(detail);
  return lines.join("\n");
}

// 連結只收 http(s)（不收 javascript: 之類），可空白
function urlArg_(v, label) {
  var t = v === undefined || v === null ? "" : String(v).trim();
  if (t === "") return "";
  if (t.length > 500) throw new Error(label + "太長（最多 500 字）");
  if (!/^https?:\/\/\S+$/i.test(t)) throw new Error(label + "要是 http:// 或 https:// 開頭的網址");
  return t;
}

// 內容欄位（新增、編輯、匯入共用）；沒給的欄位回傳空字串
function placeContent_(p) {
  return {
    name: textArg_(p.name, "店名", { required: true, max: 100 }),
    country: textArg_(p.country, "國家", { max: 30 }),
    city: textArg_(p.city, "縣市／城市", { max: 30 }),
    area: textArg_(p.area, "區域", { max: 30 }),
    tags: tagsArg_(Array.isArray(p.tags) ? p.tags.join(",") : p.tags),
    source: urlArg_(p.source, "來源連結"),
    note: textArg_(p.note, "備註", { max: 1000 }),
    dishes: textArg_(p.dishes, "特色餐點", { max: 300 }),
    mapUrl: urlArg_(p.mapUrl, "地圖連結"),
  };
}

function addPlace(p) {
  var f = placeContent_(p);
  var sheet = placeSheet_();
  var headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  var vals = Object.assign({ id: Utilities.getUuid(), status: "want", rating: 0, visitedAt: "", review: "", createdAt: new Date() }, f);
  appendRowSafe_(sheet, headers.map(function (h) { return Object.prototype.hasOwnProperty.call(vals, h) ? vals[h] : ""; }));
  return getPlaces();
}

// 編輯只改內容欄位，不動狀態、評分與心得
function updatePlace(p) {
  var id = textArg_(p.id, "店家", { required: true, max: 100 });
  placeSheet_();
  updateRowByHeaders_("Places", id, placeContent_(p));
  return getPlaces();
}

// visited 帶評分、日期（預設今天）、心得；want 改回想去（清掉評分與日期，心得保留）
function setPlaceVisit(p) {
  var id = textArg_(p.id, "店家", { required: true, max: 100 });
  var status = enumArg_(p.status, "狀態", PLACE_STATUS);
  placeSheet_();
  var fields = { status: status };
  if (status === "visited") {
    fields.rating = numArg_(p.rating, "評分", { emptyValue: 0, int: true, min: 0, max: 5 });
    fields.visitedAt = dateArg_(p.visitedAt === undefined || String(p.visitedAt).trim() === "" ? todayStr_() : p.visitedAt, "去過");
    fields.review = textArg_(p.review, "心得", { max: 1000 });
  } else {
    fields.rating = 0;
    fields.visitedAt = "";
  }
  updateRowByHeaders_("Places", id, fields);
  return getPlaces();
}

function deletePlace(id) {
  id = textArg_(id, "店家", { required: true, max: 100 });
  var sheet = placeSheet_();
  var values = sheet.getDataRange().getValues();
  for (var i = values.length - 1; i >= 1; i--) {
    if (values[i][0] === id) {
      sheet.deleteRow(i + 1);
      break;
    }
  }
  return getPlaces();
}

function placeKey_(name) {
  return String(name).trim().toLowerCase().replace(/\s+/g, "");
}

// 批次匯入：依店名比對（兩邊都有縣市時縣市也要一致），找到就補空白欄位（overwrite=true 才覆蓋；標籤取聯集），
// 找不到就新增。全部驗證過才寫。回傳 { places, created, updated }
function importPlaces(items, overwrite) {
  if (typeof items === "string") {
    try { items = JSON.parse(items); } catch (e) { throw new Error("匯入資料格式錯誤"); }
  }
  if (!items || !items.length) throw new Error("沒有要匯入的店家");
  if (items.length > 200) throw new Error("一次最多匯入 200 家");
  var over = boolArg_(overwrite);
  var seen = {};
  var parsed = items.map(function (it) {
    var f = placeContent_(it);
    var key = placeKey_(f.name) + "|" + f.city;
    if (seen[key]) throw new Error("匯入資料裡「" + f.name + "」重複了");
    seen[key] = true;
    return f;
  });
  var sheet = placeSheet_();
  var created = 0, updated = 0;
  parsed.forEach(function (f) {
    var values = sheet.getDataRange().getValues();
    var headers = values[0];
    var nameCol = headers.indexOf("name"), cityCol = headers.indexOf("city"), idCol = headers.indexOf("id");
    var found = null;
    for (var i = 1; i < values.length; i++) {
      if (placeKey_(values[i][nameCol]) !== placeKey_(f.name)) continue;
      var ec = String(values[i][cityCol] || "");
      if (f.city && ec && f.city !== ec) continue;
      found = { row: values[i], id: values[i][idCol] };
      break;
    }
    if (!found) {
      var vals = Object.assign({ id: Utilities.getUuid(), status: "want", rating: 0, visitedAt: "", review: "", createdAt: new Date() }, f);
      appendRowSafe_(sheet, headers.map(function (h) { return Object.prototype.hasOwnProperty.call(vals, h) ? vals[h] : ""; }));
      created++;
      return;
    }
    var changes = {};
    Object.keys(f).forEach(function (k) {
      if (k === "name" || f[k] === "") return;
      var cur = String(found.row[headers.indexOf(k)] || "");
      if (k === "tags") {
        var merged = tagsArg_((cur ? cur + "," : "") + f.tags);
        if (merged !== cur) changes.tags = merged;
      } else if (cur === "" || over) {
        if (cur !== f[k]) changes[k] = f[k];
      }
    });
    if (Object.keys(changes).length) { updateRowByHeaders_("Places", found.id, changes); updated++; }
  });
  var out = getPlaces();
  out.created = created;
  out.updated = updated;
  return out;
}

// ====== 訓練（匹克球 8 週居家訓練；前端 training.html）======
// 動作庫與菜單在前端 training-library.js，這裡只存個人資料。欄位順序不能改。
// 排程由 trainingDay_ 即時算，規則跟 training-logic.js 的 trainingDay 相同。
var TRAINING_HABIT_ID = "training"; // Habits 分頁「今日訓練」那一列的 id（要手動加；前端 training-logic.js 同名常數要一致）
var TRAINING_PROGRAM_HEADERS = ["id", "name", "libraryVersion", "startDate", "weeks", "pickleDays", "status", "note", "createdAt"];
var TRAINING_OVERRIDE_HEADERS = ["id", "programId", "date", "action", "newDate", "reason", "createdAt"];
var TRAINING_SESSION_HEADERS = ["id", "programId", "date", "kind", "templateId", "libraryVersion", "painMorning", "morningChange", "painBefore", "painAfter",
  "fatigue", "poorSleep", "warnings", "suggestion", "reasons", "choice", "plannedJson", "adjustedJson", "actualJson", "status", "minutes", "rpe", "pickleJson", "note", "createdAt", "updatedAt"];
var TRAINING_TEST_HEADERS = ["id", "programId", "weekIndex", "date", "testKey", "side", "value", "unit", "conditionsJson", "note", "createdAt"];
var TRAINING_WEEKDAY_TEMPLATE_ = { 1: "A", 3: "B", 4: "C", 6: "D", 0: "E" };
var TRAINING_PICK_HEADERS = ["id", "programId", "date", "category", "planJson", "createdAt", "updatedAt"];
var TRAINING_MAIN_HEADERS = ["id", "programId", "block", "category", "exerciseIds", "createdAt"];
// 新制（自選大項）：代號與名稱跟前端 training-logic.js 的 TRAINING_FLEX_LABEL 一致
var TRAINING_FLEX_PREFIX = "flex-";
var TRAINING_FLEX_WEEKS = 52;
var TRAINING_FLEX_BLOCK = 4;
var TRAINING_FLEX_CATEGORIES_ = { LEG: "下肢穩定", POWER: "動力與上肢", CHASE: "追球與腳步", CORE: "核心", CARDIO: "在家有氧", STRETCH: "伸展恢復" };
var TRAINING_FLEX_LOW_ = ["CHASE", "CARDIO", "STRETCH"]; // 寫進 ExerciseLog 算低衝擊，其他算肌力
var TRAINING_FLEX_MAIN_CATEGORIES_ = ["LEG", "POWER", "CHASE", "CORE"]; // 有固定主項的大項
var TRAINING_PICK_BACKFILL_DAYS = 7; // 最多補登幾天前
var TRAINING_STATUSES = ["completed", "reduced", "recovery", "rest", "skipped", "stopped", "pickleball"];
var TRAINING_TEST_KEYS = { chairStand: "次", singleLeg: "秒", twoBall: "次成功", wallCatch: "次成功", lateralStick: "次成功", crossCatch: "次成功" };

var REACTION_HEADERS = ["id", "date", "tool", "mode", "durationSec", "commands", "success", "miss", "statsJson", "createdAt"];
var PROGRESSION_HEADERS = ["id", "programId", "weekIndex", "scope", "targetId", "state", "reasons", "confirmedAt", "createdAt"];
var REACTION_TOOLS = ["simple", "choice", "catch"];
var REACTION_CHOICE_MODES = { easy: [2.5, 4], mid: [1.5, 2.5], fast: [0.9, 1.6] }; // 四方向選擇反應：指令間隔（秒）；前端 training-stats.js 的 REACTION_CHOICE_LEVELS 要一致
var REACTION_CATCH_MODES = ["C1", "C2", "C3", "C4"];
var PROGRESSION_STATES = ["Progress", "Maintain", "Regress", "Recovery", "Rest"];

function reactionLogSheet_() { return ensureSheet("ReactionLog", REACTION_HEADERS); }
function progressionLogSheet_() { return ensureSheet("ProgressionLog", PROGRESSION_HEADERS); }
function trainingProgramsSheet_() { return ensureSheet("TrainingPrograms", TRAINING_PROGRAM_HEADERS); }
function trainingOverridesSheet_() { return ensureSheet("TrainingOverrides", TRAINING_OVERRIDE_HEADERS); }
function trainingSessionsSheet_() { return ensureSheet("TrainingSessions", TRAINING_SESSION_HEADERS); }
function trainingTestsSheet_() { return ensureSheet("TrainingTests", TRAINING_TEST_HEADERS); }
function trainingPicksSheet_() { return ensureSheet("TrainingPicks", TRAINING_PICK_HEADERS); }
function trainingMainsSheet_() { return ensureSheet("TrainingMains", TRAINING_MAIN_HEADERS); }
function isFlexProgram_(program) { return !!program && String(program.libraryVersion || "").indexOf(TRAINING_FLEX_PREFIX) === 0; }

function trainingDaysBetween_(a, b) {
  var pa = String(a).split("-"), pb = String(b).split("-");
  return Math.round((Date.UTC(+pb[0], +pb[1] - 1, +pb[2]) - Date.UTC(+pa[0], +pa[1] - 1, +pa[2])) / 86400000);
}

// 純函式：某一天的安排（沒有計畫或不在期間 → null）。跟前端 trainingDay 同一條規則。
// 例外：pickleOff／pickleOn 調整打球；move（date＝原日期、newDate＝新日期）／cancel 調整居家菜單。
// 新制（flex）看 picks 那天選的大項＋pickleOn。
function trainingDay_(program, overrides, ds, picks) {
  if (!program || !program.startDate || !ds) return null;
  if (isFlexProgram_(program)) return flexTrainingDay_(program, overrides, ds, picks);
  var diff = trainingDaysBetween_(String(program.startDate), ds);
  var weeks = Number(program.weeks) || 8;
  if (diff < 0 || diff >= weeks * 7) return null;
  var wd = calWeekday_(ds);
  var baseTemplate = TRAINING_WEEKDAY_TEMPLATE_[wd] || "";
  var mine = (overrides || []).filter(function (o) { return o.programId === program.id; });
  var templateId = baseTemplate, movedFrom = "";
  mine.forEach(function (o) {
    if (String(o.date) !== ds || !baseTemplate) return;
    if (o.action === "move" || o.action === "cancel") templateId = "";
  });
  mine.forEach(function (o) {
    if (o.action !== "move" || String(o.newDate) !== ds || templateId) return;
    var t = TRAINING_WEEKDAY_TEMPLATE_[calWeekday_(String(o.date))];
    if (t) { templateId = t; movedFrom = String(o.date); }
  });
  var pickleDefault = String(program.pickleDays || "").split(",").map(function (s) { return String(s).trim(); }).indexOf(String(wd)) >= 0;
  var pickle = pickleDefault;
  mine.forEach(function (o) {
    if (String(o.date) !== ds) return;
    if (o.action === "pickleOff") pickle = false;
    if (o.action === "pickleOn") pickle = true;
  });
  return { date: ds, week: Math.floor(diff / 7) + 1, templateId: templateId, baseTemplate: baseTemplate, movedFrom: movedFrom, pickle: pickle, active: !!(templateId || pickle) };
}

function flexTrainingDay_(program, overrides, ds, picks) {
  var diff = trainingDaysBetween_(String(program.startDate), ds);
  if (diff < 0 || diff >= (Number(program.weeks) || TRAINING_FLEX_WEEKS) * 7) return null;
  var week = Math.floor(diff / 7) + 1;
  var pick = (picks || []).filter(function (k) { return k.programId === program.id && String(k.date) === ds; })[0];
  var templateId = pick && Object.prototype.hasOwnProperty.call(TRAINING_FLEX_CATEGORIES_, pick.category) ? pick.category : "";
  var pickle = (overrides || []).some(function (o) { return o.programId === program.id && String(o.date) === ds && o.action === "pickleOn"; });
  return { date: ds, week: week, templateId: templateId, baseTemplate: templateId, movedFrom: "", pickle: pickle, active: !!(templateId || pickle),
    flex: true, block: Math.floor((week - 1) / TRAINING_FLEX_BLOCK) + 1, testWeek: (week - 1) % TRAINING_FLEX_BLOCK === 0 };
}

// 讀取用：分頁不存在就當沒有資料（只在寫入動作裡建分頁）
function trainingRows_(name) {
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);
  return sheet ? sheetToObjects(sheet) : [];
}

function activeTrainingProgram_() {
  return trainingRows_("TrainingPrograms").filter(function (p) { return p.status === "active"; })[0] || null;
}

// 已結束的各期，給首頁算連續天數。lastDate＝最後一筆紀錄的日期（提早結束後不算漏掉）；沒紀錄的那期不帶。
function pastTrainingPrograms_(programs, sessions) {
  return programs.filter(function (p) { return p.status !== "active"; }).map(function (p) {
    var last = "";
    sessions.forEach(function (s) { if (s.programId === p.id && String(s.date) > last) last = String(s.date); });
    return { id: p.id, startDate: p.startDate, weeks: p.weeks, pickleDays: p.pickleDays, libraryVersion: p.libraryVersion, lastDate: last };
  }).filter(function (p) { return p.lastDate; });
}

// 今天「今日訓練」習慣要不要出現（桌布頁用；首頁在前端算）
function trainingActiveOn_(ds) {
  var program = activeTrainingProgram_();
  if (!program) return false;
  var day = trainingDay_(program, trainingRows_("TrainingOverrides"), ds, isFlexProgram_(program) ? trainingRows_("TrainingPicks") : []);
  return !!(day && day.active);
}

// 新分頁的通用寫入：依表頭放值，字串一律存成純文字（防轉型與公式）
function trainingWriteRow_(sheet, rowIndex, obj) {
  var headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  var r = rowIndex || sheet.getLastRow() + 1;
  var row = headers.map(function (h) { return Object.prototype.hasOwnProperty.call(obj, h) ? obj[h] : ""; });
  if (rowIndex) {
    var old = sheet.getRange(r, 1, 1, headers.length).getValues()[0];
    row = row.map(function (v, i) { return Object.prototype.hasOwnProperty.call(obj, headers[i]) ? v : old[i]; });
  }
  row.forEach(function (v, i) { if (typeof v === "string") sheet.getRange(r, i + 1).setNumberFormat("@"); });
  sheet.getRange(r, 1, 1, row.length).setValues([row]);
}

function trainingJsonArg_(v, label, max) {
  var t = textArg_(v, label, { max: max || 20000 });
  if (t === "") return "";
  try { JSON.parse(t); } catch (e) { throw new Error(label + "格式錯誤"); }
  return t;
}

function getTraining() {
  var since = calAddDays_(todayStr_(), -45);
  var recent = function (rows) { return rows.filter(function (r) { return String(r.date) >= since; }); };
  return {
    programs: trainingRows_("TrainingPrograms"),
    overrides: trainingRows_("TrainingOverrides"),
    sessions: trainingRows_("TrainingSessions"),
    tests: trainingRows_("TrainingTests"),
    reactions: trainingRows_("ReactionLog"),
    progressions: trainingRows_("ProgressionLog"),
    picks: trainingRows_("TrainingPicks"),
    mains: trainingRows_("TrainingMains"),
    sleep: recent(getSleepData()),
    exercise: recent(getExerciseData()),
    bp: recent(getBloodPressureData()),
  };
}

function createTrainingProgram(p) {
  var startDate = dateArg_(p.startDate, "開始日");
  var flex = String(p.libraryVersion || "").trim().indexOf(TRAINING_FLEX_PREFIX) === 0; // 存檔時會去空白，判斷也要一樣
  var weeks = numArg_(p.weeks, "週數", { emptyValue: flex ? TRAINING_FLEX_WEEKS : 8, int: true, min: 1, max: flex ? TRAINING_FLEX_WEEKS : 26 });
  var pickleDays = textArg_(p.pickleDays, "打球日", { max: 20 });
  if (pickleDays && !/^[0-6](,[0-6])*$/.test(pickleDays)) throw new Error("打球日格式錯誤");
  if (flex && pickleDays) throw new Error("自選大項不設固定打球日");
  var name = textArg_(p.name, "計畫名稱", { max: 40 }) || (flex ? "自選訓練" : "匹克球 8 週");
  var libraryVersion = textArg_(p.libraryVersion, "內容版本", { required: true, max: 40 });
  var note = textArg_(p.note, "備註", { max: 200 });
  if (activeTrainingProgram_()) throw new Error("已經有進行中的計畫，要先結束才能開新的一期");
  // 新一期的開始日要在所有舊紀錄之後，避免同一天有兩期紀錄互相覆蓋
  var lastRecorded = "";
  trainingRows_("TrainingSessions").forEach(function (s) { var d = String(s.date); if (d > lastRecorded) lastRecorded = d; });
  if (lastRecorded && startDate <= lastRecorded) throw new Error("開始日要在上一期最後一筆紀錄（" + lastRecorded + "）之後");
  trainingWriteRow_(trainingProgramsSheet_(), 0, {
    id: Utilities.getUuid(), name: name, libraryVersion: libraryVersion, startDate: startDate, weeks: weeks,
    pickleDays: pickleDays, status: "active", note: note, createdAt: new Date(),
  });
  return getTraining();
}

function endTrainingProgram(id, status) {
  id = textArg_(id, "計畫", { required: true, max: 100 });
  status = enumArg_(status, "狀態", ["completed", "archived"]);
  var sheet = trainingProgramsSheet_();
  var values = sheet.getDataRange().getValues();
  var sc = values[0].indexOf("status");
  for (var i = 1; i < values.length; i++) {
    if (values[i][0] === id) { sheet.getRange(i + 1, sc + 1).setValue(status); return getTraining(); }
  }
  throw new Error("找不到這個計畫");
}

function trainingProgramById_(id) {
  var program = trainingRows_("TrainingPrograms").filter(function (x) { return x.id === id; })[0];
  if (!program) throw new Error("找不到這個計畫");
  return program;
}

// 打球日單日調整：mode = on（這天有打球）／off（這天沒打球）／default（回到每週預設）
function setTrainingPickle(p) {
  var program = trainingProgramById_(textArg_(p.programId, "計畫", { required: true, max: 100 }));
  var date = dateArg_(p.date, "日期");
  var mode = enumArg_(p.mode, "打球設定", ["on", "off", "default"]);
  var reason = textArg_(p.reason, "原因", { max: 100 });
  if (isFlexProgram_(program)) throw new Error("自選大項請用排程設定打球日");
  var day = trainingDay_(program, [], date);
  if (!day) throw new Error("這天不在計畫期間");
  var sheet = trainingOverridesSheet_();
  var values = sheet.getDataRange().getValues();
  var h = values[0], pc = h.indexOf("programId"), dc = h.indexOf("date"), ac = h.indexOf("action");
  for (var i = values.length - 1; i >= 1; i--) {
    var a = String(values[i][ac]);
    if (values[i][pc] === program.id && normalizeDateCell_(values[i][dc]) === date && (a === "pickleOn" || a === "pickleOff")) sheet.deleteRow(i + 1);
  }
  var want = mode === "default" ? day.pickle : mode === "on";
  if (want !== day.pickle) {
    trainingWriteRow_(sheet, 0, { id: Utilities.getUuid(), programId: program.id, date: date, action: want ? "pickleOn" : "pickleOff", newDate: "", reason: reason, createdAt: new Date() });
  }
  return getTraining();
}

// date＝原本排的日子；mode = move（改到 newDate）／cancel／restore
function setTrainingMove(p) {
  var program = trainingProgramById_(textArg_(p.programId, "計畫", { required: true, max: 100 }));
  var date = dateArg_(p.date, "原本的日期");
  var mode = enumArg_(p.mode, "改期設定", ["move", "cancel", "restore"]);
  var reason = textArg_(p.reason, "原因", { max: 100 });
  if (isFlexProgram_(program)) throw new Error("自選大項請直接改那天的大項");
  if (!trainingDay_(program, [], date) || !TRAINING_WEEKDAY_TEMPLATE_[calWeekday_(date)]) throw new Error("這天沒有居家菜單");
  var overrides = trainingRows_("TrainingOverrides");
  var sessions = trainingRows_("TrainingSessions").filter(function (s) { return s.programId === program.id && s.status !== "skipped"; });
  var recorded = function (d) { return sessions.some(function (s) { return String(s.date) === d; }); };
  var mineHere = function (o) { return o.programId === program.id && String(o.date) === date && (o.action === "move" || o.action === "cancel"); };
  var current = overrides.filter(mineHere)[0];
  var others = overrides.filter(function (o) { return !mineHere(o); });
  var newDate = "";
  if (mode !== "restore" && recorded(date)) throw new Error("這天已經有紀錄，不能改期或取消");
  if (current && current.action === "move" && recorded(String(current.newDate))) throw new Error("改過去的那天已經有紀錄，要先處理那天的紀錄");
  if (mode === "move") {
    newDate = dateArg_(p.newDate, "要改到的日期");
    if (newDate === date) throw new Error("新日期跟原本一樣");
    if (newDate < todayStr_()) throw new Error("不能改到已經過去的日子");
    var target = trainingDay_(program, others, newDate);
    if (!target) throw new Error("要改去的日子不在這一期");
    if (target.templateId) throw new Error("那天已經有居家菜單");
    if (recorded(newDate)) throw new Error("那天已經有紀錄，不能把菜單改過去"); // 不然排程有菜單、紀錄卻只有打球，兩邊對不上
  }
  if (mode === "restore") {
    var blocked = others.some(function (o) { return o.programId === program.id && o.action === "move" && String(o.newDate) === date; });
    if (blocked) throw new Error("已經有別天的菜單改到這天，要先把那一筆改走");
  }
  var sheet = trainingOverridesSheet_();
  var values = sheet.getDataRange().getValues();
  var h = values[0], pc = h.indexOf("programId"), dc = h.indexOf("date"), ac = h.indexOf("action");
  for (var i = values.length - 1; i >= 1; i--) {
    var a = String(values[i][ac]);
    if (values[i][pc] === program.id && normalizeDateCell_(values[i][dc]) === date && (a === "move" || a === "cancel")) sheet.deleteRow(i + 1);
  }
  if (mode !== "restore") {
    trainingWriteRow_(sheet, 0, { id: Utilities.getUuid(), programId: program.id, date: date, action: mode, newDate: newDate, reason: reason, createdAt: new Date() });
  }
  return getTraining();
}

// ---- 新制：每天的大項、抽到的動作、主項（TrainingPicks／TrainingMains）----
function flexProgramArg_(p) {
  var program = trainingProgramById_(textArg_(p.programId, "計畫", { required: true, max: 100 }));
  if (!isFlexProgram_(program)) throw new Error("這一期不是自選大項");
  if (program.status !== "active") throw new Error("這一期已經結束");
  return program;
}

// 一次存好幾天：items = [{ date, category（空白＝不排居家）, pickle（true／false）}]，每天都要帶齊兩項。
// 全部驗證過才寫。規則：已經記錄的大項／打球不能改掉；過去的日子只能補登（7 天內、原本沒排的），不能把沒做的刪掉。
function setTrainingPicks(p) {
  var program = flexProgramArg_(p);
  var items = parseJsonArg_(p.items, "排程");
  if (!Array.isArray(items) || !items.length || items.length > 14) throw new Error("排程項目不對");
  var picks = trainingRows_("TrainingPicks"), overrides = trainingRows_("TrainingOverrides");
  var sessions = trainingRows_("TrainingSessions").filter(function (s) { return s.programId === program.id; });
  var today = todayStr_(), oldest = calAddDays_(today, -TRAINING_PICK_BACKFILL_DAYS), seen = {}, changes = [];
  items.forEach(function (it) {
    var date = dateArg_(it && it.date, "排程日期");
    if (seen[date]) throw new Error("同一天重複了：" + date);
    seen[date] = true;
    // 少帶一項會被當成取消，所以缺了就整批擋下
    if (typeof it.category !== "string" || [true, false, "true", "false"].indexOf(it.pickle) < 0) throw new Error(date + " 的排程資料不完整");
    var category = enumArg_(it.category, "大項", Object.keys(TRAINING_FLEX_CATEGORIES_), { emptyValue: "" });
    var pickle = boolArg_(it.pickle);
    var now = trainingDay_(program, overrides, date, picks);
    if (!now) throw new Error(date + " 不在這一期");
    if (now.templateId === category && now.pickle === pickle) return;
    var s = sessions.filter(function (x) { return String(x.date) === date; })[0];
    if (s && s.status !== "skipped" && s.templateId && s.templateId !== category) throw new Error(date + " 已經有紀錄，不能改大項");
    if (s && trainingPickleMinutes_(s.pickleJson) > 0 && !pickle && now.pickle) throw new Error(date + " 已經記了打球，不能取消打球");
    if (date < today) {
      if (date < oldest) throw new Error("只能補登 " + TRAINING_PICK_BACKFILL_DAYS + " 天內的日子");
      if ((now.templateId && now.templateId !== category) || (now.pickle && !pickle)) throw new Error(date + " 已經過了，不能改掉原本的安排");
    }
    changes.push({ date: date, category: category, pickle: pickle, now: now });
  });
  var pickChanges = changes.filter(function (c) { return c.category !== c.now.templateId; });
  var ballChanges = changes.filter(function (c) { return c.pickle !== c.now.pickle; });
  if (pickChanges.length) {
    var sheet = trainingPicksSheet_();
    pickChanges.forEach(function (c) {
      var rowIndex = trainingFindRow_(sheet, { programId: program.id, date: c.date });
      if (!c.category) { if (rowIndex) sheet.deleteRow(rowIndex); return; }
      var row = { programId: program.id, date: c.date, category: c.category, planJson: "", updatedAt: new Date() }; // 換大項，之前抽的作廢
      if (!rowIndex) { row.id = Utilities.getUuid(); row.createdAt = new Date(); }
      trainingWriteRow_(sheet, rowIndex, row);
    });
  }
  if (ballChanges.length) {
    var osheet = trainingOverridesSheet_();
    ballChanges.forEach(function (c) {
      if (c.pickle) {
        trainingWriteRow_(osheet, 0, { id: Utilities.getUuid(), programId: program.id, date: c.date, action: "pickleOn", newDate: "", reason: "", createdAt: new Date() });
        return;
      }
      for (var r = trainingFindRow_(osheet, { programId: program.id, date: c.date, action: "pickleOn" }); r; r = trainingFindRow_(osheet, { programId: program.id, date: c.date, action: "pickleOn" })) osheet.deleteRow(r);
    });
  }
  return getTraining();
}

function trainingPickleMinutes_(json) {
  try { return Number((JSON.parse(json || "{}") || {}).minutes) || 0; } catch (e) { return 0; }
}

// 找符合全部欄位的第一列（1 起算的列號；沒有回傳 0）
function trainingFindRow_(sheet, match) {
  var values = sheet.getDataRange().getValues(), h = values[0], keys = Object.keys(match);
  for (var i = 1; i < values.length; i++) {
    var hit = keys.every(function (k) { var v = values[i][h.indexOf(k)]; return (k === "date" ? normalizeDateCell_(v) : String(v)) === String(match[k]); });
    if (hit) return i + 1;
  }
  return 0;
}

// 存抽到的動作（第一次抽、或換掉一個）。動作庫在前端，這裡只檢查格式；當天的大項要跟抽的一致，已經有紀錄就不能重抽。
function saveTrainingDraw(p) {
  var program = flexProgramArg_(p);
  var date = dateArg_(p.date, "日期");
  if (date > todayStr_()) throw new Error("還沒到的日子不用先抽");
  var category = enumArg_(p.category, "大項", Object.keys(TRAINING_FLEX_CATEGORIES_));
  var draw = parseJsonArg_(trainingJsonArg_(p.planJson, "抽到的動作", 3000), "抽到的動作");
  var idOk = function (id) { return typeof id === "string" && /^[A-Za-z0-9_]{1,20}$/.test(id); };
  if (!draw || draw.category !== category || ["normal", "reduced", "increased"].indexOf(draw.choice) < 0) throw new Error("抽到的動作格式不對");
  if (!Array.isArray(draw.items) || !draw.items.length || draw.items.length > 6 || !draw.items.every(function (i) { return i && idOk(i.id); })) throw new Error("抽到的動作格式不對");
  var ids = draw.items.map(function (i) { return i.id; });
  if (ids.some(function (id, i) { return ids.indexOf(id) !== i; })) throw new Error("抽到的動作重複了");
  if (trainingRows_("TrainingSessions").some(function (s) { return s.programId === program.id && String(s.date) === date && s.status !== "skipped" && s.templateId; })) throw new Error("這天已經有紀錄，不能重抽");
  var day = trainingDay_(program, [], date, trainingRows_("TrainingPicks"));
  if (!day || day.templateId !== category) throw new Error("這天的大項已經改了，請重新整理");
  var sheet = trainingPicksSheet_();
  trainingWriteRow_(sheet, trainingFindRow_(sheet, { programId: program.id, date: date }), { planJson: JSON.stringify(draw), updatedAt: new Date() });
  return getTraining();
}

// 換某個大項的 2 個主項：block 是第幾個 4 週，只能改現在這段或之後的
function setTrainingMains(p) {
  var program = flexProgramArg_(p);
  var last = Math.ceil((Number(program.weeks) || TRAINING_FLEX_WEEKS) / TRAINING_FLEX_BLOCK);
  var block = numArg_(p.block, "第幾段", { int: true, min: 1, max: last });
  var category = enumArg_(p.category, "大項", TRAINING_FLEX_MAIN_CATEGORIES_);
  var ids = textArg_(p.exerciseIds, "主項", { required: true, max: 50 });
  if (!/^[A-Za-z0-9_]+,[A-Za-z0-9_]+$/.test(ids) || ids.split(",")[0] === ids.split(",")[1]) throw new Error("主項要選 2 個不同的動作");
  var now = trainingDay_(program, [], todayStr_(), []);
  if (now && block < now.block) throw new Error("已經過去的 4 週不能改主項");
  var sheet = trainingMainsSheet_();
  var rowIndex = trainingFindRow_(sheet, { programId: program.id, block: block, category: category });
  var row = { programId: program.id, block: block, category: category, exerciseIds: ids };
  if (!rowIndex) { row.id = Utilities.getUuid(); row.createdAt = new Date(); }
  trainingWriteRow_(sheet, rowIndex, row);
  return getTraining();
}

// 同一計畫同一天一列（重送＝更新）；同時寫 ExerciseLog、幫「今日訓練」打卡（略過不打卡）。
function saveTrainingDay(p) {
  var program = trainingProgramById_(textArg_(p.programId, "計畫", { required: true, max: 100 }));
  var date = dateArg_(p.date, "日期");
  if (date > todayStr_()) throw new Error("還沒到的日期不能記錄");
  var flex = isFlexProgram_(program);
  var day = flex ? trainingDay_(program, trainingRows_("TrainingOverrides"), date, trainingRows_("TrainingPicks")) : trainingDay_(program, [], date);
  if (!day) throw new Error("這天不在計畫期間");
  if (flex && !day.active) throw new Error("這天還沒選大項");
  var pain = function (v, label) { return numArg_(v, label, { emptyValue: "", int: true, min: 0, max: 10 }); };
  var f = {
    programId: program.id, date: date,
    kind: enumArg_(p.kind, "類型", ["home", "pickleball", "both", "none"]),
    templateId: enumArg_(p.templateId, "菜單", flex ? Object.keys(TRAINING_FLEX_CATEGORIES_) : ["A", "B", "C", "D", "E"], { emptyValue: "" }),
    libraryVersion: textArg_(p.libraryVersion, "內容版本", { max: 40 }),
    painMorning: pain(p.painMorning, "晨起足底疼痛"),
    morningChange: enumArg_(p.morningChange, "晨起變化", ["same", "worse", "better"], { emptyValue: "" }),
    painBefore: pain(p.painBefore, "訓練前足底疼痛"),
    painAfter: pain(p.painAfter, "訓練後足底疼痛"),
    fatigue: enumArg_(p.fatigue, "疲勞", ["normal", "tired", "exhausted"], { emptyValue: "" }),
    poorSleep: boolArg_(p.poorSleep),
    warnings: textArg_(p.warnings, "警訊", { max: 100 }),
    suggestion: enumArg_(p.suggestion, "建議", ["STOP", "REST", "REDUCED", "NORMAL"], { emptyValue: "" }),
    reasons: textArg_(p.reasons, "原因", { max: 500 }),
    choice: enumArg_(p.choice, "選擇", flex ? ["normal", "reduced", "increased", "rest", "stop"] : ["normal", "reduced", "recovery", "rest", "stop"], { emptyValue: "" }),
    plannedJson: trainingJsonArg_(p.plannedJson, "原定菜單"),
    adjustedJson: trainingJsonArg_(p.adjustedJson, "調整後菜單"),
    actualJson: trainingJsonArg_(p.actualJson, "實際紀錄"),
    status: enumArg_(p.status, "結果", TRAINING_STATUSES),
    minutes: numArg_(p.minutes, "居家訓練分鐘", { emptyValue: "", int: true, min: 0, max: 300 }),
    rpe: numArg_(p.rpe, "自覺強度", { emptyValue: "", int: true, min: 0, max: 10 }),
    pickleJson: trainingJsonArg_(p.pickleJson, "打球紀錄", 2000),
    note: textArg_(p.note, "備註", { max: 500 }),
    updatedAt: new Date(),
  };
  if (flex && f.templateId !== day.templateId) throw new Error("這天的大項已經改了，請重新整理");
  if (flex && !day.pickle && trainingPickleMinutes_(f.pickleJson) > 0) throw new Error("這天沒有排打球，要先在排程加上");
  if (flex && !day.templateId && (f.kind === "home" || f.kind === "both" || f.minutes)) throw new Error("這天沒有排居家訓練");
  // 增量的底線在後端再擋一次；完整條件在前端 canIncrease
  // 已經存過的增量紀錄可以改數字（例如補正疼痛分數），不再擋
  var wasIncreased = flex && f.choice === "increased" && trainingRows_("TrainingSessions").some(function (s) {
    return s.programId === program.id && String(s.date) === date && s.choice === "increased" && ["completed", "reduced", "recovery"].indexOf(s.status) >= 0;
  });
  if (flex && f.choice === "increased" && !wasIncreased) {
    if (day.testWeek) throw new Error("測試週不能增量");
    if (f.painBefore === "") throw new Error("增量前要先填足底疼痛");
    if (f.painBefore >= 3) throw new Error("足底疼痛 3 以上不能增量");
  }
  // 先把 ExerciseLog 要寫的內容驗證好，全部通過才寫
  var ex = [];
  if (f.minutes && ["completed", "reduced", "recovery"].indexOf(f.status) >= 0) {
    var low = f.status === "recovery" || f.templateId === "C" || f.templateId === "E" || TRAINING_FLEX_LOW_.indexOf(f.templateId) >= 0;
    ex.push(exerciseFields_({ type: low ? "lowimpact" : "strength", minutes: f.minutes, rpe: f.rpe || "", note: TRAINING_EXERCISE_NOTE_HOME + " " + (TRAINING_FLEX_CATEGORIES_[f.templateId] || f.templateId || "") }, date));
  }
  var pk = f.pickleJson ? JSON.parse(f.pickleJson) : null;
  if (pk && pk.minutes) ex.push(exerciseFields_({ type: "pickleball", minutes: pk.minutes, rpe: pk.rpe || "", note: TRAINING_EXERCISE_NOTE_PICKLE }, date));

  var sheet = trainingSessionsSheet_();
  var values = sheet.getDataRange().getValues();
  var h = values[0], pc = h.indexOf("programId"), dc = h.indexOf("date");
  var rowIndex = 0;
  for (var i = 1; i < values.length; i++) {
    if (values[i][pc] === program.id && normalizeDateCell_(values[i][dc]) === date) { rowIndex = i + 1; break; }
  }
  if (!rowIndex) { f.id = Utilities.getUuid(); f.createdAt = new Date(); }
  trainingWriteRow_(sheet, rowIndex, f);
  // 先清掉這天由訓練頁寫進 ExerciseLog 的列再寫，避免改選項後殘留
  removeTrainingExercise_(date);
  if (ex.length) writeExercise_(date, ex);
  if (f.status !== "skipped") {
    try { markHabitProgress_(TRAINING_HABIT_ID, date); } catch (e) { Logger.log("今日訓練打卡失敗：" + e.message); }
  } else {
    try { clearDailyHabitLog_(TRAINING_HABIT_ID, date); } catch (e) { Logger.log("今日訓練取消打卡失敗：" + e.message); }
  }
  return getTraining();
}

// 訓練頁寫進 ExerciseLog 的列：note 是「居家訓練 …」（strength／lowimpact）或「訓練頁記錄」（pickleball）
var TRAINING_EXERCISE_NOTE_HOME = "居家訓練";
var TRAINING_EXERCISE_NOTE_PICKLE = "訓練頁記錄";
function isTrainingExerciseRow_(type, note) {
  note = String(note || "");
  if (type === "pickleball") return note === TRAINING_EXERCISE_NOTE_PICKLE;
  return (type === "strength" || type === "lowimpact") && note.indexOf(TRAINING_EXERCISE_NOTE_HOME) === 0;
}
function removeTrainingExercise_(date) {
  var sheet = exerciseSheet_();
  var values = sheet.getDataRange().getValues();
  var h = values[0], dc = h.indexOf("date"), tc = h.indexOf("type"), nc = h.indexOf("note");
  for (var i = values.length - 1; i >= 1; i--) {
    if (normalizeDateCell_(values[i][dc]) === date && isTrainingExerciseRow_(String(values[i][tc]), values[i][nc])) sheet.deleteRow(i + 1);
  }
}

// 每日習慣取消某一天的打卡（刪掉那一列）；習慣不存在或沒打卡就什麼都不做
function clearDailyHabitLog_(habitId, dateStr) {
  var sheet = getSheet("HabitLog");
  var values = sheet.getDataRange().getValues();
  for (var i = values.length - 1; i >= 1; i--) {
    if (values[i][1] === habitId && normalizeDateCell_(values[i][2]) === dateStr) sheet.deleteRow(i + 1);
  }
}

// 成果測試：items = [{ testKey, side("L"/"R"/""), value }]；value 空白＝刪掉那一筆（沒測就沒有紀錄，不會變成 0）
function saveTrainingTests(p) {
  var program = trainingProgramById_(textArg_(p.programId, "計畫", { required: true, max: 100 }));
  var weekIndex = numArg_(p.weekIndex, "週次", { int: true, min: 1, max: Number(program.weeks) || 8 });
  var date = dateArg_(p.date, "測試日期");
  if (date > todayStr_()) throw new Error("還沒到的日期不能記錄");
  if (!trainingDay_(program, [], date)) throw new Error("測試日期不在這一期的期間");
  var conditionsJson = trainingJsonArg_(p.conditionsJson, "測量條件", 2000);
  var note = textArg_(p.note, "備註", { max: 300 });
  var items = parseJsonArg_(p.items, "測試項目");
  if (!Array.isArray(items) || !items.length) throw new Error("至少要有一項");
  var clean = items.map(function (it) {
    var key = String(it.testKey || "");
    if (!Object.prototype.hasOwnProperty.call(TRAINING_TEST_KEYS, key)) throw new Error("測試項目不對：" + key);
    var side = enumArg_(it.side, "左右", ["L", "R"], { emptyValue: "" });
    if (key === "singleLeg" && !side) throw new Error("單腳站要分左右");
    var value = numArg_(it.value, "測試數值", { emptyValue: "", min: 0, max: key === "singleLeg" ? 60 : key === "lateralStick" ? 10 : 200 });
    return { testKey: key, side: side, value: value };
  });
  var seen = {};
  clean.forEach(function (c) {
    var k = c.testKey + "|" + c.side;
    if (seen[k]) throw new Error("同一個測試項目重複了：" + c.testKey + (c.side ? "（" + c.side + "）" : ""));
    seen[k] = true;
  });
  var sheet = trainingTestsSheet_();
  var values = sheet.getDataRange().getValues();
  var h = values[0], pc = h.indexOf("programId"), wc = h.indexOf("weekIndex"), kc = h.indexOf("testKey"), sc = h.indexOf("side");
  clean.forEach(function (c) {
    for (var i = values.length - 1; i >= 1; i--) {
      if (values[i][pc] === program.id && Number(values[i][wc]) === weekIndex && values[i][kc] === c.testKey && String(values[i][sc]) === c.side) sheet.deleteRow(i + 1);
    }
    values = sheet.getDataRange().getValues();
  });
  clean.forEach(function (c) {
    if (c.value === "") return;
    trainingWriteRow_(sheet, 0, { id: Utilities.getUuid(), programId: program.id, weekIndex: weekIndex, date: date, testKey: c.testKey, side: c.side,
      value: c.value, unit: TRAINING_TEST_KEYS[c.testKey], conditionsJson: conditionsJson, note: note, createdAt: new Date() });
  });
  return getTraining();
}


// ---- 工具分頁：反應測試／四方向選擇／拋接計數（ReactionLog）----
// 是「螢幕點擊」與「自己數的次數」，不是測得的肢體反應時間；不給評分或醫療判斷。
function reactionMedian_(arr) {
  var a = arr.slice().sort(function (x, y) { return x - y; });
  var m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}
// times 只含有效的（不含提前點擊）；算法與前端 reactionStats 相同（回歸檢查比對）。
function reactionStatsFromTimes_(times, falseStarts) {
  var sum = times.reduce(function (a, b) { return a + b; }, 0);
  return {
    times: times, falseStarts: falseStarts,
    avgMs: Math.round(sum / times.length), bestMs: Math.min.apply(null, times), medianMs: Math.round(reactionMedian_(times)),
  };
}

function addReactionLog(p) {
  var date = dateArg_(p.date, "日期");
  if (date > todayStr_()) throw new Error("還沒到的日期不能記錄");
  var tool = enumArg_(p.tool, "工具", REACTION_TOOLS);
  var f = { date: date, tool: tool, mode: "", durationSec: "", commands: "", success: "", miss: "", statsJson: "" };
  var cnt = function (v, label, max) { return numArg_(v, label, { emptyValue: "", int: true, min: 0, max: max }); };
  if (tool === "simple") {
    var stats = parseJsonArg_(p.statsJson, "測試結果");
    var times = stats && stats.times;
    if (!Array.isArray(times) || times.length !== 10) throw new Error("一組要有 10 次有效測試");
    var clean = times.map(function (t) { return numArg_(t, "反應時間", { int: true, min: 1, max: 10000 }); });
    var fs = numArg_(stats.falseStarts, "提前點擊次數", { emptyValue: 0, int: true, min: 0, max: 200 });
    f.commands = 10;
    f.statsJson = JSON.stringify(reactionStatsFromTimes_(clean, fs));
  } else if (tool === "choice") {
    f.mode = enumArg_(p.mode, "難度", Object.keys(REACTION_CHOICE_MODES));
    f.durationSec = numArg_(p.durationSec, "秒數", { int: true, min: 1, max: 600 });
    f.commands = cnt(p.commands, "指令數", 300);
    if (f.commands === "") throw new Error("指令數不能空白");
    f.success = cnt(p.success, "成功次數", 300);
    f.miss = cnt(p.miss, "失誤次數", 300);
    if ((f.success === "") !== (f.miss === "")) throw new Error("成功與失誤要一起填，或都不填");
    if (f.success !== "" && f.success + f.miss > f.commands) throw new Error("成功加失誤不能超過指令數");
    var r = REACTION_CHOICE_MODES[f.mode];
    f.statsJson = JSON.stringify({ intervalMinSec: r[0], intervalMaxSec: r[1] });
  } else {
    f.mode = enumArg_(p.mode, "動作", REACTION_CATCH_MODES);
    f.durationSec = numArg_(p.durationSec, "秒數", { int: true, min: 1, max: 600 });
    f.success = cnt(p.success, "成功次數", 500);
    f.miss = cnt(p.miss, "失誤次數", 500);
    if (f.success === "" || f.miss === "") throw new Error("成功與失誤次數都要有（沒有就填 0）");
  }
  f.id = Utilities.getUuid(); f.createdAt = new Date();
  trainingWriteRow_(reactionLogSheet_(), 0, f);
  return getTraining();
}

function deleteReactionLog(id) {
  id = textArg_(id, "紀錄", { required: true, max: 100 });
  var sheet = reactionLogSheet_();
  var values = sheet.getDataRange().getValues();
  for (var i = values.length - 1; i >= 1; i--) {
    if (values[i][0] === id) { sheet.deleteRow(i + 1); return getTraining(); }
  }
  throw new Error("找不到這筆紀錄");
}

// ---- 進階建議：使用者按「確認」才記（ProgressionLog），不會改菜單劑量。規則在 training-progress.js ----
function confirmProgression(p) {
  var program = trainingProgramById_(textArg_(p.programId, "計畫", { required: true, max: 100 }));
  var weekIndex = numArg_(p.weekIndex, "週次", { int: true, min: 1, max: Number(program.weeks) || 8 });
  if (calAddDays_(String(program.startDate), (weekIndex - 1) * 7) > todayStr_()) throw new Error("還沒到的週不能確認");
  var items = parseJsonArg_(p.items, "建議項目");
  if (!Array.isArray(items) || !items.length || items.length > 60) throw new Error("建議項目不對");
  var clean = items.map(function (it) {
    var scope = enumArg_(it.scope, "範圍", ["template", "exercise"]);
    var targetId = textArg_(it.targetId, "對象", { required: true, max: 20 });
    if (scope === "template" ? !(isFlexProgram_(program) ? Object.prototype.hasOwnProperty.call(TRAINING_FLEX_CATEGORIES_, targetId) : /^[A-E]$/.test(targetId)) : !/^[A-Za-z0-9_]+$/.test(targetId)) throw new Error("對象不對：" + targetId);
    return { scope: scope, targetId: targetId, state: enumArg_(it.state, "建議", PROGRESSION_STATES), reasons: textArg_(it.reasons, "原因", { max: 500 }) };
  });
  var seen = {};
  clean.forEach(function (c) {
    var k = c.scope + "|" + c.targetId;
    if (seen[k]) throw new Error("同一個對象重複了：" + c.targetId);
    seen[k] = true;
  });
  var sheet = progressionLogSheet_();
  var values = sheet.getDataRange().getValues();
  var h = values[0], pc = h.indexOf("programId"), wc = h.indexOf("weekIndex"), sc = h.indexOf("scope"), tc = h.indexOf("targetId");
  var now = new Date();
  clean.forEach(function (c) {
    var rowIndex = 0;
    for (var i = 1; i < values.length; i++) {
      if (values[i][pc] === program.id && Number(values[i][wc]) === weekIndex && values[i][sc] === c.scope && values[i][tc] === c.targetId) { rowIndex = i + 1; break; }
    }
    var row = { programId: program.id, weekIndex: weekIndex, scope: c.scope, targetId: c.targetId, state: c.state, reasons: c.reasons, confirmedAt: now };
    if (!rowIndex) { row.id = Utilities.getUuid(); row.createdAt = now; }
    trainingWriteRow_(sheet, rowIndex, row);
    values = sheet.getDataRange().getValues();
  });
  return getTraining();
}
