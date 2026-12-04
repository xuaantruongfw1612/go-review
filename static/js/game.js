// Dựng các thế cờ sau từng nước đi từ danh sách nước
import { play, fromGtp } from "./go.js";

// Trả về ván cờ: pos[t] = bàn cờ sau t nước, nums[t][i] = số thứ tự nước đã đặt quân tại ô i
export function buildGame({ n, komi, rules, moves, init, name, meta = {} }) {
  if (!Number.isInteger(n) || n < 5 || n > 19)
    throw new Error("Kích thước bàn cờ phải từ 5 đến 19.");
  const point = (g, label) => {
    if (g === "pass") return null;
    if (typeof g !== "string" || !/^[A-HJ-T](?:[1-9]|1[0-9])$/.test(g))
      throw new Error(`${label}: toạ độ không hợp lệ.`);
    const p = fromGtp(g, n);
    if (!p || p[0] < 0 || p[0] >= n || p[1] < 0 || p[1] >= n)
      throw new Error(`${label}: nước đi nằm ngoài bàn cờ.`);
    return p;
  };
  let b = Array(n * n).fill(0);
  for (const [i, [c, g]] of init.entries()) {
    const p = point(g, `Quân khởi tạo ${i + 1}`);
    if (!p || !["B", "W"].includes(c)) throw new Error(`Quân khởi tạo ${i + 1} không hợp lệ.`);
    const idx = p[1] * n + p[0];
    if (b[idx]) throw new Error(`Quân khởi tạo ${i + 1} đặt trùng giao điểm.`);
    b[idx] = c === "B" ? 1 : 2;
  }
  let nums = Array(n * n).fill(0);
  const pos = [b], numsAt = [nums];
  moves.forEach(([c, g], i) => {
    if (!["B", "W"].includes(c)) throw new Error(`Nước ${i + 1} có màu quân không hợp lệ.`);
    const p = point(g, `Nước ${i + 1}`);
    if (p) {
      const idx = p[1] * n + p[0];
      if (b[idx]) throw new Error(`Nước ${i + 1} đi vào giao điểm đã có quân.`);
      const nb = play(b, c === "B" ? 1 : 2, idx, n);
      if (nb[idx] === 0) throw new Error(`Nước ${i + 1} là nước tự sát.`);
      const nn = nums.map((v, k) => nb[k] === 0 ? 0 : v);   // quân bị bắt thì xoá số
      nn[idx] = i + 1;
      b = nb; nums = nn;
    }
    pos.push(b); numsAt.push(nums);
  });
  return { n, komi, rules, name, meta, moves, init, pos, nums: numsAt, res: null, loss: null, t: 0 };
}