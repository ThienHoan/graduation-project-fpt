import {
  complaintActionLabel,
  complaintCategoryLabel,
  complaintFaultPartyLabel,
  complaintResolutionLabel,
  complaintStatusLabel,
} from "./booking-complaints.constants";
import {
  DEFAULT_CUSTOMER_DASHBOARD_URL,
  DEFAULT_WEBSITE_URL,
  escapeHtml,
  formatVndCurrency,
  renderCtaButton,
  renderInfoCard,
  renderNoticeBox,
  sanitizeUrl,
  wrapBaseEmailHtml,
  wrapPlainText,
} from "./email/email-layout";
import type { StoreContactInfo } from "./email/email-templates.types";

export interface ComplaintEmailRenderResult {
  templateKey: "booking.complaint.created" | "booking.complaint.resolved";
  subject: string;
  title: string;
  html: string;
  text: string;
}

export interface ComplaintCreatedEmailInput {
  bookingId: string;
  bookingCode: string;
  complaintId: string;
  category: string;
  resolutionOption: string;
  customerName: string;
  customerPhone?: string | null;
  description: string;
  evidenceCount: number;
  frontendBaseUrl?: string | null;
  storeInfo?: StoreContactInfo;
}

export interface ComplaintResolvedEmailInput {
  bookingId: string;
  bookingCode: string;
  customerName?: string | null;
  category: string;
  status: string;
  action: string;
  faultParty: string;
  resolvedNote: string;
  adjustedPenaltyTotal?: number | null;
  frontendBaseUrl?: string | null;
  storeInfo?: StoreContactInfo;
}

