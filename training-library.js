// ====== 訓練：動作庫、菜單模板、週期主題（通用內容，不含任何個人數值）======
// 個人資料一律只放 Sheet，不寫進這裡（repo 是公開的）。
// 改了動作或菜單 → 更新 TRAINING_LIBRARY_VERSION；紀錄存的是當時的菜單快照。一期 8 週內容固定。

const TRAINING_LIBRARY_VERSION = "2026-12.8";

// 動作類別（菜單時間分布用；不是生理測量）
const TRAINING_CATEGORIES = {
  lower: "下肢肌力與穩定",
  hipCore: "髖部與核心",
  reaction: "反應與協調",
  upper: "上肢與肩胛",
  mobility: "活動度與恢復",
  cardio: "有氧",
  warmup: "暖身／緩和",
};

const TRAINING_EQUIPMENT = {
  chair: "穩固的椅子", shortBand: "短彈力帶（環狀）", longBand: "長彈力帶", anchor: "安全固定點",
  wall: "牆面", table: "穩固桌面", balls: "網球 2 顆", targets: "4 個觸碰目標", mat: "地墊",
};

// footLoad：足部負荷。none＝坐／躺；low＝雙腳站立、靜態；high＝單腳承重、移動或跨步。
// lateral：側向移動／跨步（評估降量時先拿掉）。
// neck：要撐地、推拉、抱頭或舉手，勾「肩頸不舒服」時不抽；support：用手或前臂撐住身體（核心日限量）。
// dose：{ reps } 或 { reps: [下限, 上限] }、{ seconds }、{ steps }；perSide＝左右各做。
const EXERCISES = {
  // ---- 暖身／緩和 ----
  W_MARCH: {
    id: "W_MARCH", nameZh: "原地踏步", nameEn: "Marching in Place", category: "warmup",
    muscles: ["全身循環"], equipment: [], mode: "time", dose: { seconds: 60 }, tempo: "輕鬆節奏，抬膝不必高",
    cues: ["腳掌整個踩穩再換腳", "手臂自然擺動", "呼吸順暢、能講話的程度"],
    mistakes: ["踮腳尖快跑", "用力跺地"], safety: ["足底不適時改坐姿交替抬腿"],
    pickleball: "提高體溫，讓接下來的動作比較順。", footLoad: "low",
  },
  W_HINGE: {
    id: "W_HINGE", nameZh: "徒手髖鉸鏈", nameEn: "Bodyweight Hip Hinge", category: "warmup",
    muscles: ["臀肌", "腿後側"], equipment: [], mode: "time", dose: { seconds: 60 }, tempo: "慢速，往後 2 秒、回來 2 秒",
    cues: ["雙手放髖部，臀部往後推", "背部保持平直", "膝蓋微彎不前推"],
    mistakes: ["彎腰駝背去低頭", "變成蹲下"], safety: [],
    pickleball: "預熱準備姿勢（ready position）需要的髖部動作。", footLoad: "low",
  },
  W_ANKLE: {
    id: "W_ANKLE", illustration: "E3", nameZh: "足踝活動", nameEn: "Ankle Mobility", category: "warmup",
    muscles: ["小腿", "足踝"], equipment: ["chair"], mode: "time", dose: { seconds: 60 }, tempo: "慢速畫圈",
    cues: ["扶椅站或坐著都可以", "腳踝順逆時針各畫幾圈", "腳尖上抬、放下"],
    mistakes: ["動作太快、太大"], safety: ["足底疼痛時坐著做"],
    pickleball: "讓腳踝準備好啟動與煞車。", footLoad: "none",
  },
  W_SHOULDER: {
    id: "W_SHOULDER", nameZh: "肩繞圈", nameEn: "Shoulder Circles", category: "warmup",
    muscles: ["肩部", "上背"], equipment: [], mode: "time", dose: { seconds: 60 }, tempo: "大而慢的圈",
    cues: ["前後各繞幾圈", "肩胛跟著動", "脖子放鬆"], mistakes: ["聳肩繞小圈"], safety: ["肩頸會痛就縮小圈，或先不做"],
    pickleball: "揮拍前讓肩關節活動開。", footLoad: "none",
  },
  W_HIPTURN: {
    id: "W_HIPTURN", illustration: "B2_ALT", nameZh: "輕度轉髖", nameEn: "Gentle Hip Turns", category: "warmup",
    muscles: ["髖部", "腹斜肌"], equipment: [], mode: "time", dose: { seconds: 60 }, tempo: "左右慢轉",
    cues: ["雙腳與肩同寬，膝微彎", "髖帶著上身左右轉", "後腳跟可自然轉起"],
    mistakes: ["腳釘死只扭腰", "甩手借力"], safety: ["幅度在舒服範圍內"],
    pickleball: "預熱正反手的轉體。", footLoad: "low",
  },
  CD_EASY: {
    id: "CD_EASY", nameZh: "慢速踏步與呼吸", nameEn: "Easy Walk & Breathe", category: "warmup",
    muscles: ["全身"], equipment: [], mode: "time", dose: { seconds: 60 }, tempo: "放慢，吐氣比吸氣長",
    cues: ["慢慢踏步或原地走", "吸氣 3 秒、吐氣 5 秒", "肩膀放鬆"], mistakes: ["一做完就坐下不動"],
    safety: ["足底不適時改坐姿呼吸"], pickleball: "讓心跳慢慢回來。", footLoad: "low",
  },

  // ---- A 下肢穩定 ----
  A1: {
    id: "A1", nameZh: "椅子深蹲", nameEn: "Chair Squat", category: "lower",
    muscles: ["股四頭肌", "臀大肌"], equipment: ["chair"], mode: "reps", dose: { reps: 8 },
    tempo: "下降 3 秒・輕碰椅面・站起", resistance: "徒手",
    cues: ["雙腳略寬於肩，腳掌整個踩穩", "臀部往後找椅子，慢慢坐下去", "膝蓋朝向腳尖方向", "輕碰椅面就站起，不要整個坐下休息"],
    mistakes: ["一下子坐下去（沒控制）", "膝蓋往內夾", "腳跟離地", "起身時憋氣"],
    safety: ["不憋氣：下去吸、起來吐", "椅子靠牆放，避免滑動"],
    pickleball: "低重心控制，對應接低球時穩穩蹲下、再站起回位。",
    regression: "加高椅面（墊坐墊），或縮小下降幅度。",
    progression: "先把下降拉到 4 秒；穩了再胸前抱輕物；最後才降低椅高。",
    footLoad: "low", illustration: "A1",
  },
  A2: {
    id: "A2", nameZh: "彈力帶臀橋", nameEn: "Band Glute Bridge", category: "hipCore",
    muscles: ["臀大肌", "臀中肌"], equipment: ["shortBand", "mat"], mode: "reps", dose: { reps: 10 },
    tempo: "上 1 秒・頂端停 1 秒・下 2 秒", resistance: "短帶置膝上",
    cues: ["仰躺屈膝，腳掌踩地與髖同寬", "短帶套在膝蓋上方，膝蓋微微往外撐", "臀部夾緊把骨盆抬起，頂端停 1 秒"],
    mistakes: ["抬太高變成拱腰", "膝蓋被帶子拉往內", "用腳尖推"],
    safety: ["出力時吐氣，不憋氣", "腰部不舒服就降低高度"],
    pickleball: "臀肌是下肢發力與煞車的主力，也幫膝蓋穩定。",
    regression: "不套帶子。", progression: "頂端停 3 秒，或換較緊的帶子。",
    footLoad: "none",
  },
  A3: {
    id: "A3", nameZh: "扶椅單腳站立", nameEn: "Supported Single-leg Balance", category: "lower",
    muscles: ["足踝穩定肌群", "臀中肌"], equipment: ["chair"], mode: "time", dose: { seconds: 20, perSide: true },
    tempo: "靜態維持", resistance: "徒手",
    cues: ["手扶穩固椅背", "支撐腳膝蓋微彎", "骨盆保持水平，不往一側掉", "眼睛看前方一個固定點"],
    mistakes: ["膝蓋鎖死", "骨盆歪向一側", "整個人靠在椅子上"],
    safety: ["支撐物一定在手邊", "足底疼痛時縮短秒數或兩腳站"],
    pickleball: "單腳承重的穩定度，對應跨步截擊時的平衡。",
    regression: "抬起的腳尖輕點地。",
    progression: "雙手扶 → 指尖輕扶 → 不扶 30 秒（支撐物仍在旁邊）。",
    footLoad: "high",
  },
  A4: {
    id: "A4", nameZh: "側向重心轉移", nameEn: "Lateral Weight Shift", category: "lower",
    muscles: ["臀中肌", "內收肌", "股四頭肌"], equipment: [], mode: "reps", dose: { reps: 6, perSide: true },
    tempo: "移過去・停 2 秒・回中間", resistance: "徒手",
    cues: ["雙腳打開比肩寬", "臀部往後坐，重心移到一側腳", "膝蓋對準腳尖，停 2 秒", "推回中間再換邊"],
    mistakes: ["膝蓋往內倒", "只是上身側彎", "腳掌離地"],
    safety: ["幅度從小開始"],
    pickleball: "側向煞車的基本功：重心移過去能停住，才接得到邊線球。",
    regression: "縮小移動距離。", progression: "停 3 秒，或穩定後再加快回中間的速度。",
    footLoad: "high", lateral: true,
  },
  A5: {
    id: "A5", nameZh: "臀部碰牆髖鉸鏈", nameEn: "Wall Hip Hinge", category: "hipCore",
    muscles: ["臀肌", "腿後側"], equipment: ["wall"], mode: "reps", dose: { reps: 10 },
    tempo: "往後 2 秒・碰牆・回來 1 秒", resistance: "徒手",
    cues: ["背對牆站，腳跟離牆約一個腳掌", "臀部往後推去碰牆", "背部保持平直，膝蓋微彎", "臀部夾緊把身體推回站直"],
    mistakes: ["彎腰低頭代替推臀", "膝蓋彎太多變成深蹲", "站直時往後仰"],
    safety: ["腰不舒服就縮小幅度"],
    pickleball: "學會用髖發力，是準備姿勢和 Drive 的基礎。",
    regression: "站離牆近一點。", progression: "站遠一點，或雙手抱輕物。",
    footLoad: "low",
  },

  // ---- B Drive 動力鏈 ----
  B1: {
    id: "B1", nameZh: "彈力帶羅馬尼亞硬舉", nameEn: "Band RDL", category: "hipCore",
    muscles: ["臀肌", "腿後側"], equipment: ["longBand"], mode: "reps", dose: { reps: [8, 12] },
    tempo: "往下 3 秒・站起 1 秒", resistance: "雙腳踩住長帶",
    cues: ["雙腳踩穩帶子中段，雙手握兩端", "臀部往後推，帶子沿腿下滑", "背部平直，感覺大腿後側拉長", "站起時用臀部把髖往前推"],
    mistakes: ["彎腰駝背", "膝蓋彎太多變深蹲", "用手臂拉帶子"],
    safety: ["確認帶子踩穩不會彈脫", "不憋氣"],
    pickleball: "Drive 的力量從髖出來；這個動作訓練髖部發力。",
    regression: "不用帶子，徒手做（同 A5）。", progression: "換較緊的帶子。",
    footLoad: "low",
  },
  B2: {
    id: "B2", nameZh: "彈力帶水平旋轉", nameEn: "Band Horizontal Rotation", category: "hipCore",
    muscles: ["腹斜肌", "髖部"], equipment: ["longBand", "anchor"], mode: "reps", dose: { reps: [6, 8], perSide: true },
    tempo: "轉出 1 秒・回程 2 秒", resistance: "長帶綁在胸口高度的固定點",
    cues: ["側身對固定點，雙手在胸前握帶", "髖先轉，軀幹跟著，手臂最後", "後腳跟自然轉起", "回程放慢，不讓帶子把你拉回去"],
    mistakes: ["腳釘死硬扭膝蓋", "只用手臂拉", "回程放掉"],
    safety: ["出力時吐氣，不憋氣", "固定點必須牢靠", "膝蓋有扭的感覺就縮小幅度"],
    pickleball: "直接對應 Drive 與正手的轉體：髖帶動，力量傳到拍子。",
    regression: "改徒手轉髖（B2_ALT）。", progression: "回程控制穩了再換較緊的帶子。",
    alternatives: ["B2_ALT"], needsAnchor: true, neck: true, footLoad: "low",
  },
  B2_ALT: {
    id: "B2_ALT", nameZh: "徒手轉髖", nameEn: "Bodyweight Hip Rotation", category: "hipCore",
    muscles: ["腹斜肌", "髖部"], equipment: [], mode: "reps", dose: { reps: [6, 8], perSide: true },
    tempo: "轉出 1 秒・回程 2 秒", resistance: "徒手",
    cues: ["準備姿勢站好", "髖先轉、軀幹跟著、手臂跟著做揮拍動作", "後腳跟自然轉起"],
    mistakes: ["腳不動只扭腰"], safety: [],
    pickleball: "沒有固定點時練轉體順序。", note: "替代動作，訓練效果不完全等同 B2。",
    footLoad: "low",
  },
  B3: {
    id: "B3", nameZh: "Pallof 抗旋轉推", nameEn: "Pallof Press", category: "hipCore",
    muscles: ["腹橫肌", "腹斜肌"], equipment: ["longBand", "anchor"], mode: "reps", dose: { reps: [6, 8], perSide: true },
    tempo: "推出 2 秒・停 2 秒・收回 2 秒", resistance: "長帶綁在胸口高度的固定點",
    cues: ["側身對固定點，雙手握帶放胸口", "雙手往正前方推直", "骨盆與胸口一直朝前，不被拉轉", "停 2 秒再慢慢收回"],
    mistakes: ["身體被拉向固定點", "推出去時聳肩", "憋氣"],
    safety: ["固定點必須牢靠", "不憋氣"],
    pickleball: "抗旋轉讓你在快速對打（Hands Battle）時上身穩、拍面穩。",
    regression: "站近固定點（拉力小一點）。", progression: "站遠一點或換較緊的帶子。",
    alternatives: ["E4"], needsAnchor: true, neck: true, footLoad: "low",
  },
  B4: {
    id: "B4", nameZh: "彈力帶划船", nameEn: "Band Row", category: "upper",
    muscles: ["背闊肌", "菱形肌", "後三角肌"], equipment: ["longBand", "anchor"], mode: "reps", dose: { reps: [10, 12] },
    tempo: "拉 1 秒・停 1 秒・回 2 秒", resistance: "長帶綁在胸口高度的固定點",
    cues: ["面向固定點，膝微彎站穩", "手肘往後拉到身體兩側", "肩膀往下沉，肩胛往中間夾", "回程放慢"],
    mistakes: ["聳肩", "身體往後仰借力", "回程讓帶子彈回去"],
    safety: ["出力時吐氣，不憋氣", "固定點必須牢靠"],
    pickleball: "背肌與肩胛穩定，幫揮拍後的減速、保護肩膀。",
    regression: "改坐姿彈力帶划船（B4_ALT）。", progression: "換較緊的帶子，或停 2 秒。",
    alternatives: ["B4_ALT", "B4_ALT2"], needsAnchor: true, neck: true, footLoad: "low", illustration: "B4",
  },
  B4_ALT: {
    id: "B4_ALT", nameZh: "坐姿彈力帶划船", nameEn: "Seated Band Row", category: "upper",
    muscles: ["背闊肌", "菱形肌"], equipment: ["longBand", "mat"], mode: "reps", dose: { reps: [10, 12] },
    tempo: "拉 1 秒・停 1 秒・回 2 秒", resistance: "長帶繞過腳掌",
    cues: ["坐地上雙腿伸直，長帶繞過腳掌", "背打直，手肘往後拉", "肩膀下沉"],
    mistakes: ["駝背", "用身體往後倒來拉"], safety: ["帶子確實繞過腳掌、不會滑脫"],
    pickleball: "沒有固定點時練背肌。", note: "替代動作，不需要固定點。", footLoad: "none",
  },
  B4_ALT2: {
    id: "B4_ALT2", nameZh: "徒手肩胛後收", nameEn: "Scapular Retraction", category: "upper",
    muscles: ["菱形肌", "中斜方肌"], equipment: [], mode: "reps", dose: { reps: [10, 12] },
    tempo: "夾 1 秒・停 2 秒・放 2 秒", resistance: "徒手",
    cues: ["站或坐，手臂放身體兩側或手肘彎 90 度", "肩胛往後往下夾", "停住再放鬆"],
    mistakes: ["聳肩", "挺腰代替夾肩胛"], safety: [],
    pickleball: "肩胛控制。", note: "替代動作，強度比划船低。", footLoad: "none",
  },
  B5: {
    id: "B5", nameZh: "上斜伏地挺身", nameEn: "Incline Push-up", category: "upper",
    muscles: ["胸大肌", "三頭肌", "前三角肌"], equipment: ["wall", "table"], mode: "reps", dose: { reps: [8, 12] },
    tempo: "下 2 秒・上 1 秒", resistance: "徒手",
    cues: ["雙手撐穩固桌面或牆面，略寬於肩", "頭到腳跟一直線", "手肘約 45 度往後，不要往外張"],
    mistakes: ["屁股翹高或腰塌", "頭往前伸", "手肘往外張平"],
    safety: ["桌子要穩，不能滑", "不憋氣"],
    pickleball: "推的力量，對應截擊、推擋與起身。",
    regression: "改撐牆（角度更直立）。", progression: "撐較低的平面（桌 → 椅）。",
    neck: true, footLoad: "low",
  },

  // ---- C 反應與協調 ----
  C1: {
    id: "C1", nameZh: "雙球交叉換手", nameEn: "Two-ball Cross Toss", category: "reaction",
    muscles: ["手眼協調"], equipment: ["balls"], mode: "time", dose: { seconds: 30 },
    tempo: "低高度、穩定節奏",
    cues: ["雙手各拿一顆網球", "同時往上拋到對面那隻手接", "先求接得到，再求快"],
    mistakes: ["拋太高", "眼睛只盯一顆球"], safety: ["可坐著做"],
    pickleball: "雙手協調與視覺追蹤。", progression: "提高一點高度或加快節奏。",
    footLoad: "none",
  },
  C2: {
    id: "C2", nameZh: "雙球交替拋接", nameEn: "Alternating Two-ball Toss", category: "reaction",
    muscles: ["手眼協調"], equipment: ["balls"], mode: "time", dose: { seconds: 30 },
    tempo: "左右交替，固定節奏",
    cues: ["左手拋、右手拋輪流", "每顆回到原本的手", "維持穩定節奏"], mistakes: ["節奏越來越亂還硬撐"],
    safety: ["可坐著做"], pickleball: "節奏感與左右手協調。", footLoad: "none",
  },
  C3: {
    id: "C3", nameZh: "牆壁反彈換手接球", nameEn: "Wall Bounce Switch Catch", category: "reaction",
    muscles: ["手眼協調"], equipment: ["balls", "wall"], mode: "time", dose: { seconds: 30 },
    tempo: "穩定後再變化高度",
    cues: ["離牆約 1–2 公尺", "右手丟、左手接；再左手丟、右手接", "穩了再改變反彈高度"],
    mistakes: ["離牆太近來不及反應"], safety: ["清空周圍地面"],
    pickleball: "球從牆反彈回來，接近球從對面過來的判斷。", footLoad: "low",
  },
  C4: {
    id: "C4", nameZh: "隨機落球反應", nameEn: "Random Ball Drop", category: "reaction",
    muscles: ["選擇反應"], equipment: ["balls"], mode: "time", dose: { seconds: 30 },
    tempo: "看到才動，接完回預備姿勢",
    cues: ["有搭檔：搭檔兩手各拿一顆球，隨機放開一顆，落地彈一下前接住", "一個人：逐步模式按「語音方向：開」，或到「工具」分頁的四方向，App 會念方向，你把球放在那個方向、聽到就伸手去碰／接", "不用看手機，聽到才動"],
    mistakes: ["猜方向先動"], safety: ["不撲接、不衝刺"],
    pickleball: "外部刺激＋選擇反應，最接近球場判斷。", footLoad: "low",
  },
  C5: {
    id: "C5", nameZh: "隨機目標觸碰", nameEn: "Random Target Touch", category: "reaction",
    muscles: ["選擇反應"], equipment: ["targets"], mode: "time", dose: { seconds: 30 },
    tempo: "指令出現才動，碰完回預備姿勢",
    cues: ["四個目標放在手伸得到的地方（左上、右上、左下、右下）", "App 會用語音隨機念方向（逐步模式自動念，或用「工具」分頁的四方向），聽到就去碰，不用看手機", "做完只回想沒碰到幾個，到工具填失誤數（全部碰到就一鍵存）", "每次碰完回到預備姿勢"],
    mistakes: ["沒回預備姿勢就等下一個"], safety: ["可坐姿進行", "目標放在舒適可及範圍，不跨步撲"],
    pickleball: "看到方向 → 選擇 → 出手，再回位。", footLoad: "none",
  },

  // ---- D 下肢肌力與側向煞車 ----
  D1: {
    id: "D1", nameZh: "扶椅分腿蹲", nameEn: "Supported Split Squat", category: "lower",
    muscles: ["股四頭肌", "臀大肌"], equipment: ["chair"], mode: "reps", dose: { reps: [6, 8], perSide: true },
    tempo: "下 2 秒・上 1 秒", resistance: "徒手",
    cues: ["一手扶椅，前後腳站開", "身體垂直往下，淺蹲就好", "前膝對準腳尖", "前腳整個腳掌踩穩"],
    mistakes: ["前膝往內倒", "身體前傾", "蹲太深"],
    safety: ["出力時吐氣，不憋氣", "只做可控的深度", "支撐物一定在手邊"],
    pickleball: "單側腿力量，對應跨步截擊與低球。",
    regression: "縮小深度。", progression: "先加深度（可控範圍內），再減少扶椅。",
    footLoad: "high",
  },
  D2: {
    id: "D2", nameZh: "彈力帶側向走", nameEn: "Band Lateral Walk", category: "lower",
    muscles: ["臀中肌"], equipment: ["shortBand"], mode: "reps", dose: { steps: [6, 8], perSide: true },
    tempo: "小步、慢、腳不拖地",
    cues: ["短帶套在膝蓋上方", "微蹲，往一側跨小步", "雙腳間距維持，帶子保持張力"],
    mistakes: ["膝蓋往內夾", "身體上下起伏", "步子太大"], safety: ["地面淨空"],
    pickleball: "橫移時臀中肌把膝蓋撐穩。",
    regression: "不套帶子。", progression: "先換較緊的帶子，再加快節奏。",
    footLoad: "high", lateral: true,
  },
  D3: {
    id: "D3", nameZh: "側跨一步煞停", nameEn: "Lateral Step and Stick", category: "lower",
    muscles: ["臀中肌", "股四頭肌"], equipment: [], mode: "reps", dose: { reps: 5, perSide: true },
    tempo: "跨出・停 2 秒・回位",
    cues: ["準備姿勢站好", "往側邊跨一步，用跨出去的腳承重停住", "膝蓋對準腳尖，停 2 秒", "推回原位"],
    mistakes: ["跳過去", "停不住還往外滑", "膝蓋往內倒"],
    safety: ["不跳躍", "足底不適時縮小步幅或拿掉"],
    pickleball: "離心煞車：移到位能停住，下一拍才打得穩。",
    regression: "縮小步幅。", progression: "穩住 2 秒後，才慢慢提高跨出速度。",
    footLoad: "high", lateral: true,
  },
  D4: {
    id: "D4", nameZh: "臀橋交替抬腳", nameEn: "Bridge March", category: "hipCore",
    muscles: ["臀大肌", "核心"], equipment: ["mat"], mode: "reps", dose: { reps: [5, 6], perSide: true },
    tempo: "抬腳 1 秒・停 1 秒・放 1 秒",
    cues: ["先做臀橋撐起", "骨盆保持水平，輪流抬一腳", "臀部不往下掉"],
    mistakes: ["骨盆往抬腳那側掉", "拱腰"], safety: ["出力時吐氣，不憋氣"],
    pickleball: "單側髖穩定。", regression: "不穩時改一般臀橋（A2 不套帶）。",
    footLoad: "none",
  },
  D5: {
    id: "D5", nameZh: "坐姿慢速提踵", nameEn: "Seated Calf Raise", category: "lower",
    muscles: ["比目魚肌", "小腿"], equipment: ["chair"], mode: "reps", dose: { reps: 12 },
    tempo: "抬 2 秒・降 3 秒",
    cues: ["坐椅子，腳掌平放", "腳跟慢慢抬起", "慢慢放下"], mistakes: ["彈上彈下"],
    safety: ["足底疼痛時暫停這個動作"],
    pickleball: "小腿與足踝耐力，支撐長時間站位與移動。",
    progression: "大腿上放重物。", regression: "只抬一半高，次數減半。", footLoad: "low",
  },

  // ---- E 恢復與活動度 ----
  E1: {
    id: "E1", nameZh: "Open Book 胸椎旋轉", nameEn: "Open Book", category: "mobility",
    muscles: ["胸椎", "胸大肌"], equipment: ["mat"], mode: "time", dose: { seconds: 180 },
    tempo: "慢，每次打開停 2–3 秒",
    cues: ["側躺屈膝，雙手在胸前併攏", "上側手臂慢慢往後打開，眼睛跟著手", "骨盆和膝蓋不動"],
    mistakes: ["膝蓋跟著翻過去"], safety: ["在舒服範圍內"],
    pickleball: "胸椎轉得動，揮拍不用硬扭腰。", neck: true, footLoad: "none",
  },
  E2: {
    id: "E2", nameZh: "扶椅髖關節活動", nameEn: "Supported Hip Mobility", category: "mobility",
    muscles: ["髖部"], equipment: ["chair"], mode: "time", dose: { seconds: 180 },
    tempo: "小幅、慢",
    cues: ["扶椅站穩", "一腳小幅前後擺、再小幅畫圈", "身體不晃", "做到一半換另一腳"], mistakes: ["甩腿"],
    safety: ["足底疼痛時改坐姿抬膝"], pickleball: "髖關節活動度。", footLoad: "high",
  },
  E3: {
    id: "E3", nameZh: "坐姿足踝活動", nameEn: "Seated Ankle Mobility", category: "mobility",
    muscles: ["足踝", "足底"], equipment: ["chair"], mode: "time", dose: { seconds: 180 },
    tempo: "輕柔",
    cues: ["坐著，腳踝畫圈", "腳尖上抬", "輕柔活動腳趾"], mistakes: ["用力扳"],
    safety: ["有痛就減小幅度"], pickleball: "足踝與足底放鬆。", footLoad: "none",
  },
  E4: {
    id: "E4", nameZh: "Dead Bug 死蟲式", nameEn: "Dead Bug", category: "hipCore",
    muscles: ["腹橫肌", "核心"], equipment: ["mat"], mode: "time", dose: { seconds: 180 },
    tempo: "伸 2 秒・收 2 秒",
    cues: ["仰躺，手朝天花板、髖膝各彎 90 度", "對側手腳慢慢伸出去", "下背貼地不拱腰", "自然呼吸"],
    mistakes: ["腰離地拱起", "伸太快"], safety: ["腰不舒服就縮小伸出幅度", "肩膀不舒服就手放身旁，只動腳"],
    pickleball: "核心穩定（也是 B3 Pallof 的替代）。", regression: "手放身旁，只動腳。", footLoad: "none",
  },
  E5: {
    id: "E5", nameZh: "自選拋接球", nameEn: "Ball Skill Choice", category: "reaction",
    muscles: ["手眼協調"], equipment: ["balls"], mode: "time", dose: { seconds: 360 },
    tempo: "30 秒練習・30 秒休息",
    cues: ["從 C 的拋接動作選兩個，各 3 分鐘", "預設 C1＋C3，當天可換"], mistakes: [],
    safety: ["可坐著做"], pickleball: "恢復日也維持手感。", footLoad: "none", choiceFrom: ["C1", "C2", "C3"], illustration: "C1",
  },
  E6: {
    id: "E6", nameZh: "呼吸放鬆", nameEn: "Relaxed Breathing", category: "mobility",
    muscles: ["呼吸"], equipment: ["mat"], mode: "time", dose: { seconds: 120 },
    tempo: "自然吸氣、緩慢吐氣",
    cues: ["仰躺屈膝", "鼻子自然吸氣", "嘴巴慢慢吐氣，吐得比吸長"], mistakes: ["刻意深吸到頭暈"],
    safety: [], pickleball: "幫助恢復。", footLoad: "none",
  },

  // ==== 新制（自選大項）的動作，2027-02 起使用；第一期菜單（A–E）沒有引用 ====
  // 全部是不跳的版本：說明與進階步驟都不要寫跳躍版，避免進階建議叫人去跳。
  // ---- L 下肢穩定 ----
  L1: {
    id: "L1", nameZh: "站姿提踵", nameEn: "Standing Calf Raise", category: "lower",
    muscles: ["小腿", "足踝"], equipment: ["chair"], mode: "reps", dose: { reps: 10 },
    tempo: "抬 2 秒・停 1 秒・降 3 秒", resistance: "徒手",
    cues: ["手扶穩固椅背，雙腳與髖同寬", "腳跟慢慢抬起，重量放在大拇趾那側", "頂端停 1 秒，再慢慢放下", "身體往正上方，不往前倒"],
    mistakes: ["快速彈上彈下", "腳踝往外翻", "整個人靠在椅子上"],
    safety: ["足底疼痛或晨起較痛時先不做，改跪姿後抬腿（L3）", "椅子要穩，不能滑"],
    pickleball: "小腿耐力，支撐長時間站位與小碎步。",
    regression: "改坐姿提踵（D5），或只抬一半高。", progression: "下降拉長到 4 秒。",
    alternatives: ["L3"], footLoad: "high",
  },
  L2: {
    id: "L2", nameZh: "站姿髖外展", nameEn: "Standing Hip Abduction", category: "lower",
    muscles: ["臀中肌", "足踝穩定肌群"], equipment: ["chair"], mode: "reps", dose: { reps: 8, perSide: true },
    tempo: "抬 1 秒・停 1 秒・放 2 秒", resistance: "徒手",
    cues: ["手扶穩固椅背，支撐腳膝蓋微彎", "另一腳往側邊抬，腳尖朝前", "骨盆保持水平，身體不往旁邊倒", "慢慢放回來"],
    mistakes: ["身體側倒來換高度", "腳尖轉向天花板", "用甩的"],
    safety: ["支撐物一定在手邊", "支撐腳的足底不舒服就換邊或停"],
    pickleball: "臀部側邊把骨盆撐穩，橫移和單腳承重才不會晃。",
    regression: "抬低一點，或腳尖輕點地。", progression: "停留拉長到 2 秒；穩了再套短彈力帶。",
    footLoad: "high",
  },
  L3: {
    id: "L3", nameZh: "跪姿後抬腿", nameEn: "Quadruped Bent-knee Hip Extension", category: "lower",
    muscles: ["臀大肌", "核心"], equipment: ["mat"], mode: "reps", dose: { reps: 6, perSide: true },
    tempo: "抬 2 秒・停 1 秒・放 2 秒", resistance: "徒手",
    cues: ["四足跪姿，手在肩下、膝在髖下", "一腳膝蓋保持彎曲，腳底往天花板推", "大腿抬到跟身體差不多平就停", "肚子收緊，慢慢放回來"],
    mistakes: ["腰往下塌來換高度", "骨盆往旁邊翻", "用甩的"],
    safety: ["出力時吐氣，不憋氣", "膝蓋下墊軟墊", "手腕不舒服改用前臂撐；肩膀或肩胛會痛就先不做", "腰痠就抬低一點"],
    pickleball: "臀部推得動，起步和側跨比較有力。",
    regression: "抬低一點，或改彈力帶臀橋（A2）。", progression: "停留拉長到 3 秒，每側改 5 下。",
    alternatives: ["A2"], neck: true, footLoad: "none",
  },

  // ---- P 動力與上肢 ----
  P1: {
    id: "P1", nameZh: "靠牆伏地挺身", nameEn: "Wall Push-up", category: "upper",
    muscles: ["胸大肌", "三頭肌"], equipment: ["wall"], mode: "reps", dose: { reps: [8, 12] },
    tempo: "靠近 2 秒・推回 1 秒", resistance: "徒手",
    cues: ["雙手撐牆，與肩同高、略寬於肩", "頭到腳跟一直線", "手肘約 45 度往後彎，胸口靠近牆", "平均推回，不甩"],
    mistakes: ["腰塌或屁股往後翹", "只有頭往前伸", "聳肩"],
    safety: ["地面不能滑，穿防滑鞋", "不憋氣"],
    pickleball: "推的力量與肩膀控制，對應截擊與推擋。",
    regression: "站近一點。", progression: "腳往後站遠一點；穩了再換上斜伏地挺身（B5）。",
    neck: true, footLoad: "low",
  },
  P2: {
    id: "P2", nameZh: "彈力帶肩外旋", nameEn: "Band External Rotation", category: "upper",
    muscles: ["旋轉肌群", "後三角肌"], equipment: ["longBand"], mode: "reps", dose: { reps: [8, 12] },
    tempo: "打開 1 秒・停 1 秒・回 2 秒", resistance: "雙手握短一點的長帶",
    cues: ["手肘夾在身體兩側，彎 90 度", "雙手握住帶子，前臂往外打開", "肩胛往後往下，胸口打開", "慢慢回來，不被帶子彈回"],
    mistakes: ["手肘離開身體", "聳肩", "手腕往外折"],
    safety: ["出力時吐氣，不憋氣", "用輕的帶子", "肩膀前側有刺痛就停"],
    pickleball: "肩膀後側幫手臂減速，減少反覆揮拍的負擔。",
    regression: "徒手做，或帶子握長一點。", progression: "停留拉長到 2 秒；穩了再把帶子握短一點。",
    neck: true, footLoad: "low",
  },
  P3: {
    id: "P3", nameZh: "低到高斜拉", nameEn: "Low-to-High Band Chop", category: "hipCore",
    muscles: ["腹斜肌", "髖部", "肩部"], equipment: ["longBand"], mode: "reps", dose: { reps: [6, 8], perSide: true },
    tempo: "拉上 1 秒・回程 2 秒", resistance: "一腳踩住長帶",
    cues: ["一腳踩穩帶子，雙手在那側的膝蓋旁握住", "髖先轉，帶著雙手斜向上拉到對側肩膀上方", "後腳跟可以自然轉起", "回程放慢"],
    mistakes: ["只用手臂拉", "腰往後仰", "帶子沒踩牢"],
    safety: ["出力時吐氣，不憋氣", "每次開始前確認帶子踩穩，不會彈到臉", "腰或肩不舒服就縮小幅度"],
    pickleball: "由下往上的轉體發力，對應低球往上帶的揮拍。",
    regression: "徒手做，或只拉到胸口高度。", progression: "回程拉長到 3 秒；穩了再換較緊的帶子。",
    neck: true, footLoad: "low",
  },

  // ---- T 追球與腳步 ----（自己放球，知道方向，所以練的是腳步、預判與低接；不宣稱練到比賽反應）
  T1: {
    id: "T1", nameZh: "跨身低接", nameEn: "Cross-body Low Catch", category: "reaction",
    muscles: ["手眼協調", "臀中肌", "股四頭肌"], equipment: ["balls"], mode: "time", dose: { seconds: 30 },
    tempo: "放球・跨步・接住・回中間",
    cues: ["一手拿球，伸過身體中線後放開", "往那一側跨出一步，屈膝降低", "用同一隻手跨過身體，在低處接住", "先允許彈兩下，站穩回中間再換邊"],
    mistakes: ["只彎腰、膝蓋沒彎", "膝蓋往內倒", "還沒站穩就急著下一球"],
    safety: ["清空周圍，球滾到腳下先停再撿", "跨小步，不撲接、不跳"],
    pickleball: "球落在身體側邊或過中線時，腳先到位再低手接。",
    regression: "跨小步、允許彈兩下。", progression: "成功率約八成後，改成只彈一下就接住。",
    footLoad: "high", lateral: true,
  },
  T2: {
    id: "T2", nameZh: "旋轉低接", nameEn: "Rotational Low Catch", category: "reaction",
    muscles: ["手眼協調", "髖部", "股四頭肌"], equipment: ["balls"], mode: "time", dose: { seconds: 30 },
    tempo: "放球・轉身・接住・回正",
    cues: ["雙腳與肩同寬，膝微彎，球放在身體一側", "放開球，腳、髖、肩一起轉向那側", "成小弓步，彎膝在低處接住", "回正再換邊"],
    mistakes: ["腳釘死只扭膝蓋或腰", "彎腰去撈球", "弓步跨太大"],
    safety: ["後腳跟要能跟著轉", "膝蓋有扭的感覺就縮小幅度"],
    pickleball: "側邊低球的轉身到位，正反手切換的腳步。",
    regression: "只轉身、接高一點的球。", progression: "放球高度降低一點，讓反彈變低、時間變短。",
    footLoad: "high", lateral: true,
  },
  T3: {
    id: "T3", nameZh: "開合低接", nameEn: "Step-out Low Catch", category: "reaction",
    muscles: ["手眼協調", "股四頭肌", "內收肌"], equipment: ["balls"], mode: "time", dose: { seconds: 30 },
    tempo: "放球・左右腳踏開・低接・收回",
    cues: ["雙腳併攏、膝微彎，球在身前輕輕放開", "左右腳依序踏開，屈膝降重心", "球彈起時在兩腿之間低處接住", "收腳回中間，左右手輪流"],
    mistakes: ["彎腰低頭代替屈膝", "膝蓋往內夾", "兩腳同時離地"],
    safety: ["用踏的，兩腳不同時離地", "足底不舒服就縮小步幅或停"],
    pickleball: "低球來時腳先踏開、重心先降，再出手。",
    regression: "雙腳固定站開，只練屈膝接球。", progression: "踏開與收回的節奏加快一點。",
    footLoad: "high", lateral: true,
  },
  T4: {
    id: "T4", nameZh: "換腳低接", nameEn: "Step-switch Low Catch", category: "reaction",
    muscles: ["手眼協調", "股四頭肌", "臀大肌"], equipment: ["balls"], mode: "time", dose: { seconds: 30 },
    tempo: "放球・踏步換腳・低接",
    cues: ["前後腳站開，球在身前放開", "後腳踏到前面、前腳退到後面", "站穩、屈膝，在低處接住", "膝蓋對準腳尖，連續交替"],
    mistakes: ["用跳的換腳", "前膝往內倒", "步伐太長站不穩"],
    safety: ["一次動一隻腳，踏穩再接", "旁邊放穩固的椅子備用"],
    pickleball: "前後調整步伐後馬上能接球。",
    regression: "先不拿球，只練踏步換腳。", progression: "換腳節奏加快一點，仍然一次動一隻腳。",
    footLoad: "high",
  },
  T5: {
    id: "T5", nameZh: "交替抬膝傳球", nameEn: "Under-leg Ball Pass", category: "reaction",
    muscles: ["協調", "髖屈肌", "核心"], equipment: ["balls"], mode: "time", dose: { seconds: 30 },
    tempo: "抬膝・腿下傳球・放下・換邊",
    cues: ["一腳抬膝，大約到髖的高度就好", "球從大腿外側穿到下方，交給另一手", "腳放下踩穩，再換邊反方向傳", "上身挺直，不後仰"],
    mistakes: ["為了傳球彎腰駝背", "聳肩或往後仰", "腳用力跺地"],
    safety: ["站不穩就靠牆邊做", "足底不舒服改坐著傳"],
    pickleball: "單腳站穩時，雙手還能協調做事。",
    regression: "抬低一點，或坐在椅子上傳。", progression: "連續 10 次不掉球後，節奏加快一點。",
    footLoad: "high",
  },
  T6: {
    id: "T6", nameZh: "單腳擺腿拋接", nameEn: "Leg-swing Toss", category: "reaction",
    muscles: ["足踝穩定肌群", "臀中肌", "手眼協調"], equipment: ["balls"], mode: "time", dose: { seconds: 30 },
    tempo: "擺腿與拋接同一個節奏",
    cues: ["單腳站，支撐腳膝蓋微彎", "另一腳前後放鬆小幅擺動", "雙手在胸前小幅左右拋接", "每一輪做到一半換支撐腳"],
    mistakes: ["甩腿太大把身體帶歪", "支撐膝鎖死", "球拋太高"],
    safety: ["站在牆或穩固椅子旁邊", "站不穩先扶著、只練擺腿"],
    pickleball: "身體晃動時，眼睛還能盯住球。",
    regression: "一手扶牆只擺腿，或腳尖點地再拋接。", progression: "擺腿幅度加大一點，拋接高度不變。",
    footLoad: "high",
  },
  T7: {
    id: "T7", nameZh: "移動後停穩", nameEn: "Shuffle and Set", category: "reaction",
    muscles: ["臀中肌", "股四頭肌"], equipment: [], mode: "time", dose: { seconds: 30 },
    tempo: "側移 2 小步・停 2 秒・換邊",
    cues: ["準備姿勢，往側邊踏兩小步", "雙腳踩穩停住，重心在兩腳中間", "雙手在胸前，做截擊預備", "停 2 秒，再往另一側"],
    mistakes: ["停下時身體還往外滑", "雙腳交叉", "站直了才停"],
    safety: ["地面淨空、不能滑", "用踏的，不滑跳"],
    pickleball: "到位先停穩再出手，前場截擊的基本功。",
    regression: "只踏一步。", progression: "踏步加快一點，仍要停滿 2 秒。",
    footLoad: "high", lateral: true,
  },

  // ---- K 核心 ----
  K1: {
    id: "K1", nameZh: "鳥狗式", nameEn: "Bird Dog", category: "hipCore",
    muscles: ["核心", "臀大肌", "背部"], equipment: ["mat"], mode: "reps", dose: { reps: 6, perSide: true },
    tempo: "伸出 2 秒・停 2 秒・收回 2 秒", resistance: "徒手",
    cues: ["四足跪姿，手在肩下、膝在髖下", "對側的手和腳慢慢伸直", "骨盆保持水平，不往旁邊歪", "慢慢收回再換邊"],
    mistakes: ["腿抬太高、腰往下塌", "骨盆翻轉", "抬頭看前面"],
    safety: ["出力時吐氣，不憋氣", "膝蓋下墊軟墊", "手腕不舒服改用前臂撐"],
    pickleball: "手腳在動、軀幹不晃，揮拍時身體比較穩。",
    regression: "只伸腳，或只伸手。", progression: "停留拉長到 3 秒，每側改 5 下。",
    neck: true, support: true, footLoad: "none",
  },
  K2: {
    id: "K2", nameZh: "膝撐側棒式", nameEn: "Knee Side Plank", category: "hipCore",
    muscles: ["腹斜肌", "臀中肌"], equipment: ["mat"], mode: "time", dose: { seconds: 20, perSide: true },
    tempo: "抬起後停住，正常呼吸", resistance: "徒手",
    cues: ["側躺，手肘在肩膀正下方，膝蓋彎曲，上面的手扶髖或指向天花板", "把骨盆往上抬，肩、髖、膝一直線", "肩膀不縮起來", "全程正常呼吸"],
    mistakes: ["骨盆往下掉或往後翹", "肩膀擠到耳朵", "憋氣"],
    safety: ["不憋氣，撐不住就放下來", "肩膀痛就停"],
    pickleball: "側邊核心撐住身體，側向伸展接球不會垮。",
    regression: "縮短到 10 秒，分兩次做。", progression: "每側加到 25 秒。",
    neck: true, support: true, footLoad: "none",
  },
  K3: {
    id: "K3", nameZh: "膝撐棒式", nameEn: "Knee Plank", category: "hipCore",
    muscles: ["腹部", "肩部穩定"], equipment: ["mat"], mode: "time", dose: { seconds: 20 },
    tempo: "停住，正常呼吸", resistance: "徒手",
    cues: ["前臂撐地，手肘在肩膀正下方", "膝蓋著地，肩、髖、膝一直線", "肚子收緊，腰不往下塌", "全程正常呼吸"],
    mistakes: ["腰往下塌", "屁股翹太高", "憋氣"],
    safety: ["不憋氣，腰痠就先停", "肩膀或肩胛會痛就停，改仰躺交替滑腳（K7）", "膝蓋下墊軟墊"],
    pickleball: "軀幹撐得住，長時間低姿勢比較不累。",
    regression: "縮短到 10 秒，分兩次做。", progression: "加到 30 秒。",
    neck: true, support: true, footLoad: "none",
  },
  K4: {
    id: "K4", nameZh: "側腹提膝", nameEn: "Standing Side Crunch", category: "hipCore",
    muscles: ["腹斜肌", "髖屈肌", "足踝穩定肌群"], equipment: [], mode: "reps", dose: { reps: 6, perSide: true },
    tempo: "抬 2 秒・放 2 秒", resistance: "徒手",
    cues: ["站穩，雙手輕放耳後，手肘打開", "一邊膝蓋往側邊抬，同側手肘往下靠近", "感覺側腹縮短，碰不到沒關係", "腳放下踩穩，再做下一次"],
    mistakes: ["用手拉脖子", "上身往前趴", "腳用力跺地"],
    safety: ["出力時吐氣，不憋氣", "旁邊有牆或椅子可以扶", "足底或支撐腳不舒服就改仰躺交替滑腳（K7）", "脖子或肩胛會痛就把手放在腰上"],
    pickleball: "單腳站著時，側邊身體還能出力、不晃。",
    regression: "一手扶椅背，膝蓋抬低一點。", progression: "靠近時停 2 秒再放。",
    alternatives: ["K7"], neck: true, footLoad: "high",
  },
  K5: {
    id: "K5", nameZh: "慢速登山跑", nameEn: "Slow Incline Mountain Climber", category: "hipCore",
    muscles: ["腹部", "髖屈肌", "肩部穩定"], equipment: ["table"], mode: "reps", dose: { reps: 6, perSide: true },
    tempo: "收 2 秒・放 2 秒", resistance: "徒手",
    cues: ["雙手撐穩固桌面，頭到腳跟一直線", "一邊膝蓋慢慢往胸口收", "腳放回原位踩穩，再換另一腳", "肚子收緊，全程正常呼吸"],
    mistakes: ["快速換腳、變成用跳的", "屁股翹高或腰往下塌", "聳肩、憋氣"],
    safety: ["桌子要穩、不能滑，可以靠牆放", "前腳掌或足底不舒服就改仰躺交替滑腳（K7）", "手腕、肩膀或肩胛會痛就停"],
    pickleball: "腿在動、軀幹撐得住，低姿勢移動比較不散。",
    regression: "改撐牆，腳尖往前點地再收回。", progression: "收到胸口時停 2 秒，速度不加快。",
    alternatives: ["K7"], neck: true, support: true, footLoad: "high",
  },
  K6: {
    id: "K6", nameZh: "小幅卷腹", nameEn: "Partial Curl-up", category: "hipCore",
    muscles: ["腹直肌"], equipment: ["mat"], mode: "reps", dose: { reps: 8 },
    tempo: "抬 2 秒・停 1 秒・放 2 秒", resistance: "徒手",
    cues: ["仰躺屈膝，腳掌踩地", "手輕扶頭後方，手肘打開，不出力拉", "吐氣，肩胛骨上緣離地就停", "吸氣，慢慢躺回去"],
    mistakes: ["用手把頭往前拉", "整個上身坐起來", "憋氣"],
    safety: ["脖子、肩胛或腰會痛就停，改死蟲式（E4）", "不憋氣，做不動就先休息"],
    pickleball: "腹部有力，軀幹比較穩。",
    regression: "手放大腿上往膝蓋滑，抬低一點。", progression: "停留拉長到 3 秒。",
    alternatives: ["E4"], neck: true, footLoad: "none",
  },
  K7: {
    id: "K7", nameZh: "仰躺交替滑腳", nameEn: "Alternating Heel Slide", category: "hipCore",
    muscles: ["腹橫肌", "核心"], equipment: ["mat"], mode: "reps", dose: { reps: 8, perSide: true },
    tempo: "滑出 2 秒・收回 2 秒", resistance: "徒手",
    cues: ["仰躺屈膝，雙手自然放身旁", "肚子輕輕收緊，下背貼近地面", "一腳腳跟貼地慢慢往前滑，再收回來", "換邊，全程正常呼吸"],
    mistakes: ["腰拱起來", "憋氣", "滑太快"],
    safety: ["腰不舒服就滑短一點", "穿襪子或腳跟下墊毛巾比較好滑"],
    pickleball: "腿在動、軀幹穩住的入門版，肩頸和足底都輕鬆。",
    regression: "只滑一半距離。", progression: "腳跟離地一點點再伸出去。",
    footLoad: "none",
  },

  // ---- R 在家有氧 ----（輪流做；維持能說話的強度）
  R1: {
    id: "R1", nameZh: "左右踏步", nameEn: "Side Step Touch", category: "cardio",
    muscles: ["全身循環", "臀中肌"], equipment: [], mode: "time", dose: { seconds: 60 }, tempo: "穩定節奏，能說話",
    cues: ["往側邊踏一步，另一腳跟上併攏", "換邊，左右來回", "手臂跟著自然打開", "膝蓋微彎，腳步放輕"],
    mistakes: ["步伐太大", "腳用力跺地", "快到講不出話"],
    safety: ["不跳；喘到不能說話就放慢", "胸痛、暈眩或異常喘立刻停"],
    pickleball: "側向移動的節奏與耐力。",
    regression: "步幅縮小，手臂放下。", progression: "手臂抬高一點，仍要能說話。",
    footLoad: "high", lateral: true,
  },
  R2: {
    id: "R2", nameZh: "前後踏步", nameEn: "Front-back Step", category: "cardio",
    muscles: ["全身循環", "下肢"], equipment: [], mode: "time", dose: { seconds: 60 }, tempo: "穩定節奏，能說話",
    cues: ["一腳往前踏、收回，再往後踏、收回", "每一輪做到一半換腳帶頭", "整個腳掌踩穩", "手臂自然擺動"],
    mistakes: ["只用腳尖點地", "身體前後晃太大", "快到講不出話"],
    safety: ["不跳；喘到不能說話就放慢", "胸痛、暈眩或異常喘立刻停"],
    pickleball: "上前與後退的步伐節奏。",
    regression: "步幅縮小。", progression: "手臂擺大一點，仍要能說話。",
    footLoad: "high",
  },
  R3: {
    id: "R3", nameZh: "舒適抬膝", nameEn: "Easy Knee Lift", category: "cardio",
    muscles: ["全身循環", "髖屈肌", "核心"], equipment: [], mode: "time", dose: { seconds: 60 }, tempo: "穩定節奏，能說話",
    cues: ["雙手舉到肩膀旁", "抬起一邊膝蓋，雙手往下帶", "腳輕輕放下，換邊", "上身挺直"],
    mistakes: ["為了抬高而後仰", "彎腰去碰膝蓋", "腳用力跺地"],
    safety: ["不跳；喘到不能說話就放慢", "胸痛、暈眩或異常喘立刻停"],
    pickleball: "全身動起來，累積打球的底子。",
    regression: "抬低一點，或改原地踏步。", progression: "膝蓋抬到髖的高度，仍要能說話。",
    neck: true, footLoad: "high",
  },
  R4: {
    id: "R4", nameZh: "交替出拳", nameEn: "Alternating Punches", category: "cardio",
    muscles: ["全身循環", "肩部", "核心"], equipment: [], mode: "time", dose: { seconds: 60 }, tempo: "穩定節奏，能說話",
    cues: ["雙腳與肩同寬、膝微彎", "雙手放在下巴前，輪流往前出拳", "手肘不鎖死，收回再換手", "軀幹跟著小幅轉動"],
    mistakes: ["手肘打到鎖死", "聳肩", "憋氣"],
    safety: ["喘到不能說話就放慢", "胸痛、暈眩或異常喘立刻停"],
    pickleball: "雙腳不動也能提高心跳，順便練手臂回位。",
    regression: "放慢，拳頭高度降低。", progression: "出拳節奏快一點，仍要能說話。",
    neck: true, footLoad: "low",
  },
  R5: {
    id: "R5", nameZh: "坐姿踏步出拳", nameEn: "Seated March and Punch", category: "cardio",
    muscles: ["全身循環", "髖屈肌", "肩部"], equipment: ["chair"], mode: "time", dose: { seconds: 60 }, tempo: "穩定節奏，能說話",
    cues: ["坐在椅子前半，背挺直", "抬起一腳，同時對側手往前出拳", "放下再換邊", "腳輕輕放"],
    mistakes: ["往後靠著椅背", "駝背", "憋氣"],
    safety: ["椅子要穩，不能滑", "胸痛、暈眩或異常喘立刻停"],
    pickleball: "足底需要休息的日子，也能維持體能。",
    regression: "只踏步，不出拳。", progression: "節奏快一點，仍要能說話。",
    neck: true, footLoad: "none",
  },
  R6: {
    id: "R6", nameZh: "抬膝胯下擊掌", nameEn: "Under-leg Clap March", category: "cardio",
    muscles: ["全身循環", "髖屈肌", "核心"], equipment: [], mode: "time", dose: { seconds: 60 },
    tempo: "穩定節奏，能說話",
    cues: ["站直，雙手在胸前打開", "抬起一邊膝蓋，雙手在大腿下方拍一下", "腳輕輕放下踩穩，雙手打開", "換邊，一次只動一隻腳"],
    mistakes: ["彎腰駝背去拍手", "換腳時跳起來", "腳用力跺地"],
    safety: ["不跳；喘到不能說話就放慢", "站不穩就靠近牆邊", "胸痛、暈眩或異常喘立刻停"],
    pickleball: "手腳一起動，單腳站穩時還能做別的事。",
    regression: "膝蓋抬低，雙手改拍大腿上面。", progression: "膝蓋抬到髖的高度，仍要能說話。",
    footLoad: "high",
  },
  R7: {
    id: "R7", nameZh: "坐姿交替踏步", nameEn: "Seated March", category: "cardio",
    muscles: ["全身循環", "髖屈肌"], equipment: ["chair"], mode: "time", dose: { seconds: 60 }, tempo: "穩定節奏，能說話",
    cues: ["坐在椅子前半，背挺直", "雙手放大腿旁或扶椅面", "左右腳輪流抬起、輕輕放下", "呼吸順暢"],
    mistakes: ["往後倒來抬腿", "駝背", "憋氣"],
    safety: ["椅子要穩，不能滑", "胸痛、暈眩或異常喘立刻停"],
    pickleball: "足底和肩頸都要休息的日子，也能動一動。",
    regression: "抬低一點，放慢。", progression: "抬高一點或快一點，仍要能說話。",
    footLoad: "none",
  },

  // ---- S 伸展 ----（每側約 30 秒，左右輪流到時間結束）
  S1: {
    id: "S1", nameZh: "小腿伸展", nameEn: "Wall Calf Stretch", category: "mobility",
    muscles: ["小腿"], equipment: ["wall"], mode: "time", dose: { seconds: 180 }, tempo: "每側停 30 秒，左右輪流",
    cues: ["雙手扶牆，前後腳站開", "後腳伸直、腳跟踩地，腳尖朝前", "身體慢慢往前，小腿有輕輕拉的感覺", "停在這裡，正常呼吸，不要憋氣"],
    mistakes: ["後腳跟離地", "腳尖往外轉", "用彈的"],
    safety: ["拉到有感覺就好，不拉到痛", "足底或跟腱痛就縮小幅度"],
    pickleball: "打球後放鬆一直在用的小腿。",
    footLoad: "low",
  },
  S2: {
    id: "S2", nameZh: "大腿後側伸展", nameEn: "Seated Hamstring Stretch", category: "mobility",
    muscles: ["大腿後側"], equipment: ["chair"], mode: "time", dose: { seconds: 180 }, tempo: "每側停 30 秒，左右輪流",
    cues: ["坐在椅子前緣，一腳伸直、腳跟著地", "背打直，從髖往前傾", "大腿後側有輕輕拉的感覺就停", "慢慢呼吸，再換邊"],
    mistakes: ["駝背去搆腳尖", "膝蓋用力鎖死", "用彈的"],
    safety: ["椅子要穩，不能滑", "腿後有麻或電的感覺就停"],
    pickleball: "大腿後側放鬆，低姿勢時髖比較好往後坐。",
    footLoad: "none",
  },
  S3: {
    id: "S3", nameZh: "髖前側伸展", nameEn: "Half-kneeling Hip Flexor Stretch", category: "mobility",
    muscles: ["髖屈肌", "大腿前側"], equipment: ["mat"], mode: "time", dose: { seconds: 180 }, tempo: "每側停 30 秒，左右輪流",
    cues: ["一膝跪在軟墊上，另一腳踩在前面", "後腿那側臀部夾緊", "身體直直往前移一點", "髖前側有輕輕拉的感覺就停"],
    mistakes: ["腰往後拱來換幅度", "身體往前趴", "前膝往內倒"],
    safety: ["膝蓋下墊厚一點", "旁邊放椅子，起身時扶著"],
    pickleball: "久坐和長時間屈膝後，讓髖打開。",
    footLoad: "none",
  },
  S4: {
    id: "S4", nameZh: "胸肩伸展", nameEn: "Hands-behind Chest Stretch", category: "mobility",
    muscles: ["胸大肌", "前三角肌"], equipment: [], mode: "time", dose: { seconds: 180 }, tempo: "停 30 秒・休息 10 秒，重複",
    cues: ["站直，雙手在背後交握", "肩胛往後往下", "手臂慢慢往後延伸，胸口打開", "慢慢呼吸"],
    mistakes: ["腰往後拱", "頭往前伸", "聳肩"],
    safety: ["肩膀前側刺痛就停", "手握不到就抓一條毛巾"],
    pickleball: "放鬆揮拍一直在用的胸口與肩膀前側。",
    neck: true, footLoad: "low",
  },
  S5: {
    id: "S5", nameZh: "貓牛式", nameEn: "Cat-Cow", category: "mobility",
    muscles: ["胸椎", "背部", "腹部"], equipment: ["mat"], mode: "time", dose: { seconds: 180 }, tempo: "跟著呼吸，吐氣拱背・吸氣胸口往前",
    cues: ["四足跪姿，手在肩下、膝在髖下", "吐氣，背慢慢往上拱，頭自然垂下", "吸氣，胸口往前往下，背輕輕下沉", "慢慢來回，脖子跟著背走"],
    mistakes: ["用力仰頭", "只動脖子和腰，上背沒動", "速度太快"],
    safety: ["膝蓋下墊軟墊", "手腕不舒服改用前臂撐", "在不痛的範圍內，會痛或手麻就停"],
    pickleball: "上背和腰活動開，轉身揮拍比較順。",
    neck: true, footLoad: "none",
  },
};

