import { AppRole } from "@prisma/client";

export const DELIVERY_COMPLAINT_WINDOW_MS = 30 * 60 * 1000;
export const PENALTY_DISPUTE_WINDOW_MS = 24 * 60 * 60 * 1000;

export const OPEN_COMPLAINT_STATUSES = ["open", "awaiting_return", "under_review"] as const;

export const DELIVERY_COMPLAINT_CATEGORIES = new Set([
  "delivery_mismatch",
  "delivery_damage",
  "not_liked",
]);

export const MANAGER_ROLES: AppRole[] = [AppRole.manager_owner, AppRole.admin];

export const COMPLAINT_CATEGORY_LABELS: Record<string, string> = {
  delivery_mismatch: "Giao sai mẫu / size / thiếu phụ kiện",
  delivery_damage: "Hư hỏng / bẩn khi nhận",
  not_liked: "Không ưng ý / đổi ý",
  penalty_dispute: "Tranh chấp phí phạt kiểm tra",
  refund_issue: "Vấn đề hoàn tiền",
  other: "Vấn đề khác",
};

export const COMPLAINT_RESOLUTION_LABELS: Record<string, string> = {
  exchange: "Đổi sang mẫu / size khác",
  return_refund: "Trả hàng & hoàn tiền",
  penalty_review: "Thẩm định lại mức phạt",
  none: "Xem xét và phản hồi",
};

export const COMPLAINT_ACTION_LABELS: Record<string, string> = {
  mark_awaiting_return: "Chấp thuận trả hàng — vui lòng chụp ảnh hiện trạng và gửi trả hàng về cửa hàng",
  approve_exchange: "Đã duyệt đổi mẫu — vui lòng vào mục Sự cố để chọn mẫu thay thế và chụp ảnh gửi trả mẫu cũ về cửa hàng",
  confirm_exchange_return: "Đã nhận lại mẫu cũ và hoàn tất quy trình đổi mẫu",
  approve_return_refund: "Đã nhận lại hàng, hủy đơn và tạo phiếu hoàn tiền",
  adjust_penalty: "Đã thẩm định lại mức phạt biên bản kiểm tra",
  resolve_note_only: "Đã kiểm tra và phản hồi khiếu nại",
  reject: "Từ chối yêu cầu khiếu nại",
};

export const COMPLAINT_STATUS_LABELS: Record<string, string> = {
  open: "Mới tiếp nhận",
  awaiting_return: "Chờ gửi trả hàng",
  under_review: "Đang thẩm định",
  resolved: "Đã xử lý",
  rejected: "Đã từ chối",
};

export const COMPLAINT_FAULT_PARTY_LABELS: Record<string, string> = {
  shop: "Lỗi từ cửa hàng",
  customer: "Phía khách hàng",
  carrier: "Đơn vị vận chuyển",
  pending: "Đang xác minh",
};

export function complaintCategoryLabel(category: string): string {
  return COMPLAINT_CATEGORY_LABELS[category] ?? category;
}

export function complaintResolutionLabel(option: string): string {
  return COMPLAINT_RESOLUTION_LABELS[option] ?? option;
}

export function complaintActionLabel(action: string): string {
  return COMPLAINT_ACTION_LABELS[action] ?? action;
}

export function complaintStatusLabel(status: string): string {
  return COMPLAINT_STATUS_LABELS[status] ?? status;
}

export function complaintFaultPartyLabel(faultParty: string): string {
  return COMPLAINT_FAULT_PARTY_LABELS[faultParty] ?? faultParty;
}

