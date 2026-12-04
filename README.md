# Phân tích ván cờ vây
 
Giao diện web phân tích ván cờ bằng KataGo. Máy chủ chỉ dùng thư viện chuẩn của Python.
 
## Cấu trúc
 
```
go-review/
├── server.py            # điểm vào: python3 server.py
├── backend/
│   ├── config.py        # đường dẫn KataGo, cổng, giới hạn
│   ├── jobs.py          # kiểm tra yêu cầu, chạy KataGo, theo dõi tiến độ
│   ├── storage.py       # lưu / liệt kê / mở / đổi tên / xoá ván đã phân tích
│   └── handler.py       # định tuyến HTTP và phục vụ file tĩnh
├── static/
│   ├── index.html
│   ├── css/style.css
│   └── js/
│       ├── main.js        # nối giao diện với các module
│       ├── api.js         # gọi máy chủ
│       ├── sgf.js         # đọc file SGF
│       ├── go.js          # luật bắt quân, đổi toạ độ SGF/GTP
│       ├── game.js        # dựng thế cờ sau từng nước
│       ├── analysis.js    # điểm mất, mức sai, thống kê
│       ├── board-view.js  # vẽ bàn cờ (có lớp lãnh thổ)
│       ├── graph-view.js  # vẽ đồ thị
│       ├── sgf-export.js  # xuất kỳ phổ SGF kèm nhận xét
│       ├── kifu-pdf.js    # dựng các hình kỳ phổ để xuất PDF
│       ├── pdf.js         # ghi file PDF
│       ├── panels.js      # thông tin nước, thống kê, danh sách
│       ├── saved.js       # danh sách ván đã lưu
│       └── util.js
└── saved/               # tự tạo, mỗi ván một file JSON
```
 
## Chạy
 
```
python3 server.py
```
 
Mở http://127.0.0.1:8080 qua SSH tunnel. Mặc định, server dùng `katago-run.sh` ở thư mục dự án.
Runner này cần KataGo tại `/home/ubuntu/KataGo/cpp/katago`, cấu hình tại
`/home/ubuntu/katago-models/analysis.cfg` và model `b10c384.bin.gz` tại
`/home/ubuntu/katago-models/`. Bạn tự tải model vào vị trí đó trước khi phân tích.

Có thể đổi các đường dẫn bằng biến môi trường `KATAGO_BIN`, `KATAGO_MODEL`,
`KATAGO_CONFIG`; hoặc đặt `KATAGO_CMD` để thay toàn bộ lệnh runner.
 
## Phím tắt
 
← → đi từng nước · Home/End về đầu/cuối · `[` `]` sai lầm trước/sau · Cách để phát/dừng · F tập trung · Esc thoát.
 
## Mức sai (theo điểm mất của một nước)
 
Tốt: dưới 1 · Nước tồi: 1 đến 3 · Sai lầm: 3 đến 6 · Sai lầm lớn: từ 6.
Chỉnh ngưỡng trong `static/js/analysis.js`, chỉnh màu trong `static/css/style.css`.

## Cấu hình thêm

KataGo im lặng quá 600 giây thì bị dừng (đổi bằng `GOREVIEW_IDLE_TIMEOUT`). Máy chủ chỉ nhận
yêu cầu có Host là `127.0.0.1`, `localhost` hoặc `::1` (xem `backend/config.py`).

## Chạy test

Test backend dùng thư viện chuẩn:

```
python3 -m unittest discover -s tests
```

Test SGF và luật cờ chạy trong trình duyệt. Từ thư mục dự án, mở máy chủ tĩnh:

```
python3 -m http.server 8001
```

Sau đó mở `http://127.0.0.1:8001/tests/frontend.html`; trang hiển thị PASS/FAIL cho từng test.

## Chạy phân tích khi đóng tab

Phân tích chạy ở tiến trình máy chủ, không phụ thuộc tab trình duyệt. Có thể đóng tab sau khi
trạng thái phân tích bắt đầu; kết quả sẽ tự lưu khi xong. Mở lại cùng trang trong cùng trình
duyệt để tiếp tục theo dõi. Máy chủ và tiến trình KataGo phải tiếp tục chạy; nếu dừng máy chủ,
job đang chạy sẽ dừng theo.