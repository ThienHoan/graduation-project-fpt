"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ClipboardCheck,
  ExternalLink,
  Maximize2,
  RefreshCw,
  Search,
  ShieldAlert,
  Wallet,
} from "lucide-react";
import {
  getStaffComplaints,
  resolveStaffComplaint,
  type BookingComplaintResponse,
  type ResolveBookingComplaintPayload,
} from "@/lib/api";
import { ReturnPackageReceiptView } from "@/components/bookings/return-package-receipt-modal";
import { MediaLightbox } from "@/components/common/media-lightbox";
import { MediaThumbnailButton } from "@/components/common/media-thumbnail";

const CATEGORY_LABELS: Record<string, string> = {
  delivery_mismatch: "Giao sai mẫu / size / thiếu đồ",
  delivery_damage: "Hư hỏng / bẩn khi nhận",
  not_liked: "Không ưng ý / đổi ý",
  penalty_dispute: "Tranh chấp phí phạt kiểm tra",
  refund_issue: "Vấn đề hoàn tiền",
  other: "Khác",
};

const STATUS_BADGE: Record<string, { label: string; className: string }> = {
  open: { label: "Mới tiếp nhận", className: "bg-amber-100 text-amber-800" },
  awaiting_return: { label: "Chờ khách gửi trả", className: "bg-blue-100 text-blue-800" },
  under_review: { label: "Đã gửi trả · Chờ kiểm tra", className: "bg-purple-100 text-purple-800" },
  resolved: { label: "Đã xử lý", className: "bg-emerald-100 text-emerald-800" },
  rejected: { label: "Đã từ chối", className: "bg-red-100 text-red-800" },
};

function formatVND(amount: number) {
  return `${Math.max(0, Math.round(amount)).toLocaleString("vi-VN")}đ`;
}

function allowedActionsForComplaint(
  item: BookingComplaintResponse,
): Array<{ value: ResolveBookingComplaintPayload["action"]; label: string; disabled?: boolean; reason?: string }> {
  const bookingStatus = item.bookingSummary?.status ?? "";
  const stillWithCustomer =
    bookingStatus === "delivering" || bookingStatus === "renting" || bookingStatus === "overdue";
  const alreadyClosedBooking =
    bookingStatus === "cancelled" ||
    bookingStatus === "rejected" ||
    bookingStatus === "completed" ||
    bookingStatus === "refund_pending";

  if (item.category === "penalty_dispute") {
    return [
      { value: "adjust_penalty", label: "Thẩm định lại mức phạt biên bản kiểm tra" },
      { value: "reject", label: "Từ chối tranh chấp (Giữ nguyên biên bản phạt)" },
    ];
  }

  if (item.category === "refund_issue") {
    return [
      { value: "resolve_note_only", label: "Đã đối soát & Xác nhận xử lý hoàn tiền cho khách" },
      { value: "reject", label: "Từ chối khiếu nại hoàn tiền (Đã tính đúng chính sách)" },
    ];
  }

  if (item.category === "other") {
    return [
      { value: "resolve_note_only", label: "Xác nhận đã xử lý / Giải đáp cho khách" },
      { value: "reject", label: "Từ chối / Đóng phản ánh" },
    ];
  }

  if (alreadyClosedBooking) {
    return [
      { value: "resolve_note_only", label: "Xác nhận đã hỗ trợ / Giải quyết khiếu nại" },
      { value: "reject", label: "Từ chối khiếu nại" },
    ];
  }

  // delivery_mismatch | delivery_damage | not_liked
  if (
    item.resolutionOption === "exchange" &&
    (item.status === "awaiting_return" || item.status === "under_review")
  ) {
    return [
      {
        value: "confirm_exchange_return",
        label: "Đã nhận lại mẫu cũ — Hoàn tất đổi mẫu",
      },
      {
        value: "mark_awaiting_return",
        label: "Yêu cầu khách bổ sung ảnh / gửi trả lại mẫu cũ",
      },
      {
        value: "approve_return_refund",
        label: stillWithCustomer
          ? "Hoàn tất trả hàng & Tạo phiếu hoàn tiền (Khóa: chờ shop nhận lại đồ)"
          : "Đã nhận lại hàng — Hủy đơn & Tạo phiếu hoàn tiền",
        disabled: stillWithCustomer,
        reason: stillWithCustomer ? "Đơn đang ở tay khách, phải nhận lại đồ trước khi hoàn tiền." : undefined,
      },
      { value: "reject", label: "Từ chối khiếu nại" },
    ];
  }

  return [
    {
      value: "mark_awaiting_return",
      label: "Chấp thuận trả hàng — Chờ khách chụp ảnh & gửi trả về shop",
    },
    {
      value: "approve_return_refund",
      label: stillWithCustomer
        ? "Hoàn tất trả hàng & Tạo phiếu hoàn tiền (Khóa: chờ shop nhận lại đồ)"
        : "Đã nhận lại hàng — Hủy đơn & Tạo phiếu hoàn tiền",
      disabled: stillWithCustomer,
      reason: stillWithCustomer ? "Đơn đang ở tay khách, phải nhận lại đồ trước khi hoàn tiền." : undefined,
    },
    {
      value: "approve_exchange",
      label: "Duyệt đổi mẫu (Mở luồng chọn mẫu thay thế + chờ thu hồi mẫu cũ)",
    },
    { value: "reject", label: "Từ chối khiếu nại" },
  ];
}

