// Điểm vào: nối giao diện với các module còn lại
import { $ } from "./util.js";
import * as api from "./api.js";
import { parseSgf } from "./sgf.js";
import { buildGame } from "./game.js";
import { computeLoss, nextMistake, prevMistake } from "./analysis.js";
import { drawBoard } from "./board-view.js";
import { drawGraph, graphPosition } from "./graph-view.js";
import { renderInfo, renderLegend, renderStats, renderTopList } from "./panels.js";
import { initSaved, refreshSaved } from "./saved.js";
import { toSgf, downloadText, downloadBlob, safeName } from "./sgf-export.js";
import { toPdf } from "./kifu-pdf.js";

let S = null;          // ván đang xem (đã có kết quả phân tích)
let jobToken = 0;      // đổi số này để huỷ vòng chờ kết quả cũ
let playTimer = null;
let watching = null;   // id ván đang chờ phân tích

const setMsg = t => { $("msg").textContent = t; };
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ---- xem ván ----
function show(game, res) {
  stopPlay();
  game.res = res;
  game.loss = computeLoss(game.moves, res);
  S = game;
  ["viewer", "graphCard", "statsCard", "listCard"].forEach(id => { $(id).hidden = false; });
  renderStats($("stats"), S);
  renderTopList($("list"), S);
  go(0);
}

function go(t) {
  S.t = Math.max(0, Math.min(S.moves.length, t));
  drawBoard($("board"), S, S.t, { numbers: $("numbers").value, ownership: $("ownership").checked });
  drawGraph($("graph"), S, S.t);
  renderInfo($("info"), S, S.t);
  const hasOwn = !!S.res[0].own;           // ván lưu từ bản cũ chưa có dữ liệu lãnh thổ
  $("ownership").disabled = !hasOwn;
  $("ownNote").hidden = hasOwn;
  const N = S.moves.length;
  $("home").disabled = $("prev").disabled = S.t === 0;
  $("next").disabled = $("end").disabled = S.t === N;
  $("prevErr").disabled = prevMistake(S.loss, S.t) < 0;
  $("nextErr").disabled = nextMistake(S.loss, S.t) < 0;
}

const jump = find => { const i = find(S.loss, S.t); if (i >= 0) go(i); };

// ---- phát tự động ----
function setPlayUi(on) {
  $("play").textContent = on ? "⏸ Dừng" : "▶ Phát";
  $("play").setAttribute("aria-pressed", on);
}
function stopPlay() {
  clearInterval(playTimer);
  playTimer = null;
  setPlayUi(false);
}
function startPlay() {
  if (!S) return;
  clearInterval(playTimer);
  if (S.t >= S.moves.length) go(0);
  playTimer = setInterval(() => {
    go(S.t + 1);
    if (S.t >= S.moves.length) stopPlay();
  }, +$("speed").value);
  setPlayUi(true);
}
const togglePlay = () => playTimer ? stopPlay() : startPlay();

// ---- chế độ tập trung ----
function setFocus(on) {
  document.body.classList.toggle("focus", on);
  $("dim").hidden = !on;
  document.activeElement?.blur();          // để phím cách vẫn là phát/dừng
}

// ---- phân tích file mới ----
const MAX_FAILS = 200;                     // khoảng 10 phút mất kết nối
async function poll(id, game, token) {
  let fails = 0;
  while (token === jobToken) {
    let j;
    try { j = await api.status(id); fails = 0; }
    catch (e) {
      if (token !== jobToken) return;
      // fetch ném TypeError khi mất kết nối; lỗi do máy chủ trả về thì dừng luôn
      if (e instanceof TypeError && ++fails <= MAX_FAILS) {
        setMsg("Mất kết nối, đang thử lại…");
        await sleep(3000);
        continue;
      }
      watching = null;                     // bỏ theo dõi để chọn file mới không huỷ nhầm ván này
      setMsg("Lỗi: " + e.message);
      return;
    }
    if (token !== jobToken) return;
    if (j.state === "cancelled") { setMsg("Đã huỷ phân tích."); return; }
    if (j.state === "error") { setMsg("Lỗi: " + j.error); return; }
    if (j.state === "done") {
      watching = null;
      show(game, j.res);
      setMsg(`Xong: ${game.moves.length} nước. Bấm vào đồ thị hoặc danh sách để xem từng thế cờ.`);
      refreshSaved();
      return;
    }
    setMsg(`Đang phân tích: ${j.done}/${j.total} thế cờ`);
    await sleep(1500);
  }
}

