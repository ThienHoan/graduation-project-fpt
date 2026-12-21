"use client";

import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { X, AlertCircle, MessageSquare, Clock, Info, ShieldAlert } from "lucide-react";
import {
  createBookingComplaint,
  getBookingComplaints,
  getCustomerBookingInspections,
  type BookingComplaintResponse,
  type BookingResponse,
  type ComplaintCategory,
  type ComplaintResolutionOption,
  type InspectionSessionResponse,
} from "@/lib/api";
import { MediaEvidenceUploader } from "@/components/common/media-evidence-uploader";
import { MediaLightbox } from "@/components/common/media-lightbox";
import { MediaThumbnailButton } from "@/components/common/media-thumbnail";

type Props = {
  booking: BookingResponse | null;
  onClose: () => void;
  onCreated: (message: string) => void;
  onOpenChatComplaint?: (bookingId: string) => void;
  onError: (message: string) => void;
};

type CategoryOptionMeta = {
  value: ComplaintCategory;
  label: string;
  hint: string;
};

const ALL_CATEGORY_OPTIONS: CategoryOptionMeta[] = [
  {
    value: "delivery_mismatch",
    label: "Giao sai mẫu / sai size / thiếu phụ kiện",
    hint: "Lỗi từ shop — hỗ trợ đổi miễn phí ship 2 chiều hoặc hoàn 100% cả phí ship (trong 30 phút từ lúc nhận).",
  },
  {
    value: "delivery_damage",
    label: "Hàng bị rách / bẩn / hư hỏng sẵn khi nhận",
    hint: "Lỗi từ shop/vận chuyển — miễn trừ trách nhiệm & đổi hoặc hoàn 100% (trong 30 phút từ lúc nhận).",
  },
  {
    value: "not_liked",
    label: "Không ưng ý / đổi ý khi nhận hàng giao tận nơi",
    hint: "Trong 30 phút từ lúc nhận, hàng nguyên vẹn chưa sử dụng: đổi mẫu (tối đa 1 lần, khách chịu ship) hoặc hoàn tiền thuê + cọc (không hoàn phí ship giao đi).",
  },
  {
    value: "penalty_dispute",
    label: "Khiếu nại biên bản kiểm tra / phí bồi thường",
    hint: "Trong vòng 24 giờ sau khi có biên bản kiểm tra — hệ thống tạm chuyển biên bản sang Tranh chấp để Quản lý đối chiếu 3 lớp ảnh.",
  },
  {
    value: "refund_issue",
    label: "Vấn đề hoàn cọc / tiền thừa",
    hint: "Hỗ trợ kiểm tra tiến độ hoàn cọc hoặc sai lệch số tiền hoàn.",
  },
  {
    value: "other",
    label: "Vấn đề khác về đơn hàng",
    hint: "Gửi yêu cầu để Quản lý kiểm tra và phản hồi.",
  },
];

const STATUS_BADGE: Record<string, { label: string; className: string }> = {
  open: { label: "Mới tiếp nhận", className: "bg-amber-100 text-amber-800" },
  awaiting_return: { label: "Chờ gửi trả hàng", className: "bg-blue-100 text-blue-800" },
  under_review: { label: "Đang thẩm định", className: "bg-purple-100 text-purple-800" },
  resolved: { label: "Đã giải quyết", className: "bg-emerald-100 text-emerald-800" },
  rejected: { label: "Từ chối", className: "bg-red-100 text-red-800" },
};

const DELIVERY_WINDOW_MS = 30 * 60 * 1000;
const PENALTY_DISPUTE_WINDOW_MS = 24 * 60 * 60 * 1000;

