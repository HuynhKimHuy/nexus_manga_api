# Import thư mục trên dashboard

Mở `/dashboard/manage`, chọn **Quản lý chương** của một truyện có sẵn, rồi
**Import thư mục**. Đây là luồng tương đương `npm run manga:import -- --manga-id … --path …`:
truyện được chọn trước, các chương được tạo và xuất bản tự động.

Chọn thư mục gốc có cấu trúc:

```text
TenTruyen/
  Chapter 1/
    01.jpg
    02.jpg
  Chapter 2.cbz
  3.5/
    01.webp
```

Dashboard nhận tệp từ máy người dùng thông qua trình chọn thư mục của trình duyệt;
không truyền đường dẫn tuyệt đối của máy người dùng đến server. Chỉ nhận ảnh trực tiếp
trong thư mục chương, hoặc CBZ trực tiếp trong thư mục gốc. CBZ có thể chứa ảnh trong
thư mục con. Metadata, tệp ẩn, tên chương không hợp lệ và ảnh lồng sâu trong thư mục
chương thường được bỏ qua. Các thư mục rỗng không được trình duyệt cung cấp.

Trước khi import, dashboard hiển thị chương, dung lượng, thứ tự ảnh và lỗi cấu trúc.
Tên chương theo quy tắc `Chapter N` hoặc `N`, N > 0, tối đa 6 chữ số nguyên và
2 chữ số thập phân. Hai nguồn cùng số chương làm dừng kiểm tra trước upload.

Ảnh rời: tối đa 100 ảnh/chương, 10 MiB/ảnh, tổng 80 MiB/chương.
CBZ: dashboard giới hạn 80 MiB/tệp để nằm trong giới hạn Server Action 100 MB;
API giới hạn 100 MiB/tệp, 10 MiB/ảnh và tổng ảnh giải nén 100 MiB.

Dashboard tải danh sách chương hiện tại qua API có phân trang, bỏ qua mọi số chương
đã tồn tại (kể cả draft), rồi upload tuần tự từng chương. Ảnh rời dùng endpoint
`POST /mangas/:mangaId/chapters`. CBZ dùng endpoint mới
`POST /mangas/:mangaId/chapters/import`, multipart gồm `number`, `title` tùy chọn và
`archive`. Endpoint yêu cầu admin, kiểm tra CBZ bằng reader hiện có, rồi tái sử dụng
`ChapterService.createChapter`: upload ảnh, lưu chương published cùng pages trong
transaction và cleanup khi lỗi theo luồng hiện có. Không cần migration mới.

Giữ màn hình mở khi import. Nút dừng chờ chương đang upload hoàn tất. Nếu có lỗi,
dashboard dừng hàng đợi, giữ các chương đã thành công và hiển thị chương cần kiểm tra;
không tự gửi lại POST khi chưa rõ kết quả. Kiểm tra danh sách chương trước khi chọn lại
thư mục để chạy tiếp. Đây là hàng đợi trong phiên trình duyệt, không phải background job.

Không tự tạo truyện từ tên thư mục và không ghi đè chương đã tồn tại, giống CLI hiện tại.
