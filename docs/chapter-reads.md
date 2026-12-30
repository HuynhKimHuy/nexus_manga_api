# Ghi nhận lượt đọc chapter

`POST /api/v1/mangas/:mangaId/chapters/:chapterId/read`

Gọi endpoint khi người dùng bắt đầu đọc chapter. Không gọi theo từng trang ảnh.
Request không cần body; có thể gửi `{}`. Server từ chối các field khác, kể cả
`readerKey`. Endpoint chỉ nhận chapter thuộc đúng manga, đã `published` và có
ít nhất một trang `ready`. Chapter không khả dụng trả `404 CHAPTER_NOT_FOUND`.

## Nhận diện người đọc

- Có `Authorization: Bearer <accessToken>`: dùng tài khoản đã xác thực. Cùng tài
  khoản trên nhiều thiết bị vẫn dùng chung giới hạn; token sai trả `401`, tài khoản
  bị khóa trả `403`. Admin cũng chỉ ghi lượt đọc cho chapter đã xuất bản.
- Không có Authorization: dùng cookie `mangaReader` chứa UUID. Server tự cấp cookie
  khi ghi nhận thành công; cookie tồn tại một năm, `HttpOnly`, `SameSite=Lax`,
  path `/api/v1/mangas`, thêm `Secure` trong production.

Khách cần giữ cookie qua các request. Xóa cookie, đổi trình duyệt hoặc chuyển từ
khách sang đăng nhập tạo danh tính khác. Những request đầu tiên đồng thời khi chưa
có cookie có thể được xem là các khách khác nhau; cần chờ request đầu hoàn thành
để trình duyệt nhận cookie. Đây là lượt xem theo tài khoản/trình duyệt, không phải
số người duy nhất tuyệt đối hay cơ chế chống bot.

## Tích hợp frontend

```ts
async function recordChapterRead(
  mangaId: string,
  chapterId: string,
  accessToken?: string,
): Promise<boolean> {
  const response = await fetch(
    `/api/v1/mangas/${mangaId}/chapters/${chapterId}/read`,
    {
      method: 'POST',
      credentials: 'include',
      headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {},
    },
  );
  if (!response.ok) throw new Error(`Record read failed: ${response.status}`);
  const result = await response.json();
  return result.data.counted;
}
```

Ví dụ này dùng đường dẫn tương đối qua cùng origin hoặc reverse proxy. Nếu gọi
API khác origin, cần cấu hình CORS cho origin frontend và cho phép credentials.
Cookie `SameSite=Lax` yêu cầu frontend/API cùng site để dùng trong fetch.

HTTP `200` trả envelope chuẩn của dự án, trong đó:

```json
{ "data": { "counted": true } }
```

`counted: true` nghĩa là đã thêm event và tăng `tbl_mangas.views` một lần.
`counted: false` nghĩa là chưa đủ 30 phút từ lượt được tính gần nhất của cùng
người đọc/chapter; không ghi event mới và không gia hạn thời gian chờ.
Lượt xem không làm thay đổi `manga.updatedAt`.

## Database và kiểm thử

Chạy `npm run migration:run` trước khi dùng endpoint. Migration tạo bảng
`tbl_chapter_read_events` và index `(chapter_id, reader_key, created_at)`.
Service dùng transaction cùng khóa PostgreSQL theo người đọc/chapter để tuần tự
hóa request trùng; ghi event và tăng counter cùng commit hoặc rollback.

E2E nằm trong `test/chapter-reads.e2e-spec.ts`, chạy với PostgreSQL 18 riêng có tên
database kết thúc bằng `_test`. Cung cấp biến môi trường test như CI rồi chạy:

```sh
RUN_DB_TESTS=1 NODE_ENV=test npm run test:e2e -- test/chapter-reads.e2e-spec.ts
```

Bộ test kiểm tra cookie, xác thực, giới hạn 30 phút, nhiều request đồng thời,
chapter không khả dụng, tăng views và rollback thật trong PostgreSQL.
