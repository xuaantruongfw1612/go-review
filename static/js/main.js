// Điểm vào: nối giao diện với các module còn lại
import { $ } from "./util.js";
import * as api from "./api.js";
import { buildGame } from "./game.js";
import { computeLoss, nextMistake, prevMistake, validateResults } from "./analysis.js";
import { drawBoard, initBoardHover } from "./board-view.js";
import { drawGraph, graphPosition } from "./graph-view.js";
import { renderInfo, renderLegend, renderStats, renderTopList } from "./panels.js";
import { initSaved, refreshSaved } from "./saved.js";
import { toSgf, downloadText, downloadBlob, safeName } from "./sgf-export.js";
import { toPdf } from "./kifu-pdf.js";
import { flushReviewPosition, initReview, rememberTurn, renderReview } from "./review.js";
import { initStudy } from "./study.js";
import { initJobs } from "./analysis-jobs.js";

let S = null, viewVersion = 0, playTimer = null;
const setMsg = text => { $("msg").textContent = text; };

function show(game, res, { id, review = {}, details = {}, turn } = {}) {
  validateResults(res, game.n, game.moves.length);
  stopPlay();
  study.reset();
  const position = Number.isInteger(review?.position) ? review.position : 0;
  Object.assign(game, { id, review: { ...review, position }, details: details ?? {}, res,
    loss: computeLoss(game.moves, res) });
  S = game;
  $("viewer").hidden = false;
  renderStats($("stats"), S);
  renderTopList($("list"), S);
  go(turn ?? position);
}

function redraw() {
  const thinking = study.isThinking();
  const frame = study.board(S);
  const hasOwn = !!S.res[0].own;
  drawBoard($("board"), frame.game, frame.turn, { numbers: $("numbers").value,
    ownership: frame.own && $("ownership").checked, hints: frame.hints, showScores: frame.showScores, trial: frame.trial });
  for (const id of ["insightCard", "statsCard", "listCard", "exportCard"]) $(id).hidden = thinking;
  if (!thinking) {
    drawGraph($("graph"), S, S.t);
    renderInfo($("info"), S, S.t);
  }
  $("ownership").disabled = !hasOwn || !frame.own;
  $("ownNote").hidden = hasOwn || thinking;
  const N = S.moves.length;
  $("home").disabled = $("prev").disabled = S.t === 0;
  $("next").disabled = $("end").disabled = S.t === N;
  $("prevErr").disabled = prevMistake(S.loss, S.t) < 0;
  $("nextErr").disabled = nextMistake(S.loss, S.t) < 0;
  study.render(S);
  renderReview(S, thinking);
  refreshBoardHover();
}

function go(t) {
  study.onNavigate();
  S.t = Math.max(0, Math.min(S.moves.length, t));
  if (!study.isThinking()) rememberTurn(S);
  redraw();
}

const jumpMistake = find => { const i = find(S.loss, S.t); if (i >= 0) go(i); };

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
  if (!S || study.isThinking()) return;
  clearInterval(playTimer);
  if (S.t >= S.moves.length) go(0);
  playTimer = setInterval(() => {
    go(S.t + 1);
    if (S.t >= S.moves.length) stopPlay();
  }, +$("speed").value);
  setPlayUi(true);
}
const togglePlay = () => playTimer ? stopPlay() : startPlay();

function setFocus(on) {
  document.body.classList.toggle("focus", on);
  $("dim").hidden = !on;
  document.activeElement?.blur();
}

async function openSaved(id, turn) {
  const token = ++viewVersion;
  setMsg("Đang mở ván đã lưu…");
  try {
    await flushReviewPosition(S);
    if (token !== viewVersion) return;
    const d = await api.getGame(id);
    if (token !== viewVersion) return;
    const game = buildGame({ n: d.size, komi: d.komi, rules: d.rules, moves: d.moves,
      init: d.init ?? [], name: d.name, meta: d.meta ?? {} });
    show(game, d.res, { id, review: d.review, details: d.details, turn });
    setMsg("Đã mở “" + d.name + "”: " + d.moves.length + " nước.");
  } catch (err) {
    if (token !== viewVersion) return;
    setMsg("Không mở được ván này: " + err.message);
    refreshSaved();
  }
}

const study = initStudy({
  getGame: () => S, jump: go, redraw, stopPlayback: stopPlay,
  analyze: (game, turn) => jobUi.analyzePosition(game, turn),
  onTrialStart() { ++viewVersion; },
  isBusy: () => jobUi.isBusy(), message: setMsg,
});
const refreshBoardHover = initBoardHover($("board"), $("boardTooltip"), () => S && study.board(S));
const jobUi = initJobs({
  getView: () => viewVersion, openSaved, message: setMsg,
  showUnsaved(game, res) {
    ++viewVersion;
    show(game, res);
    setMsg("Đã mở kết quả phân tích.");
  },
  applyPosition(id, turn, entry) {
    if (S?.id !== id) return false;
    S.details[turn] = entry;
    redraw();
    return true;
  },
  onBusy() {
    if (S) {
      $("analyzePosition").disabled = !S.id || jobUi.isBusy();
      study.analysisAvailabilityChanged();
    }
  },
});

$("home").onclick = () => go(0);
$("prev").onclick = () => go(S.t - 1);
$("next").onclick = () => go(S.t + 1);
$("end").onclick = () => go(S.moves.length);
$("prevErr").onclick = () => jumpMistake(prevMistake);
$("nextErr").onclick = () => jumpMistake(nextMistake);
$("play").onclick = togglePlay;
$("speed").onchange = e => { e.target.blur(); if (playTimer) startPlay(); };
$("numbers").onchange = e => { e.target.blur(); if (S) redraw(); };
$("ownership").onchange = e => { e.target.blur(); if (S) redraw(); };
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
  if (e.key === "Escape" && study.key(e)) { e.preventDefault(); return; }
  if (e.target.closest("input,select,textarea")) return;
  if (study.key(e)) { e.preventDefault(); return; }
  if (study.isThinking()) return;
  switch (e.key) {
    case "f": case "F": setFocus(!document.body.classList.contains("focus")); break;
    case "Escape": setFocus(false); break;
    case "ArrowLeft": go(S.t - 1); break;
    case "ArrowRight": go(S.t + 1); break;
    case "Home": go(0); break;
    case "End": go(S.moves.length); break;
    case "[": jumpMistake(prevMistake); break;
    case "]": jumpMistake(nextMistake); break;
    case " ":
      if (e.target.closest("button")) return;
      togglePlay();
      break;
    default: return;
  }
  e.preventDefault();
});

renderLegend($("legend"));
initSaved({ onOpen: openSaved });
initReview({ jump: go });
