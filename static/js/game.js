// Dựng các thế cờ sau từng nước đi từ danh sách nước
import { play, fromGtp } from "./go.js";

// Trả về ván cờ: pos[t] = bàn cờ sau t nước, nums[t][i] = số thứ tự nước đã đặt quân tại ô i
export function buildGame({ n, komi, rules, moves, init, name, meta = {} }) {
  let b = Array(n * n).fill(0);
  for (const [c, g] of init) {
    const p = fromGtp(g, n);
    if (p) b[p[1] * n + p[0]] = c === "B" ? 1 : 2;
  }
  let nums = Array(n * n).fill(0);
  const pos = [b], numsAt = [nums];
  moves.forEach(([c, g], i) => {
    const p = fromGtp(g, n);
    if (p) {
      const idx = p[1] * n + p[0];
      const nb = play(b, c === "B" ? 1 : 2, idx, n);
      const nn = nums.map((v, k) => nb[k] === 0 ? 0 : v);   // quân bị bắt thì xoá số
      if (nb[idx] !== 0) nn[idx] = i + 1;
      b = nb; nums = nn;
    }
    pos.push(b); numsAt.push(nums);
  });
  return { n, komi, rules, name, meta, moves, init, pos, nums: numsAt, res: null, loss: null, t: 0 };
}