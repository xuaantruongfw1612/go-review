"""Lưu ván đã phân tích: mỗi ván một file JSON trong saved/."""
import json
import os
import re
import threading
import time

from . import config

_ID_RE = re.compile(r"^[0-9a-f]{8}$")   # chặn id lạ (path traversal)
_WRITE_LOCK = threading.Lock()


def init():
    os.makedirs(config.SAVE_DIR, exist_ok=True)


def valid_id(gid):
    return bool(gid) and bool(_ID_RE.match(gid))


def _path(gid):
    return os.path.join(config.SAVE_DIR, gid + ".json")


def _write(gid, data):
    tmp = _path(gid) + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False)
    os.replace(tmp, _path(gid))          # ghi nguyên tử, không bao giờ để file nửa chừng


def save(gid, req, res):
    """req: yêu cầu đã kiểm tra (xem jobs.validate); res: danh sách kết quả từng thế cờ."""
    data = {"id": gid, "name": req["name"] or "Ván không tên",
            "created": int(time.time()), "visits": req["visits"],
            "size": req["size"], "komi": req["komi"], "rules": req["rules"],
            "moves": req["moves"], "init": req["initialStones"], "res": res}
    with _WRITE_LOCK:
        _write(gid, data)


def list_games():
    """Danh sách ván đã lưu (không kèm kết quả chi tiết), mới nhất trước."""
    out = []
    for fn in os.listdir(config.SAVE_DIR):
        if not fn.endswith(".json"):
            continue
        try:
            with open(os.path.join(config.SAVE_DIR, fn), encoding="utf-8") as f:
                d = json.load(f)
            out.append({"id": d["id"], "name": d["name"], "created": d["created"],
                        "visits": d["visits"], "size": d["size"], "moves": len(d["moves"])})
        except (OSError, ValueError, KeyError):
            continue                     # bỏ qua file hỏng
    out.sort(key=lambda x: x["created"], reverse=True)
    return out


def load_raw(gid):
    """Nội dung file JSON của ván, hoặc None nếu không có."""
    if not valid_id(gid):
        return None
    try:
        with open(_path(gid), "rb") as f:
            return f.read()
    except OSError:
        return None


def delete(gid):
    if not valid_id(gid):
        return False
    with _WRITE_LOCK:
        try:
            os.remove(_path(gid))
            return True
        except FileNotFoundError:
            return False


def rename(gid, name):
    if not valid_id(gid):
        return False
    with _WRITE_LOCK:
        try:
            with open(_path(gid), encoding="utf-8") as f:
                data = json.load(f)
        except (OSError, ValueError):
            return False
        data["name"] = name
        _write(gid, data)
        return True
