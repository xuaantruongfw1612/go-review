import { parseSgf } from "../static/js/sgf.js";
import { buildGame } from "../static/js/game.js";
import { validateResults, computeLoss, actualMoveScore, candidateAnalysis, formatCandidateDelta } from "../static/js/analysis.js";
import { filterSavedGames } from "../static/js/saved.js";
import { toSgf } from "../static/js/sgf-export.js";
import { practiceTurns, variationGame } from "../static/js/study.js";
import { startTrial, playTrialMove, rewindTrial } from "../static/js/trial.js";
import { boardAnnotation, drawBoard } from "../static/js/board-view.js";
import { clearActiveAnalysis, loadActiveAnalysis, saveActiveAnalysis } from "../static/js/job-state.js";

const results = [];
let failures = 0;

function equal(actual, expected) {
  if (JSON.stringify(actual) !== JSON.stringify(expected))
    throw new Error(`expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}

function rejects(fn, message) {
  try { fn(); } catch (error) {
    if (message.test(error.message)) return;
    throw error;
  }
  throw new Error("expected validation error");
}

function test(name, fn) {
  try {
    fn();
    results.push(`PASS ${name}`);
  } catch (error) {
    failures++;
    results.push(`FAIL ${name}: ${error.message}`);
  }
}

test("parses SGF setup stones, pass, and only the main variation", () => {
  const parsed = parseSgf("(;GM[1]SZ[5]AB[aa][ab];B[cc];W[];B[bb](;W[dd])(;W[ee]))");
  equal(parsed.init, [["B", "A5"], ["B", "A4"]]);
  equal(parsed.moves, [["B", "C3"], ["W", "pass"], ["B", "B4"], ["W", "D2"]]);
  const game = buildGame(parsed);
  equal(game.pos.length, 5);
  equal(game.pos[1], game.pos[2]);
});

test("rejects unsupported board sizes and coordinates outside the board", () => {
  let badSize = false, badCoordinate = false;
  try { parseSgf("(;SZ[25];B[aa])"); } catch (error) { badSize = /5 đến 19/.test(error.message); }
  try { parseSgf("(;SZ[5];B[ff])"); } catch (error) { badCoordinate = /ngoài bàn cờ/.test(error.message); }
  if (!badSize || !badCoordinate) throw new Error("invalid SGF input was not rejected");
});

test("keeps quarter-point komi and reads game info only from the main variation", () => {
  const parsed = parseSgf("(;SZ[9];B[aa](;W[bb]KM[6.75]RU[Chinese]PW[Hà])(;W[cc]KM[0]PB[Other]))");
  equal([parsed.komi, parsed.rules, parsed.meta.pb, parsed.meta.pw], [6.75, "chinese", "", "Hà"]);
  const ignored = parseSgf("(;SZ[9];B[aa](;W[bb])(;W[cc]KM[0]PW[Other]))");
  equal([ignored.komi, ignored.meta.pw], [6.5, ""]);
});

test("supports root setup rectangles and validates the initial player", () => {
  const parsed = parseSgf("(;SZ[9]AB[aa:bb]PL[W];W[cc];B[])");
  equal(parsed.init, [["B", "A9"], ["B", "B9"], ["B", "A8"], ["B", "B8"]]);
  equal(parsed.moves, [["W", "C7"], ["B", "pass"]]);
  rejects(() => parseSgf("(;SZ[9]PL[W];B[cc])"), /không khớp/);
});

test("rejects unsupported rules, setup edits, invalid komi and malformed SGF", () => {
  rejects(() => parseSgf("(;SZ[9]RU[AGA];B[aa])"), /Chưa hỗ trợ luật/);
  rejects(() => parseSgf("(;SZ[9];B[aa];AE[aa]AB[bb];W[cc])"), /chỉnh thế/);
  rejects(() => parseSgf("(;SZ[9]KM[375];B[aa])"), /Komi/);
  rejects(() => parseSgf("(;SZ[9]CA[GB2312];B[aa])"), /mã hóa/);
  rejects(() => parseSgf("(;SZ[9];B[aa];B[bb])"), /cùng màu/);
  rejects(() => parseSgf("(;SZ[9];B[aa]"), /Cấu trúc/);
});

test("accepts legacy results without ownership and round-trips the exported SGF", () => {
  const game = buildGame(parseSgf("(;SZ[9]KM[6.75]PB[An\\]Bình]AB[aa];W[bb];B[])"));
  game.res = [{ lead: 0, wr: 0.5 }, { lead: 1, wr: 0.55 }, { lead: 1, wr: 0.55 }];
  validateResults(game.res, game.n, game.moves.length);
  game.loss = computeLoss(game.moves, game.res);
  const roundTrip = parseSgf(toSgf(game));
  equal([roundTrip.komi, roundTrip.init, roundTrip.moves, roundTrip.meta], [game.komi, game.init, game.moves, game.meta]);
  rejects(() => validateResults(game.res.slice(1), game.n, game.moves.length), /thiếu/);
  rejects(() => validateResults([{ lead: 0, wr: 0.5, own: [0] }], 9, 0), /lãnh thổ/);
});

test("filters saved games by case-insensitive accent-insensitive name, size and visits", () => {
  const games = [
    { id: "a", name: "Đặng An", size: 19, visits: 50 },
    { id: "b", name: "Đặng Bình", size: 9, visits: 50 },
    { id: "c", name: "Đặng An", size: 19, visits: 100 },
  ];
  equal(filterSavedGames(games, { name: "  DANG an " }).map(game => game.id), ["a", "c"]);
  equal(filterSavedGames(games, { name: "dang", size: "9", visits: "50" }).map(game => game.id), ["b"]);
  equal(filterSavedGames(games, { size: 13 }), []);
  equal(filterSavedGames(games), games);
});

test("practice uses only mistakes from the selected side with a suggestion", () => {
  const game = { moves: [["B", "A5"], ["W", "B5"], ["B", "C5"], ["W", "D5"]],
    loss: [3, 7, 7, 2], res: [{ best: "A4" }, { best: "pass" }, { best: null }, { best: "D4" }] };
  equal(practiceTurns(game, "B"), [0]);
  equal(practiceTurns(game, "W"), [1]);
});

test("candidate playback starts from the selected position and preserves the base game", () => {
  const game = buildGame(parseSgf("(;SZ[9];B[aa];W[bb];B[cc])"));
  const branch = variationGame(game, 1, ["D6", "E5"]);
  equal(branch.moves, [["B", "A9"], ["W", "D6"], ["B", "E5"]]);
  equal(branch.pos[1], game.pos[1]);
  equal(game.moves[1], ["W", "B8"]);
});

test("trial continues from the selected side to move and leaves the original position intact", () => {
  const game = buildGame(parseSgf("(;SZ[5];B[aa];W[ee])"));
  const trial = startTrial(game, 1);
  equal(trial.next, "W");
  playTrialMove(trial, "C3");
  equal([trial.moves[1], trial.pos[2][12], trial.nums[2][12], trial.next], [["W", "C3"], 2, 2, "B"]);
  rejects(() => playTrialMove(trial, "C3"), /đã có quân/);
  rejects(() => playTrialMove(trial, "T19"), /ngoài bàn/);
  playTrialMove(trial, "pass");
  equal([trial.moves[2], trial.next], [["B", "pass"], "W"]);
  rewindTrial(trial, 2);
  equal([trial.moves.length, trial.next], [2, "B"]);
  rewindTrial(trial, trial.start);
  equal([trial.moves.length, trial.next, trial.pos.at(-1)], [1, "W", game.pos[1]]);
  equal([game.moves[1], game.pos[1][12]], [["W", "E1"], 0]);
});

test("trial captures stones and rejects immediate ko from the history of the original game", () => {
  const game = buildGame({
    n: 5, init: [["B", "C4"], ["B", "D3"], ["B", "C2"], ["W", "A3"], ["W", "B4"], ["W", "B2"], ["W", "C3"]],
    moves: [["B", "B3"]], rules: "japanese",
  });
  const trial = startTrial(game, 1);
  equal([trial.pos.at(-1)[12], trial.next], [0, "W"]);
  rejects(() => playTrialMove(trial, "C3"), /ko/);
  playTrialMove(trial, "pass");
  playTrialMove(trial, "E1");
  playTrialMove(trial, "C3");
  equal([trial.pos.at(-1)[11], trial.pos.at(-1)[12]], [0, 2]);
});

test("trial rejects suicide without advancing the turn", () => {
  const game = buildGame({
    n: 5, init: [["W", "B3"], ["W", "C4"], ["W", "D3"], ["W", "C2"]], moves: [], rules: "chinese",
  });
  const trial = startTrial(game, 0);
  rejects(() => playTrialMove(trial, "C3"), /tự sát/);
  equal([trial.moves.length, trial.next], [0, "B"]);
});

test("board hover shows game annotations and withholds them in thinking modes", () => {
  const game = buildGame(parseSgf("(;SZ[5];B[aa];W[cc])"));
  game.res = [{ lead: 0 }, { lead: 0, best: "D4" }, { lead: 4.5 }];
  game.loss = [0, 4.5];
  game.review = { turns: { 1: { note: "Góc trái", marked: true } } };
  equal(boardAnnotation(game, 1, "A5"), ["A5", "Đen · Nước 1", "Sau nước này · 0.0 điểm",
    "Đã ghim thế sau nước 1", "Góc trái"].join("\n"));
  equal(boardAnnotation(game, 1, "C3"), ["C3", "Nước 2 trong ván · −4.5 điểm"].join("\n"));
  equal(boardAnnotation(game, 1, "D4"), "D4\nKataGo gợi ý");
  equal(boardAnnotation(game, 1, "D4", { hints: false }), "D4");
  const trial = startTrial(game, 1);
  playTrialMove(trial, "B4");
  equal(boardAnnotation(trial, 2, "B4", { hints: false, trial: true }), "B4\nTrắng · Nước thử 1");
});

test("actual scores use both recorded positions for the moving side, independently of suggestions", () => {
  const game = buildGame(parseSgf("(;SZ[9];B[aa];W[bb];B[])"));
  game.res = [{ lead: 1, best: "A9", candidates: [{ move: "A9", lead: 5 }] }, { lead: 3.3 },
    { lead: 4.5 }, { lead: 4.5 }];
  equal(game.moves.map((_, i) => actualMoveScore(game, i)?.delta), [2.3, -1.2, 0]);
  const svg = {};
  drawBoard(svg, game, 0);
  equal(svg.innerHTML.includes('point-gain actual-score" data-score-point="A9"'), true);
  equal((svg.innerHTML.match(/data-score-point="A9"/g) ?? []).length, 1);

  const trial = startTrial(game, 1);
  playTrialMove(trial, "D4");
  equal(actualMoveScore(trial, 1), null);
  trial.leads[1] = 2;
  trial.leads[2] = -1.5;
  trial.hint = { lead: -1.5, best: "E4" };
  equal(actualMoveScore(trial, 1), { side: "W", point: "D4", delta: 3.5 });
  drawBoard(svg, trial, 2, { trial: true });
  equal(svg.innerHTML.includes('point-gain actual-score" data-score-point="D4"'), true);
  rewindTrial(trial, 1);
  playTrialMove(trial, "E4");
  equal(actualMoveScore(trial, 1), null);
});

test("candidate deltas use the moving side's perspective relative to the actual move", () => {
  const game = {
    moves: [["B", "A5"], ["W", "B4"]],
    res: [
      { lead: 0, candidates: [{ move: "C3", lead: 5.5 }, { move: "D4", lead: 0.8 }] },
      { lead: 2, candidates: [{ move: "C4", lead: 3 }, { move: "B4", lead: 5 }, { move: "D3", lead: 6.2 }] },
      { lead: 7 },
    ],
  };
  equal(candidateAnalysis(game, 0).candidates.map(c => formatCandidateDelta(c.delta)), ["+3.5", "−1.2"]);
  equal(candidateAnalysis(game, 1).candidates.map(c => formatCandidateDelta(c.delta)), ["+2.0", "0.0", "−1.2"]);
});

test("candidate scores use the deep analysis and the current estimate at the end of the game", () => {
  const game = {
    moves: [["B", "A5"]],
    res: [{ lead: 0, best: "B4" }, { lead: 7 }],
    details: { 1: { lead: 6, best: "C3", candidates: [{ move: "C3", lead: 4.01 }, { move: "pass", lead: 6.04 }] } },
  };
  const summary = candidateAnalysis(game, 1);
  equal([summary.side, summary.best, summary.reference], ["W", "C3", "so với thế hiện tại"]);
  equal(summary.candidates.map(c => formatCandidateDelta(c.delta)), ["+2.0", "0.0"]);
});

test("candidate scores appear only at suggestions with coordinates and respect hidden hints", () => {
  const game = buildGame(parseSgf("(;SZ[9];B[aa])"));
  game.res = [
    { lead: 0, best: "E5", candidates: [{ move: "E5", lead: 5.5 }, { move: "pass", lead: -1 }] },
    { lead: 2 },
  ];
  const svg = {};
  drawBoard(svg, game, 0);
  equal(svg.innerHTML.includes('data-score-point="E5"'), true);
  equal(svg.innerHTML.includes('class="candidate-badge point-gain" data-score-point="E5"><circle'), true);
  equal(svg.innerHTML.includes('data-score-point="pass"'), false);
  equal(boardAnnotation(game, 0, "E5"), "E5\nKataGo gợi ý · +3.5 điểm so với nước đã đánh");
  drawBoard(svg, game, 0, { hints: false });
  equal(svg.innerHTML.includes("candidate-badge"), false);
  drawBoard(svg, game, 0, { hints: true, showScores: false });
  equal(svg.innerHTML.includes("candidate-badge"), false);
});

test("extra losing points show using the scored move as baseline and keep positive extras hidden", () => {
  const game = buildGame(parseSgf("(;SZ[9];B[aa])"));
  game.res = [{ lead: 1, playedLead: 2, best: "B5", candidates: [
    { move: "B5", lead: 3 }, { move: "C5", lead: -1, extra: true }, { move: "D5", lead: 4, extra: true },
  ] }, { lead: 6 }];
  const svg = {};
  drawBoard(svg, game, 0);
  equal(candidateAnalysis(game, 0).candidates.map(c => [c.move, c.delta]), [["B5", 1], ["C5", -3]]);
  equal(svg.innerHTML.includes('class="candidate-badge point-loss" data-score-point="C5"><circle'), true);
  equal(svg.innerHTML.includes('data-score-point="D5"'), false);
});

test("trial hints compare White's alternatives to the best score found", () => {
  const game = buildGame(parseSgf("(;SZ[9];B[aa])"));
  const trial = startTrial(game, 1);
  trial.hint = { lead: 4, comparisonLead: 3, best: "D4",
    candidates: [{ move: "D4", lead: 3 }, { move: "E4", lead: 7 }] };
  equal(candidateAnalysis(trial, 1).candidates.map(c => c.delta), [0, -4]);
  equal(boardAnnotation(trial, 1, "E4", { trial: true }), "E4\nNếu đi ở đây · −4.0 điểm so với nước tốt nhất theo điểm");
});

test("captures a surrounded stone", () => {
  const game = buildGame({
    n: 5, komi: 6.5, rules: "japanese", name: "capture",
    init: [["W", "B4"], ["B", "A4"], ["B", "B5"], ["B", "C4"]],
    moves: [["B", "B3"]],
  });
  equal([game.pos[1][6], game.pos[1][11]], [0, 1]);
});

test("rejects occupied-point and suicide moves", () => {
  const makeGame = (init, moves) => buildGame({
    n: 5, komi: 6.5, rules: "japanese", name: "invalid", init, moves,
  });
  let occupied = false, suicide = false;
  try { makeGame([["B", "B4"]], [["W", "B4"]]); }
  catch (error) { occupied = /đã có quân/.test(error.message); }
  try {
    makeGame([["W", "B3"], ["W", "C4"], ["W", "D3"], ["W", "C2"]], [["B", "C3"]]);
  } catch (error) { suicide = /tự sát/.test(error.message); }
  if (!occupied || !suicide) throw new Error("illegal move was not rejected");
});

test("saves only the compact game state needed to resume a job", () => {
  const values = new Map();
  const storage = {
    getItem: key => values.has(key) ? values.get(key) : null,
    setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key),
  };
  const game = {
    n: 9, komi: 6.5, rules: "japanese", moves: [["B", "A9"]], init: [],
    name: "test", meta: { pb: "Black" }, pos: Array(10000).fill(0),
  };
  saveActiveAnalysis("job12345", game, storage);
  clearActiveAnalysis(storage, "anotherJob");
  equal(loadActiveAnalysis(storage), {
    id: "job12345",
    game: { n: 9, komi: 6.5, rules: "japanese", moves: [["B", "A9"]], init: [], name: "test", meta: { pb: "Black" } },
  });
  clearActiveAnalysis(storage);
  equal(loadActiveAnalysis(storage), null);
});

const report = `${results.join("\n")}\n\n${failures} failed`;
if (typeof document !== "undefined") {
  document.querySelector("#results").textContent = report;
  document.documentElement.dataset.tests = failures ? "failed" : "passed";
} else {
  console.log(report);
  process.exitCode = Number(failures > 0);
}
