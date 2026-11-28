import { Playfair_Display, Plus_Jakarta_Sans } from "next/font/google";

/**
 * Hệ thống font thống nhất toàn dự án (mọi trang, mọi role). Chỉ 2 font:
 *
 * - Plus Jakarta Sans (`font-sans`, mặc định): chữ thường, nút, form, menu, h3/h4,
 *   TOÀN BỘ dashboard staff/manager/admin, và mọi con số (giá, bảng, thống kê, mã đơn).
 *   Chữ số lining; thêm `tabular-nums` cho cột số để thẳng hàng.
 * - Playfair Display (`font-display`): CHỈ dùng cho h1/h2 cỡ lớn (text-3xl trở lên) ở các
 *   trang khách hàng và logo "Cổ Phục Rental". Không dùng cho số hay chữ nhỏ.
 *
 * Không khai báo font ở từng trang. Muốn đổi font thì chỉ sửa file này.
 */
export const fontSans = Plus_Jakarta_Sans({
  subsets: ["latin", "vietnamese"],
  weight: ["300", "400", "500", "600", "700", "800"],
  variable: "--font-sans",
  display: "swap",
});

export const fontDisplay = Playfair_Display({
  subsets: ["latin", "vietnamese"],
  weight: ["500", "600", "700", "800", "900"],
  variable: "--font-display",
  display: "swap",
});
