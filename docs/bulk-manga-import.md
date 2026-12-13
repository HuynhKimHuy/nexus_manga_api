# Bulk Manga Import qua API

Công cụ nhập nội dung từ thư mục ảnh hoặc bộ file **CBZ** vào **một Manga đã tồn tại**. ADMIN tạo manga bằng API trước để lấy `mangaId`; CLI chỉ gửi HTTP đến API, không đọc cấu hình PostgreSQL/R2 và không kết nối trực tiếp hai dịch vụ này.

## Chuẩn bị

- Node.js 24 trở lên, `npm ci` trong repo (có development dependencies, gồm `ts-node`).
- API đã chạy, có cấu hình PostgreSQL/R2 hợp lệ và các migrations hiện tại đã được áp dụng.
- Manga đích đã tồn tại và access token của ADMIN còn hiệu lực.
- Ảnh và đường dẫn nguồn phải truy cập được từ máy/container chạy CLI. CLI chạy ở máy local hoặc container Node.js, không chạy trong container PostgreSQL.

Ví dụ cấu trúc:

```text
Jujutsu-Kaisen/
  Chapter 1/
    1.jpg
    2.jpg
    10.jpg
  002/
    001.webp
    002.webp
  Chapter 2.5/
    001.png
  Chapter 3.cbz
  Chapter 4.5.cbz
```

Mỗi file CBZ ở ngay trong thư mục truyện là một chapter, lấy số từ tên file bỏ đuôi `.cbz` (không phân biệt hoa/thường). Có thể trộn thư mục ảnh và CBZ. Ví dụ `Chapter 3.cbz` và thư mục `003/` trùng số nên bị từ chối trước upload. Không cần giải nén thủ công, không cần đổi tham số CLI; `--path` vẫn trỏ tới thư mục chứa các chapter/CBZ.

## Chạy

Chạy từ thư mục gốc repo. API URL mặc định là `http://localhost:3000/api/v1`. Có thể truyền origin, ví dụ `http://localhost:3000`, CLI sẽ thêm `/api/v1`.

Kiểm tra cấu trúc trước, không cần token và không gửi request nào:

```bash
npm run manga:import -- \
  --manga-id "550e8400-e29b-41d4-a716-446655440000" \
  --path "/path/to/Jujutsu-Kaisen" \
  --concurrency 2 \
  --dry-run
```

Nhập token ở terminal Bash để tránh đưa token vào tham số lệnh:

```bash
read -rs -p 'ADMIN access token: ' MANGA_IMPORT_TOKEN
export MANGA_IMPORT_TOKEN
printf '\n'
export MANGA_IMPORT_API_URL='http://localhost:3000/api/v1'

npm run manga:import -- \
  --manga-id "550e8400-e29b-41d4-a716-446655440000" \
  --path "/path/to/Jujutsu-Kaisen" \
  --concurrency 2
```

Thay UUID ví dụ bằng ID manga thật. Token lấy từ `data.accessToken` của `POST /api/v1/auth/login`. Có thể dùng `--token-file /path/to/admin-token.txt` thay biến môi trường; nội dung file chỉ là token, không thêm `Bearer`. CLI không tự đọc `.env`, không in token, và không lưu token vào report. Không tự refresh token; token hết hạn thì lấy token mới và chạy lại.

Các tùy chọn:

| Tùy chọn            | Mặc định                                      | Ý nghĩa                                                                      |
| ------------------- | --------------------------------------------- | ---------------------------------------------------------------------------- |
| `--manga-id`        | Bắt buộc                                      | UUID của manga đã tạo                                                        |
| `--path`            | Bắt buộc                                      | Thư mục truyện                                                               |
| `--api-url`         | `MANGA_IMPORT_API_URL` hoặc localhost         | Origin hoặc base URL kết thúc `/api/v1`                                      |
| `--token-file`      | `MANGA_IMPORT_TOKEN`                          | File chứa access token ADMIN                                                 |
| `--concurrency`     | `2`                                           | Tối đa 1–8 chapter đồng thời                                                 |
| `--max-request-mib` | `50`                                          | Giới hạn mỗi multipart request, kể cả phần dự phòng headers; tối đa 1000 MiB |
| `--timeout-ms`      | `300000`                                      | Timeout cho mỗi HTTP request, tối đa 3600000 ms                              |
| `--retries`         | `2`                                           | Số lần retry thêm cho GET/429 và số lần poll thêm để đối soát                |
| `--report`          | `manga-import-report-<UUID>-<timestamp>.json` | File JSON mới, phải chưa tồn tại                                             |
| `--dry-run`         | Tắt                                           | Chỉ scan và xuất report, không gọi API                                       |

