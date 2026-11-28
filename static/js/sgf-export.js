// Xuất kỳ phổ SGF kèm nhận xét của KataGo, mở được bằng Sabaki, Lizzie, KaTrain...
import { fromGtp } from "./go.js";
import { computeStats, levelOf } from "./analysis.js";

const esc = s => String(s).replace(/[\]\\]/g, "\\$&");
const pt = p => p ? String.fromCharCode(97 + p[0]) + String.fromCharCode(97 + p[1]) : "";
const SIDE = { B: "Đen", W: "Trắng" };
const f1 = x => x.toFixed(1);

export function toSgf(game) {
  const { n, komi, rules, moves, init, name, res, loss } = game, meta = game.meta || {};
  const st = computeStats(game);

  let s = `(;GM[1]FF[4]CA[UTF-8]AP[GoReview]SZ[${n}]KM[${komi}]RU[${rules === "chinese" ? "Chinese" : "Japanese"}]GN[${esc(name)}]`;
  if (meta.pb) s += `PB[${esc(meta.pb)}]`;
  if (meta.pw) s += `PW[${esc(meta.pw)}]`;
  if (meta.dt) s += `DT[${esc(meta.dt)}]`;
  if (meta.re) s += `RE[${esc(meta.re)}]`;
  s += `C[${esc(`Phân tích bằng KataGo.\nTổng điểm mất: Đen ${f1(st.B.total)}, Trắng ${f1(st.W.total)}.\nTam giác là nước AI gợi ý ở những nước mất từ 1 điểm.`)}]`;

  for (const c of ["B", "W"]) {                      // quân chấp / quân đặt sẵn
    const pts = init.filter(([k]) => k === c).map(([, g]) => pt(fromGtp(g, n))).filter(Boolean);
    if (pts.length) s += `A${c}` + pts.map(p => `[${p}]`).join("");
  }

  moves.forEach(([c, g], i) => {
    const l = loss[i], lv = levelOf(l), best = res[i].best, after = res[i + 1];
    let node = `\n;${c}[${pt(fromGtp(g, n))}]`;
    if (l >= 6) node += "BM[2]"; else if (l >= 3) node += "BM[1]"; else if (l >= 1) node += "DO[]";
    if (l >= 1 && best !== g && fromGtp(best, n)) node += `TR[${pt(fromGtp(best, n))}]`;
    let cm = `Nước ${i + 1} (${SIDE[c]}): mất ${f1(l)} điểm, ${lv.label.toLowerCase()}`;
    if (best && best !== g) cm += `\nAI gợi ý: ${best}`;
    cm += `\nSau nước này: ${after.lead >= 0 ? "Đen" : "Trắng"} hơn ${f1(Math.abs(after.lead))} điểm, Đen thắng ${(after.wr * 100).toFixed(0)}%`;
    s += node + `C[${esc(cm)}]`;
  });
  return s + ")\n";
}

export const safeName = s => s.replace(/[\\/:*?"<>|]+/g, "_").trim() || "van-co";

export const downloadText = (filename, text) =>
  downloadBlob(filename, new Blob([text], { type: "application/x-go-sgf;charset=utf-8" }));

export function downloadBlob(filename, blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}