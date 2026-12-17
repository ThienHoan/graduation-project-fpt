import type { NotificationLogEntry } from "@/lib/api";

export type TemplateGroupId =
  | "all"
  | "auth"
  | "booking"
  | "incident_complaint"
  | "extension_refund"
  | "loyalty"
  | "staff_ops";

export type TemplateMeta = {
  label: string;
  description: string;
  audience: "Khách hàng" | "Nhân viên / Quản lý" | "Hệ thống";
  group: Exclude<TemplateGroupId, "all">;
};

export const TEMPLATE_GROUPS: Array<{ id: TemplateGroupId; label: string }> = [
  { id: "all", label: "Tất cả" },
  { id: "auth", label: "Tài khoản & OTP" },
  { id: "booking", label: "Đơn thuê" },
  { id: "incident_complaint", label: "Sự cố & Khiếu nại" },
  { id: "extension_refund", label: "Gia hạn & Hoàn tiền" },
  { id: "loyalty", label: "Hạng thành viên" },
  { id: "staff_ops", label: "Vận hành nội bộ" },
];

export const TEMPLATE_META: Record<string, TemplateMeta> = {
  "auth.verification_code": {
    label: "Mã xác thực tài khoản (OTP)",
    description: "Gửi mã OTP xác minh email khi đăng ký hoặc kích hoạt tài khoản.",
    audience: "Khách hàng",
    group: "auth",
  },
  "auth.password_reset": {
    label: "Mã đặt lại mật khẩu",
    description: "Gửi mã OTP khi người dùng yêu cầu khôi phục mật khẩu.",
    audience: "Khách hàng",
    group: "auth",
  },
  "booking.created": {
    label: "Tạo đơn thuê mới",
    description: "Xác nhận cho khách ngay sau khi đặt đơn thuê thành công.",
    audience: "Khách hàng",
    group: "booking",
  },
  "booking.status_changed": {
    label: "Cập nhật trạng thái đơn thuê",
    description: "Thông báo khi đơn chuyển bước (đã xác nhận, đang chuẩn bị, đang giao, hoàn tất...).",
    audience: "Khách hàng",
    group: "booking",
  },
  "booking.payment_received": {
    label: "Xác nhận đã thanh toán",
    description: "Báo cho khách biết hệ thống đã ghi nhận tiền thuê & cọc.",
    audience: "Khách hàng",
    group: "booking",
  },
  "booking.cancelled": {
    label: "Đơn thuê bị hủy",
    description: "Thông báo khi đơn thuê bị hủy bởi khách hoặc cửa hàng.",
    audience: "Khách hàng",
    group: "booking",
  },
  "booking.pickup_reminder": {
    label: "Nhắc lịch nhận trang phục",
    description: "Nhắc khách trước ngày bắt đầu thuê 1 ngày kèm hướng dẫn nhận đồ.",
    audience: "Khách hàng",
    group: "booking",
  },
  "booking.return_reminder": {
    label: "Nhắc hạn trả trang phục",
    description: "Nhắc khách trong ngày cuối kỳ thuê để tránh phí quá hạn.",
    audience: "Khách hàng",
    group: "booking",
  },
  "booking.overdue": {
    label: "Cảnh báo đơn quá hạn trả",
    description: "Thông báo số ngày trễ hạn và phí quá hạn phát sinh cho khách.",
    audience: "Khách hàng",
    group: "booking",
  },
  "booking.review_invite": {
    label: "Mời đánh giá trải nghiệm",
    description: "Gửi lời mời khách đánh giá trang phục sau khi hoàn tất đơn.",
    audience: "Khách hàng",
    group: "booking",
  },
  "booking.asset_issue": {
    label: "Thông báo trang phục gặp sự cố",
    description: "Báo cho khách khi món đồ đã đặt không sẵn sàng trước ngày nhận.",
    audience: "Khách hàng",
    group: "incident_complaint",
  },
  "booking.incident_action_required": {
    label: "Yêu cầu khách xử lý sự cố đổi mẫu",
    description: "Mời khách vào trang sự cố để chọn mẫu thay thế, bỏ món hoặc hủy đơn.",
    audience: "Khách hàng",
    group: "incident_complaint",
  },
  "booking.incident_resolved": {
    label: "Sự cố đã được xử lý xong",
    description: "Xác nhận đơn đã cập nhật xong sau khi xử lý sự cố đổi mẫu.",
    audience: "Khách hàng",
    group: "incident_complaint",
  },
  "booking.incident_proposal_email": {
    label: "Email đề xuất phương án đổi mẫu",
    description: "Email HTML do Quản lý gửi kèm mẫu thay thế, báo giá và thời gian giữ chỗ.",
    audience: "Khách hàng",
    group: "incident_complaint",
  },
  "booking.incident_removed_email": {
    label: "Email xác nhận bỏ món khỏi đơn",
    description: "Email HTML thông báo chi tiết tiền sau khi bỏ món gặp sự cố.",
    audience: "Khách hàng",
    group: "incident_complaint",
  },
  "booking.incident_cancelled_email": {
    label: "Email thông báo hủy đơn do sự cố",
    description: "Email HTML báo hủy đơn do sự cố và hướng dẫn hoàn tiền.",
    audience: "Khách hàng",
    group: "incident_complaint",
  },
  "booking.complaint.created": {
    label: "Tiếp nhận khiếu nại mới",
    description: "Báo cho Quản lý ngay khi khách gửi khiếu nại giao nhận hoặc tranh chấp phạt.",
    audience: "Nhân viên / Quản lý",
    group: "incident_complaint",
  },
  "booking.complaint.resolved": {
    label: "Kết quả xử lý khiếu nại",
    description: "Thông báo cho khách kết luận của Quản lý và bước tiếp theo.",
    audience: "Khách hàng",
    group: "incident_complaint",
  },
  "booking.extension_applied": {
    label: "Gia hạn thuê thành công",
    description: "Xác nhận ngày trả mới sau khi khách thanh toán phí gia hạn.",
    audience: "Khách hàng",
    group: "extension_refund",
  },
  "booking.extension_expired": {
    label: "Yêu cầu gia hạn hết hạn",
    description: "Thông báo yêu cầu gia hạn đã tự đóng vì quá hạn thanh toán.",
    audience: "Khách hàng",
    group: "extension_refund",
  },
  "booking.extension_review_pending": {
    label: "Gia hạn đang chờ cửa hàng duyệt",
    description: "Thông báo ngày gia hạn trùng lịch đặt trước và đang chờ Quản lý kiểm tra kho.",
    audience: "Khách hàng",
    group: "extension_refund",
  },
  "booking.extension_approved": {
    label: "Đã duyệt yêu cầu gia hạn",
    description: "Thông báo Quản lý đã chấp thuận gia hạn và mời khách thanh toán phí.",
    audience: "Khách hàng",
    group: "extension_refund",
  },
  "booking.extension_rejected": {
    label: "Từ chối yêu cầu gia hạn",
    description: "Thông báo không thể gia hạn do trùng lịch đơn đã đặt trước.",
    audience: "Khách hàng",
    group: "extension_refund",
  },
  "refund.approved": {
    label: "Đã duyệt hoàn tiền / hoàn cọc",
    description: "Báo cho khách số tiền và phương thức hoàn cọc đã được duyệt.",
    audience: "Khách hàng",
    group: "extension_refund",
  },
  "refund.closed_no_refund": {
    label: "Hoàn tất đơn (không phát sinh hoàn cọc)",
    description: "Thông báo đơn đã đóng khi tiền phạt bằng hoặc vượt tiền cọc.",
    audience: "Khách hàng",
    group: "extension_refund",
  },
  "loyalty.tier_expiration_warning": {
    label: "Nhắc hạng thành viên sắp hết hạn",
    description: "Cảnh báo trước ngày hết chu kỳ hạng để khách kịp tích điểm duy trì.",
    audience: "Khách hàng",
    group: "loyalty",
  },
  "loyalty.tier_renewed": {
    label: "Gia hạn thành công hạng thành viên",
    description: "Chúc mừng khách đã đủ điểm giữ hạng thêm 12 tháng.",
    audience: "Khách hàng",
    group: "loyalty",
  },
  "loyalty.tier_downgraded": {
    label: "Điều chỉnh hạng thành viên",
    description: "Thông báo hạng thành viên mới khi chu kỳ 12 tháng kết thúc.",
    audience: "Khách hàng",
    group: "loyalty",
  },
  "staff.daily_digest": {
    label: "Bản tin vận hành hằng ngày",
    description: "Tổng hợp đơn chờ duyệt, đơn thiếu đồ, đơn quá hạn gửi cho nhân viên mỗi sáng.",
    audience: "Nhân viên / Quản lý",
    group: "staff_ops",
  },
  "booking.staff.created": {
    label: "Đơn thuê mới cần nhân viên xử lý",
    description: "Thông báo cho nhân viên khi có khách vừa tạo đơn mới.",
    audience: "Nhân viên / Quản lý",
    group: "staff_ops",
  },
  "booking.staff.confirmed": {
    label: "Đơn đã xác nhận — cần gán đồ",
    description: "Nhắc nhân viên gán mã tài sản vật lý cho đơn vừa xác nhận.",
    audience: "Nhân viên / Quản lý",
    group: "staff_ops",
  },
  "booking.staff.paid": {
    label: "Đơn mới thanh toán — sẵn sàng chuẩn bị",
    description: "Báo cho nhân viên biết đơn đã thu tiền để chuyển sang khâu chuẩn bị đồ.",
    audience: "Nhân viên / Quản lý",
    group: "staff_ops",
  },
  "booking.staff.cancelled": {
    label: "Khách đã hủy đơn",
    description: "Báo cho nhân viên biết khách vừa tự hủy đơn thuê.",
    audience: "Nhân viên / Quản lý",
    group: "staff_ops",
  },
  "booking.staff.asset_assigned": {
    label: "Đã gán mã tài sản cho đơn",
    description: "Ghi nhận thao tác gán trang phục cụ thể vào đơn thuê.",
    audience: "Nhân viên / Quản lý",
    group: "staff_ops",
  },
  "booking.staff.asset_unavailable": {
    label: "Cảnh báo thiếu trang phục thay thế",
    description: "Báo cho nhân viên khi đồ lỗi/hỏng và không còn chiếc cùng size.",
    audience: "Nhân viên / Quản lý",
    group: "staff_ops",
  },
  "booking.staff.incident_open": {
    label: "Phát hiện sự cố trang phục trước bàn giao",
    description: "Nhắc nhân viên/Quản lý mở trang sự cố để xử lý cho đơn sắp giao.",
    audience: "Nhân viên / Quản lý",
    group: "staff_ops",
  },
  "booking.staff.payment_unmatched": {
    label: "Tiền chuyển khoản về muộn cần hoàn tay",
    description: "Cảnh báo khi PayOS ghi nhận tiền sau lúc link thanh toán đã đóng/hủy.",
    audience: "Nhân viên / Quản lý",
    group: "staff_ops",
  },
  "booking.staff.extension_review": {
    label: "Có yêu cầu gia hạn trùng lịch cần duyệt",
    description: "Nhắc Quản lý kiểm tra kho cho yêu cầu gia hạn đụng đơn kế tiếp.",
    audience: "Nhân viên / Quản lý",
    group: "staff_ops",
  },
  "booking.staff.extension_refund": {
    label: "Cần hoàn phí gia hạn thủ công",
    description: "Cảnh báo khi khách đã trả phí gia hạn nhưng không thể áp dụng lịch mới.",
    audience: "Nhân viên / Quản lý",
    group: "staff_ops",
  },
  "notification.test": {
    label: "Email kiểm tra kết nối hệ thống",
    description: "Mẫu dùng để Admin bấm gửi thử khi kiểm tra cấu hình SMTP/Email.",
    audience: "Hệ thống",
    group: "staff_ops",
  },
};