// 菜單：warmup / cooldown 是 [{ id, seconds }]；stations 每站 stationSec（含休息與換邊）× rounds 輪；
// blocks（C、E 用）是 [{ id, seconds, workSec, restSec }]，依分鐘分段。
const WORKOUT_TEMPLATES = {
  A: {
    id: "A", title: "下肢穩定與動作控制", day: 1, rpeHint: "3–4",
    purpose: "建立下肢穩定與離心控制；隔天打球，所以不要做到累。",
    warmup: [{ id: "W_MARCH", seconds: 60 }, { id: "W_HINGE", seconds: 60 }, { id: "W_ANKLE", seconds: 60 }],
    stations: ["A1", "A2", "A3", "A4", "A5"], stationSec: 90, rounds: 2,
    cooldown: [{ id: "CD_EASY", seconds: 120 }],
    note: "次數是上限，不趕時間。",
  },
  B: {
    id: "B", title: "Drive 動力鏈與全身肌力", day: 3, rpeHint: "4–6",
    purpose: "下肢 → 髖 → 軀幹 → 肩臂的力量傳遞；肌力支持技術，但不取代實際擊球。",
    warmup: [{ id: "W_SHOULDER", seconds: 60 }, { id: "W_HINGE", seconds: 60 }, { id: "W_HIPTURN", seconds: 60 }],
    stations: ["B1", "B2", "B3", "B4", "B5"], stationSec: 90, rounds: 2,
    cooldown: [{ id: "CD_EASY", seconds: 120 }],
    note: "B2、B3、B4 需要安全固定點；沒有就用替代動作（效果不完全等同）。",
    concept: "chain",
  },
  C: {
    id: "C", title: "手眼協調與反應", day: 4, rpeHint: "低身體負荷",
    purpose: "C1–C3 練協調，C4–C5 練看到外部刺激後的選擇反應。",
    warmup: [{ id: "W_SHOULDER", seconds: 60 }],
    blocks: [
      { id: "C1", seconds: 180, workSec: 30, restSec: 30 },
      { id: "C2", seconds: 180, workSec: 30, restSec: 30 },
      { id: "C3", seconds: 240, workSec: 30, restSec: 30 },
      { id: "C4", seconds: 240, workSec: 30, restSec: 30 },
      { id: "C5", seconds: 240, workSec: 30, restSec: 30 },
    ],
    cooldown: [{ id: "CD_EASY", seconds: 60 }],
    note: "指令間隔：入門 2.5–4 秒、進階 1.5–2.5 秒、快速 0.9–1.6 秒；動作品質穩定才加速。App 只記錄指令數，不是測得的真實反應時間。",
  },
  D: {
    id: "D", title: "下肢肌力、側向移動與煞車", day: 6, rpeHint: "4–6",
    purpose: "單側肌力與離心煞車；球後還沒恢復就降量。",
    warmup: [{ id: "W_MARCH", seconds: 60 }, { id: "W_HINGE", seconds: 60 }, { id: "W_ANKLE", seconds: 60 }],
    stations: ["D1", "D2", "D3", "D4", "D5"], stationSec: 90, rounds: 2,
    cooldown: [{ id: "CD_EASY", seconds: 120 }],
  },
  E: {
    id: "E", title: "活動度、反應與恢復", day: 0, rpeHint: "2–3",
    purpose: "恢復日：活動度、輕鬆手感、放鬆；必要時完全休息。",
    warmup: [],
    blocks: [
      { id: "E1", seconds: 180 }, { id: "E2", seconds: 180 }, { id: "E3", seconds: 180 },
      { id: "E4", seconds: 180 }, { id: "E5", seconds: 360, workSec: 30, restSec: 30 }, { id: "E6", seconds: 120 },
    ],
    cooldown: [],
  },
};

