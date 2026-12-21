"use client";

import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { readStoredSession } from "@/lib/auth";
import { MediaEvidenceUploader } from "@/components/common/media-evidence-uploader";
import {
  markBookingDelivered,
  type BookingResponse,
  type ConditionBeforeRental,
  type StaffBookingResponse,
} from "@/lib/api";
import { Box, PackageCheck, Sparkles, Truck, X } from "lucide-react";

type Props = {
  booking: StaffBookingResponse | null;
  onClose: () => void;
  onCompleted: (booking: BookingResponse, message: string) => void;
  onError: (message: string) => void;
};

const CONDITION_OPTIONS: { value: ConditionBeforeRental; label: string; hint: string }[] = [
  { value: "GOOD", label: "Tốt", hint: "Đạt chuẩn, không phát hiện lỗi trước khi đóng gói" },
  { value: "MINOR_DAMAGE", label: "Có lỗi nhẹ", hint: "Vẫn giao được, cần ghi rõ lỗi để đối chiếu khi khách trả" },
  { value: "MAJOR_DAMAGE", label: "Lỗi nặng", hint: "Không được xuất kho — vui lòng báo Quản lý xử lý sự cố" },
];

/**
 * Pha 1 (Giao tận nơi): Nhân viên kho lập biên bản xuất kho, chụp ảnh bộ đồ
 * (bắt buộc) & ảnh đóng gói niêm phong (tùy chọn) trước khi giao cho shipper.
 */