function getDisputedSessionPenalty(item: BookingComplaintResponse): number {
  const bookingPenalty = Number(item.bookingSummary?.penaltyTotal ?? 0);
  const inspections = item.bookingSummary?.layer3Inspections ?? [];
  if (inspections.length <= 1) {
    return bookingPenalty;
  }
  const target = item.inspectionSessionId
    ? inspections.find((s) => s.id === item.inspectionSessionId)
    : inspections[0];
  if (!target || target.findings.length === 0) return bookingPenalty;

  const hasManagerRejected = target.findings.some((f) =>
    f.findingType.startsWith("[Quản lý từ chối phạt]"),
  );
  if (hasManagerRejected) return 0;

  const managerFindings = target.findings.filter((f) => f.findingType.startsWith("[Quản lý"));
  const officialFindings = managerFindings.length > 0 ? managerFindings : target.findings;
  const sum = officialFindings.reduce((acc, f) => acc + Number(f.penaltyAmount ?? 0), 0);
  return Math.min(bookingPenalty, sum);
}

export function ManagerComplaintsTab({
  onToast,
  onViewInspection,
  onResolved,
}: {
  onToast?: (type: "success" | "error", message: string) => void;
  onViewInspection?: (bookingId: string, sessionId?: string | null) => void;
  onResolved?: () => void;
}) {
  const [complaints, setComplaints] = useState<BookingComplaintResponse[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<BookingComplaintResponse | null>(null);
  const [lightbox, setLightbox] = useState<{ urls: string[]; index: number } | null>(null);
  const [action, setAction] = useState<ResolveBookingComplaintPayload["action"]>("mark_awaiting_return");
  const [faultParty, setFaultParty] = useState<ResolveBookingComplaintPayload["faultParty"]>("shop");
  const [bookingItemId, setBookingItemId] = useState<string>("");
  const [adjustedPenalty, setAdjustedPenalty] = useState<string>("0");
  const [resolvedNote, setResolvedNote] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const loadComplaints = useCallback(async () => {
    setLoading(true);
    try {
      const res = await getStaffComplaints({
        status: statusFilter !== "all" ? statusFilter : undefined,
        q: search.trim() || undefined,
      });
      if (res.success && Array.isArray(res.data)) {
        setComplaints(res.data);
      }
    } finally {
      setLoading(false);
    }
  }, [statusFilter, search]);

  useEffect(() => {
    void loadComplaints();
  }, [loadComplaints]);

  const availableActions = useMemo(
    () => (selected ? allowedActionsForComplaint(selected) : []),
    [selected],
  );

  function openResolveModal(item: BookingComplaintResponse) {
    setSelected(item);
    setResolvedNote("");
    setBookingItemId(item.bookingSummary?.items?.[0]?.id ?? "");
    const options = allowedActionsForComplaint(item);
    const firstEnabled = options.find((o) => !o.disabled) ?? options[0];

    if (item.category === "penalty_dispute") {
      setAction("adjust_penalty");
      setFaultParty("customer");
      setAdjustedPenalty(String(getDisputedSessionPenalty(item)));
    } else if (
      item.resolutionOption === "exchange" &&
      (item.status === "awaiting_return" || item.status === "under_review")
    ) {
      setFaultParty(item.faultParty === "customer" || item.faultParty === "carrier" ? item.faultParty : "shop");
      setAction("confirm_exchange_return");
    } else if (item.category === "not_liked") {
      setFaultParty("customer");
      if (item.resolutionOption === "exchange") {
        setAction("approve_exchange");
      } else {
        setAction(firstEnabled?.value ?? "mark_awaiting_return");
      }
    } else {
      setFaultParty("shop");
      if (item.resolutionOption === "exchange") {
        setAction("approve_exchange");
      } else {
        setAction(firstEnabled?.value ?? "mark_awaiting_return");
      }
    }
  }

  async function handleResolve(e: React.FormEvent) {
    e.preventDefault();
    if (!selected) return;
    if (resolvedNote.trim().length < 3) {
      onToast?.("error", "Vui lòng nhập ghi chú xử lý tối thiểu 3 ký tự.");
      return;
    }
    const chosenOption = availableActions.find((o) => o.value === action);
    if (chosenOption?.disabled) {
      onToast?.("error", chosenOption.reason ?? "Hành động này không hợp lệ ở trạng thái đơn hiện tại.");
      return;
    }
    setSubmitting(true);
    try {
      const res = await resolveStaffComplaint(selected.id, {
        action,
        faultParty: action === "reject" ? "customer" : faultParty,
        bookingItemId: action === "approve_exchange" && bookingItemId ? bookingItemId : undefined,
        adjustedPenaltyTotal: action === "adjust_penalty" ? Math.max(0, Number(adjustedPenalty) || 0) : undefined,
        resolvedNote: resolvedNote.trim(),
      });
      if (!res.success || !res.data) {
        onToast?.("error", res.message ?? "Không thể xử lý khiếu nại.");
        return;
      }
      onToast?.("success", "Đã cập nhật kết quả xử lý khiếu nại và đồng bộ đơn/tài chính.");
      setSelected(null);
      await loadComplaints();
      onResolved?.();
    } catch {
      onToast?.("error", "Lỗi kết nối máy chủ.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-sand bg-white p-4">
        <div className="flex items-center gap-2">
          <ShieldAlert className="h-5 w-5 text-oxblood" />
          <div>
            <h2 className="font-display text-lg font-bold text-ink">Quản Lý Khiếu Nại &amp; Tranh Chấp</h2>
            <p className="text-xs text-stone-500">
              Đối chiếu đủ 3 lớp ảnh (Bàn giao → Khách gửi trả → Kiểm tra tại shop) và kiểm soát dòng tiền hoàn trả.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void loadComplaints()}
          className="inline-flex items-center gap-1.5 rounded-xl border border-sand px-3 py-2 text-xs font-semibold text-stone-700 hover:bg-parchment"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          <span>Làm mới</span>
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-[220px] flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm theo tên khách, email hoặc nội dung..."
            className="w-full rounded-xl border border-sand bg-white py-2 pl-9 pr-3 text-xs text-ink outline-none focus:border-lotus"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-xl border border-sand bg-white px-3 py-2 text-xs font-medium text-ink outline-none focus:border-lotus"
        >
          <option value="all">Tất cả trạng thái</option>
          <option value="open">Mới tiếp nhận</option>
          <option value="awaiting_return">Chờ khách gửi trả</option>
          <option value="under_review">Đã gửi trả · Chờ kiểm tra</option>
          <option value="resolved">Đã xử lý</option>
          <option value="rejected">Đã từ chối</option>
        </select>
      </div>

      {loading ? (
        <div className="rounded-2xl border border-sand bg-white p-8 text-center text-xs text-stone-500">
          Đang tải danh sách khiếu nại...
        </div>
      ) : complaints.length === 0 ? (
        <div className="rounded-2xl border border-sand bg-white p-8 text-center text-xs text-stone-500">
          Không có khiếu nại nào phù hợp bộ lọc.
        </div>
      ) : (
        <div className="space-y-4">
          {complaints.map((item) => {
            const badge = STATUS_BADGE[item.status] ?? {
              label: item.status,
              className: "bg-stone-100 text-stone-700",
            };
            const isOpen =
              item.status === "open" || item.status === "awaiting_return" || item.status === "under_review";
            const summary = item.bookingSummary;
            const layer1 = summary?.layer1HandoverImages ?? [];
            const layer2 = summary?.layer2ReturnEvidence;
            const layer3 = summary?.layer3Inspections ?? [];

            return (
              <div key={item.id} className="space-y-3 rounded-2xl border border-sand bg-white p-4 text-xs shadow-2xs">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-ink">
                        Đơn #{item.bookingId.slice(0, 8).toUpperCase()}
                      </span>
                      <span className="rounded-full bg-parchment px-2.5 py-0.5 font-semibold text-lotus">
                        {CATEGORY_LABELS[item.category] ?? item.category}
                      </span>
                      <span className={`rounded-full px-2.5 py-0.5 font-bold ${badge.className}`}>
                        {badge.label}
                      </span>
                      {item.resolutionOption === "exchange" && (() => {
                        const cmp = summary?.exchangeComparison;
                        const resolvedNewItem = cmp?.newItem ?? summary?.items?.[0];
                        const newLabel = resolvedNewItem
                          ? `${resolvedNewItem.sizeLabel ? `Size ${resolvedNewItem.sizeLabel}` : resolvedNewItem.garmentName}`
                          : "mẫu mới";
                        const exchangeBadgeText = cmp?.swapped
                          ? `Đổi mẫu: Đã sang ${newLabel} (${summary?.status ?? ""})`
                          : item.status === "open"
                            ? "Đổi mẫu: Chờ duyệt"
                            : "Đổi mẫu: Chưa chọn mẫu mới";
                        const returnBadgeText =
                          item.status === "awaiting_return"
                            ? "Thu hồi mẫu cũ: Chờ khách gửi trả"
                            : item.status === "under_review"
                              ? "Thu hồi mẫu cũ: Khách đã chụp gửi trả"
                              : item.status === "resolved"
                                ? "Thu hồi mẫu cũ: Shop đã thu hồi (Đóng)"
                                : "Thu hồi mẫu cũ: Chưa mở";
                        return (
                          <>
                            <span className="rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-blue-800">
                              {exchangeBadgeText}
                            </span>
                            <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                              {returnBadgeText}
                            </span>
                          </>
                        );
                      })()}
                      {summary && (
                        <span className="rounded-full border border-sand px-2 py-0.5 text-[10px] font-medium text-stone-600">
                          {summary.pickupMethod === "delivery" ? "Giao tận nơi" : "Nhận tại shop"} · {summary.status}
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-stone-500">
                      Khách: <strong className="text-ink">{item.customerName ?? "Khách hàng"}</strong>
                      {item.customerPhone ? ` · ${item.customerPhone}` : ""} ·{" "}
                      {new Date(item.createdAt).toLocaleString("vi-VN")}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {onViewInspection && (item.inspectionSessionId || layer3.length > 0) && (
                      <button
                        type="button"
                        onClick={() => onViewInspection(item.bookingId, item.inspectionSessionId ?? layer3[0]?.id)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-sand bg-white px-3 py-2 font-semibold text-stone-700 hover:bg-parchment"
                      >
                        <ClipboardCheck className="h-3.5 w-3.5 text-lotus" />
                        <span>Xem biên bản kiểm tra</span>
                      </button>
                    )}
                    {isOpen && (
                      <button
                        type="button"
                        onClick={() => openResolveModal(item)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-lotus px-3.5 py-2 font-semibold text-white hover:bg-oxblood"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>Xử lý khiếu nại</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Thông tin món & tiền thực thu */}
                {summary && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sand/70 bg-parchment/30 px-3 py-2 text-[11px]">
                    <div className="flex flex-wrap items-center gap-2">
                      {(summary.items ?? []).map((it) => (
                        <span key={it.id} className="rounded-md bg-white px-2 py-0.5 font-medium text-ink border border-sand/60">
                          {it.garmentName} {it.sizeLabel ? `(${it.sizeLabel})` : ""} {it.assetCode ? `· ${it.assetCode}` : ""}
                        </span>
                      ))}
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-stone-600">
                      <span>Đã thu: <strong className="text-ink">{formatVND(summary.totalPaid ?? 0)}</strong></span>
                      <span>Cọc: <strong className="text-ink">{formatVND(summary.depositTotal)}</strong></span>
                      <span>Ship: <strong className="text-ink">{formatVND(summary.shippingFee)}</strong></span>
                      {summary.penaltyTotal > 0 && (
                        <span>Phạt: <strong className="text-red-700">{formatVND(summary.penaltyTotal)}</strong></span>
                      )}
                    </div>
                  </div>
                )}

                {/* Đối chiếu song song Mẫu cũ ↔ Mẫu mới (nếu là đổi mẫu) */}
                {summary?.exchangeComparison && (() => {
                  const cmp = summary.exchangeComparison;
                  const resolvedNewItem = cmp.newItem ?? summary.items?.[0];
                  const oldLabel = `${cmp.oldItem.garmentName}${cmp.oldItem.sizeLabel ? ` · Size ${cmp.oldItem.sizeLabel}` : ""}${cmp.oldItem.assetCode ? ` (${cmp.oldItem.assetCode})` : ""}`;
                  const newLabel = cmp.swapped && resolvedNewItem
                    ? `${resolvedNewItem.garmentName}${resolvedNewItem.sizeLabel ? ` · Size ${resolvedNewItem.sizeLabel}` : ""}${resolvedNewItem.assetCode ? ` (${resolvedNewItem.assetCode})` : ""}`
                    : "Khách chưa chọn mẫu mới";
                  return (
                    <div className="grid grid-cols-1 gap-2 rounded-xl border border-blue-200 bg-blue-50/40 p-3 text-[11px] sm:grid-cols-3">
                      <div>
                        <span className="block text-[10px] font-bold uppercase text-stone-500">Mẫu cũ (Snapshot)</span>
                        <span className="font-semibold text-ink">{oldLabel}</span>
                      </div>
                      <div>
                        <span className="block text-[10px] font-bold uppercase text-stone-500">Mẫu mới (Sau đổi)</span>
                        <span className={`font-semibold ${cmp.swapped ? "text-emerald-800" : "text-amber-700"}`}>
                          {newLabel}
                        </span>
                      </div>
                      <div>
                        <span className="block text-[10px] font-bold uppercase text-stone-500">Chênh lệch đổi mẫu</span>
                        <span className="font-semibold text-ink">
                          {cmp.chargeAmount > 0
                            ? `Thu thêm +${formatVND(cmp.chargeAmount)}`
                            : cmp.creditAmount > 0
                              ? `Hoàn chênh +${formatVND(cmp.creditAmount)}`
                              : "Ngang giá (0đ)"}
                        </span>
                      </div>
                    </div>
                  );
                })()}

                <p className="rounded-xl bg-mist/60 p-3 text-stone-700">{item.description}</p>

                {item.evidenceImages.length > 0 && (
                  <div>
                    <p className="mb-1 font-semibold text-stone-600">
                      Bằng chứng khách gửi kèm khiếu nại ({item.evidenceImages.length}):
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {item.evidenceImages.map((url, idx) => (
                        <MediaThumbnailButton
                          key={`${url}-${idx}`}
                          url={url}
                          alt={`Evidence ${idx + 1}`}
                          onClick={() => setLightbox({ urls: item.evidenceImages, index: idx })}
                          className="h-16 w-16 rounded-lg border border-sand bg-white"
                        />
                      ))}
                    </div>
                  </div>
                )}

                {/* Đối chiếu 3 lớp ảnh (Lớp 1 Giao đi ↔ Lớp 2 Khách gửi trả ↔ Lớp 3 Shop kiểm tra) */}
                {(layer1.length > 0 || (layer2 && layer2.images.length > 0) || layer3.length > 0) && (
                  <div className="grid gap-3 rounded-xl border border-sand/80 bg-parchment/20 p-3 md:grid-cols-3">
                    <div>
                      <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-jade">
                        Lớp 1 · Bàn giao đi ({layer1.length})
                      </p>
                      {layer1.length === 0 ? (
                        <p className="text-[11px] text-stone-400">Chưa có ảnh bàn giao</p>
                      ) : (
                        <div className="flex flex-wrap gap-1.5">
                          {layer1.map((url, i) => (
                            <MediaThumbnailButton
                              key={`l1-${i}`}
                              url={url}
                              alt={`Lớp 1 ${i + 1}`}
                              onClick={() => setLightbox({ urls: layer1, index: i })}
                              className="h-14 w-14 rounded border border-sand bg-white"
                            />
                          ))}
                        </div>
                      )}
                    </div>

                    <div>
                      <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-emerald-800">
                        Lớp 2 · Khách gửi trả ({layer2?.images.length ?? 0})
                      </p>
                      {!layer2 || layer2.images.length === 0 ? (
                        <p className="text-[11px] text-stone-400">Chưa có ảnh khách gửi trả</p>
                      ) : (
                        <>
                          <div className="flex flex-wrap gap-1.5">
                            {layer2.images.map((url, i) => (
                              <MediaThumbnailButton
                                key={`l2-${i}`}
                                url={url}
                                alt={`Lớp 2 ${i + 1}`}
                                onClick={() => setLightbox({ urls: layer2.images, index: i })}
                                className="h-14 w-14 rounded border border-emerald-300 bg-white"
                              />
                            ))}
                          </div>
                          {(layer2.carrierName || layer2.trackingCode) && (
                            <p className="mt-1 text-[10px] text-emerald-900">
                              {layer2.carrierName ?? "Vận chuyển"} {layer2.trackingCode ? `· ${layer2.trackingCode}` : ""}
                            </p>
                          )}
                        </>
                      )}
                    </div>

                    <div>
                      <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-lotus">
                        Lớp 3 · Shop kiểm tra ({layer3.reduce((s, x) => s + x.photos.length, 0)})
                      </p>
                      {layer3.length === 0 ? (
                        <p className="text-[11px] text-stone-400">Chưa có phiên kiểm tra</p>
                      ) : (
                        <div className="space-y-1.5">
                          <div className="flex flex-wrap gap-1.5">
                            {(() => {
                              const l3Photos = layer3.flatMap((s) => s.photos);
                              const l3Urls = l3Photos.map((p) => p.imageUrl);
                              return l3Photos.map((p, i) => (
                                <MediaThumbnailButton
                                  key={p.id}
                                  url={p.imageUrl}
                                  alt="Lớp 3"
                                  onClick={() => setLightbox({ urls: l3Urls, index: i })}
                                  className="h-14 w-14 rounded border border-lotus/30 bg-white"
                                />
                              ));
                            })()}
                          </div>
                          {layer3.flatMap((s) => {
                            const managerFindings = s.findings.filter((f) => f.findingType.startsWith("[Quản lý"));
                            const displayFindings = managerFindings.length > 0 ? managerFindings : s.findings;
                            return displayFindings;
                          }).map((f) => (
                            <p key={f.id} className="text-[10px] text-red-700">
                              • {f.findingType}: <strong>{formatVND(f.penaltyAmount)}</strong>
                            </p>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* Lớp 2.5 — biên bản shop nhận kiện CHƯA MỞ (mắt xích giữa ảnh khách gửi và ảnh kiểm tra) */}
                {summary?.packageReceipt && (
                  <ReturnPackageReceiptView receipt={summary.packageReceipt} title="Lớp 2.5 · Shop nhận kiện" />
                )}

                {item.resolvedNote && (
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-2.5 text-emerald-950">
                    <strong>Kết luận ({item.faultParty}):</strong> {item.resolvedNote}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {selected && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleResolve}
            className="max-h-[90vh] w-full max-w-lg space-y-4 overflow-y-auto rounded-2xl border border-sand bg-white p-5 text-xs shadow-xl"
          >
            <div className="flex items-center gap-2 border-b border-sand pb-3">
              <AlertCircle className="h-5 w-5 text-lotus" />
              <div>
                <h3 className="font-display text-base font-bold text-ink">
                  Chốt phương án xử lý khiếu nại
                </h3>
                <p className="text-[11px] text-stone-500">
                  Đơn #{selected.bookingId.slice(0, 8).toUpperCase()} · Trạng thái đơn: {selected.bookingSummary?.status ?? "N/A"}
                </p>
              </div>
            </div>

            <div>
              <label className="mb-1 block font-semibold text-ink">Bên chịu trách nhiệm</label>
              <select
                value={action === "reject" ? "customer" : faultParty}
                disabled={action === "reject"}
                onChange={(e) => {
                  const nextFault = e.target.value as "shop" | "customer" | "carrier";
                  setFaultParty(nextFault);
                  if (selected.category === "penalty_dispute" && nextFault === "customer") {
                    setAdjustedPenalty(String(getDisputedSessionPenalty(selected)));
                  }
                }}
                className="w-full rounded-xl border border-sand bg-white px-3 py-2 text-xs text-ink disabled:bg-stone-100"
              >
                {selected.category === "other" || selected.category === "refund_issue" || selected.bookingSummary?.status === "cancelled" ? (
                  <>
                    <option value="shop">Phía Cửa hàng (Shop hỗ trợ / xử lý)</option>
                    <option value="customer">Phía Khách hàng</option>
                  </>
                ) : (
                  <>
                    <option value="shop">Lỗi từ Shop (Hoàn 100% / Miễn phạt)</option>
                    <option value="customer">
                      {selected.category === "penalty_dispute"
                        ? "Khách hàng chịu trách nhiệm (Giữ / Điều chỉnh mức phạt)"
                        : "Khách đổi ý / lỗi từ Khách (Không hoàn phí ship giao đi)"}
                    </option>
                    {selected.bookingSummary?.pickupMethod === "delivery" && (
                      <option value="carrier">Lỗi Đơn vị vận chuyển (Miễn phạt cho khách)</option>
                    )}
                  </>
                )}
              </select>
            </div>

            <div>
              <label className="mb-1 block font-semibold text-ink">Hành động xử lý</label>
              <select
                value={action}
                onChange={(e) => {
                  const nextAction = e.target.value as ResolveBookingComplaintPayload["action"];
                  setAction(nextAction);
                  if (nextAction === "reject") {
                    setFaultParty("customer");
                  }
                }}
                className="w-full rounded-xl border border-sand bg-white px-3 py-2 text-xs text-ink"
              >
                {availableActions.map((opt) => (
                  <option key={opt.value} value={opt.value} disabled={opt.disabled}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            {action === "approve_exchange" && (selected.bookingSummary?.items?.length ?? 0) > 0 && (
              <div>
                <label className="mb-1 block font-semibold text-ink">Chọn món cần đổi mẫu</label>
                <select
                  value={bookingItemId}
                  onChange={(e) => setBookingItemId(e.target.value)}
                  className="w-full rounded-xl border border-sand bg-white px-3 py-2 text-xs text-ink"
                >
                  {(selected.bookingSummary?.items ?? []).map((it) => (
                    <option key={it.id} value={it.id}>
                      {it.garmentName}
                      {it.sizeLabel ? ` · Size ${it.sizeLabel}` : ""}
                      {it.assetCode ? ` (${it.assetCode})` : ""}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Thông tin phiếu hoàn tiền của đơn (dành riêng cho refund_issue) */}
            {selected.category === "refund_issue" && selected.bookingSummary && (
              <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-[11px] text-amber-950 space-y-2">
                <div className="flex items-center gap-1.5 font-bold text-amber-900">
                  <Wallet className="h-4 w-4" />
                  <span>Thông tin phiếu hoàn tiền trên đơn</span>
                </div>
                {!selected.bookingSummary.refunds || selected.bookingSummary.refunds.length === 0 ? (
                  <p className="text-amber-900">Đơn chưa có phiếu hoàn tiền nào được tạo.</p>
                ) : (
                  <div className="space-y-1.5">
                    {selected.bookingSummary.refunds.map((rf) => (
                      <div key={rf.id} className="rounded-lg border border-amber-200/80 bg-white p-2 space-y-0.5">
                        <div className="flex items-center justify-between font-bold">
                          <span>{formatVND(rf.amount)} · {rf.refundMethod === "cash" ? "Tiền mặt" : "Chuyển khoản"}</span>
                          <span className="uppercase text-[10px] text-lotus">{rf.status}</span>
                        </div>
                        {rf.bankName && (
                          <p className="text-stone-600">
                            STK: {rf.bankName} — {rf.bankAccountNumber} ({rf.bankAccountHolder})
                          </p>
                        )}
                        {rf.reason && <p className="text-stone-500">Lý do: {rf.reason}</p>}
                        {rf.proofImageUrl && (
                          <a
                            href={rf.proofImageUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 font-semibold text-lotus hover:underline"
                          >
                            Xem ảnh chứng từ chuyển khoản <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Preview dòng tiền hoàn trả: chỉ hiện khi đơn còn sống, có tiền đã thu và chọn hoàn trả */}
            {selected.bookingSummary &&
              selected.bookingSummary.status !== "cancelled" &&
              (selected.bookingSummary.totalPaid ?? 0) > 0 &&
              (action === "approve_return_refund" || action === "mark_awaiting_return") && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 text-[11px] text-emerald-950">
                <div className="flex items-center gap-1.5 font-bold text-emerald-800">
                  <Wallet className="h-4 w-4" />
                  <span>Dự kiến hoàn tiền khi hoàn tất trả hàng</span>
                </div>
                <div className="mt-1.5 space-y-0.5">
                  <p>Tổng khách đã thanh toán: <strong>{formatVND(selected.bookingSummary.totalPaid ?? 0)}</strong></p>
                  <p>Phí vận chuyển giao đi: <strong>{formatVND(selected.bookingSummary.shippingFee)}</strong></p>
                  <p className="text-xs font-bold text-emerald-900">
                    Số tiền sẽ tạo phiếu hoàn:{" "}
                    {faultParty === "customer"
                      ? `${formatVND(selected.bookingSummary.refundIfCustomerFault ?? 0)} (Không hoàn phí ship giao đi)`
                      : `${formatVND(selected.bookingSummary.refundIfShopFault ?? 0)} (Hoàn 100% gồm cả phí ship)`}
                  </p>
                </div>
              </div>
            )}

            {action === "adjust_penalty" && (
              <div className="space-y-1.5">
                <label className="block font-semibold text-ink">
                  Mức phạt sau thẩm định (VND) — Hiện tại: {formatVND(getDisputedSessionPenalty(selected))}
                </label>
                <input
                  type="number"
                  min={0}
                  step={1000}
                  value={faultParty !== "customer" ? "0" : adjustedPenalty}
                  disabled={faultParty !== "customer"}
                  onChange={(e) => setAdjustedPenalty(e.target.value)}
                  className="w-full rounded-xl border border-sand px-3 py-2 text-xs text-ink disabled:bg-stone-100"
                />
                <p className="text-[11px] text-stone-500">
                  {faultParty !== "customer"
                    ? "Đã chọn lỗi Shop/Vận chuyển → tự động miễn phạt 0đ và hoàn lại đủ cọc. Chọn 'Khách hàng chịu trách nhiệm' ở trên nếu muốn nhập mức phạt cụ thể."
                    : "Nhập 0 nếu miễn phạt hoàn toàn, hoặc nhập số tiền giảm phạt mới. Hệ thống sẽ tự động cập nhật lại phiếu hoàn cọc."}
                </p>
              </div>
            )}

            <div>
              <div className="mb-1 flex items-center justify-between">
                <label className="font-semibold text-ink">Ghi chú kết luận gửi khách *</label>
                <span className="text-[11px] text-stone-400">{resolvedNote.trim().length}/1500</span>
              </div>
              <textarea
                rows={3}
                maxLength={1500}
                value={resolvedNote}
                onChange={(e) => setResolvedNote(e.target.value)}
                placeholder="Ghi rõ lý do & hướng giải quyết (tối thiểu 3 ký tự)..."
                className="w-full rounded-xl border border-sand px-3 py-2 text-xs text-ink outline-none focus:border-lotus"
              />
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-sand pt-3">
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="rounded-xl border border-sand px-4 py-2 font-semibold text-stone-700 hover:bg-parchment"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="rounded-xl bg-lotus px-4 py-2 font-semibold text-white hover:bg-oxblood disabled:opacity-50"
              >
                {submitting ? "Đang lưu..." : "Xác nhận xử lý"}
              </button>
            </div>
          </form>
        </div>
      )}
      <MediaLightbox
        urls={lightbox?.urls ?? []}
        activeIndex={lightbox?.index ?? null}
        onClose={() => setLightbox(null)}
        onChangeIndex={(nextIndex) =>
          setLightbox((prev) => (prev ? { ...prev, index: nextIndex } : null))
        }
      />
    </div>
  );
}