// 每週哪天做哪套在 training-logic.js 的 TRAINING_WEEKDAY_TEMPLATE（首頁也要用）。

// ---- 新制（2027-02 起，自選大項＋抽動作）----
// pool 可以抽的動作；mains 預設的 2 個固定主項；format：station＝90 秒 × 2 輪、interval＝每個動作 3 分鐘做做停停、
// circuit＝1 分鐘一個動作輪好幾圈、hold＝每個動作連續 3 分鐘。
// minNonHigh＝至少幾個不是高足部負荷；maxHigh＝高足部負荷最多幾個（核心日常排在下肢、追球或打球隔天，要讓腳休息）；maxLateral＝側向動作上限；fillers＝不夠才用的替補；maxSupport＝用手撐住身體的動作最多幾個；neckCount＝肩頸不舒服時的動作數；
// skipWhenPain＝足底疼痛 3 以上不抽；painOnly＝足底疼痛 3 以上整段只做這個（painOnlyNeck＝肩頸也不舒服時改做這個，seatedWarmup＝那天的暖身）；doses＝跟動作庫不同的劑量。
// rpeCap 是自覺強度上限（有氧以「能說話」為準）。大項代號跟 training-logic.js、Code.gs 一致。
const TRAINING_FLEX_LIBRARY = "flex-2027.4"; // 開新制計畫時存進 libraryVersion；一定要以 flex- 開頭
const TRAINING_FLEX_MENU = {
  LEG: { pool: ["A1", "D3", "A3", "A4", "D1", "D2", "D5", "L1", "L2", "L3"], mains: ["A1", "D3"], format: "station", rpeCap: 6,
    maxHigh: 3, maxLateral: 2, fillers: ["A2", "D4"], skipWhenPain: ["L1", "D5"], warmup: ["W_MARCH", "W_HINGE", "W_ANKLE"] },
  POWER: { pool: ["B1", "B4", "A5", "B2", "B5", "P1", "P2", "P3"], mains: ["B1", "B4"], format: "station", rpeCap: 6,
    fillers: ["A2", "D4", "A1"], warmup: ["W_SHOULDER", "W_HINGE", "W_HIPTURN"] },
  CHASE: { pool: ["T1", "T2", "C1", "C2", "C3", "T3", "T4", "T5", "T6", "T7"], mains: ["T1", "T2"], format: "interval", rpeCap: 5,
    minNonHigh: 2, maxLateral: 3, warmup: ["W_MARCH", "W_HINGE", "W_ANKLE"] },
  CORE: { pool: ["E4", "B3", "A2", "D4", "K1", "K2", "K3", "K4", "K5", "K6", "K7"], mains: ["E4", "B3"], format: "station", rpeCap: 5,
    maxHigh: 1, maxSupport: 2, fillers: ["A5"], skipWhenPain: ["K4", "K5"], doses: { E4: { seconds: 40 }, B3: { reps: 6, perSide: true } }, warmup: ["W_MARCH", "W_HINGE", "W_SHOULDER"] },
  CARDIO: { pool: ["W_MARCH", "R1", "R2", "R3", "R4", "R5", "R6", "R7"], mains: [], format: "circuit", rpeCap: 4,
    maxHigh: 2, neckCount: { normal: 4, reduced: 3 }, painOnly: "R5", painOnlyNeck: "R7", seatedWarmup: ["W_ANKLE", "R7", "W_SHOULDER"], warmup: ["W_ANKLE", "W_SHOULDER", "W_HIPTURN"] },
  STRETCH: { pool: ["E1", "E2", "E3", "E6", "S1", "S2", "S3", "S4", "S5"], mains: [], format: "hold", rpeCap: 3,
    warmup: ["W_MARCH", "W_SHOULDER", "W_HIPTURN"] },
};

