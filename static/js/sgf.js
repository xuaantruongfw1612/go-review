// Đọc cây đầu tiên trong SGF và chỉ phân tích nhánh đầu ở mỗi ngã rẽ.
import { toGtp } from "./go.js";

const TOKEN = /\s*(?:([();])|([A-Z]+)((?:\s*\[(?:\\[\s\S]|[^\]\\])*\])+))/y;
const VALUE = /\[((?:\\[\s\S]|[^\]\\])*)\]/g;
const values = v => [...v.matchAll(VALUE)].map(m =>
  m[1].replace(/\\(?:\r\n|[\r\n])|\\([\s\S])/g, (_, c) => c ?? ""));

function mainNodes(text) {
  const nodes = [], trees = [];
  TOKEN.lastIndex = 0;
  for (let token; (token = TOKEN.exec(text));) {
    const [, symbol, id, raw] = token;
    const tree = trees.at(-1);
    if (symbol === "(") {
      if (tree && !tree.node) break;
      trees.push({ selected: !tree || (tree.selected && !tree.hasChild), node: null, hasChild: false });
      if (tree) tree.hasChild = true;
    } else if (symbol === ")") {
      if (!tree?.node) break;
      trees.pop();
      if (!trees.length) return nodes;
    } else if (!tree || tree.hasChild) {
      break;
    } else if (symbol === ";") {
      tree.node = new Map();
      if (tree.selected) nodes.push(tree.node);
    } else {
      if (!tree.node) break;
      if (!tree.selected) continue;
      if (tree.node.has(id)) throw new Error(`Thuộc tính SGF ${id} bị lặp trong một nút.`);
      tree.node.set(id, values(raw));
    }
  }
  throw new Error("Cấu trúc tệp SGF không hợp lệ.");
}

export function parseSgf(text, fname = "") {
  const [root, ...nodes] = mainNodes(text);
  if (nodes.some(node => ["GM", "SZ", "CA"].some(id => node.has(id))))
    throw new Error("GM, SZ và CA phải nằm trong nút gốc của SGF.");
  const info = new Map(root);
  for (const node of nodes) {
    for (const id of ["KM", "RU", "PB", "PW", "DT", "RE"]) {
      if (!node.has(id)) continue;
      if (info.has(id)) throw new Error("Thông tin ván SGF bị lặp: " + id + ".");
      info.set(id, node.get(id));
    }
  }
  const first = id => {
    const entries = info.get(id);
    if (entries && entries.length !== 1) throw new Error(`Thuộc tính SGF ${id} cần đúng một giá trị.`);
    return entries?.[0].trim() ?? "";
  };
  if (root.has("GM") && first("GM") !== "1") throw new Error("Tệp SGF không phải ván cờ vây.");
  const encoding = first("CA");
  if (encoding && !/^(?:utf-?8|(?:us-)?ascii)$/i.test(encoding))
    throw new Error("Chưa hỗ trợ mã hóa " + encoding + ". Hãy lưu lại tệp dưới dạng UTF-8.");
  const n = root.has("SZ") ? Number(first("SZ")) : 19;
  if (!Number.isInteger(n) || n < 5 || n > 19)
    throw new Error("Kích thước bàn cờ phải từ 5 đến 19.");

  const km = first("KM");
  const komi = info.has("KM") ? Number(km) : 6.5;
  if ((info.has("KM") && !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(km)) || Math.abs(komi) > 150)
    throw new Error("Komi SGF không hợp lệ hoặc nằm ngoài khoảng -150 đến 150.");
  const ru = first("RU");
  let rules = "japanese";
  if (/^chinese(?: rules)?$/i.test(ru)) rules = "chinese";
  else if (ru && !/^japanese(?: rules)?$/i.test(ru)) throw new Error(`Chưa hỗ trợ luật SGF: ${ru}.`);

  const point = c => {
    if (!/^[a-s]{2}$/.test(c)) throw new Error(`Toạ độ SGF không hợp lệ: ${c}`);
    if (c.charCodeAt(0) - 97 >= n || c.charCodeAt(1) - 97 >= n)
      throw new Error(`Nước đi nằm ngoài bàn cờ: ${c}`);
    return toGtp(c, n);
  };

  if (root.has("AE") || nodes.some(node => ["AB", "AW", "AE", "PL"].some(id => node.has(id))))
    throw new Error("Chưa hỗ trợ SGF xoá quân, chỉnh thế hoặc chỉ định lượt đi ngoài nút gốc.");
  const init = [];
  for (const color of ["B", "W"]) {
    for (const setup of root.get("A" + color) ?? []) {
      if (!setup.includes(":")) {
        init.push([color, point(setup)]);
        continue;
      }
      const [begin, end, extra] = setup.split(":");
      point(begin);
      point(end);
      if (extra !== undefined || begin[0] > end[0] || begin[1] > end[1])
        throw new Error(`Vùng quân khởi tạo SGF không hợp lệ: ${setup}`);
      for (let y = begin.charCodeAt(1); y <= end.charCodeAt(1); y++) {
        for (let x = begin.charCodeAt(0); x <= end.charCodeAt(0); x++) {
          init.push([color, point(String.fromCharCode(x, y))]);
        }
      }
    }
  }

  const moves = [];
  for (const node of [root, ...nodes]) {
    const b = node.get("B"), w = node.get("W");
    if (!b && !w) continue;
    const [color, entries] = b ? ["B", b] : ["W", w];
    if ((b && w) || entries.length !== 1 || (node === root && (init.length || root.has("PL"))))
      throw new Error("Một nút SGF cần có đúng một nước đi và không được đặt quân khởi tạo cùng lúc.");
    if (moves.at(-1)?.[0] === color) throw new Error("Hai nước liên tiếp trong SGF có cùng màu quân.");
    const c = entries[0];
    moves.push([color, !c || c === "tt" ? "pass" : point(c)]);
    if (moves.length > 400) throw new Error("Ván cờ vượt quá giới hạn 400 nước.");
  }
  if (root.has("PL")) {
    const player = first("PL");
    if (!/^[BW]$/.test(player) || (moves.length && moves[0][0] !== player))
      throw new Error("Lượt đi khởi tạo PL không khớp với ván SGF.");
  }

  const pb = first("PB"), pw = first("PW"), dt = first("DT"), re = first("RE");
  const nameBase = pb || pw ? `${pb || "?"} vs ${pw || "?"}` : fname.replace(/\.sgf$/i, "");
  const name = dt ? `${nameBase} (${dt})` : nameBase;
  return { n, komi, rules, moves, init, name, meta: { pb, pw, dt, re } };
}
