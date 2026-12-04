"""Cấu hình chung. Có thể ghi đè bằng biến môi trường khi cần."""
import os
import shlex

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# Lệnh chạy KataGo; có thể ghi đè bằng KATAGO_CMD.
_RUNNER = os.path.join(ROOT, "katago-run.sh")
KATAGO = os.environ.get("KATAGO_CMD", f"bash {shlex.quote(_RUNNER)}")

HOST = "127.0.0.1"                       # chỉ nghe nội bộ, truy cập qua SSH tunnel
PORT = int(os.environ.get("GOREVIEW_PORT", "8080"))
PORT_TRIES = int(os.environ.get("GOREVIEW_PORT_TRIES", "20"))   # cổng bận thì thử cổng kế tiếp, tối đa chừng này cổng

STATIC_DIR = os.path.join(ROOT, "static")
SAVE_DIR = os.path.join(ROOT, "saved")

MIN_SIZE, MAX_SIZE = 5, 19
MAX_MOVES = 400
VISITS_MIN, VISITS_MAX, VISITS_DEFAULT = 10, 200, 50
NAME_MAX = 80
MAX_PENDING = 5                          # số ván tối đa đang chạy + đang chờ
# KataGo im lặng quá lâu (giây) thì coi như treo
IDLE_TIMEOUT = int(os.environ.get("GOREVIEW_IDLE_TIMEOUT", "600"))
ALLOWED_HOSTS = {"127.0.0.1", "localhost", "::1"}   # tên máy chấp nhận trong header Host