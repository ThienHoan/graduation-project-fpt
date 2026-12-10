import { describe, expect, it } from "vitest";
import {
  buildComplaintCreatedEmail,
  buildComplaintResolvedEmail,
} from "./complaint-email.builder";

const BOOKING_ID = "00000000-0000-4000-8000-000000000010";
const COMPLAINT_ID = "00000000-0000-4000-8000-000000000050";

describe("complaint-email.builder", () => {
  it("builds manager notification email for booking.complaint.created with full details and escaped HTML", () => {
    const rendered = buildComplaintCreatedEmail({
      bookingId: BOOKING_ID,
      bookingCode: "00000000",
      complaintId: COMPLAINT_ID,
      category: "delivery_mismatch",
      resolutionOption: "exchange",
      customerName: "Nguyễn Thị <b>Lan</b>",
      customerPhone: "0905123456",
      description: "Giao nhầm size M thành L\n<script>alert(1)</script>",
      evidenceCount: 3,
      frontendBaseUrl: "https://cophuc.vn/",
    });

    expect(rendered.subject).toBe("[Khiếu nại mới] Đơn 00000000 — Giao sai mẫu / size / thiếu phụ kiện");
    expect(rendered.title).toBe("Có khiếu nại mới cho đơn 00000000");
    expect(rendered.html).toContain("Giao sai mẫu / size / thiếu phụ kiện");
    expect(rendered.html).toContain("Đổi sang mẫu / size khác");
    expect(rendered.html).toContain("3 ảnh/video");
    expect(rendered.html).toContain("0905123456");
    expect(rendered.html).toContain("Mở trang xử lý khiếu nại");
    expect(rendered.html).toContain("https://cophuc.vn/dashboard/manager#complaints");
    expect(rendered.html).not.toContain("<script>");
    expect(rendered.html).not.toContain("<b>Lan</b>");
    expect(rendered.text).toContain("Mã đơn thuê: #00000000");
    expect(rendered.text).toContain("Link xử lý: https://cophuc.vn/dashboard/manager#complaints");
  });

  it("builds customer email for approve_exchange pointing to booking incidents page", () => {
    const rendered = buildComplaintResolvedEmail({
      bookingId: BOOKING_ID,
      bookingCode: "ABCD1234",
      customerName: "Trần Minh",
      category: "delivery_damage",
      status: "resolved",
      action: "approve_exchange",
      faultParty: "shop",
      resolvedNote: "Shop hỗ trợ đổi miễn phí ship 2 chiều.",
      frontendBaseUrl: "https://cophuc.vn",
    });

    expect(rendered.subject).toBe("Cập nhật khiếu nại đơn ABCD1234 — Đã xử lý");
    expect(rendered.html).toContain("Trần Minh");
    expect(rendered.html).toContain("Lỗi từ cửa hàng");
    expect(rendered.html).toContain("Chọn mẫu thay thế");
    expect(rendered.html).toContain(`https://cophuc.vn/booking/incidents/${BOOKING_ID}`);
    expect(rendered.html).toContain("Shop hỗ trợ đổi miễn phí ship 2 chiều.");
  });

  it("builds customer email for mark_awaiting_return with Layer 2 return photo instructions", () => {
    const rendered = buildComplaintResolvedEmail({
      bookingId: BOOKING_ID,
      bookingCode: "ABCD1234",
      customerName: "Lê Hoa",
      category: "not_liked",
      status: "awaiting_return",
      action: "mark_awaiting_return",
      faultParty: "customer",
      resolvedNote: "Vui lòng đóng gói nguyên vẹn gửi lại shop.",
      frontendBaseUrl: "https://cophuc.vn",
    });

    expect(rendered.subject).toBe("Cập nhật khiếu nại đơn ABCD1234 — Chờ gửi trả hàng");
    expect(rendered.html).toContain("Hướng dẫn gửi trả hàng (Lớp 2)");
    expect(rendered.html).toContain("Chụp ảnh &amp; gửi trả hàng");
    expect(rendered.html).toContain("https://cophuc.vn/dashboard/customer");
    expect(rendered.html).toContain("Phía khách hàng");
  });

  it("builds customer email for adjust_penalty including formatted adjusted penalty total", () => {
    const rendered = buildComplaintResolvedEmail({
      bookingId: BOOKING_ID,
      bookingCode: "ABCD1234",
      category: "penalty_dispute",
      status: "resolved",
      action: "adjust_penalty",
      faultParty: "carrier",
      resolvedNote: "Miễn phạt do lỗi vận chuyển.",
      adjustedPenaltyTotal: 0,
      frontendBaseUrl: "https://cophuc.vn",
    });

    expect(rendered.html).toContain("Đơn vị vận chuyển");
    expect(rendered.html).toContain("0 đ");
    expect(rendered.html).toContain("Kết quả thẩm định lại biên bản kiểm tra");
  });

  it("builds customer email for reject action and escapes malicious resolvedNote", () => {
    const rendered = buildComplaintResolvedEmail({
      bookingId: BOOKING_ID,
      bookingCode: "ABCD1234",
      category: "other",
      status: "rejected",
      action: "reject",
      faultParty: "customer",
      resolvedNote: "Không hợp lệ <img src=x onerror=alert(1)>",
      frontendBaseUrl: "javascript:alert(1)",
    });

    expect(rendered.subject).toBe("Cập nhật khiếu nại đơn ABCD1234 — Đã từ chối");
    expect(rendered.html).toContain("Thông báo kết quả xem xét");
    expect(rendered.html).not.toContain("<img src=x");
    expect(rendered.html).not.toContain("javascript:");
  });
});

