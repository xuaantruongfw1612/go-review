#!/usr/bin/env python3
"""Máy chủ phân tích ván cờ vây. Chạy: python3 server.py
Chỉ lắng nghe 127.0.0.1 (truy cập qua SSH tunnel). Xem README.md."""
import errno
from http.server import ThreadingHTTPServer

from backend import config, storage
from backend.handler import Handler

PORT_TRIES = 20                          # số cổng thử tối đa, tính từ config.PORT


def open_server():
    """Mở máy chủ ở config.PORT; cổng đang bị chiếm thì thử cổng kế tiếp."""
    last = config.PORT + PORT_TRIES - 1
    for port in range(config.PORT, last + 1):
        try:
            return ThreadingHTTPServer((config.HOST, port), Handler)
        except OSError as e:
            if e.errno != errno.EADDRINUSE:
                raise
            print(f"Cổng {port} đang được dùng", flush=True)
    raise SystemExit(f"Không còn cổng trống từ {config.PORT} đến {last}")


def main():
    storage.init()
    server = open_server()
    print(f"Mở http://{config.HOST}:{server.server_port} (qua SSH tunnel)", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()