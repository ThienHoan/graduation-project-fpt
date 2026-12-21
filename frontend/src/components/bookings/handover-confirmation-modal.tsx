"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { readStoredSession } from "@/lib/auth";
import { MediaEvidenceUploader } from "@/components/common/media-evidence-uploader";
import { MediaLightbox } from "@/components/common/media-lightbox";
import { MediaThumbnailButton } from "@/components/common/media-thumbnail";
import {
  confirmBookingHandover,
  type BookingResponse,
  type ConditionBeforeRental,
  type DeliveryFailureReason,
  type StaffBookingResponse,
} from "@/lib/api";
import { QUICK_RENTAL_TERMS } from "@/lib/rental-policy";
import { AlertTriangle, CheckCircle2, PackageCheck, ShieldAlert, Sparkles, Truck, X } from "lucide-react";

type Props = {
  booking: StaffBookingResponse | null;
  onClose: () => void;
  onCompleted: (booking: BookingResponse, message: string) => void;
  onError: (message: string) => void;
};

const CONDITION_OPTIONS: { value: ConditionBeforeRental; label: string; hint: string }[] = [
  { value: "GOOD", label: "Tốt", hint: "Không phát hiện lỗi trước khi nhận" },
  { value: "MINOR_DAMAGE", label: "Có lỗi nhẹ", hint: "Vẫn có thể bàn giao, cần ghi rõ tình trạng" },
  { value: "MAJOR_DAMAGE", label: "Lỗi nặng", hint: "Chỉ có thể từ chối bàn giao" },
];

const CONDITION_LABELS: Record<string, string> = {
  GOOD: "Tốt (không có lỗi)",
  MINOR_DAMAGE: "Có lỗi nhẹ",
  MAJOR_DAMAGE: "Lỗi nặng",
};

const FAILURE_REASON_OPTIONS: Array<{
  value: DeliveryFailureReason;
  label: string;
  hint: string;
}> = [
  {
    value: "carrier_issue",
    label: "Lỗi vận chuyển / Kiện hư hỏng trên đường",
    hint: "Kiện móp rách, ướt, giao trễ... Khách được hoàn 100% cả tiền thuê, cọc và phí ship.",
  },
  {
    value: "customer_refused",
    label: "Khách từ chối nhận / Bom hàng (kiện nguyên vẹn)",
    hint: "Hàng & kiện nguyên vẹn nhưng khách từ chối nhận/không nghe máy. Hoàn tiền thuê & cọc, trừ phí ship.",
  },
];