export function CustomerComplaintModal({
  booking,
  onClose,
  onCreated,
  onOpenChatComplaint,
  onError,
}: Props) {
  const [category, setCategory] = useState<ComplaintCategory>("other");
  const [resolutionOption, setResolutionOption] = useState<ComplaintResolutionOption>("none");
  const [inspectionSessionId, setInspectionSessionId] = useState<string>("");
  const [description, setDescription] = useState("");
  const [evidenceImages, setEvidenceImages] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [history, setHistory] = useState<BookingComplaintResponse[]>([]);
  const [sessions, setSessions] = useState<InspectionSessionResponse[]>([]);
  const [historyLightbox, setHistoryLightbox] = useState<{ urls: string[]; index: number } | null>(null);

  const eligibility = useMemo(() => {
    if (!booking) {
      return {
        isDelivery: false,
        deliveryWindowMinutesLeft: null as number | null,
        deliveryExpired: false,
        hasOpenDeliveryComplaint: false,
        hasPreviousNotLiked: false,
        canDeliveryComplain: false,
        eligibleDisputeSessions: [] as InspectionSessionResponse[],
        penaltyMinutesLeft: null as number | null,
        penaltyExpired: false,
        canRefundComplain: false,
      };
    }

    const now = Date.now();
    const isDelivery = booking.pickupMethod === "delivery";
    const inDeliveryStatus =
      booking.status === "renting" ||
      (booking.status === "delivering" && booking.handover?.status !== "PENDING");

    let deliveryWindowMinutesLeft: number | null = null;
    let deliveryExpired = false;
    if (isDelivery && booking.status === "renting") {
      const anchor = booking.confirmedAt ?? booking.deliveredAt;
      if (anchor) {
        const deadline = new Date(anchor).getTime() + DELIVERY_WINDOW_MS;
        const diffMs = deadline - now;
        if (diffMs <= 0) {
          deliveryExpired = true;
          deliveryWindowMinutesLeft = 0;
        } else {
          deliveryWindowMinutesLeft = Math.ceil(diffMs / 60000);
        }
      }
    }
    const hasOpenDeliveryComplaint = history.some(
      (c) =>
        (c.category === "delivery_mismatch" || c.category === "delivery_damage" || c.category === "not_liked") &&
        (c.status === "open" || c.status === "awaiting_return" || c.status === "under_review"),
    );
    const hasPreviousNotLiked = history.some((c) => c.category === "not_liked");
    const canDeliveryComplain = isDelivery && inDeliveryStatus && !deliveryExpired && !hasOpenDeliveryComplaint;

    const disputedSessionIds = new Set(
      history.filter((c) => c.category === "penalty_dispute" && c.inspectionSessionId).map((c) => c.inspectionSessionId!),
    );
    const penalizedSessions = sessions.filter((s) => {
      if (s.status !== "completed" || disputedSessionIds.has(s.id)) return false;
      const sessionPenalty = s.findings.reduce((sum, f) => sum + Number(f.penaltyAmount ?? 0), 0);
      return s.findings.length > 0 || sessionPenalty > 0 || Number(booking.penaltyTotal ?? 0) > 0;
    });
    const eligibleDisputeSessions = penalizedSessions.filter((s) => {
      if (!s.completedAt) return true;
      return now <= new Date(s.completedAt).getTime() + PENALTY_DISPUTE_WINDOW_MS;
    });
    const penaltyExpired = penalizedSessions.length > 0 && eligibleDisputeSessions.length === 0;
    let penaltyMinutesLeft: number | null = null;
    for (const s of eligibleDisputeSessions) {
      if (!s.completedAt) continue;
      const diffMins = Math.ceil((new Date(s.completedAt).getTime() + PENALTY_DISPUTE_WINDOW_MS - now) / 60000);
      if (diffMins > 0 && (penaltyMinutesLeft === null || diffMins > penaltyMinutesLeft)) {
        penaltyMinutesLeft = diffMins;
      }
    }

    const canRefundComplain =
      booking.status === "refund_pending" || booking.status === "cancelled" || booking.status === "completed";

    return {
      isDelivery,
      deliveryWindowMinutesLeft,
      deliveryExpired,
      hasOpenDeliveryComplaint,
      hasPreviousNotLiked,
      canDeliveryComplain,
      eligibleDisputeSessions,
      penaltyMinutesLeft,
      penaltyExpired,
      canRefundComplain,
    };
  }, [booking, history, sessions]);

  const availableCategories = useMemo(() => {
    return ALL_CATEGORY_OPTIONS.filter((opt) => {
      if (opt.value === "delivery_mismatch" || opt.value === "delivery_damage") {
        return eligibility.canDeliveryComplain;
      }
      if (opt.value === "not_liked") {
        return eligibility.canDeliveryComplain && !eligibility.hasPreviousNotLiked;
      }
      if (opt.value === "penalty_dispute") {
        return eligibility.eligibleDisputeSessions.length > 0;
      }
      if (opt.value === "refund_issue") {
        return eligibility.canRefundComplain;
      }
      return true;
    });
  }, [eligibility]);

  const hasUsedNotLikedExchange = useMemo(
    () =>
      history.some(
        (c) => c.category === "not_liked" && c.resolutionOption === "exchange" && c.status === "resolved",
      ),
    [history],
  );

  useEffect(() => {
    if (!booking) return;
    setFormError(null);
    setDescription("");
    setEvidenceImages([]);
    setHistory([]);
    setSessions([]);
    setInspectionSessionId("");

    getBookingComplaints(booking.id)
      .then((res) => {
        if (res.success && Array.isArray(res.data)) setHistory(res.data);
      })
      .catch(() => {});

    getCustomerBookingInspections(booking.id)
      .then((res) => {
        if (res.success && Array.isArray(res.data)) {
          setSessions(res.data);
        }
      })
      .catch(() => {});
  }, [booking]);

  useEffect(() => {
    if (!booking) return;
    const isCurrentAllowed = availableCategories.some((c) => c.value === category);
    if (!isCurrentAllowed) {
      const next = availableCategories[0]?.value ?? "other";
      setCategory(next);
      if (next === "not_liked") setResolutionOption("return_refund");
      else if (next === "delivery_mismatch" || next === "delivery_damage") setResolutionOption("exchange");
      else if (next === "penalty_dispute") setResolutionOption("penalty_review");
      else setResolutionOption("none");
    }
  }, [availableCategories, booking, category]);

  useEffect(() => {
    if (category === "penalty_dispute" && eligibility.eligibleDisputeSessions.length > 0 && !inspectionSessionId) {
      setInspectionSessionId(eligibility.eligibleDisputeSessions[0].id);
    }
  }, [category, eligibility.eligibleDisputeSessions, inspectionSessionId]);

  useEffect(() => {
    if (category === "not_liked" && hasUsedNotLikedExchange && resolutionOption === "exchange") {
      setResolutionOption("return_refund");
    }
  }, [category, hasUsedNotLikedExchange, resolutionOption]);

  if (!booking || typeof document === "undefined") return null;

  const isDeliveryIssue =
    category === "delivery_mismatch" || category === "delivery_damage" || category === "not_liked";
  const selectedCategoryMeta = ALL_CATEGORY_OPTIONS.find((c) => c.value === category);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!booking) return;
    if (description.trim().length < 10) {
      setFormError("Vui lòng mô tả rõ vấn đề ít nhất 10 ký tự.");
      return;
    }
    if (isDeliveryIssue && evidenceImages.length === 0) {
      setFormError("Khiếu nại giao nhận bắt buộc đính kèm ít nhất 1 ảnh/video mở hộp.");
      return;
    }
    if (category === "penalty_dispute" && !inspectionSessionId) {
      setFormError("Vui lòng chọn biên bản kiểm tra bạn muốn khiếu nại.");
      return;
    }

    setSubmitting(true);
    setFormError(null);
    try {
      const res = await createBookingComplaint(booking.id, {
        category,
        resolutionOption: isDeliveryIssue
          ? resolutionOption
          : category === "penalty_dispute"
            ? "penalty_review"
            : "none",
        inspectionSessionId: category === "penalty_dispute" ? inspectionSessionId : undefined,
        description: description.trim(),
        evidenceImages: evidenceImages.length > 0 ? evidenceImages : undefined,
      });

      if (!res.success || !res.data) {
        const msg = res.message ?? "Không thể gửi khiếu nại.";
        setFormError(msg);
        onError(msg);
        return;
      }

      setHistory((prev) => [res.data!, ...prev]);
      setDescription("");
      setEvidenceImages([]);
      onCreated("Đã gửi khiếu nại thành công. Quản lý sẽ kiểm tra và phản hồi sớm nhất.");
    } catch {
      const msg = "Không thể kết nối máy chủ. Vui lòng thử lại.";
      setFormError(msg);
      onError(msg);
    } finally {
      setSubmitting(false);
    }
  }

  return createPortal(
    <div className="fixed inset-0 z-[9990] flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-sand bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-sand px-5 py-4">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-5 w-5 text-oxblood" />
            <div>
              <h3 className="font-display text-lg font-bold text-ink">
                Gửi Khiếu Nại / Yêu Cầu Đổi Trả
              </h3>
              <p className="text-xs text-stone-500">
                Đơn #{booking.id.slice(0, 8).toUpperCase()} ·{" "}
                {booking.pickupMethod === "delivery" ? "Giao tận nơi" : "Nhận tại shop"}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-stone-500 hover:bg-parchment hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-5 p-5 text-xs">
          {/* Thông báo ngữ cảnh rõ ràng giữa Nhận tại shop vs Giao tận nơi */}
          {booking.pickupMethod !== "delivery" ? (
            <div className="flex items-start gap-2 rounded-xl border border-stone-200 bg-stone-50 p-3 text-[11px] text-stone-700">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-stone-600" />
              <span>
                Đơn <strong>Nhận tại shop</strong> được đồng kiểm trực tiếp 1-1 tại quầy trước khi ký nhận, nên không áp dụng khiếu nại đổi/trả giao nhận tận nơi. Nếu có vấn đề về biên bản phạt (trong 24h) hoặc hoàn cọc, bạn có thể chọn đúng mục tương ứng bên dưới.
              </span>
            </div>
          ) : eligibility.canDeliveryComplain && eligibility.deliveryWindowMinutesLeft !== null ? (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-[11px] font-medium text-emerald-900">
              <Clock className="h-4 w-4 shrink-0 text-emerald-700" />
              <span>
                Đơn giao tận nơi còn <strong>{eligibility.deliveryWindowMinutesLeft} phút</strong> trong cửa sổ 30 phút để gửi yêu cầu đổi/trả giao nhận.
              </span>
            </div>
          ) : eligibility.hasOpenDeliveryComplaint ? (
            <div className="flex items-start gap-2 rounded-xl border border-stone-200 bg-stone-50 p-3 text-[11px] text-stone-700">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-stone-600" />
              <span>
                Đơn này đang có khiếu nại giao nhận chưa xử lý xong — vui lòng chờ hoàn tất trước khi gửi thêm khiếu nại giao nhận.
              </span>
            </div>
          ) : eligibility.deliveryExpired ? (
            <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-[11px] text-amber-900">
              <Clock className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
              <span>
                Đã quá 30 phút kể từ lúc nhận hàng, các tùy chọn đổi/trả giao nhận đã được khóa theo quy định.
              </span>
            </div>
          ) : null}

          {eligibility.eligibleDisputeSessions.length > 0 && eligibility.penaltyMinutesLeft !== null ? (
            <div className="flex items-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50 p-3 text-[11px] font-medium text-indigo-950">
              <Clock className="h-4 w-4 shrink-0 text-indigo-700" />
              <span>
                Biên bản kiểm tra có khoản phạt còn{" "}
                <strong>
                  {Math.floor(eligibility.penaltyMinutesLeft / 60)} giờ {eligibility.penaltyMinutesLeft % 60} phút
                </strong>{" "}
                trong cửa sổ 24 giờ để gửi tranh chấp.
              </span>
            </div>
          ) : eligibility.penaltyExpired ? (
            <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-[11px] text-amber-900">
              <Clock className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
              <span>
                Đã quá 24 giờ kể từ lúc hoàn tất biên bản kiểm tra, tùy chọn tranh chấp phí phạt đã được khóa theo quy định.
              </span>
            </div>
          ) : null}

          {history.length > 0 && (
            <div className="space-y-2 rounded-xl border border-sand bg-parchment/40 p-3.5">
              <p className="font-bold text-ink">Khiếu nại đã gửi cho đơn này ({history.length})</p>
              <div className="space-y-2">
                {history.map((item) => {
                  const defaultBadge = STATUS_BADGE[item.status] ?? {
                    label: item.status,
                    className: "bg-stone-100 text-stone-700",
                  };
                  const isExchangeItem = item.resolutionOption === "exchange";
                  const newSize = booking.items?.[0]?.sizeLabel ? `Size ${booking.items[0].sizeLabel}` : "mẫu mới";
                  const matchedHistory = (booking.exchangeHistory ?? []).find((h) => h.complaintId === item.id);
                  const oldSizeRaw =
                    matchedHistory?.oldItem?.sizeLabel ?? booking.exchangeOldItem?.sizeLabel ?? null;
                  const oldSize = oldSizeRaw ? `Size ${oldSizeRaw}` : "mẫu cũ";
                  const isSwapped = matchedHistory?.swapped ?? booking.exchangeOldItem?.swapped ?? false;

                  let badge = defaultBadge;
                  let exchangeSummaryLine: string | null = null;
                  if (isExchangeItem) {
                    if (item.status === "awaiting_return" || item.status === "under_review") {
                      badge = {
                        label: isSwapped
                          ? `Đã đổi sang ${newSize} · Chờ thu hồi ${oldSize}`
                          : "Đã duyệt đổi mẫu · Chờ chọn mẫu mới",
                        className: "bg-blue-100 text-blue-800",
                      };
                    } else if (item.status === "resolved") {
                      badge = {
                        label: "Đã hoàn tất",
                        className: "bg-emerald-100 text-emerald-800",
                      };
                      if (matchedHistory?.oldItem) {
                        const targetSize = matchedHistory.newItem?.sizeLabel
                          ? `Size ${matchedHistory.newItem.sizeLabel}`
                          : newSize;
                        exchangeSummaryLine = `Đã đổi từ ${oldSize} → ${targetSize}`;
                      }
                    }
                  }
                  return (
                    <div key={item.id} className="rounded-lg border border-sand/80 bg-white p-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-ink">
                          {ALL_CATEGORY_OPTIONS.find((c) => c.value === item.category)?.label ?? item.category}
                        </span>
                        <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${badge.className}`}>
                          {badge.label}
                        </span>
                      </div>
                      {exchangeSummaryLine && (
                        <p className="mt-1 text-[11px] font-semibold text-emerald-800">
                          {exchangeSummaryLine}
                        </p>
                      )}
                      <p className="mt-1 text-stone-600">{item.description}</p>
                      {item.evidenceImages && item.evidenceImages.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {item.evidenceImages.map((url, idx) => (
                            <MediaThumbnailButton
                              key={`${url}-${idx}`}
                              url={url}
                              alt={`Bằng chứng ${idx + 1}`}
                              onClick={() => setHistoryLightbox({ urls: item.evidenceImages, index: idx })}
                              className="h-14 w-14 rounded border border-sand bg-white"
                            />
                          ))}
                        </div>
                      )}
                      {item.resolvedNote && (
                        <p className="mt-1.5 rounded bg-emerald-50 px-2 py-1 text-[11px] text-emerald-900">
                          <strong>Phản hồi Quản lý:</strong> {item.resolvedNote}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {formError && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 font-medium text-red-700">
                {formError}
              </div>
            )}

            <div>
              <label className="mb-1.5 block font-semibold text-ink">Loại vấn đề gặp phải</label>
              <select
                value={category}
                onChange={(e) => {
                  const val = e.target.value as ComplaintCategory;
                  setCategory(val);
                  if (val === "not_liked") setResolutionOption("return_refund");
                  else if (val === "delivery_mismatch" || val === "delivery_damage") setResolutionOption("exchange");
                  else if (val === "penalty_dispute") setResolutionOption("penalty_review");
                  else setResolutionOption("none");
                }}
                className="w-full rounded-xl border border-sand bg-white px-3 py-2 text-xs text-ink outline-none focus:border-lotus"
              >
                {availableCategories.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
              {selectedCategoryMeta && (
                <div className="mt-2 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50/70 p-2.5 text-[11px] text-amber-950">
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" />
                  <span>{selectedCategoryMeta.hint}</span>
                </div>
              )}
            </div>

            {isDeliveryIssue && (
              <div>
                <label className="mb-1.5 block font-semibold text-ink">Phương án hỗ trợ mong muốn</label>
                <div className="grid gap-2 sm:grid-cols-2">
                  <button
                    type="button"
                    disabled={category === "not_liked" && hasUsedNotLikedExchange}
                    onClick={() => setResolutionOption("exchange")}
                    className={`rounded-xl border p-3 text-left transition disabled:cursor-not-allowed disabled:opacity-50 ${
                      resolutionOption === "exchange"
                        ? "border-lotus bg-lotus/5 text-ink"
                        : "border-sand bg-white text-stone-600 hover:border-stone-400"
                    }`}
                  >
                    <p className="font-bold">1. Đổi sang mẫu / size khác</p>
                    <p className="mt-0.5 text-[11px]">
                      {category === "not_liked"
                        ? hasUsedNotLikedExchange
                          ? "Đơn đã dùng lượt đổi mẫu tối đa (1 lần)."
                          : "Tối đa 1 lần/đơn. Khách chịu phí ship đổi + chênh lệch."
                        : "Miễn phí ship 2 chiều nếu lỗi từ shop."}
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => setResolutionOption("return_refund")}
                    className={`rounded-xl border p-3 text-left transition ${
                      resolutionOption === "return_refund"
                        ? "border-lotus bg-lotus/5 text-ink"
                        : "border-sand bg-white text-stone-600 hover:border-stone-400"
                    }`}
                  >
                    <p className="font-bold">2. Trả hàng &amp; Hoàn tiền</p>
                    <p className="mt-0.5 text-[11px]">
                      {category === "not_liked"
                        ? "Hoàn 100% tiền thuê + cọc, không hoàn phí ship giao đi."
                        : "Hoàn 100% tổng đã thu (gồm cả phí ship) sau khi thu hồi hàng."}
                    </p>
                  </button>
                </div>
              </div>
            )}

            {category === "penalty_dispute" && (
              <div>
                <label className="mb-1.5 block font-semibold text-ink">Chọn biên bản kiểm tra cần tranh chấp</label>
                <select
                  value={inspectionSessionId}
                  onChange={(e) => setInspectionSessionId(e.target.value)}
                  className="w-full rounded-xl border border-sand bg-white px-3 py-2 text-xs text-ink outline-none focus:border-lotus"
                >
                  <option value="">-- Chọn biên bản --</option>
                  {eligibility.eligibleDisputeSessions.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.asset.garment.name} ({s.asset.assetCode}) — {s.findings.length} lỗi
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label className="font-semibold text-ink">Mô tả chi tiết *</label>
                <span className="text-[11px] text-stone-400">{description.trim().length}/2000</span>
              </div>
              <textarea
                rows={3}
                maxLength={2000}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Mô tả rõ tình trạng sản phẩm, lý do không ưng ý hoặc điểm chưa đồng ý trên biên bản (tối thiểu 10 ký tự)..."
                className="w-full rounded-xl border border-sand px-3 py-2 text-xs text-ink outline-none focus:border-lotus"
              />
            </div>

            <div>
              <MediaEvidenceUploader
                purpose="complaint"
                draftKey={`complaint:${booking.id}`}
                urls={evidenceImages}
                onChange={setEvidenceImages}
                maxFiles={10}
                allowVideo
                disabled={submitting}
                onUploadingChange={setUploading}
                onError={(msg) => setFormError(msg)}
                label={`Ảnh / Video bằng chứng ${isDeliveryIssue ? "*" : ""}`}
                emptyText="Chưa có tệp bằng chứng. Bạn có thể chụp/quay trực tiếp bằng Webcam, Camera điện thoại hoặc tải file ảnh/video."
                webcamTitle="Chụp ảnh / Quay video bằng chứng khiếu nại"
                webcamSubtitle="Ghi lại rõ lỗi sản phẩm hoặc video mở hộp"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-sand pt-4">
              {onOpenChatComplaint ? (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenChatComplaint(booking.id);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-sand px-3 py-2 font-semibold text-stone-700 hover:bg-parchment"
                >
                  <MessageSquare className="h-3.5 w-3.5 text-jade" />
                  <span>Nhắn tin nhanh với CSKH</span>
                </button>
              ) : (
                <span className="inline-flex items-center gap-1 text-[11px] text-stone-500">
                  <Clock className="h-3.5 w-3.5" /> Hỗ trợ giao nhận 30p · Tranh chấp phạt 24h
                </span>
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-xl border border-sand px-4 py-2 font-semibold text-stone-700 hover:bg-parchment"
                >
                  Đóng
                </button>
                <button
                  type="submit"
                  disabled={submitting || uploading}
                  className="rounded-xl bg-oxblood px-4 py-2 font-semibold text-white hover:bg-lotus disabled:opacity-50"
                >
                  {submitting ? "Đang gửi..." : "Gửi khiếu nại"}
                </button>
              </div>
            </div>
          </form>
        </div>
      </div>
      <MediaLightbox
        urls={historyLightbox?.urls ?? []}
        activeIndex={historyLightbox?.index ?? null}
        onClose={() => setHistoryLightbox(null)}
        onChangeIndex={(nextIndex) =>
          setHistoryLightbox((prev) => (prev ? { ...prev, index: nextIndex } : null))
        }
      />
    </div>,
    document.body,
  );
}