API URL không được chứa user/password, query string hay fragment. Redirect không được theo để tránh chuyển token sang host khác.

## Scanner và giới hạn

- Nhận `1`, `001`, `Chapter 1`, `Chapter 1.5`, không phân biệt hoa/thường với `Chapter`.
- Dùng schema số chapter hiện tại: số dương, tối đa 6 chữ số nguyên và 2 chữ số thập phân. Chuẩn hóa `001.50` thành `1.5`; `01` và `Chapter 1.00` trùng số sẽ làm preflight thất bại, kèm hai đường dẫn.
- Chapter sắp theo giá trị số; page dùng natural sorting giống backend: `1.jpg`, `2.jpg`, `10.jpg`. CLI truyền tên file số liên tiếp vào multipart để backend giữ đúng thứ tự đã scan.
- Hỗ trợ JPEG (`.jpg`, `.jpeg`), PNG, WebP; nhận diện MIME theo signature bằng validator hiện có thay vì suy từ đuôi file. PNG/WebP bị lưu nhầm đuôi `.jpg` vẫn được nhập với MIME và tên file multipart đúng định dạng thực tế; không đổi file nguồn. Áp dụng cho cả thư mục ảnh và CBZ. Mỗi ảnh phải có 1 byte đến 10 MiB và mỗi chapter tối đa 100 ảnh, đúng giới hạn endpoint.
- Chapter rỗng và thư mục chapter có tên không hợp lệ được báo `skipped-chapter`. File lạ, file ở root, thư mục lồng và symlink con được báo `ignored-file`; không đi theo symlink con.
- Ảnh có đuôi được hỗ trợ nhưng nội dung sai, file rỗng/quá lớn, chapter quá nhiều ảnh hoặc vượt giới hạn request làm **dừng toàn bộ preflight trước mọi request API**. Thư mục không có chapter hợp lệ trả lỗi.
- CBZ được đọc bằng stream qua `yauzl`, dùng lại giới hạn CBZ và validator ảnh của backend: file nén tối đa 100 MiB, tổng ảnh giải nén tối đa 100 MiB, mỗi ảnh tối đa 10 MiB và tối đa 100 ảnh/chapter. Giới hạn request vẫn tính theo **ảnh giải nén**, không theo dung lượng file nén.
- Nhận ảnh trong thư mục lồng bên trong CBZ; sort theo tên file ảnh (basename), rồi đường dẫn entry khi trùng tên. Bỏ qua `ComicInfo.xml`, thư mục, file ẩn và `__MACOSX`, có ghi đường dẫn `file.cbz!/entry` trong report. CBZ không chứa ảnh được hỗ trợ được báo chapter rỗng và bỏ qua.
- CBZ hỏng/CRC sai, entry trùng đường dẫn, đường dẫn ZIP không hợp lệ, symlink, file mã hóa/password, ảnh sai nội dung/quá giới hạn đều làm preflight thất bại trước upload. Không bao giờ dùng đường dẫn entry để ghi file ra đĩa.
- Với thư mục ảnh, scan chỉ đọc metadata và tối đa 12 byte header/ảnh. Với CBZ, scan giải nén từng entry bằng stream để xác minh size, CRC và signature, chỉ giữ buffer theo chunk và 12 byte header; không nạp cả archive/chapter vào RAM và không ghi ảnh tạm trong dry-run. Tổng dung lượng tính theo ảnh được chấp nhận sau giải nén, không tính file bị bỏ qua.

CLI scan toàn bộ trước upload. Không đổi file nguồn trong lúc chạy; CLI kiểm tra lại size/mtime trước mỗi POST và file-backed Blob cũng kiểm tra thay đổi trong lúc đọc. Đây là kiểm tra signature/metadata, không phải giải mã toàn bộ ảnh hoặc kiểm tra hash.

