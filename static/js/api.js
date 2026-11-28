// Gọi máy chủ. Mọi hàm trả về dữ liệu JSON hoặc ném Error có thông báo của máy chủ.
async function json(r) {
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || "HTTP " + r.status);
  return d;
}
const enc = encodeURIComponent;

export const analyze = body => fetch("/analyze", { method: "POST", body: JSON.stringify(body) }).then(json);
export const status = id => fetch("/status?id=" + enc(id)).then(json);
export const cancel = id => fetch("/cancel?id=" + enc(id), { method: "POST" }).then(json);
export const listGames = () => fetch("/games").then(json);
export const getGame = id => fetch("/game?id=" + enc(id)).then(json);
export const deleteGame = id => fetch("/delete?id=" + enc(id), { method: "POST" }).then(json);
export const renameGame = (id, name) =>
  fetch("/rename?id=" + enc(id), { method: "POST", body: JSON.stringify({ name }) }).then(json);