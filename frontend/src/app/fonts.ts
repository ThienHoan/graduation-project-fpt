import localFont from "next/font/local";

/**
 * Hệ thống font thống nhất toàn dự án (mọi trang, mọi role). Chỉ 2 font:
 *
 * - Plus Jakarta Sans (`font-sans`, mặc định): chữ thường, nút, form, menu, h3/h4,
 *   TOÀN BỘ dashboard staff/manager/admin, và mọi con số (giá, bảng, thống kê, mã đơn).
 *   Chữ số lining; thêm `tabular-nums` cho cột số để thẳng hàng.
 * - Playfair Display (`font-display`): CHỈ dùng cho h1/h2 cỡ lớn (text-3xl trở lên) ở các
 *   trang khách hàng và logo "Cổ Phục Rental". Không dùng cho số hay chữ nhỏ.
 *
 * Self-host trực tiếp từ `src/app/fonts/*.ttf` qua `next/font/local` để build trên
 * Vercel/CI không phụ thuộc kết nối mạng tới Google Fonts (tránh lỗi loader của Next 15).
 */
export const fontSans = localFont({
  src: "./fonts/PlusJakartaSans-Variable.ttf",
  weight: "200 800",
  variable: "--font-sans",
  display: "swap",
  adjustFontFallback: "Arial",
});

export const fontDisplay = localFont({
  src: "./fonts/PlayfairDisplay-Variable.ttf",
  weight: "400 900",
  variable: "--font-display",
  display: "swap",
  adjustFontFallback: "Times New Roman",
});
