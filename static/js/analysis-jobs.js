import { $ } from "./util.js";
import * as api from "./api.js";
import { parseSgf } from "./sgf.js";
import { buildGame } from "./game.js";
import { clearActiveAnalysis, loadActiveAnalysis, saveActiveAnalysis } from "./job-state.js";
import { refreshSaved } from "./saved.js";

const RETRY_MS = 10 * 60 * 1000, MAX_SGF_BYTES = 2 * 1024 * 1024;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

export function initJobs({ getView, openSaved, showUnsaved, applyPosition, onBusy, message }) {
  let active = null, duplicate = null, submitting = false, selectedFile = null, fileVersion = 0;
  let lastStarted = null;
  const isBusy = () => Boolean(active || submitting);
  const status = text => {
    $("analysisStatus").textContent = text;
    $("analysisStatus").hidden = !text;
  };
  const allowStop = active => {
    $("stopAnalysis").hidden = !active;
    $("stopAnalysis").disabled = false;
    onBusy();
  };
  const resultAction = fn => {
    $("openAnalysisResult").onclick = fn;
    $("openAnalysisResult").hidden = !fn;
  };
  const clearSaved = id => {
    try { clearActiveAnalysis(undefined, id); }
    catch (e) { console.error("Không xoá được trạng thái phân tích:", e); }
  };

  function endWatch(job, clear = true) {
    active = null;
    allowStop(false);
    if (clear) clearSaved(job.id);
  }

  async function finish(job, data) {
    if (job.position) {
      const { id, turn } = job.position;
      if (!data.res?.[0]) throw new Error("Thiếu kết quả cho thế đã chọn.");
      const visible = applyPosition(id, turn, data.res[0]);
      if (data.savedId && !visible) {
        const open = () => openSaved(id, turn);
        resultAction(open);
        if (getView() === job.view) await open();
      }
      if (lastStarted === job) status(data.saveError ? "Phân tích xong, " + data.saveError
        : "Đã phân tích kỹ thế sau nước " + turn + ".");
      return;
    }
    const open = data.savedId ? () => openSaved(data.savedId) : () => showUnsaved(job.game, data.res);
    resultAction(open);
    if (getView() === job.view) await open();
    if (lastStarted === job) status(data.saveError ? "Phân tích xong, " + data.saveError + " Bạn có thể xuất SGF/PDF."
      : "Xong: " + job.game.moves.length + " nước.");
    refreshSaved();
  }

  async function poll(job) {
    let failureSince = null;
    while (active === job) {
      let j;
      try {
        j = await api.status(job.id);
        if (!["queued", "running", "cancelling", "saving", "cancelled", "error", "done"].includes(j?.state))
          throw new Error("Trạng thái phân tích không hợp lệ.");
        failureSince = null;
      } catch (e) {
        if (active !== job) return;
        failureSince ??= Date.now();
        if ((e instanceof TypeError || e.name === "AbortError" || e.status >= 500)
            && Date.now() - failureSince < RETRY_MS) {
          status("Mất kết nối, đang thử lại…");
          await sleep(3000);
          continue;
        }
        endWatch(job, e.status === 404);
        status("Lỗi: " + e.message);
        return;
      }
      if (active !== job) return;
      if (["cancelled", "error", "done"].includes(j.state)) {
        endWatch(job);
        if (j.state === "cancelled") status("Đã huỷ phân tích.");
        if (j.state === "error") status("Lỗi: " + j.error);
        if (j.state === "done") {
          try { await finish(job, j); }
          catch (err) { if (lastStarted === job) status("Không hiển thị được kết quả: " + err.message); }
        }
        return;
      }
      if (j.state === "saving" || j.state === "cancelling") {
        $("stopAnalysis").disabled = true;
        status(j.state === "saving" ? "Phân tích xong, đang lưu…" : "Đang dừng phân tích…");
      } else if (j.state === "queued") {
        status("Đang chờ KataGo…" + job.resumeWarning);
      } else {
        status((job.position ? "Đang phân tích kỹ một thế: " : "Đang phân tích ván: ") +
          j.done + "/" + j.total + " thế cờ." + job.resumeWarning);
      }
      await sleep(1000);
    }
  }

  function watch(id, game, view, position) {
    if (active) {
      api.cancel(active.id).catch(() => {});
      clearSaved(active.id);
    }
    let resumeWarning = "";
    try { saveActiveAnalysis(id, game, undefined, position); }
    catch { resumeWarning = " Trang này chưa lưu được trạng thái nối lại."; }
    active = lastStarted = { id, game, view, position, resumeWarning };
    resultAction(null);
    allowStop(true);
    status("Đang chờ KataGo…" + resumeWarning);
    poll(active);
  }

  function closeDuplicate() { duplicate = null; $("duplicateChoice").hidden = true; }

  async function submitGame(game, depth, visits, force = false) {
    if (submitting) return;
    submitting = true;
    onBusy();
    const view = getView();
    const version = fileVersion;
    closeDuplicate();
    const name = game.name.slice(0, 60) + " · " + depth;
    message("Đang kiểm tra ván cờ…");
    try {
      const { id, existing } = await api.analyze({ size: game.n, komi: game.komi, rules: game.rules, name,
        moves: game.moves, initialStones: game.init, meta: game.meta, visits, force });
      if (existing) {
        if (version !== fileVersion) return;
        duplicate = { game, depth, visits, existing };
        $("duplicateText").textContent = "Đã có ván “" + existing.name + "” ở độ sâu " + visits + ".";
        $("duplicateChoice").hidden = false;
        if (getView() === view) message("Tìm thấy kết quả đã lưu.");
      } else {
        if (typeof id !== "string") throw new Error("Máy chủ không trả ID phân tích.");
        watch(id, game, view);
        if (getView() === view && version === fileVersion) message("Đã gửi ván cờ.");
      }
    } catch (err) {
      if (version === fileVersion) message("Không gửi được ván cờ: " + err.message);
    } finally {
      submitting = false;
      onBusy();
    }
  }

  const fileInput = $("file"), dropZone = $("sgfDrop"), fileName = $("fileName");

  function selectFile(files) {
    if (files.length !== 1) { message("Chọn hoặc thả một tệp SGF mỗi lần."); return; }
    const file = files[0];
    if (!/\.sgf$/i.test(file.name)) { message("Hãy chọn tệp có đuôi .sgf."); return; }
    if (!file.size) { message("Tệp SGF rỗng."); return; }
    if (file.size > MAX_SGF_BYTES) { message("Tệp SGF vượt quá giới hạn 2 MiB."); return; }
    ++fileVersion;
    closeDuplicate();
    selectedFile = file;
    fileName.textContent = fileName.title = file.name;
    $("confirmFile").hidden = $("cancelFile").hidden = false;
    message("Đã chọn “" + file.name + "”.");
  }

  fileInput.onchange = () => {
    if (fileInput.files.length) selectFile(fileInput.files);
    fileInput.value = "";
  };

  const isFileDrag = e => Array.from(e.dataTransfer?.types ?? []).includes("Files");
  let dragDepth = 0;
  const clearDrag = () => {
    dragDepth = 0;
    dropZone.classList.remove("drag-over");
  };
  dropZone.addEventListener("dragenter", e => {
    if (!isFileDrag(e)) return;
    e.preventDefault();
    dragDepth++;
    dropZone.classList.add("drag-over");
  });
  dropZone.addEventListener("dragover", e => {
    if (!isFileDrag(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
    dropZone.classList.add("drag-over");
  });
  dropZone.addEventListener("dragleave", () => {
    if (dragDepth > 0) dragDepth--;
    if (dragDepth === 0) clearDrag();
  });
  dropZone.addEventListener("drop", e => {
    if (!isFileDrag(e) && !e.dataTransfer?.files.length) return;
    e.preventDefault();
    clearDrag();
    selectFile(e.dataTransfer.files);
  });
  document.addEventListener("dragover", e => {
    if (isFileDrag(e) && !dropZone.contains(e.target)) e.preventDefault();
  });
  document.addEventListener("drop", e => {
    if (!isFileDrag(e)) return;
    e.preventDefault();
    clearDrag();
  });
  document.addEventListener("dragend", clearDrag);

  $("cancelFile").onclick = () => {
    ++fileVersion;
    selectedFile = null;
    fileName.textContent = "Chưa chọn tệp";
    fileName.removeAttribute("title");
    $("confirmFile").hidden = $("cancelFile").hidden = true;
    message("Đã huỷ chọn tệp.");
  };
  $("confirmFile").onclick = async () => {
    const file = selectedFile;
    if (!file || submitting) return;
    const version = ++fileVersion, visits = +$("visits").value;
    const depth = $("visits").selectedOptions[0].textContent;
    selectedFile = null;
    $("confirmFile").hidden = $("cancelFile").hidden = true;
    try {
      const bytes = await file.arrayBuffer();
      if (version !== fileVersion) return;
      let sgf;
      try { sgf = new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
      catch { throw new Error("Tệp cần được lưu với mã hóa UTF-8."); }
      const game = buildGame(parseSgf(sgf, file.name));
      if (!Number.isInteger(game.komi * 2))
        throw new Error("KataGo chỉ hỗ trợ komi nguyên hoặc nửa điểm. Tệp ghi komi " + game.komi + ".");
      if (!game.moves.length) throw new Error("Tệp không có nước đi nào.");
      await submitGame(game, depth, visits);
    } catch (err) {
      if (version === fileVersion) message("Không đọc được ván SGF: " + err.message);
    }
  };
  $("duplicateOpen").onclick = () => { const id = duplicate?.existing.id; closeDuplicate(); if (id) openSaved(id); };
  $("duplicateForce").onclick = () => {
    if (duplicate) submitGame(duplicate.game, duplicate.depth, duplicate.visits, true);
  };
  $("duplicateDismiss").onclick = () => { closeDuplicate(); message("Đã bỏ qua ván trùng."); };

  $("stopAnalysis").onclick = async () => {
    const job = active;
    if (!job) return;
    $("stopAnalysis").disabled = true;
    status("Đang yêu cầu huỷ phân tích…");
    try { await api.cancel(job.id); }
    catch (err) {
      if (active !== job) return;
      if (err.status !== 409) $("stopAnalysis").disabled = false;
      status(err.status === 409 ? "Đã qua bước có thể huỷ. Đang kiểm tra kết quả…" : "Không huỷ được: " + err.message);
    }
  };

  try {
    const saved = loadActiveAnalysis();
    if (saved) {
      if (typeof saved.id !== "string" || !saved.game) throw new Error("Trạng thái job không hợp lệ.");
      active = lastStarted = { id: saved.id, game: buildGame(saved.game), view: getView(),
        position: saved.position, resumeWarning: "" };
      allowStop(true);
      status("Đang nối lại phân tích…");
      poll(active);
    }
  } catch (err) {
    clearSaved();
    status("Không khôi phục được trạng thái phân tích: " + err.message);
  }

  return {
    isBusy,
    async analyzePosition(game, turn) {
      if (isBusy()) return;
      submitting = true;
      onBusy();
      const view = getView();
      try {
        const { id } = await api.analyzePosition(game.id, turn);
        if (typeof id !== "string") throw new Error("Máy chủ không trả ID phân tích.");
        watch(id, game, view, { id: game.id, turn });
      } catch (err) {
        status("Không phân tích được thế này: " + err.message);
      } finally {
        submitting = false;
        onBusy();
      }
    },
  };
}