$("file").onchange = async e => {
  const f = e.target.files[0];
  if (!f) return;
  e.target.value = "";                     // cho phép chọn lại đúng file đó lần sau
  const token = ++jobToken;
  stopPlay();
  if (watching) {                          // chọn file mới thì dừng ván đang phân tích dở
    api.cancel(watching).catch(() => {});
    watching = null;
  }
  const game = buildGame(parseSgf(await f.text(), f.name));
  if (!game.moves.length) { setMsg("File SGF này không có nước đi nào."); return; }
  setMsg("Đang gửi ván cờ…");
  // đánh dấu độ sâu vào tên, ví dụ "An vs Bình · Kỹ (100)"
  const depth = $("visits").selectedOptions[0].textContent;
  const name = `${game.name.slice(0, 60)} · ${depth}`;
  try {
    const { id } = await api.analyze({ size: game.n, komi: game.komi, rules: game.rules, name,
      moves: game.moves, initialStones: game.init, meta: game.meta, visits: +$("visits").value });
    if (token !== jobToken) {              // đã chuyển sang việc khác trong lúc gửi
      api.cancel(id).catch(() => {});
      return;
    }
    watching = id;
    poll(id, game, token);
  } catch (err) {
    if (token === jobToken) setMsg("Máy chủ từ chối: " + err.message);
  }
};

// ---- mở ván đã lưu ----
async function openSaved(id) {
  const token = ++jobToken;
  watching = null;                         // ván đang phân tích vẫn chạy nền và được lưu
  setMsg("Đang mở ván đã lưu…");
  try {
    const d = await api.getGame(id);
    if (token !== jobToken) return;        // người dùng đã bấm ván khác
    show(buildGame({ n: d.size, komi: d.komi, rules: d.rules, moves: d.moves, init: d.init, name: d.name, meta: d.meta }), d.res);
    setMsg(`Đã mở "${d.name}": ${d.moves.length} nước. Bấm vào đồ thị hoặc danh sách để xem từng thế cờ.`);
  } catch (err) {
    if (token !== jobToken) return;
    setMsg("Không mở được ván này: " + err.message);
    refreshSaved();
  }
}

// ---- nối nút bấm ----
$("home").onclick = () => go(0);
$("prev").onclick = () => go(S.t - 1);
$("next").onclick = () => go(S.t + 1);
$("end").onclick = () => go(S.moves.length);
$("prevErr").onclick = () => jump(prevMistake);
$("nextErr").onclick = () => jump(nextMistake);
$("play").onclick = togglePlay;
$("speed").onchange = e => { e.target.blur(); if (playTimer) startPlay(); };
$("numbers").onchange = e => { e.target.blur(); if (S) go(S.t); };
$("ownership").onchange = e => { e.target.blur(); if (S) go(S.t); };
$("export").onclick = () => downloadText(safeName(S.name) + ".sgf", toSgf(S));
$("exportPdf").onclick = () => {
  try {
    downloadBlob(safeName(S.name) + ".pdf", toPdf(S, +$("perDiagram").value));
  } catch (e) {
    setMsg("Không xuất được PDF: " + e.message);
  }
};
$("focus").onclick = () => setFocus(true);
$("focusExit").onclick = $("dim").onclick = () => setFocus(false);
$("graph").onclick = e => { if (S) go(graphPosition(e.currentTarget, e, S.moves.length)); };
$("list").onclick = e => { const b = e.target.closest("button"); if (b) go(+b.dataset.t); };

addEventListener("keydown", e => {
  if (!S || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.target.closest("input,select,textarea")) return;
  switch (e.key) {
    case "f": case "F": setFocus(!document.body.classList.contains("focus")); break;
    case "Escape": setFocus(false); break;
    case "ArrowLeft": go(S.t - 1); break;
    case "ArrowRight": go(S.t + 1); break;
    case "Home": go(0); break;
    case "End": go(S.moves.length); break;
    case "[": jump(prevMistake); break;
    case "]": jump(nextMistake); break;
    case " ":
      if (e.target.closest("button")) return;   // để nút đang chọn tự xử lý phím cách
      togglePlay();
      break;
    default: return;
  }
  e.preventDefault();
});

renderLegend($("legend"));
initSaved({ onOpen: openSaved });