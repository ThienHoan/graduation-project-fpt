"use client";

import { useEffect, useState } from "react";
import { X, Upload, PackageCheck, PackageX, PackageOpen, Store, ShieldCheck, Trash2, AlertTriangle } from "lucide-react";
import {
  markBookingReturned,
  type BookingResponse,
  type ReturnPackageCondition,
  type ReturnPackageReceipt,
} from "@/lib/api";
import { uploadFile } from "@/lib/upload";

/** Phải khớp backend RETURN_PACKAGE_MIN_IMAGES. */
const MIN_PACKAGE_IMAGES = 2;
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
  onClose: () => void;
  onCompleted: (updated: BookingResponse, message: string) => void;
  onError?: (message: string) => void;
};

/**
 * Biên bản nhận kiện trả (Lớp 2.5) — nhân viên lập khi nhận lại đồ của đơn giao tận nơi.
 * Chụp kiện CHƯA MỞ để sau này phân định hư hỏng do khách, do vận chuyển hay tại shop.
 */
export function ReturnPackageReceiptModal({ booking, onClose, onCompleted, onError }: Props) {
  const [condition, setCondition] = useState<ReturnPackageCondition | null>(null);
  const [images, setImages] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!booking) return;
    setCondition(null);
    setImages([]);
    setNote("");
    setFormError(null);
  }, [booking]);

  if (!booking) return null;

  const customerEvidence = booking.returnEvidence;
  const needsImages = condition !== null && condition !== "in_person";

  async function handleSelectFiles(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (files.length === 0) return;
    if (images.length + files.length > MAX_PACKAGE_IMAGES) {
      setFormError(`Chỉ được tải lên tối đa ${MAX_PACKAGE_IMAGES} ảnh kiện hàng.`);
      return;
    }
    setUploading(true);
    setFormError(null);
    try {
      const uploaded: string[] = [];
      for (const file of files) uploaded.push(await uploadFile(file, "return-package"));
      setImages((prev) => [...prev, ...uploaded]);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Tải ảnh thất bại.");
    } finally {
      setUploading(false);
    }
  }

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
      const res = await markBookingReturned(booking.id, {
        packageCondition: condition,
        packageImages: needsImages ? images : [],
        note: note.trim() || undefined,
      });
      if (!res.success || !res.data) {
        const msg = res.message ?? "Không thể ghi nhận trả đồ.";
        setFormError(msg);
        onError?.(msg);
        return;
      }
      const suspicious = condition === "damaged" || condition === "tampered";
      onCompleted(
        res.data,
        suspicious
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

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-sand bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-sand px-5 py-4">
          <div className="flex items-center gap-2">
            <PackageCheck className="h-5 w-5 text-lotus" />
            <div>
              <h3 className="font-display text-lg font-bold text-ink">Biên bản nhận kiện trả</h3>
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
                  <a key={`${url}-${idx}`} href={url} target="_blank" rel="noreferrer" className="block aspect-square overflow-hidden rounded-lg border border-sand">
                    <img src={url} alt={`Ảnh khách gửi ${idx + 1}`} className="h-full w-full object-cover" />
                  </a>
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
            <div>
              <div className="mb-2 flex items-center justify-between">
                <label className="font-semibold text-ink">
                  Ảnh kiện CHƯA MỞ ({images.length}/{MAX_PACKAGE_IMAGES} — tối thiểu {MIN_PACKAGE_IMAGES})
                </label>
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-lotus/40 bg-lotus/5 px-3 py-1.5 font-semibold text-lotus hover:bg-lotus/10">
                  <Upload className="h-3.5 w-3.5" />
                  <span>{uploading ? "Đang tải..." : "Chọn ảnh"}</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    multiple
                    disabled={uploading || submitting}
                    onChange={handleSelectFiles}
                    className="hidden"
                  />
                </label>
              </div>
              {images.length === 0 ? (
                <div className="rounded-xl border border-dashed border-sand bg-parchment/40 p-6 text-center text-stone-500">
                  Chụp (1) tem/nhãn vận đơn và niêm phong, (2) toàn cảnh 4 mặt kiện, (3) chỗ móp/rách nếu có.
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-5">
                  {images.map((url, idx) => (
                    <div key={`${url}-${idx}`} className="group relative aspect-square overflow-hidden rounded-lg border border-sand bg-parchment">
                      <img src={url} alt={`Ảnh kiện ${idx + 1}`} className="h-full w-full object-cover" />
                      <button
                        type="button"
                        onClick={() => setImages((prev) => prev.filter((_, i) => i !== idx))}
                        className="absolute right-1 top-1 rounded-full bg-black/60 p-1 text-white opacity-0 transition group-hover:opacity-100"
                        title="Xóa ảnh"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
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
    </div>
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
            <a key={`${url}-${idx}`} href={url} target="_blank" rel="noreferrer" className="block aspect-square overflow-hidden rounded-lg border border-sand">
              <img src={url} alt={`Ảnh kiện ${idx + 1}`} className="h-full w-full object-cover" />
            </a>
          ))}
        </div>
      )}
    </div>
  );
}
