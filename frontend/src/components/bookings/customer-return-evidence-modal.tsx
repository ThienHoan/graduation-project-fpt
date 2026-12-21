"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { X, CheckCircle2, Camera, ShieldCheck } from "lucide-react";
import { submitBookingReturnEvidence, type BookingResponse } from "@/lib/api";
import { MediaEvidenceUploader } from "@/components/common/media-evidence-uploader";

type Props = {
  booking: BookingResponse | null;
  onClose: () => void;
  onSubmitted: (updated: BookingResponse, message: string) => void;
  onError: (message: string) => void;
};

export function CustomerReturnEvidenceModal({ booking, onClose, onSubmitted, onError }: Props) {
  const [images, setImages] = useState<string[]>([]);
  const [carrierName, setCarrierName] = useState("");
  const [trackingCode, setTrackingCode] = useState("");
  const [note, setNote] = useState("");
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const activeExchangeComplaint = booking
    ? (booking.complaints ?? []).find(
        (c) =>
          c.resolutionOption === "exchange" &&
          (c.status === "open" || c.status === "awaiting_return" || c.status === "under_review"),
      )
    : undefined;
  const isExchangeReturn = Boolean(activeExchangeComplaint);
  const activeEvidence = booking
    ? isExchangeReturn
      ? booking.exchangeReturnEvidence
      : booking.returnEvidence
    : null;

  useEffect(() => {
    if (!booking) return;
    setImages(activeEvidence?.images ?? []);
    setCarrierName(activeEvidence?.carrierName ?? "");
    setTrackingCode(activeEvidence?.trackingCode ?? "");
    setNote(activeEvidence?.note ?? "");
    setFormError(null);
  }, [booking, activeEvidence]);

  if (!booking || typeof document === "undefined") return null;

  const isLocked = Boolean(activeEvidence?.receivedAt);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!booking) return;
    if (images.length < 1) {
      setFormError("Vui lòng chụp/tải ít nhất 1 ảnh hoặc video bằng chứng gửi trả.");
      return;
    }
    setSubmitting(true);
    setFormError(null);
    try {
      const res = await submitBookingReturnEvidence(booking.id, {
        returnImages: images,
        carrierName: carrierName.trim() || undefined,
        trackingCode: trackingCode.trim() || undefined,
        note: note.trim() || undefined,
      });
      if (!res.success || !res.data) {
        const msg = res.message ?? "Không thể gửi bằng chứng trả hàng.";
        setFormError(msg);
        onError(msg);
        return;
      }
      onSubmitted(
        res.data,
        isExchangeReturn
          ? "Đã lưu ảnh bằng chứng gửi trả mẫu cũ. Vui lòng bàn giao mẫu cũ cho đơn vị vận chuyển về shop."
          : "Đã lưu ảnh bằng chứng gửi trả. Bạn có thể bàn giao gói hàng cho đơn vị vận chuyển.",
      );
      onClose();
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
      <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-sand bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-sand px-5 py-4">
          <div className="flex items-center gap-2">
            <Camera className="h-5 w-5 text-lotus" />
            <div>
              <h3 className="font-display text-lg font-bold text-ink">
                {isExchangeReturn ? "Chụp Ảnh Gửi Trả Mẫu Cũ (Đổi mẫu)" : "Chụp Ảnh Bằng Chứng Gửi Trả"}
              </h3>
              <p className="text-xs text-stone-500">
                Đơn #{booking.id.slice(0, 8).toUpperCase()} ·{" "}
                {isExchangeReturn
                  ? "Chụp ảnh hiện trạng mẫu cũ trước khi hoàn trả về cửa hàng"
                  : "Bảo vệ quyền lợi của bạn trước khi bàn giao vận chuyển"}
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

        <form onSubmit={handleSubmit} className="space-y-4 p-5 text-xs">
          {isExchangeReturn && booking.exchangeOldItem && (
            <div className="rounded-xl border border-amber-200 bg-amber-50/80 p-3.5 text-amber-950">
              <p className="font-bold text-amber-900">
                Mẫu cũ cần hoàn trả để đổi mẫu: {booking.exchangeOldItem.garmentName}
                {booking.exchangeOldItem.sizeLabel ? ` · Size ${booking.exchangeOldItem.sizeLabel}` : ""}
                {booking.exchangeOldItem.assetCode ? ` · Mã ${booking.exchangeOldItem.assetCode}` : ""}
              </p>
              <p className="mt-0.5 text-[11px] text-amber-800">
                Lưu ý: Đây là bước xác nhận gửi trả <strong>món đồ cũ</strong> về cửa hàng, tách biệt với lần trả đồ mới cuối kỳ thuê.
              </p>
            </div>
          )}

          <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 text-emerald-950">
            <div className="flex items-center gap-1.5 font-bold text-emerald-800">
              <ShieldCheck className="h-4 w-4 shrink-0" />
              <span>Tại sao cần chụp ảnh trước khi gửi trả?</span>
            </div>
            <ul className="mt-1.5 space-y-1 text-[11px] leading-relaxed text-emerald-900">
              <li>1. Chứng minh trang phục &amp; đầy đủ phụ kiện còn nguyên vẹn trước khi rời tay bạn.</li>
              <li>2. Nếu gói hàng bị rách/ướt/móp trong lúc vận chuyển chiều về, shop sẽ đối chiếu ảnh này để <strong>miễn trừ phạt cho bạn</strong>.</li>
              <li>3. Bắt buộc tối thiểu <strong>1 ảnh hoặc video</strong> (khuyến khích chụp rõ trang phục + phụ kiện và gói hàng đã niêm phong ghi mã đơn).</li>
            </ul>
          </div>

          {formError && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-red-700 font-medium">
              {formError}
            </div>
          )}

          <div>
            <MediaEvidenceUploader
              purpose="return-evidence"
              draftKey={`return-evidence:${booking.id}:${isExchangeReturn ? "exchange" : "return"}`}
              urls={images}
              onChange={setImages}
              maxFiles={10}
              allowVideo
              disabled={isLocked || submitting}
              onUploadingChange={setUploading}
              onError={(msg) => setFormError(msg)}
              label="Ảnh / Video hiện trạng & gói hàng (tối thiểu 1 tệp)"
              emptyText="Chưa có tệp nào. Hãy chụp/quay rõ trang phục, phụ kiện và gói hàng đã niêm phong."
              webcamTitle="Chụp ảnh / Quay video bằng chứng gửi trả (Lớp 2)"
              webcamSubtitle="Ghi lại hiện trạng trang phục & gói hàng trước khi gửi trả"
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-semibold text-stone-700">Đơn vị vận chuyển / Shipper</label>
              <input
                type="text"
                maxLength={120}
                value={carrierName}
                disabled={isLocked}
                onChange={(e) => setCarrierName(e.target.value)}
                placeholder="VD: GrabExpress, Ahamove, GHTK..."
                className="w-full rounded-xl border border-sand px-3 py-2 text-xs text-ink outline-none focus:border-lotus disabled:bg-stone-100"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold text-stone-700">Mã vận đơn (nếu có)</label>
              <input
                type="text"
                maxLength={120}
                value={trackingCode}
                disabled={isLocked}
                onChange={(e) => setTrackingCode(e.target.value)}
                placeholder="VD: GHTK123456"
                className="w-full rounded-xl border border-sand px-3 py-2 text-xs text-ink outline-none focus:border-lotus disabled:bg-stone-100"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block font-semibold text-stone-700">Ghi chú thêm khi gửi trả</label>
            <textarea
              rows={2}
              maxLength={1000}
              value={note}
              disabled={isLocked}
              onChange={(e) => setNote(e.target.value)}
              placeholder="VD: Đã bỏ đủ 1 áo, 1 trâm cài, 1 quạt vào túi zip..."
              className="w-full rounded-xl border border-sand px-3 py-2 text-xs text-ink outline-none focus:border-lotus disabled:bg-stone-100"
            />
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-sand pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-sand px-4 py-2 font-semibold text-stone-700 hover:bg-parchment"
            >
              Đóng
            </button>
            {!isLocked ? (
              <button
                type="submit"
                disabled={submitting || uploading}
                className="inline-flex items-center gap-1.5 rounded-xl bg-lotus px-4 py-2 font-semibold text-white hover:bg-oxblood disabled:opacity-50"
              >
                <CheckCircle2 className="h-4 w-4" />
                <span>{submitting ? "Đang gửi..." : "Xác nhận gửi trả kèm ảnh"}</span>
              </button>
            ) : (
              <span className="rounded-xl bg-emerald-100 px-3 py-2 font-semibold text-emerald-800">
                Shop đã nhận lại hàng — hồ sơ đã khóa
              </span>
            )}
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}
