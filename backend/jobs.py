"""Phân tích bằng KataGo: kiểm tra yêu cầu, chạy từng ván một, theo dõi tiến độ."""
import json
import math
import os
import shlex
import signal
import subprocess
import tempfile
import threading
import time
import uuid

from . import config, storage

_JOBS = {}
_JOBS_LOCK = threading.Lock()
_RUN_LOCK = threading.Lock()             # mỗi lần chỉ phân tích một ván
_MAX_KEPT = 50                           # số job giữ lại trong bộ nhớ


def _is_move_list(v):
    return isinstance(v, list) and all(
        isinstance(m, list) and len(m) == 2 and m[0] in ("B", "W") and isinstance(m[1], str)
        for m in v)


def validate(body):
    """Kiểm tra yêu cầu từ trình duyệt; trả về dict sạch hoặc ném ValueError."""
    if not isinstance(body, dict):
        raise ValueError("yêu cầu không hợp lệ")
    try:
        size = int(body["size"])
        komi = float(body.get("komi", 6.5))
        visits = int(body.get("visits", config.VISITS_DEFAULT))
    except (KeyError, TypeError, ValueError, OverflowError):
        raise ValueError("yêu cầu không hợp lệ")
    if not math.isfinite(komi) or abs(komi) > 150:
        raise ValueError("komi không hợp lệ")
    moves = body.get("moves")
    init = body.get("initialStones") or []
    if not _is_move_list(moves) or not _is_move_list(init):
        raise ValueError("danh sách nước đi không hợp lệ")
    if not moves:
        raise ValueError("ván cờ không có nước đi")
    if (not (config.MIN_SIZE <= size <= config.MAX_SIZE) or len(moves) > config.MAX_MOVES
            or len(init) > size * size):
        raise ValueError("ván cờ quá lớn")
    rules = body.get("rules")
    raw_meta = body.get("meta") if isinstance(body.get("meta"), dict) else {}
    meta = {k: str(raw_meta[k])[:config.NAME_MAX] for k in ("pb", "pw", "dt", "re") if raw_meta.get(k)}
    return {"size": size, "komi": komi, "moves": moves, "initialStones": init,
            "rules": rules if rules in ("japanese", "chinese") else "japanese",
            "visits": max(config.VISITS_MIN, min(config.VISITS_MAX, visits)),
            "name": str(body.get("name") or "")[:config.NAME_MAX], "meta": meta}


def submit(req):
    """Đưa ván vào hàng đợi, trả về id job."""
    jid = uuid.uuid4().hex[:8]
    job = {"id": jid, "state": "queued", "res": {}, "error": None, "save_error": None,
           "total": len(req["moves"]) + 1, "created": time.time()}
    with _JOBS_LOCK:
        pending = sum(j["state"] in ("queued", "running") for j in _JOBS.values())
        if pending >= config.MAX_PENDING:
            raise ValueError("đang có quá nhiều ván chờ phân tích, hãy thử lại sau")
        _prune()
        _JOBS[jid] = job
    threading.Thread(target=_run, args=(job, req), daemon=True).start()
    return jid


def _prune():
    if len(_JOBS) < _MAX_KEPT:
        return
    done = sorted((j for j in _JOBS.values() if j["state"] in ("done", "error", "cancelled")),
                  key=lambda j: j["created"])
    for j in done[:len(_JOBS) - _MAX_KEPT + 1]:
        _JOBS.pop(j["id"], None)


def status(jid):
    """Trạng thái job cho trình duyệt, hoặc None nếu không có."""
    j = _JOBS.get(jid)
    if not j:
        return None
    res = [j["res"][k] for k in sorted(j["res"])] if j["state"] == "done" else []
    return {"state": j["state"], "done": len(j["res"]), "total": j["total"],
            "res": res, "error": j["error"], "saveError": j.get("save_error")}


def cancel(jid):
    """Huỷ ván đang chờ hoặc đang chạy. Trả về False nếu không có job này."""
    with _JOBS_LOCK:
        job = _JOBS.get(jid)
        if not job:
            return False
        if job["state"] in ("queued", "running"):
            job["state"] = "cancelled"
            if job.get("kill"):
                job["kill"]()
    return True


