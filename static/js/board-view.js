// Vẽ bàn cờ bằng SVG
import { LETTERS, fromGtp } from "./go.js";
import { actualMoveScore, candidateAnalysis, candidateTone, formatCandidateDelta } from "./analysis.js";
import { esc } from "./util.js";

const STARS = { 19: [3, 9, 15], 13: [3, 6, 9], 9: [2, 4, 6] };
const BROWN = "#5a4520";

const geometry = n => {
  const margin = Math.round(26 + 230 / n);
  const width = 600 - 2 * margin;
  return { margin, width, step: width / (n - 1) };
};

export function boardPoint(svg, event, n) {
  const matrix = svg.getScreenCTM();
  if (!matrix) return null;
  const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
  const { margin, step } = geometry(n);
  const x = Math.round((point.x - margin) / step), y = Math.round((point.y - margin) / step);
  return x >= 0 && y >= 0 && x < n && y < n ? LETTERS[x] + (n - y) : null;
}

export function boardAnnotation(game, turn, point, { hints = true, trial = false, showScores = true } = {}) {
  const [x, y] = fromGtp(point, game.n);
  const i = y * game.n + x, stone = game.pos[turn][i], number = game.nums[turn][i];
  const lines = [point], annotatedTurns = new Set();
  if (stone) {
    const color = stone === 1 ? "Đen" : "Trắng";
    if (trial && number > game.start) lines.push(color + " · Nước thử " + (number - game.start));
    else lines.push(color + (number ? " · Nước " + number : " · Quân đặt sẵn"));
    if (number) annotatedTurns.add(number);
  }
  if (hints) {
    if (showScores && number) {
      const actual = actualMoveScore(game, number - 1);
      if (actual) lines.push("Sau nước này · " + formatCandidateDelta(actual.delta) + " điểm");
    }
    if (game.moves[turn]?.[1] === point) {
      const actual = showScores ? actualMoveScore(game, turn) : null;
      lines.push("Nước " + (turn + 1) + " trong ván" +
        (actual ? " · " + formatCandidateDelta(actual.delta) + " điểm" : ""));
      annotatedTurns.add(turn + 1);
    }
    const { candidates, best, reference } = candidateAnalysis(game, turn);
    const candidate = showScores ? candidates.find(c => c.move === point) : undefined;
    if (candidate?.delta != null && game.moves[turn]?.[1] !== point) {
      const label = candidate.delta < 0 ? "Nếu đi ở đây" : "KataGo gợi ý";
      lines.push(label + " · " + formatCandidateDelta(candidate.delta) + " điểm " + reference);
    } else if (game.moves[turn]?.[1] !== point && (candidate || (showScores ? best : game.res?.[turn]?.best) === point)) {
      lines.push("KataGo gợi ý");
    }
    for (const after of annotatedTurns) {
      const entry = game.review?.turns?.[after];
      if (entry?.marked) lines.push("Đã ghim thế sau nước " + after);
      if (entry?.note) lines.push(entry.note.length > 240 ? entry.note.slice(0, 237) + "…" : entry.note);
    }
  }
  return lines.join("\n");
}

export function initBoardHover(svg, tooltip, getFrame) {
  let pointer;
  const hide = () => { pointer = null; tooltip.hidden = true; };

  const refresh = () => {
    if (!pointer) return;
    const frame = getFrame();
    const { clientX: x, clientY: y } = pointer;
    const badge = document.elementFromPoint(x, y)?.closest("[data-score-point]");
    const point = frame && (svg.contains(badge)
      ? badge.getAttribute("data-score-point") : boardPoint(svg, pointer, frame.game.n));
    if (!point) { tooltip.hidden = true; return; }
    const text = boardAnnotation(frame.game, frame.turn, point, frame);
    if (tooltip.textContent !== text) tooltip.textContent = text;
    tooltip.hidden = false;
    const { offsetWidth: width, offsetHeight: height } = tooltip;
    const viewport = document.documentElement;
    tooltip.style.left = Math.max(8, Math.min(x + 14, viewport.clientWidth - width - 8)) + "px";
    tooltip.style.top = Math.max(8, y + height + 22 < viewport.clientHeight ? y + 14 : y - height - 14) + "px";
  };

  svg.addEventListener("pointermove", event => {
    if (event.pointerType === "touch") { hide(); return; }
    pointer = { clientX: event.clientX, clientY: event.clientY };
    refresh();
  });
  svg.addEventListener("pointerleave", hide);
  svg.addEventListener("pointercancel", hide);
  addEventListener("scroll", hide, { capture: true, passive: true });
  addEventListener("resize", hide);
  return refresh;
}

function scoreBadges(candidates, n, position, step) {
  const radius = Math.min(18, step * .38), baseFont = Math.min(15, radius * .96);
  const fitWidth = radius * 2 - 4.4;
  return candidates.map(({ move, delta, actual }) => {
    const point = fromGtp(move, n);
    if (!point || delta == null) return "";
    const x = position(point[0]), y = position(point[1]), label = formatCandidateDelta(delta);
    const scale = label.length <= 3 ? .94 : label.length === 4 ? .76 : .64;
    const font = Number((baseFont * scale).toFixed(2));
    const squeeze = label.length * font * .54 > fitWidth
      ? ` textLength="${fitWidth.toFixed(1)}" lengthAdjust="spacingAndGlyphs"` : "";
    const role = actual ? " actual-score" : "";
    return `<g class="candidate-badge ${candidateTone(delta)}${role}" data-score-point="${esc(move)}">`
      + `<circle cx="${x}" cy="${y}" r="${radius}"/>`
      + `<text x="${x}" y="${y}" font-size="${font}" text-anchor="middle" dominant-baseline="central"${squeeze}>${label}</text></g>`;
  }).join("");
}

// opts.numbers: "off" | "last10" | "all"; opts.ownership: true/false
export function drawBoard(svg, game, t, opts = {}) {
  const { numbers = "off", ownership = false, hints = true, showScores = true, trial = false } = opts;
  const { n, pos, nums, moves, res } = game;

  // Lề ngoài tự điều chỉnh theo kích thước bàn (19x19: 38px, 13x13: 44px, 9x9: 52px)
  // giúp quân cờ ở đường biên không bao giờ đè lên nhãn toạ độ
  const { margin: o, width: W, step: c } = geometry(n);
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
  const own = ownership && res?.[t]?.own;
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
  if (hints) {
    const { candidates, best } = showScores ? candidateAnalysis(game, t) : { candidates: [], best: res?.[t]?.best };
    const actual = showScores && (!trial || t > game.start) ? actualMoveScore(game, trial ? t - 1 : t) : null;
    const playedPoint = fromGtp(actual?.point ?? moves[t]?.[1], n);
    const suggestions = actual ? candidates.filter(c => c.move !== actual.point) : candidates;
    if (best !== actual?.point && !suggestions.some(c => c.move === best && c.delta != null)) {
      s += ring(fromGtp(best, n), "best-move", 0.29);
    }
    s += scoreBadges(suggestions, n, P, c);
    if (actual) s += scoreBadges([{ move: actual.point, delta: actual.delta, actual: true }], n, P, c);
    s += ring(playedPoint, "next-move", 0.49);
  }
  svg.innerHTML = s;
}
