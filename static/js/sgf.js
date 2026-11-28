// Đọc file SGF: chỉ lấy đường chính, bỏ nhánh phụ
import { toGtp } from "./go.js";

export function parseSgf(text, fname = "") {
  const n = +(/SZ\[(\d+)/.exec(text) || [, 19])[1];
  const komi = +(/KM\[([-\d.]+)/.exec(text) || [, 6.5])[1];
  const rules = /RU\[[^\]]*chin/i.test(text) ? "chinese" : "japanese";

  const init = [];
  for (const m of text.matchAll(/A([BW])((?:\[[a-z]{2}\])+)/g))
    for (const c of m[2].matchAll(/\[([a-z]{2})\]/g)) init.push([m[1], toGtp(c[1], n)]);

  const moves = [], st = [], cnt = [0];
  let blocked = 0;
  for (const m of text.matchAll(/\(|\)|;([BW])\[([a-z]{0,2})\]/g)) {
    if (m[0] === "(") {
      const d = st.length;
      cnt[d] = (cnt[d] || 0) + 1;
      cnt[d + 1] = 0;
      const b = cnt[d] > 1;
      st.push(b);
      if (b) blocked++;
    } else if (m[0] === ")") {
      if (st.pop()) blocked--;
    } else if (!blocked) moves.push([m[1], toGtp(m[2], n)]);
  }

  // tên ván: "Đen vs Trắng (ngày)"; nếu SGF không có thì dùng tên file
  const tag = k => ((new RegExp("(?:^|[^A-Za-z])" + k + "\\[([^\\]]*)").exec(text) || [, ""])[1]).trim();
  const pb = tag("PB"), pw = tag("PW"), dt = tag("DT");
  let name = pb || pw ? `${pb || "?"} vs ${pw || "?"}` : fname.replace(/\.sgf$/i, "");
  if (dt) name += ` (${dt})`;
  return { n, komi, rules, moves, init, name };
}