def _run(job, req):
    with _RUN_LOCK:
        with _JOBS_LOCK:
            if job["state"] == "cancelled":
                return
            job["state"] = "running"
        try:
            _analyze(job, req)
            with _JOBS_LOCK:
                if job["state"] == "cancelled":
                    return
            try:                          # lưu trước khi báo "done" để danh sách luôn có ván mới
                storage.save(job["id"], req, [job["res"][k] for k in sorted(job["res"])])
            except OSError as e:
                job["save_error"] = "không lưu được ván đã phân tích."
                print(f"Save failed for job {job['id']}: {e}", flush=True)
            with _JOBS_LOCK:
                if job["state"] != "cancelled":
                    job["state"] = "done"
        except Exception as e:
            with _JOBS_LOCK:
                if job["state"] != "cancelled":
                    job["state"], job["error"] = "error", str(e)


def _analyze(job, req):
    """Chạy KataGo cho một ván; kết quả ghi dần vào job["res"]."""
    n = len(req["moves"])
    q = {"id": job["id"], "moves": req["moves"], "initialStones": req["initialStones"],
         "rules": req["rules"], "komi": req["komi"],
         "boardXSize": req["size"], "boardYSize": req["size"],
         "analyzeTurns": list(range(n + 1)), "maxVisits": req["visits"],
         "includeOwnership": True,
         # giao diện coi winrate/scoreLead/ownership là của Đen, không phụ thuộc file cfg
         "overrideSettings": {"reportAnalysisWinratesAs": "BLACK"}}
    timed_out = threading.Event()

    # stderr ghi ra file tạm (không bị đầy ống) để còn biết vì sao KataGo lỗi
    with tempfile.TemporaryFile() as err:
        # phiên riêng để kill được cả KataGo, không chỉ script bọc ngoài
        p = subprocess.Popen(shlex.split(config.KATAGO), stdin=subprocess.PIPE,
                             stdout=subprocess.PIPE, stderr=err, text=True,
                             start_new_session=True)

        def kill():
            try:
                os.killpg(p.pid, signal.SIGKILL)
            except (ProcessLookupError, PermissionError):
                pass

        def expire():
            timed_out.set()
            kill()

        def watchdog():
            t = threading.Timer(config.IDLE_TIMEOUT, expire)
            t.daemon = True
            t.start()
            return t

        timer = watchdog()
        try:
            with _JOBS_LOCK:
                job["kill"] = kill
                if job["state"] == "cancelled":
                    return
            p.stdin.write(json.dumps(q) + "\n")
            p.stdin.close()              # KataGo tự thoát sau khi trả hết kết quả
            for line in p.stdout:
                timer.cancel()
                timer = watchdog()
                if not line.startswith("{"):
                    continue
                r = json.loads(line)
                if "error" in r:
                    raise RuntimeError(r["error"])
                if "rootInfo" not in r:  # ví dụ dòng chỉ chứa "warning"
                    continue
                mi = r.get("moveInfos") or [{}]
                entry = {"wr": r["rootInfo"]["winrate"], "lead": r["rootInfo"]["scoreLead"],
                         "best": mi[0].get("move")}
                own = r.get("ownership")
                if own:                   # -100..100 (dương = Đen), làm tròn để file nhẹ
                    entry["own"] = [round(v * 100) for v in own]
                job["res"][r["turnNumber"]] = entry
            p.wait()
            if len(job["res"]) != n + 1:
                raise RuntimeError("KataGo trả về thiếu kết quả")
        except Exception as e:
            kill()
            p.wait()
            if timed_out.is_set():
                raise RuntimeError("KataGo không phản hồi, đã dừng")
            err.seek(0, os.SEEK_END)
            err.seek(max(0, err.tell() - 2000))
            tail = err.read().decode("utf-8", "replace").strip().splitlines()[-3:]
            raise RuntimeError(f"{e}" + (" | KataGo: " + " / ".join(tail) if tail else ""))
        finally:
            timer.cancel()
            with _JOBS_LOCK:
                job.pop("kill", None)
            if p.poll() is None:
                kill()
                p.wait()
            p.stdout.close()