// Luật cờ vây cơ bản (bắt quân) và đổi toạ độ SGF <-> GTP
export const LETTERS = "ABCDEFGHJKLMNOPQRST";   // bỏ chữ I
export const isGtpCoordinate = m => typeof m === "string" && /^[A-HJ-T](?:[1-9]|1[0-9])$/.test(m);
export const opponent = color => color === "B" ? "W" : "B";
export const nextPlayer = (moves, turn) => moves[turn]?.[0] ?? opponent(moves[turn - 1]?.[0] ?? "W");

const neighbors = (i, n) => {
  const x = i % n, y = (i / n) | 0, r = [];
  if (x > 0) r.push(i - 1);
  if (x < n - 1) r.push(i + 1);
  if (y > 0) r.push(i - n);
  if (y < n - 1) r.push(i + n);
  return r;
};

function group(b, i, n) {
  const c = b[i], seen = new Set([i]), st = [i];
  let lib = 0;
  while (st.length) {
    const k = st.pop();
    for (const j of neighbors(k, n)) {
      if (b[j] === 0) lib++;
      else if (b[j] === c && !seen.has(j)) { seen.add(j); st.push(j); }
    }
  }
  return { g: [...seen], lib };
}

// Đặt quân màu col (1 = Đen, 2 = Trắng) vào ô i, trả về bàn cờ mới sau khi bắt quân
export function play(b, col, i, n) {
  const o = b.slice();
  o[i] = col;
  for (const j of neighbors(i, n)) {
    if (o[j] === 3 - col) {
      const r = group(o, j, n);
      if (!r.lib) r.g.forEach(k => o[k] = 0);
    }
  }
  const r = group(o, i, n);
  if (!r.lib) r.g.forEach(k => o[k] = 0);
  return o;
}

// SGF "pd" -> GTP "Q16" (pass nếu ngoài bàn)
export const toGtp = (c, n) => {
  if (!c || c.length < 2 || c === "tt") return "pass";
  const x = c.charCodeAt(0) - 97, y = c.charCodeAt(1) - 97;
  return x >= n || y >= n ? "pass" : LETTERS[x] + (n - y);
};

// GTP "Q16" -> [x, y]; pass -> null
export const fromGtp = (m, n) =>
  !m || m === "pass" ? null : [LETTERS.indexOf(m[0]), n - parseInt(m.slice(1))];
