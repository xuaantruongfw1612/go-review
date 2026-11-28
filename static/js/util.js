// Hàm tiện ích dùng chung
export const $ = id => document.getElementById(id);

export const esc = s => String(s).replace(/[&<>"']/g,
  c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export const f1 = x => x.toFixed(1);
