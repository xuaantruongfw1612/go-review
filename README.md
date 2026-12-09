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
 
Mở http://127.0.0.1:8080 trên máy chạy go-review. Nếu cổng bận, đặt `GOREVIEW_PORT`.

### Truy cập cá nhân qua Tailscale

Khi dùng SSH port forwarding qua Tailscale, trên máy khách hãy thay
`ten-may-tailscale` và `nguoi-dung` bằng tên máy và tài khoản SSH của bạn:

```sh
ssh -N -L 127.0.0.1:8080:127.0.0.1:8080 nguoi-dung@ten-may-tailscale
```

Sau đó mở http://127.0.0.1:8080 trên máy khách. Nếu đã đặt `GOREVIEW_PORT`,
dùng giá trị đó cho cổng đích (số cuối của tùy chọn `-L`).

[Tailscale Serve](https://tailscale.com/docs/reference/tailscale-cli/serve) có thể chuyển
tiếp HTTPS trong tailnet tới dịch vụ loopback. Với URL Serve, go-review cần hỗ trợ
tường minh Host và Origin HTTPS của địa chỉ `.ts.net`; cấu hình hiện tại chỉ chấp nhận
Host loopback và Origin HTTP tương ứng.

### Cấu hình KataGo

Runner mặc định `katago-run.sh` cần KataGo tại `/home/ubuntu/KataGo/cpp/katago`,
cấu hình tại `/home/ubuntu/katago-models/analysis.cfg` và model
`/home/ubuntu/katago-models/b15c192.bin.gz`.

Có thể đổi các đường dẫn bằng biến môi trường `KATAGO_BIN`, `KATAGO_MODEL`,
`KATAGO_CONFIG`. Đặt `KATAGO_CPU_LIST` để đổi danh sách CPU (mặc định `0,1,2,3`)
hoặc `KATAGO_CPU_LIST=` để dùng danh sách CPU do hệ điều hành cấp.
Chạy `bash katago-run.sh --check` để kiểm tra đường dẫn và CPU trước khi chạy máy chủ.
Máy chủ tự chạy kiểm tra này khi dùng runner mặc định. Nếu KataGo chưa sẵn sàng,
vẫn có thể mở các ván cũ. Nếu đặt `KATAGO_CMD` để thay runner, hãy kiểm tra lệnh tùy chỉnh riêng.

## Đọc và tìm ván

Kéo thả một tệp `.sgf` vào khung nhập hoặc bấm **Chọn tệp SGF**. Sau khi thấy tên
tệp, chọn độ sâu rồi bấm **Phân tích**.

SGF được đọc từ cây đầu tiên, theo nhánh đầu tại mỗi điểm rẽ. Tệp cần dùng UTF-8
hoặc ASCII, dung lượng tối đa 2 MiB, bàn vuông 5–19 và tối đa 400 nước.
Hỗ trợ luật Nhật và Trung Quốc, quân `AB`/`AW` ở nút gốc (kể cả vùng thu gọn),
và `PL` ở nút gốc khi khớp với màu của nước đầu. SGF chỉnh thế giữa ván,
xoá quân bằng `AE`, hoặc dùng luật khác sẽ có thông báo. Khi thiếu `RU` hoặc `KM`,
ứng dụng dùng luật Nhật và komi 6,5 theo thứ tự. Komi có sẵn trong tệp được đọc theo điểm.
KataGo chỉ nhận komi nguyên hoặc nửa điểm. Tệp ghi giá trị khác sẽ có thông báo trước khi gửi phân tích.

Trong **Ván đã phân tích**, có thể kết hợp tìm theo tên (hỗ trợ gõ không dấu),
lọc theo kích thước bàn và độ sâu. Dùng **Xoá bộ lọc** để trở về toàn bộ danh sách.
Khi nhập lại cùng ván ở cùng độ sâu, chọn **Mở ván đã lưu** để xem ngay hoặc
**Phân tích lại** để chạy KataGo và cập nhật kết quả. Việc nhận diện dựa trên
thế cờ và chuỗi nước đi. Điểm đang xem, ghi chú, dấu ghim và kết quả phân tích
riêng từng thế vẫn được giữ khi phân tích lại.

### Xem lại và luyện cờ

- Mở lại ván đã lưu để tiếp tục ở thế đang xem dở. Có thể đọc ván khác trong lúc
  KataGo chạy. Tiến độ và nút dừng nằm ở khung nhập SGF.
- Trong **Phân tích thế cờ**, chọn một phương án của KataGo để phát biến cờ.
  Số trong vòng tròn là chênh lệch điểm ước tính của bên sắp đi so với nước
  đã đánh. Vòng xanh cộng điểm, vòng đỏ mất điểm. Có thể hiện thêm hai nước
  mất điểm mà KataGo đã chấm. Ở thế cuối, điểm được so với thế hiện tại.
  Vòng cam và dòng **Vừa đánh** cho biết mức thay đổi điểm ước tính của bên đi,
  tính từ hai thế trước và sau nước đã đánh.
  Nút **Phân tích kỹ thế này** chạy 200 lượt tìm kiếm cho đúng thế đang xem
  và bổ sung kết quả riêng cho thế đó. Dùng nút này cho những ván cũ thiếu biến.
- Chọn bên Đen hoặc Trắng rồi bấm **Tự đoán nước** để luyện các thế từng mất
  từ 3 điểm. Chọn giao điểm hoặc nhập toạ độ trước khi xem nước gợi ý.
- Rê chuột trên bàn cờ để xem toạ độ, màu quân, số nước, gợi ý của KataGo
  và ghi chú gắn với nước đó nếu có.
- Bấm **Thử nước** tại thế đang xem rồi bấm hoặc chạm lên giao điểm để tự đánh
  luân phiên hai bên. Bạn cũng có thể nhập toạ độ như `D4` và nhấn Enter.
  Dùng **Lùi nước**, **Bỏ lượt** hoặc **Đặt lại** khi thử biến. Bấm **Về ván gốc**
  hoặc Esc để đóng biến tạm và trở về đúng thế ban đầu.
  Gợi ý tự hiện khi vào **Thử nước** và cập nhật sau mỗi nước thử. Tắt
  **Tự gợi ý** nếu muốn tự suy nghĩ rồi bấm **Gợi ý** khi cần. Mỗi yêu cầu dùng 24 lượt
  tìm kiếm với cấu hình 4 luồng. Vòng đỏ ở chế độ này so với nước có điểm
  cao nhất KataGo tìm được, và gợi ý sẽ ẩn khi chuyển sang thế khác.
  Vòng cam ở nước bạn vừa đặt cho biết mức điểm tăng hoặc giảm sau nước đó.
- Trong **Ghi chú và ghim thế cờ**, lưu ghi chú cho thế đang xem hoặc ghim thế
  đó để quay lại nhanh. Ghi chú, ghim và vị trí xem được lưu cùng ván trên máy chủ.
 
## Phím tắt
 
← → đi từng nước · Home/End về đầu/cuối · `[` `]` sai lầm trước/sau · Cách để phát/dừng · F tập trung · Esc thoát.
 
## Mức sai (theo điểm mất của một nước)
 
Tốt: dưới 1 · Nước tồi: 1 đến 3 · Sai lầm: 3 đến 6 · Sai lầm lớn: từ 6.
Chỉnh ngưỡng trong `static/js/analysis.js`, chỉnh màu trong `static/css/style.css`.
Điểm mất là độ giảm ước lượng chênh lệch điểm của bên vừa đi giữa hai thế liên tiếp,
với giá trị thấp nhất là 0. Đồ thị giới hạn phần hiển thị ở ±30 điểm.

## Cấu hình thêm

Mặc định job dừng nếu KataGo không trả thêm thế cờ hợp lệ trong 600 giây
(`GOREVIEW_IDLE_TIMEOUT`) hoặc chạy quá 3.600 giây (`GOREVIEW_JOB_TIMEOUT`).
Máy chủ nhận Host là `127.0.0.1`, `localhost` hoặc `::1`.

## Sao lưu và phục hồi

Kết quả nằm trong `saved/` hoặc thư mục được đặt bằng `GOREVIEW_SAVE_DIR`.
Mục **Sao lưu thư viện** tải một tệp JSON chứa kết quả, ghi chú, dấu ghim và vị trí
đang xem. Khi chọn bản sao để khôi phục, ứng dụng kiểm tra tệp và báo trước số ván
sẽ thêm và số ván trùng sẽ bỏ qua. Bản sao nhập từ giao diện tối đa 64 MiB.

Sao chép các tệp `*.json` sang thư mục sao lưu khi danh sách đã cập nhật xong.
Để kiểm tra bản sao, trỏ `GOREVIEW_SAVE_DIR` vào **bản sao của thư mục sao lưu**,
dùng cổng thử nghiệm riêng và mở một ván trong danh sách. Khi phục hồi vận hành,
giữ lại thư mục hiện tại và trỏ ứng dụng vào thư mục đã xác minh.

## Chạy test

Test backend dùng thư viện chuẩn:

```
python3 -m unittest discover -s tests
```

Test frontend có thể chạy bằng Node.js 22 hoặc mới hơn:

```
node --experimental-default-type=module tests/frontend.js
```

Để chạy cùng bộ test trong trình duyệt, từ thư mục dự án mở máy chủ tĩnh chỉ trên loopback:

```
python3 -m http.server 8001 --bind 127.0.0.1
```

Sau đó mở `http://127.0.0.1:8001/tests/frontend.html`; trang hiển thị PASS/FAIL cho từng test.

## Chạy phân tích khi đóng tab

Phân tích chạy ở tiến trình máy chủ, không phụ thuộc tab trình duyệt. Có thể đóng tab sau khi
trạng thái phân tích bắt đầu và trình duyệt đã ghi được trạng thái. Mở lại đúng địa chỉ
và cổng trong cùng trình duyệt trong khi máy chủ còn giữ trạng thái job để nối lại theo dõi.
Kết quả lưu thành công luôn có trong danh sách ván. Khi máy chủ nhận Ctrl+C hoặc SIGTERM,
các ván đang chờ hoặc đang phân tích bị huỷ, còn thao tác lưu đã bắt đầu được hoàn tất.
Cũng có thể bấm **Dừng phân tích** trước khi ván chuyển sang bước lưu.
