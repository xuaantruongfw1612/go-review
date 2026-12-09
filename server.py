#!/usr/bin/env python3
"""Máy chủ phân tích ván cờ vây. Chạy: python3 server.py
Chỉ lắng nghe 127.0.0.1. Xem hướng dẫn truy cập từ xa trong README.md."""
import errno
import shlex
import signal
import subprocess
from http.server import ThreadingHTTPServer

from backend import config, jobs, storage
from backend.handler import Handler


def open_server():
    try:
        return ThreadingHTTPServer((config.HOST, config.PORT), Handler)
    except OSError as e:
        if e.errno == errno.EADDRINUSE:
            raise SystemExit(f"Cổng {config.PORT} đang được dùng. Đổi GOREVIEW_PORT và cổng đích nếu bạn dùng chuyển tiếp cổng.") from None
        raise


def handle_sigterm(_sig, _frame):
    raise KeyboardInterrupt


def main():
    if min(config.IDLE_TIMEOUT, config.JOB_TIMEOUT) <= 0:
        raise SystemExit("GOREVIEW_IDLE_TIMEOUT và GOREVIEW_JOB_TIMEOUT phải lớn hơn 0.")
    if config.KATAGO == config.DEFAULT_KATAGO:
        check = subprocess.run([*shlex.split(config.DEFAULT_KATAGO), "--check"], check=False)
        if check.returncode:
            print("KataGo chưa sẵn sàng. Vẫn có thể mở các ván đã lưu.", flush=True)
    storage.init()
    signal.signal(signal.SIGTERM, handle_sigterm)
    with open_server() as server:
        print(f"Địa chỉ nội bộ http://{config.HOST}:{server.server_port}", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
        finally:
            jobs.shutdown()


if __name__ == "__main__":
    main()
