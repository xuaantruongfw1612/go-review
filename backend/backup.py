"""Định dạng sao lưu thư viện và kiểm tra trước khi khôi phục."""
from . import config, jobs, storage

MAX_BYTES = 64 * 1024 * 1024
FORMAT = "go-review-library"


def export_library():
    return {"format": FORMAT, "version": 1, "games": storage.backup_games()}


def _turn(value, count):
    return type(value) is int and 0 <= value <= count


def _turn_key(key, count):
    return (isinstance(key, str) and 1 <= len(key) <= 3 and key.isascii() and key.isdecimal()
            and int(key) <= count and str(int(key)) == key)


def _entry(entry, size):
    if (not isinstance(entry, dict) or not jobs._number(entry.get("wr"), 0, 1)
            or not jobs._number(entry.get("lead"), -1e10, 1e10)):
        return False
    best = entry.get("best")
    if best is not None and not jobs._valid_point(best, size, allow_pass=True):
        return False
    if "playedLead" in entry and not jobs._number(entry["playedLead"], -1e10, 1e10):
        return False
    own = entry.get("own")
    if own is not None and (not isinstance(own, list) or len(own) != size * size
                            or not all(jobs._number(v, -100, 100) for v in own)):
        return False
    candidates = entry.get("candidates", [])
    if not isinstance(candidates, list) or len(candidates) > config.CANDIDATE_COUNT + config.EXTRA_CANDIDATE_COUNT:
        return False
    for candidate in candidates:
        if not isinstance(candidate, dict):
            return False
        move, line = candidate.get("move"), candidate.get("line")
        if (type(candidate.get("extra", False)) is not bool
                or not isinstance(line, list) or not 1 <= len(line) <= 12 or line[0] != move
                or not all(jobs._valid_point(p, size, allow_pass=True) for p in line)
                or not jobs._number(candidate.get("wr"), 0, 1)
                or not jobs._number(candidate.get("lead"), -1e10, 1e10)):
            return False
    return True


def _valid_review(review, count):
    if not isinstance(review, dict) or not _turn(review.get("position", 0), count):
        return False
    turns = review.get("turns", {})
    if not isinstance(turns, dict):
        return False
    return all(_turn_key(k, count) and isinstance(v, dict)
               and isinstance(v.get("note", ""), str) and len(v.get("note", "")) <= 2000
               and type(v.get("marked", False)) is bool
               for k, v in turns.items())


def _validate_game(game):
    if not isinstance(game, dict) or not storage.valid_id(game.get("id")):
        raise ValueError()
    size, moves, init, res = game["size"], game["moves"], game.get("init", []), game["res"]
    if (type(size) is not int or not config.MIN_SIZE <= size <= config.MAX_SIZE
            or not jobs._is_move_list(moves) or not 1 <= len(moves) <= config.MAX_MOVES
            or not jobs._is_move_list(init) or len(init) > size * size
            or not all(jobs._valid_point(p, size, allow_pass=True) for _, p in moves)
            or not all(jobs._valid_point(p, size) for _, p in init)
            or len({p for _, p in init}) != len(init)
            or not jobs._number(game["komi"], -150, 150) or game["rules"] not in ("japanese", "chinese")
            or type(game["visits"]) is not int or not config.VISITS_MIN <= game["visits"] <= config.VISITS_MAX
            or not isinstance(game["name"], str) or len(game["name"]) > config.NAME_MAX
            or type(game["created"]) is not int
            or not isinstance(game.get("meta", {}), dict)
            or not isinstance(res, list) or len(res) != len(moves) + 1
            or not all(_entry(r, size) for r in res)):
        raise ValueError()

    details = game.get("details", {})
    if (not isinstance(details, dict)
            or any(not _turn_key(k, len(moves)) or not _entry(v, size) for k, v in details.items())
            or not _valid_review(game.get("review", {}), len(moves))):
        raise ValueError()


def restore_library(body, apply):
    if (not isinstance(body, dict) or body.get("format") != FORMAT
            or body.get("version") != 1 or not isinstance(body.get("games"), list)):
        raise ValueError("tệp không phải bản sao lưu thư viện go-review phiên bản 1")
    for i, game in enumerate(body["games"], 1):
        try:
            _validate_game(game)
        except (ValueError, TypeError, KeyError):
            raise ValueError(f"ván số {i} trong bản sao lưu không hợp lệ") from None
    return storage.restore_games(body["games"], apply)
