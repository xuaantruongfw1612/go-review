import { parseSgf } from "../static/js/sgf.js";
import { buildGame } from "../static/js/game.js";
import { clearActiveAnalysis, loadActiveAnalysis, saveActiveAnalysis } from "../static/js/job-state.js";

const output = document.querySelector("#results");
const results = [];
let failures = 0;

function equal(actual, expected) {
  if (JSON.stringify(actual) !== JSON.stringify(expected))
    throw new Error(`expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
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
  equal(loadActiveAnalysis(storage), {
    id: "job12345",
    game: { n: 9, komi: 6.5, rules: "japanese", moves: [["B", "A9"]], init: [], name: "test", meta: { pb: "Black" } },
  });
  clearActiveAnalysis(storage);
  equal(loadActiveAnalysis(storage), null);
});

output.textContent = `${results.join("\n")}\n\n${failures} failed`;
document.documentElement.dataset.tests = failures ? "failed" : "passed";
