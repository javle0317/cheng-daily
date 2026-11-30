// ====== 訓練：原創動作圖解（SVG）======
// 自己畫的人形，不引用任何外部圖片。顏色全部吃 style.css 的主題變數，日夜模式都看得清楚。
// 畫法約定（每張都一樣，看久了就會讀）：
//   - 腿＝藍、手臂＝金、軀幹與頭＝中性色，全部有深色外框，關節有圓點 → 一眼分得出每一段肢體
//   - 遠側（另一邊）的手腳是淡色，畫在後面
//   - 紅色＝這個動作主要用力的部位
//   - 金色圓圈數字＝姿勢重點，對應圖下方的說明；金色虛線＝對齊參考線
// 用 trainingSvg(key) 取得 SVG 字串；還沒畫的回傳 null。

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
`;

const TSVG_COLOR = { leg: "var(--accent)", arm: "var(--brass)", torso: "var(--text-dim)" };

function tsvgPts(pts) { return pts.map(p => `${p[0]},${p[1]}`).join(" "); }
function tsvgPoly(pts, cls, w, color, extra = "") {
  return `<polyline class="${cls}" points="${tsvgPts(pts)}" stroke-width="${w}"${color ? ` stroke="${color}"` : ""}${extra}/>`;
}

// 側面人形。f = { head, face(1 右／-1 左), neck, hip, leg:[膝,踝,腳尖], farLeg, arm:[肘,手], farArm, target:[[a,b],...] }
// 先畫遠側、再畫近側所有外框、再畫近側所有內色（同色一組加透明度，關節處不會疊色）、最後關節點與頭。
function tsvgFigure(f) {
  const leg = f.leg && [f.hip, ...f.leg], arm = f.arm && [f.neck, ...f.arm];
  const farLeg = f.farLeg && [f.hip, ...f.farLeg], farArm = f.farArm && [f.neck, ...f.farArm];
  const torso = [f.neck, f.hip];
  let s = "";
  [[farLeg, "leg"], [farArm, "arm"]].forEach(([pts, k]) => {
    if (!pts) return;
    s += tsvgPoly(pts, "to-far", 12);
    s += tsvgPoly(pts, "ti", 7, "var(--card-bg)") + `<g opacity=".28">${tsvgPoly(pts, "ti", 7, TSVG_COLOR[k])}</g>`;
  });
  s += tsvgPoly(torso, "to", 26);
  if (leg) s += tsvgPoly(leg, "to", 15);
  if (arm) s += tsvgPoly(arm, "to", 14);
  // 內色先鋪一層卡片底色，半透明的肢體色才不會被下面的深色外框染黑
  s += tsvgPoly(torso, "ti", 20, "var(--card-bg)");
  if (leg) s += tsvgPoly(leg, "ti", 9, "var(--card-bg)");
  if (arm) s += tsvgPoly(arm, "ti", 8, "var(--card-bg)");
  s += `<g opacity=".55">${tsvgPoly(torso, "ti", 20, TSVG_COLOR.torso)}</g>`;
  if (leg) s += `<g opacity=".55">${tsvgPoly(leg, "ti", 9, TSVG_COLOR.leg)}</g>`;
  if (arm) s += `<g opacity=".75">${tsvgPoly(arm, "ti", 8, TSVG_COLOR.arm)}</g>`;
  (f.target || []).forEach(seg => { s += tsvgPoly(seg, "ti", 9, "var(--pop)", ' opacity=".9"'); });
  [f.hip, leg && leg[1], leg && leg[2], arm && arm[1]].filter(Boolean).forEach(p => { s += `<circle class="tj" cx="${p[0]}" cy="${p[1]}" r="3.2"/>`; });
  s += `<circle class="thead" cx="${f.head[0]}" cy="${f.head[1]}" r="12"/>`;
  // 臉朝的方向：一個小鼻尖，看得出人面向哪邊
  const d = f.face || 1;
  s += `<path d="M ${f.head[0] + 11 * d} ${f.head[1] - 3} L ${f.head[0] + 16 * d} ${f.head[1] + 1} L ${f.head[0] + 11 * d} ${f.head[1] + 4}" fill="var(--text)"/>`;
  return s;
}

function tsvgArrow(d, head) {
  const [x, y, deg] = head; // 尖端座標與角度
  return `<path class="tarrow" d="${d}"/><polygon points="0,0 -10,-5.5 -10,5.5" fill="var(--brass)" transform="translate(${x} ${y}) rotate(${deg})"/>`;
}

function tsvgBadge(n, x, y) {
  return `<circle class="tbadge" cx="${x}" cy="${y}" r="9"/><text class="tbadge-n" x="${x}" y="${y + 4}" text-anchor="middle">${n}</text>`;
}

// 圖下方的重點說明：第一列是紅色圖例，之後 items = [[編號, 文字], ...] 兩欄排列
function tsvgLegend(y0, items, targetText) {
  let s = `<rect x="14" y="${y0 - 9}" width="16" height="9" rx="2" fill="var(--pop)" opacity=".9"/><text class="tlabel-dim" x="36" y="${y0}">${targetText}</text>`;
  items.forEach(([n, text], i) => {
    const x = i % 2 ? 178 : 14, y = y0 + 22 + Math.floor(i / 2) * 22;
    s += tsvgBadge(n, x + 9, y - 4) + `<text class="tlabel" x="${x + 24}" y="${y}">${text}</text>`;
  });
  return s;
}

function tsvgWrap(viewBox, label, body) {
  return `<svg class="train-svg" viewBox="${viewBox}" role="img" aria-label="${label}" xmlns="http://www.w3.org/2000/svg"><style>${TSVG_STYLE}</style>${body}</svg>`;
}

function tsvgChair(x0) {
  return [[x0, 148, x0 + 38, 148], [x0, 148, x0, 96], [x0 + 2, 148, x0 + 2, 189], [x0 + 36, 148, x0 + 36, 189]]
    .map(([a, b, c, d]) => `<line class="tp" x1="${a}" y1="${b}" x2="${c}" y2="${d}"/>`).join("");
}

const TRAINING_SVG = {
  // A1 椅子深蹲：站姿 → 臀部往後下降、輕碰椅面
  A1: () => tsvgWrap("0 0 340 268", "椅子深蹲：臀部往後找椅子，膝蓋對準腳尖，整個腳掌踩穩，慢慢下降 3 秒輕碰椅面再站起",
    `<line class="tground" x1="8" y1="190" x2="332" y2="190"/>` +
    `<text class="ttitle" x="14" y="18">起始：站在椅子前</text>` +
    tsvgChair(20) +
    tsvgFigure({
      head: [82, 40], neck: [80, 60], hip: [78, 112],
      leg: [[81, 151], [80, 187], [101, 188]], farLeg: [[85, 151], [86, 187], [105, 188]],
      arm: [[102, 64], [124, 64]],
    }) +
    `<line class="tsep" x1="170" y1="28" x2="170" y2="196"/>` +
    `<text class="ttitle" x="184" y="18">下去：輕碰椅面就起來</text>` +
    tsvgChair(190) +
    tsvgFigure({
      head: [256, 84], neck: [250, 101], hip: [227, 141],
      leg: [[266, 152], [251, 187], [272, 188]], farLeg: [[262, 149], [246, 187], [267, 188]],
      arm: [[273, 104], [297, 104]],
      target: [[[229, 141], [263, 151]]],
    }) +
    `<line class="tguide" x1="266" y1="140" x2="272" y2="198"/>` +
    tsvgArrow("M 214 96 Q 196 118 207 136", [207, 136, 70]) +
    tsvgBadge(1, 202, 160) + tsvgBadge(2, 286, 150) + tsvgBadge(3, 300, 180) + tsvgBadge(4, 222, 78) +
    tsvgLegend(212, [[1, "臀部往後找椅子"], [2, "膝蓋對準腳尖"], [3, "整個腳掌踩穩"], [4, "下降 3 秒，輕碰就起"]], "紅色＝主要用力：大腿前側、臀部")),

  // B4 彈力帶划船：面向固定點，手臂伸直 → 手肘往後拉到身體兩側、肩膀下沉
  B4: () => tsvgWrap("0 0 340 268", "彈力帶划船：手肘往後拉到身體兩側，肩膀下沉不聳肩，膝蓋微彎站穩，回程慢慢放",
    `<line class="tground" x1="8" y1="190" x2="332" y2="190"/>` +
    `<text class="ttitle" x="30" y="18">起始：手臂伸直</text>` +
    `<line class="tp" x1="16" y1="30" x2="16" y2="190"/><circle cx="18" cy="92" r="4.5" fill="var(--text-dim)"/>` +
    `<polyline class="tband" points="18,92 62,84"/>` +
    tsvgFigure({
      head: [104, 42], face: -1, neck: [110, 62], hip: [113, 113],
      leg: [[107, 151], [112, 187], [92, 188]], farLeg: [[117, 151], [121, 187], [101, 188]],
      arm: [[86, 73], [62, 84]],
    }) +
    `<line class="tsep" x1="170" y1="28" x2="170" y2="196"/>` +
    `<text class="ttitle" x="196" y="18">拉回：手肘往後</text>` +
    `<line class="tp" x1="186" y1="30" x2="186" y2="190"/><circle cx="188" cy="92" r="4.5" fill="var(--text-dim)"/>` +
    `<polyline class="tband" points="188,92 276,90"/>` +
    tsvgFigure({
      head: [274, 42], face: -1, neck: [280, 62], hip: [283, 113],
      leg: [[277, 151], [282, 187], [262, 188]], farLeg: [[287, 151], [291, 187], [271, 188]],
      arm: [[302, 89], [276, 90]],
      target: [[[284, 66], [285, 90]]],
    }) +
    tsvgArrow("M 308 104 L 326 104", [329, 104, 0]) +
    tsvgArrow("M 300 32 L 300 46", [300, 50, 90]) +
    tsvgBadge(1, 318, 86) + tsvgBadge(2, 314, 38) + tsvgBadge(3, 300, 150) + tsvgBadge(4, 232, 78) +
    tsvgLegend(212, [[1, "手肘往後拉到身體兩側"], [2, "肩膀下沉，不聳肩"], [3, "膝蓋微彎站穩"], [4, "回程慢慢放"]], "紅色＝主要用力：上背（兩片肩胛中間）")),

  // B 菜單的概念圖：Drive 動力鏈（正面），力量由下往上：腳 → 髖 → 胸 → 手
  chain: () => {
    const STAGE = ["var(--ok)", "var(--brass)", "var(--accent)", "var(--pop)"];
    const seg = (pts, c, w, o) => tsvgPoly(pts, "to", w + 6) + tsvgPoly(pts, "ti", w, "var(--card-bg)") + `<g opacity="${o}">${tsvgPoly(pts, "ti", w, c)}</g>`;
    const legL = [[140, 134], [128, 172], [122, 208], [108, 210]];
    const legR = [[160, 134], [176, 170], [186, 204], [200, 211]];
    const armL = [[126, 68], [114, 98], [138, 110]];
    const armR = [[174, 68], [206, 82], [234, 90]];
    const legend = ["腳踩地推", "髖先轉", "胸跟著轉", "手臂最後甩出"];
    return tsvgWrap("0 0 340 268", "Drive 動力鏈：力量由下往上傳，先腳踩地推，再髖轉、胸轉，手臂最後甩出",
      `<text class="ttitle" x="14" y="18">Drive 動力鏈：力量由下往上傳</text>` +
      `<line class="tground" x1="40" y1="214" x2="300" y2="214"/>` +
      seg(legL, STAGE[0], 10, ".7") + seg(legR, STAGE[0], 10, ".7") +
      `<polygon points="124,62 176,62 166,124 134,124" fill="${STAGE[2]}" opacity=".45"/>` +
      `<polygon points="124,62 176,62 166,124 134,124" fill="none" stroke="var(--text)" stroke-width="3.5" stroke-linejoin="round"/>` +
      `<rect x="130" y="118" width="40" height="22" rx="9" fill="${STAGE[1]}" stroke="var(--text)" stroke-width="3.5"/>` +
      seg(armL, "var(--text-dim)", 8, ".45") + seg(armR, STAGE[3], 8, ".85") +
      `<rect x="232" y="66" width="22" height="30" rx="10" fill="none" stroke="var(--text)" stroke-width="3" transform="rotate(20 243 81)"/>` +
      [legL[1], legL[2], legR[1], legR[2], armL[1], armR[1]].map(p => `<circle class="tj" cx="${p[0]}" cy="${p[1]}" r="3.2"/>`).join("") +
      `<circle class="thead" cx="150" cy="38" r="13"/>` +
      tsvgArrow("M 206 198 C 196 172, 184 150, 174 132 S 176 92, 222 78", [226, 76, -25]) +
      `<path d="M 116 132 Q 150 150 184 132" fill="none" stroke="var(--brass)" stroke-width="2.5"/>` +
      `<polygon points="0,0 -9,-5 -9,5" fill="var(--brass)" transform="translate(186 131) rotate(-30)"/>` +
      tsvgBadge(1, 220, 196) + tsvgBadge(2, 108, 132) + tsvgBadge(3, 150, 94) + tsvgBadge(4, 254, 112) +
      `<text class="tlabel-dim" x="212" y="166">後腳跟可以轉起來</text>` +
      legend.map((t, k) => {
        const x = k % 2 ? 178 : 14, y = 236 + Math.floor(k / 2) * 22;
        return `<rect x="${x}" y="${y - 10}" width="12" height="12" rx="3" fill="${STAGE[k]}"/>` + tsvgBadge(k + 1, x + 26, y - 4) +
          `<text class="tlabel" x="${x + 40}" y="${y}">${t}</text>`;
      }).join(""));
  },
};

// 取得某個動作或概念的圖解；還沒畫的回傳 null（畫面顯示「圖解待補」）
function trainingSvg(key) {
  const fn = TRAINING_SVG[key];
  return fn ? fn() : null;
}
