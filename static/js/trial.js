// Biến cờ tạm dùng thế và lịch sử của ván đến nước đang xem.
import { fromGtp, isGtpCoordinate, nextPlayer, opponent, play } from "./go.js";

export function startTrial(game, turn) {
  return {
    n: game.n, rules: game.rules, komi: game.komi, init: game.init,
    start: turn, next: nextPlayer(game.moves, turn),
    moves: game.moves.slice(0, turn),
    pos: game.pos.slice(0, turn + 1),
    nums: game.nums.slice(0, turn + 1),
    leads: [],
  };
}

export function playTrialMove(trial, move) {
  const { n, next, moves, pos, nums } = trial;
  let stones = pos.at(-1), numbers = nums.at(-1);
  if (move !== "pass") {
    if (!isGtpCoordinate(move)) throw new Error("Nhập toạ độ như D4.");
    const [x, y] = fromGtp(move, n);
    if (x >= n || y < 0 || y >= n) throw new Error("Giao điểm nằm ngoài bàn cờ.");
    const i = y * n + x;
    if (stones[i]) throw new Error("Giao điểm này đã có quân.");
    stones = play(stones, next === "B" ? 1 : 2, i, n);
    if (!stones[i]) throw new Error("Nước tự sát.");
    // Hai bộ luật KataGo đang dùng trong dự án đều cấm bắt lại ko ngay.
    const beforeLast = pos.at(-2);
    if (beforeLast && stones.every((v, k) => v === beforeLast[k]))
      throw new Error("Chưa thể bắt lại ko ngay.");
    numbers = numbers.map((v, k) => stones[k] ? v : 0);
    numbers[i] = moves.length + 1;
  }
  moves.push([next, move]);
  pos.push(stones);
  nums.push(numbers);
  trial.next = opponent(next);
}

export function rewindTrial(trial, turn) {
  const end = trial.moves.length;
  if (turn < trial.start || turn >= end) return;
  trial.next = trial.moves[turn][0];
  trial.moves.length = turn;
  trial.pos.length = trial.nums.length = turn + 1;
  if (trial.leads.length > turn + 1) trial.leads.length = turn + 1;
}
