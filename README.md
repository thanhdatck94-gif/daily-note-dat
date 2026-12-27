# Daily Note — Ứng dụng Ghi Chú & Theo Dõi Công Việc Hằng Ngày

Ứng dụng web quản lý ghi chú, sự kiện và công việc hằng ngày, triển khai trực tiếp trên **Cloudflare Workers (Static Assets)** và lưu trữ dữ liệu trên **Cloudflare D1 (SQLite)**.

## Tính năng chính

- **Nhập thông tin**: Tạo đầu mục công việc, sự kiện hoặc ghi chú kèm ngày tháng, giờ, ghi chú chi tiết và đánh dấu **Ưu tiên**.
- **Danh sách theo dõi**: Kiểm tra tiến độ hằng ngày, đánh dấu hoàn thành, lọc theo ngày, trạng thái, phân loại, tìm kiếm và chỉnh sửa/xóa.
- **Tổng quan tháng (Tab riêng ở Sidebar trái)**: Thống kê tổng số công việc, đã hoàn thành, còn lại, tiến độ tháng và danh sách các đầu mục **Ưu tiên hiển thị màu đỏ in đậm**. Hỗ trợ chọn tháng tiến tới / lùi.
- **Lịch tháng**: Biểu đồ lịch theo tháng với nút **Lùi / Tiến** và bộ chọn tháng/năm; hiển thị trực tiếp các đầu mục trong từng ngày (ưu tiên màu đỏ in đậm) và bảng chi tiết công việc khi bấm vào từng ngày.

## Cấu trúc thư mục

```text
├── migrations/
│   └── 0001_init.sql      # Schema bảng tasks cho Cloudflare D1
├── public/
│   ├── index.html         # Giao diện chính (4 tab + sidebar trái)
│   ├── styles.css         # Giao diện responsive & highlight ưu tiên đỏ đậm
│   └── app.js             # Logic frontend kết nối API Worker & fallback localStorage khi xem thử
├── src/
│   └── worker.js          # Cloudflare Worker API (/api/tasks, /api/tasks/summary) + Static Assets
├── package.json
├── wrangler.toml          # Cấu hình Cloudflare Worker + D1 binding
└── README.md
```

## Triển khai trên Cloudflare Workers

Repo triển khai là [thanhdatck94-gif/daily-note-dat](https://github.com/thanhdatck94-gif/daily-note-dat), nhánh `main`. Worker trong Cloudflare phải có tên `daily-note-dat` để khớp với `wrangler.toml`.

### Kết nối GitHub

1. Đăng nhập GitHub bằng `thanhdatck94-gif`. Trong **Settings → Applications → Installed GitHub Apps**, cấu hình ứng dụng Cloudflare để ứng dụng có quyền truy cập repo `daily-note-dat`.
2. Trên Cloudflare, vào **Workers & Pages → daily-note-dat → Settings → Builds**. Dùng **Manage** để kiểm tra quyền. Nếu kết nối trỏ sai hoặc đã mất quyền, dùng **Disconnect** rồi **Connect** lại với repo mới.
3. Chọn nhánh `main`, thư mục gốc `/`, để trống **Build command** và đặt **Deploy command** thành `npx wrangler deploy`. Chạy build lại sau khi GitHub đã có nhánh `main`.

Lỗi **Fetching repository failed** xảy ra trước khi Wrangler chạy. Kiểm tra nhánh và quyền của ứng dụng GitHub trước khi thử lại. [Hướng dẫn tích hợp GitHub của Cloudflare](https://developers.cloudflare.com/workers/ci-cd/builds/git-integration/github-integration/).

### Khởi tạo D1 và kiểm tra

Kiểm tra tên và ID của D1 mới trong Cloudflare. Cả hai phải khớp với cấu hình trong `wrangler.toml`, và Worker truy cập cơ sở dữ liệu qua binding `DB`. Áp dụng migration từ thư mục gốc bằng Wrangler trên đúng tài khoản Cloudflare.

```sh
npm install
npx wrangler login
npx wrangler d1 list
npx wrangler d1 migrations list DB --remote
npm run db:migrate:remote
```

Với D1 đã có bảng hoặc dữ liệu, kiểm tra lịch sử migration trước khi áp dụng. Migration thiết lập schema, còn dữ liệu cũ cần được nhập riêng. Sau khi triển khai thành công, mở `/api/health` và `/api/tasks` trên URL của Worker để xác nhận API và kết nối D1. Khi cần triển khai trực tiếp từ máy đã đăng nhập Cloudflare, chạy `npm run deploy`.

## Kho kiến thức

Mục **Kiến thức** có bốn chủ đề mặc định gồm AutoCAD, IT, Cơ khí và Điện – Tự động hóa. Tạo ghi chú, thêm thẻ, ghim mục hay dùng và đính kèm liên kết hoặc tệp. Ô tìm kiếm tra cứu tiêu đề, nội dung và thẻ.

1. Chạy `npm run db:migrate:remote` trên D1 của ứng dụng để tạo bảng và các chủ đề mặc định.
2. Bật Cloudflare Access cho link đang dùng và giới hạn chính sách **Allow** theo email. Trong **Worker → Settings → Variables and Secrets**, thêm hai giá trị với loại **Secret** gồm `KNOWLEDGE_ACCESS_TEAM` (phần tên trước `.cloudflareaccess.com`) và `KNOWLEDGE_ACCESS_AUD` (giá trị **Application Audience (AUD)** của ứng dụng Access). API Kiến thức xác minh phiên do Cloudflare cấp. [Cloudflare Access cho Workers](https://developers.cloudflare.com/workers/configuration/cloudflare-access/)
3. Để tải tệp lên, tạo bucket R2 riêng tư `daily-note-knowledge`, bỏ chú thích khối `r2_buckets` ở cuối `wrangler.toml` và triển khai lại. Binding `KNOWLEDGE_FILES` dùng chung cho PDF, ảnh JPG/PNG/WebP/GIF và MP4, tối đa 20 MB mỗi tệp. Ghi chú và liên kết dùng được khi chưa kết nối R2. [Cấu hình binding R2](https://developers.cloudflare.com/r2/api/workers/workers-api-usage/)

Khi phát triển cục bộ, chạy `npm run db:migrate:local`, thêm `KNOWLEDGE_LOCAL_DEV=1` vào `.dev.vars` và mở ứng dụng qua `localhost` hoặc `127.0.0.1`. Chỉ dùng biến này cho môi trường cục bộ.
