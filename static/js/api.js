// Gọi máy chủ. Mọi hàm trả về dữ liệu JSON hoặc ném Error có thông báo của máy chủ.
async function request(path, options, timeoutMs = 20000) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(path, { ...options, signal: controller.signal });
    let data;
    try {
      data = await response.json();
    } catch (e) {
      if (e.name === "AbortError") throw e;
      if (response.ok) throw new Error("Phản hồi của máy chủ không phải JSON hợp lệ.");
    }
    if (!response.ok) {
      const error = new Error(data?.error || "HTTP " + response.status);
      error.status = response.status;
      throw error;
    }
    return data;
  } finally {
    clearTimeout(timeout);
  }
}
const enc = encodeURIComponent;
const post = (path, body, options) => request(path, {
  method: "POST",
  headers: body && { "Content-Type": "application/json" },
  body: body && JSON.stringify(body),
  ...options,
});

export const analyze = body => post("/analyze", body);
export const status = id => request("/status?id=" + enc(id));
export const cancel = id => post("/cancel?id=" + enc(id));
export const listGames = () => request("/games");
export const getGame = id => request("/game?id=" + enc(id));
export const deleteGame = id => post("/delete?id=" + enc(id));
export const renameGame = (id, name) => post("/rename?id=" + enc(id), { name });
export const analyzePosition = (id, turn) => post("/position?id=" + enc(id), { turn });
export const analyzeTrial = body => post("/trial-hints", body);
export const updateReview = (id, patch) => post("/review?id=" + enc(id), patch, { keepalive: true });
export const restoreLibrary = (file, apply = false) => request("/restore?apply=" + Number(apply), {
  method: "POST", body: file, headers: { "Content-Type": "application/json" },
}, 90000);