export function HandoverConfirmationModal({ booking, onClose, onCompleted, onError }: Props) {
  const [condition, setCondition] = useState<ConditionBeforeRental>("GOOD");
  const [correctProduct, setCorrectProduct] = useState(false);
  const [noVisibleDefect, setNoVisibleDefect] = useState(false);
  const [customerAgreed, setCustomerAgreed] = useState(false);
  const [deliveredBy, setDeliveredBy] = useState("");
  const [receivedBy, setReceivedBy] = useState("");
  const [receiverPhone, setReceiverPhone] = useState("");
  const [imageUrls, setImageUrls] = useState<string[]>([]);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [note, setNote] = useState("");
  const [rejectMode, setRejectMode] = useState(false);
  const [failureReason, setFailureReason] = useState<DeliveryFailureReason | null>(null);
  const [phase1LightboxIndex, setPhase1LightboxIndex] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState<"CONFIRMED" | "REJECTED" | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const isDeliveryPhase2 = Boolean(
    booking &&
      booking.pickupMethod === "delivery" &&
      booking.status === "delivering" &&
      booking.handover?.status === "PENDING",
  );

  const bookingId = booking?.id ?? null;
  const bookingHandoverStatus = booking?.handover?.status ?? null;

  useEffect(() => {
    if (!booking) return;
    const session = readStoredSession();
    setCondition((booking.handover?.conditionBeforeRental as ConditionBeforeRental) ?? "GOOD");
    setCorrectProduct(false);
    setNoVisibleDefect(false);
    setCustomerAgreed(false);
    setDeliveredBy(
      booking.handover?.carrierName ??
        booking.handover?.deliveryPersonName ??
        session?.user.fullName ??
        session?.user.email ??
        "",
    );
    setReceivedBy(
      booking.deliverySnapshot?.receiverName ??
        booking.deliveryAddress?.receiverName ??
        booking.customerName ??
        "",
    );
    setReceiverPhone(
      booking.deliverySnapshot?.phone ??
        booking.deliveryAddress?.phone ??
        booking.customerPhone ??
        "",
    );
    setImageUrls([]);
    setUploadingImage(false);
    setNote("");
    setRejectMode(false);
    setFailureReason(null);
    setPhase1LightboxIndex(null);
    setSubmitting(null);
    setFormError(null);
    // Chỉ reset khi mở đơn khác hoặc trạng thái bàn giao đổi, tránh mất ảnh khi background refetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookingId, bookingHandoverStatus]);

  const normalizedImages = useMemo(
    () => imageUrls.map((url) => url.trim()).filter(Boolean),
    [imageUrls],
  );

  const phase1Photos = useMemo(() => {
    if (!booking?.handover) return [];
    return [...(booking.handover.images ?? []), ...(booking.handover.packagingImages ?? [])];
  }, [booking]);

  if (!booking || typeof document === "undefined") return null;

  async function submit(handoverStatus: "CONFIRMED" | "REJECTED") {
    if (!booking) return;
    const bookingId = booking.id;
    setFormError(null);

    if (isDeliveryPhase2) {
      if (handoverStatus === "CONFIRMED") {
        if (!customerAgreed) {
          setFormError("Cần xác nhận người nhận đã nhận kiện hàng và đồng ý điều khoản thuê.");
          return;
        }
        if (normalizedImages.length === 0) {
          setFormError("Cần chụp ít nhất 1 ảnh/video kiện hàng tại thời điểm giao cho khách.");
          return;
        }
        if (!deliveredBy.trim() || !receivedBy.trim()) {
          setFormError("Cần nhập đầy đủ tên shipper (người giao) và người nhận.");
          return;
        }
      } else {
        if (!rejectMode) {
          setRejectMode(true);
          return;
        }
        if (!failureReason) {
          setFormError("Vui lòng chọn nguyên nhân giao thất bại (lỗi vận chuyển hay khách từ chối nhận).");
          return;
        }
        if (!note.trim()) {
          setFormError("Cần ghi rõ lý do giao thất bại / khách từ chối nhận.");
          return;
        }
      }

      setSubmitting(handoverStatus);
      try {
        const response = await confirmBookingHandover(bookingId, {
          handoverStatus,
          deliveryPackageImages: normalizedImages.length > 0 ? normalizedImages : undefined,
          deliveryFailureReason: handoverStatus === "REJECTED" ? failureReason ?? undefined : undefined,
          customerAgreed: handoverStatus === "CONFIRMED" ? customerAgreed : false,
          deliveredBy: deliveredBy.trim() || undefined,
          receivedBy: receivedBy.trim() || undefined,
          receiverPhone: receiverPhone.trim() || undefined,
          note: note.trim() || undefined,
        });

        if (!response.success || !response.data) {
          const message = response.message ?? "Không thể cập nhật biên bản giao kiện.";
          setFormError(message);
          onError(message);
          return;
        }

        onCompleted(
          response.data,
          handoverStatus === "CONFIRMED"
            ? "Đã xác nhận giao kiện, đóng biên bản và chuyển đơn sang đang thuê."
            : "Đã ghi nhận giao thất bại. Biên bản được chuyển cho Quản lý xử lý hủy & hoàn tiền.",
        );
      } catch {
        const message = "Không thể kết nối đến máy chủ. Vui lòng thử lại.";
        setFormError(message);
        onError(message);
      } finally {
        setSubmitting(null);
      }
      return;
    }

    if (handoverStatus === "CONFIRMED") {
      if (!correctProduct || !customerAgreed) {
        setFormError("Cần xác nhận đúng sản phẩm và người nhận đồng ý.");
        return;
      }
      if (condition === "GOOD" && !noVisibleDefect) {
        setFormError("Cần xác nhận sản phẩm không có lỗi trước khi nhận.");
        return;
      }
      if (condition === "MAJOR_DAMAGE") {
        setFormError("Sản phẩm lỗi nặng không thể bàn giao. Vui lòng từ chối bàn giao.");
        return;
      }
      if (condition === "MINOR_DAMAGE" && !note.trim()) {
        setFormError("Vui lòng mô tả lỗi nhẹ trước khi xác nhận bàn giao.");
        return;
      }
      if (normalizedImages.length === 0) {
        setFormError("Cần ít nhất một ảnh sản phẩm tại thời điểm bàn giao.");
        return;
      }
      if (!deliveredBy.trim() || !receivedBy.trim()) {
        setFormError("Cần nhập đầy đủ người giao và người nhận.");
        return;
      }
    } else if (!note.trim()) {
      setFormError("Cần ghi rõ lý do từ chối bàn giao.");
      return;
    }

    setSubmitting(handoverStatus);
    try {
      const response = await confirmBookingHandover(bookingId, {
        handoverStatus,
        conditionBeforeRental: condition,
        conditionImages: normalizedImages.length > 0 ? normalizedImages : undefined,
        correctProductConfirmed: correctProduct,
        noDefectConfirmed: noVisibleDefect,
        customerAgreed,
        deliveredBy: deliveredBy.trim() || undefined,
        receivedBy: receivedBy.trim() || undefined,
        receiverPhone: receiverPhone.trim() || undefined,
        note: note.trim() || undefined,
      });

      if (!response.success || !response.data) {
        const message = response.message ?? "Không thể cập nhật biên bản bàn giao.";
        setFormError(message);
        onError(message);
        return;
      }

      onCompleted(
        response.data,
        handoverStatus === "CONFIRMED"
          ? "Đã xác nhận bàn giao và chuyển đơn sang trạng thái đang thuê."
          : "Đã ghi nhận từ chối bàn giao. Trạng thái đơn được giữ nguyên.",
      );
    } catch {
      const message = "Không thể kết nối đến máy chủ. Vui lòng thử lại.";
      setFormError(message);
      onError(message);
    } finally {
      setSubmitting(null);
    }
  }

  const busy = submitting !== null || uploadingImage;

  return createPortal(
    <div className="fixed inset-0 z-[9990] flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="handover-title"
        className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-xl border border-sand bg-white shadow-2xl"
      >
        <div className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-sand bg-white px-6 py-5">
          <div>
            <h2 id="handover-title" className="text-3xl text-ink">
              {isDeliveryPhase2 ? "Xác nhận giao kiện tận tay khách" : "Biên bản bàn giao"}
            </h2>
            <p className="mt-1 text-sm text-stone-500">
              Đơn {booking.id.slice(0, 8).toUpperCase()} · {booking.customerName ?? "Khách hàng"}
              {isDeliveryPhase2 && " · Chụp ảnh kiện hàng ngoài thực tế để đóng biên bản"}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting !== null}
            className="rounded-full p-2 text-stone-400 transition hover:bg-mist hover:text-ink disabled:opacity-40"
            aria-label="Đóng"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-7 p-6">
          {isDeliveryPhase2 ? (
            <>
              <section className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <PackageCheck className="h-4 w-4 text-emerald-700" />
                    <h3 className="text-xs font-bold uppercase tracking-[0.14em] text-emerald-900">
                      Bước xuất kho · Kho đã kiểm đồ &amp; niêm phong
                    </h3>
                  </div>
                  <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800">
                    Đang chờ Shipper xác nhận
                  </span>
                </div>
                <div className="mt-3 grid gap-2 text-xs text-stone-700 sm:grid-cols-3">
                  <div>
                    <span className="text-stone-500">NV xuất kho:</span>{" "}
                    <strong className="text-ink">{booking.handover?.preparedBy ?? "Nhân viên kho"}</strong>
                  </div>
                  <div>
                    <span className="text-stone-500">Tình trạng bộ đồ:</span>{" "}
                    <strong className="text-ink">
                      {CONDITION_LABELS[booking.handover?.conditionBeforeRental ?? "GOOD"] ?? "Tốt"}
                    </strong>
                  </div>
                  <div>
                    <span className="text-stone-500">Xuất kho lúc:</span>{" "}
                    <strong className="text-ink">
                      {booking.handover?.preparedAt
                        ? new Date(booking.handover.preparedAt).toLocaleString("vi-VN")
                        : "—"}
                    </strong>
                  </div>
                </div>
                {phase1Photos.length > 0 && (
                  <div className="mt-3">
                    <p className="text-[11px] font-semibold text-stone-600">
                      Ảnh bộ đồ &amp; đóng gói lúc xuất kho ({phase1Photos.length})
                    </p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {phase1Photos.map((url, idx) => (
                        <MediaThumbnailButton
                          key={`${url}-${idx}`}
                          url={url}
                          alt={`Ảnh xuất kho ${idx + 1}`}
                          onClick={() => setPhase1LightboxIndex(idx)}
                          className="h-16 w-16 rounded-lg border border-sand bg-white"
                        />
                      ))}
                    </div>
                  </div>
                )}
              </section>

              <section className="rounded-xl border border-sand bg-parchment/40 p-4">
                <h3 className="text-xs font-bold uppercase tracking-[0.14em] text-stone-500">
                  Sản phẩm trong kiện hàng ({booking.items.length})
                </h3>
                <ul className="mt-2.5 grid gap-2 sm:grid-cols-2">
                  {booking.items.map((item) => (
                    <li key={item.id} className="rounded-lg bg-white px-3 py-2 text-sm text-ink">
                      <span className="font-semibold">{item.garmentName ?? "Trang phục"}</span>
                      <span className="text-stone-500"> · Size {item.sizeLabel ?? "—"}</span>
                      <span className="block font-mono text-xs text-lotus">Asset: {item.assetCode ?? "Chưa gán"}</span>
                    </li>
                  ))}
                </ul>
              </section>

              <section>
                <div className="mb-3 rounded-xl border border-sky-200 bg-sky-50/60 p-3.5 text-xs text-sky-900">
                  <div className="flex items-center gap-2 font-bold text-sky-800">
                    <Truck className="h-4 w-4 shrink-0" />
                    <span>Hướng dẫn cho Shipper khi giao kiện</span>
                  </div>
                  <p className="mt-1 leading-relaxed">
                    Shipper chỉ cần xác nhận giao đúng kiện hàng còn nguyên niêm phong và chụp ảnh <strong>bên ngoài kiện hàng</strong> lúc trao cho khách (không cần mở hộp chụp bộ đồ bên trong). Khách có <strong>30 phút</strong> sau khi nhận để mở hộp kiểm tra và khiếu nại nếu có vấn đề.
                  </p>
                </div>

                <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-sand p-3 text-sm text-stone-700 transition hover:bg-mist">
                  <input
                    type="checkbox"
                    checked={customerAgreed}
                    onChange={(event) => setCustomerAgreed(event.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-lotus"
                  />
                  <span>
                    Đã giao tận tay kiện hàng nguyên vẹn cho người nhận; người nhận đồng ý nhận kiện và tuân thủ điều khoản thuê.
                  </span>
                </label>
              </section>

              <section className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-2 block text-sm font-bold text-ink" htmlFor="handover-delivered-by">
                    Người giao (Shipper) *
                  </label>
                  <input
                    id="handover-delivered-by"
                    value={deliveredBy}
                    onChange={(event) => setDeliveredBy(event.target.value)}
                    maxLength={200}
                    className="w-full rounded-lg border border-sand px-3 py-2.5 text-sm outline-none focus:border-lotus"
                    placeholder="Tên shipper / đơn vị vận chuyển"
                  />
                </div>
                <div>
                  <label className="mb-2 block text-sm font-bold text-ink" htmlFor="handover-received-by">
                    Người nhận thực tế *
                  </label>
                  <input
                    id="handover-received-by"
                    value={receivedBy}
                    onChange={(event) => setReceivedBy(event.target.value)}
                    maxLength={200}
                    className="w-full rounded-lg border border-sand px-3 py-2.5 text-sm outline-none focus:border-lotus"
                    placeholder="Họ tên người nhận kiện"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-2 block text-sm font-bold text-ink" htmlFor="handover-phone">
                    Số điện thoại người nhận
                  </label>
                  <input
                    id="handover-phone"
                    value={receiverPhone}
                    onChange={(event) => setReceiverPhone(event.target.value)}
                    maxLength={30}
                    className="w-full rounded-lg border border-sand px-3 py-2.5 text-sm outline-none focus:border-lotus"
                    placeholder="Không bắt buộc"
                  />
                </div>
              </section>

              <section>
                <div className="mb-2">
                  <h3 className="text-sm font-bold text-ink">
                    Ảnh / Video kiện hàng lúc giao cho khách {rejectMode ? "(khuyến nghị)" : "*"}
                  </h3>
                  <p className="mt-0.5 text-xs text-stone-500">
                    Chụp rõ kiện hàng/hộp bên ngoài &amp; tem vận đơn lúc trao cho khách (hoặc tình trạng kiện bị móp rách nếu giao thất bại).
                  </p>
                </div>
                <MediaEvidenceUploader
                  purpose="handover"
                  draftKey={`handover:${booking.id}:delivery`}
                  urls={imageUrls}
                  onChange={setImageUrls}
                  maxFiles={20}
                  allowVideo
                  disabled={submitting !== null}
                  onUploadingChange={setUploadingImage}
                  onError={(msg) => setFormError(msg)}
                  label="Ảnh / Video kiện hàng (tối thiểu 1 tệp khi giao thành công)"
                  emptyText="Chưa có ảnh kiện hàng. Hãy chụp hộp hàng trước khi hoàn tất giao."
                  webcamTitle="Chụp ảnh / Quay video kiện hàng lúc giao"
                  webcamSubtitle="Xác nhận kiện hàng giao tận tay khách"
                />
              </section>

              {rejectMode && (
                <section className="rounded-xl border border-red-200 bg-red-50/70 p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-sm font-bold text-red-800">
                      <AlertTriangle className="h-4 w-4 text-red-600" />
                      <span>Phân loại nguyên nhân giao thất bại *</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setRejectMode(false);
                        setFailureReason(null);
                        setFormError(null);
                      }}
                      className="text-xs font-semibold text-stone-500 hover:text-ink underline"
                    >
                      Quay lại giao thành công
                    </button>
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {FAILURE_REASON_OPTIONS.map((opt) => {
                      const active = failureReason === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => setFailureReason(opt.value)}
                          className={`rounded-xl border p-3 text-left transition ${
                            active
                              ? "border-red-500 bg-white ring-2 ring-red-200"
                              : "border-red-200 bg-white/70 hover:bg-white"
                          }`}
                        >
                          <div className="flex items-center gap-2">
                            <CheckCircle2
                              className={`h-4 w-4 shrink-0 ${active ? "text-red-600" : "text-stone-300"}`}
                            />
                            <span className="text-xs font-bold text-ink">{opt.label}</span>
                          </div>
                          <p className="mt-1 text-[11px] leading-relaxed text-stone-600">{opt.hint}</p>
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}

              <section>
                <label className="mb-2 block text-sm font-bold text-ink" htmlFor="handover-note">
                  {rejectMode ? "Chi tiết lý do giao thất bại *" : "Ghi chú giao nhận (tùy chọn)"}
                </label>
                <textarea
                  id="handover-note"
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                  maxLength={1000}
                  rows={3}
                  className="w-full rounded-lg border border-sand px-3 py-2.5 text-sm outline-none focus:border-lotus"
                  placeholder={
                    rejectMode
                      ? "Ghi rõ tình trạng kiện hoặc lý do khách từ chối nhận..."
                      : "Ghi chú thêm khi trao kiện cho khách..."
                  }
                />
              </section>
            </>
          ) : (
            <>
              <section className="rounded-xl border border-sand bg-parchment/40 p-4">
                <h3 className="text-xs font-bold uppercase tracking-[0.14em] text-stone-500">Sản phẩm bàn giao</h3>
                <ul className="mt-3 grid gap-2 sm:grid-cols-2">
                  {booking.items.map((item) => (
                    <li key={item.id} className="rounded-lg bg-white px-3 py-2 text-sm text-ink">
                      <span className="font-semibold">{item.garmentName ?? "Trang phục"}</span>
                      <span className="text-stone-500"> · Size {item.sizeLabel ?? "—"}</span>
                      <span className="block font-mono text-xs text-lotus">Asset: {item.assetCode ?? "Chưa gán"}</span>
                    </li>
                  ))}
                </ul>
                {(booking.accessories ?? []).length > 0 && (
                  <div className="mt-3">
                    <h4 className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.14em] text-stone-500">
                      <Sparkles className="h-3.5 w-3.5 text-lotus" />
                      Phụ kiện bàn giao kèm ({(booking.accessories ?? []).length})
                    </h4>
                    <ul className="mt-2 grid gap-2 sm:grid-cols-2">
                      {(booking.accessories ?? []).map((acc) => (
                        <li key={acc.id} className="rounded-lg bg-white px-3 py-2 text-sm text-ink">
                          <span className="font-semibold">{acc.accessoryName ?? "Phụ kiện"}</span>
                          <span className="text-stone-500"> · SL {acc.quantity}</span>
                          <span className="block font-mono text-xs text-lotus">Asset: {acc.assetCode ?? "Chưa gán"}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </section>

              <section>
                <div className="mb-3 rounded-xl border border-amber-200 bg-amber-50/70 p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                    <div className="flex items-center gap-2">
                      <ShieldAlert className="h-4 w-4 text-amber-700 shrink-0" />
                      <span className="text-xs font-bold uppercase tracking-[0.12em] text-amber-800">
                        Điều khoản sử dụng &amp; Chính sách bồi thường
                      </span>
                    </div>
                    <Link
                      href="/policy"
                      target="_blank"
                      rel="noreferrer"
                      className="text-[11px] font-semibold text-lotus underline underline-offset-2 hover:text-oxblood"
                    >
                      Xem toàn văn Hợp đồng
                    </Link>
                  </div>
                  <ul className="space-y-1 text-xs text-amber-900/80">
                    {QUICK_RENTAL_TERMS.map((term, idx) => (
                      <li key={idx} className="flex items-start gap-1.5">
                        <span className="font-bold text-amber-700">•</span>
                        <span>{term}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <h3 className="text-sm font-bold text-ink">Checklist bắt buộc</h3>
                <div className="mt-3 grid gap-3">
                  {[
                    { checked: correctProduct, set: setCorrectProduct, label: "Sản phẩm bàn giao đúng mẫu, đúng size và đúng asset trong đơn" },
                    { checked: noVisibleDefect, set: setNoVisibleDefect, label: "Sản phẩm không có lỗi nhìn thấy trước khi nhận" },
                    { checked: customerAgreed, set: setCustomerAgreed, label: "Khách/người nhận đã kiểm tra, đồng ý nhận và chấp thuận điều khoản sử dụng & đền bù" },
                  ].map((item) => (
                    <label key={item.label} className="flex cursor-pointer items-start gap-3 rounded-lg border border-sand p-3 text-sm text-stone-700 transition hover:bg-mist">
                      <input
                        type="checkbox"
                        checked={item.checked}
                        onChange={(event) => item.set(event.target.checked)}
                        className="mt-0.5 h-4 w-4 accent-lotus"
                      />
                      <span>{item.label}</span>
                    </label>
                  ))}
                </div>
              </section>

              <section>
                <label className="text-sm font-bold text-ink" htmlFor="handover-condition">Tình trạng trước khi thuê</label>
                <select
                  id="handover-condition"
                  value={condition}
                  onChange={(event) => {
                    const value = event.target.value as ConditionBeforeRental;
                    setCondition(value);
                    if (value !== "GOOD") setNoVisibleDefect(false);
                  }}
                  className="mt-2 w-full rounded-lg border border-sand bg-white px-3 py-2.5 text-sm outline-none focus:border-lotus"
                >
                  {CONDITION_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>{option.label} — {option.hint}</option>
                  ))}
                </select>
              </section>

              <section className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-2 block text-sm font-bold text-ink" htmlFor="handover-delivered-by">Người giao</label>
                  <input id="handover-delivered-by" value={deliveredBy} onChange={(event) => setDeliveredBy(event.target.value)} maxLength={200} className="w-full rounded-lg border border-sand px-3 py-2.5 text-sm outline-none focus:border-lotus" placeholder="Họ tên người giao" />
                </div>
                <div>
                  <label className="mb-2 block text-sm font-bold text-ink" htmlFor="handover-received-by">Người nhận</label>
                  <input id="handover-received-by" value={receivedBy} onChange={(event) => setReceivedBy(event.target.value)} maxLength={200} className="w-full rounded-lg border border-sand px-3 py-2.5 text-sm outline-none focus:border-lotus" placeholder="Họ tên người nhận" />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-2 block text-sm font-bold text-ink" htmlFor="handover-phone">Số điện thoại người nhận</label>
                  <input id="handover-phone" value={receiverPhone} onChange={(event) => setReceiverPhone(event.target.value)} maxLength={30} className="w-full rounded-lg border border-sand px-3 py-2.5 text-sm outline-none focus:border-lotus" placeholder="Không bắt buộc" />
                </div>
              </section>

              <section>
                <div className="mb-2">
                  <h3 className="text-sm font-bold text-ink">Ảnh / Video tại thời điểm bàn giao *</h3>
                  <p className="mt-0.5 text-xs text-stone-500">
                    Chụp trực tiếp bằng Webcam, Camera điện thoại hoặc tải file ảnh/video sản phẩm khi bàn giao.
                  </p>
                </div>
                <MediaEvidenceUploader
                  purpose="handover"
                  draftKey={`handover:${booking.id}:store`}
                  urls={imageUrls}
                  onChange={setImageUrls}
                  maxFiles={20}
                  allowVideo
                  disabled={submitting !== null}
                  onUploadingChange={setUploadingImage}
                  onError={(msg) => setFormError(msg)}
                  label="Bằng chứng bàn giao (tối thiểu 1 tệp)"
                  emptyText="Chưa có ảnh/video bàn giao. Vui lòng chụp hoặc tải lên để lưu biên bản."
                  webcamTitle="Chụp ảnh / Quay video biên bản bàn giao"
                  webcamSubtitle="Ghi lại tình trạng trang phục & phụ kiện tại thời điểm bàn giao"
                />
              </section>

              <section>
                <label className="mb-2 block text-sm font-bold text-ink" htmlFor="handover-note">Ghi chú / lý do từ chối</label>
                <textarea id="handover-note" value={note} onChange={(event) => setNote(event.target.value)} maxLength={1000} rows={4} className="w-full rounded-lg border border-sand px-3 py-2.5 text-sm outline-none focus:border-lotus" placeholder="Mô tả lỗi có sẵn hoặc lý do không thể bàn giao..." />
              </section>
            </>
          )}

          {formError && (
            <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{formError}</div>
          )}
        </div>

        <div className="sticky bottom-0 flex flex-col-reverse gap-3 border-t border-sand bg-white px-6 py-5 sm:flex-row sm:justify-end">
          <button type="button" disabled={submitting !== null} onClick={onClose} className="rounded-lg border border-sand px-5 py-2.5 text-sm font-semibold text-stone-600 transition hover:bg-mist disabled:opacity-40">Hủy</button>
          {isDeliveryPhase2 ? (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() => void submit("REJECTED")}
                className={`rounded-lg px-5 py-2.5 text-sm font-semibold transition disabled:opacity-40 ${
                  rejectMode
                    ? "bg-red-600 text-white hover:bg-red-700"
                    : "border border-red-300 text-red-700 hover:bg-red-50"
                }`}
              >
                {submitting === "REJECTED"
                  ? "Đang ghi nhận..."
                  : rejectMode
                    ? "Xác nhận giao thất bại"
                    : "Giao thất bại / Từ chối"}
              </button>
              {!rejectMode && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void submit("CONFIRMED")}
                  className="rounded-lg bg-lotus px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-oxblood disabled:opacity-40"
                >
                  {submitting === "CONFIRMED" ? "Đang xác nhận..." : "Xác nhận đã giao kiện"}
                </button>
              )}
            </>
          ) : (
            <>
              <button type="button" disabled={busy} onClick={() => void submit("REJECTED")} className="rounded-lg border border-red-300 px-5 py-2.5 text-sm font-semibold text-red-700 transition hover:bg-red-50 disabled:opacity-40">
                {submitting === "REJECTED" ? "Đang ghi nhận..." : "Từ chối bàn giao"}
              </button>
              <button type="button" disabled={busy} onClick={() => void submit("CONFIRMED")} className="rounded-lg bg-lotus px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-oxblood disabled:opacity-40">
                {submitting === "CONFIRMED" ? "Đang xác nhận..." : "Xác nhận bàn giao"}
              </button>
            </>
          )}
        </div>
      </div>

      <MediaLightbox
        urls={phase1Photos}
        activeIndex={phase1LightboxIndex}
        onClose={() => setPhase1LightboxIndex(null)}
        onChangeIndex={setPhase1LightboxIndex}
      />
    </div>,
    document.body,
  );
}
