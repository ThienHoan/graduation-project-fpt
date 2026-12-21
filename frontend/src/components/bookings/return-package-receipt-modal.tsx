"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { X, PackageCheck, PackageX, PackageOpen, Store, ShieldCheck, AlertTriangle } from "lucide-react";
import {
  confirmBookingExchangeReturn,
  markBookingReturned,
  type BookingResponse,
  type ReturnPackageCondition,
  type ReturnPackageReceipt,
} from "@/lib/api";
import { MediaEvidenceUploader } from "@/components/common/media-evidence-uploader";
import { MediaLightbox } from "@/components/common/media-lightbox";
import { MediaThumbnailButton } from "@/components/common/media-thumbnail";

/** Phải khớp backend RETURN_PACKAGE_MIN_IMAGES. */
const MIN_PACKAGE_IMAGES = 1;
const MAX_PACKAGE_IMAGES = 10;

const CONDITION_OPTIONS: Array<{
  value: ReturnPackageCondition;
  label: string;
  hint: string;
  icon: typeof PackageCheck;
  tone: string;
}> = [
  {
    value: "intact",
    label: "Nguyên vẹn",
    hint: "Kiện kín, niêm phong/băng keo còn nguyên, không móp ướt.",
    icon: PackageCheck,
    tone: "border-emerald-300 bg-emerald-50 text-emerald-800",
  },
  {
    value: "damaged",
    label: "Móp / rách / ướt",
    hint: "Kiện bị hư khi nhận từ shipper — nghi lỗi vận chuyển.",
    icon: PackageX,
    tone: "border-amber-300 bg-amber-50 text-amber-800",
  },
  {
    value: "tampered",
    label: "Có dấu hiệu bị mở",
    hint: "Niêm phong rách, băng keo lạ, kiện nhẹ bất thường.",
    icon: PackageOpen,
    tone: "border-red-300 bg-red-50 text-red-800",
  },
  {
    value: "in_person",
    label: "Khách trả tại quầy",
    hint: "Khách mang đồ tới shop, đồng kiểm trực tiếp — không cần ảnh kiện.",
    icon: Store,
    tone: "border-sky-300 bg-sky-50 text-sky-800",
  },
];

type Props = {
  booking: BookingResponse | null;
  mode?: "return" | "exchange_return";
  onClose: () => void;
  onCompleted: (updated: BookingResponse, message: string) => void;
  onError?: (message: string) => void;
};

/**
 * Biên bản nhận kiện trả (Lớp 2.5) — nhân viên lập khi nhận lại đồ của đơn giao tận nơi.
 * Chụp kiện CHƯA MỞ để sau này phân định hư hỏng do khách, do vận chuyển hay tại shop.
 */
