# CLAUDE.md

## Tổng quan dự án

Ứng dụng mobile-first dành cho các cặp đôi và nhóm bạn, chạy trên web/PWA và được định hướng đóng gói bằng Capacitor ở giai đoạn sau. Ứng dụng tập trung vào kết nối hằng ngày với các tính năng chia sẻ vị trí trên bản đồ, nhắn tin, gọi thoại/video, trang cá nhân và trang nhiệm vụ để nâng cấp avatar. Giao diện cần hiện đại, thân thiện, dễ dùng trên màn hình nhỏ và thích ứng tốt với màn hình lớn.

## Công nghệ

- **Frontend:** React, Vite, TypeScript ở chế độ strict, Tailwind CSS.
- **Backend:** Supabase Auth, Postgres, Realtime và Storage.
- **Bản đồ:** MapLibre.
- **Nền tảng:** Web/PWA trước; cân nhắc Capacitor khi đóng gói ứng dụng mobile.
- Chưa ấn định nhà cung cấp riêng cho thoại/video; giữ phần tích hợp cuộc gọi có thể thay thế.

## Quy ước triển khai

- Bật `strict` trong TypeScript; tránh `any`, ưu tiên kiểu dữ liệu rõ ràng và kiểm tra dữ liệu ở ranh giới API.
- Thiết kế mobile-first: bắt đầu từ bố cục điện thoại, sau đó mở rộng bằng breakpoint của Tailwind.
- Tách UI thành các component nhỏ, có trách nhiệm rõ ràng; đưa logic nghiệp vụ và truy cập dữ liệu ra khỏi component trình bày khi phù hợp.
- Gom mã theo tính năng để các trang, component, hook và dịch vụ liên quan dễ tìm và bảo trì.
- Dùng các class tiện ích Tailwind nhất quán; ưu tiên token/theme dùng chung thay vì lặp lại giá trị màu sắc và khoảng cách.
- Không đưa khóa bí mật vào mã nguồn. Cấu hình public phía client dùng biến môi trường có tiền tố `VITE_`; chính sách bảo mật và quyền truy cập dữ liệu phải được thực thi ở Supabase, không chỉ dựa vào UI.
- Giữ tích hợp Supabase, bản đồ và cuộc gọi sau các module/service riêng để dễ thay thế và kiểm thử.
- Giữ giao diện có trạng thái tải, rỗng, lỗi và quyền truy cập vị trí rõ ràng; xử lý quyền vị trí theo lựa chọn của người dùng.

## Cấu trúc thư mục đề xuất

```text
.
├── public/                     # Tài nguyên tĩnh, manifest và biểu tượng PWA
├── src/
│   ├── app/                     # Khởi tạo ứng dụng, router, providers
│   ├── components/              # Component UI dùng chung
│   ├── features/
│   │   ├── auth/                # Đăng nhập và phiên người dùng
│   │   ├── map/                 # Bản đồ và chia sẻ vị trí
│   │   ├── chat/                # Hội thoại và tin nhắn
│   │   ├── calls/               # Giao diện/tích hợp thoại và video
│   │   ├── profile/             # Trang cá nhân
│   │   └── avatar-tasks/        # Nhiệm vụ và nâng cấp avatar
│   ├── hooks/                   # Hook dùng chung
│   ├── lib/                     # Supabase client, tiện ích và cấu hình thư viện
│   ├── pages/                   # Thành phần cấp trang
│   ├── services/                # Truy cập API và tích hợp bên ngoài
│   ├── types/                   # Kiểu dùng chung
│   ├── App.tsx
│   └── main.tsx
├── supabase/                    # Migration, seed và cấu hình Supabase khi có
├── .env.example                # Tên biến môi trường mẫu, không chứa secret
├── package.json
└── vite.config.ts
```

Đây là cấu trúc mục tiêu để tham khảo; có thể điều chỉnh theo scaffold thực tế, nhưng nên giữ cách nhóm theo tính năng.

## Lệnh phát triển

Khi scaffold frontend, khai báo các script tương ứng trong `package.json` và dùng npm:

```bash
npm install
npm run dev       # Chạy Vite ở chế độ phát triển
npm run build     # Kiểm tra TypeScript và tạo bản build production
npm run lint      # Chạy ESLint
npm run typecheck # Chạy kiểm tra kiểu TypeScript (nếu được khai báo riêng)
```

Các lệnh `npm run` yêu cầu script cùng tên có trong `package.json`. Hiện tại repository mới có hướng dẫn dự án này; chưa có mã ứng dụng hoặc `package.json`.
