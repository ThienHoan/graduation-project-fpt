"use client";

import { useMemo, useState } from "react";
import type { BookingHandover } from "@/lib/api";
import { MediaLightbox } from "@/components/common/media-lightbox";
import { MediaThumbnailButton } from "@/components/common/media-thumbnail";
import { ClipboardCheck, CheckCircle2, Circle, ShieldAlert } from "lucide-react";

type Props = {
  handover?: BookingHandover | null;
  compact?: boolean;
};

const conditionLabels: Record<string, string> = {
  GOOD: "Tốt",
  MINOR_DAMAGE: "Có lỗi nhẹ",
  MAJOR_DAMAGE: "Lỗi nặng",
};

const failureReasonLabels: Record<string, string> = {
  carrier_issue: "Lỗi vận chuyển / Kiện hư hỏng trên đường",
  customer_refused: "Khách từ chối nhận / Không nhận hàng",
};

const USAGE_TERMS = [
  "Không giặt máy, không phơi trực tiếp dưới nắng gắt hoặc sử dụng máy sấy nhiệt cao.",
  "Tránh để trang phục tiếp xúc với nước hoa đậm đặc, rượu, dầu ăn, hoặc các chất tẩy rửa.",
  "Không tự ý cắt chỉnh, sửa form hoặc đính thêm phụ kiện lên trang phục.",
  "Phát hiện hư hỏng sẵn có phải báo ngay tại quầy hoặc ghi chú trong vòng 30 phút sau khi nhận.",
  "Mức phạt hư hỏng được tính theo % giá trị bộ đồ. Nếu tổn thất vượt tiền cọc, khách có trách nhiệm bồi thường phần chênh lệch trong vòng 3 ngày làm việc.",
];