// 8 週主題與主要肌力日的 RPE 上限（是上限，不是每天都要做到）
const TRAINING_PHASES = [
  { week: 1, theme: "建立基準", rpeCap: 4, focus: "徒手或最輕阻力；慢速拋接；做 W1 成果測試。" },
  { week: 2, theme: "動作穩定", rpeCap: 4, focus: "同樣阻力，減少晃動、提高連續成功數。" },
  { week: 3, theme: "建立肌力", rpeCap: 5, focus: "部分動作加入輕阻力，拋接增加變化。" },
  { week: 4, theme: "單側控制", rpeCap: 5, focus: "穩定才減少扶椅；加入隨機左右指令；做 W4 成果測試。" },
  { week: 5, theme: "力量傳遞", rpeCap: 6, focus: "適量增加阻力，四方向隨機指令。" },
  { week: 6, theme: "側向煞車", rpeCap: 6, focus: "增加跨步控制難度，縮短指令間隔。" },
  { week: 7, theme: "專項整合", rpeCap: 7, focus: "穩定才提高起步與發力速度，反應後回位；血壓控制良好才用到這個上限。" },
  { week: 8, theme: "恢復與驗收", rpeCap: 5, focus: "降低阻力與量，做 W8 成果測試。" },
];

// 進階的通用原則（顯示用；實際建議由 training-logic.js 產生，且一律要使用者確認）
const PROGRESSION_PRINCIPLES = [
  "每次只提高一個變因（阻力、次數、速度、支撐擇一）。",
  "未達動作品質或恢復條件時維持原級，不照日期強制進階。",
  "深蹲先控制下降再加阻力；單腳站從扶椅 20 秒 → 指尖輕扶 → 不扶 30 秒。",
  "分腿蹲先加可控深度；側向走先加阻力再加節奏；煞停先穩住 2 秒再提高速度。",
  "旋轉與 Pallof 先控制回程，再加阻力。",
];

