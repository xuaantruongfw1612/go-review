"""Bộ định tuyến HTTP: API JSON và phục vụ file tĩnh trong static/."""
import json
import mimetypes
import os
from http.server import BaseHTTPRequestHandler
from urllib.parse import parse_qs, unquote, urlparse

from . import config, jobs, storage

mimetypes.add_type("text/javascript", ".js")
mimetypes.add_type("text/css", ".css")
MAX_BODY = 5_000_000


class Handler(BaseHTTPRequestHandler):
    server_version = "GoReview/2.0"

    def log_message(self, fmt, *args):
        if "/status" in self.path:       # trình duyệt hỏi tiến độ liên tục, không ghi log
            return
        super().log_message(fmt, *args)

    # ---- gửi phản hồi ----
    def _send(self, code, body, ctype):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        self.wfile.write(body)

    def _json(self, code, obj):
        self._send(code, json.dumps(obj, ensure_ascii=False).encode("utf-8"),
                   "application/json; charset=utf-8")

    def _read_json(self):
        length = int(self.headers.get("Content-Length") or 0)
        if not 0 <= length <= MAX_BODY:
            raise ValueError("kích thước dữ liệu không hợp lệ")
        raw = self.rfile.read(length) if length else b""
        try:
            return json.loads(raw) if raw else {}
        except ValueError:               # gồm cả JSONDecodeError và UnicodeDecodeError
            raise ValueError("dữ liệu gửi lên không phải JSON hợp lệ")

    # ---- chặn trang web khác gọi vào ----
    def _trusted(self):
        """Host phải là máy nội bộ; Origin (nếu có) phải trùng Host."""
        host = self.headers.get("Host") or ""
        try:
            name = urlparse("//" + host).hostname
        except ValueError:
            name = None
        origin = self.headers.get("Origin")
        if name in config.ALLOWED_HOSTS and (origin is None or origin == "http://" + host):
            return True
        self._json(403, {"error": "yêu cầu bị từ chối"})
        return False

    # ---- GET ----
    def do_GET(self):
        if not self._trusted():
            return
        u = urlparse(self.path)
        gid = (parse_qs(u.query).get("id") or [""])[0]
        if u.path == "/status":
            st = jobs.status(gid)
            return self._json(200, st) if st else self._json(404, {"error": "không tìm thấy"})
        if u.path == "/games":
            return self._json(200, storage.list_games())
        if u.path == "/game":
            raw = storage.load_raw(gid)
            if raw is None:
                return self._json(404, {"error": "không tìm thấy"})
            return self._send(200, raw, "application/json; charset=utf-8")
        self._static(u.path)

    def _static(self, url_path):
        rel = unquote(url_path).lstrip("/") or "index.html"
        root = os.path.normpath(config.STATIC_DIR)
        full = os.path.normpath(os.path.join(root, rel))
        if not full.startswith(root + os.sep) or not os.path.isfile(full):
            return self._json(404, {"error": "không tìm thấy"})
        ctype = mimetypes.guess_type(full)[0] or "application/octet-stream"
        if ctype.startswith("text/"):
            ctype += "; charset=utf-8"
        with open(full, "rb") as f:
            self._send(200, f.read(), ctype)

    # ---- POST ----
    def do_POST(self):
        if not self._trusted():
            return
        u = urlparse(self.path)
        gid = (parse_qs(u.query).get("id") or [""])[0]
        route = {"/analyze": self._analyze, "/delete": self._delete,
                 "/rename": self._rename, "/cancel": self._cancel}.get(u.path)
        if route is None:
            return self._json(404, {"error": "không tìm thấy"})
        try:
            route(self._read_json(), gid)
        except ValueError as e:
            self._json(400, {"error": str(e)})

    def _analyze(self, body, _gid):
        self._json(200, {"id": jobs.submit(jobs.validate(body))})

    def _cancel(self, _body, gid):
        if not jobs.cancel(gid):
            return self._json(404, {"error": "không tìm thấy"})
        self._json(200, {"ok": True})

    def _delete(self, _body, gid):
        if not storage.valid_id(gid):
            raise ValueError("id không hợp lệ")
        storage.delete(gid)
        self._json(200, {"ok": True})

    def _rename(self, body, gid):
        name = str(body.get("name") or "").strip()[:config.NAME_MAX] if isinstance(body, dict) else ""
        if not storage.valid_id(gid) or not name:
            raise ValueError("id hoặc tên không hợp lệ")
        if not storage.rename(gid, name):
            return self._json(404, {"error": "không tìm thấy"})
        self._json(200, {"ok": True, "name": name})