function resolveFrontendBaseUrl(frontendBaseUrl?: string | null): string {
  const raw = (frontendBaseUrl ?? process.env.FRONTEND_URL ?? DEFAULT_WEBSITE_URL)
    .split(",")[0]
    ?.trim()
    .replace(/\/+$/, "");
  if (raw && /^https?:\/\/[^\s<>"']+$/i.test(raw)) {
    return raw;
  }
  return DEFAULT_WEBSITE_URL;
}

function resolveNextStepGuidance(input: ComplaintResolvedEmailInput): {
  type: "warning" | "info" | "success" | "gold";
  title: string;
  text: string;
  ctaLabel: string;
  linkPath: string;
} {
  if (input.action === "mark_awaiting_return") {
    return {
      type: "info",
      title: "Hướng dẫn gửi trả hàng (Lớp 2)",
      text: "Vui lòng vào mục Đơn thuê, bấm \"Chụp ảnh & Gửi trả ngay\" để tải ảnh hiện trạng trang phục cùng gói hàng niêm phong và nhập mã vận đơn trước khi gửi về cửa hàng.",
      ctaLabel: "Chụp ảnh & gửi trả hàng",
      linkPath: "/dashboard/customer",
    };
  }
  if (input.action === "approve_exchange") {
    return {
      type: "gold",
      title: "Hướng dẫn chọn mẫu thay thế & gửi trả mẫu cũ",
      text: "Yêu cầu đổi mẫu đã được duyệt. Bạn có thể vào trang xử lý sự cố để chọn mẫu/size mới ngay, đồng thời nhớ vào mục Đơn thuê → \"Chụp ảnh & Gửi trả mẫu cũ\" để gửi trả món đồ cũ về cửa hàng.",
      ctaLabel: "Chọn mẫu thay thế",
      linkPath: `/booking/incidents/${input.bookingId}`,
    };
  }
  if (input.action === "confirm_exchange_return") {
    return {
      type: "success",
      title: "Đã nhận lại mẫu cũ & hoàn tất đổi mẫu",
      text: "Cửa hàng đã xác nhận nhận lại mẫu đồ cũ từ yêu cầu đổi mẫu của bạn. Khiếu nại đã được hoàn tất.",
      ctaLabel: "Xem đơn thuê của tôi",
      linkPath: "/dashboard/customer",
    };
  }
  if (input.action === "approve_return_refund") {
    return {
      type: "success",
      title: "Hoàn tiền sau khi nhận lại hàng",
      text: "Cửa hàng đã xác nhận nhận lại hàng và tạo phiếu hoàn tiền theo đúng chính sách. Quản lý sẽ duyệt giải ngân trong thời gian sớm nhất.",
      ctaLabel: "Xem đơn thuê của tôi",
      linkPath: "/dashboard/customer",
    };
  }
  if (input.action === "adjust_penalty") {
    const penaltyText =
      typeof input.adjustedPenaltyTotal === "number"
        ? ` Mức phạt sau thẩm định lại là ${formatVndCurrency(input.adjustedPenaltyTotal)}.`
        : "";
    return {
      type: "success",
      title: "Kết quả thẩm định lại biên bản kiểm tra",
      text: `Quản lý đã đối chiếu bằng chứng 3 lớp ảnh và cập nhật biên bản kiểm tra.${penaltyText} Phiếu hoàn cọc (nếu có) đã được đồng bộ tự động.`,
      ctaLabel: "Xem đơn thuê của tôi",
      linkPath: "/dashboard/customer",
    };
  }
  if (input.action === "reject") {
    return {
      type: "warning",
      title: "Thông báo kết quả xem xét",
      text: "Sau khi đối chiếu chứng từ và quy định thuê đồ, yêu cầu khiếu nại chưa đủ điều kiện áp dụng. Nếu cần trao đổi thêm, quý khách vui lòng liên hệ trực tiếp qua khung chat CSKH hoặc hotline bên dưới.",
      ctaLabel: "Xem đơn thuê của tôi",
      linkPath: "/dashboard/customer",
    };
  }
  return {
    type: "info",
    title: "Phản hồi từ Quản lý cửa hàng",
    text: "Yêu cầu của quý khách đã được ghi nhận và phản hồi. Quý khách có thể xem lại chi tiết trong lịch sử khiếu nại trên đơn thuê.",
    ctaLabel: "Xem đơn thuê của tôi",
    linkPath: "/dashboard/customer",
  };
}

export function buildComplaintCreatedEmail(input: ComplaintCreatedEmailInput): ComplaintEmailRenderResult {
  const categoryLabel = complaintCategoryLabel(input.category);
  const resolutionLabel = complaintResolutionLabel(input.resolutionOption);
  const baseUrl = resolveFrontendBaseUrl(input.frontendBaseUrl);
  const linkPath = "/dashboard/manager#complaints";
  const ctaUrl = sanitizeUrl(`${baseUrl}${linkPath}`, `${DEFAULT_WEBSITE_URL}${linkPath}`);

  const subject = `[Khiếu nại mới] Đơn ${input.bookingCode} — ${categoryLabel}`;
  const title = `Có khiếu nại mới cho đơn ${input.bookingCode}`;

  const infoRows: Array<{ label: string; value: string; highlight?: boolean }> = [
    { label: "Mã đơn thuê", value: `#${input.bookingCode}`, highlight: true },
    { label: "Khách hàng", value: input.customerName || "Khách hàng" },
    ...(input.customerPhone ? [{ label: "Số điện thoại", value: input.customerPhone }] : []),
    { label: "Loại vấn đề", value: categoryLabel, highlight: true },
    { label: "Phương án đề xuất", value: resolutionLabel },
    { label: "Tệp bằng chứng", value: `${Math.max(0, input.evidenceCount)} ảnh/video` },
  ];

  const descriptionHtml = escapeHtml(input.description.trim()).replace(/\n/g, "<br />");

  const bodyHtml = [
    `<p style="margin: 0 0 12px;">Hệ thống vừa tiếp nhận một yêu cầu khiếu nại mới từ khách hàng. Vui lòng kiểm tra bằng chứng và phản hồi sớm trên trang Quản lý.</p>`,
    renderInfoCard("Thông tin khiếu nại mới", infoRows),
    renderNoticeBox("warning", "Nội dung chi tiết khách hàng gửi", descriptionHtml),
    renderCtaButton("Mở trang xử lý khiếu nại", ctaUrl),
  ].join("");

  const html = wrapBaseEmailHtml({
    title,
    preheader: `${input.customerName} gửi khiếu nại ${categoryLabel} cho đơn #${input.bookingCode}`,
    bodyHtml,
    storeInfo: input.storeInfo,
  });

  const text = wrapPlainText({
    title,
    bodyText: [
      `Mã đơn thuê: #${input.bookingCode}`,
      `Khách hàng: ${input.customerName}`,
      ...(input.customerPhone ? [`Số điện thoại: ${input.customerPhone}`] : []),
      `Loại vấn đề: ${categoryLabel}`,
      `Phương án đề xuất: ${resolutionLabel}`,
      `Bằng chứng đính kèm: ${Math.max(0, input.evidenceCount)} tệp`,
      `Nội dung: ${input.description.trim()}`,
      `Link xử lý: ${ctaUrl}`,
    ].join("\n"),
    storeInfo: input.storeInfo,
  });

  return { templateKey: "booking.complaint.created", subject, title, html, text };
}

export function buildComplaintResolvedEmail(input: ComplaintResolvedEmailInput): ComplaintEmailRenderResult {
  const categoryLabel = complaintCategoryLabel(input.category);
  const statusLabel = complaintStatusLabel(input.status);
  const actionLabel = complaintActionLabel(input.action);
  const faultLabel = complaintFaultPartyLabel(input.faultParty);
  const guidance = resolveNextStepGuidance(input);

  const baseUrl = resolveFrontendBaseUrl(input.frontendBaseUrl);
  const ctaUrl = sanitizeUrl(`${baseUrl}${guidance.linkPath}`, DEFAULT_CUSTOMER_DASHBOARD_URL);
  const customerGreeting = input.customerName?.trim() || "Quý khách";

  const subject = `Cập nhật khiếu nại đơn ${input.bookingCode} — ${statusLabel}`;
  const title = `Kết quả xử lý khiếu nại · Đơn ${input.bookingCode}`;

  const infoRows: Array<{ label: string; value: string; highlight?: boolean }> = [
    { label: "Mã đơn thuê", value: `#${input.bookingCode}`, highlight: true },
    { label: "Loại khiếu nại", value: categoryLabel },
    { label: "Trạng thái xử lý", value: statusLabel, highlight: true },
    { label: "Trách nhiệm", value: faultLabel },
    { label: "Hướng xử lý", value: actionLabel },
  ];

  const resolvedNoteHtml = escapeHtml(input.resolvedNote.trim()).replace(/\n/g, "<br />");

  const bodyHtml = [
    `<p style="margin: 0 0 12px;">Xin chào <strong>${escapeHtml(customerGreeting)}</strong>, cửa hàng đã xem xét và cập nhật kết quả xử lý cho khiếu nại thuộc đơn <strong>#${escapeHtml(input.bookingCode)}</strong>.</p>`,
    renderInfoCard("Chi tiết kết luận xử lý", infoRows),
    renderNoticeBox("gold", "Ghi chú kết luận từ Quản lý", resolvedNoteHtml),
    renderNoticeBox(guidance.type, guidance.title, escapeHtml(guidance.text)),
    renderCtaButton(guidance.ctaLabel, ctaUrl),
  ].join("");

  const html = wrapBaseEmailHtml({
    title,
    preheader: `Khiếu nại đơn #${input.bookingCode}: ${statusLabel}`,
    bodyHtml,
    storeInfo: input.storeInfo,
  });

  const text = wrapPlainText({
    title,
    bodyText: [
      `Xin chào ${customerGreeting},`,
      `Đơn thuê: #${input.bookingCode}`,
      `Loại khiếu nại: ${categoryLabel}`,
      `Trạng thái: ${statusLabel}`,
      `Trách nhiệm: ${faultLabel}`,
      `Hướng xử lý: ${actionLabel}`,
      `Ghi chú từ cửa hàng: ${input.resolvedNote.trim()}`,
      `Lưu ý tiếp theo: ${guidance.text}`,
      `Chi tiết tại: ${ctaUrl}`,
    ].join("\n"),
    storeInfo: input.storeInfo,
  });

  return { templateKey: "booking.complaint.resolved", subject, title, html, text };
}
