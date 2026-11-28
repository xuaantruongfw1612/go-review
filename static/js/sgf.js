// Đọc file SGF: chỉ lấy đường chính, bỏ nhánh phụ
import { toGtp } from "./go.js";

// Token: "(" ")" ";" hoặc thuộc tính ID[giá trị][giá trị]...
// Giá trị được đọc trọn vẹn (kể cả "\]"), nên dấu ngoặc trong chú thích không bị tính là nhánh.
const TOKEN = /\(|\)|;|([A-Za-z]+)((?:\s*\[(?:\\[\s\S]|[^\]\\])*\])+)/g;
const VALUE = /\[((?:\\[\s\S]|[^\]\\])*)\]/g;
const values = v => [...v.matchAll(VALUE)].map(m => m[1].replace(/\\([\s\S])/g, "$1"));

// Một số máy chủ ghi komi nhân 100, có khi tính bằng "tử" (375 = 3,75 tử = 7,5 điểm)
function readKomi(text) {
  let k = parseFloat(text);
  if (isNaN(k)) return 6.5;
  if (Math.abs(k) >= 100) k /= 100;
  if (Math.abs(k % 1) === 0.25 || Math.abs(k % 1) === 0.75) k *= 2;
  return k;
}

export function parseSgf(text, fname = "") {
  const toks = [...text.matchAll(TOKEN)];
  const first = id => { const m = toks.find(t => t[1] === id); return m ? values(m[2])[0] : ""; };

  const n = parseInt(first("SZ")) || 19;
  const komi = readKomi(first("KM"));
  const rules = /chin/i.test(first("RU")) ? "chinese" : "japanese";

  const init = [], moves = [], st = [], cnt = [0];
  let blocked = 0;
  for (const m of toks) {
    if (m[0] === "(") {
      const d = st.length;
      cnt[d] = (cnt[d] || 0) + 1;
      cnt[d + 1] = 0;
      const b = cnt[d] > 1;
      st.push(b);
      if (b) blocked++;
    } else if (m[0] === ")") {
      if (st.pop()) blocked--;
    } else if (m[1] && !blocked) {
      const id = m[1], vs = values(m[2]);
      if ((id === "B" || id === "W") && /^[a-z]{0,2}$/.test(vs[0])) moves.push([id, toGtp(vs[0], n)]);
      else if (id === "AB" || id === "AW")
        for (const c of vs) if (/^[a-z]{2}$/.test(c)) init.push([id[1], toGtp(c, n)]);
    }
  }

  // tên ván: "Đen vs Trắng (ngày)"; nếu SGF không có thì dùng tên file
  const pb = first("PB").trim(), pw = first("PW").trim(), dt = first("DT").trim(), re = first("RE").trim();
  let name = pb || pw ? `${pb || "?"} vs ${pw || "?"}` : fname.replace(/\.sgf$/i, "");
  if (dt) name += ` (${dt})`;
  return { n, komi, rules, moves, init, name, meta: { pb, pw, dt, re } };
}