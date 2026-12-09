"""Phân tích bằng KataGo: kiểm tra yêu cầu, chạy từng ván một, theo dõi tiến độ."""
import json
import math
import os
import re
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
_QUEUE = {}  # dict giữ thứ tự nhận ván và cho phép xoá trực tiếp khi huỷ
_WORKER = None
_STOPPING = False
_MAX_KEPT = 50                           # số job giữ lại trong bộ nhớ
_PENDING = {"queued", "running", "cancelling", "saving"}
_COORD = re.compile(r"([A-HJ-T])([1-9]|1[0-9])")
_COLUMNS = "ABCDEFGHJKLMNOPQRST"


class AnalysisError(RuntimeError):
    """Thông báo có thể trả về cho trình duyệt."""


def _valid_point(point, size, allow_pass=False):
    if not isinstance(point, str):
        return False
    if allow_pass and point == "pass":
        return True
    m = _COORD.fullmatch(point)
    return bool(m and _COLUMNS.index(m[1]) < size and int(m[2]) <= size)


def _is_move_list(v):
    return isinstance(v, list) and all(
        isinstance(m, list) and len(m) == 2 and m[0] in ("B", "W") and isinstance(m[1], str)
        for m in v)


def validate(body, *, trial=False):
    """Kiểm tra yêu cầu từ trình duyệt; trả về dict sạch hoặc ném ValueError."""
    if not isinstance(body, dict):
        raise ValueError("yêu cầu không hợp lệ")
    try:
        raw_size = body["size"]
        raw_visits = body.get("visits", config.VISITS_DEFAULT)
        size = int(raw_size)
        komi = float(body.get("komi", 6.5))
        visits = int(raw_visits)
    except (KeyError, TypeError, ValueError, OverflowError):
        raise ValueError("yêu cầu không hợp lệ")
    if any(isinstance(v, bool) or (isinstance(v, float) and not v.is_integer())
           for v in (raw_size, raw_visits)):
        raise ValueError("kích thước bàn và độ sâu phải là số nguyên")
    if isinstance(body.get("komi"), bool) or not math.isfinite(komi) or abs(komi) > 150:
        raise ValueError("komi không hợp lệ")
    if not (komi * 2).is_integer():
        raise ValueError("KataGo chỉ hỗ trợ komi nguyên hoặc nửa điểm")
    moves = body.get("moves")
    init = body.get("initialStones")
    if init is None:
        init = []
    if not _is_move_list(moves) or not _is_move_list(init):
        raise ValueError("danh sách nước đi không hợp lệ")
    if not moves and not trial:
        raise ValueError("ván cờ không có nước đi")
    max_moves = config.TRIAL_MAX_MOVES if trial else config.MAX_MOVES
    if (not (config.MIN_SIZE <= size <= config.MAX_SIZE) or len(moves) > max_moves
            or len(init) > size * size):
        raise ValueError("ván cờ quá lớn")
    if any(not _valid_point(point, size, allow_pass=True) for _, point in moves):
        raise ValueError("tọa độ nước đi không hợp lệ")
    if any(a[0] == b[0] for a, b in zip(moves, moves[1:])):
        raise ValueError("hai nước liên tiếp có cùng màu quân")
    points = [point for _, point in init]
    if any(not _valid_point(point, size) for point in points) or len(points) != len(set(points)):
        raise ValueError("tọa độ quân khởi tạo không hợp lệ hoặc bị trùng")
    rules = body.get("rules", "japanese")
    if rules not in ("japanese", "chinese"):
        raise ValueError("luật cờ chưa được hỗ trợ")
    raw_meta = body.get("meta") if isinstance(body.get("meta"), dict) else {}
    meta = {k: str(raw_meta[k])[:config.NAME_MAX] for k in ("pb", "pw", "dt", "re") if raw_meta.get(k)}
    req = {"size": size, "komi": komi, "moves": moves, "initialStones": init, "rules": rules,
           "visits": max(config.VISITS_MIN, min(config.VISITS_MAX, visits)),
           "name": str(body.get("name") or "")[:config.NAME_MAX], "meta": meta}
    if trial:
        next_player = body.get("nextPlayer")
        if next_player not in ("B", "W") or (moves and next_player == moves[-1][0]):
            raise ValueError("lượt đi của thế thử không hợp lệ")
        compare_previous = body.get("comparePrevious", False)
        if type(compare_previous) is not bool:
            raise ValueError("yêu cầu so sánh điểm không hợp lệ")
        req.update(trial=True, position=len(moves), next_player=next_player, visits=config.TRIAL_VISITS,
                   compare_previous=compare_previous and bool(moves))
    return req


