# Tạo chapter kèm ảnh và xóa manga

Các thao tác ghi yêu cầu access token của tài khoản ADMIN đang hoạt động.

## Tạo chapter trong một request

`POST /api/v1/mangas/:mangaId/chapters` nhận `multipart/form-data`:

- `number`: chuỗi số chapter, ví dụ `1`, `1.5`.
- `title`: tùy chọn.
- `images`: một hoặc nhiều file JPEG, PNG, WebP; tối đa 100 file, mỗi file 15 MiB, tổng tối đa 100 MiB mỗi request. Lặp lại field `images` để gửi nhiều ảnh.
- `status`: có thể bỏ qua; nếu gửi chỉ nhận `published`.

```bash
curl -X POST "http://localhost:3000/api/v1/mangas/$MANGA_ID/chapters" \
  -H "Authorization: Bearer $ACCESS_TOKEN" \
  -F 'number=1' -F 'title=Chapter 1' \
  -F 'images=@/path/to/001.webp' \
  -F 'images=@/path/to/002.webp'
```

Ảnh được validate toàn bộ rồi sắp tự nhiên theo tên file theo luồng upload hiện có, đánh số page liên tiếp từ 1 và upload R2. Sau upload, một transaction tạo chapter `published` cùng tất cả page `ready`; trả `201` với chapter như API cũ. Đọc ảnh qua `GET /api/v1/mangas/:mangaId/chapters/:chapterId/pages`.

Luồng cũ tạo draft bằng JSON rồi upload/publish từng bước được thay bằng request có body và file ở trên. Thiếu ảnh hoặc `status=draft` trả `400`. Chapter trùng số trả `409` trước khi upload; unique constraint vẫn bảo vệ khi có request đồng thời. Lỗi upload không tạo chapter. Lỗi ghi page rollback chapter và mọi page trong request. Nếu DB báo lỗi sau khi bắt đầu lưu, ảnh được giữ lại và object key được ghi log vì kết quả commit có thể chưa rõ. Các endpoint chỉnh sửa/upload page cho draft cũ vẫn được giữ để xử lý dữ liệu hiện có.

## Xóa manga và dữ liệu con

```bash
curl -X DELETE "http://localhost:3000/api/v1/mangas/$MANGA_ID" \
  -H "Authorization: Bearer $ACCESS_TOKEN"
```

Trả `204` không có body. Transaction khóa manga và chapter, xóa toàn bộ page, chapter, liên kết thể loại và manga. Lỗi DB rollback cả lượt xóa. Manga không tồn tại trả `404`.

Sau khi commit thành công, service kiểm tra lại tham chiếu và xóa object ảnh page trên R2. Lỗi dọn R2 được ghi log cùng object key để xử lý lại; dữ liệu DB đã xóa vẫn trả `204`. Không dọn R2 khi commit lỗi hoặc object còn được tham chiếu. URL bìa được giữ vì có thể là URL bên ngoài hoặc dùng chung.

`DELETE /api/v1/mangas/:mangaId/chapters/:id` cũng xóa page thuộc chapter trong cùng transaction, sau đó dọn ảnh R2; manga được giữ lại. Không cần migration mới cho hai luồng này.
