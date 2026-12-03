# Thiết lập khu vực quản trị

Khu vực quản trị nằm tại `/admin` và cũng có liên kết ở cuối trang Cá nhân sau khi tài khoản được cấp quyền.

## 1. Chạy migration

Chạy các migration Supabase của dự án theo thứ tự tăng dần, gồm:

- `20261202000000_initial_schema.sql`
- các migration hồ sơ, kết nối, chat và nhiệm vụ đã có trong `supabase/migrations/`
- `20261202001000_social_feed.sql`
- `20261203000000_post_media_attachments.sql`
- `20261203000100_post_music.sql`
- `20261203000200_admin_console.sql`

Nếu đã chạy các migration trước đó, chỉ chạy những migration còn thiếu. Không chạy lại migration khởi tạo trên cơ sở dữ liệu đã có các bảng.

## 2. Cấp quyền cho tài khoản đầu tiên

Sau khi đăng ký tài khoản và chạy migration quản trị, mở Supabase **SQL Editor** rồi chạy lệnh sau, thay email bằng email tài khoản chủ dự án:

```sql
INSERT INTO private.admin_users (user_id)
SELECT id
FROM auth.users
WHERE lower(email) = lower('email-cua-ban@example.com')
ON CONFLICT (user_id) DO NOTHING;
```

Đăng xuất rồi đăng nhập lại. Trang Cá nhân sẽ hiện liên kết **Trung tâm quản trị**. Có thể mở trực tiếp `/admin`.

## 3. Triển khai thao tác khóa và xóa tài khoản

Chức năng khóa/mở khóa và xóa Auth user chạy ở Edge Function `admin-user-action`. Tại terminal trong thư mục dự án:

```powershell
npx supabase login
npx supabase link --project-ref YOUR_PROJECT_REF
npx supabase functions deploy admin-user-action
```

Supabase tự đưa các API key (`SUPABASE_PUBLISHABLE_KEYS` và `SUPABASE_SECRET_KEYS`, hoặc biến legacy tương ứng) vào môi trường Edge Function. Hàm này yêu cầu JWT và kiểm tra quyền admin ở cả tầng function lẫn database. Không thêm secret/service-role key vào `.env.local` hoặc mã giao diện.

## Ghi chú

- Mỗi bài viết của người đã kết nối có thể được báo cáo một lần bởi mỗi user. Admin có thể ẩn bài hoặc khôi phục bài đã ẩn.
- Thời gian sử dụng là ước tính thời gian ứng dụng đang mở ở foreground. Số liệu bắt đầu ghi từ lúc cài migration và phiên bản giao diện này.
- Xóa user là thao tác vĩnh viễn; Edge Function dọn file trong bucket `avatars` và `post-media` trước khi xóa Auth user.