def _analysis_turns(req):
    if "position" not in req:
        return list(range(len(req["moves"]) + 1))
    turn = req["position"]
    return [turn - 1, turn] if req.get("compare_previous") else [turn]


def submit(req):
    """Đưa ván vào hàng đợi, trả về id job."""
    global _WORKER
    with _JOBS_LOCK:
        if _STOPPING:
            raise ValueError("máy chủ đang dừng")
        pending = sum(j["state"] in _PENDING for j in _JOBS.values())
        if pending >= config.MAX_PENDING:
            raise ValueError("đang có quá nhiều ván chờ phân tích, hãy thử lại sau")
        _prune()
        jid = uuid.uuid4().hex[:8]
        while jid in _JOBS or storage.exists(jid):
            jid = uuid.uuid4().hex[:8]
        _JOBS[jid] = {"id": jid, "state": "queued", "res": {}, "error": None, "save_error": None,
                      "total": len(_analysis_turns(req)), "created": time.time()}
        _QUEUE[jid] = req
        if _WORKER is None:
            worker = threading.Thread(target=_work, name="katago-worker", daemon=True)
            try:
                worker.start()
            except RuntimeError:
                del _QUEUE[jid], _JOBS[jid]
                raise ValueError("không khởi động được worker phân tích") from None
            _WORKER = worker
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
    with _JOBS_LOCK:
        j = _JOBS.get(jid)
        if not j:
            return None
        return {"state": j["state"], "done": j.get("done", len(j["res"])), "total": j["total"],
                "res": j["result"] if j["state"] == "done" else [],
                "savedId": j.get("saved_id"), "error": j["error"], "saveError": j["save_error"]}


def cancel(jid):
    """Yêu cầu huỷ và trả về trạng thái sau yêu cầu, hoặc None nếu job không tồn tại."""
    with _JOBS_LOCK:
        job = _JOBS.get(jid)
        return _cancel_locked(job) if job else None


def _cancel_locked(job):
    if job["state"] == "queued":
        _QUEUE.pop(job["id"], None)
        job["state"] = "cancelled"
    elif job["state"] == "running":
        job["state"] = "cancelling"
        if job.get("kill"):
            job["kill"]()
    return job["state"]


def _work():
    global _WORKER
    while True:
        with _JOBS_LOCK:
            if not _QUEUE:
                _WORKER = None
                return
            jid = next(iter(_QUEUE))
            req = _QUEUE.pop(jid)
            job = _JOBS[jid]
        _run(job, req)


def shutdown():
    """Huỷ phân tích còn chạy/chờ, để thao tác lưu đã bắt đầu hoàn tất."""
    global _STOPPING
    with _JOBS_LOCK:
        _STOPPING = True
        worker = _WORKER
        for job in _JOBS.values():
            _cancel_locked(job)
    if worker:
        worker.join()


def _run(job, req):
    with _JOBS_LOCK:
        if job["state"] == "cancelled":
            return
        job["state"] = "running"
    try:
        _analyze(job, req)
        with _JOBS_LOCK:
            if job["state"] == "cancelling":
                return
            result = [job["res"][k] for k in sorted(job["res"])]
            if req.get("trial"):
                result[-1]["analysisVisits"] = req["visits"]
                job.update(state="done", result=result)
                return
            job["state"] = "saving"
        save_error, saved_id = None, None
        try:
            if "position" in req:
                result[0]["analysisVisits"] = req["visits"]
                if storage.save_position(req["source_id"], req["position"], result[0], req["source_key"]):
                    saved_id = req["source_id"]
                else:
                    save_error = "ván đã lưu không còn trong thư viện."
            else:
                saved_id = storage.save(job["id"], req, result)
        except OSError as e:
            print(f"Save failed for job {job['id']}: {e}", flush=True)
            save_error = "không lưu được ván đã phân tích."
        with _JOBS_LOCK:
            job.update(state="done", result=result, saved_id=saved_id, save_error=save_error)
    except Exception as e:
        with _JOBS_LOCK:
            if job["state"] != "cancelling":
                job["state"] = "error"
                job["error"] = str(e) if isinstance(e, AnalysisError) else "không chạy được phân tích."
        if not isinstance(e, AnalysisError):
            print(f"Analysis failed for job {job['id']}: {e}", flush=True)
    finally:
        with _JOBS_LOCK:
            if job["state"] == "cancelling":
                job["state"] = "cancelled"
            job["done"] = len(job["res"])
            job["res"].clear()