export function getTemplateMeta(key: string): TemplateMeta {
  const known = TEMPLATE_META[key];
  if (known) return known;
  const fallbackLabel = key
    .split(".")
    .map((part) => part.replace(/_/g, " "))
    .join(" · ");
  return {
    label: fallbackLabel,
    description: "Mẫu thông báo tùy chỉnh của hệ thống.",
    audience: key.includes(".staff.") || key.startsWith("staff.") ? "Nhân viên / Quản lý" : "Khách hàng",
    group: key.includes(".staff.") || key.startsWith("staff.") ? "staff_ops" : "booking",
  };
}

export function extractTemplateVariables(subject: string, title: string, body: string): string[] {
  const matches = `${subject} ${title} ${body}`.matchAll(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g);
  return Array.from(new Set(Array.from(matches, (m) => m[1])));
}

export function channelLabel(channel: string): string {
  if (channel === "email") return "Email";
  if (channel === "inApp") return "Trong ứng dụng";
  return channel;
}

export function providerLabel(provider?: string | null): string {
  if (provider === "smtp") return "SMTP (Gmail / Mail Server)";
  if (provider === "resend") return "Resend API";
  if (provider === "brevo") return "Brevo API";
  if (provider === "mock") return "Mock (Giả lập kiểm thử)";
  return provider || "Chưa xác định";
}

