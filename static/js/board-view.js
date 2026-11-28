// Vẽ bàn cờ bằng SVG
import { LETTERS, fromGtp } from "./go.js";

const STARS = { 19: [3, 9, 15], 13: [3, 6, 9], 9: [2, 4, 6] };
const BROWN = "#5a4520";
const AI_BLUE = "#0047c2";

// opts.numbers: "off" | "last10" | "all"; opts.ownership: true/false
export function drawBoard(svg, game, t, opts = {}) {
  const { numbers = "off", ownership = false } = opts;
  const { n, pos, nums, moves, res } = game;
  const o = 34, W = 600 - 2 * o, c = W / (n - 1), P = x => o + x * c;
  let s = `<rect width="600" height="600" fill="#d9b36c"/>`;

  for (let i = 0; i < n; i++)
    s += `<path d="M${P(i)} ${o}V${o + W}M${o} ${P(i)}H${o + W}" stroke="${BROWN}" stroke-width="1"/>`;
  const stars = STARS[n] || [];
  for (const a of stars) for (const b of stars)
    s += `<circle cx="${P(a)}" cy="${P(b)}" r="3.5" fill="${BROWN}"/>`;

  // toạ độ: chữ cái (trên/dưới), số (trái/phải)
  const label = (x, y, txt) => `<text x="${x}" y="${y}" text-anchor="middle" dominant-baseline="central" font-size="12" font-family="system-ui,sans-serif" fill="${BROWN}">${txt}</text>`;
  for (let i = 0; i < n; i++) {
    s += label(P(i), o - 22, LETTERS[i]) + label(P(i), o + W + 22, LETTERS[i]);
    s += label(o - 22, P(i), n - i) + label(o + W + 22, P(i), n - i);
  }

  const b = pos[t];
  b.forEach((v, i) => {
    if (v) s += `<circle cx="${P(i % n)}" cy="${P((i / n) | 0)}" r="${c * .47}" fill="${v === 1 ? "#111" : "#f5f5f0"}" stroke="#111" stroke-width="1"/>`;
  });

  // lãnh thổ: ô vuông đen/trắng, càng to càng chắc chắn; không vẽ lên quân cùng màu chủ vùng
  const own = ownership && res[t].own;
  if (own) own.forEach((v, i) => {
    const a = Math.abs(v) / 100;
    if (a < 0.1 || b[i] === (v > 0 ? 1 : 2)) return;
    const h = c * (0.12 + 0.30 * Math.min(1, a)), x = P(i % n), y = P((i / n) | 0);
    s += `<rect x="${x - h}" y="${y - h}" width="${2 * h}" height="${2 * h}" fill="${v > 0 ? "#111" : "#fff"}" fill-opacity=".8" stroke="#111" stroke-width=".6"/>`;
  });

  // số thứ tự nước đi trên quân; nước vừa đánh tô đỏ
  const showNum = numbers !== "off";
  if (showNum) {
    b.forEach((v, i) => {
      const m = nums[t][i];
      if (!v || !m) return;
      if (numbers === "last10" && m <= t - 10) return;
      const fs = c * (m >= 100 ? .34 : m >= 10 ? .42 : .5);
      // nước vừa đánh: vàng trên quân đen, xanh dương trên quân trắng
      const fill = m === t ? (v === 1 ? "#ffd400" : AI_BLUE) : v === 1 ? "#f5f5f0" : "#111";
      s += `<text x="${P(i % n)}" y="${P((i / n) | 0)}" text-anchor="middle" dominant-baseline="central" font-size="${fs}" font-weight="600" font-family="system-ui,sans-serif" fill="${fill}">${m}</text>`;
    });
  }

  // vòng tròn có viền trắng bên dưới để nổi trên nền gỗ và trên quân
  const ring = (p, col, r, dash) => {
    if (!p) return "";
    const at = `cx="${P(p[0])}" cy="${P(p[1])}" r="${c * r}" fill="none"`;
    return `<circle ${at} stroke="#fff" stroke-width="6"/>`
      + `<circle ${at} stroke="${col}" stroke-width="3" ${dash ? 'stroke-dasharray="5 4"' : ""}/>`;
  };
  const last = !showNum && t > 0 ? fromGtp(moves[t - 1][1], n) : null;
  if (last) {                                   // chấm đánh dấu nước vừa đánh
    const v = b[last[1] * n + last[0]];
    if (v) s += `<circle cx="${P(last[0])}" cy="${P(last[1])}" r="${c * .16}" fill="${v === 1 ? "#fff" : "#111"}"/>`;
  }
  if (t < moves.length) {
    s += ring(fromGtp(moves[t][1], n), "#111", .43, true);
    s += ring(fromGtp(res[t].best, n), AI_BLUE, .29, false);   // nhỏ hơn: trùng nhau vẫn thấy cả hai
  }
  svg.innerHTML = s;
}