// Vẽ bàn cờ bằng SVG
import { LETTERS, fromGtp } from "./go.js";

const STARS = { 19: [3, 9, 15], 13: [3, 6, 9], 9: [2, 4, 6] };
const BROWN = "#5a4520";

// opts.numbers: "off" | "last10" | "all"; opts.ownership: true/false
export function drawBoard(svg, game, t, opts = {}) {
  const { numbers = "off", ownership = false } = opts;
  const { n, pos, nums, moves, res } = game;

  // Lề ngoài tự điều chỉnh theo kích thước bàn (19x19: 38px, 13x13: 44px, 9x9: 52px)
  // giúp quân cờ ở đường biên không bao giờ đè lên nhãn toạ độ
  const o = Math.round(26 + 230 / n);
  const W = 600 - 2 * o;
  const c = W / (n - 1);
  const P = x => o + x * c;

  // Bán kính quân cờ tỉ lệ chuẩn (~97% độ rộng ô), bỏ trừ cứng 2px để 19x19 không bị hở
  const stoneR = c * 0.485;

  let s = `<rect width="600" height="600" fill="#d9b36c"/>`;

  for (let i = 0; i < n; i++)
    s += `<path d="M${P(i)} ${o}V${o + W}M${o} ${P(i)}H${o + W}" stroke="${BROWN}" stroke-width="1"/>`;
  const stars = STARS[n] || [];
  const starR = Math.max(3, Math.min(5, c * 0.085));
  for (const a of stars) for (const b of stars)
    s += `<circle cx="${P(a)}" cy="${P(b)}" r="${starR}" fill="${BROWN}"/>`;

  // Toạ độ: đặt chính giữa khoảng trống từ mép ngoài quân cờ biên ra viền bàn cờ
  const labelOffset = (o + stoneR) / 2;
  const labelFs = n <= 9 ? 12 : 13;
  const label = (x, y, txt) =>
    `<text x="${x}" y="${y}" text-anchor="middle" dominant-baseline="central" font-size="${labelFs}" font-family="system-ui,sans-serif" fill="${BROWN}">${txt}</text>`;
  for (let i = 0; i < n; i++) {
    s += label(P(i), o - labelOffset, LETTERS[i]) + label(P(i), o + W + labelOffset, LETTERS[i]);
    s += label(o - labelOffset, P(i), n - i) + label(o + W + labelOffset, P(i), n - i);
  }

  const b = pos[t];
  b.forEach((v, i) => {
    if (v) s += `<circle cx="${P(i % n)}" cy="${P((i / n) | 0)}" r="${stoneR}" fill="${v === 1 ? "#111" : "#f5f5f0"}" stroke="#111" stroke-width="1"/>`;
  });

  // Lãnh thổ: ô vuông đen/trắng tối đa 15px, co giãn theo độ chắc chắn (không phình to trên 9x9/13x13)
  const own = ownership && res[t].own;
  const maxSq = Math.min(15, c * 0.48);
  if (own) own.forEach((v, i) => {
    const a = Math.abs(v) / 100;
    if (a < 0.1 || b[i] === (v > 0 ? 1 : 2)) return;
    const w = maxSq * (0.2 + 0.8 * Math.min(1, a));
    const h = w / 2, x = P(i % n), y = P((i / n) | 0);
    s += `<rect x="${x - h}" y="${y - h}" width="${w}" height="${w}" fill="${v > 0 ? "#111" : "#fff"}" fill-opacity=".8" stroke="#111" stroke-width=".6"/>`;
  });

  // Số thứ tự nước đi trên quân
  const showNum = numbers !== "off";
  if (showNum) {
    b.forEach((v, i) => {
      const m = nums[t][i];
      if (!v || !m) return;
      if (numbers === "last10" && m <= t - 10) return;
      const ratio = m >= 100 ? 0.35 : m >= 10 ? 0.42 : 0.48;
      const fs = Math.max(10.5, Math.min(24, c * ratio));
      const fill = m === t ? (v === 1 ? "#ffd400" : "#c2410c") : v === 1 ? "#f5f5f0" : "#111";
      s += `<text x="${P(i % n)}" y="${P((i / n) | 0)}" text-anchor="middle" dominant-baseline="central" font-size="${fs}" font-weight="600" font-family="system-ui,sans-serif" fill="${fill}">${m}</text>`;
    });
  }

  const ring = (p, cls, r) => {
    if (!p) return "";
    return `<circle class="${cls}" cx="${P(p[0])}" cy="${P(p[1])}" r="${c * r}"/>`;
  };
  const last = !showNum && t > 0 ? fromGtp(moves[t - 1][1], n) : null;
  if (last) {
    const v = b[last[1] * n + last[0]];
    if (v) s += `<circle cx="${P(last[0])}" cy="${P(last[1])}" r="${c * 0.16}" fill="${v === 1 ? "#fff" : "#111"}"/>`;
  }
  if (t < moves.length) {
    s += ring(fromGtp(moves[t][1], n), "next-move", 0.43);
    s += ring(fromGtp(res[t].best, n), "best-move", 0.29);
  }
  svg.innerHTML = s;
}