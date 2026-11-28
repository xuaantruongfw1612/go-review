// Xuất kỳ phổ PDF: chia ván thành nhiều hình, quân đánh số theo thứ tự nước đi
import { LETTERS, fromGtp } from "./go.js";
import { canvasesToPdf } from "./pdf.js";

const PAGE_W = 1654, PAGE_H = 2339, MARGIN = 100;  // A4 ở 200 dpi
const DIAGRAM = 840, LINE = 36;
const STARS = { 19: [3, 9, 15], 13: [3, 6, 9], 9: [2, 4, 6] };
const font = (px, weight = 400) => `${weight} ${px}px system-ui, sans-serif`;
const SIDE = { B: "Đen", W: "Trắng" };

// Hình gồm các nước [start, end): thế cờ trước đó (không số) + các nước mới (có số).
// Quân bị bắt trong đoạn này vẫn giữ trên hình; nước đánh vào chỗ đã có quân thì ghi chú.
export function makeDiagram(game, start, end) {
  const { n, moves, pos } = game;
  const stones = pos[start].slice(), nums = Array(n * n).fill(0), notes = [];
  for (let i = start; i < end; i++) {
    const [c, g] = moves[i], p = fromGtp(g, n);
    if (!p) { notes.push(`${i + 1} (${SIDE[c]}): bỏ lượt`); continue; }
    const k = p[1] * n + p[0];
    if (!stones[k]) { stones[k] = c === "B" ? 1 : 2; nums[k] = i + 1; }
    else notes.push(`${i + 1} (${SIDE[c]}) đánh tại ${nums[k] ? "số " + nums[k] : g}`);
  }
  return { start, end, stones, nums, notes };
}

function drawDiagram(ctx, n, d, left, top) {
  const o = DIAGRAM * .055, c = (DIAGRAM - 2 * o) / (n - 1);
  const X = x => left + o + x * c, Y = y => top + o + y * c;
  const text = (t, x, y, px, color = "#000", weight = 400) => {
    ctx.font = font(px, weight); ctx.fillStyle = color; ctx.fillText(t, x, y);
  };
  const circle = (x, y, r, fill) => {
    ctx.beginPath(); ctx.arc(x, y, r, 0, 2 * Math.PI); ctx.fillStyle = fill; ctx.fill();
  };
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.strokeStyle = "#000";

  for (let i = 0; i < n; i++) {
    ctx.lineWidth = i === 0 || i === n - 1 ? 3 : 1.5;
    ctx.beginPath();
    ctx.moveTo(X(i), Y(0)); ctx.lineTo(X(i), Y(n - 1));
    ctx.moveTo(X(0), Y(i)); ctx.lineTo(X(n - 1), Y(i));
    ctx.stroke();
    text(LETTERS[i], X(i), top + o * .25, 20);
    text(LETTERS[i], X(i), top + DIAGRAM - o * .25, 20);
    text(n - i, left + o * .25, Y(i), 20);
    text(n - i, left + DIAGRAM - o * .25, Y(i), 20);
  }
  const stars = STARS[n] || [];
  for (const a of stars) for (const b of stars) circle(X(a), Y(b), 5, "#000");

  ctx.lineWidth = 2;
  d.stones.forEach((v, k) => {
    if (!v) return;
    const x = X(k % n), y = Y((k / n) | 0), m = d.nums[k];
    circle(x, y, c * .48, v === 1 ? "#000" : "#fff");
    ctx.stroke();
    if (m) text(m, x, y + 1, c * (m >= 100 ? .46 : .54), v === 1 ? "#fff" : "#000", 600);
  });
}

// Ngắt dòng theo bề rộng
function wrap(ctx, str, width) {
  const lines = [""];
  for (const word of str.split(" ")) {
    const last = lines[lines.length - 1], next = last ? last + " " + word : word;
    if (last && ctx.measureText(next).width > width) lines.push(word);
    else lines[lines.length - 1] = next;
  }
  return lines;
}

// perDiagram = 0 nghĩa là cả ván trên một hình
export function kifuPages(game, perDiagram = 50) {
  const { n, moves, komi, rules, meta = {}, name, init } = game;
  const pages = [];
  let ctx, y;
  const newPage = () => {
    const cv = document.createElement("canvas");
    cv.width = PAGE_W; cv.height = PAGE_H;
    ctx = cv.getContext("2d");
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, PAGE_W, PAGE_H);
    pages.push(cv);
    y = MARGIN;
  };
  const line = (str, px, weight = 400) => {
    ctx.font = font(px, weight); ctx.fillStyle = "#000";
    ctx.textAlign = "center"; ctx.textBaseline = "top";
    for (const l of wrap(ctx, str, PAGE_W - 2 * MARGIN)) {
      ctx.fillText(l, PAGE_W / 2, y);
      y += Math.round(px * 1.4);
    }
  };

  newPage();
  line(meta.pb || meta.pw ? `Đen: ${meta.pb || "?"}  –  Trắng: ${meta.pw || "?"}` : name, 44, 700);
  const handicap = init.filter(([c]) => c === "B").length;
  line([meta.dt, `Komi ${komi}`, rules === "chinese" ? "Luật Trung Quốc" : "Luật Nhật",
    handicap ? `Đen đặt trước ${handicap} quân` : "", `${moves.length} nước`,
    meta.re ? `Kết quả: ${meta.re}` : ""].filter(Boolean).join("  ·  "), 28);
  y += 24;

  const step = perDiagram || moves.length;
  for (let start = 0, no = 1; start < moves.length; start += step, no++) {
    const d = makeDiagram(game, start, Math.min(start + step, moves.length));
    ctx.font = font(26);
    const notes = d.notes.length ? wrap(ctx, d.notes.join(";  "), PAGE_W - 2 * MARGIN) : [];
    const height = 56 + DIAGRAM + 8 + notes.length * LINE + 30;
    if (y + height > PAGE_H - MARGIN && y > MARGIN) newPage();
    line(`Hình ${no}: nước ${d.start + 1}–${d.end}`, 30, 600);
    y += 14;
    drawDiagram(ctx, n, d, (PAGE_W - DIAGRAM) / 2, y);
    y += DIAGRAM + 8;
    ctx.font = font(26); ctx.fillStyle = "#000"; ctx.textAlign = "center"; ctx.textBaseline = "top";
    for (const l of notes) {
      if (y + LINE > PAGE_H - MARGIN) { newPage(); ctx.font = font(26); ctx.fillStyle = "#000"; ctx.textAlign = "center"; ctx.textBaseline = "top"; }
      ctx.fillText(l, PAGE_W / 2, y);
      y += LINE;
    }
    y += 30;
  }

  pages.forEach((cv, i) => {
    const c = cv.getContext("2d");
    c.font = font(22); c.fillStyle = "#555"; c.textAlign = "center"; c.textBaseline = "bottom";
    c.fillText(`${i + 1} / ${pages.length}`, PAGE_W / 2, PAGE_H - 45);
  });
  return pages;
}

export const toPdf = (game, perDiagram) => canvasesToPdf(kifuPages(game, perDiagram));