export function ReturnPackageReceiptModal({ booking, mode = "return", onClose, onCompleted, onError }: Props) {
  const [condition, setCondition] = useState<ReturnPackageCondition | null>(null);
  const [images, setImages] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [customerLightboxIndex, setCustomerLightboxIndex] = useState<number | null>(null);

  useEffect(() => {
    if (!booking) return;
    setCondition(null);
    setImages([]);
    setNote("");
    setFormError(null);
  }, [booking]);

  if (!booking || typeof document === "undefined") return null;

  const isExchangeReturn = mode === "exchange_return";
  const customerEvidence = isExchangeReturn
    ? (booking.exchangeReturnEvidence ?? booking.returnEvidence)
    : booking.returnEvidence;
  const needsImages = condition !== null && condition !== "in_person";

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!booking) return;
    if (!condition) {
      setFormError("Vui lòng chọn tình trạng kiện hàng khi nhận.");
      return;
    }
    if (needsImages && images.length < MIN_PACKAGE_IMAGES) {
      setFormError(
        `Cần ít nhất ${MIN_PACKAGE_IMAGES} ảnh kiện CHƯA MỞ: (1) tem/nhãn vận đơn + niêm phong, (2) toàn cảnh kiện.`,
      );
      return;
    }
    setSubmitting(true);
    setFormError(null);
    try {
      const payload = {
        packageCondition: condition,
        packageImages: needsImages ? images : [],
        note: note.trim() || undefined,
      };
      const res = isExchangeReturn
        ? await confirmBookingExchangeReturn(booking.id, payload)
        : await markBookingReturned(booking.id, payload);
      if (!res.success || !res.data) {
        const msg = res.message ?? (isExchangeReturn ? "Không thể xác nhận thu hồi mẫu cũ." : "Không thể ghi nhận trả đồ.");
        setFormError(msg);
        onError?.(msg);
        return;
      }
      const suspicious = condition === "damaged" || condition === "tampered";
      onCompleted(
        res.data,
        isExchangeReturn
          ? "Đã xác nhận thu hồi mẫu cũ từ yêu cầu đổi mẫu."
          : suspicious
            ? "Đã ghi nhận trả đồ. Kiện về bất thường — mọi khoản phạt của đơn này sẽ chờ Quản lý đối chiếu trước khi thu."
            : "Đã ghi nhận khách trả trang phục kèm biên bản nhận kiện.",
      );
    } catch {
      const msg = "Không thể kết nối máy chủ. Vui lòng thử lại.";
      setFormError(msg);
      onError?.(msg);
    } finally {
      setSubmitting(false);
    }
  }

  return createPortal(
    <div className="fixed inset-0 z-[9990] flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-sand bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-sand px-5 py-4">
          <div className="flex items-center gap-2">
            <PackageCheck className="h-5 w-5 text-lotus" />
            <div>
              <h3 className="font-display text-lg font-bold text-ink">
                {isExchangeReturn ? "Biên bản thu hồi kiện mẫu cũ (Đổi mẫu)" : "Biên bản nhận kiện trả"}
              </h3>
              <p className="text-xs text-stone-500">
                Đơn #{booking.id.slice(0, 8).toUpperCase()} · Chụp kiện <strong>trước khi mở</strong>, ngay khi nhận từ shipper
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-stone-500 hover:bg-parchment hover:text-ink">
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5 text-xs">
          {isExchangeReturn && booking.exchangeOldItem && (
            <div className="rounded-xl border border-amber-200 bg-amber-50/80 p-3 text-amber-950">
              <p className="font-bold text-amber-900">
                Thu hồi mẫu cũ: {booking.exchangeOldItem.garmentName}
                {booking.exchangeOldItem.sizeLabel ? ` · Size ${booking.exchangeOldItem.sizeLabel}` : ""}
                {booking.exchangeOldItem.assetCode ? ` · Mã ${booking.exchangeOldItem.assetCode}` : ""}
              </p>
              <p className="mt-0.5 text-[11px] text-amber-800">
                Xác nhận thu hồi chỉ đóng khiếu nại đổi mẫu, giữ nguyên đơn đang giao/thuê mẫu mới.
              </p>
            </div>
          )}

          <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 text-emerald-950">
            <div className="flex items-center gap-1.5 font-bold text-emerald-800">
              <ShieldCheck className="h-4 w-4 shrink-0" />
              <span>Vì sao phải lập biên bản trước khi mở kiện?</span>
            </div>
            <ul className="mt-1.5 space-y-1 text-[11px] leading-relaxed text-emerald-900">
              <li>1. Là mắt xích giữa ảnh khách chụp trước khi gửi và ảnh kiểm tra tại shop.</li>
              <li>2. Kiện móp/rách/bị mở → hư hỏng nghi do vận chuyển, <strong>không quy lỗi cho khách</strong>; phạt phải chờ Quản lý duyệt.</li>
              <li>3. Nên nhận kiện trước mặt shipper; kiện bất thường thì ghi chú và yêu cầu shipper xác nhận.</li>
            </ul>
          </div>

          {customerEvidence && customerEvidence.images.length > 0 && (
            <div className="rounded-xl border border-sand bg-parchment/40 p-3">
              <p className="font-semibold text-ink">
                Ảnh khách chụp trước khi gửi trả ({customerEvidence.images.length})
                {customerEvidence.carrierName ? ` · ${customerEvidence.carrierName}` : ""}
                {customerEvidence.trackingCode ? ` · Mã vận đơn ${customerEvidence.trackingCode}` : ""}
              </p>
              <p className="mt-0.5 text-[11px] text-stone-500">Đối chiếu kiện đang nhận với ảnh khách đã gửi.</p>
              <div className="mt-2 grid grid-cols-5 gap-2">
                {customerEvidence.images.slice(0, 10).map((url, idx) => (
                  <MediaThumbnailButton
                    key={`${url}-${idx}`}
                    url={url}
                    alt={`Ảnh khách gửi ${idx + 1}`}
                    onClick={() => setCustomerLightboxIndex(idx)}
                    className="aspect-square rounded-lg border border-sand bg-white"
                  />
                ))}
              </div>
            </div>
          )}

          {formError && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 font-medium text-red-700">{formError}</div>
          )}

          <div>
            <p className="mb-2 font-semibold text-ink">Tình trạng kiện khi nhận *</p>
            <div className="grid gap-2 sm:grid-cols-2">
              {CONDITION_OPTIONS.map((opt) => {
                const Icon = opt.icon;
                const active = condition === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setCondition(opt.value)}
                    className={`flex items-start gap-2 rounded-xl border p-3 text-left transition ${active ? opt.tone : "border-sand hover:bg-parchment/60"}`}
                  >
                    <Icon className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>
                      <span className="block font-semibold">{opt.label}</span>
                      <span className="block text-[11px] text-stone-500">{opt.hint}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {needsImages && (
            <MediaEvidenceUploader
              purpose="return-package"
              draftKey={`return-package:${booking.id}:${mode}`}
              urls={images}
              onChange={setImages}
              maxFiles={MAX_PACKAGE_IMAGES}
              allowVideo
              disabled={submitting}
              onUploadingChange={setUploading}
              onError={(msg) => setFormError(msg)}
              label={`Ảnh / Video kiện CHƯA MỞ (tối thiểu ${MIN_PACKAGE_IMAGES} tệp)`}
              emptyText="Chụp/quay (1) tem/nhãn vận đơn và niêm phong, (2) toàn cảnh 4 mặt kiện, (3) chỗ móp/rách nếu có."
              webcamTitle="Chụp ảnh / Quay video kiện trả (Lớp 2.5)"
              webcamSubtitle="Ghi lại tình trạng kiện hàng trước khi mở"
            />
          )}

          <div>
            <label className="mb-1 block font-semibold text-stone-700">Ghi chú</label>
            <textarea
              rows={2}
              maxLength={500}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={condition === "damaged" || condition === "tampered" ? "VD: Góc hộp bị ướt, shipper Ahamove (tên, SĐT) đã xác nhận..." : "Ghi chú thêm (không bắt buộc)"}
              className="w-full rounded-xl border border-sand px-3 py-2 text-xs text-ink outline-none focus:border-lotus"
            />
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-sand pt-4">
            <button type="button" onClick={onClose} className="rounded-xl border border-sand px-4 py-2 font-semibold text-stone-700 hover:bg-parchment">
              Huỷ
            </button>
            <button
              type="submit"
              disabled={submitting || uploading}
              className="inline-flex items-center gap-1.5 rounded-xl bg-lotus px-4 py-2 font-semibold text-white hover:bg-oxblood disabled:opacity-50"
            >
              <PackageCheck className="h-4 w-4" />
              <span>{submitting ? "Đang ghi nhận..." : "Lưu biên bản & ghi nhận đã trả đồ"}</span>
            </button>
          </div>
        </form>
      </div>
      <MediaLightbox
        urls={customerEvidence?.images.slice(0, 10) ?? []}
        activeIndex={customerLightboxIndex}
        onClose={() => setCustomerLightboxIndex(null)}
        onChangeIndex={setCustomerLightboxIndex}
      />
    </div>,
    document.body,
  );
}