// 成果測試（W1、W4、W8，條件盡量相同）
const PERFORMANCE_TESTS = [
  { key: "chairStand", label: "30 秒椅子起立", unit: "次", better: "higher", note: "不做到力竭" },
  { key: "singleLeg", label: "單腳站立", unit: "秒", better: "higher", perSide: true, max: 60, note: "上限 60 秒，支撐物放旁邊" },
  { key: "twoBall", label: "30 秒雙球換手", unit: "次成功", better: "higher" },
  { key: "wallCatch", label: "30 秒牆壁接球", unit: "次成功", better: "higher" },
  { key: "lateralStick", label: "側向跨步煞停（10 次）", unit: "次成功", better: "higher", max: 10 },
];
const PERFORMANCE_TEST_WEEKS = [1, 4, 8];
// 新制的測試：雙球換手停測（舊數字保留在圖上），加跨身低接。每 4 週一次。
const FLEX_TESTS = PERFORMANCE_TESTS.filter(t => t.key !== "twoBall").concat({ key: "crossCatch", label: "30 秒跨身低接", unit: "次成功", better: "higher", note: "踏步版，不跳；算成功接住的次數" });

// ---- 純函式（回歸檢查會用）----
function templateSeconds(t) {
  const sum = arr => (arr || []).reduce((a, x) => a + x.seconds, 0);
  const stations = t.stations ? t.stations.length * t.stationSec * t.rounds : 0;
  return sum(t.warmup) + stations + sum(t.blocks) + sum(t.cooldown);
}