Giới hạn request mặc định 50 MiB gồm tổng ảnh và phần dự phòng multipart. Nếu chapter vượt giới hạn, CLI không chia nó thành nhiều request vì endpoint hiện tại tạo chapter cùng toàn bộ page trong một transaction. Cần tối ưu ảnh hoặc cấu hình `--max-request-mib` cùng giới hạn reverse proxy phù hợp; không được vượt 100 ảnh/chapter hoặc 10 MiB/ảnh.

Ví dụ khi dùng Nginx và giữ giới hạn CLI 50 MiB, cấu hình location tương ứng có thể dùng `client_max_body_size 64m` và timeout proxy phù hợp với upload/R2, ví dụ 300 giây. Đây là cấu hình cần áp dụng ở proxy của môi trường; CLI không sửa proxy. HTTP 413 không retry.

## Flow và transaction

1. Scan và validate toàn bộ cấu trúc, tạo report mới để kiểm tra quyền ghi report.
2. `GET /mangas/:mangaId` xác nhận manga tồn tại; đọc tất cả trang `GET /mangas/:mangaId/chapters?page=...&limit=50` để lấy số chapter đã có.
3. Chapter đã có, kể cả draft, được bỏ qua theo số; không ghi đè, không PATCH, không DELETE.
4. Queue gửi tối đa `concurrency` request `POST /mangas/:mangaId/chapters`. Mỗi request có fields `number`, `title` và các file `images` qua native FormData + `fs.openAsBlob`. Ảnh được stream từ đĩa, không dùng `readFile` để nạp ảnh vào bộ nhớ.
5. API hiện có validate, upload R2 ngoài transaction và gọi `ChapterRepo.createWithPages()` để lưu chapter `published` cùng page `ready` trong một transaction PostgreSQL.
6. Một chapter lỗi không rollback những chapter khác. Cơ chế cleanup R2 hiện tại của backend được giữ nguyên; CLI không có quyền hay chức năng xóa R2.

Backend hiện dùng Multer memory storage nên vẫn giữ ảnh của **những chapter đang nhận** trong RAM. CLI stream được bộ nhiều GB nhờ chia theo chapter; hãy giữ concurrency và giới hạn request phù hợp với RAM của API. Không có transaction kéo dài suốt cả Manga.

Với CBZ, chỉ chapter đã được queue chọn mới được giải nén bằng stream vào thư mục tạm riêng (quyền `0700`, file `0600`, tên số do CLI sinh), sau đó gửi cùng multipart `images` như thư mục ảnh. Kiểm tra lại size/mtime archive và nội dung trước khi POST. Giữ file tạm cho retry/đối soát rồi dọn trong `finally` cả khi thành công, thất bại hoặc hủy có kiểm soát; không thay đổi CBZ gốc. Chapter đã tồn tại không cần giải nén ra đĩa. Cần dung lượng trống ở thư mục tạm hệ điều hành, tối đa khoảng `concurrency × 100 MiB`; có thể đặt `TMPDIR` khi chạy. Nếu process bị kill cưỡng bức hoặc máy tắt, thư mục `nexus-manga-cbz-*` có thể còn lại và cần dọn sau khi chắc chắn không có import đang chạy.

## Retry, kết quả chưa rõ và chạy lại

