#!/bin/bash
set -euo pipefail

KATAGO_BIN="${KATAGO_BIN:-/home/ubuntu/KataGo/cpp/katago}"
KATAGO_MODEL="${KATAGO_MODEL:-/home/ubuntu/katago-models/b15c192.bin.gz}"
KATAGO_CONFIG="${KATAGO_CONFIG:-/home/ubuntu/katago-models/analysis.cfg}"

if [[ ! -x "$KATAGO_BIN" ]]; then
    echo "Không tìm thấy KataGo có thể chạy: $KATAGO_BIN (đặt KATAGO_BIN để đổi đường dẫn)" >&2
    exit 1
fi
if [[ ! -f "$KATAGO_MODEL" ]]; then
    echo "Không tìm thấy model: $KATAGO_MODEL (hãy tải model hoặc đặt KATAGO_MODEL)" >&2
    exit 1
fi
if [[ ! -f "$KATAGO_CONFIG" ]]; then
    echo "Không tìm thấy cấu hình KataGo: $KATAGO_CONFIG (đặt KATAGO_CONFIG để đổi đường dẫn)" >&2
    exit 1
fi

exec taskset -c 0,1,2,3 nice -n 10 "$KATAGO_BIN" analysis \
    -model "$KATAGO_MODEL" \
    -config "$KATAGO_CONFIG"
