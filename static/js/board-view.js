// Vẽ bàn cờ bằng SVG
import { LETTERS, fromGtp } from "./go.js";

const STARS = { 19: [3, 9, 15], 13: [3, 6, 9], 9: [2, 4, 6] };
const BROWN = "#5a4520";

// numberMode: "off" | "last10" | "all"
export function drawBoard(svg, game, t, numberMode = "off") {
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

  // số thứ tự nước đi trên quân; nước vừa đánh tô đỏ
  const showNum = numberMode !== "off";
  if (showNum) {
    b.forEach((v, i) => {
      const m = nums[t][i];
      if (!v || !m) return;
      if (numberMode === "last10" && m <= t - 10) return;
      const fs = c * (m >= 100 ? .34 : m >= 10 ? .42 : .5);
      const fill = m === t ? "#e03131" : v === 1 ? "#f5f5f0" : "#111";
      s += `<text x="${P(i % n)}" y="${P((i / n) | 0)}" text-anchor="middle" dominant-baseline="central" font-size="${fs}" font-weight="600" font-family="system-ui,sans-serif" fill="${fill}">${m}</text>`;
    });
  }

  const ring = (p, col, dash) => p
    ? `<circle cx="${P(p[0])}" cy="${P(p[1])}" r="${c * .34}" fill="none" stroke="${col}" stroke-width="3" ${dash ? 'stroke-dasharray="4 3"' : ""}/>`
    : "";
  if (!showNum && t > 0) s += ring(fromGtp(moves[t - 1][1], n), "#888", false);
  if (t < moves.length) {
    s += ring(fromGtp(moves[t][1], n), "#e8590c", true);
    s += ring(fromGtp(res[t].best, n), "#0b7285", false);
  }
  svg.innerHTML = s;
}
