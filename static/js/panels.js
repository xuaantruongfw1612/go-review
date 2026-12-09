// Các khung thông tin bên cạnh bàn cờ: thông tin nước, thống kê, danh sách, chú giải
import { esc, f1 } from "./util.js";
import { LEVELS, PHASES, actualMoveScore, candidateAnalysis, candidateTone, computeStats,
  formatCandidateDelta, levelOf, phaseBounds } from "./analysis.js";

const SIDE = { B: "Đen", W: "Trắng" };
const dot = css => `<span class="dot" style="background:${css}"></span>`;
const moveName = point => point === "pass" ? "bỏ lượt" : esc(point);
const pointValue = delta => `<b class="point-value ${candidateTone(delta)}">${formatCandidateDelta(delta)} điểm</b>`;

export function renderInfo(el, game, t) {
  const { res, moves, loss } = game, r = res[t];
  const who = r.lead >= 0 ? "Đen" : "Trắng";
  let h = `<span class="scoreline">Nước ${t}/${moves.length} · ${who} hơn ${f1(Math.abs(r.lead))} điểm · Đen thắng ${(r.wr * 100).toFixed(0)}%</span>`;
  const last = actualMoveScore(game, t - 1);
  if (last) h += `<span class="mute">Vừa đánh ${SIDE[last.side]} ${moveName(last.point)} · ${pointValue(last.delta)}</span>`;
  if (t < moves.length) {
    const lv = levelOf(loss[t]);
    const { best, candidates } = candidateAnalysis(game, t);
    const actual = actualMoveScore(game, t);
    const [side, point] = moves[t];
    const change = actual ? " · " + pointValue(actual.delta) : "";
    const suggestion = best ? ` KataGo ưu tiên ${esc(best === "pass" ? "bỏ lượt" : best)}.` : "";
    const marker = candidates.some(c => c.delta != null)
      ? "Vòng xanh cộng điểm, vòng đỏ mất điểm." : "Vòng xanh lục là nước gợi ý.";
    h += `<span class="mute">Trong ván ${SIDE[side]} ${moveName(point)}${change} `
      + `· ${lv.min ? dot(lv.css) : ""}<b>${lv.label}</b></span>`
      + `<span class="mute">${marker}${suggestion} Vòng cam nét đứt là nước đã đánh.</span>`;
  }
  el.innerHTML = h;
}

export function renderLegend(el) {
  el.innerHTML = LEVELS.slice(1).map(l => `<span>${dot(l.css)}${l.label} (${l.range} điểm)</span>`).join("");
}

export function renderTopList(el, game) {
  const top = game.loss.map((l, i) => [l, i]).sort((a, b) => b[0] - a[0]).slice(0, 10).filter(x => x[0] >= 1);
  el.innerHTML = top.length
    ? top.map(([l, i]) => {
        const lv = levelOf(l);
        return `<button data-t="${i}"><span>${dot(lv.css)}Nước ${i + 1} (${SIDE[game.moves[i][0]]}) ${esc(game.moves[i][1])}</span>`
          + `<span class="loss">-${f1(l)}</span></button>`;
      }).join("")
    : '<p class="mute">Không có nước nào mất từ 1 điểm trở lên.</p>';
}

export function renderStats(el, game) {
  const st = computeStats(game);
  const avg = s => s.count ? f1(s.total / s.count) : "–";
  const row = (label, f) => `<tr><td>${label}</td><td>${f(st.B)}</td><td>${f(st.W)}</td></tr>`;
  const lvRow = id => {
    const lv = LEVELS.find(l => l.id === id);
    return row(dot(lv.css) + lv.label, s => s[id]);
  };

  const [a, b] = phaseBounds(game.n);
  const spans = [`1–${a}`, `${a + 1}–${b}`, `${b + 1}+`];
  const phaseRows = PHASES.map((name, k) => {
    const cell = s => {
      const p = s.phase[k];
      return p.count ? `<b>${f1(p.total / p.count)}</b> <span class="mute">(${p.count})</span>` : "–";
    };
    return row(`${name} <span class="mute">${spans[k]}</span>`, cell);
  }).join("");

  el.innerHTML =
    `<table class="stats"><thead><tr><th></th><th>Đen</th><th>Trắng</th></tr></thead><tbody>`
    + row("Số nước", s => s.count)
    + row("Tổng điểm mất", s => f1(s.total))
    + row("Mất TB mỗi nước", avg)
    + lvRow("bad") + lvRow("mistake") + lvRow("blunder")
    + `</tbody></table>`
    + `<div class="mute" style="margin-top:12px">Điểm mất trung bình mỗi nước theo giai đoạn (số nước)</div>`
    + `<table class="stats"><tbody>${phaseRows}</tbody></table>`;
}