def _number(value, lo=-math.inf, hi=math.inf):
    return type(value) in (int, float) and lo <= value <= hi and math.isfinite(value)


def _entry(response, size, side, played, trial):
    root = response["rootInfo"]
    wr, lead = root["winrate"], root["scoreLead"]
    if not _number(wr, 0, 1) or not _number(lead):
        raise AnalysisError("KataGo trả về xác suất thắng hoặc chênh lệch điểm không hợp lệ.")
    suggestions = response.get("moveInfos", [])
    if not isinstance(suggestions, list):
        raise AnalysisError("KataGo trả về danh sách gợi ý không hợp lệ.")
    best = suggestions[0]["move"] if suggestions else None
    if best is not None and not _valid_point(best, size, allow_pass=True):
        raise AnalysisError("KataGo trả về tọa độ gợi ý không hợp lệ.")
    entry = {"wr": wr, "lead": lead, "best": best}
    scored = {}
    for suggestion in suggestions:
        if not isinstance(suggestion, dict):
            continue
        move, rate, score, line = (suggestion.get(k) for k in ("move", "winrate", "scoreLead", "pv"))
        if not _valid_point(move, size, allow_pass=True) or not _number(rate, 0, 1) or not _number(score):
            continue
        scored.setdefault(move, (rate, score, line))
    if scored:
        # KataGo báo điểm theo góc nhìn Đen, kể cả khi đang đến lượt Trắng.
        def mover_score(move):
            return scored[move][1] * (1 if side == "B" else -1)

        moves = list(scored)
        if trial:
            best = max(moves, key=mover_score)
            moves.remove(best)
            moves.insert(0, best)
            entry.update(best=best, comparisonLead=scored[best][1])
        if played in scored:
            entry["playedLead"] = scored[played][1]
        extra = sorted((move for move in moves[config.CANDIDATE_COUNT:] if move not in (played, "pass")),
                       key=mover_score)[:config.EXTRA_CANDIDATE_COUNT]
        entry["candidates"] = [_candidate(move, *scored[move], size) for move in moves[:config.CANDIDATE_COUNT]]
        entry["candidates"].extend({**_candidate(move, *scored[move], size), "extra": True} for move in extra)
    if "ownership" in response:
        own = response["ownership"]
        if (not isinstance(own, list) or len(own) != size * size
                or not all(_number(v, -1, 1) for v in own)):
            raise AnalysisError("KataGo trả về dữ liệu lãnh thổ không hợp lệ.")
        entry["own"] = [round(v * 100) for v in own]
    return entry


def _candidate(move, rate, score, line, size):
    pv = [move]
    if isinstance(line, list) and line and line[0] == move:
        for point in line[1:12]:
            if not _valid_point(point, size, allow_pass=True):
                break
            pv.append(point)
    return {"move": move, "wr": rate, "lead": score, "line": pv}


