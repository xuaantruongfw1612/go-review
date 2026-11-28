// Tính điểm mất, phân loại mức sai và thống kê. Không đụng tới giao diện.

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

// Điểm mất của từng nước = phần chênh lệch điểm bị giảm đi sau nước đó (theo bên đi)
export const computeLoss = (moves, res) => moves.map(([c], i) => {
  const a = res[i].lead, b = res[i + 1].lead;
  return Math.max(0, c === "B" ? a - b : b - a);
});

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