/** Hiển thị biên bản nhận kiện (dùng cho khách, nhân viên kiểm tra, quản lý). */
export function ReturnPackageReceiptView({
  receipt,
  title = "Biên bản shop nhận kiện trả",
  audience = "staff",
}: {
  receipt: ReturnPackageReceipt | null | undefined;
  title?: string;
  audience?: "staff" | "customer";
}) {
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  if (!receipt) return null;
  const tone = receipt.suspicious ? "border-amber-300 bg-amber-50" : "border-sand bg-parchment/40";
  return (
    <div className={`rounded-xl border p-3 text-xs ${tone}`}>
      <div className="flex flex-wrap items-center gap-1.5 font-semibold text-ink">
        {receipt.suspicious ? <AlertTriangle className="h-4 w-4 text-amber-600" /> : <PackageCheck className="h-4 w-4 text-emerald-600" />}
        <span>{title}:</span>
        <span className={receipt.suspicious ? "text-amber-800" : "text-emerald-800"}>{receipt.conditionLabel}</span>
        {receipt.checkedAt && (
          <span className="font-normal text-stone-500">· {new Date(receipt.checkedAt).toLocaleString("vi-VN")}</span>
        )}
      </div>
      {receipt.suspicious && (
        <p className="mt-1 text-[11px] text-amber-800">
          {audience === "customer"
            ? "Kiện về shop có dấu hiệu bất thường do vận chuyển. Shop sẽ không tự trừ phí của bạn; Quản lý sẽ đối chiếu ảnh bạn gửi trước khi quyết định."
            : "Nghi hư hỏng do vận chuyển — không quy lỗi cho khách khi chưa đối chiếu ảnh khách gửi. Phạt của đơn này chờ Quản lý duyệt."}
        </p>
      )}
      {receipt.images.length > 0 && (
        <div className="mt-2 grid grid-cols-4 gap-2 sm:grid-cols-6">
          {receipt.images.map((url, idx) => (
            <MediaThumbnailButton
              key={`${url}-${idx}`}
              url={url}
              alt={`Ảnh kiện ${idx + 1}`}
              onClick={() => setLightboxIndex(idx)}
              className="aspect-square rounded-lg border border-sand bg-white"
            />
          ))}
        </div>
      )}
      <MediaLightbox
        urls={receipt.images}
        activeIndex={lightboxIndex}
        onClose={() => setLightboxIndex(null)}
        onChangeIndex={setLightboxIndex}
      />
    </div>
  );
}