def _analyze(job, req):
    """Chạy KataGo cho một ván; kết quả ghi dần vào job["res"]."""
    moves, size = req["moves"], req["size"]
    n, trial = len(moves), req.get("trial", False)
    turns = _analysis_turns(req)
    compare_previous = req.get("compare_previous", False)
    previous_id = job["id"] + "-before"
    q = {"id": job["id"], "moves": moves, "initialStones": req["initialStones"],
         "rules": req["rules"], "komi": req["komi"], "initialPlayer": moves[0][0] if moves else req["next_player"],
         "boardXSize": size, "boardYSize": size,
         "analyzeTurns": turns, "maxVisits": req["visits"],
         "includeOwnership": "position" not in req,
         # giao diện coi winrate/scoreLead/ownership là của Đen, không phụ thuộc file cfg
         "overrideSettings": {"reportAnalysisWinratesAs": "BLACK"}}
    if trial:
        q["overrideSettings"]["numSearchThreads"] = config.TRIAL_SEARCH_THREADS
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

        started = last_progress = time.monotonic()
        deadline = started + (min(config.JOB_TIMEOUT, config.TRIAL_TIMEOUT) if trial else config.JOB_TIMEOUT)
        finished = False
        timeout_error = None
        monitor = threading.Condition()

        def watch_progress():
            nonlocal timeout_error
            with monitor:
                while not finished:
                    idle_until = last_progress + config.IDLE_TIMEOUT
                    remaining = min(deadline, idle_until) - time.monotonic()
                    if remaining <= 0:
                        timeout_error = ("Ván vượt thời gian phân tích tối đa, đã dừng."
                                         if deadline <= idle_until else
                                         "KataGo không trả kết quả mới, đã dừng.")
                        kill()
                        return
                    monitor.wait(remaining)

        watchdog = threading.Thread(target=watch_progress, name="katago-watchdog", daemon=True)
        watchdog_started = False
        try:
            with _JOBS_LOCK:
                if job["state"] == "cancelling":
                    return
                job["kill"] = kill
            watchdog.start()
            watchdog_started = True
            if compare_previous:
                # Dùng cùng một engine, chạy hai thế nối tiếp để mỗi thế giữ đúng số luồng đã đặt.
                p.stdin.write(json.dumps({**q, "id": previous_id, "analyzeTurns": [turns[0]]}) + "\n")
                p.stdin.flush()
            else:
                p.stdin.write(json.dumps(q) + "\n")
                p.stdin.close()
            for line in p.stdout:
                if not line.lstrip().startswith("{"):
                    continue
                r = json.loads(line)
                if "error" in r:
                    print(f"KataGo rejected job {job['id']}: {r['error']}", flush=True)
                    raise AnalysisError("KataGo từ chối ván cờ. Kiểm tra nước đi và luật đã chọn.")
                if r.get("isDuringSearch") is True or ("warning" in r and "rootInfo" not in r):
                    continue
                turn = r.get("turnNumber")
                is_previous = compare_previous and turn == turns[0]
                expected_id = previous_id if is_previous else job["id"]
                if r.get("id") != expected_id or type(turn) is not int or turn not in turns:
                    raise AnalysisError("KataGo trả về lượt phân tích không hợp lệ.")
                side, played = moves[turn] if turn < n else (r["rootInfo"].get("currentPlayer"), None)
                if trial and not is_previous:
                    side = req["next_player"]
                elif side not in ("B", "W"):
                    side = "W" if n and moves[-1][0] == "B" else "B"
                entry = _entry(r, size, side, played, trial)
                with _JOBS_LOCK:
                    if job["state"] == "cancelling":
                        return
                    if turn in job["res"]:
                        raise AnalysisError("KataGo trả về lượt phân tích bị trùng.")
                    job["res"][turn] = entry
                with monitor:
                    last_progress = time.monotonic()
                if is_previous:
                    p.stdin.write(json.dumps({**q, "analyzeTurns": [turns[-1]]}) + "\n")
                    p.stdin.close()
            code = p.wait()
            with monitor:
                finished = True
                monitor.notify()
            if timeout_error:
                raise AnalysisError(timeout_error)
            if code == 78:
                raise AnalysisError("KataGo chưa sẵn sàng. Kiểm tra chương trình, model và cấu hình.")
            if code != 0:
                raise AnalysisError("KataGo dừng bất thường. Xem log máy chủ để biết chi tiết.")
            if job["res"].keys() != set(turns):
                raise AnalysisError("KataGo trả về thiếu kết quả.")
        except Exception as e:
            if p.poll() is None:
                kill()
                p.wait()
            with _JOBS_LOCK:
                if job["state"] == "cancelling":
                    return
            err.seek(max(0, os.fstat(err.fileno()).st_size - 2000))
            tail = err.read(2000).decode("utf-8", "replace").strip().splitlines()[-3:]
            print(f"KataGo job {job['id']}: {e}; {' / '.join(tail)}", flush=True)
            if timeout_error:
                raise AnalysisError(timeout_error) from None
            if isinstance(e, AnalysisError):
                raise
            raise AnalysisError("Dữ liệu hoặc tiến trình KataGo không hợp lệ. Xem log máy chủ.") from None
        finally:
            with monitor:
                finished = True
                monitor.notify()
            if watchdog_started:
                watchdog.join()
            with _JOBS_LOCK:
                job.pop("kill", None)
            if p.poll() is None:
                kill()
                p.wait()
            if not p.stdin.closed:
                try:
                    p.stdin.close()
                except OSError:
                    pass
            p.stdout.close()
