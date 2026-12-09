import { $ } from "./util.js";
import { updateReview } from "./api.js";

const pending = new Map(), positionWrites = new Map(), drafts = new Map();
let current = null;

function flushPosition(id) {
  const next = pending.get(id);
  if (!next) return;
  clearTimeout(next.timer);
  pending.delete(id);
  const previous = positionWrites.get(id);
  const submit = () => updateReview(id, { position: next.turn });
  const write = (previous ? previous.then(submit) : submit()).catch(() => {
    if (current?.id === id) $("noteStatus").textContent = "Chưa lưu được vị trí đang xem.";
  });
  positionWrites.set(id, write);
  write.then(() => { if (positionWrites.get(id) === write) positionWrites.delete(id); });
  return write;
}

export function flushReviewPosition(game) {
  if (game?.id) return flushPosition(game.id) ?? positionWrites.get(game.id);
}

export function rememberTurn(game) {
  if (!game.id || game.review.position === game.t) return;
  game.review.position = game.t;
  clearTimeout(pending.get(game.id)?.timer);
  const id = game.id;
  pending.set(id, { turn: game.t, timer: setTimeout(() => flushPosition(id), 400) });
}

const draftKey = (game, turn) => game.id + ":" + turn;

export function renderReview(game, hidden = false) {
  if (current?.id && current.id !== game?.id) flushPosition(current.id);
  current = game;
  $("reviewCard").hidden = !game?.id || hidden;
  if (!game?.id || hidden) return;
  const turns = game.review.turns ?? {};
  const entry = turns[game.t];
  const mark = $("markTurn");
  mark.setAttribute("aria-pressed", String(Boolean(entry?.marked)));
  mark.textContent = entry?.marked ? "Bỏ ghim" : "Ghim thế này";
  const select = $("markedTurns");
  const options = Object.entries(turns).filter(([, mark]) => mark.marked)
    .sort(([a], [b]) => a - b).map(([turn]) => new Option("Sau nước " + turn, turn));
  select.replaceChildren(select.options[0], ...options);
  select.value = "";
  select.disabled = !options.length;
  $("noteLabel").textContent = "Ghi chú sau nước " + game.t;
  $("turnNote").value = drafts.get(draftKey(game, game.t)) ?? entry?.note ?? "";
  $("noteStatus").textContent = "";
}

export function initReview({ jump }) {
  const save = async fields => {
    const game = current;
    if (!game?.id || $("saveNote").disabled) return;
    const turn = game.t;
    $("saveNote").disabled = $("markTurn").disabled = true;
    try {
      await flushReviewPosition(game);
      const review = await updateReview(game.id, { turn, ...fields });
      game.review.turns = review.turns;
      if ("note" in fields && drafts.get(draftKey(game, turn)) === fields.note)
        drafts.delete(draftKey(game, turn));
      if (game === current) {
        renderReview(game, $("reviewCard").hidden);
        if (turn === current.t) $("noteStatus").textContent = "Đã lưu.";
      }
    } catch (e) {
      if (game === current && turn === current.t) $("noteStatus").textContent = e.message;
    } finally {
      $("saveNote").disabled = $("markTurn").disabled = false;
    }
  };
  $("markTurn").onclick = () => save({ marked: !current?.review.turns?.[current.t]?.marked });
  $("turnNote").oninput = e => {
    if (current?.id) drafts.set(draftKey(current, current.t), e.target.value);
  };
  $("saveNote").onclick = () => save({ note: $("turnNote").value });
  $("markedTurns").onchange = e => { if (e.target.value) jump(+e.target.value); };
  addEventListener("pagehide", () => { for (const id of pending.keys()) flushPosition(id); });
}