export function DispatchDeliveryModal({ booking, onClose, onCompleted, onError }: Props) {
  const [condition, setCondition] = useState<ConditionBeforeRental>("GOOD");
  const [correctProduct, setCorrectProduct] = useState(false);
  const [noVisibleDefect, setNoVisibleDefect] = useState(false);
  const [preparedBy, setPreparedBy] = useState("");
  const [carrierName, setCarrierName] = useState("");
  const [trackingCode, setTrackingCode] = useState("");
  const [garmentImages, setGarmentImages] = useState<string[]>([]);
  const [packagingImages, setPackagingImages] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const bookingId = booking?.id ?? null;

  useEffect(() => {
    if (!booking) return;
    const session = readStoredSession();
    setCondition("GOOD");
    setCorrectProduct(false);
    setNoVisibleDefect(false);
    setPreparedBy(session?.user.fullName ?? session?.user.email ?? "");
    setCarrierName("Shipper cửa hàng");
    setTrackingCode("");
    setGarmentImages([]);
    setPackagingImages([]);
    setUploading(false);
    setNote("");
    setSubmitting(false);
    setFormError(null);
    // Chỉ reset form khi mở đơn khác, tránh xóa ảnh đang chụp dở khi background refetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookingId]);

  const normalizedGarmentImages = useMemo(
    () => garmentImages.map((u) => u.trim()).filter(Boolean),
    [garmentImages],
  );
  const normalizedPackagingImages = useMemo(
    () => packagingImages.map((u) => u.trim()).filter(Boolean),
    [packagingImages],
  );

  if (!booking || typeof document === "undefined") return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!booking) return;
    setFormError(null);

    if (!correctProduct) {
      setFormError("Cần xác nhận đúng mẫu, đúng size và đúng mã tài sản trước khi xuất kho.");
      return;
    }
    if (condition === "MAJOR_DAMAGE") {
      setFormError("Sản phẩm có lỗi nặng không thể xuất kho. Vui lòng báo Quản lý xử lý sự cố.");
      return;
    }
    if (condition === "GOOD" && !noVisibleDefect) {
      setFormError("Cần xác nhận sản phẩm không có lỗi nhìn thấy trước khi đóng gói.");
      return;
    }
    if (condition === "MINOR_DAMAGE" && !note.trim()) {
      setFormError("Vui lòng mô tả lỗi nhẹ có sẵn trước khi đóng gói giao vận chuyển.");
      return;
    }
    if (normalizedGarmentImages.length === 0) {
      setFormError("Cần ít nhất 1 ảnh/video chụp bộ đồ & phụ kiện trước khi đóng gói.");
      return;
    }

    setSubmitting(true);
    try {
      const response = await markBookingDelivered(booking.id, {
        conditionBeforeRental: condition,
        conditionImages: normalizedGarmentImages,
        packagingImages: normalizedPackagingImages.length > 0 ? normalizedPackagingImages : undefined,
        correctProductConfirmed: correctProduct,
        noDefectConfirmed: noVisibleDefect,
        preparedBy: preparedBy.trim() || undefined,
        carrierName: carrierName.trim() || undefined,
        trackingCode: trackingCode.trim() || undefined,
        note: note.trim() || undefined,
      });

      if (!response.success || !response.data) {
        const message = response.message ?? "Không thể lập biên bản xuất kho giao vận chuyển.";
        setFormError(message);
        onError(message);
        return;
      }

      onCompleted(
        response.data,
        "Đã lập biên bản xuất kho (trạng thái chờ) và chuyển đơn sang đang giao hàng.",
      );
    } catch {
      const message = "Không thể kết nối đến máy chủ. Vui lòng thử lại.";
      setFormError(message);
      onError(message);
    } finally {
      setSubmitting(false);
    }
  }

  return createPortal(
    <div className="fixed inset-0 z-[9990] flex items-center justify-center bg-black/45 p-4 backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="dispatch-delivery-title"
        className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-xl border border-sand bg-white shadow-2xl"
      >
        <div className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-sand bg-white px-6 py-5">
          <div className="flex items-start gap-3">
            <div className="mt-1 rounded-xl bg-amber-50 p-2 text-amber-700 border border-amber-200">
              <Truck className="h-5 w-5" />
            </div>
            <div>
              <h2 id="dispatch-delivery-title" className="text-2xl font-bold text-ink">
                Biên bản xuất kho &amp; Giao vận chuyển
              </h2>
              <p className="mt-1 text-xs text-stone-500">
                Đơn {booking.id.slice(0, 8).toUpperCase()} · {booking.customerName ?? "Khách hàng"} ·{" "}
                <span className="font-medium text-amber-700">Biên bản sẽ ở trạng thái chờ Shipper xác nhận giao</span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="rounded-full p-2 text-stone-400 transition hover:bg-mist hover:text-ink disabled:opacity-40"
            aria-label="Đóng"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-6 p-6">
          <section className="rounded-xl border border-sand bg-parchment/40 p-4">
            <h3 className="text-xs font-bold uppercase tracking-[0.14em] text-stone-500">Sản phẩm xuất kho</h3>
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
                  Phụ kiện đóng gói kèm ({(booking.accessories ?? []).length})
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
            <h3 className="text-sm font-bold text-ink">Checklist kiểm tra tại kho</h3>
            <div className="mt-3 grid gap-3">
              <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-sand p-3 text-sm text-stone-700 transition hover:bg-mist">
                <input
                  type="checkbox"
                  checked={correctProduct}
                  onChange={(e) => setCorrectProduct(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-lotus"
                />
                <span>Sản phẩm &amp; phụ kiện đúng mẫu, đúng size và đúng mã tài sản trong đơn</span>
              </label>
              <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-sand p-3 text-sm text-stone-700 transition hover:bg-mist">
                <input
                  type="checkbox"
                  checked={noVisibleDefect}
                  onChange={(e) => setNoVisibleDefect(e.target.checked)}
                  disabled={condition !== "GOOD"}
                  className="mt-0.5 h-4 w-4 accent-lotus disabled:opacity-40"
                />
                <span>Trang phục &amp; phụ kiện không có lỗi nhìn thấy trước khi đóng gói</span>
              </label>
            </div>
          </section>

          <section>
            <label className="text-sm font-bold text-ink" htmlFor="dispatch-condition">
              Tình trạng bộ đồ trước khi gửi
            </label>
            <select
              id="dispatch-condition"
              value={condition}
              onChange={(e) => {
                const value = e.target.value as ConditionBeforeRental;
                setCondition(value);
                if (value !== "GOOD") setNoVisibleDefect(false);
              }}
              className="mt-2 w-full rounded-lg border border-sand bg-white px-3 py-2.5 text-sm outline-none focus:border-lotus"
            >
              {CONDITION_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label} — {option.hint}
                </option>
              ))}
            </select>
          </section>

          <section className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="mb-1.5 block text-xs font-bold text-ink" htmlFor="dispatch-prepared-by">
                Nhân viên xuất kho
              </label>
              <input
                id="dispatch-prepared-by"
                value={preparedBy}
                onChange={(e) => setPreparedBy(e.target.value)}
                maxLength={200}
                className="w-full rounded-lg border border-sand px-3 py-2 text-sm outline-none focus:border-lotus"
                placeholder="Họ tên nhân viên kho"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-bold text-ink" htmlFor="dispatch-carrier">
                Đơn vị vận chuyển / Shipper
              </label>
              <input
                id="dispatch-carrier"
                value={carrierName}
                onChange={(e) => setCarrierName(e.target.value)}
                maxLength={120}
                className="w-full rounded-lg border border-sand px-3 py-2 text-sm outline-none focus:border-lotus"
                placeholder="VD: Shipper cửa hàng, Ahamove..."
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-bold text-ink" htmlFor="dispatch-tracking">
                Mã vận đơn (nếu có)
              </label>
              <input
                id="dispatch-tracking"
                value={trackingCode}
                onChange={(e) => setTrackingCode(e.target.value)}
                maxLength={120}
                className="w-full rounded-lg border border-sand px-3 py-2 text-sm outline-none focus:border-lotus"
                placeholder="Không bắt buộc"
              />
            </div>
          </section>

          <section className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-4">
            <div className="mb-2 flex items-center gap-2">
              <PackageCheck className="h-4 w-4 text-emerald-700" />
              <h3 className="text-sm font-bold text-ink">1. Ảnh / Video bộ đồ &amp; phụ kiện trước khi đóng gói *</h3>
            </div>
            <p className="mb-3 text-xs text-stone-600">
              <strong>Bắt buộc:</strong> Ảnh này dùng làm mốc đối chiếu trước–sau khi khách trả đồ (và dùng cho AI kiểm tra).
            </p>
            <MediaEvidenceUploader
              purpose="handover"
              draftKey={`dispatch:${booking.id}:garment`}
              urls={garmentImages}
              onChange={setGarmentImages}
              maxFiles={20}
              allowVideo
              disabled={submitting}
              onUploadingChange={setUploading}
              onError={(msg) => setFormError(msg)}
              label="Ảnh trang phục & phụ kiện (tối thiểu 1 tệp)"
              emptyText="Chưa có ảnh trang phục. Chụp rõ toàn cảnh & chi tiết hoa văn/đính kết trước khi bỏ vào hộp."
              webcamTitle="Chụp ảnh / Quay video bộ đồ trước khi đóng gói"
              webcamSubtitle="Lưu làm bằng chứng đối chiếu trước khi thuê"
            />
          </section>

          <section className="rounded-xl border border-sand bg-parchment/30 p-4">
            <div className="mb-2 flex items-center gap-2">
              <Box className="h-4 w-4 text-stone-600" />
              <h3 className="text-sm font-bold text-ink">2. Ảnh kiện hàng đã đóng gói / niêm phong (Tùy chọn)</h3>
            </div>
            <p className="mb-3 text-xs text-stone-500">
              Không bắt buộc — nhưng nên chụp 1–2 ảnh hộp đã dán tem để đối chứng nếu xảy ra móp rách trên đường giao.
            </p>
            <MediaEvidenceUploader
              purpose="handover"
              draftKey={`dispatch:${booking.id}:packaging`}
              urls={packagingImages}
              onChange={setPackagingImages}
              maxFiles={10}
              allowVideo
              disabled={submitting}
              onUploadingChange={setUploading}
              onError={(msg) => setFormError(msg)}
              label="Ảnh đóng gói niêm phong (tùy chọn)"
              emptyText="Có thể bỏ qua hoặc chụp ảnh hộp hàng trước khi giao shipper."
              webcamTitle="Chụp ảnh kiện hàng đã đóng gói"
              webcamSubtitle="Bằng chứng tình trạng hộp khi rời kho"
            />
          </section>

          <section>
            <label className="mb-2 block text-sm font-bold text-ink" htmlFor="dispatch-note">
              Ghi chú xuất kho {condition === "MINOR_DAMAGE" ? "*" : "(tùy chọn)"}
            </label>
            <textarea
              id="dispatch-note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={1000}
              rows={3}
              className="w-full rounded-lg border border-sand px-3 py-2.5 text-sm outline-none focus:border-lotus"
              placeholder="Ghi rõ lỗi nhẹ nếu có hoặc lưu ý đóng gói cho shipper..."
            />
          </section>

          {formError && (
            <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              {formError}
            </div>
          )}

          <div className="sticky bottom-0 flex flex-col-reverse gap-3 border-t border-sand bg-white pt-4 sm:flex-row sm:justify-end">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="rounded-lg border border-sand px-5 py-2.5 text-sm font-semibold text-stone-600 transition hover:bg-mist disabled:opacity-40"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={submitting || uploading}
              className="rounded-lg bg-jade px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-forest disabled:opacity-40"
            >
              {submitting ? "Đang xuất kho..." : "Lập biên bản & Giao vận chuyển"}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}

