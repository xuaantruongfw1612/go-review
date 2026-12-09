"""Cấu hình chung. Có thể ghi đè bằng biến môi trường khi cần."""
import os
import shlex

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# Lệnh chạy KataGo; có thể ghi đè bằng KATAGO_CMD.
_RUNNER = os.path.join(ROOT, "katago-run.sh")
DEFAULT_KATAGO = f"bash {shlex.quote(_RUNNER)}"
KATAGO = os.environ.get("KATAGO_CMD", DEFAULT_KATAGO)

HOST = "127.0.0.1"                       # chỉ nghe trên loopback
PORT = int(os.environ.get("GOREVIEW_PORT", "8082"))

STATIC_DIR = os.path.join(ROOT, "static")
SAVE_DIR = os.environ.get("GOREVIEW_SAVE_DIR", os.path.join(ROOT, "saved"))

MIN_SIZE, MAX_SIZE = 5, 19
MAX_MOVES = 400
VISITS_MIN, VISITS_MAX, VISITS_DEFAULT = 10, 200, 50
TRIAL_VISITS = 24
TRIAL_SEARCH_THREADS = 4
TRIAL_MAX_MOVES = 1000
TRIAL_TIMEOUT = 30
CANDIDATE_COUNT = 3
EXTRA_CANDIDATE_COUNT = 2
NAME_MAX = 80
MAX_PENDING = 5                          # số ván tối đa đang chạy + đang chờ
# KataGo im lặng quá lâu (giây) thì coi như treo
IDLE_TIMEOUT = int(os.environ.get("GOREVIEW_IDLE_TIMEOUT", "600"))
JOB_TIMEOUT = int(os.environ.get("GOREVIEW_JOB_TIMEOUT", "3600"))
HTTP_TIMEOUT = 15
ALLOWED_HOSTS = {"127.0.0.1", "localhost", "::1"}   # tên máy chấp nhận trong header Host
