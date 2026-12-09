// Khung "Ván đã phân tích": liệt kê, mở, đổi tên, xoá
import { $, esc } from "./util.js";
import * as api from "./api.js";

let games = null;
let refreshVersion = 0;

const searchKey = value => String(value ?? "").toLowerCase().normalize("NFD")
  .replace(/\p{M}/gu, "").replace(/đ/g, "d").trim();

export function filterSavedGames(games, { name = "", size = "", visits = "" } = {}) {
  const query = searchKey(name);
  return games.filter(game => searchKey(game.name).includes(query)
    && (!size || +game.size === +size) && (!visits || +game.visits === +visits));
}

function updateOptions(select, entries, label) {
  const selected = select.value;
  const values = new Set(entries.map(Number).filter(Number.isFinite));
  if (selected) values.add(Number(selected));
  const options = [...values].sort((a, b) => a - b).map(n => new Option(label(n), n));
  select.replaceChildren(select.options[0], ...options);
  select.value = selected;
}

function renderSaved() {
  const name = $("savedSearch").value, size = $("savedSize").value, visits = $("savedVisits").value;
  const filtering = Boolean(name.trim() || size || visits);
  $("savedReset").hidden = !filtering;
  if (games === null) return;
  const shown = filterSavedGames(games, { name, size, visits });
  $("savedCount").textContent = filtering ? `(${shown.length}/${games.length})` : `(${games.length})`;
  $("saved").innerHTML = shown.length
    ? shown.map(x => `<div class="it">`
        + `<button class="open" data-id="${esc(x.id)}"><b>${esc(x.name)}</b>`
        + `<span class="mute">${esc(x.moves)} nước · ${esc(x.size)}×${esc(x.size)} · độ sâu ${esc(x.visits)} · ${new Date(x.created * 1000).toLocaleString("vi-VN")}</span></button>`
        + `<button class="ren" data-id="${esc(x.id)}" data-name="${esc(x.name)}" aria-label="Đổi tên ván này" title="Đổi tên">✎</button>`
        + `<button class="del" data-id="${esc(x.id)}" aria-label="Xoá ván này" title="Xoá">✕</button></div>`).join("")
    : filtering ? '<p class="mute">Không có ván nào khớp bộ lọc.</p>'
      : '<p class="mute">Chưa có ván nào được lưu. Ván phân tích xong sẽ tự động lưu ở đây.</p>';
}

export async function refreshSaved() {
  const version = ++refreshVersion;
  try {
    const g = await api.listGames();
    if (version !== refreshVersion) return;
    if (!Array.isArray(g)) throw new Error("Danh sách ván không hợp lệ.");
    games = g;
    updateOptions($("savedSize"), games.map(game => game.size), n => `${n}×${n}`);
    updateOptions($("savedVisits"), games.map(game => game.visits), String);
    renderSaved();
  } catch (e) {
    if (version !== refreshVersion) return;
    games = null;
    $("savedCount").textContent = "";
    $("saved").innerHTML = '<p class="mute">Không tải được danh sách ván đã lưu.</p>';
  }
}

// Nhớ trạng thái thu gọn giữa các lần mở trang (bỏ qua nếu trình duyệt chặn lưu trữ)
function rememberCollapse(box) {
  const KEY = "goreview.savedClosed";
  try { box.open = localStorage.getItem(KEY) !== "1"; } catch (e) {}
  box.ontoggle = () => { try { localStorage.setItem(KEY, box.open ? "0" : "1"); } catch (e) {} };
}

export function initSaved({ onOpen }) {
  rememberCollapse($("savedBox"));
  initBackup();
  $("savedSearch").oninput = renderSaved;
  $("savedSize").onchange = $("savedVisits").onchange = renderSaved;
  $("savedReset").onclick = () => {
    $("savedSearch").value = $("savedSize").value = $("savedVisits").value = "";
    renderSaved();
    $("savedSearch").focus();
  };
  $("saved").onclick = async e => {
    const open = e.target.closest(".open"), ren = e.target.closest(".ren"), del = e.target.closest(".del");
    try {
      if (open) onOpen(open.dataset.id);
      else if (ren) {
        const name = prompt("Tên mới cho ván này:", ren.dataset.name);
        if (name && name.trim()) {
          await api.renameGame(ren.dataset.id, name.trim());
          await refreshSaved();
        }
      } else if (del && confirm("Xoá ván này khỏi danh sách đã lưu?")) {
        await api.deleteGame(del.dataset.id);
        await refreshSaved();
      }
    } catch (err) {
      alert("Lỗi: " + err.message);
    }
  };
  refreshSaved();
}

function initBackup() {
  const fileInput = $("restoreFile"), status = $("restoreStatus"), actions = $("restoreActions");
  let pendingFile = null, selection = 0;
  const reset = () => {
    pendingFile = null;
    actions.hidden = true;
    fileInput.value = "";
  };
  $("restoreChoose").onclick = () => fileInput.click();
  fileInput.onchange = async () => {
    const file = fileInput.files[0], version = ++selection;
    reset();
    if (!file) return;
    if (file.size > 64 * 1024 * 1024) {
      status.textContent = "Bản sao vượt quá 64 MiB."; return;
    }
    status.textContent = "Đang kiểm tra bản sao…";
    try {
      const { added, skipped } = await api.restoreLibrary(file);
      if (version !== selection) return;
      status.textContent = `Sẽ thêm ${added} ván, bỏ qua ${skipped} ván trùng.`;
      pendingFile = file;
      actions.hidden = !added;
    } catch (e) {
      if (version === selection) status.textContent = e.message;
    }
  };
  $("restoreDismiss").onclick = () => { reset(); status.textContent = ""; };
  $("restoreApply").onclick = async () => {
    if (!pendingFile) return;
    const file = pendingFile;
    reset();
    $("restoreChoose").disabled = true;
    status.textContent = "Đang khôi phục…";
    try {
      const { added, skipped, remaining } = await api.restoreLibrary(file, true);
      status.textContent = `Đã thêm ${added} ván, bỏ qua ${skipped} ván trùng.` +
        (remaining ? ` Còn ${remaining} mục chưa xử lý do lỗi ghi. Có thể thử lại cùng bản sao.` : "");
      await refreshSaved();
    } catch (e) {
      status.textContent = e.message;
    } finally {
      $("restoreChoose").disabled = false;
    }
  };
}
