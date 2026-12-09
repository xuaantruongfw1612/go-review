// Tính điểm mất, phân loại mức sai và thống kê. Không đụng tới giao diện.
import { fromGtp, nextPlayer } from "./go.js";

// Mức sai theo điểm mất của một nước (min = ngưỡng dưới)
export const LEVELS = [
  { id: "good",    label: "Tốt",         min: 0, range: "dưới 1",  css: "var(--good)" },
  { id: "bad",     label: "Nước tồi",    min: 1, range: "1 đến 3", css: "var(--warn)" },
  { id: "mistake", label: "Sai lầm",     min: 3, range: "3 đến 6", css: "var(--bad)" },
  { id: "blunder", label: "Sai lầm lớn", min: 6, range: "từ 6",    css: "var(--worst)" },
];
export const MISTAKE_MIN = 3;   // từ ngưỡng này trở lên tính là "sai lầm" khi nhảy nhanh

export function levelOf(loss) {
  let r = LEVELS[0];
  for (const l of LEVELS) if (loss >= l.min) r = l;
  return r;
}

export function validateResults(res, n, moveCount) {
  if (!Array.isArray(res) || res.length !== moveCount + 1)
    throw new Error("Kết quả phân tích thiếu hoặc thừa thế cờ.");
  for (const r of res) {
    if (!r || !Number.isFinite(r.lead) || !Number.isFinite(r.wr) || r.wr < 0 || r.wr > 1)
      throw new Error("Kết quả chênh lệch điểm hoặc xác suất thắng không hợp lệ.");
    if (r.own != null && (!Array.isArray(r.own) || r.own.length !== n * n
        || r.own.some(v => !Number.isFinite(v) || Math.abs(v) > 100)))
      throw new Error("Dữ liệu lãnh thổ không hợp lệ.");
    if (r.best != null && r.best !== "pass") {
      if (typeof r.best !== "string" || !/^[A-HJ-T](?:[1-9]|1[0-9])$/.test(r.best))
        throw new Error("Toạ độ gợi ý không hợp lệ.");
      const [x, y] = fromGtp(r.best, n);
      if (x < 0 || x >= n || y < 0 || y >= n) throw new Error("Toạ độ gợi ý nằm ngoài bàn cờ.");
    }
  }
}

// Điểm mất của từng nước = phần chênh lệch điểm bị giảm đi sau nước đó (theo bên đi)
export const computeLoss = (moves, res) => moves.map(([c], i) => {
  const a = res[i].lead, b = res[i + 1].lead;
  return Math.max(0, c === "B" ? a - b : b - a);
});

// Chênh lệch giữa hai thế thực tế trước và sau nước đã đánh, theo bên vừa đi.
export function actualMoveScore(game, index) {
  const move = game.moves[index];
  if (!move) return null;
  const [side, point] = move;
  const before = game.leads ? game.leads[index] : game.res?.[index]?.lead;
  const after = game.leads ? game.leads[index + 1] : game.res?.[index + 1]?.lead;
  if (!Number.isFinite(before) || !Number.isFinite(after)) return null;
  const change = (after - before) * (side === "B" ? 1 : -1);
  return Number.isFinite(change) ? { side, point, delta: Number(change.toFixed(1)) } : null;
}

export function candidateAnalysis(game, turn) {
  const result = game.hint ?? game.details?.[turn] ?? game.res?.[turn];
  const options = Array.isArray(result?.candidates) ? result.candidates : [];
  const side = game.hint ? game.next : nextPlayer(game.moves, turn);
  const played = game.moves[turn]?.[1];
  // Ưu tiên điểm của nước đã đánh trong cùng lượt tìm kiếm nếu KataGo có trả về.
  const baseline = played
    ? result?.playedLead ?? options.find(c => c.move === played)?.lead ?? game.res?.[turn + 1]?.lead
    : result?.comparisonLead ?? result?.lead;
  const candidates = options.map(candidate => {
    const difference = (candidate.lead - baseline) * (side === "B" ? 1 : -1);
    return { ...candidate, delta: Number.isFinite(difference) ? Number(difference.toFixed(1)) : null };
  }).filter(c => !c.extra || c.delta < 0);
  const reference = game.hint ? "so với nước tốt nhất theo điểm"
    : played ? "so với nước đã đánh" : "so với thế hiện tại";
  return { side, candidates, best: result?.best ?? candidates[0]?.move ?? game.res?.[turn]?.best,
    depth: result?.analysisVisits, reference };
}

export function formatCandidateDelta(delta) {
  const sign = delta > 0 ? "+" : delta < 0 ? "−" : "";
  return sign + Math.abs(delta).toFixed(1);
}

export const candidateTone = delta => delta > 0 ? "point-gain" : delta < 0 ? "point-loss" : "point-even";

// Vị trí sai lầm kế tiếp / trước đó so với thế cờ hiện tại t (-1 nếu không còn)
export function nextMistake(loss, t) {
  for (let i = t + 1; i < loss.length; i++) if (loss[i] >= MISTAKE_MIN) return i;
  return -1;
}
export function prevMistake(loss, t) {
  for (let i = Math.min(t, loss.length) - 1; i >= 0; i--) if (loss[i] >= MISTAKE_MIN) return i;
  return -1;
}

// Giai đoạn ván cờ, quy theo diện tích bàn (19x19: nước 1-50, 51-150, 151+)
export const PHASES = ["Khai cuộc", "Trung bàn", "Quan tử"];
export const phaseBounds = n => {
  const k = n * n / 361;
  return [Math.round(50 * k), Math.round(150 * k)];
};
export const phaseOf = (i, n) => {
  const [a, b] = phaseBounds(n);
  return i < a ? 0 : i < b ? 1 : 2;
};

// Thống kê cho từng bên: { B: {...}, W: {...} }
export function computeStats(game) {
  const blank = () => ({ count: 0, total: 0, bad: 0, mistake: 0, blunder: 0,
    phase: PHASES.map(() => ({ count: 0, total: 0 })) });
  const sides = { B: blank(), W: blank() };
  game.moves.forEach(([c], i) => {
    const s = sides[c], l = game.loss[i], lv = levelOf(l).id;
    s.count++;
    s.total += l;
    if (lv !== "good") s[lv]++;
    const ph = s.phase[phaseOf(i, game.n)];
    ph.count++;
    ph.total += l;
  });
  return sides;
}
