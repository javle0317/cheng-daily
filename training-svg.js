// ====== 訓練：原創動作圖解（SVG）======
// 自己畫的人形，不引用任何外部圖片。顏色全部吃 style.css 的主題變數，日夜模式都看得清楚。
// 畫法約定（每張都一樣，看久了就會讀）：
//   - 腿＝藍、手臂＝金、軀幹與頭＝中性色，全部有深色外框，關節有圓點 → 一眼分得出每一段肢體
//   - 遠側（另一邊）的手腳是淡色，畫在後面
//   - 紅色＝這個動作主要用力的部位
//   - 金色圓圈數字＝姿勢重點，對應圖下方的說明；金色虛線＝對齊參考線
// 兩種尺寸：trainingSvg(key) 是完整版（含標題、數字、說明，放大與逐步模式用）；
// trainingSvg(key, { compact: true }) 是小圖（只有人形、紅色部位、箭頭，列表辨認用）。
// 座標系：寬 340；地面 y=190；190 以下是說明區（小圖會裁掉）。

const TSVG_STYLE = `
  .to{fill:none;stroke:var(--text);stroke-linecap:round;stroke-linejoin:round}
  .to-far{fill:none;stroke:var(--text-dim);stroke-linecap:round;stroke-linejoin:round}
  .ti{fill:none;stroke-linecap:round;stroke-linejoin:round}
  .tj{fill:var(--text)}
  .thead{fill:var(--input-bg);stroke:var(--text);stroke-width:3}
  .tp{fill:none;stroke:var(--text-dim);stroke-width:3;stroke-linecap:round}
  .tband{fill:none;stroke:var(--pop);stroke-width:3.5;stroke-linecap:round}
  .tguide{fill:none;stroke:var(--brass);stroke-width:2;stroke-dasharray:4 4}
  .tarrow{fill:none;stroke:var(--brass);stroke-width:3;stroke-linecap:round;stroke-linejoin:round}
  .tground{stroke:var(--border);stroke-width:2}
  .tsep{stroke:var(--border);stroke-width:1.5;stroke-dasharray:3 6}
  .tbadge{fill:var(--brass)}
  .tbadge-n{fill:var(--card-bg);font-size:11px;font-weight:700;font-family:inherit}
  .tlabel{fill:var(--text);font-size:12px;font-family:inherit}
  .tlabel-dim{fill:var(--text-dim);font-size:11.5px;font-family:inherit}
  .ttitle{fill:var(--text);font-size:12.5px;font-weight:700;font-family:inherit}
  .tball{fill:var(--ok);stroke:var(--text);stroke-width:2}
`;

const TSVG_COLOR = { leg: "var(--accent)", arm: "var(--brass)", torso: "var(--text-dim)" };
let TSVG_COMPACT = false; // 由 trainingSvg 在畫每張圖前設定

function tsvgPts(pts) { return pts.map(p => `${p[0]},${p[1]}`).join(" "); }
function tsvgPoly(pts, cls, w, color, extra = "") {
  return `<polyline class="${cls}" points="${tsvgPts(pts)}" stroke-width="${w}"${color ? ` stroke="${color}"` : ""}${extra}/>`;
}
function tsvgJoints(pts) { return pts.filter(Boolean).map(p => `<circle class="tj" cx="${p[0]}" cy="${p[1]}" r="3.2"/>`).join(""); }

// 一段肢體：外框 → 卡片底色 → 半透明肢體色（底色讓半透明色不會被外框染黑）
function tsvgLimbLayers(list) {
  let s = "";
  list.forEach(([pts, , w]) => { s += tsvgPoly(pts, "to", w + 6); });
  list.forEach(([pts, , w]) => { s += tsvgPoly(pts, "ti", w, "var(--card-bg)"); });
  list.forEach(([pts, k, w, o]) => { s += `<g opacity="${o}">${tsvgPoly(pts, "ti", w, TSVG_COLOR[k] || k)}</g>`; });
  return s;
}
function tsvgFar(pts, k) {
  return tsvgPoly(pts, "to-far", 12) + tsvgPoly(pts, "ti", 7, "var(--card-bg)") + `<g opacity=".28">${tsvgPoly(pts, "ti", 7, TSVG_COLOR[k])}</g>`;
}
// 紅色部位包在 ttarget 群組裡：動態版靠這個標記讓它淡入淡出（靜態版看不出差別）
function tsvgTargets(list) { return list && list.length ? `<g class="ttarget">${list.map(seg => tsvgPoly(seg, "ti", 9, "var(--pop)", ' opacity=".9"')).join("")}</g>` : ""; }

function tsvgHead(c, face, r = 12) {
  let s = `<circle class="thead" cx="${c[0]}" cy="${c[1]}" r="${r}"/>`;
  if (face === "up") s += `<path d="M ${c[0] - 3} ${c[1] - r + 1} L ${c[0] + 1} ${c[1] - r - 4} L ${c[0] + 4} ${c[1] - r + 1}" fill="var(--text)"/>`;
  else if (face === "front") s += `<circle cx="${c[0] - 4}" cy="${c[1] - 1}" r="1.8" fill="var(--text)"/><circle cx="${c[0] + 4}" cy="${c[1] - 1}" r="1.8" fill="var(--text)"/>`;
  else if (face !== "back") {
    const d = face || 1;
    s += `<path d="M ${c[0] + (r - 1) * d} ${c[1] - 3} L ${c[0] + (r + 4) * d} ${c[1] + 1} L ${c[0] + (r - 1) * d} ${c[1] + 4}" fill="var(--text)"/>`;
  }
  return s;
}

// 側面人形。f = { head, face(1 右／-1 左／"up" 仰躺), neck, hip, spine(背要彎時的中間點), leg:[膝,踝,腳尖], farLeg, arm:[肘,手], farArm, target:[[a,b],...] }
function tsvgFigure(f) {
  const leg = f.leg && [f.hip, ...f.leg], arm = f.arm && [f.neck, ...f.arm];
  let s = "";
  if (f.farLeg) s += tsvgFar([f.hip, ...f.farLeg], "leg");
  if (f.farArm) s += tsvgFar([f.neck, ...f.farArm], "arm");
  const layers = [[[f.neck, ...(f.spine || []), f.hip], "torso", 20, ".55"]];
  if (leg) layers.push([leg, "leg", 9, ".55"]);
  if (arm && !f.armOver) layers.push([arm, "arm", 8, ".75"]);
  s += tsvgLimbLayers(layers);
  if (!f.armOver) s += tsvgTargets(f.target);
  s += tsvgJoints([f.hip, leg && leg[1], leg && leg[2], arm && !f.armOver && arm[1]]);
  s += tsvgHead(f.head, f.face);
  if (arm && f.armOver) s += tsvgLimbLayers([[arm, "arm", 8, ".75"]]) + tsvgTargets(f.target) + tsvgJoints([arm[1]]); // 手臂在頭的前面（從上往下看、手臂翻過去時）
  return s;
}

// 正面（或背面）人形。f = { head, face("front"/"back"), sh:[左,右], hp:[左,右], legL:[膝,踝,腳尖], legR, armL:[肘,手], armR, target, torsoTarget }
function tsvgFront(f) {
  const legs = [f.legL && [f.hp[0], ...f.legL], f.legR && [f.hp[1], ...f.legR]].filter(Boolean);
  const arms = [f.armL && [f.sh[0], ...f.armL], f.armR && [f.sh[1], ...f.armR]].filter(Boolean);
  const torso = `${tsvgPts([f.sh[0], f.sh[1], f.hp[1], f.hp[0]])}`;
  let s = tsvgLimbLayers(legs.map(p => [p, "leg", 9, ".55"]));
  s += `<polygon points="${torso}" fill="var(--card-bg)"/><polygon points="${torso}" fill="${f.torsoTarget ? "var(--pop)" : TSVG_COLOR.torso}" opacity="${f.torsoTarget ? ".7" : ".55"}"/>`;
  s += `<polygon points="${torso}" fill="none" stroke="var(--text)" stroke-width="3.5" stroke-linejoin="round"/>`;
  s += tsvgLimbLayers(arms.map(p => [p, "arm", 8, ".75"]));
  s += tsvgTargets(f.target);
  s += tsvgJoints([...legs.map(p => p[1]), ...legs.map(p => p[2]), ...arms.map(p => p[1])]);
  s += tsvgHead(f.head, f.face || "front");
  return s;
}

// 由上往下看的人形（旋轉、抗旋轉、牆壁拋接用）：肩膀一條、頭在中間、鼻尖朝前（畫面上方）
function tsvgTop(f) {
  const [cx, cy] = f.c;
  const shL = [cx - 28, cy], shR = [cx + 28, cy];
  const arms = [f.armL && [shL, ...f.armL], f.armR && [shR, ...f.armR]].filter(Boolean);
  let s = tsvgLimbLayers([[[shL, shR], f.torsoTarget ? "var(--pop)" : "torso", 18, f.torsoTarget ? ".7" : ".55"], ...arms.map(p => [p, "arm", 8, ".75"])]);
  s += tsvgJoints(arms.map(p => p[1]));
  s += tsvgHead([cx, cy], "up", 14);
  return s;
}

function tsvgArrow(d, head) {
  const [x, y, deg] = head; // 尖端座標與角度
  return `<g class="tdeco"><path class="tarrow" d="${d}"/><polygon points="0,0 -10,-5.5 -10,5.5" fill="var(--brass)" transform="translate(${x} ${y}) rotate(${deg})"/></g>`;
}

function tsvgBadge(n, x, y) {
  if (TSVG_COMPACT) return "";
  return `<circle class="tbadge" cx="${x}" cy="${y}" r="9"/><text class="tbadge-n" x="${x}" y="${y + 4}" text-anchor="middle">${n}</text>`;
}
function tsvgTitle(x, text) { return TSVG_COMPACT ? "" : `<text class="ttitle" x="${x}" y="18">${text}</text>`; }
function tsvgNote(x, y, text) { return TSVG_COMPACT ? "" : `<text class="tlabel-dim" x="${x}" y="${y}">${text}</text>`; }
function tsvgSep() { return `<line class="tsep" x1="170" y1="28" x2="170" y2="196"/>`; }
function tsvgGround(x1 = 8, x2 = 332) { return `<line class="tground" x1="${x1}" y1="190" x2="${x2}" y2="190"/>`; }

// 圖下方的重點說明：第一列是紅色圖例，之後 items = [[編號, 文字], ...] 兩欄排列（文字長就單欄）
function tsvgLegend(items, targetText, y0 = 212) {
  if (TSVG_COMPACT) return "";
  let s = targetText ? `<rect x="14" y="${y0 - 9}" width="16" height="9" rx="2" fill="var(--pop)" opacity=".9"/><text class="tlabel-dim" x="36" y="${y0}">${targetText}</text>` : "";
  const oneCol = items.some(([, t]) => t.length > 11);
  items.forEach(([n, text], i) => {
    const x = oneCol ? 14 : (i % 2 ? 178 : 14);
    const y = y0 + 22 + (oneCol ? i : Math.floor(i / 2)) * 22;
    s += tsvgBadge(n, x + 9, y - 4) + `<text class="tlabel" x="${x + 24}" y="${y}">${text}</text>`;
  });
  return s;
}

function tsvgWrap(label, body, rows = 2) {
  // 完整版高度依說明列數：每列 22；小圖只留 0–200 的圖區
  const h = TSVG_COMPACT ? 200 : 212 + 22 * rows + 12;
  return `<svg class="train-svg" viewBox="0 0 340 ${h}" role="img" aria-label="${label}" xmlns="http://www.w3.org/2000/svg"><style>${TSVG_STYLE}</style>${body}</svg>`;
}
function tsvgRows(items) { return items.some(([, t]) => t.length > 11) ? items.length : Math.ceil(items.length / 2); }
// 一張圖 = 圖區 + 重點說明
function tsvgCard(label, art, items, targetText) {
  return tsvgWrap(label, art + tsvgLegend(items, targetText), tsvgRows(items));
}

// ---- 器材 ----
function tsvgChair(x0, backRight) {
  const bx = backRight ? x0 + 38 : x0;
  return [[x0, 148, x0 + 38, 148], [bx, 148, bx, 96], [x0 + 2, 148, x0 + 2, 189], [x0 + 36, 148, x0 + 36, 189]]
    .map(([a, b, c, d]) => `<line class="tp" x1="${a}" y1="${b}" x2="${c}" y2="${d}"/>`).join("");
}
function tsvgChairFront(x0) { // 正面看椅背（扶椅用）
  return [[x0, 96, x0 + 36, 96], [x0, 96, x0, 189], [x0 + 36, 96, x0 + 36, 189], [x0, 148, x0 + 36, 148]]
    .map(([a, b, c, d]) => `<line class="tp" x1="${a}" y1="${b}" x2="${c}" y2="${d}"/>`).join("");
}
function tsvgMat(x1, x2) { return `<rect x="${x1}" y="184" width="${x2 - x1}" height="6" rx="3" fill="var(--input-bg)" stroke="var(--border)"/>`; }
function tsvgPost(x, y = 92) { return `<line class="tp" x1="${x - 2}" y1="30" x2="${x - 2}" y2="190"/><circle cx="${x}" cy="${y}" r="4.5" fill="var(--text-dim)"/>`; }
function tsvgWall(x) { return `<rect x="${x - 6}" y="30" width="6" height="160" fill="var(--input-bg)" stroke="var(--text-dim)" stroke-width="1.5"/>`; }
function tsvgBall(x, y) { return `<circle class="tball" cx="${x}" cy="${y}" r="6"/>`; }
function tsvgLoop(cx, cy, rx, ry, rot = 0) { return `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="none" stroke="var(--pop)" stroke-width="3.5" transform="rotate(${rot} ${cx} ${cy})"/>`; }

// 把一個姿勢物件的所有座標平移 dx（兩格版面的右格用）
function tsvgShift(f, dx) {
  const mv = v => Array.isArray(v) ? (typeof v[0] === "number" ? [v[0] + dx, v[1]] : v.map(mv)) : v;
  const o = {}; Object.keys(f).forEach(k => { o[k] = (k === "face") ? f[k] : mv(f[k]); }); return o;
}

// ---- 共用姿勢 ----
const POSE = {
  // 仰躺屈膝（臀橋起始、呼吸），x0 為頭的 x
  supine: x0 => ({ head: [x0, 166], face: "up", neck: [x0 + 16, 170], hip: [x0 + 78, 172], leg: [[x0 + 106, 140], [x0 + 120, 178], [x0 + 136, 180]], arm: [[x0 + 40, 174], [x0 + 62, 175]] }),
  // 臀橋頂端（肩、髖、膝一直線）
  bridge: x0 => ({ head: [x0, 166], face: "up", neck: [x0 + 16, 170], hip: [x0 + 67, 144], leg: [[x0 + 105, 128], [x0 + 117, 177], [x0 + 133, 179]], arm: [[x0 + 36, 174], [x0 + 58, 176]] }),
  // 正面準備姿勢（微蹲、雙手在前）
  ready: (cx, dy = 0) => ({
    head: [cx, 42 + dy], sh: [[cx - 22, 64 + dy], [cx + 22, 64 + dy]], hp: [[cx - 14, 122 + dy], [cx + 14, 122 + dy]],
    legL: [[cx - 24, 156 + dy / 2], [cx - 28, 187], [cx - 38, 189]], legR: [[cx + 24, 156 + dy / 2], [cx + 28, 187], [cx + 38, 189]],
    armL: [[cx - 30, 94 + dy], [cx - 10, 106 + dy]], armR: [[cx + 30, 94 + dy], [cx + 10, 106 + dy]],
  }),
  // 坐椅子（側面、面向右），椅子在 x0
  seated: x0 => ({ head: [x0 + 36, 74], neck: [x0 + 34, 94], hip: [x0 + 30, 144], leg: [[x0 + 72, 146], [x0 + 74, 187], [x0 + 94, 188]], farLeg: [[x0 + 74, 142], [x0 + 78, 187], [x0 + 98, 188]], arm: [[x0 + 48, 120], [x0 + 66, 138]] }),
};

// 從正上方看的墊子與枕頭（側躺用），x0＝左緣
function tsvgBed(x0) {
  return `<rect x="${x0}" y="28" width="156" height="164" rx="8" fill="var(--input-bg)" stroke="var(--border)" stroke-width="2"/><rect x="${x0 + 46}" y="36" width="60" height="32" rx="9" fill="var(--card-bg)" stroke="var(--text-dim)" stroke-width="1.5"/>`;
}

