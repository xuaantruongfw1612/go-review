import { $, esc, f1 } from "./util.js";
import { MISTAKE_MIN, actualMoveScore, candidateAnalysis, candidateTone, formatCandidateDelta } from "./analysis.js";
import { buildGame } from "./game.js";
import { fromGtp, isGtpCoordinate, nextPlayer, opponent, play } from "./go.js";
import { boardPoint } from "./board-view.js";
import { startTrial, playTrialMove, rewindTrial } from "./trial.js";
import * as api from "./api.js";

const SIDE = { B: "Đen", W: "Trắng" };
const moveName = point => point === "pass" ? "bỏ lượt" : point;
const AUTO_HINT_DELAY = 600;

export function practiceTurns(game, color) {
  return game.moves.flatMap(([side], i) =>
    side === color && game.loss[i] >= MISTAKE_MIN && game.res[i]?.best ? [i] : []);
}

export function variationGame(game, turn, line) {
  const side = nextPlayer(game.moves, turn);
  const moves = game.moves.slice(0, turn);
  line.forEach((point, i) => moves.push([i % 2 ? opponent(side) : side, point]));
  return buildGame({ ...game, moves });
}

export function initStudy({ getGame, jump, redraw, stopPlayback, analyze, isBusy, message, onTrialStart }) {
  let practice = null, variation = null, variationTimer = null;
  let trial = null, hintRequest = null;
  let hintTimer = null, autoHintPending = false;

  const stopVariation = () => {
    clearInterval(variationTimer);
    variationTimer = null;
  };
  const resetVariation = () => { stopVariation(); variation = null; };
  const stepVariation = delta => {
    stopVariation();
    if (!variation) return;
    variation.turn = Math.max(variation.start, Math.min(variation.game.moves.length, variation.turn + delta));
    redraw();
  };

  function hintStatus(text) {
    $("trialHintStatus").textContent = text;
    $("trialHintStatus").hidden = !text;
  }

  function updateHintButton() {
    $("trialHint").disabled = Boolean(trial && (hintRequest || trial.hint || isBusy()));
  }

  function cancelScheduledHint() {
    clearTimeout(hintTimer);
    hintTimer = null;
    autoHintPending = false;
  }

  function scheduleHint(delay = AUTO_HINT_DELAY) {
    if (!trial || !$("trialAutoHint").checked || hintRequest || trial.hint) return;
    cancelScheduledHint();
    autoHintPending = true;
    if (isBusy()) {
      hintStatus("Đang chờ lượt phân tích để gợi ý…");
      return;
    }
    hintStatus("Đang chuẩn bị gợi ý…");
    hintTimer = setTimeout(() => {
      hintTimer = null;
      if (isBusy()) scheduleHint();
      else requestHint();
    }, delay);
  }

  function clearHint() {
    cancelScheduledHint();
    const previous = hintRequest;
    hintRequest = null;
    if (previous?.id) api.cancel(previous.id).catch(() => {});
    if (trial) delete trial.hint;
    hintStatus("");
  }

  async function requestHint() {
    if (!trial || hintRequest || trial.hint || isBusy()) return;
    cancelScheduledHint();
    const turn = trial.moves.length;
    const comparePrevious = turn > trial.start && !Number.isFinite(trial.leads[turn - 1]);
    const request = {};
    hintRequest = request;
    updateHintButton();
    hintStatus("Đang tìm gợi ý…");
    try {
      const { id } = await api.analyzeTrial({ size: trial.n, komi: trial.komi, rules: trial.rules,
        initialStones: trial.init, moves: trial.moves, nextPlayer: trial.next, comparePrevious });
      if (typeof id !== "string") throw new Error("Máy chủ không trả ID phân tích.");
      if (hintRequest !== request) { api.cancel(id).catch(() => {}); return; }
      request.id = id;
      while (hintRequest === request) {
        const { state, res, error } = await api.status(id);
        if (hintRequest !== request) return;
        if (state === "done") {
          const result = res?.at(-1);
          if (!Number.isFinite(result?.lead)) throw new Error("KataGo chưa trả điểm cho thế này.");
          if (comparePrevious && res.length === 2 && Number.isFinite(res[0]?.lead))
            trial.leads[turn - 1] = res[0].lead;
          trial.leads[turn] = result.lead;
          trial.hint = result;
          const { candidates, reference } = candidateAnalysis(trial, turn);
          const pass = candidates.find(c => c.move === "pass");
          hintStatus(candidates.length ? "Điểm gợi ý ước tính " + reference + "." +
            (pass?.delta != null ? " Bỏ lượt: " + formatCandidateDelta(pass.delta) + " điểm." : "")
            : "KataGo chưa có nước gợi ý ở thế này.");
          redraw();
          return;
        }
        if (state === "error" || state === "cancelled")
          throw new Error(error || "Đã dừng tìm gợi ý.");
        if (!["queued", "running", "cancelling"].includes(state))
          throw new Error("Trạng thái tìm gợi ý không hợp lệ.");
        hintStatus(state === "queued" ? "Đang chờ KataGo…" : "Đang tìm gợi ý…");
        await new Promise(resolve => setTimeout(resolve, 400));
      }
    } catch (err) {
      if (hintRequest === request) {
        if (request.id) api.cancel(request.id).catch(() => {});
        if (!request.id && [405, 501].includes(err.status)) {
          hintStatus("Trang này chưa kết nối với KataGo. Hãy mở địa chỉ máy chủ go-review.");
        } else if (!request.id && err.status === 404) {
          hintStatus("Phiên bản máy chủ đang chạy chưa có gợi ý Thử nước. Cần khởi động lại go-review.");
        } else {
          hintStatus(err.message);
        }
      }
    } finally {
      if (hintRequest === request) {
        hintRequest = null;
        updateHintButton();
      }
    }
  }

  function renderTrialEvaluation(trial, count) {
    const el = $("trialEvaluation");
    el.hidden = !trial.hint;
    if (!trial.hint) return;
    const lead = trial.hint.lead;
    const position = lead === 0 ? "Thế cân bằng" : (lead > 0 ? "Đen" : "Trắng") + " hơn " + f1(Math.abs(lead)) + " điểm";
    const actual = count ? actualMoveScore(trial, trial.moves.length - 1) : null;
    const change = actual
      ? `${SIDE[actual.side]} ${esc(moveName(actual.point))} <b class="point-value ${candidateTone(actual.delta)}">${formatCandidateDelta(actual.delta)} điểm</b> · `
      : count ? "Chưa đủ điểm trước và sau nước thử · " : "";
    el.innerHTML = change + position;
  }

  function render(game) {
    $("studyCard").hidden = Boolean(practice || trial);
    $("moveControls").hidden = Boolean(practice || variation || trial);
    $("practiceControls").hidden = !practice;
    $("variationControls").hidden = !variation;
    $("trialControls").hidden = !trial;
    $("board").classList.toggle("can-play", Boolean(trial || (practice && !practice.revealed)));
    $("analyzePosition").disabled = !game.id || isBusy();
    updateHintButton();
    if (trial) {
      const count = trial.moves.length - trial.start;
      $("trialUndo").disabled = $("trialReset").disabled = count === 0;
      $("trialStatus").textContent = (count ? count + " nước thử" : "Thử từ thế sau nước " + trial.start) +
        " · Đến lượt " + SIDE[trial.next] + ".";
      renderTrialEvaluation(trial, count);
      return;
    }
    if (variation) {
      const end = variation.game.moves.length;
      $("variationPrev").disabled = variation.turn === variation.start;
      $("variationNext").disabled = variation.turn === end;
      $("variationStatus").textContent = "Biến " + (variation.turn - variation.start) + "/" + (end - variation.start);
    }
    if (practice) {
      const revealed = practice.revealed;
      for (const id of ["practicePoint", "practiceGuess", "practicePass", "practiceReveal"]) $(id).hidden = revealed;
      $("practiceNext").hidden = !revealed;
      $("practiceNext").textContent = practice.index + 1 < practice.turns.length ? "Câu tiếp" : "Kết thúc";
      $("practiceStatus").textContent = practice.text;
      return;
    }
    const { candidates, side, depth, reference } = candidateAnalysis(game, game.t);
    const rows = candidates.map((c, index) => {
      const wr = side === "B" ? c.wr : 1 - c.wr;
      const ahead = c.lead >= 0 ? "Đen" : "Trắng";
      const points = c.delta == null ? ""
        : ` <span class="point-value ${candidateTone(c.delta)}">${formatCandidateDelta(c.delta)} điểm</span>`;
      return `<button type="button" data-candidate="${index}"><strong>${esc(moveName(c.move))}</strong>`
        + points + ` · ${ahead} hơn ${f1(Math.abs(c.lead))} · ${SIDE[side]} thắng ${Math.round(wr * 100)}%</button>`;
    });
    const basis = candidates.some(c => c.delta != null) ? "Điểm ước tính " + reference : "";
    const description = [depth && ("Phân tích riêng · " + depth + " lượt tìm kiếm"), basis].filter(Boolean).join(" · ");
    $("candidates").innerHTML = rows.length
      ? (description ? `<span class="mute">${esc(description)}</span>` : "") + rows.join("")
      : '<span class="mute">Chưa có biến phân tích ở thế này.</span>';
  }

  $("candidates").onclick = e => {
    const button = e.target.closest("button[data-candidate]"), game = getGame();
    if (!button || !game) return;
    const line = candidateAnalysis(game, game.t).candidates[+button.dataset.candidate]?.line;
    if (!line?.length) return;
    resetVariation();
    stopPlayback();
    let branch;
    try { branch = variationGame(game, game.t, line); }
    catch {
      try { branch = variationGame(game, game.t, line.slice(0, 1)); }
      catch { message("Không thể phát biến cờ này."); redraw(); return; }
    }
    variation = { game: branch, turn: game.t + 1, start: game.t };
    redraw();
    if (variation.turn < branch.moves.length) {
      variationTimer = setInterval(() => {
        variation.turn++;
        redraw();
        if (variation.turn >= branch.moves.length) stopVariation();
      }, Math.max(500, +$("speed").value));
    }
  };
  $("variationPrev").onclick = () => stepVariation(-1);
  $("variationNext").onclick = () => stepVariation(1);
  $("variationClose").onclick = () => { resetVariation(); redraw(); };
  $("analyzePosition").onclick = () => {
    const game = getGame();
    if (game?.id && !isBusy()) analyze(game, game.t);
  };

  function startQuestion() {
    practice.revealed = false;
    practice.text = "Câu " + (practice.index + 1) + "/" + practice.turns.length +
      " · " + SIDE[practice.side] + " đi. Chọn một giao điểm hoặc nhập toạ độ.";
    $("practicePoint").value = "";
    jump(practice.turns[practice.index]);
  }

  function reveal(point = null) {
    if (!practice || practice.revealed) return;
    const game = getGame(), t = game.t;
    const best = game.res[t].best, [color, played] = game.moves[t];
    if (point !== null && point !== "pass") {
      const coord = isGtpCoordinate(point) && fromGtp(point, game.n);
      if (!coord || coord.some(v => v < 0 || v >= game.n)) {
        $("practiceStatus").textContent = "Toạ độ nằm ngoài bàn cờ."; return;
      }
      const idx = coord[1] * game.n + coord[0], board = game.pos[t], stone = color === "B" ? 1 : 2;
      if (board[idx] || play(board, stone, idx, game.n)[idx] === 0) {
        $("practiceStatus").textContent = "Hãy chọn một giao điểm trống, không tự sát."; return;
      }
    }
    practice.revealed = true;
    const guess = point === null ? "" : "Bạn chọn " + moveName(point) + (point === best ? " (trùng gợi ý). " : ". ");
    practice.text = guess + "AI gợi ý " + moveName(best) + " · trong ván đã đi " + moveName(played) + ".";
    redraw();
    $("practiceNext").focus();
  }

  function endPractice() {
    const turn = practice.start;
    practice = null;
    jump(turn);
    $("practiceStart").focus();
  }

  $("practiceStart").onclick = () => {
    const side = $("practiceSide").value, game = getGame(), turns = practiceTurns(game, side);
    if (!turns.length) { message("Bên " + SIDE[side] + " chưa có sai lầm từ 3 điểm có gợi ý để luyện."); return; }
    resetVariation();
    stopPlayback();
    practice = { side, turns, index: 0, start: game.t };
    startQuestion();
    $("practicePoint").focus();
  };
  $("practiceNext").onclick = () => {
    if (++practice.index >= practice.turns.length) endPractice();
    else { startQuestion(); $("practicePoint").focus(); }
  };
  $("practiceClose").onclick = endPractice;
  $("practiceReveal").onclick = () => reveal();
  $("practicePass").onclick = () => reveal("pass");
  $("practiceGuess").onclick = () => reveal($("practicePoint").value.trim().toUpperCase());
  $("practicePoint").onkeydown = e => {
    if (e.key === "Enter") { e.preventDefault(); $("practiceGuess").click(); }
  };

  function tryMove(point) {
    if (!trial) return;
    try {
      playTrialMove(trial, point);
    } catch (err) {
      $("trialStatus").textContent = err.message + " Đến lượt " + SIDE[trial.next] + ".";
      return;
    }
    clearHint();
    $("trialPoint").value = "";
    redraw();
    scheduleHint();
  }

  function rewind(turn) {
    if (!trial || turn < trial.start || turn >= trial.moves.length) return;
    clearHint();
    rewindTrial(trial, turn);
    redraw();
    scheduleHint();
  }

  $("trialStart").onclick = () => {
    const game = getGame();
    if (!game) return;
    stopPlayback();
    resetVariation();
    onTrialStart();
    trial = startTrial(game, game.t);
    $("trialPoint").value = "";
    redraw();
    scheduleHint(0);
    $("trialPlay").focus({ preventScroll: true });
  };
  $("trialPlay").onclick = () => tryMove($("trialPoint").value.trim().toUpperCase());
  $("trialPass").onclick = () => tryMove("pass");
  $("trialUndo").onclick = () => rewind(trial.moves.length - 1);
  $("trialReset").onclick = () => rewind(trial.start);
  $("trialHint").onclick = requestHint;
  $("trialAutoHint").onchange = e => {
    if (e.target.checked) scheduleHint(0);
    else {
      clearHint();
      redraw();
    }
  };
  $("trialClose").onclick = () => {
    clearHint();
    trial = null;
    redraw();
    $("trialStart").focus({ preventScroll: true });
  };
  $("trialPoint").onkeydown = e => {
    if (e.key === "Enter") { e.preventDefault(); $("trialPlay").click(); }
  };
  $("board").onclick = e => {
    if (trial || (practice && !practice.revealed)) {
      const point = boardPoint(e.currentTarget, e, getGame().n);
      if (point) {
        if (trial) tryMove(point);
        else reveal(point);
      }
    }
  };

  return {
    render,
    analysisAvailabilityChanged() {
      updateHintButton();
      if (autoHintPending && hintTimer === null && !isBusy()) scheduleHint(0);
    },
    reset() { resetVariation(); clearHint(); practice = trial = null; },
    onNavigate() { resetVariation(); if (trial) clearHint(); trial = null; },
    isThinking: () => Boolean(practice || trial),
    board(game) {
      if (trial) return { game: trial, turn: trial.moves.length, hints: Boolean(trial.hint), own: false, trial: true };
      if (variation) return { game: variation.game, turn: variation.turn, hints: false, own: false };
      const hints = !practice || practice.revealed;
      return { game, turn: game.t, hints, own: hints, showScores: !practice };
    },
    key(e) {
      if (trial) {
        if (e.key === "Escape") $("trialClose").click();
        else if (e.key === "ArrowLeft") rewind(trial.moves.length - 1);
        else return false;
        return true;
      }
      if (variation) {
        if (e.key === "ArrowLeft" || e.key === "ArrowRight") stepVariation(e.key === "ArrowLeft" ? -1 : 1);
        else if (e.key === "Escape") $("variationClose").click();
        else return false;
        return true;
      }
      if (practice && e.key === "Escape") { endPractice(); return true; }
      return false;
    },
  };
}