export function HandoverSummary({ handover, compact = false }: Props) {
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  const garmentImages = handover?.images ?? [];
  const packagingImages = handover?.packagingImages ?? [];
  const deliveryPackageImages = handover?.deliveryPackageImages ?? [];
  const allLightboxImages = useMemo(
    () => [...garmentImages, ...packagingImages, ...deliveryPackageImages],
    [garmentImages, packagingImages, deliveryPackageImages],
  );

  if (!handover || !handover.status) {
    return (
      <section className="rounded-2xl border border-dashed border-sand bg-mist p-5">
        <div className="flex items-start gap-3">
          <ClipboardCheck className="h-6 w-6 text-antique shrink-0 mt-0.5" />
          <div>
            <h3 className="font-semibold text-ink">Biên bản bàn giao</h3>
            <p className="mt-1 text-sm text-stone-500">Chưa có biên bản bàn giao. Nhân viên sẽ cập nhật khi xuất kho giao vận chuyển hoặc trao sản phẩm tại cửa hàng.</p>
          </div>
        </div>
        {!compact && (
          <div className="mt-4 rounded-xl border border-amber-200/80 bg-amber-50/50 p-3.5">
            <div className="flex items-center gap-2 mb-2">
              <ShieldAlert className="h-4 w-4 text-amber-700 shrink-0" />
              <p className="text-xs font-bold uppercase tracking-[0.12em] text-amber-800">
                Lưu ý sử dụng &amp; Quy định bồi hoàn (Đọc trước khi nhận đồ)
              </p>
            </div>
            <ul className="space-y-1 text-xs text-amber-900/80 pl-1">
              {USAGE_TERMS.map((term, idx) => (
                <li key={idx} className="flex items-start gap-1.5">
                  <span className="text-amber-700 font-bold">•</span>
                  <span>{term}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>
    );
  }

  const isConfirmed = handover.status === "CONFIRMED";
  const isPending = handover.status === "PENDING";
  const isTwoPhaseDelivery = Boolean(
    handover.preparedAt || handover.preparedBy || packagingImages.length > 0 || deliveryPackageImages.length > 0,
  );
  const statusLabel = isConfirmed
    ? "Đã xác nhận"
    : handover.status === "REJECTED"
      ? "Giao thất bại / Từ chối"
      : "Đã xuất kho · Chờ giao khách";
  const statusClass = isConfirmed
    ? "bg-jade/10 text-jade"
    : handover.status === "REJECTED"
      ? "bg-red-50 text-red-700"
      : "bg-amber-50 text-amber-700";
  const receivedAt = handover.receivedAt ? new Date(handover.receivedAt).toLocaleString("vi-VN") : null;
  const decidedAt = handover.decidedAt ? new Date(handover.decidedAt).toLocaleString("vi-VN") : null;
  const preparedAt = handover.preparedAt ? new Date(handover.preparedAt).toLocaleString("vi-VN") : null;

  return (
    <section className="rounded-2xl border border-sand bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <ClipboardCheck className={`h-6 w-6 shrink-0 mt-0.5 ${isConfirmed ? "text-jade" : "text-antique"}`} />
          <div>
            <h3 className="text-2xl text-ink">Biên bản bàn giao</h3>
            <p className="mt-1 text-xs text-stone-500">
              {isPending
                ? "Kho đã kiểm tra tình trạng trang phục và bàn giao cho đơn vị vận chuyển"
                : "Thông tin được ghi nhận tại thời điểm giao nhận thực tế"}
            </p>
          </div>
        </div>
        <span className={`rounded-full px-3 py-1 text-xs font-semibold ${statusClass}`}>{statusLabel}</span>
      </div>

      <div className="mt-5 grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.12em] text-stone-500">Tình trạng sản phẩm</p>
          <p className="mt-1 font-medium text-ink">
            {handover.conditionBeforeRental ? conditionLabels[handover.conditionBeforeRental] : "—"}
          </p>
        </div>
        {isTwoPhaseDelivery && (
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.12em] text-stone-500">Nhân viên xuất kho (Pha 1)</p>
            <p className="mt-1 font-medium text-ink">
              {handover.preparedBy ?? "—"}
              {preparedAt ? ` · ${preparedAt}` : ""}
            </p>
          </div>
        )}
        {isConfirmed && receivedAt && (
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.12em] text-stone-500">Thời gian nhận</p>
            <p className="mt-1 font-medium text-ink">{receivedAt}</p>
          </div>
        )}
        {decidedAt && !isConfirmed && (
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.12em] text-stone-500">
              {handover.status === "REJECTED" ? "Thời gian từ chối" : "Thời gian quyết định"}
            </p>
            <p className="mt-1 font-medium text-ink">{decidedAt}</p>
          </div>
        )}
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.12em] text-stone-500">
            {isTwoPhaseDelivery ? "Đơn vị giao / Shipper" : "Người giao"}
          </p>
          <p className="mt-1 font-medium text-ink">
            {handover.deliveryPersonName ?? handover.carrierName ?? "—"}
            {handover.trackingCode ? ` · Mã VĐ: ${handover.trackingCode}` : ""}
          </p>
        </div>
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.12em] text-stone-500">Người nhận</p>
          <p className="mt-1 font-medium text-ink">{handover.receiverName ?? "—"}</p>
          {handover.receiverPhone && <p className="text-xs text-stone-500">{handover.receiverPhone}</p>}
        </div>
      </div>

      {handover.status === "REJECTED" && handover.deliveryFailureReason && (
        <div className="mt-4 rounded-xl border border-red-200 bg-red-50/70 px-4 py-3 text-xs text-red-800">
          <span className="font-bold">Phân loại thất bại: </span>
          {failureReasonLabels[handover.deliveryFailureReason] ?? handover.deliveryFailureReason}
        </div>
      )}

      <div className="mt-5 grid gap-2 rounded-xl bg-mist p-4 text-sm">
        <p className="font-semibold text-ink">Checklist</p>
        {[
          [handover.correctProduct, "Đúng mẫu và đúng size"],
          [handover.noVisibleDefect, "Không có lỗi nhìn thấy trước khi xuất/nhận"],
          [handover.customerAgreed, "Người nhận đồng ý nhận sản phẩm"],
        ].map(([checked, label]) => (
          <div key={label as string} className="flex items-center gap-2 text-stone-700">
            {checked ? (
              <CheckCircle2 className="h-4 w-4 text-jade shrink-0" />
            ) : (
              <Circle className="h-4 w-4 text-stone-300 shrink-0" />
            )}
            <span>{label as string}</span>
          </div>
        ))}
      </div>

      {!compact && garmentImages.length > 0 && (
        <div className="mt-5">
          <p className="text-xs font-semibold uppercase tracking-[0.12em] text-stone-500">
            {isTwoPhaseDelivery
              ? "Ảnh trang phục & phụ kiện trước khi đóng gói (Pha 1)"
              : "Ảnh tại thời điểm bàn giao"}
          </p>
          <div className="mt-3 flex flex-wrap gap-3">
            {garmentImages.map((image, index) => (
              <MediaThumbnailButton
                key={`${image}-${index}`}
                url={image}
                alt={`Ảnh trang phục ${index + 1}`}
                onClick={() => setLightboxIndex(index)}
                className="h-24 w-24 rounded-xl border border-sand bg-mist transition hover:border-lotus hover:shadow-sm"
              />
            ))}
          </div>
        </div>
      )}

      {!compact && packagingImages.length > 0 && (
        <div className="mt-5">
          <p className="text-xs font-semibold uppercase tracking-[0.12em] text-stone-500">
            Ảnh đóng gói &amp; niêm phong tại kho (Tùy chọn)
          </p>
          <div className="mt-3 flex flex-wrap gap-3">
            {packagingImages.map((image, index) => (
              <MediaThumbnailButton
                key={`${image}-${index}`}
                url={image}
                alt={`Ảnh đóng gói ${index + 1}`}
                onClick={() => setLightboxIndex(garmentImages.length + index)}
                className="h-24 w-24 rounded-xl border border-sand bg-mist transition hover:border-lotus hover:shadow-sm"
              />
            ))}
          </div>
        </div>
      )}

      {!compact && deliveryPackageImages.length > 0 && (
        <div className="mt-5">
          <p className="text-xs font-semibold uppercase tracking-[0.12em] text-stone-500">
            Ảnh kiện hàng lúc Shipper giao khách (Pha 2)
          </p>
          <div className="mt-3 flex flex-wrap gap-3">
            {deliveryPackageImages.map((image, index) => (
              <MediaThumbnailButton
                key={`${image}-${index}`}
                url={image}
                alt={`Ảnh kiện giao hàng ${index + 1}`}
                onClick={() => setLightboxIndex(garmentImages.length + packagingImages.length + index)}
                className="h-24 w-24 rounded-xl border border-sand bg-mist transition hover:border-lotus hover:shadow-sm"
              />
            ))}
          </div>
        </div>
      )}

      {handover.note && (
        <p className="mt-5 whitespace-pre-wrap rounded-xl border border-sand bg-parchment/40 px-4 py-3 text-sm text-stone-700">
          <span className="font-semibold text-ink">Ghi chú: </span>
          {handover.note}
        </p>
      )}

      {/* ── Điều khoản sử dụng trang phục ── */}
      <div className="mt-5 rounded-xl border border-amber-200 bg-amber-50/60 p-4">
        <div className="flex items-center gap-2 mb-3">
          <ShieldAlert className="h-4 w-4 text-amber-700 shrink-0" />
          <p className="text-xs font-bold uppercase tracking-[0.12em] text-amber-800">
            Điều khoản sử dụng &amp; Chính sách bồi thường
          </p>
        </div>
        <ol className="space-y-1.5 pl-1">
          {USAGE_TERMS.map((term, idx) => (
            <li key={idx} className="flex items-start gap-2 text-xs text-amber-900/80">
              <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-amber-200 text-[9px] font-bold text-amber-800">
                {idx + 1}
              </span>
              <span>{term}</span>
            </li>
          ))}
        </ol>
        {isConfirmed && (
          <p className="mt-3 border-t border-amber-200 pt-2 text-[10px] text-amber-700 italic">
            ✓ Khách hàng đã xác nhận nhận trang phục và đồng ý với các điều khoản trên tại thời điểm bàn giao.
          </p>
        )}
      </div>

      <MediaLightbox
        urls={allLightboxImages}
        activeIndex={lightboxIndex}
        onClose={() => setLightboxIndex(null)}
        onChangeIndex={setLightboxIndex}
      />
    </section>
  );
}
