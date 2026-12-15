# Genres và featured manga

Flow chính: admin tạo genres qua API, lấy `data.id`, rồi truyền các ID này khi tạo hoặc cập nhật manga. Genres được quản lý độc lập, không phụ thuộc script nhập truyện theo thư mục.

## API

Base URL: `/api/v1`. Các request ghi dùng JSON và `Authorization: Bearer <adminToken>`. API đọc công khai.

| Method | Path                               | Kết quả                                         |
| ------ | ---------------------------------- | ----------------------------------------------- |
| GET    | `/genres`                          | Danh sách genres, sắp theo tên                  |
| POST   | `/genres`                          | Admin tạo genre, trả 201                        |
| PATCH  | `/genres/:id`                      | Admin cập nhật một phần, trả 200                |
| DELETE | `/genres/:id`                      | Admin xóa genre và liên kết với manga, trả 204  |
| POST   | `/mangas`                          | Admin tạo manga với `genreIds`, `isFeatured`    |
| PATCH  | `/mangas/:id`                      | Admin cập nhật genres và featured               |
| GET    | `/mangas` hoặc `/mangas/paginated` | Phân trang, lọc theo genre slug, status, search |
| GET    | `/mangas/featured`                 | Tối đa 10 manga featured                        |

Tạo genre bằng `POST /genres`:

```json
{ "name": "Action", "slug": "action", "description": "Truyện hành động" }
```

`name` được trim, dài 1–100 ký tự. `slug` bắt buộc, dài tối đa 100 ký tự, chỉ chứa chữ thường ASCII, số và dấu gạch nối giữa các nhóm. `description` có thể bỏ qua hoặc gửi `null`. Không nhận field lạ; PATCH phải có ít nhất một field.

Response dùng envelope chung; genre nằm ở `data`, gồm `id`, `name`, `slug`, `description`, `createdAt`, `updatedAt`. Khi đổi tên, slug chỉ đổi nếu gửi field `slug`.

Tạo manga bằng `POST /mangas`, dùng UUID nhận được từ genre:

```json
{
  "title": "Example manga",
  "slug": "example-manga",
  "genreIds": ["<genre UUID>"],
  "isFeatured": true
}
```

Quy tắc `genreIds` khi PATCH manga:

- Bỏ field: giữ nguyên genres.
- Gửi `[]`: gỡ toàn bộ genres.
- Gửi danh sách UUID: thay thế toàn bộ liên kết hiện tại.
- UUID trùng, kể cả khác hoa/thường: chuẩn hóa và chỉ lưu một liên kết.
- UUID không tồn tại: trả 404, không lưu thay đổi nào của manga.

Có thể đọc lại manga để kiểm tra `data.genres`; response trả đầy đủ genre objects. Ví dụ lọc: `GET /mangas/paginated?genre=action&status=ongoing&page=1&limit=10`.

## Tính nhất quán và lỗi

Controller validate input, service xử lý nghiệp vụ, repository ghi PostgreSQL. Unique constraint đảm bảo slug không trùng kể cả khi có request đồng thời. Chỉ lỗi đúng constraint `tbl_genres_slug_key` được chuyển thành `GENRE_SLUG_ALREADY_EXISTS` (409).

Ghi manga cùng genres dùng một transaction và cùng EntityManager; cập nhật quan hệ khóa dòng manga trước khi thay thế. Lỗi ghi DB rollback cả scalar fields và liên kết. Xóa genre chỉ xóa các dòng junction, giữ lại manga. Lọc theo một genre vẫn trả đầy đủ các genres của manga, với tổng số và phân trang chính xác.

| Trường hợp            | HTTP / error code                 |
| --------------------- | --------------------------------- |
| Body sai, PATCH rỗng  | 400 / `VALIDATION_FAILED`         |
| ID trên URL sai UUID  | 400 / `BAD_REQUEST`               |
| Thiếu token           | 401 / `UNAUTHORIZED`              |
| User không phải admin | 403 / `FORBIDDEN`                 |
| Genre không tồn tại   | 404 / `GENRE_NOT_FOUND`           |
| Slug đã tồn tại       | 409 / `GENRE_SLUG_ALREADY_EXISTS` |

Swagger tại `/docs` mô tả schema, quyền truy cập và các lỗi này.

## Migrations và chuẩn bị push

Áp dụng migrations bằng `npm run migration:run` trước khi chạy code mới. `synchronize` và `migrationsRun` vẫn tắt.

Thứ tự: `AddMangaFeature1796959645979`, `CreateTableGenres1796959879991`, `CompleteGenres1796959879992`. Migration cuối mở rộng name/slug lên 100, thêm description/timestamps và đổi FK genre sang ON DELETE CASCADE. Giữ migration bổ sung để hỗ trợ cả DB đã chạy migration genres ban đầu. Rollback về 50 ký tự sẽ thất bại nếu có dữ liệu dài hơn; không tự cắt dữ liệu.

## Kiểm chứng ngày 12/12/2026

- Typecheck và build: pass.
- Unit/HTTP tests: 39 suites với 564 tests pass.
- PostgreSQL 18 local test: 5 suites với 63 E2E tests pass trên database `nexus_manga_test`. Có kiểm tra validation, quyền admin, slug trùng, gắn/gỡ genres, rollback và manga/chapter lifecycle.
- Seed 46 genres trên develop: lần đầu thêm 46, lần chạy lại thêm 0 và giữ nguyên dữ liệu đã có.
- Lint: exit 0, còn 6 warnings có sẵn.
- Format các file thay đổi sẽ commit: pass.

Lượt kiểm chứng này dùng PostgreSQL local, không ghi DB production hoặc gọi R2 thật.
