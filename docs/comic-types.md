# Loại truyện

`comicType` là phân loại riêng của truyện, độc lập với các thể loại nội dung trong
`genres`. Mỗi truyện có một loại:

| Giá trị      | Hiển thị         |
| ------------ | ---------------- |
| `manga`      | Manga            |
| `manhwa`     | Manhwa           |
| `manhua`     | Manhua           |
| `comic`      | Comic phương Tây |
| `vietnamese` | Truyện Việt      |
| `other`      | Khác             |
| `unknown`    | Chưa phân loại   |

Chạy `npm run migration:run` trước khi dùng API mới. Migration
`AddComicType1797166900000` thêm `comic_type`, giá trị mặc định `unknown`, CHECK
constraint và index. Các truyện hiện có giữ nguyên dữ liệu và được gán `unknown`.
Rollback xóa cột mới cùng ràng buộc/index; các giá trị phân loại sẽ bị mất.

- `POST /api/v1/mangas`: nhận `comicType` tùy chọn, mặc định `unknown` nếu bỏ qua.
- `PATCH /api/v1/mangas/:id`: gửi `comicType` để thay loại; bỏ qua trường này để giữ loại cũ.
- Response truyện có trường `comicType`.
- `GET /api/v1/mangas/comic-types`: endpoint công khai trả danh sách
  `{ value, label }` trong `data` để FE render select, tab hoặc nhãn loại truyện.
- `GET /api/v1/mangas?comicType=manhwa`: lọc chính xác một loại, kết hợp được với
  `genre`, `status`, `search`, `page`, `limit`. Giá trị không hợp lệ trả 400.

Ví dụ dữ liệu từ `GET /api/v1/mangas/comic-types` (rút gọn các trường envelope):

```json
{
  "success": true,
  "data": [
    { "value": "manga", "label": "Manga" },
    { "value": "manhwa", "label": "Manhwa" },
    { "value": "manhua", "label": "Manhua" },
    { "value": "comic", "label": "Comic phương Tây" },
    { "value": "vietnamese", "label": "Truyện Việt" },
    { "value": "other", "label": "Khác" },
    { "value": "unknown", "label": "Chưa phân loại" }
  ],
  "meta": null
}
```

FE dùng `value` làm giá trị gửi API, `label` để hiển thị. Dùng mã chuẩn `manga`,
`manhwa`, `manhua`; các cách viết `mangga`, `mangua` không được chấp nhận.
Lựa chọn **Tất cả** do FE thêm và không gửi tham số `comicType`. `unknown` chỉ
lọc truyện chưa phân loại. Khi đổi bộ lọc, FE nên đưa `page` về 1.

Ví dụ: `GET /api/v1/mangas?comicType=manhua&status=ongoing&page=1&limit=20`.
Response có `data` là mảng truyện (mỗi truyện có `comicType`) và `meta` chứa
`page`, `limit`, `total`, `totalPages`. Chi tiết dùng
`GET /api/v1/mangas/:id`; danh sách nổi bật dùng `GET /api/v1/mangas/featured`
cũng trả `comicType`.

Form quản trị gửi `{ "comicType": "manhua" }` qua PATCH để đổi loại; POST/PATCH
yêu cầu quyền admin. FE có thể ánh xạ response cũ chưa có `comicType` sang
`unknown`. Import chương từ thư mục không thay đổi phân loại của truyện đã chọn.
Không thêm các nhãn này vào genres. Truyện cũ cần được quản trị viên phân loại
thì mới xuất hiện trong bộ lọc Manga/Manhwa/Manhua.
