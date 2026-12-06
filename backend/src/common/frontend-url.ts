/**
 * FRONTEND_URL có thể chứa nhiều origin, phân tách bằng dấu phẩy
 * (vd. "https://cophuctruyenthong.tech,https://www.cophuctruyenthong.tech")
 * để main.ts dùng cho CORS. Khi cần dựng link (returnUrl PayOS, link trong email…)
 * chỉ được dùng origin ĐẦU TIÊN — nối cả chuỗi sẽ ra URL hỏng kiểu
 * "https://a.tech,https://b.tech/booking/payment" → DNS_PROBE_FINISHED_NXDOMAIN.
 */
export function primaryFrontendUrl(raw: string | undefined | null): string {
  const first = (raw ?? "")
    .split(",")
    .map((url) => url.trim())
    .find(Boolean);
  return (first ?? "http://localhost:3000").replace(/\/+$/, "");
}