- GET gặp lỗi mạng, timeout, 408, 429 hoặc 5xx được retry có giới hạn.
- POST bị từ chối rõ ràng với 429 được retry bằng multipart mới. Backoff là 500 ms, 1000 ms, ... theo `--retries`.
- POST 400/401/403/404/409/413/415 không retry. 401/403 dừng lên lịch chapter tiếp theo; tối đa các request đang chạy có thể đã bắt đầu.
- POST timeout, lỗi mạng, 408, 5xx hoặc response thành công không hợp lệ có thể đã commit. CLI poll lại danh sách chapter; nếu thấy chapter published với đúng số lượng, thứ tự, content type và kích thước page thì ghi nhận `imported` với thông báo `Recovered via API`.
- Đối soát chỉ so metadata, không chứng minh nội dung ảnh giống nhau hoặc request nào tạo chapter khi có người import đồng thời. Nếu metadata khác, báo lỗi để kiểm tra thủ công và giữ nguyên dữ liệu.
- Nếu vẫn chưa thấy chapter, ghi `uncertain`, **không tự lặp POST và ngừng lên lịch chapter mới**: không thấy bản ghi chưa chứng minh request cũ đã kết thúc. Việc dừng này tránh tích lũy các upload còn chạy ở server sau timeout, vượt concurrency mong muốn. Các request khác đã chạy được chờ kết thúc; chapter thành công được giữ. Chờ backend xử lý xong rồi chạy lại lệnh cũ. Unique constraint phía API vẫn bảo vệ số chapter khi có request đồng thời.
- Conflict khi request khác vừa tạo cùng số chapter được kiểm tra lại rồi bỏ qua, không ghi đè.

Chạy lại bằng cùng `mangaId` và thư mục nguồn. CLI luôn lấy trạng thái từ API, không phụ thuộc report cũ và chỉ gửi các chapter chưa có. Nếu trước đó dùng `--report`, chọn tên report mới. Chapter tồn tại không được so sánh hay cập nhật bằng CLI này.

Ctrl-C/SIGTERM ngừng lên lịch request mới và hủy các request đang chờ; các kết quả chưa rõ được ghi report nếu tiến trình có thể kết thúc bình thường. SIGKILL/mất điện có thể chỉ để lại report ban đầu; khi đó vẫn có thể chạy lại dựa trên trạng thái API.

## Report và mã thoát

Terminal hiển thị tổng số chapter/page/dung lượng, tiến độ, đường dẫn bị bỏ qua và tổng kết. JSON report chứa kết quả `imported`, `failed`, `uncertain`, `skipped`, `dry-run`, ID chapter, số lần thử, đường dẫn nguồn và ghi chú. Report không chứa token; file mới tạo với quyền `0600` và bản cuối ghi bằng rename. Giữ report ở nơi có dung lượng/quyền ghi phù hợp.

- Exit `0`: hoàn tất hoặc dry-run hợp lệ; chapter có sẵn/bị bỏ qua không làm thất bại lượt nhập.
- Exit `1`: validation/preflight lỗi, API lỗi, hoặc còn chapter `failed`/`uncertain`.
- Exit `130`: bị ngắt trong lúc import và đã kết thúc có kiểm soát.

## Mã nguồn và kiểm thử

Sáu module CLI: `index.ts` (args/config), `folder-scanner.ts` (preflight), `import.service.ts` (API/resume/reconciliation), `upload-queue.ts` (queue/backoff), `manga-import.types.ts`, `import-report.ts`.

Scanner kế thừa quy tắc nhận diện tên chapter và natural sort từ bản nháp trong `scripts/manga-import ` (tên có dấu cách cuối). File `foulder.scanner.ts` hiện gọi scanner chính thức và chuyển kết quả về kiểu `ChapterImport[]` của bản nháp, với `images` là danh sách đường dẫn ảnh. Test kiểm tra contract này; lint cũng kiểm tra CLI mới.

```bash
npm run lint
npm run format:check
npm run typecheck
npm run build
npm test

# Chỉ dùng DB test local đã migrate:
NODE_ENV=test POSTGRES_DB=nexus_manga_test RUN_DB_TESTS=1 \
  node --env-file=.env node_modules/vitest/vitest.mjs run \
  --config vitest.config.e2e.ts
```

Unit/HTTP integration tests dùng file tạm và server localhost: scan, parse, sort, giới hạn ảnh/request, concurrency, retry, timeout thật, auth failure, dry-run CLI thật và bảo vệ report đã tồn tại. E2E opt-in gọi API NestJS qua HTTP, dùng PostgreSQL thật với R2 giả lập để kiểm tra multipart, rollback từng chapter, lost response, auth và chạy lại không trùng. Không có migration mới, endpoint mới hay thay đổi contract hiện tại; không tự commit, push hoặc deploy.

Tham khảo hành vi file-backed Blob: [Node.js fs.openAsBlob](https://nodejs.org/docs/latest-v24.x/api/fs.html#fsopenasblobpath-options).
