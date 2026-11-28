// Khung "Ván đã phân tích": liệt kê, mở, đổi tên, xoá
import { $, esc } from "./util.js";
import * as api from "./api.js";

export async function refreshSaved() {
  try {
    const g = await api.listGames();
    $("savedCount").textContent = `(${g.length})`;
    $("saved").innerHTML = g.length
      ? g.map(x => `<div class="it">`
          + `<button class="open" data-id="${x.id}"><b>${esc(x.name)}</b>`
          + `<span class="mute">${x.moves} nước · độ sâu ${x.visits} · ${new Date(x.created * 1000).toLocaleString("vi-VN")}</span></button>`
          + `<button class="ren" data-id="${x.id}" data-name="${esc(x.name)}" aria-label="Đổi tên ván này" title="Đổi tên">✎</button>`
          + `<button class="del" data-id="${x.id}" aria-label="Xoá ván này" title="Xoá">✕</button></div>`).join("")
      : '<p class="mute">Chưa có ván nào được lưu. Ván phân tích xong sẽ tự động lưu ở đây.</p>';
  } catch (e) {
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