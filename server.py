#!/usr/bin/env python3
"""Máy chủ phân tích ván cờ vây. Chạy: python3 server.py
Chỉ lắng nghe 127.0.0.1 (truy cập qua SSH tunnel). Xem README.md."""
from http.server import ThreadingHTTPServer

from backend import config, storage
from backend.handler import Handler


def main():
    storage.init()
    print(f"Mở http://{config.HOST}:{config.PORT} (qua SSH tunnel)")
    ThreadingHTTPServer((config.HOST, config.PORT), Handler).serve_forever()


if __name__ == "__main__":
    main()