// 腳部特寫（側面，腳尖朝右）：(x, y)＝腳踝，deg＝腳掌角度（負的＝腳尖上抬）
const TSVG_FOOT = [[-15, -20], [-19, 2], [-23, 20], [-15, 33], [10, 31], [32, 27], [54, 33], [76, 33], [84, 25], [76, 15], [52, 7], [30, -5], [15, -20]];
function tsvgFootPts(x, y, deg) {
  const a = deg * Math.PI / 180, r = n => Math.round(n * 10) / 10;
  const P = TSVG_FOOT, n = P.length, out = [];
  P.forEach((p1, i) => { // Catmull-Rom 取樣，輪廓才圓順
    const p0 = P[(i - 1 + n) % n], p2 = P[(i + 1) % n], p3 = P[(i + 2) % n];
    [0, .25, .5, .75].forEach(t => out.push([0, 1].map(k => .5 * (2 * p1[k] + (p2[k] - p0[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t * t + (3 * p1[k] - p0[k] - 3 * p2[k] + p3[k]) * t * t * t))));
  });
  return tsvgPts(out.map(([u, v]) => [r(x + u * Math.cos(a) - v * Math.sin(a)), r(y + u * Math.sin(a) + v * Math.cos(a))]));
}
function tsvgFoot(x, y, deg) {
  const foot = tsvgFootPts(x, y, deg), shin = tsvgPts([[x - 21, y - 84], [x - 15, y], [x + 15, y], [x + 21, y - 84]]);
  const layer = pts => `<polygon points="${pts}" fill="var(--card-bg)" stroke="var(--text)" stroke-width="7" stroke-linejoin="round"/>`;
  return layer(shin) + layer(foot) +
    `<polygon points="${shin}" fill="var(--card-bg)"/><polygon points="${foot}" fill="var(--card-bg)"/>` +
    `<polygon points="${shin}" fill="var(--accent)" opacity=".55"/><polygon points="${foot}" fill="var(--accent)" opacity=".55"/>` +
    `<g class="ttarget"><circle cx="${x}" cy="${y}" r="13" fill="var(--pop)" opacity=".9"/><circle class="tj" cx="${x}" cy="${y}" r="4"/></g>`; // ttarget：動態版放大時對準這裡
}
function tsvgFootGhost(x, y, deg) { return `<polygon points="${tsvgFootPts(x, y, deg)}" fill="none" stroke="var(--text-dim)" stroke-width="2.5" stroke-dasharray="4 5"/>`; }

// 側躺翻書：t＝0 雙手併攏、1 打開到底；中間手臂沿弧線翻過去，朝天花板時看起來比較短
function poseOpenBook(t) {
  const a = Math.PI * t, k = 1 - .45 * Math.sin(a), r = n => Math.round(n * 10) / 10;
  const at = len => [r(82 + len * k * Math.cos(a)), r(76 + len / 16 * Math.cos(a) - len * k * Math.sin(a))];
  return { head: [80, 54], face: t < .5 ? 1 : -1, neck: [82, 76], hip: [82, 126], leg: [[126, 114], [106, 154], [116, 164]], farLeg: [[131, 121], [112, 161], [123, 171]], arm: [at(32), at(64)], farArm: [[114, 87], [146, 90]], armOver: true };
}

// 髖關節活動：椅子在身體旁邊（遠側手扶著）；swing 的 dir 1＝腿往前、-1＝往後
const POSE_E2 = {
  body: () => ({ head: [78, 40], neck: [76, 60], hip: [76, 112], farLeg: [[78, 151], [78, 187], [97, 188]], farArm: [[92, 84], [110, 96]], arm: [[64, 86], [68, 110]] }),
  swing: (dx, dir) => tsvgChairFront(104 + dx) + tsvgFigure(tsvgShift({ ...POSE_E2.body(), leg: dir > 0 ? [[97, 146], [110, 176], [127, 172]] : [[60, 148], [42, 176], [54, 186]], target: [[[76, 114], dir > 0 ? [95, 143] : [62, 145]]] }, dx)),
  circle: dx => tsvgChairFront(104 + dx) + tsvgFigure(tsvgShift({ ...POSE_E2.body(), leg: [[112, 130], [108, 166], [125, 170]], target: [[[78, 113], [109, 129]]] }, dx)),
};

// 右格：用左格座標寫姿勢，平移到右格
const tsvgRight = f => tsvgShift(f, 170);
// 正面站直（腿微彎），手臂各自給
const POSE_STAND = cx => ({
  head: [cx, 42], sh: [[cx - 22, 64], [cx + 22, 64]], hp: [[cx - 14, 122], [cx + 14, 122]],
  legL: [[cx - 17, 156], [cx - 18, 187], [cx - 28, 189]], legR: [[cx + 17, 156], [cx + 18, 187], [cx + 28, 189]],
});

const TRAINING_SVG = {
  // ===== A 下肢穩定 =====
  A1: () => tsvgCard("椅子深蹲：臀部往後找椅子，膝蓋對準腳尖，整個腳掌踩穩，慢慢下降 3 秒輕碰椅面再站起",
    tsvgGround() + tsvgTitle(14, "起始：站在椅子前") + tsvgChair(20) +
    tsvgFigure({ head: [82, 40], neck: [80, 60], hip: [78, 112], leg: [[81, 151], [80, 187], [101, 188]], farLeg: [[85, 151], [86, 187], [105, 188]], arm: [[102, 64], [124, 64]] }) +
    tsvgSep() + tsvgTitle(184, "下去：輕碰椅面就起來") + tsvgChair(190) +
    tsvgFigure({ head: [256, 84], neck: [250, 101], hip: [227, 141], leg: [[266, 152], [251, 187], [272, 188]], farLeg: [[262, 149], [246, 187], [267, 188]], arm: [[273, 104], [297, 104]], target: [[[229, 141], [263, 151]]] }) +
    `<line class="tguide" x1="266" y1="140" x2="272" y2="198"/>` +
    tsvgArrow("M 214 96 Q 196 118 207 136", [207, 136, 70]) +
    tsvgBadge(1, 202, 160) + tsvgBadge(2, 286, 150) + tsvgBadge(3, 300, 180) + tsvgBadge(4, 222, 78),
    [[1, "臀部往後找椅子"], [2, "膝蓋對準腳尖"], [3, "整個腳掌踩穩"], [4, "下降 3 秒，輕碰就起"]], "紅色＝主要用力：大腿前側、臀部"),

  A2: () => tsvgCard("彈力帶臀橋：仰躺屈膝，短帶套膝上，臀部夾緊把骨盆抬起，肩、髖、膝一直線，頂端停 1 秒",
    tsvgMat(8, 162) + tsvgTitle(14, "起始：仰躺屈膝") +
    tsvgFigure(POSE.supine(30)) + tsvgLoop(126, 152, 10, 4, 43) +
    tsvgSep() + tsvgMat(178, 332) + tsvgTitle(184, "抬起：停 1 秒") +
    tsvgFigure({ ...POSE.bridge(196), target: [[[255, 147], [275, 138]]] }) + tsvgLoop(287, 133, 10, 4, 67) +
    `<line class="tguide" x1="212" y1="170" x2="306" y2="124"/>` +
    tsvgArrow("M 263 182 L 263 158", [263, 154, -90]) +
    tsvgBadge(1, 244, 168) + tsvgBadge(2, 312, 112) + tsvgBadge(3, 230, 136),
    [[1, "臀部夾緊，把骨盆往上推"], [2, "膝蓋微微往外撐住帶子"], [3, "肩、髖、膝一直線，不拱腰"]], "紅色＝主要用力：臀部"),

  A3: () => tsvgCard("扶椅單腳站立：手扶穩固椅背，支撐腳膝蓋微彎，骨盆保持水平，眼睛看前方",
    tsvgGround() + tsvgTitle(14, "單腳站：扶椅、膝微彎（正面）") + tsvgChairFront(222) +
    tsvgFront({
      head: [160, 42], sh: [[138, 64], [182, 64]], hp: [[146, 122], [174, 122]],
      legL: [[144, 156], [144, 187], [134, 189]], legR: [[184, 150], [186, 166], [196, 168]],
      armL: [[128, 94], [126, 118]], armR: [[204, 84], [222, 96]],
      target: [[[146, 124], [145, 150]]],
    }) +
    `<line class="tguide" x1="112" y1="122" x2="212" y2="122"/>` +
    tsvgBadge(1, 122, 156) + tsvgBadge(2, 100, 122) + tsvgBadge(3, 254, 92) + tsvgBadge(4, 196, 34),
    [[1, "支撐腳膝蓋微彎，不鎖死"], [2, "骨盆保持水平，不往一側掉"], [3, "手扶穩固椅背（穩了改指尖輕扶）"], [4, "眼睛看前方一個固定點"]], "紅色＝主要用力：支撐腳的臀側與足踝"),

  A4: () => tsvgCard("側向重心轉移：雙腳打開比肩寬，臀部往後坐，重心移到一側腳，膝蓋對準腳尖，停 2 秒再推回中間",
    tsvgGround() + tsvgTitle(14, "起始：雙腳比肩寬（正面）") +
    tsvgFront({ ...POSE.ready(85), legL: [[60, 154], [50, 187], [40, 189]], legR: [[110, 154], [120, 187], [130, 189]] }) +
    tsvgSep() + tsvgTitle(184, "移到一側：停 2 秒") +
    tsvgFront({
      head: [272, 58], sh: [[250, 80], [294, 80]], hp: [[258, 134], [286, 134]],
      legL: [[232, 160], [210, 187], [200, 189]], legR: [[302, 160], [300, 187], [310, 189]],
      armL: [[244, 108], [266, 118]], armR: [[300, 108], [278, 118]],
      target: [[[286, 136], [301, 158]]],
    }) +
    `<line class="tguide" x1="304" y1="150" x2="306" y2="198"/>` +
    tsvgArrow("M 220 104 L 238 104", [242, 104, 0]) +
    tsvgBadge(1, 210, 92) + tsvgBadge(2, 322, 160) + tsvgBadge(3, 206, 156) + tsvgBadge(4, 120, 100),
    [[1, "重心移到一側腳"], [2, "膝蓋對準腳尖"], [3, "另一腳伸直"], [4, "停 2 秒再推回中間"]], "紅色＝主要用力：承重腳的大腿與臀側"),

  A5: () => tsvgCard("臀部碰牆髖鉸鏈：背對牆，臀部往後推去碰牆，背部平直、膝蓋微彎，再用臀部把身體推回站直",
    tsvgGround() + tsvgWall(26) + tsvgTitle(34, "起始：背對牆站") +
    tsvgFigure({ head: [66, 40], neck: [64, 60], hip: [62, 112], leg: [[64, 151], [64, 187], [84, 188]], farLeg: [[68, 151], [69, 187], [89, 188]], arm: [[80, 88], [70, 108]] }) +
    tsvgSep() + tsvgWall(196) + tsvgTitle(204, "臀部往後碰牆") +
    tsvgFigure({ head: [262, 78], neck: [246, 90], hip: [204, 124], leg: [[234, 152], [232, 187], [252, 188]], farLeg: [[238, 150], [237, 187], [257, 188]], arm: [[232, 114], [210, 122]], target: [[[206, 125], [232, 151]]] }) +
    `<line class="tguide" x1="198" y1="104" x2="250" y2="64"/>` +
    tsvgArrow("M 238 112 L 214 112", [210, 112, 180]) +
    tsvgBadge(1, 222, 100) + tsvgBadge(2, 254, 52) + tsvgBadge(3, 256, 150) + tsvgBadge(4, 100, 120),
    [[1, "臀部往後推去碰牆"], [2, "背部平直，不低頭駝背"], [3, "膝蓋微彎，不變成深蹲"], [4, "臀部夾緊推回站直"]], "紅色＝主要用力：臀部、大腿後側"),

  // ===== B Drive 動力鏈 =====
  B1: () => tsvgCard("彈力帶羅馬尼亞硬舉：雙腳踩住長帶，臀部往後推、背部平直，帶子沿腿下滑，站起時用臀部把髖往前推",
    tsvgGround() + tsvgTitle(14, "起始：踩住帶子站直") +
    `<polyline class="tband" points="88,189 88,112"/>` +
    tsvgFigure({ head: [82, 40], neck: [80, 60], hip: [78, 112], leg: [[80, 151], [80, 187], [100, 188]], farLeg: [[84, 151], [85, 187], [105, 188]], arm: [[84, 88], [88, 112]] }) +
    tsvgSep() + tsvgTitle(184, "臀部往後推") +
    `<polyline class="tband" points="258,189 264,146"/>` +
    tsvgFigure({ head: [280, 80], neck: [264, 92], hip: [222, 124], leg: [[252, 152], [250, 187], [270, 188]], farLeg: [[256, 150], [255, 187], [275, 188]], arm: [[264, 120], [264, 146]], target: [[[224, 125], [251, 151]]] }) +
    `<line class="tguide" x1="216" y1="104" x2="268" y2="66"/>` +
    tsvgArrow("M 236 112 L 212 116", [208, 117, 170]) +
    tsvgBadge(1, 206, 100) + tsvgBadge(2, 274, 56) + tsvgBadge(3, 284, 150) + tsvgBadge(4, 112, 112),
    [[1, "臀部往後推"], [2, "背部平直"], [3, "帶子沿著腿往下滑"], [4, "站起時臀部把髖往前推"]], "紅色＝主要用力：臀部、大腿後側"),

  B2: (alt) => tsvgCard(alt ? "徒手轉髖：準備姿勢，髖先轉、軀幹跟著、手臂跟著做揮拍，後腳跟自然轉起" : "彈力帶水平旋轉：側身對固定點，髖先轉、軀幹跟著、手臂最後，後腳跟自然轉起，回程放慢",
    tsvgGround() + tsvgTitle(alt ? 14 : 30, "起始：手在一側") + (alt ? "" : tsvgPost(16, 90) + `<polyline class="tband" points="16,90 62,96"/>`) +
    tsvgFront({
      head: [92, 42], sh: [[70, 64], [114, 64]], hp: [[78, 122], [106, 122]],
      legL: [[70, 156], [66, 187], [56, 189]], legR: [[114, 156], [118, 187], [128, 189]],
      armL: [[58, 84], [62, 96]], armR: [[88, 86], [64, 96]],
    }) +
    tsvgSep() + tsvgTitle(alt ? 184 : 196, "轉過去：髖帶動") + (alt ? "" : tsvgPost(186, 90) + `<polyline class="tband" points="186,90 300,96"/>`) +
    tsvgFront({
      head: [262, 42], sh: [[240, 64], [284, 64]], hp: [[248, 122], [276, 122]],
      legL: [[242, 156], [244, 180], [238, 189]], legR: [[284, 156], [288, 187], [298, 189]],
      armL: [[268, 86], [300, 96]], armR: [[302, 80], [302, 96]],
      target: [[[248, 112], [276, 112]]],
    }) +
    tsvgArrow("M 236 132 Q 262 146 290 132", [294, 130, -25]) +
    tsvgArrow("M 236 52 Q 264 36 296 52", [300, 54, 30]) +
    tsvgBadge(1, 300, 146) + tsvgBadge(2, 226, 172) + tsvgBadge(3, 316, 70) + tsvgBadge(4, 40, 120),
    alt ? [[1, "髖先轉"], [2, "後腳跟自然轉起"], [3, "手臂跟著做揮拍動作"], [4, "腳不要釘死只扭腰"]]
      : [[1, "髖先轉"], [2, "後腳跟自然轉起"], [3, "手臂最後跟上"], [4, "回程慢，不被帶子拉回"]],
    "紅色＝主要用力：腹斜肌、髖部"),

  B3: () => tsvgCard("Pallof 抗旋轉推：由上往下看，固定點在側邊，雙手從胸口往正前方推直，胸口與骨盆保持朝前不被拉轉，停 2 秒再收回",
    tsvgTitle(14, "由上往下看：手在胸口") + tsvgPost(18, 96) + `<polyline class="tband" points="18,96 92,92"/>` +
    tsvgTop({ c: [96, 126], armL: [[64, 104], [90, 92]], armR: [[128, 104], [102, 92]] }) +
    tsvgSep() + tsvgTitle(184, "推直：不被拉轉") + tsvgPost(188, 96) + `<polyline class="tband" points="188,96 256,52"/>` +
    tsvgTop({ c: [262, 126], torsoTarget: true, armL: [[248, 92], [258, 56]], armR: [[276, 92], [266, 56]] }) +
    `<path class="tband" d="M 228 150 L 200 150" stroke-dasharray="6 5"/><polygon points="0,0 -10,-5 -10,5" fill="var(--pop)" transform="translate(196 150) rotate(180)"/>` +
    tsvgNote(196, 168, "帶子往這邊拉") +
    tsvgArrow("M 312 150 L 312 104", [312, 100, -90]) + tsvgNote(276, 186, "胸口朝前") +
    tsvgBadge(1, 290, 54) + tsvgBadge(2, 326, 126) + tsvgBadge(3, 128, 70),
    [[1, "雙手往正前方推直"], [2, "胸口、骨盆一直朝前，不被拉轉"], [3, "停 2 秒，再慢慢收回胸口"]], "紅色＝主要用力：腹部（抗旋轉）"),

  B4: () => tsvgCard("彈力帶划船：手肘往後拉到身體兩側，肩膀下沉不聳肩，膝蓋微彎站穩，回程慢慢放",
    tsvgGround() + tsvgTitle(30, "起始：手臂伸直") + tsvgPost(18) + `<polyline class="tband" points="18,92 62,84"/>` +
    tsvgFigure({ head: [104, 42], face: -1, neck: [110, 62], hip: [113, 113], leg: [[107, 151], [112, 187], [92, 188]], farLeg: [[117, 151], [121, 187], [101, 188]], arm: [[86, 73], [62, 84]] }) +
    tsvgSep() + tsvgTitle(196, "拉回：手肘往後") + tsvgPost(188) + `<polyline class="tband" points="188,92 276,90"/>` +
    tsvgFigure({ head: [274, 42], face: -1, neck: [280, 62], hip: [283, 113], leg: [[277, 151], [282, 187], [262, 188]], farLeg: [[287, 151], [291, 187], [271, 188]], arm: [[302, 89], [276, 90]], target: [[[284, 66], [285, 90]]] }) +
    tsvgArrow("M 308 104 L 326 104", [329, 104, 0]) + tsvgArrow("M 300 32 L 300 46", [300, 50, 90]) +
    tsvgBadge(1, 318, 86) + tsvgBadge(2, 314, 38) + tsvgBadge(3, 300, 150) + tsvgBadge(4, 232, 78),
    [[1, "手肘往後拉到身體兩側"], [2, "肩膀下沉，不聳肩"], [3, "膝蓋微彎站穩"], [4, "回程慢慢放"]], "紅色＝主要用力：上背（兩片肩胛中間）"),

  B4_ALT: () => tsvgCard("坐姿彈力帶划船：坐地上雙腿伸直，長帶繞過腳掌，背打直，手肘往後拉，肩膀下沉",
    tsvgMat(8, 162) + tsvgTitle(14, "起始：手往前伸") +
    `<polyline class="tband" points="152,170 120,146"/>` +
    tsvgFigure({ head: [44, 104], neck: [42, 124], hip: [40, 176], leg: [[82, 176], [134, 176], [140, 164]], arm: [[80, 136], [120, 146]] }) +
    tsvgSep() + tsvgMat(178, 332) + tsvgTitle(184, "手肘往後拉") +
    `<polyline class="tband" points="322,170 242,150"/>` +
    tsvgFigure({ head: [214, 104], neck: [212, 124], hip: [210, 176], leg: [[252, 176], [304, 176], [310, 164]], arm: [[196, 146], [242, 150]], target: [[[214, 128], [215, 150]]] }) +
    tsvgArrow("M 190 160 L 178 160", [174, 160, 180]) +
    tsvgBadge(1, 190, 132) + tsvgBadge(2, 230, 112) + tsvgBadge(3, 322, 154),
    [[1, "手肘往後拉"], [2, "背打直，不往後倒"], [3, "帶子確實繞過腳掌"]], "紅色＝主要用力：上背"),

  B4_ALT2: () => tsvgCard("徒手肩胛後收：從背後看，肩胛往後往下夾，停住再放鬆，不聳肩",
    tsvgGround() + tsvgTitle(14, "放鬆（背面）") +
    tsvgFront({ head: [85, 42], face: "back", sh: [[60, 64], [110, 64]], hp: [[71, 122], [99, 122]], legL: [[72, 156], [72, 187]], legR: [[98, 156], [98, 187]], armL: [[48, 94], [48, 122]], armR: [[122, 94], [122, 122]] }) +
    `<polygon points="68,72 80,72 74,96" fill="none" stroke="var(--text)" stroke-width="2"/><polygon points="102,72 90,72 96,96" fill="none" stroke="var(--text)" stroke-width="2"/>` +
    tsvgSep() + tsvgTitle(184, "夾緊：往中間、往下") +
    tsvgFront({ head: [255, 42], face: "back", sh: [[232, 66], [278, 66]], hp: [[241, 122], [269, 122]], legL: [[242, 156], [242, 187]], legR: [[268, 156], [268, 187]], armL: [[220, 96], [222, 124]], armR: [[290, 96], [288, 124]] }) +
    `<polygon points="244,76 254,76 250,100" fill="var(--pop)" stroke="var(--text)" stroke-width="2"/><polygon points="266,76 256,76 260,100" fill="var(--pop)" stroke="var(--text)" stroke-width="2"/>` +
    tsvgArrow("M 226 86 L 238 86", [242, 86, 0]) + tsvgArrow("M 284 86 L 272 86", [268, 86, 180]) +
    tsvgBadge(1, 320, 86) + tsvgBadge(2, 304, 52),
    [[1, "肩胛往中間、往下夾，停 2 秒"], [2, "肩膀不聳起、不挺腰代替"]], "紅色＝主要用力：兩片肩胛之間"),

  B5: () => tsvgCard("上斜伏地挺身：雙手撐穩固桌面，頭到腳跟一直線，手肘約 45 度往後，下 2 秒上 1 秒",
    tsvgGround() + tsvgTitle(14, "起始：手臂撐直") +
    `<line class="tp" x1="128" y1="138" x2="166" y2="138"/><line class="tp" x1="132" y1="138" x2="132" y2="189"/><line class="tp" x1="162" y1="138" x2="162" y2="189"/>` +
    tsvgFigure({ head: [118, 84], neck: [108, 96], hip: [70, 141], leg: [[52, 164], [34, 186], [40, 189]], arm: [[124, 117], [140, 138]] }) +
    tsvgSep() + tsvgTitle(184, "下去：手肘往後") +
    `<line class="tp" x1="298" y1="138" x2="336" y2="138"/><line class="tp" x1="302" y1="138" x2="302" y2="189"/><line class="tp" x1="332" y1="138" x2="332" y2="189"/>` +
    tsvgFigure({ head: [296, 98], neck: [286, 108], hip: [245, 147], leg: [[225, 166], [204, 186], [210, 189]], arm: [[280, 134], [310, 138]], target: [[[286, 110], [281, 132]]] }) +
    `<line class="tguide" x1="200" y1="190" x2="300" y2="96"/>` +
    tsvgBadge(1, 236, 128) + tsvgBadge(2, 270, 146) + tsvgBadge(3, 326, 124),
    [[1, "頭到腳跟一直線（不塌腰、不翹臀）"], [2, "手肘約 45 度往後，不往外張"], [3, "雙手撐穩桌面，桌子不能滑"]], "紅色＝主要用力：胸、手臂後側"),

  // ===== C 反應與協調 =====
  C1: () => tsvgCard("雙球交叉換手：雙手各拿一顆網球，同時往上拋到對面那隻手接，低高度、先求接得到",
    tsvgGround() + tsvgTitle(14, "雙手同時拋，交叉換手（正面）") +
    tsvgFront({ ...POSE.ready(170, 30), armL: [[136, 112], [112, 118]], armR: [[204, 112], [228, 118]] }) +
    tsvgBall(112, 110) + tsvgBall(228, 110) +
    tsvgArrow("M 112 100 Q 170 -14 222 96", [224, 102, 65]) + tsvgArrow("M 228 100 Q 170 4 118 96", [116, 102, 115]) +
    tsvgBadge(1, 300, 60) + tsvgBadge(2, 80, 120),
    [[1, "拋低一點，先求接得到"], [2, "眼睛看兩顆球中間"]], ""),

  C2: () => tsvgCard("雙球交替拋接：左右手輪流往上拋，每顆回到原本的手，維持穩定節奏",
    tsvgGround() + tsvgTitle(14, "左右輪流拋，回到同一隻手（正面）") +
    tsvgFront({ ...POSE.ready(170, 30), armL: [[136, 112], [112, 118]], armR: [[204, 112], [228, 118]] }) +
    tsvgBall(112, 110) + tsvgBall(228, 44) +
    tsvgArrow("M 104 102 Q 84 50 112 34 Q 136 50 118 96", [116, 102, 105]) +
    tsvgArrow("M 236 102 Q 256 50 228 34 Q 204 50 222 96", [224, 102, 75]) +
    tsvgBadge(1, 64, 60) + tsvgBadge(2, 276, 60),
    [[1, "左手拋、右手拋輪流"], [2, "固定節奏，亂了就放慢"]], ""),

  C3: () => tsvgCard("牆壁反彈換手接球：由上往下看，離牆 1 到 2 公尺，右手丟、左手接，再換邊",
    tsvgTitle(14, "由上往下看：右手丟 → 牆 → 左手接") +
    `<rect x="60" y="30" width="220" height="8" fill="var(--input-bg)" stroke="var(--text-dim)" stroke-width="1.5"/>` +
    tsvgTop({ c: [170, 150], armL: [[134, 128], [142, 110]], armR: [[206, 128], [198, 110]] }) +
    tsvgBall(198, 104) +
    `<path class="tarrow" d="M 198 98 L 172 40 L 144 98" stroke-dasharray="6 5"/><polygon points="0,0 -10,-5.5 -10,5.5" fill="var(--brass)" transform="translate(144 102) rotate(115)"/>` +
    tsvgNote(226, 120, "1–2 公尺") + `<line class="tguide" x1="246" y1="40" x2="246" y2="150"/>` +
    tsvgBadge(1, 212, 84) + tsvgBadge(2, 128, 84),
    [[1, "右手丟、左手接，再換邊"], [2, "穩了再改變反彈高度"]], ""),

  C4: () => tsvgCard("隨機落球反應：搭檔兩手各拿一顆球隨機放開，看到哪顆掉才動，落地彈一下前接住，接完回預備姿勢",
    tsvgGround() + tsvgTitle(14, "搭檔隨機放開一顆（搭檔正面）") +
    tsvgFront({ head: [170, 42], sh: [[148, 64], [192, 64]], hp: [[156, 122], [184, 122]], legL: [[154, 156], [152, 187], [142, 189]], legR: [[186, 156], [188, 187], [198, 189]], armL: [[118, 70], [92, 72]], armR: [[222, 70], [248, 72]] }) +
    tsvgBall(248, 80) + tsvgBall(92, 112) +
    `<line class="tguide" x1="92" y1="88" x2="92" y2="104"/><path d="M 82 186 Q 92 170 102 186" fill="none" stroke="var(--brass)" stroke-width="2"/>` +
    (TSVG_COMPACT ? "" : `<text class="ttitle" x="92" y="62" text-anchor="middle">放開</text>`) +
    tsvgBadge(1, 60, 112) + tsvgBadge(2, 120, 170),
    [[1, "看到哪顆掉才動，不猜"], [2, "彈一下前接住，接完回預備姿勢"]], ""),

  C5: () => tsvgCard("隨機目標觸碰：四個目標放在手伸得到的地方，依 App 的隨機指令去碰，碰完回到預備姿勢",
    tsvgGround() + tsvgTitle(14, "依指令碰目標，碰完回位（正面）") +
    [[96, 56, "左上"], [244, 56, "右上"], [96, 150, "左下"], [244, 150, "右下"]].map(([x, y, t], i) =>
      `<circle cx="${x}" cy="${y}" r="17" fill="${i === 1 ? "var(--brass)" : "none"}" stroke="var(--brass)" stroke-width="3"/>` +
      (TSVG_COMPACT ? "" : `<text class="tlabel" x="${x}" y="${y + 36}" text-anchor="middle">${t}</text>`)).join("") +
    tsvgFront({ ...POSE.ready(170, 6), armL: [[144, 102], [160, 112]], armR: [[200, 76], [228, 62]] }) +
    tsvgBadge(1, 300, 56) + tsvgBadge(2, 170, 182),
    [[1, "指令出現才動"], [2, "碰完回預備姿勢"]], ""),

  // ===== D 下肢肌力與側向煞車 =====
  D1: () => tsvgCard("扶椅分腿蹲：一手扶椅，前後腳站開，身體垂直往下淺蹲，前膝對準腳尖，前腳整個腳掌踩穩",
    tsvgGround() + tsvgTitle(14, "起始：前後站開") + tsvgChair(22, true) +
    tsvgFigure({ head: [94, 40], neck: [92, 60], hip: [92, 112], leg: [[106, 150], [114, 187], [134, 188]], farLeg: [[80, 150], [66, 182], [56, 189]], arm: [[76, 82], [62, 96]] }) +
    tsvgSep() + tsvgTitle(184, "垂直往下，淺蹲") + tsvgChair(192, true) +
    tsvgFigure({ head: [264, 62], neck: [262, 82], hip: [262, 134], leg: [[292, 152], [290, 187], [310, 188]], farLeg: [[248, 170], [228, 182], [218, 189]], arm: [[246, 104], [232, 116]], target: [[[264, 135], [290, 151]]] }) +
    `<line class="tguide" x1="262" y1="60" x2="262" y2="176"/><line class="tguide" x1="292" y1="146" x2="306" y2="198"/>` +
    tsvgArrow("M 276 92 L 276 118", [276, 122, 90]) +
    tsvgBadge(1, 248, 48) + tsvgBadge(2, 318, 154) + tsvgBadge(3, 288, 108) + tsvgBadge(4, 210, 100),
    [[1, "身體垂直往下"], [2, "前膝對準腳尖"], [3, "淺蹲就好"], [4, "手扶椅子"]], "紅色＝主要用力：前腳大腿、臀部"),

  D2: () => tsvgCard("彈力帶側向走：短帶套在膝蓋上方，微蹲，往一側跨小步，雙腳間距維持，帶子保持張力",
    tsvgGround() + tsvgTitle(14, "微蹲，帶子套膝上（正面）") +
    tsvgFront({ ...POSE.ready(85, 6), legL: [[70, 156], [66, 187], [56, 189]], legR: [[100, 156], [104, 187], [114, 189]] }) +
    `<line x1="70" y1="150" x2="100" y2="150" stroke="var(--pop)" stroke-width="3.5"/>` +
    tsvgSep() + tsvgTitle(184, "往側邊跨小步") +
    tsvgFront({ ...POSE.ready(258, 6), legL: [[242, 156], [238, 187], [228, 189]], legR: [[286, 156], [294, 187], [304, 189]], target: [[[272, 130], [285, 154]]] }) +
    `<line x1="242" y1="150" x2="286" y2="150" stroke="var(--pop)" stroke-width="3.5"/>` +
    tsvgArrow("M 300 120 L 324 120", [328, 120, 0]) +
    tsvgBadge(1, 214, 84) + tsvgBadge(2, 322, 172) + tsvgBadge(3, 264, 172),
    [[1, "微蹲，身體不上下起伏"], [2, "小步，腳不拖地"], [3, "膝蓋不往內夾，帶子保持張力"]], "紅色＝主要用力：臀部側邊"),

  D3: () => tsvgCard("側跨一步煞停：準備姿勢，往側邊跨一步，用跨出的腳承重停住，膝蓋對準腳尖，停 2 秒再推回原位，不跳躍",
    tsvgGround() + tsvgTitle(14, "準備姿勢（正面）") +
    tsvgFront(POSE.ready(85, 6)) +
    tsvgSep() + tsvgTitle(184, "跨一步，停住 2 秒") +
    tsvgFront({
      head: [268, 58], sh: [[246, 80], [290, 80]], hp: [[254, 134], [282, 134]],
      legL: [[228, 160], [206, 187], [196, 189]], legR: [[298, 160], [300, 187], [310, 189]],
      armL: [[238, 108], [260, 118]], armR: [[298, 108], [276, 118]],
      target: [[[282, 136], [297, 158]]],
    }) +
    `<line class="tguide" x1="300" y1="150" x2="304" y2="198"/>` +
    tsvgArrow("M 290 186 Q 312 170 322 186", [324, 188, 60]) +
    tsvgBadge(1, 324, 160) + tsvgBadge(2, 270, 30) + tsvgBadge(3, 204, 150),
    [[1, "跨出去的腳承重，膝蓋對準腳尖"], [2, "停 2 秒，身體不再往外滑"], [3, "不跳，推回原位"]], "紅色＝主要用力：承重腳大腿、臀側"),

  D4: () => tsvgCard("臀橋交替抬腳：先撐起臀橋，骨盆保持水平，輪流抬起一腳，臀部不往下掉",
    tsvgMat(8, 162) + tsvgTitle(14, "先撐起臀橋") +
    tsvgFigure({ ...POSE.bridge(26), target: [[[85, 147], [105, 138]]] }) +
    tsvgSep() + tsvgMat(178, 332) + tsvgTitle(184, "抬一腳，骨盆不掉") +
    tsvgFigure({ head: [196, 166], face: "up", neck: [212, 170], hip: [263, 144], leg: [[276, 104], [304, 110], [312, 102]], farLeg: [[301, 128], [313, 177], [329, 179]], arm: [[232, 174], [254, 176]], target: [[[251, 148], [271, 140]]] }) +
    `<line class="tguide" x1="236" y1="144" x2="300" y2="144"/>` +
    tsvgBadge(1, 300, 84) + tsvgBadge(2, 236, 128),
    [[1, "輪流抬起一腳"], [2, "骨盆保持水平，不往抬腳那側掉"]], "紅色＝主要用力：臀部"),

  D5: () => tsvgCard("坐姿慢速提踵：坐椅子腳掌平放，腳跟慢慢抬起 2 秒，再慢慢放下 3 秒",
    tsvgGround() + tsvgTitle(14, "坐著，腳掌平放") + tsvgChair(30) + tsvgFigure(POSE.seated(30)) +
    tsvgSep() + tsvgTitle(184, "腳跟抬起") + tsvgChair(196) +
    tsvgFigure({ head: [232, 70], neck: [230, 90], hip: [226, 140], leg: [[268, 140], [272, 177], [290, 188]], farLeg: [[270, 136], [276, 177], [294, 188]], arm: [[244, 116], [262, 134]], target: [[[268, 148], [271, 172]]] }) +
    tsvgArrow("M 258 186 L 258 166", [258, 162, -90]) +
    tsvgBadge(1, 240, 180) + tsvgBadge(2, 306, 170),
    [[1, "腳跟慢慢抬起（2 秒）"], [2, "慢慢放下（3 秒），不彈"]], "紅色＝主要用力：小腿"),

  // ===== E 恢復與活動度 =====
  // E1 直向畫（像從天花板往下看一張床）：橫著畫會看起來像跪趴
  E1: () => tsvgCard("Open Book 胸椎旋轉：從上方往下看，側躺在墊上屈膝，雙手往前併攏；上側手臂像翻書一樣往後打開，眼睛跟著手，骨盆和膝蓋不動",
    tsvgTitle(8, "從上往下看：側躺，手併攏") + tsvgBed(6) +
    tsvgFigure(poseOpenBook(0)) +
    tsvgSep() + tsvgTitle(178, "上側手臂往後打開") + tsvgBed(176) +
    tsvgFigure(tsvgShift({ ...poseOpenBook(1), target: [[[80, 77], [54, 73]]] }, 170)) +
    tsvgArrow("M 314 66 Q 252 4 194 54", [190, 58, 138]) +
    tsvgBadge(1, 318, 122) + tsvgBadge(2, 196, 92) + tsvgBadge(3, 224, 54),
    [[1, "膝蓋疊好不動"], [2, "上側手臂慢慢往後打開，停 2–3 秒"], [3, "眼睛跟著手"]], "紅色＝伸展：胸口、上背"),

  E2: () => tsvgCard("扶椅髖關節活動：旁邊放椅子扶穩，一腳小幅前後擺，再抬起膝蓋小幅畫圈，身體不晃",
    tsvgGround() + tsvgTitle(14, "先小幅前後擺") + POSE_E2.swing(0, 1) +
    `<path d="M 76 112 L 60 148 L 44 176" fill="none" stroke="var(--text-dim)" stroke-width="5" stroke-dasharray="3 5" stroke-linecap="round"/>` +
    tsvgArrow("M 74 182 Q 60 188 42 184", [38, 182, 200]) + tsvgArrow("M 82 182 Q 100 186 116 180", [121, 178, -18]) +
    tsvgSep() + tsvgTitle(184, "再抬膝小幅畫圈") + POSE_E2.circle(170) +
    `<ellipse cx="284" cy="134" rx="24" ry="15" fill="none" stroke="var(--brass)" stroke-width="2.5" stroke-dasharray="5 4"/>` +
    `<polygon points="0,0 -10,-5.5 -10,5.5" fill="var(--brass)" transform="translate(308 139) rotate(90)"/>` +
    tsvgBadge(1, 126, 80) + tsvgBadge(2, 26, 160) + tsvgBadge(3, 322, 116) + tsvgBadge(4, 222, 70),
    [[1, "扶穩椅子"], [2, "小幅擺，不甩腿"], [3, "膝蓋畫小圈"], [4, "身體不晃"]], "紅色＝活動：髖關節"),

  E3: () => tsvgCard("坐姿足踝活動：坐著，一腳稍微離地，腳踝慢慢畫圈，腳尖上抬再放下，輕柔活動腳趾",
    tsvgGround(8, 162) + tsvgTitle(14, "坐著，一腳稍微離地") + tsvgChair(24) +
    tsvgFigure({ head: [60, 74], neck: [58, 94], hip: [54, 144], leg: [[96, 144], [116, 172], [132, 164]], farLeg: [[98, 142], [102, 187], [122, 188]], arm: [[72, 120], [90, 138]], target: [[[116, 172], [130, 165]]] }) +
    tsvgSep() + tsvgTitle(184, "放大看腳踝") +
    tsvgFootGhost(226, 116, -24) + tsvgFoot(226, 116, 6) +
    `<ellipse cx="312" cy="130" rx="13" ry="34" fill="none" stroke="var(--brass)" stroke-width="2.5" stroke-dasharray="5 4"/>` +
    `<polygon points="0,0 -10,-5.5 -10,5.5" fill="var(--brass)" transform="translate(325 134) rotate(90)"/>` +
    tsvgBadge(1, 322, 180) + tsvgBadge(2, 284, 62),
    [[1, "腳踝順、逆時針慢慢畫圈"], [2, "腳尖上抬、放下，輕柔動腳趾"]], "紅色＝活動：足踝、足底"),

  E4: () => tsvgCard("Dead Bug 死蟲式：仰躺，手朝天花板、髖膝 90 度，對側手腳慢慢伸出去，下背貼地不拱腰",
    tsvgMat(8, 162) + tsvgTitle(14, "起始：手朝上、膝 90 度") +
    tsvgFigure({ head: [28, 166], face: "up", neck: [44, 170], hip: [104, 172], leg: [[104, 132], [140, 132], [146, 126]], arm: [[46, 140], [48, 110]] }) +
    tsvgSep() + tsvgMat(178, 332) + tsvgTitle(184, "對側手腳慢慢伸") +
    tsvgFigure({ head: [214, 166], face: "up", neck: [230, 170], hip: [290, 172], leg: [[290, 132], [326, 132], [332, 126]], farLeg: [[316, 164], [334, 168]], arm: [[206, 160], [184, 158]], farArm: [[232, 140], [234, 110]], target: [[[234, 174], [286, 175]]] }) +
    `<line class="tguide" x1="232" y1="182" x2="288" y2="182"/>` +
    tsvgBadge(1, 260, 152) + tsvgBadge(2, 192, 140) + tsvgBadge(3, 108, 100),
    [[1, "下背貼地，不拱腰"], [2, "對側手腳一起慢慢伸（右手＋左腳）"], [3, "自然呼吸，不憋氣"]], "紅色＝主要用力：腹部深層"),

  E6: () => tsvgCard("呼吸放鬆：仰躺屈膝，手放肚子上，鼻子自然吸氣 3 秒，嘴巴慢慢吐氣 5 秒",
    tsvgMat(60, 300) + tsvgTitle(14, "仰躺屈膝，手放肚子上") +
    tsvgFigure({ head: [100, 166], face: "up", neck: [116, 170], hip: [178, 172], leg: [[206, 140], [220, 178], [236, 180]], arm: [[136, 150], [158, 162]] }) +
    tsvgArrow("M 150 140 L 150 118", [150, 114, -90]) + tsvgArrow("M 172 112 L 172 136", [172, 140, 90]) +
    tsvgNote(126, 104, "吸 3 秒") + tsvgNote(180, 104, "吐 5 秒") +
    tsvgBadge(1, 120, 130) + tsvgBadge(2, 196, 120),
    [[1, "鼻子自然吸氣，肚子鼓起"], [2, "嘴巴慢慢吐氣，吐得比吸長"]], ""),

  // ===== 暖身（兩格都用 tsvgShift 平移，確保元素一致）=====
  W_MARCH: () => tsvgCard("原地踏步：輕鬆抬膝、左右交替，腳掌踩穩、手臂自然擺動，不必抬很高",
    tsvgGround() + tsvgTitle(14, "抬右膝") +
    tsvgFigure({ head: [82, 40], neck: [80, 60], hip: [78, 112], leg: [[108, 130], [100, 164], [118, 168]], farLeg: [[85, 151], [86, 187], [105, 188]], arm: [[66, 88], [56, 108]], farArm: [[96, 84], [112, 98]] }) +
    tsvgSep() + tsvgTitle(184, "換抬左膝") +
    tsvgFigure(tsvgShift({ head: [82, 40], neck: [80, 60], hip: [78, 112], leg: [[81, 151], [80, 187], [100, 188]], farLeg: [[110, 130], [104, 164], [122, 168]], arm: [[96, 84], [112, 98]], farArm: [[66, 88], [56, 108]], target: [[[78, 112], [110, 130]]] }, 170)) +
    tsvgArrow("M 250 150 L 250 124", [250, 120, -90]) +
    tsvgBadge(1, 130, 120) + tsvgBadge(2, 40, 96) + tsvgBadge(3, 300, 60),
    [[1, "腳掌整個踩穩再換腳"], [2, "手臂自然擺動"], [3, "呼吸順暢、能講話"]], "紅色＝活動：髖部、大腿前側"),

  W_HINGE: () => tsvgCard("徒手髖鉸鏈：雙手放髖部，臀部往後推、背部平直、膝蓋微彎，再站回來",
    tsvgGround() + tsvgTitle(14, "起始：雙手放髖部") +
    tsvgFigure({ head: [82, 40], neck: [80, 60], hip: [78, 112], leg: [[81, 151], [80, 187], [100, 188]], farLeg: [[85, 151], [86, 187], [105, 188]], arm: [[62, 88], [78, 112]] }) +
    tsvgSep() + tsvgTitle(184, "臀部往後推") +
    tsvgFigure(tsvgShift({ head: [142, 80], neck: [126, 92], hip: [82, 124], leg: [[110, 152], [108, 187], [128, 188]], farLeg: [[114, 150], [113, 187], [133, 188]], arm: [[100, 108], [84, 122]], target: [[[84, 125], [109, 151]]] }, 170)) +
    `<line class="tguide" x1="260" y1="104" x2="312" y2="66"/>` +
    tsvgArrow("M 236 112 L 214 116", [210, 117, 170]) +
    tsvgBadge(1, 214, 100) + tsvgBadge(2, 300, 56) + tsvgBadge(3, 330, 150),
    [[1, "臀部往後推"], [2, "背部平直，不低頭駝背"], [3, "膝蓋微彎，不前推"]], "紅色＝活動：臀部、大腿後側"),

  W_SHOULDER: () => tsvgCard("肩繞圈：肩膀往上、往後、往下畫大而慢的圈，肩胛跟著動，脖子放鬆（再反方向）",
    tsvgGround() + tsvgTitle(14, "肩往上、往前") +
    tsvgFront({ head: [85, 42], sh: [[65, 58], [105, 58]], hp: [[71, 122], [99, 122]], legL: [[69, 156], [67, 187], [57, 189]], legR: [[101, 156], [103, 187], [113, 189]], armL: [[55, 86], [52, 112]], armR: [[115, 86], [118, 112]] }) +
    tsvgSep() + tsvgTitle(184, "往後、往下") +
    tsvgFront(tsvgShift({ head: [85, 42], sh: [[60, 70], [110, 70]], hp: [[71, 122], [99, 122]], legL: [[69, 156], [67, 187], [57, 189]], legR: [[101, 156], [103, 187], [113, 189]], armL: [[48, 96], [46, 120]], armR: [[122, 96], [124, 120]], target: [[[60, 70], [110, 70]]] }, 170)) +
    tsvgArrow("M 226 52 Q 214 74 232 88", [234, 90, 40]) + tsvgArrow("M 284 52 Q 296 74 278 88", [276, 90, 140]) +
    tsvgBadge(1, 300, 60) + tsvgBadge(2, 216, 130),
    [[1, "圈要大、要慢"], [2, "脖子放鬆，不聳肩"]], "紅色＝活動：肩部、上背"),

  CD_EASY: () => tsvgCard("慢速踏步與呼吸：站著或原地慢慢走，鼻子吸氣 3 秒、肚子鼓起，嘴巴吐氣 5 秒、肩膀放鬆",
    tsvgGround() + tsvgTitle(14, "吸氣 3 秒：肚子鼓起") +
    tsvgFigure({ head: [82, 38], neck: [80, 58], hip: [78, 112], leg: [[81, 151], [80, 187], [100, 188]], farLeg: [[85, 151], [86, 187], [105, 188]], arm: [[92, 86], [94, 108]], target: [[[80, 74], [80, 100]]] }) +
    `<path class="to" stroke-width="4" d="M 86 92 Q 112 110 86 130"/>` +
    tsvgSep() + tsvgTitle(184, "吐氣 5 秒：慢慢放掉") +
    tsvgFigure(tsvgShift({ head: [82, 41], neck: [80, 61], hip: [78, 112], leg: [[81, 151], [80, 187], [100, 188]], farLeg: [[85, 151], [86, 187], [105, 188]], arm: [[92, 88], [92, 108]], target: [[[80, 74], [80, 100]]] }, 170)) +
    `<path class="to" stroke-width="4" d="M 256 92 Q 266 110 256 130"/>` +
    tsvgArrow("M 120 112 L 140 112", [144, 112, 0]) + tsvgArrow("M 300 112 L 282 112", [278, 112, 180]) +
    tsvgBadge(1, 150, 92) + tsvgBadge(2, 300, 70) + tsvgBadge(3, 40, 96),
    [[1, "鼻子吸氣，肚子鼓起"], [2, "嘴巴慢慢吐，吐得比吸長"], [3, "肩膀放鬆，不聳肩"]], "紅色＝活動：橫膈膜、胸腹"),

  // ===== 新制的動作（L 下肢、P 動力、T 追球、K 核心、R 有氧、S 伸展）=====
  // 右格的姿勢用左格座標寫，再由 tsvgRight() 平移 170，兩格元素順序一致，動態版才會變形
  L1: () => tsvgCard("站姿提踵：手扶椅背，雙腳與髖同寬，腳跟慢慢抬起，頂端停 1 秒，再慢慢放下",
    tsvgGround() + tsvgTitle(14, "起始：腳掌平放") + tsvgChairFront(112) +
    tsvgFigure({ head: [72, 48], neck: [70, 68], hip: [68, 118], leg: [[71, 153], [70, 187], [90, 188]], farLeg: [[75, 153], [75, 187], [95, 188]], arm: [[90, 88], [112, 97]] }) +
    tsvgSep() + tsvgTitle(184, "腳跟抬起，停 1 秒") + tsvgChairFront(282) +
    tsvgFigure(tsvgRight({ head: [76, 38], neck: [74, 58], hip: [72, 107], leg: [[75, 141], [76, 173], [92, 188]], farLeg: [[79, 141], [81, 173], [97, 188]], arm: [[94, 82], [112, 97]], target: [[[75, 144], [76, 169]]] })) +
    tsvgArrow("M 226 182 L 226 160", [226, 156, -90]) +
    tsvgBadge(1, 208, 172) + tsvgBadge(2, 226, 60) + tsvgBadge(3, 306, 82),
    [[1, "抬 2 秒，放下 3 秒，不彈"], [2, "身體往正上方，不往前倒"], [3, "手扶穩固椅背"]], "紅色＝主要用力：小腿"),

  L2: () => tsvgCard("站姿髖外展：手扶椅背，支撐腳膝蓋微彎，另一腳往側邊抬，骨盆保持水平，身體不側倒",
    tsvgGround() + tsvgTitle(14, "起始：扶椅站好（正面）") + tsvgChairFront(122) +
    tsvgFront({ head: [78, 42], sh: [[56, 64], [100, 64]], hp: [[64, 122], [92, 122]], legL: [[63, 156], [62, 187], [52, 189]], legR: [[94, 156], [92, 187], [102, 189]], armL: [[48, 94], [62, 112]], armR: [[114, 86], [126, 97]] }) +
    tsvgSep() + tsvgTitle(184, "往側邊抬，停 1 秒") + tsvgChairFront(292) +
    tsvgFront(tsvgRight({ head: [78, 42], sh: [[56, 64], [100, 64]], hp: [[64, 122], [92, 122]], legL: [[42, 148], [24, 174], [13, 172]], legR: [[96, 156], [92, 187], [102, 189]], armL: [[48, 94], [62, 112]], armR: [[114, 86], [126, 97]], target: [[[64, 123], [45, 145]]] })) +
    `<line class="tguide" x1="212" y1="122" x2="284" y2="122"/>` +
    tsvgArrow("M 226 182 Q 206 188 190 182", [186, 180, 205]) +
    tsvgBadge(1, 194, 150) + tsvgBadge(2, 200, 118) + tsvgBadge(3, 214, 62),
    [[1, "腳尖朝前，往側邊抬"], [2, "骨盆保持水平"], [3, "身體不往旁邊倒"]], "紅色＝主要用力：抬腳側與支撐側的臀部"),

  L3: () => tsvgCard("跪姿後抬腿：四足跪姿，一腳膝蓋保持彎曲、腳底往天花板推，大腿抬到跟身體差不多平就停，腰不塌",
    tsvgMat(8, 162) + tsvgTitle(14, "起始：四足跪姿") +
    tsvgFigure({ head: [128, 118], neck: [110, 130], hip: [64, 132], leg: [[64, 179], [34, 180], [26, 182]], farLeg: [[69, 179], [40, 180], [32, 182]], arm: [[111, 156], [110, 180]], farArm: [[117, 156], [117, 180]] }) +
    tsvgSep() + tsvgMat(178, 332) + tsvgTitle(184, "腳底往天花板推") +
    tsvgFigure(tsvgRight({ head: [128, 116], neck: [110, 130], hip: [64, 132], leg: [[20, 128], [24, 92], [13, 88]], farLeg: [[69, 179], [40, 180], [32, 182]], arm: [[111, 156], [110, 180]], farArm: [[117, 156], [117, 180]], target: [[[60, 132], [28, 129]]] })) +
    `<line class="tguide" x1="182" y1="112" x2="280" y2="114"/>` +
    tsvgArrow("M 182 84 L 182 64", [182, 60, -90]) +
    tsvgBadge(1, 222, 92) + tsvgBadge(2, 262, 152) + tsvgBadge(3, 318, 96),
    [[1, "膝蓋保持彎曲，大腿到水平就停"], [2, "肚子收緊，腰不往下塌"], [3, "看地板，脖子不抬"]], "紅色＝主要用力：臀部、大腿後側上段"),

  P1: () => tsvgCard("靠牆伏地挺身：雙手撐牆與肩同高，頭到腳跟一直線，手肘往後彎讓胸口靠近牆，再推回",
    tsvgGround() + tsvgTitle(14, "起始：手臂撐直") + tsvgWall(158) +
    tsvgFigure({ head: [100, 46], neck: [94, 66], hip: [72, 120], leg: [[59, 153], [44, 187], [64, 188]], farLeg: [[63, 153], [49, 187], [69, 188]], arm: [[122, 78], [149, 84]] }) +
    tsvgSep() + tsvgTitle(184, "胸口靠近牆") + tsvgWall(328) +
    tsvgFigure(tsvgRight({ head: [125, 57], neck: [115, 76], hip: [85, 126], leg: [[66, 156], [44, 187], [64, 188]], farLeg: [[70, 156], [49, 187], [69, 188]], arm: [[116, 108], [149, 88]], target: [[[115, 79], [116, 104]]] })) +
    `<line class="tguide" x1="206" y1="190" x2="276" y2="76"/>` +
    tsvgArrow("M 250 60 L 270 60", [274, 60, 0]) +
    tsvgBadge(1, 224, 120) + tsvgBadge(2, 300, 122) + tsvgBadge(3, 308, 34),
    [[1, "頭到腳跟一直線，腰不塌"], [2, "手肘約 45 度往後彎"], [3, "手與肩同高，平均推回"]], "紅色＝主要用力：胸、手臂後側"),

  P2: () => tsvgCard("彈力帶肩外旋：手肘夾在身體兩側彎 90 度，雙手握帶往外打開，肩胛往後往下，再慢慢回來",
    tsvgGround() + tsvgTitle(14, "起始：手肘夾身側") +
    tsvgFront({ ...POSE_STAND(85), armL: [[57, 98], [72, 94]], armR: [[113, 98], [98, 94]] }) + `<polyline class="tband" points="72,94 98,94"/>` +
    tsvgSep() + tsvgTitle(184, "前臂往外打開") +
    tsvgFront(tsvgRight({ ...POSE_STAND(85), armL: [[57, 98], [27, 92]], armR: [[113, 98], [143, 92]], target: [[[62, 67], [58, 92]], [[108, 67], [112, 92]]] })) + `<polyline class="tband" points="197,92 313,92"/>` +
    tsvgArrow("M 216 76 L 200 76", [196, 76, 180]) + tsvgArrow("M 294 76 L 310 76", [314, 76, 0]) +
    tsvgBadge(1, 214, 114) + tsvgBadge(2, 300, 48) + tsvgBadge(3, 322, 110),
    [[1, "手肘一直貼著身體"], [2, "肩胛往後往下，不聳肩"], [3, "慢慢回來，不被彈回"]], "紅色＝主要用力：肩膀後側"),

  P3: () => tsvgCard("低到高斜拉：一腳踩住長帶，雙手從膝蓋旁握住，髖先轉，斜向上拉到對側肩膀上方，回程放慢",
    tsvgGround() + tsvgTitle(14, "起始：手在膝蓋旁") + `<polyline class="tband" points="52,189 46,132"/>` +
    tsvgFront({ head: [78, 52], sh: [[56, 74], [99, 72]], hp: [[69, 126], [97, 126]], legL: [[58, 156], [56, 187], [46, 189]], legR: [[108, 156], [112, 187], [122, 189]], armL: [[44, 102], [44, 130]], armR: [[78, 106], [50, 130]] }) +
    tsvgSep() + tsvgTitle(184, "斜向上拉到對側") + `<polyline class="tband" points="222,189 312,48"/>` +
    tsvgFront(tsvgRight({ head: [87, 44], sh: [[65, 66], [109, 64]], hp: [[72, 122], [100, 122]], legL: [[64, 156], [58, 182], [52, 189]], legR: [[108, 156], [112, 187], [122, 189]], armL: [[104, 74], [139, 50]], armR: [[130, 66], [143, 46]], target: [[[73, 113], [99, 113]]] })) +
    tsvgArrow("M 206 130 Q 214 84 236 50", [239, 46, -55]) +
    tsvgBadge(1, 296, 122) + tsvgBadge(2, 196, 176) + tsvgBadge(3, 326, 66),
    [[1, "髖先轉，再帶到手"], [2, "帶子一定要踩牢"], [3, "回程放慢"]], "紅色＝主要用力：腹斜肌、髖部"),

  T1: () => tsvgCard("跨身低接：一手拿球伸過身體中線放開，往那一側跨一步並屈膝，用同一隻手在低處接住，回中間換邊",
    tsvgGround() + tsvgTitle(14, "手過中線，放開球") +
    tsvgFront({ ...POSE.ready(66, 4), armL: [[80, 96], [116, 92]], armR: [[98, 100], [84, 114]] }) + tsvgBall(126, 94) +
    tsvgSep() + tsvgTitle(184, "跨一步，低處接住") +
    tsvgFront(tsvgRight({ head: [80, 66], sh: [[59, 90], [102, 86]], hp: [[60, 136], [88, 136]], legL: [[42, 161], [20, 187], [10, 189]], legR: [[112, 156], [114, 187], [124, 189]], armL: [[94, 122], [130, 142]], armR: [[116, 110], [100, 122]], target: [[[89, 137], [110, 154]]] })) + tsvgBall(311, 144) +
    `<path class="tarrow" d="M 312 84 L 314 180" stroke-dasharray="5 6"/>` +
    tsvgArrow("M 196 116 L 214 116", [218, 116, 0]) +
    tsvgBadge(1, 126, 72) + tsvgBadge(2, 268, 174) + tsvgBadge(3, 328, 120),
    [[1, "伸過中線再放開，先允許彈兩下"], [2, "屈膝降低，膝蓋對準腳尖"], [3, "同一隻手跨過身體接，再回中間"]], "紅色＝主要用力：跨出腳的大腿、臀部"),

  T2: () => tsvgCard("旋轉低接：球放在身體一側放開，腳、髖、肩一起轉向那側成小弓步，彎膝在低處接住，回正換邊",
    tsvgGround() + tsvgTitle(14, "球在身體一側（正面）") +
    tsvgFront({ ...POSE.ready(70, 4), armR: [[112, 94], [130, 98]] }) + tsvgBall(138, 104) +
    tsvgArrow("M 98 140 Q 126 146 142 128", [145, 124, -55]) +
    tsvgSep() + tsvgTitle(184, "轉身小弓步，低接") +
    tsvgFigure(tsvgRight({ head: [86, 62], neck: [80, 81], hip: [68, 130], leg: [[102, 148], [98, 187], [118, 188]], farLeg: [[54, 162], [28, 178], [22, 189]], arm: [[100, 108], [126, 132]], farArm: [[106, 104], [130, 126]], target: [[[70, 131], [99, 146]]] })) + tsvgBall(306, 132) +
    `<path class="tarrow" d="M 316 84 L 314 180" stroke-dasharray="5 6"/>` +
    tsvgBadge(1, 150, 148) + tsvgBadge(2, 288, 158) + tsvgBadge(3, 190, 160),
    [[1, "腳、髖、肩一起轉"], [2, "彎膝去接，不彎腰撈"], [3, "後腳跟跟著轉，膝蓋不扭"]], "紅色＝主要用力：前腳大腿、臀部"),

  T3: () => tsvgCard("開合低接（踏步版）：雙腳併攏，球在身前放開，左右腳依序踏開並屈膝，在兩腿之間低處接住，再收腳",
    tsvgGround() + tsvgTitle(14, "併腳，身前放開球") +
    tsvgFront({ head: [85, 44], sh: [[63, 66], [107, 66]], hp: [[72, 122], [98, 122]], legL: [[71, 155], [76, 187], [66, 189]], legR: [[99, 155], [94, 187], [104, 189]], armL: [[54, 94], [64, 112]], armR: [[114, 96], [90, 104]] }) + tsvgBall(85, 116) +
    tsvgSep() + tsvgTitle(184, "踏開屈膝，低處接") +
    tsvgFront(tsvgRight({ head: [85, 64], sh: [[63, 86], [107, 86]], hp: [[71, 134], [99, 134]], legL: [[44, 154], [34, 187], [24, 189]], legR: [[126, 154], [136, 187], [146, 189]], armL: [[50, 110], [54, 134]], armR: [[108, 118], [90, 148]], target: [[[70, 135], [47, 152]], [[100, 135], [123, 152]]] })) + tsvgBall(255, 156) +
    tsvgArrow("M 236 182 L 218 182", [214, 182, 180]) + tsvgArrow("M 274 182 L 292 182", [296, 182, 0]) +
    tsvgBadge(1, 190, 168) + tsvgBadge(2, 308, 140) + tsvgBadge(3, 255, 176),
    [[1, "左右腳依序踏開，不用跳"], [2, "膝蓋對準腳尖，不往內夾"], [3, "屈膝接，不低頭彎腰"]], "紅色＝主要用力：大腿、臀部"),

  T4: () => tsvgCard("換腳低接（踏步版）：前後腳站開放開球，一次動一隻腳換前後，站穩屈膝在低處接住",
    tsvgGround() + tsvgTitle(14, "前後站開，放開球") +
    tsvgFigure({ head: [76, 44], neck: [74, 64], hip: [72, 116], leg: [[92, 150], [98, 187], [118, 188]], farLeg: [[62, 152], [42, 180], [34, 189]], arm: [[94, 88], [120, 92]] }) + tsvgBall(128, 102) +
    tsvgSep() + tsvgTitle(184, "踏步換腳，低處接") +
    tsvgFigure(tsvgRight({ head: [90, 62], neck: [82, 80], hip: [70, 128], leg: [[60, 162], [34, 180], [26, 189]], farLeg: [[102, 146], [100, 187], [120, 188]], arm: [[102, 110], [126, 138]], target: [[[73, 129], [98, 144]]] })) + tsvgBall(305, 143) +
    tsvgArrow("M 264 182 L 228 182", [224, 182, 180]) +
    tsvgBadge(1, 252, 170) + tsvgBadge(2, 292, 160) + tsvgBadge(3, 216, 112),
    [[1, "一次動一隻腳，不用跳"], [2, "前膝對準腳尖"], [3, "站穩、屈膝，再接球"]], "紅色＝主要用力：前腳大腿"),

  T5: () => tsvgCard("交替抬膝傳球：一腳抬膝到髖的高度，球從大腿外側穿到下方交給另一手，放下踩穩再換邊",
    tsvgGround() + tsvgTitle(14, "抬膝，球穿過腿下") +
    tsvgFigure({ head: [74, 42], neck: [72, 62], hip: [68, 114], leg: [[106, 112], [104, 148], [121, 152]], farLeg: [[72, 151], [70, 187], [90, 188]], arm: [[74, 94], [82, 126]], farArm: [[92, 94], [96, 130]] }) + tsvgBall(88, 136) +
    tsvgSep() + tsvgTitle(184, "換邊，反方向傳") +
    tsvgFigure(tsvgRight({ head: [74, 42], neck: [72, 62], hip: [68, 114], leg: [[70, 151], [68, 187], [88, 188]], farLeg: [[106, 112], [104, 148], [121, 152]], arm: [[78, 94], [92, 130]], farArm: [[70, 94], [80, 126]], target: [[[72, 114], [102, 112]]] })) + tsvgBall(257, 137) +
    tsvgArrow("M 296 144 L 296 122", [296, 118, -90]) +
    tsvgBadge(1, 128, 100) + tsvgBadge(2, 106, 172) + tsvgBadge(3, 220, 66),
    [[1, "膝蓋抬到髖的高度就好"], [2, "球從大腿下方換手"], [3, "上身挺直，不後仰"]], "紅色＝主要用力：髖前側、核心"),

  T6: () => tsvgCard("單腳擺腿拋接：單腳站、支撐膝微彎，另一腳前後放鬆小幅擺動，雙手在胸前小幅左右拋接",
    tsvgGround() + tsvgTitle(14, "腿往後擺") +
    tsvgFigure({ head: [80, 42], neck: [78, 62], hip: [76, 114], leg: [[62, 148], [40, 170], [46, 182]], farLeg: [[82, 151], [78, 187], [98, 188]], arm: [[92, 90], [112, 86]], farArm: [[98, 84], [118, 80]] }) + tsvgBall(118, 72) +
    tsvgSep() + tsvgTitle(184, "腿往前擺，球換手") +
    tsvgFigure(tsvgRight({ head: [80, 42], neck: [78, 62], hip: [76, 114], leg: [[96, 148], [116, 172], [132, 166]], farLeg: [[82, 151], [78, 187], [98, 188]], arm: [[92, 90], [112, 86]], farArm: [[98, 84], [118, 80]], target: [[[82, 154], [79, 183]]] })) + tsvgBall(288, 52) +
    tsvgArrow("M 222 182 Q 206 176 200 164", [198, 160, -115]) +
    tsvgBadge(1, 232, 150) + tsvgBadge(2, 316, 150) + tsvgBadge(3, 312, 56),
    [[1, "支撐腳膝蓋微彎，不鎖死"], [2, "小幅擺，不甩腿"], [3, "拋低一點，眼睛看球"]], "紅色＝主要用力：支撐腳的小腿與足踝"),

  T7: () => tsvgCard("移動後停穩：準備姿勢往側邊踏兩小步，雙腳踩穩停住 2 秒，雙手在胸前做截擊預備，再換邊",
    tsvgGround() + tsvgTitle(14, "準備姿勢（正面）") +
    tsvgFront(POSE.ready(52, 4)) +
    tsvgSep() + tsvgTitle(184, "兩小步，停住 2 秒") +
    tsvgFront(tsvgRight({ head: [104, 54], sh: [[82, 76], [126, 76]], hp: [[90, 130], [118, 130]], legL: [[74, 157], [70, 187], [60, 189]], legR: [[134, 157], [138, 187], [148, 189]], armL: [[76, 104], [98, 98]], armR: [[132, 104], [110, 98]], target: [[[89, 132], [76, 154]], [[119, 132], [132, 154]]] })) +
    tsvgArrow("M 184 182 L 200 182", [204, 182, 0]) + tsvgArrow("M 206 182 L 222 182", [226, 182, 0]) +
    tsvgBadge(1, 204, 164) + tsvgBadge(2, 274, 176) + tsvgBadge(3, 318, 92),
    [[1, "用踏的，雙腳不交叉"], [2, "重心在兩腳中間，停 2 秒"], [3, "雙手在胸前預備"]], "紅色＝主要用力：大腿、臀部側邊"),

  K1: () => tsvgCard("鳥狗式：四足跪姿，手在肩下、膝在髖下，對側的手和腳慢慢伸直，骨盆保持水平，停 2 秒再收回",
    tsvgMat(8, 162) + tsvgTitle(14, "起始：四足跪姿") +
    tsvgFigure({ head: [124, 118], neck: [106, 130], hip: [58, 132], leg: [[58, 179], [28, 180], [20, 182]], farLeg: [[63, 179], [34, 180], [26, 182]], arm: [[107, 156], [106, 180]], farArm: [[113, 156], [113, 180]] }) +
    tsvgSep() + tsvgMat(178, 332) + tsvgTitle(184, "對側手腳伸直") +
    tsvgFigure(tsvgRight({ head: [122, 114], neck: [106, 130], hip: [58, 132], leg: [[34, 133], [12, 132], [10, 143]], farLeg: [[63, 179], [34, 180], [26, 182]], arm: [[107, 156], [106, 180]], farArm: [[132, 134], [156, 130]], target: [[[64, 134], [99, 132]]] })) +
    `<line class="tguide" x1="180" y1="116" x2="272" y2="112"/>` +
    tsvgBadge(1, 228, 104) + tsvgBadge(2, 200, 152) + tsvgBadge(3, 316, 96),
    [[1, "骨盆保持水平，不往旁邊歪"], [2, "腿伸到跟身體一樣高就好，腰不塌"], [3, "看地板，脖子不抬"]], "紅色＝主要用力：核心、背部"),

  K2: () => tsvgCard("膝撐側棒式：側躺，手肘在肩膀正下方，膝蓋彎曲，把骨盆往上抬，肩、髖、膝一直線，正常呼吸",
    tsvgMat(8, 162) + tsvgTitle(14, "起始：側躺，手肘撐") +
    tsvgFigure({ head: [118, 114], face: "front", neck: [106, 134], hip: [62, 170], leg: [[28, 177], [22, 164], [14, 158]], arm: [[108, 177], [124, 180]], farArm: [[84, 136], [68, 158]] }) +
    tsvgSep() + tsvgMat(178, 332) + tsvgTitle(184, "骨盆抬起，停住") +
    tsvgFigure(tsvgRight({ head: [122, 102], face: "front", neck: [108, 122], hip: [68, 148], leg: [[28, 177], [22, 164], [14, 158]], arm: [[108, 177], [124, 180]], farArm: [[97, 92], [95, 62]], target: [[[102, 130], [73, 149]]] })) +
    `<line class="tguide" x1="190" y1="184" x2="290" y2="114"/>` +
    tsvgArrow("M 242 180 L 242 168", [242, 164, -90]) +
    tsvgBadge(1, 222, 134) + tsvgBadge(2, 262, 176) + tsvgBadge(3, 318, 112),
    [[1, "肩、髖、膝一直線"], [2, "手肘在肩膀正下方"], [3, "正常呼吸，不憋氣"]], "紅色＝主要用力：側腹"),

  K3: () => tsvgCard("膝撐棒式：前臂撐地，手肘在肩膀正下方，膝蓋著地，肩、髖、膝一直線，肚子收緊，正常呼吸",
    tsvgMat(8, 162) + tsvgTitle(14, "起始：前臂與膝撐地") +
    tsvgFigure({ head: [128, 134], neck: [110, 142], hip: [58, 134], leg: [[54, 179], [26, 180], [18, 182]], farLeg: [[59, 179], [32, 180], [24, 182]], arm: [[110, 178], [138, 179]] }) +
    tsvgSep() + tsvgMat(178, 332) + tsvgTitle(184, "身體往前成一直線") +
    tsvgFigure(tsvgRight({ head: [130, 122], neck: [112, 134], hip: [66, 154], leg: [[28, 179], [12, 164], [8, 156]], farLeg: [[33, 179], [18, 164], [14, 156]], arm: [[112, 178], [140, 179]], target: [[[104, 141], [72, 155]]] })) +
    `<line class="tguide" x1="196" y1="164" x2="286" y2="116"/>` +
    tsvgBadge(1, 226, 124) + tsvgBadge(2, 252, 172) + tsvgBadge(3, 324, 104),
    [[1, "肩、髖、膝一直線"], [2, "肚子收緊，腰不塌"], [3, "正常呼吸，不憋氣"]], "紅色＝主要用力：腹部"),

  K4: () => tsvgCard("側腹提膝：站穩，雙手輕放耳後，一邊膝蓋往側邊抬，同側手肘往下靠近，放下踩穩再做下一次",
    tsvgGround() + tsvgTitle(14, "起始：雙手放耳後") +
    tsvgFront({ ...POSE_STAND(85), armL: [[38, 46], [72, 42]], armR: [[132, 46], [98, 42]] }) +
    tsvgSep() + tsvgTitle(184, "膝蓋、手肘靠近") +
    tsvgFront(tsvgRight({ ...POSE_STAND(85), head: [94, 48], sh: [[67, 62], [109, 72]], legR: [[133, 112], [130, 149], [140, 154]], armL: [[44, 36], [82, 46]], armR: [[138, 88], [107, 52]], target: [[[104, 80], [100, 114]]] })) +
    tsvgArrow("M 324 148 L 324 128", [324, 124, -90]) +
    tsvgBadge(1, 322, 84) + tsvgBadge(2, 232, 92) + tsvgBadge(3, 222, 172),
    [[1, "靠近就好，不用碰到"], [2, "手輕放，不拉脖子"], [3, "支撐腳站穩再抬"]], "紅色＝主要用力：側腹"),

  K5: () => tsvgCard("慢速登山跑：雙手撐穩固桌面，頭到腳跟一直線，一邊膝蓋慢慢往胸口收，放回原位踩穩再換腳，不跳",
    tsvgGround() + tsvgTitle(14, "起始：撐直成一線") +
    `<line class="tp" x1="128" y1="138" x2="166" y2="138"/><line class="tp" x1="132" y1="138" x2="132" y2="189"/><line class="tp" x1="162" y1="138" x2="162" y2="189"/>` +
    tsvgFigure({ head: [118, 84], neck: [108, 96], hip: [70, 138], leg: [[50, 162], [32, 186], [40, 189]], farLeg: [[46, 158], [24, 184], [32, 189]], arm: [[124, 117], [140, 138]] }) +
    tsvgSep() + tsvgTitle(184, "膝蓋慢慢往胸口") +
    `<line class="tp" x1="298" y1="138" x2="336" y2="138"/><line class="tp" x1="302" y1="138" x2="302" y2="189"/><line class="tp" x1="332" y1="138" x2="332" y2="189"/>` +
    tsvgFigure(tsvgRight({ head: [118, 84], neck: [108, 96], hip: [70, 138], leg: [[101, 136], [84, 162], [95, 167]], farLeg: [[46, 158], [24, 184], [32, 189]], arm: [[124, 117], [140, 138]], target: [[[101, 104], [76, 131]]] })) +
    tsvgArrow("M 234 180 Q 256 184 268 176", [272, 173, -35]) +
    tsvgBadge(1, 226, 112) + tsvgBadge(2, 288, 158) + tsvgBadge(3, 196, 160),
    [[1, "屁股不翹高、腰不塌"], [2, "慢慢收，不憋氣"], [3, "放回踩穩再換腳，不用跳"]], "紅色＝主要用力：腹部"),

  K6: () => tsvgCard("小幅卷腹：仰躺屈膝，手輕扶頭後方，吐氣把肩胛骨上緣抬離地就停，再慢慢躺回去，不拉脖子",
    tsvgMat(8, 162) + tsvgTitle(14, "起始：仰躺屈膝") +
    tsvgFigure({ head: [26, 166], face: "up", neck: [42, 170], hip: [104, 172], leg: [[130, 138], [144, 178], [158, 180]], arm: [[46, 146], [24, 158]], armOver: true }) +
    tsvgSep() + tsvgMat(178, 332) + tsvgTitle(184, "上緣離地就停") +
    tsvgFigure(tsvgRight({ head: [36, 142], face: "up", neck: [49, 154], hip: [104, 172], leg: [[130, 138], [144, 178], [158, 180]], arm: [[60, 131], [34, 134]], armOver: true, target: [[[64, 158], [94, 168]]] })) +
    tsvgArrow("M 190 158 Q 186 146 190 136", [192, 132, -65]) +
    tsvgBadge(1, 226, 112) + tsvgBadge(2, 222, 176) + tsvgBadge(3, 262, 140),
    [[1, "手輕扶，不拉脖子"], [2, "只抬到肩胛骨上緣離地"], [3, "抬的時候吐氣，不憋氣"]], "紅色＝主要用力：腹部"),

  K7: () => tsvgCard("仰躺交替滑腳：仰躺屈膝、雙手放身旁，一腳腳跟貼地慢慢往前滑再收回，下背貼近地面，正常呼吸",
    tsvgMat(4, 166) + tsvgTitle(14, "起始：仰躺屈膝") +
    tsvgFigure({ head: [20, 166], face: "up", neck: [34, 170], hip: [88, 172], leg: [[112, 138], [126, 178], [138, 174]], farLeg: [[108, 138], [120, 178], [132, 174]], arm: [[54, 175], [74, 176]] }) +
    tsvgSep() + tsvgMat(174, 336) + tsvgTitle(184, "腳跟貼地往前滑") +
    tsvgFigure(tsvgRight({ head: [20, 166], face: "up", neck: [34, 170], hip: [88, 172], leg: [[122, 162], [154, 179], [160, 168]], farLeg: [[108, 138], [120, 178], [132, 174]], arm: [[54, 175], [74, 176]], target: [[[46, 171], [78, 172]]] })) +
    tsvgArrow("M 296 150 L 316 156", [320, 157, 15]) +
    tsvgBadge(1, 234, 150) + tsvgBadge(2, 326, 140) + tsvgBadge(3, 194, 146),
    [[1, "下背貼近地面"], [2, "腳跟貼地慢慢滑"], [3, "正常呼吸，不憋氣"]], "紅色＝主要用力：腹部深層"),

  R1: () => tsvgCard("左右踏步：往側邊踏一步，另一腳跟上併攏，左右來回，手臂自然打開，不跳",
    tsvgGround() + tsvgTitle(14, "起始：雙腳併攏") +
    tsvgFront({ head: [56, 42], sh: [[34, 64], [78, 64]], hp: [[43, 122], [69, 122]], legL: [[42, 156], [47, 187], [37, 189]], legR: [[70, 156], [65, 187], [75, 189]], armL: [[26, 94], [32, 118]], armR: [[86, 94], [80, 118]] }) +
    tsvgSep() + tsvgTitle(184, "往側邊踏一步") +
    tsvgFront(tsvgRight({ head: [92, 46], sh: [[70, 68], [114, 68]], hp: [[79, 125], [105, 125]], legL: [[67, 156], [52, 187], [42, 189]], legR: [[120, 156], [130, 187], [140, 189]], armL: [[48, 88], [28, 74]], armR: [[136, 88], [156, 74]], target: [[[106, 127], [118, 153]]] })) +
    tsvgArrow("M 244 182 L 274 182", [278, 182, 0]) +
    tsvgBadge(1, 208, 162) + tsvgBadge(2, 322, 104) + tsvgBadge(3, 318, 160),
    [[1, "另一腳再跟上併攏"], [2, "手臂自然打開"], [3, "膝蓋微彎，腳步放輕"]], "紅色＝活動：臀部側邊、大腿"),

  R2: () => tsvgCard("前後踏步：一腳往前踏再收回，往後踏再收回，整個腳掌踩穩，每一輪做到一半換腳帶頭",
    tsvgGround() + tsvgTitle(14, "往前踏") +
    tsvgFigure({ head: [78, 42], neck: [76, 62], hip: [74, 114], leg: [[96, 148], [108, 187], [128, 188]], farLeg: [[74, 151], [68, 187], [88, 188]], arm: [[62, 88], [58, 110]], farArm: [[96, 84], [112, 98]] }) +
    tsvgSep() + tsvgTitle(184, "收回，再往後踏") +
    tsvgFigure(tsvgRight({ head: [80, 42], neck: [78, 62], hip: [74, 114], leg: [[62, 151], [34, 180], [44, 189]], farLeg: [[80, 151], [74, 187], [94, 188]], arm: [[98, 84], [114, 98]], farArm: [[64, 88], [60, 110]], target: [[[74, 117], [64, 147]]] })) +
    tsvgArrow("M 238 184 L 224 184", [220, 184, 180]) +
    tsvgBadge(1, 142, 172) + tsvgBadge(2, 300, 82) + tsvgBadge(3, 292, 172),
    [[1, "整個腳掌踩穩"], [2, "手臂自然擺動"], [3, "能說話的節奏，不跳"]], "紅色＝活動：髖部、大腿"),

  R3: () => tsvgCard("舒適抬膝：雙手舉到肩膀旁，抬起一邊膝蓋、雙手往下帶，腳輕輕放下換邊，上身挺直，不跳",
    tsvgGround() + tsvgTitle(14, "雙手在肩膀旁") +
    tsvgFront({ ...POSE_STAND(85), armL: [[42, 88], [44, 58]], armR: [[128, 88], [126, 58]] }) +
    tsvgSep() + tsvgTitle(184, "抬膝，雙手往下帶") +
    tsvgFront(tsvgRight({ ...POSE_STAND(85), legR: [[108, 112], [106, 150], [116, 154]], armL: [[48, 92], [66, 108]], armR: [[122, 88], [118, 104]], target: [[[99, 121], [107, 113]]] })) +
    tsvgArrow("M 300 142 L 300 120", [300, 116, -90]) +
    tsvgBadge(1, 318, 130) + tsvgBadge(2, 294, 170) + tsvgBadge(3, 214, 60),
    [[1, "舒服的高度就好"], [2, "腳輕輕放下，不跺地"], [3, "上身挺直，不後仰"]], "紅色＝活動：髖部前側"),

  R4: () => tsvgCard("交替出拳：雙腳與肩同寬、膝微彎，雙手在下巴前，輪流往前出拳，手肘不鎖死",
    tsvgGround() + tsvgTitle(14, "一手出拳") +
    tsvgFigure({ head: [66, 42], neck: [64, 62], hip: [62, 114], leg: [[72, 150], [66, 187], [86, 188]], farLeg: [[80, 150], [80, 187], [100, 188]], arm: [[94, 72], [124, 66]], farArm: [[78, 90], [94, 72]] }) +
    tsvgSep() + tsvgTitle(184, "收回，換手") +
    tsvgFigure(tsvgRight({ head: [66, 42], neck: [64, 62], hip: [62, 114], leg: [[72, 150], [66, 187], [86, 188]], farLeg: [[80, 150], [80, 187], [100, 188]], arm: [[70, 92], [90, 76]], farArm: [[94, 70], [124, 62]], target: [[[64, 74], [63, 102]]] })) +
    tsvgArrow("M 302 62 L 316 62", [320, 62, 0]) +
    tsvgBadge(1, 288, 44) + tsvgBadge(2, 272, 100) + tsvgBadge(3, 264, 152),
    [[1, "手肘不鎖死"], [2, "收回下巴前再換手"], [3, "膝蓋微彎站穩"]], "紅色＝活動：軀幹、肩膀"),

  R5: () => tsvgCard("坐姿踏步出拳：坐在椅子前半、背挺直，抬起一腳同時對側手往前出拳，放下再換邊",
    tsvgGround() + tsvgTitle(14, "抬腳＋對側手出拳") + tsvgChair(16) +
    tsvgFigure({ head: [52, 74], neck: [50, 94], hip: [46, 142], leg: [[86, 126], [88, 162], [106, 164]], farLeg: [[88, 144], [90, 187], [110, 188]], arm: [[56, 122], [74, 106]], farArm: [[82, 100], [112, 94]] }) +
    tsvgSep() + tsvgTitle(184, "放下，換邊") + tsvgChair(186) +
    tsvgFigure(tsvgRight({ head: [52, 74], neck: [50, 94], hip: [46, 142], leg: [[88, 144], [88, 187], [108, 188]], farLeg: [[86, 126], [90, 162], [108, 164]], arm: [[82, 102], [112, 98]], farArm: [[62, 120], [76, 104]], target: [[[49, 104], [47, 132]]] })) +
    tsvgArrow("M 290 98 L 306 98", [310, 98, 0]) + tsvgArrow("M 290 152 L 290 134", [290, 130, -90]) +
    tsvgBadge(1, 194, 88) + tsvgBadge(2, 308, 146) + tsvgBadge(3, 316, 78),
    [[1, "背挺直，不靠椅背"], [2, "腳輕輕抬、輕輕放"], [3, "對側手一起出拳"]], "紅色＝活動：核心、髖部前側"),

  R6: () => tsvgCard("抬膝胯下擊掌：抬起一邊膝蓋，雙手在大腿下方拍一下，腳放下踩穩、雙手打開，再換邊，不跳",
    tsvgGround() + tsvgTitle(14, "站直，雙手打開") +
    tsvgFigure({ head: [74, 42], neck: [72, 62], hip: [68, 114], leg: [[72, 151], [70, 187], [90, 188]], farLeg: [[68, 151], [64, 187], [84, 188]], arm: [[92, 84], [118, 74]], farArm: [[96, 76], [120, 60]] }) +
    tsvgSep() + tsvgTitle(184, "大腿下方拍手") +
    tsvgFigure(tsvgRight({ head: [78, 44], neck: [75, 63], hip: [68, 114], leg: [[107, 110], [104, 147], [121, 151]], farLeg: [[68, 151], [64, 187], [84, 188]], arm: [[74, 98], [90, 130]], farArm: [[96, 94], [94, 128]], target: [[[72, 114], [102, 110]]] })) +
    tsvgArrow("M 300 146 L 300 124", [300, 120, -90]) +
    tsvgBadge(1, 242, 142) + tsvgBadge(2, 222, 84) + tsvgBadge(3, 272, 174),
    [[1, "在大腿下方拍一下"], [2, "背打直，不彎腰去拍"], [3, "放下踩穩再換邊，不用跳"]], "紅色＝活動：髖部前側、核心"),

  R7: () => tsvgCard("坐姿交替踏步：坐在椅子前半、背挺直，雙手放大腿旁，左右腳輪流抬起、輕輕放下",
    tsvgGround() + tsvgTitle(14, "抬起一腳") + tsvgChair(16) +
    tsvgFigure({ head: [52, 74], neck: [50, 94], hip: [46, 142], leg: [[86, 126], [88, 162], [106, 164]], farLeg: [[88, 144], [90, 187], [110, 188]], arm: [[46, 120], [60, 138]] }) +
    tsvgSep() + tsvgTitle(184, "輕輕放下，換邊") + tsvgChair(186) +
    tsvgFigure(tsvgRight({ head: [52, 74], neck: [50, 94], hip: [46, 142], leg: [[88, 144], [88, 187], [108, 188]], farLeg: [[86, 126], [90, 162], [108, 164]], arm: [[46, 120], [60, 138]], target: [[[50, 142], [82, 143]]] })) +
    tsvgArrow("M 290 152 L 290 134", [290, 130, -90]) +
    tsvgBadge(1, 194, 88) + tsvgBadge(2, 308, 146) + tsvgBadge(3, 250, 116),
    [[1, "背挺直，不往後倒"], [2, "輕輕抬、輕輕放"], [3, "手放大腿旁"]], "紅色＝活動：髖部前側"),

  S1: () => tsvgCard("小腿伸展：雙手扶牆，前後腳站開，後腳伸直、腳跟踩地，身體慢慢往前，停 30 秒換邊",
    tsvgGround() + tsvgTitle(14, "起始：前後站開") + tsvgWall(158) +
    tsvgFigure({ head: [90, 44], neck: [86, 64], hip: [70, 116], leg: [[54, 150], [36, 187], [56, 188]], farLeg: [[92, 148], [94, 187], [114, 188]], arm: [[118, 82], [149, 80]] }) +
    tsvgSep() + tsvgTitle(184, "往前移，停 30 秒") + tsvgWall(328) +
    tsvgFigure(tsvgRight({ head: [114, 54], neck: [107, 73], hip: [83, 122], leg: [[61, 153], [36, 187], [56, 188]], farLeg: [[114, 146], [94, 187], [114, 188]], arm: [[122, 100], [149, 84]], target: [[[59, 156], [40, 182]]] })) +
    tsvgArrow("M 222 92 L 242 92", [246, 92, 0]) +
    tsvgBadge(1, 192, 172) + tsvgBadge(2, 212, 138) + tsvgBadge(3, 304, 160),
    [[1, "後腳跟踩地，腳尖朝前"], [2, "後腳膝蓋伸直"], [3, "前膝彎曲，不拉到痛"]], "紅色＝伸展：小腿"),

  S2: () => tsvgCard("大腿後側伸展：坐在椅子前緣，一腳伸直腳跟著地，背打直從髖往前傾，停 30 秒換邊",
    tsvgGround() + tsvgTitle(14, "坐前緣，一腳伸直") + tsvgChair(16) +
    tsvgFigure({ head: [54, 74], neck: [52, 94], hip: [50, 142], leg: [[90, 162], [128, 183], [135, 167]], farLeg: [[86, 144], [82, 187], [102, 188]], arm: [[62, 120], [80, 142]] }) +
    tsvgSep() + tsvgTitle(184, "從髖往前傾") + tsvgChair(186) +
    tsvgFigure(tsvgRight({ head: [100, 88], neck: [84, 102], hip: [50, 142], leg: [[90, 162], [128, 183], [135, 167]], farLeg: [[86, 144], [82, 187], [102, 188]], arm: [[94, 130], [108, 158]], target: [[[54, 146], [86, 162]]] })) +
    `<line class="tguide" x1="208" y1="128" x2="250" y2="82"/>` +
    tsvgArrow("M 238 72 Q 256 66 272 70", [276, 72, 20]) +
    tsvgBadge(1, 222, 100) + tsvgBadge(2, 322, 158) + tsvgBadge(3, 254, 176),
    [[1, "背打直，從髖往前傾"], [2, "腳跟著地，膝蓋不鎖死"], [3, "有輕輕拉的感覺就停"]], "紅色＝伸展：大腿後側"),

  S3: () => tsvgCard("髖前側伸展：一膝跪在軟墊上，另一腳踩在前面，後腿側臀部夾緊，身體直直往前移，停 30 秒換邊",
    tsvgMat(8, 162) + tsvgTitle(14, "起始：單膝跪") +
    tsvgFigure({ head: [66, 58], neck: [64, 78], hip: [62, 130], leg: [[60, 178], [30, 180], [20, 182]], farLeg: [[102, 134], [104, 181], [124, 182]], arm: [[80, 106], [98, 130]] }) +
    tsvgSep() + tsvgMat(178, 332) + tsvgTitle(184, "直直往前移") +
    tsvgFigure(tsvgRight({ head: [86, 62], neck: [84, 82], hip: [82, 134], leg: [[60, 178], [30, 180], [20, 182]], farLeg: [[122, 142], [104, 181], [124, 182]], arm: [[100, 110], [118, 136]], target: [[[81, 138], [63, 173]]] })) +
    tsvgArrow("M 212 108 L 230 108", [234, 108, 0]) +
    tsvgBadge(1, 222, 146) + tsvgBadge(2, 226, 72) + tsvgBadge(3, 308, 162),
    [[1, "後腿那側臀部夾緊"], [2, "上身直立，腰不後拱"], [3, "前膝對準腳尖"]], "紅色＝伸展：髖前側、大腿前側"),

  S5: () => tsvgCard("貓牛式：四足跪姿，吸氣胸口往前、背輕輕下沉，吐氣背往上拱、頭自然垂下，慢慢來回",
    tsvgMat(8, 162) + tsvgTitle(14, "吸氣：胸口往前") +
    tsvgFigure({ head: [130, 108], neck: [110, 128], spine: [[98, 134], [85, 137], [72, 135]], hip: [60, 130], leg: [[60, 179], [30, 180], [22, 182]], farLeg: [[65, 179], [36, 180], [28, 182]], arm: [[111, 155], [110, 180]], farArm: [[117, 155], [117, 180]] }) +
    tsvgSep() + tsvgMat(178, 332) + tsvgTitle(184, "吐氣：背往上拱") +
    tsvgFigure(tsvgRight({ head: [128, 140], neck: [110, 126], spine: [[98, 112], [84, 107], [70, 113]], hip: [60, 130], leg: [[60, 179], [30, 180], [22, 182]], farLeg: [[65, 179], [36, 180], [28, 182]], arm: [[111, 155], [110, 180]], farArm: [[117, 155], [117, 180]], target: [[[106, 121], [97, 111], [84, 106], [71, 112]]] })) +
    tsvgArrow("M 254 90 L 254 76", [254, 72, -90]) +
    tsvgBadge(1, 290, 96) + tsvgBadge(2, 318, 138) + tsvgBadge(3, 256, 160),
    [[1, "從上背開始拱"], [2, "頭自然垂下，不用力仰頭"], [3, "跟著呼吸慢慢來回"]], "紅色＝活動：上背、腰背"),

  S4: () => tsvgCard("胸肩伸展：站直，雙手在背後交握，肩胛往後往下，手臂慢慢往後延伸，胸口打開",
    tsvgGround() + tsvgTitle(14, "雙手在背後交握") +
    tsvgFigure({ head: [90, 42], neck: [86, 62], hip: [84, 114], leg: [[87, 151], [86, 187], [106, 188]], farLeg: [[91, 151], [91, 187], [111, 188]], arm: [[70, 90], [70, 116]] }) +
    tsvgSep() + tsvgTitle(184, "手往後，胸口打開") +
    tsvgFigure(tsvgRight({ head: [90, 41], neck: [87, 61], hip: [84, 114], leg: [[87, 151], [86, 187], [106, 188]], farLeg: [[91, 151], [91, 187], [111, 188]], arm: [[62, 82], [40, 102]], target: [[[95, 68], [93, 90]]] })) +
    tsvgArrow("M 220 122 Q 206 120 200 110", [198, 106, -115]) +
    tsvgBadge(1, 214, 74) + tsvgBadge(2, 288, 78) + tsvgBadge(3, 284, 116),
    [[1, "肩胛往後往下，不聳肩"], [2, "胸口打開，慢慢呼吸"], [3, "腰不往後拱"]], "紅色＝伸展：胸口、肩膀前側"),

  // ===== 菜單的概念圖 =====
  chain: () => {
    const STAGE = ["var(--ok)", "var(--brass)", "var(--accent)", "var(--pop)"];
    const legL = [[140, 134], [128, 172], [122, 208], [108, 210]];
    const legR = [[160, 134], [176, 170], [186, 204], [200, 211]];
    const armL = [[126, 68], [114, 98], [138, 110]];
    const armR = [[174, 68], [206, 82], [234, 90]];
    const legend = ["腳踩地推", "髖先轉", "胸跟著轉", "手臂最後甩出"];
    const shift = TSVG_COMPACT ? -14 : 0; // 小圖把人往上移，腳才不會被裁掉
    return tsvgWrap("Drive 動力鏈：力量由下往上傳，先腳踩地推，再髖轉、胸轉，手臂最後甩出",
      tsvgTitle(14, "Drive 動力鏈：力量由下往上傳") +
      `<g transform="translate(0 ${shift})">` +
      `<line class="tground" x1="40" y1="214" x2="300" y2="214"/>` +
      tsvgLimbLayers([[legL, STAGE[0], 10, ".7"], [legR, STAGE[0], 10, ".7"]]) +
      `<polygon points="124,62 176,62 166,124 134,124" fill="var(--card-bg)"/><polygon points="124,62 176,62 166,124 134,124" fill="${STAGE[2]}" opacity=".45"/>` +
      `<polygon points="124,62 176,62 166,124 134,124" fill="none" stroke="var(--text)" stroke-width="3.5" stroke-linejoin="round"/>` +
      `<rect x="130" y="118" width="40" height="22" rx="9" fill="${STAGE[1]}" stroke="var(--text)" stroke-width="3.5"/>` +
      tsvgLimbLayers([[armL, "var(--text-dim)", 8, ".45"], [armR, STAGE[3], 8, ".85"]]) +
      `<rect x="232" y="66" width="22" height="30" rx="10" fill="none" stroke="var(--text)" stroke-width="3" transform="rotate(20 243 81)"/>` +
      tsvgJoints([legL[1], legL[2], legR[1], legR[2], armL[1], armR[1]]) +
      `<circle class="thead" cx="150" cy="38" r="13"/>` +
      tsvgArrow("M 206 198 C 196 172, 184 150, 174 132 S 176 92, 222 78", [226, 76, -25]) +
      `<path d="M 116 132 Q 150 150 184 132" fill="none" stroke="var(--brass)" stroke-width="2.5"/>` +
      `<polygon points="0,0 -9,-5 -9,5" fill="var(--brass)" transform="translate(186 131) rotate(-30)"/>` +
      tsvgBadge(1, 220, 196) + tsvgBadge(2, 108, 132) + tsvgBadge(3, 150, 94) + tsvgBadge(4, 254, 112) +
      tsvgNote(212, 166, "後腳跟可以轉起來") + `</g>` +
      (TSVG_COMPACT ? "" : legend.map((t, k) => {
        const x = k % 2 ? 178 : 14, y = 236 + Math.floor(k / 2) * 22;
        return `<rect x="${x}" y="${y - 10}" width="12" height="12" rx="3" fill="${STAGE[k]}"/>` + tsvgBadge(k + 1, x + 26, y - 4) +
          `<text class="tlabel" x="${x + 40}" y="${y}">${t}</text>`;
      }).join("")), 3);
  },
};
TRAINING_SVG.B2_ALT = () => TRAINING_SVG.B2(true);

// 取得某個動作或概念的圖解；還沒畫的回傳 null（畫面顯示「圖解待補」）
function trainingSvg(key, opts = {}) {
  const fn = TRAINING_SVG[key];
  if (!fn) return null;
  TSVG_COMPACT = !!opts.compact;
  try { return fn(); } finally { TSVG_COMPACT = false; }
}

// ====== 動態版 ======
// 圖是「左＝起始、右＝做到底」兩格（tsvgSep 分隔）。動態版疊成一格，用 SMIL 逐元素變形，配對靠兩格的元素順序一樣；
// 配不起來退回淡入淡出，單格的圖沒有動態版（回傳 null）。放大與時間軸在 training.js。
const TSVG_ANIM_DX = 170;   // 右格相對左格的水平位移（tsvgTitle／tsvgChair 等都是 14→184、20→190）
const TSVG_ANIM_DUR = 6;    // 一個循環秒數
const TSVG_ANIM_KT = "0;.15;.45;.65;.95;1"; // 起始停 → 移動 → 到底停 → 回來 → 停
const TSVG_ANIM_NO_GROUND = ["E1", "E3"]; // 從上往下看、特寫：沒有地面線
const TSVG_ANIM_NUM_ATTRS = /^(points|cx|cy|x1|y1|x2|y2|d|x|y|width|height|rx|ry|stroke-width|opacity|r)$/;

function tsvgAnimAttrs(str) {
  const out = []; const re = /([\w-]+)="([^"]*)"/g; let m;
  while ((m = re.exec(str))) out.push([m[1], m[2]]);
  return out;
}
// 把右格的座標平移到左格的座標系（只動 x）
function tsvgShiftAttr(name, val, dx) {
  const fx = n => String(Math.round((parseFloat(n) - dx) * 100) / 100);
  if (/^(cx|x1|x2|x)$/.test(name)) return fx(val);
  if (name === "points" || name === "d") { let i = 0; return val.replace(/-?\d+(?:\.\d+)?/g, n => (i++ % 2 === 0 ? fx(n) : n)); }
  if (name === "transform") {
    return val.replace(/rotate\(\s*(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s*\)/, (m, a, x, y) => `rotate(${a} ${fx(x)} ${y})`)
      .replace(/translate\(\s*(-?[\d.]+)\s+(-?[\d.]+)\s*\)/, (m, x, y) => `translate(${fx(x)} ${y})`);
  }
  return val;
}
function tsvgNums(v) { return v.match(/-?\d+(?:\.\d+)?/g) || []; }
// via＝中途姿勢的值（依序）：直線內插會讓轉動的肢體縮成一點，所以中間多給幾個姿勢
function tsvgAnimateTag(attr, a, b, numeric, via = []) {
  const kt = TSVG_ANIM_KT, dur = `${TSVG_ANIM_DUR}s`;
  if (numeric && via.length) {
    const n = via.length + 1, step = (from, i) => Math.round((from + .3 * i / n) * 1000) / 1000;
    const times = [0, .15, ...via.map((_, i) => step(.15, i + 1)), .45, .65, ...via.map((_, i) => step(.65, i + 1)), .95, 1];
    return `<animate attributeName="${attr}" values="${[a, a, ...via, b, b, ...[...via].reverse(), a, a].join(";")}" keyTimes="${times.join(";")}" dur="${dur}" repeatCount="indefinite"/>`;
  }
  if (numeric) return `<animate attributeName="${attr}" values="${a};${a};${b};${b};${a};${a}" keyTimes="${kt}" dur="${dur}" repeatCount="indefinite"/>`;
  return `<animate attributeName="${attr}" calcMode="discrete" values="${a};${b};${b};${a};${a};${a}" keyTimes="${kt}" dur="${dur}" repeatCount="indefinite"/>`;
}
function tsvgFade(inner, from) { // from "in"＝到底才出現；"out"＝起始才有
  const v = from === "in" ? "0;0;1;1;0;0" : "1;1;0;0;1;1";
  return `<g><animate attributeName="opacity" values="${v}" keyTimes="${TSVG_ANIM_KT}" dur="${TSVG_ANIM_DUR}s" repeatCount="indefinite"/>${inner}</g>`;
}

// 把 compact 版的 body 拆成：{ p1: tokens, p2: tokens, over1: [html], over2: [html], focus: bool }；看不懂的結構回傳 null
function tsvgAnimSplit(body) {
  const re = /<g\b[^>]*>|<\/g>|<(polyline|circle|polygon|path|line|ellipse|rect)\b([^>]*)\/>/g;
  const p = { 1: [], 2: [] }, over = { 1: [], 2: [] };
  let panel = 1, sawSep = false, hasTarget = false, last = 0, m, depth = 0, grab = null, grabDepth = 0, grabHtml = "";
  while ((m = re.exec(body))) {
    if (body.slice(last, m.index).trim()) return null; // 有 token 以外的東西（文字等）
    last = re.lastIndex;
    const t = m[0];
    if (grab) { grabHtml += t; if (t.startsWith("<g")) depth++; else if (t === "</g>") { depth--; if (depth === grabDepth) { over[panel].push(grabHtml); grab = null; } } continue; }
    if (t.startsWith("<g")) {
      if (/class="(tdeco|ttarget)"/.test(t)) { if (t.includes("ttarget")) hasTarget = true; grab = true; grabDepth = depth; depth++; grabHtml = t; continue; }
      depth++; p[panel].push({ g: t }); continue;
    }
    if (t === "</g>") { depth--; p[panel].push({ g: t }); continue; }
    const cls = (/class="([^"]*)"/.exec(m[2]) || [])[1] || "";
    if (cls === "tsep") { panel = 2; sawSep = true; continue; }
    if (cls === "tground") continue;
    // 裝飾（引導線、箭頭、虛線的軌跡）：只在對應姿勢淡入淡出，不做配對變形
    if (cls === "tguide" || cls === "tarrow" || /stroke-dasharray/.test(m[2]) || (m[1] === "path" && /stroke="var\(--brass\)"/.test(m[2])) || (m[1] === "polygon" && /translate\(/.test(m[2]) && /var\(--brass\)/.test(m[2]))) { over[panel].push(t); continue; }
    p[panel].push({ tag: m[1], attrs: m[2], html: t });
  }
  if (body.slice(last).trim() || !sawSep || grab) return null;
  return { p1: p[1], p2: p[2], over1: over[1], over2: over[2], hasTarget };
}

// 單格的圖（只有一個姿勢）：在這裡補「另一個姿勢」（座標系跟原圖一樣、元素順序要一樣），動態版就在兩個姿勢之間變形。
// 函式在 compact 模式下執行（沒有標題、數字、說明）。
const TRAINING_SVG_POSE2 = {
  // 單腳站：先雙腳著地，再把一腳抬起
  A3: () => tsvgChairFront(222) + tsvgFront({
    head: [160, 42], sh: [[138, 64], [182, 64]], hp: [[146, 122], [174, 122]],
    legL: [[144, 156], [144, 187], [134, 189]], legR: [[176, 156], [178, 187], [188, 189]],
    armL: [[128, 94], [126, 118]], armR: [[204, 84], [222, 96]],
  }),
  // 雙球交叉換手：雙手交叉，球換到對面
  C1: () => tsvgFront({ ...POSE.ready(170, 30), armL: [[150, 112], [196, 118]], armR: [[190, 112], [144, 118]] }) + tsvgBall(196, 108) + tsvgBall(144, 108),
  // 雙球交替：換成左手球在上、右手球回到手上
  C2: () => tsvgFront({ ...POSE.ready(170, 30), armL: [[136, 112], [112, 118]], armR: [[204, 112], [228, 118]] }) + tsvgBall(112, 44) + tsvgBall(228, 110),
  // 牆壁反彈：球飛到牆上
  C3: () => `<rect x="60" y="30" width="220" height="8" fill="var(--input-bg)" stroke="var(--text-dim)" stroke-width="1.5"/>` +
    tsvgTop({ c: [170, 150], armL: [[134, 128], [142, 110]], armR: [[206, 128], [198, 110]] }) + tsvgBall(172, 50),
  // 隨機落球：被放開的球落到地上彈起
  C4: () => tsvgFront({ head: [170, 42], sh: [[148, 64], [192, 64]], hp: [[156, 122], [184, 122]], legL: [[154, 156], [152, 187], [142, 189]], legR: [[186, 156], [188, 187], [198, 189]], armL: [[118, 70], [92, 72]], armR: [[222, 70], [248, 72]] }) +
    tsvgBall(248, 80) + tsvgBall(92, 178),
  // 隨機目標：目標亮起，手伸去碰
  C5: () => [[96, 56], [244, 56], [96, 150], [244, 150]].map(([x, y], i) =>
    `<circle cx="${x}" cy="${y}" r="17" fill="${i === 2 ? "var(--brass)" : "none"}" stroke="var(--brass)" stroke-width="3"/>`).join("") +
    tsvgFront({ ...POSE.ready(170, 6), armL: [[130, 120], [108, 144]], armR: [[200, 102], [180, 110]] }),
  // 髖關節活動：腿往後擺
  E2: () => POSE_E2.swing(84, -1),
  // 足踝活動（特寫）：腳尖上抬
  E3: () => tsvgFoot(140, 112, -24),
  // 呼吸：吸氣肚子鼓起、手跟著抬高
  E6: () => tsvgMat(60, 300) + tsvgFigure({ head: [100, 166], face: "up", neck: [116, 170], hip: [178, 172], leg: [[206, 140], [220, 178], [236, 180]], arm: [[136, 144], [158, 150]] }),
};

// 圖本身是兩格、但動態版不是「左格變右格」的：動態版的起始姿勢另外給（跟 POSE2 同座標系）
const TRAINING_SVG_POSE1 = {
  E2: () => POSE_E2.swing(84, 1),
  E3: () => tsvgFoot(140, 112, 18),
};

// 起始與到底之間的中途姿勢（左格座標、元素順序要跟圖一樣）
const TRAINING_SVG_VIA = {
  E1: () => [.125, .25, .375, .5, .625, .75, .875].map(t => tsvgBed(6) + tsvgFigure(poseOpenBook(t))),
  // 低到高斜拉：雙手從胸前經過；直接內插時右前臂會縮成一點
  P3: () => [
    { hand: [70, 106], head: [81, 49], sh: [[59, 71], [102, 69]], hp: [[70, 125], [98, 125]], legL: [[60, 156], [57, 185], [48, 189]], armL: [[50, 98], [70, 106]], armR: [[98, 104], [70, 104]] },
    { hand: [104, 74], head: [84, 46], sh: [[62, 68], [106, 66]], hp: [[71, 123], [99, 123]], legL: [[62, 156], [57, 184], [50, 189]], armL: [[82, 90], [104, 76]], armR: [[122, 88], [104, 72]] },
  ].map(({ hand, ...f }) => `<polyline class="tband" points="52,189 ${hand.join(",")}"/>` + tsvgFront({ ...f, legR: [[108, 156], [112, 187], [122, 189]] })),
  // 踏步換腳：一次動一隻腳（後腳先踏到前面，前腳再退），直接內插會像兩腳同時離地在跳
  T4: () => [
    { head: [78, 46], neck: [76, 66], hip: [73, 117], leg: [[92, 150], [98, 187], [118, 188]], farLeg: [[80, 150], [70, 178], [88, 182]], arm: [[95, 90], [121, 98]], ball: [129, 112] },
    { head: [82, 48], neck: [78, 68], hip: [76, 118], leg: [[92, 150], [98, 187], [118, 188]], farLeg: [[98, 149], [100, 187], [120, 188]], arm: [[97, 94], [122, 110]], ball: [130, 124] },
    { head: [86, 55], neck: [80, 74], hip: [73, 123], leg: [[78, 156], [62, 176], [78, 182]], farLeg: [[101, 147], [100, 187], [120, 188]], arm: [[100, 102], [124, 124]], ball: [132, 136] },
  ].map(({ ball, ...f }) => tsvgFigure(f) + tsvgBall(...ball)),
  // 跪姿後抬腿：大腿沿弧線往後抬，直接內插腿會變短
  L3: () => [tsvgMat(8, 162) + tsvgFigure({ head: [128, 117], neck: [110, 130], hip: [64, 132], leg: [[32, 163], [12, 138], [4, 142]], farLeg: [[69, 179], [40, 180], [32, 182]], arm: [[111, 156], [110, 180]], farArm: [[117, 156], [117, 180]] })],
  // 交替抬膝：先放下踩穩，再抬另一腳
  T5: () => [tsvgFigure({ head: [74, 42], neck: [72, 62], hip: [68, 114], leg: [[70, 151], [68, 187], [88, 188]], farLeg: [[72, 151], [70, 187], [90, 188]], arm: [[84, 92], [100, 112]], farArm: [[88, 90], [106, 110]] }) + tsvgBall(106, 116)],
};

// 回傳 { svg, dur, label, mode: "morph"|"fade", hasTarget }；沒有動態版回傳 null
function trainingSvgAnim(key) {
  const fn = TRAINING_SVG[key];
  if (!fn) return null;
  TSVG_COMPACT = true;
  let full;
  try { full = fn(); } finally { TSVG_COMPACT = false; }
  const label = (/aria-label="([^"]*)"/.exec(full) || [])[1] || "";
  let body = full.slice(full.indexOf("</style>") + 8, full.lastIndexOf("</svg>"));
  let dx = TSVG_ANIM_DX, two = null;
  if (TRAINING_SVG_POSE2[key]) { // 單格的圖：兩個姿勢在同一個座標系
    dx = 0;
    TSVG_COMPACT = true;
    try { two = TRAINING_SVG_POSE2[key](); if (TRAINING_SVG_POSE1[key]) body = TRAINING_SVG_POSE1[key](); } finally { TSVG_COMPACT = false; }
  }
  const sp = tsvgAnimSplit(two ? `${body}<line class="tsep" x1="0" y1="0" x2="0" y2="0"/>${two}` : body);
  if (!sp) return null;
  const same = sp.p1.length === sp.p2.length && sp.p1.every((a, i) => { const b = sp.p2[i]; return a.g ? a.g === b.g : (!b.g && a.tag === b.tag); });
  const sepTag = `<line class="tsep" x1="0" y1="0" x2="0" y2="0"/>`;
  const via = (TRAINING_SVG_VIA[key] ? TRAINING_SVG_VIA[key]() : []).map(v => tsvgAnimSplit(v + sepTag + v).p1);
  let art, mode;
  if (same) {
    mode = "morph";
    art = sp.p1.map((a, i) => {
      if (a.g) return a.g;
      const b = sp.p2[i], A = tsvgAnimAttrs(a.attrs), B = new Map(tsvgAnimAttrs(b.attrs));
      const anims = A.map(([name, va]) => {
        if (!B.has(name)) return "";
        const vb = tsvgShiftAttr(name, B.get(name), dx);
        if (vb === va) return "";
        const na = tsvgNums(va), nb = tsvgNums(vb);
        if (name === "transform") {
          const r1 = /^rotate\(\s*(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s*\)$/.exec(va), r2 = /^rotate\(\s*(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s*\)$/.exec(vb);
          if (!r1 || !r2) return tsvgAnimateTag(name, va, vb, false);
          const ka = `${r1[1]} ${r1[2]} ${r1[3]}`, kb = `${r2[1]} ${r2[2]} ${r2[3]}`;
          return `<animateTransform attributeName="transform" type="rotate" values="${ka};${ka};${kb};${kb};${ka};${ka}" keyTimes="${TSVG_ANIM_KT}" dur="${TSVG_ANIM_DUR}s" repeatCount="indefinite"/>`;
        }
        const numeric = TSVG_ANIM_NUM_ATTRS.test(name) && na.length === nb.length && na.length > 0 && va.replace(/-?\d+(?:\.\d+)?/g, "").trim() === vb.replace(/-?\d+(?:\.\d+)?/g, "").trim();
        return tsvgAnimateTag(name, va, vb, numeric, via.map(v => new Map(tsvgAnimAttrs(v[i].attrs)).get(name)));
      }).join("");
      return anims ? `<${a.tag} ${a.attrs.trim()}>${anims}</${a.tag}>` : a.html;
    }).join("");
  } else {
    mode = "fade";
    art = tsvgFade(sp.p1.map(x => x.g || x.html).join(""), "out") + tsvgFade(`<g transform="translate(${-dx} 0)">${sp.p2.map(x => x.g || x.html).join("")}</g>`, "in");
  }
  const over = (sp.over1.length ? tsvgFade(sp.over1.join(""), "out") : "") +
    (sp.over2.length ? tsvgFade(`<g class="tr-anim-focus" transform="translate(${-dx} 0)">${sp.over2.join("")}</g>`, "in") : "");
  const svg = `<svg class="train-svg tr-anim-svg" viewBox="${dx ? "-6 0 182 200" : "0 0 340 200"}" role="img" aria-label="${label}（動態）" xmlns="http://www.w3.org/2000/svg"><style>${TSVG_STYLE}</style>` +
    (TSVG_ANIM_NO_GROUND.includes(key) ? "" : tsvgGround(dx ? -6 : 8, dx ? 176 : 332)) + art + over + `</svg>`;
  return { svg, dur: TSVG_ANIM_DUR, label, mode, hasTarget: sp.hasTarget };
}
