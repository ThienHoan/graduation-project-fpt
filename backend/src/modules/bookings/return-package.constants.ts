/**
 * Biên bản nhận kiện hàng trả (Lớp 2.5) — bảo vệ quyền lợi khách giao tận nơi.
 *
 * Bối cảnh: khách gửi trả đồ nguyên vẹn (có ảnh Lớp 2) nhưng khi về shop đồ bị
 * hư (do vận chuyển hoặc do shop). Để không quy lỗi oan cho khách:
 *  1. Nhân viên bắt buộc chụp kiện hàng CHƯA MỞ khi nhận từ đơn vị vận chuyển
 *     và ghi tình trạng kiện (nguyên vẹn / móp rách / có dấu hiệu bị mở).
 *  2. Nếu khách đã gửi bằng chứng Lớp 2 hoặc kiện về bất thường, mọi khoản
 *     phạt phát sinh khi kiểm tra KHÔNG được tự trừ cọc mà phải chờ Quản lý
 *     đối chiếu đủ các lớp ảnh.
 */

export const RETURN_PACKAGE_CONDITIONS = ["intact", "damaged", "tampered", "in_person"] as const;
export type ReturnPackageCondition = (typeof RETURN_PACKAGE_CONDITIONS)[number];

export const RETURN_PACKAGE_CONDITION_LABELS: Record<ReturnPackageCondition, string> = {
  intact: "Kiện nguyên vẹn, niêm phong còn",
  damaged: "Kiện móp/rách/ướt khi nhận từ vận chuyển",
  tampered: "Kiện có dấu hiệu đã bị mở/niêm phong lạ",
  in_person: "Khách trả trực tiếp tại quầy",
};

/** Tình trạng kiện cho thấy rủi ro hư hỏng nằm ngoài khách (vận chuyển). */
export const SUSPICIOUS_RETURN_PACKAGE_CONDITIONS: readonly ReturnPackageCondition[] = ["damaged", "tampered"];

/** Tối thiểu 1 ảnh/video rõ tem/nhãn vận đơn, niêm phong và toàn cảnh kiện chưa mở. */
export const RETURN_PACKAGE_MIN_IMAGES = 1;

type ReturnRecordLike = {
  packageCondition?: string | null;
  customerSubmittedAt?: Date | string | null;
};

/**
 * Lý do bắt buộc Quản lý duyệt phạt để bảo vệ khách (null = không cần).
 * Chỉ áp dụng đơn giao tận nơi có phát sinh phạt.
 */
export function customerProtectionReviewReason(input: {
  pickupMethod?: string | null;
  penalty: number;
  returnRecords?: ReturnRecordLike[] | null;
}): string | null {
  if (!(input.penalty > 0) || input.pickupMethod !== "delivery") return null;
  const records = input.returnRecords ?? [];

  const suspicious = records.find(
    (r) => r.packageCondition && SUSPICIOUS_RETURN_PACKAGE_CONDITIONS.includes(r.packageCondition as ReturnPackageCondition),
  );
  if (suspicious) {
    const label = RETURN_PACKAGE_CONDITION_LABELS[suspicious.packageCondition as ReturnPackageCondition];
    return `${label} — hư hỏng có thể do vận chuyển, cần đối chiếu trước khi thu phí khách.`;
  }

  if (records.some((r) => Boolean(r.customerSubmittedAt))) {
    return "Khách đã gửi ảnh bằng chứng trước khi gửi trả — cần đối chiếu ảnh khách gửi với ảnh kiểm tra trước khi thu phí.";
  }

  return null;
}

/** Chuẩn hoá biên bản nhận kiện cho API (khách, nhân viên, quản lý đều xem được). */
export function serializeReturnPackageReceipt(
  record: {
    packageCondition?: string | null;
    packageImages?: unknown;
    packageCheckedAt?: Date | string | null;
    receivedAt?: Date | string | null;
  } | null | undefined,
) {
  if (!record?.packageCondition) return null;
  const condition = record.packageCondition as ReturnPackageCondition;
  const checkedAt = record.packageCheckedAt ?? record.receivedAt ?? null;
  return {
    condition,
    conditionLabel: RETURN_PACKAGE_CONDITION_LABELS[condition] ?? record.packageCondition,
    suspicious: SUSPICIOUS_RETURN_PACKAGE_CONDITIONS.includes(condition),
    images: Array.isArray(record.packageImages)
      ? (record.packageImages as unknown[]).filter((x): x is string => typeof x === "string")
      : [],
    checkedAt: checkedAt ? new Date(checkedAt).toISOString() : null,
  };
}
