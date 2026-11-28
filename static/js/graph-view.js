// Đồ thị chênh lệch điểm, có chấm màu ở các nước bị mất điểm
import { levelOf } from "./analysis.js";

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const RADIUS = { bad: 3, mistake: 4.5, blunder: 6 };

export function drawGraph(svg, game, t) {
  const { res, loss, moves } = game, N = moves.length;
  const gx = i => N ? i / N * 600 : 0;
  const gy = l => 70 - clamp(l, -30, 30) / 30 * 65;
  const pts = res.map((q, i) => gx(i) + "," + gy(q.lead)).join(" ");

  let dots = "";
  loss.forEach((l, i) => {
    const lv = levelOf(l);
    if (lv.id === "good") return;
    dots += `<circle cx="${gx(i)}" cy="${gy(res[i].lead)}" r="${RADIUS[lv.id]}" style="fill:${lv.css}"/>`;
  });

  svg.innerHTML =
    `<path d="M0 70H600" style="stroke:var(--line)"/>` +
    `<polyline fill="none" style="stroke:var(--mute)" stroke-width="1.5" points="${pts}"/>` +
    dots +
    `<path d="M${gx(t)} 0V140" style="stroke:var(--ink)" stroke-width="2"/>`;
}

// Bấm vào đồ thị -> số nước tương ứng
export function graphPosition(svg, ev, N) {
  const b = svg.getBoundingClientRect();
  return Math.round((ev.clientX - b.left) / b.width * N);
}