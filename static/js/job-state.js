const KEY = "goreview.activeAnalysis";

export function saveActiveAnalysis(id, game, storage = localStorage, position) {
  const savedGame = {
    n: game.n, komi: game.komi, rules: game.rules,
    moves: game.moves, init: game.init, name: game.name, meta: game.meta,
  };
  storage.setItem(KEY, JSON.stringify({ id, game: savedGame, position }));
}

export function loadActiveAnalysis(storage = localStorage) {
  const value = storage.getItem(KEY);
  return value ? JSON.parse(value) : null;
}

export function clearActiveAnalysis(storage = localStorage, expectedId) {
  if (expectedId && loadActiveAnalysis(storage)?.id !== expectedId) return;
  storage.removeItem(KEY);
}