// 動作的圖解 key：沒特別指定就用動作 id（training-svg.js 的 TRAINING_SVG）
function exerciseArtKey(e) { return e.illustration || e.id; }

function templateExerciseIds(t) {
  const ids = [...(t.warmup || []), ...(t.blocks || []), ...(t.cooldown || [])].map(x => x.id).concat(t.stations || []);
  ids.forEach(id => (EXERCISES[id]?.alternatives || []).forEach(a => ids.push(a)));
  return [...new Set(ids)];
}

// ---- 示範影片（YouTube，另開視窗）----
// 只用來看動作怎麼做；次數、時間、強度一律照菜單。每支都看過畫面、確認動作跟我們的要領一致才放；
// 找不到合適的就不放（C4、D3 找到的都是衝刺或跳躍版，C5、CD_EASY 沒有對應的；T1～T6 找到的是跳躍版或要搭檔、R2 是排舞、R6 是踮腳快跳或躺著做，都跟我們的做法不同）。
// start＝從第幾秒開始；note＝影片跟我們做法不同的地方。
const EXERCISE_VIDEOS = {
  W_MARCH: { yt: "sLjB2hey-r4" },
  W_HINGE: { yt: "saX7ySbMxM4" },
  W_SHOULDER: { yt: "X7NtgY9kCCM" },
  A1: { yt: "9FwV5CKn9-Y" },
  A2: { yt: "RlaKHzjP-AA" },
  A3: { yt: "L5x0B3uxrSg" },
  A4: { yt: "xgf9ragMBWY", note: "影片蹲得比較深，你淺蹲就好" },
  A5: { yt: "jenavjDOd4U" },
  B1: { yt: "CA7_orMSiFY" },
  B2: { yt: "-EQIbRinzhc" },
  B2_ALT: { yt: "_BfJ6QPrzdU", note: "影片肩上扛棍子，你徒手就好" },
  B3: { yt: "51P9MEDxUEs" },
  B4: { yt: "ysAjxPSFC7M" },
  B4_ALT: { yt: "Y8fCU2P0e6g" },
  B4_ALT2: { yt: "oXgy4wa-G24" },
  B5: { yt: "E--Ls5QtFqI" },
  C1: { yt: "vAEs-QK3KYw", start: 15, note: "影片有好幾種玩法，看 0:15 起交叉換手那段" },
  C2: { yt: "vAEs-QK3KYw", start: 4, note: "影片有好幾種玩法，看 0:04 起左右輪流那段" },
  C3: { yt: "J3YqgSdEI2c", note: "這是體能測驗的動畫，不用計時" },
  D1: { yt: "RnUeErXlzRg" },
  D2: { yt: "g0O6nPe0piY" },
  D4: { yt: "RESEoAnLEmk" },
  D5: { yt: "aujGDKa4o8k" },
  E1: { yt: "peeW19ofFUg", note: "影片膝蓋下墊滾筒，沒有就夾枕頭或不墊" },
  E2: { yt: "QH0SRdCGXHU", note: "影片擺得比較高，你小幅就好" },
  E3: { yt: "6XX3R9ibBfw" },
  E4: { yt: "g_BYB0R-4Ws" },
  E6: { yt: "qOG-oYzCs2E" },
  L1: { yt: "aZh9tCFh46o", start: 14, note: "影片後半是單腳版，你做雙腳就好" },
  L2: { yt: "wGbwn1-2jjg" },
  L3: { yt: "Hc_P57xe3Ew", note: "影片抬得比較高，你抬到跟身體差不多平就停" },
  P1: { yt: "b01muAD0_NI", start: 8 },
  P2: { yt: "qh79lu80uo4", start: 5 },
  P3: { yt: "d7XYZYxQuVM", note: "影片把帶子固定在低處，你用腳踩住就好" },
  T7: { yt: "pp4hnMqZmgo", note: "影片速度比較快，你用踏的、停滿 2 秒" },
  K1: { yt: "-LRjkbEy-qU", start: 8 },
  K2: { yt: "U7cLUU7110k" },
  K3: { yt: "pw-Rgw36ZJA" },
  K4: { yt: "U6K2zej_g7o", note: "碰不到手肘沒關係，慢慢做就好" },
  K5: { yt: "slBA5o8nP3U", start: 22, note: "影片手撐階梯踏板，你撐穩固桌面就好" },
  K6: { yt: "SGsaVXooSNY", note: "影片手墊在腰下，你手輕扶頭後方，抬的高度一樣小" },
  R1: { yt: "mSX_hByjKFc", note: "影片手會往下伸，你自然打開就好" },
  R3: { yt: "pGo78U1_9k4", note: "影片扶著椅子、手沒有動；站得穩就加上雙手往下帶" },
  R4: { yt: "TuTw9Ur4O-o", note: "影片是側身拳擊站姿，你雙腳平行站就好" },
  K7: { yt: "bdUMqI6n7Rc" },
  R5: { yt: "h4BoCMjrj2s" },
  S1: { yt: "fU9QaxB7XBI", start: 7 },
  S2: { yt: "2j07XBjaYiM" },
  S3: { yt: "F55tzqJggAY" },
  S4: { yt: "UdU4XnU855Q" },
  S5: { yt: "LIVJZZyZ2qM" },
};
const EXERCISE_VIDEO_SAME = { R7: "R5", W_ANKLE: "E3", W_HIPTURN: "B2_ALT" }; // 同一個動作，共用影片
// 回傳 [{ id, url, note }]；自選動作（E5）列出可選的每一個；沒有影片回傳 []
function exerciseVideos(e) {
  return (e.choiceFrom || [EXERCISE_VIDEO_SAME[e.id] || e.id]).filter(id => EXERCISE_VIDEOS[id]).map(id => {
    const v = EXERCISE_VIDEOS[id];
    return { id, url: `https://www.youtube.com/watch?v=${v.yt}${v.start ? `&t=${v.start}s` : ""}`, note: v.note || "" };
  });
}
// 影片連結區塊（放大畫面與逐步模式共用）；逐步模式靠 data-act="video" 自動暫停
function exerciseVideoHtml(e) {
  const vs = exerciseVideos(e);
  if (!vs.length) return "";
  return `<div class="tr-video">${vs.map(v => `<a class="ghost-btn tr-video-link" data-act="video" href="${escapeHtml(v.url)}" target="_blank" rel="noopener noreferrer">▶ 看示範影片${vs.length > 1 ? `：${escapeHtml(EXERCISES[v.id].nameZh)}` : ""}</a>${v.note ? `<span class="tr-video-note">${escapeHtml(v.note)}</span>` : ""}`).join("")}
    <span class="tr-video-note">會開 YouTube。看動作就好，次數與時間照這裡的菜單。</span></div>`;
}
