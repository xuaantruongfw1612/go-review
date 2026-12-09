"""Lưu ván đã phân tích: mỗi ván một file JSON trong saved/."""
import hashlib
import json
import os
import re
import threading
import time
import uuid

from . import config

_ID_RE = re.compile(r"^[0-9a-f]{8}$")   # chặn id lạ (path traversal)
_WRITE_LOCK = threading.Lock()


def init():
    os.makedirs(config.SAVE_DIR, exist_ok=True)


def valid_id(gid):
    return isinstance(gid, str) and bool(_ID_RE.fullmatch(gid))


def _path(gid):
    return os.path.join(config.SAVE_DIR, gid + ".json")


def exists(gid):
    return valid_id(gid) and os.path.exists(_path(gid))


def _write(gid, data):
    tmp = _path(gid) + ".tmp"
    try:
        with open(tmp, "w", encoding="utf-8", errors="backslashreplace") as f:
            json.dump(data, f, ensure_ascii=False)
        os.replace(tmp, _path(gid))
    finally:
        try:
            os.unlink(tmp)
        except OSError:
            pass


def _unused_id(gid):
    while exists(gid):
        gid = uuid.uuid4().hex[:8]
    return gid


def _fingerprint(size, komi, rules, moves, init):
    """Dấu vân tay của ván cờ (không phụ thuộc tên), để nhận ra cùng một ván."""
    raw = json.dumps([int(size), float(komi), rules, moves, sorted(init)], sort_keys=True)
    return hashlib.sha1(raw.encode("utf-8")).hexdigest()


def _saved_games():
    for fn in os.listdir(config.SAVE_DIR):
        if not fn.endswith(".json") or not valid_id(fn[:-5]):
            continue
        data = read_game(fn[:-5])
        if data and data.get("id") == fn[:-5]:
            yield data


def read_game(gid):
    if not valid_id(gid):
        return None
    try:
        with open(_path(gid), encoding="utf-8") as f:
            data = json.load(f)
    except (OSError, ValueError):
        return None
    return data if isinstance(data, dict) else None


def game_key(game):
    return (_fingerprint(game["size"], game["komi"], game["rules"], game["moves"],
                         game.get("init", [])), game["visits"])


def _matching_game(req):
    key = (_fingerprint(req["size"], req["komi"], req["rules"], req["moves"], req["initialStones"]),
           req["visits"])
    for data in _saved_games():
        try:
            if game_key(data) == key:
                return data
        except (ValueError, KeyError, TypeError):
            continue
    return None


def find_match(req):
    with _WRITE_LOCK:
        match = _matching_game(req)
        return {"id": match["id"], "name": match["name"]} if match else None


def save(gid, req, res):
    """Lưu kết quả. Cùng ván + cùng độ sâu đã có thì ghi đè bản đó (giữ id và tên)."""
    data = {"id": gid, "name": req["name"] or "Ván không tên",
            "created": int(time.time()), "visits": req["visits"],
            "size": req["size"], "komi": req["komi"], "rules": req["rules"],
            "moves": req["moves"], "init": req["initialStones"], "meta": req["meta"], "res": res}
    with _WRITE_LOCK:
        old = _matching_game(req)
        if old:
            data["id"], data["name"] = old["id"], old["name"]
            for field in ("review", "details"):
                if field in old:
                    data[field] = old[field]
        else:
            data["id"] = _unused_id(gid)
        _write(data["id"], data)
    return data["id"]


def save_position(gid, turn, result, source_key):
    with _WRITE_LOCK:
        game = read_game(gid)
        if game is None or game_key(game) != source_key:
            return False
        game.setdefault("details", {})[str(turn)] = result
        _write(gid, game)
        return True


def update_review(gid, patch):
    """Chỉ cập nhật trường được gửi để ghim, ghi chú và vị trí xem độc lập."""
    if not isinstance(patch, dict) or not patch or patch.keys() - {"position", "turn", "note", "marked"}:
        raise ValueError("dữ liệu ghi chú hoặc vị trí không hợp lệ")
    if bool(patch.keys() & {"note", "marked"}) != ("turn" in patch):
        raise ValueError("ghi chú hoặc dấu ghim cần gắn với một thế cờ")
    with _WRITE_LOCK:
        game = read_game(gid)
        if game is None:
            return None
        for key in ("position", "turn"):
            if key in patch and (type(patch[key]) is not int or not 0 <= patch[key] <= len(game["moves"])):
                raise ValueError("vị trí nước đi không hợp lệ")
        if "note" in patch and (not isinstance(patch["note"], str) or len(patch["note"]) > 2000):
            raise ValueError("ghi chú phải có tối đa 2000 ký tự")
        if "marked" in patch and type(patch["marked"]) is not bool:
            raise ValueError("giá trị đánh dấu không hợp lệ")

        review = game.setdefault("review", {})
        if "position" in patch:
            review["position"] = patch["position"]
        if "turn" in patch:
            turn = str(patch["turn"])
            entry = review.setdefault("turns", {}).setdefault(turn, {})
            if "note" in patch:
                if patch["note"].strip():
                    entry["note"] = patch["note"].strip()
                else:
                    entry.pop("note", None)
            if "marked" in patch:
                if patch["marked"]:
                    entry["marked"] = True
                else:
                    entry.pop("marked", None)
            if not entry:
                review["turns"].pop(turn)
        _write(gid, game)
        return review


def backup_games():
    with _WRITE_LOCK:
        return list(_saved_games())


def restore_games(games, apply):
    """Bỏ qua ván trùng và cấp ID mới nếu ID trong bản sao đang được dùng."""
    counts = {"added": 0, "skipped": 0, "remaining": 0}
    with _WRITE_LOCK:
        existing = set()
        for data in _saved_games():
            try:
                existing.add(game_key(data))
            except (ValueError, KeyError, TypeError):
                continue
        for i, game in enumerate(games):
            key = game_key(game)
            if key in existing:
                counts["skipped"] += 1
                continue
            if apply:
                gid = _unused_id(game["id"])
                try:
                    _write(gid, {**game, "id": gid})
                except OSError as e:
                    print(f"Library restore stopped at {gid}: {e}", flush=True)
                    counts["remaining"] = len(games) - i
                    break
            counts["added"] += 1
            existing.add(key)
    return counts


def list_games():
    """Danh sách ván đã lưu (không kèm kết quả chi tiết), mới nhất trước."""
    out = []
    for d in _saved_games():
        try:
            out.append({"id": d["id"], "name": d["name"], "created": d["created"],
                        "visits": d["visits"], "size": d["size"], "moves": len(d["moves"])})
        except (OSError, ValueError, KeyError, TypeError):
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
        data = read_game(gid)
        if data is None:
            return False
        data["name"] = name
        _write(gid, data)
        return True