export type PresentedNotificationLog = {
  badgeLabel: string;
  badgeClass: string;
  headline: string;
  subtitle: string;
  details: Array<{ label: string; value: string }>;
  errorText: string | null;
  category: "sent" | "failed" | "config";
  rawJson: string | null;
};

export function presentNotificationLog(entry: NotificationLogEntry): PresentedNotificationLog {
  const meta =
    entry.metadata && typeof entry.metadata === "object" && !Array.isArray(entry.metadata)
      ? (entry.metadata as Record<string, unknown>)
      : {};
  const templateKey = typeof meta.templateKey === "string" ? meta.templateKey : null;
  const templateName = templateKey ? getTemplateMeta(templateKey).label : null;
  const email = typeof meta.email === "string" && meta.email.trim() ? meta.email.trim() : null;
  const userId = typeof meta.userId === "string" && meta.userId.trim() ? meta.userId.trim() : null;
  const channels = Array.isArray(meta.channels)
    ? meta.channels.filter((c): c is string => typeof c === "string")
    : [];
  const emailStatusObj =
    meta.emailStatus && typeof meta.emailStatus === "object" && !Array.isArray(meta.emailStatus)
      ? (meta.emailStatus as Record<string, unknown>)
      : null;

  const rawJson = (() => {
    if (entry.metadata == null) return null;
    try {
      return JSON.stringify(entry.metadata, null, 2);
    } catch {
      return String(entry.metadata);
    }
  })();

  if (entry.action === "notification.settings.updated") {
    const provider = typeof meta.provider === "string" ? meta.provider : null;
    return {
      badgeLabel: "Cấu hình",
      badgeClass: "bg-sky-100 text-sky-800 border-sky-200",
      headline: "Cập nhật cấu hình kênh gửi email",
      subtitle: "Quản trị viên đã lưu thông số nhà cung cấp dịch vụ gửi thư.",
      details: [{ label: "Nhà cung cấp", value: providerLabel(provider) }],
      errorText: null,
      category: "config",
      rawJson,
    };
  }

  if (entry.action === "notification.templates.updated") {
    const count = typeof meta.templateCount === "number" ? meta.templateCount : null;
    return {
      badgeLabel: "Mẫu tin",
      badgeClass: "bg-amber-100 text-amber-800 border-amber-200",
      headline: "Cập nhật nội dung mẫu thông báo",
      subtitle: "Quản trị viên đã chỉnh sửa tiêu đề, nội dung hoặc kênh gửi của các mẫu.",
      details: count !== null ? [{ label: "Số mẫu hiện có", value: `${count} mẫu` }] : [],
      errorText: null,
      category: "config",
      rawJson,
    };
  }

  if (entry.action === "notification.failed") {
    const errorReason = typeof meta.error === "string" ? meta.error : "Lỗi gửi email không xác định";
    const provider = typeof meta.provider === "string" ? meta.provider : null;
    return {
      badgeLabel: "Thất bại",
      badgeClass: "bg-rose-100 text-rose-800 border-rose-200",
      headline: templateName ? `Gửi email thất bại: ${templateName}` : "Gửi email thất bại",
      subtitle: email ? `Không thể gửi tới ${email}` : "Quá trình gửi email gặp sự cố kết nối/xác thực.",
      details: [
        ...(email ? [{ label: "Email nhận", value: email }] : []),
        ...(provider ? [{ label: "Kênh gửi", value: providerLabel(provider) }] : []),
      ],
      errorText: errorReason,
      category: "failed",
      rawJson,
    };
  }

  // Default: notification.sent (hoặc action khác bắt đầu bằng notification.)
  const recipientText = email ?? (userId ? `Tài khoản #${userId.slice(0, 8).toUpperCase()}` : "Người dùng hệ thống");
  const channelsText = channels.length > 0 ? channels.map(channelLabel).join(" + ") : "Không có kênh hoạt động";

  let emailDeliveryText = "Không gửi email (chỉ thông báo trong ứng dụng)";
  if (emailStatusObj) {
    const status = typeof emailStatusObj.status === "string" ? emailStatusObj.status : "";
    const reason = typeof emailStatusObj.reason === "string" ? emailStatusObj.reason : "";
    const provider = typeof emailStatusObj.provider === "string" ? emailStatusObj.provider : "";
    if (status === "sent") {
      emailDeliveryText = `Đã gửi email thành công (${providerLabel(provider)})`;
    } else if (reason === "queued-background") {
      emailDeliveryText = `Đang gửi email nền (${providerLabel(provider)})`;
    } else if (status === "failed") {
      emailDeliveryText = `Gửi email lỗi${reason ? `: ${reason}` : ""}`;
    } else if (status === "skipped") {
      emailDeliveryText = `Bỏ qua gửi email${reason ? ` (${reason})` : ""}`;
    }
  } else if (channels.includes("email")) {
    emailDeliveryText = "Không có địa chỉ email người nhận";
  }

  return {
    badgeLabel: "Đã gửi",
    badgeClass: "bg-emerald-100 text-emerald-800 border-emerald-200",
    headline: templateName ? `Đã gửi thông báo: ${templateName}` : "Đã gửi thông báo hệ thống",
    subtitle: `Người nhận: ${recipientText}`,
    details: [
      { label: "Kênh áp dụng", value: channelsText },
      { label: "Trạng thái email", value: emailDeliveryText },
    ],
    errorText: null,
    category: "sent",
    rawJson,
  };
}

