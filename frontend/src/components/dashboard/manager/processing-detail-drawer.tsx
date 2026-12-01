"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Calendar,
  Camera,
  ExternalLink,
  FileText,
  Package,
  Phone,
  Shirt,
  Sparkles,
  User,
  Wrench,
  X,
} from "lucide-react";
import type {
  ProcessingFindingSummary,
  ProcessingNextBooking,
  ProcessingPhotoSummary,
} from "@/lib/api";

export function formatMoneyVND(amount: number | null | undefined): string {
  if (amount == null || Number.isNaN(amount)) return "—";
  return `${Math.round(amount).toLocaleString("vi-VN")}đ`;
}

export function formatDateVN(value: string | null | undefined): string {
  if (!value) return "—";
  const dateOnly = value.slice(0, 10);
  const parts = dateOnly.split("-");
  if (parts.length === 3) {
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  }
  return value;
}

export function formatDateTimeVN(value: string | null | undefined): string {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatElapsedSince(value: string | null | undefined): string {
  if (!value) return "—";
  const ms = Date.now() - new Date(value).getTime();
  if (Number.isNaN(ms) || ms < 0) return "Vừa xong";
  const hours = Math.floor(ms / 3600000);
  if (hours < 1) {
    const mins = Math.max(1, Math.floor(ms / 60000));
    return `${mins} phút`;
  }
  if (hours < 24) return `${hours} giờ`;
  const days = Math.floor(hours / 24);
  return `${days} ngày`;
}

export function getSeverityMeta(severity?: string | null): {
  label: string;
  badgeClass: string;
} {
  const s = severity?.toLowerCase();
  if (s === "critical" || s === "severe") {
    return {
      label: "Nghiêm trọng",
      badgeClass: "border border-red-300 bg-red-100 text-red-800",
    };
  }
  if (s === "high" || s === "nang") {
    return {
      label: "Nặng",
      badgeClass: "border border-orange-300 bg-orange-100 text-orange-800",
    };
  }
  if (s === "medium" || s === "moderate" || s === "vua") {
    return {
      label: "Trung bình",
      badgeClass: "border border-amber-300 bg-amber-100 text-amber-800",
    };
  }
  return {
    label: "Nhẹ",
    badgeClass: "border border-blue-200 bg-blue-100 text-blue-700",
  };
}

export function NextBookingBanner({ nextBooking }: { nextBooking?: ProcessingNextBooking | null }) {
  if (!nextBooking) return null;
  const urgent = nextBooking.daysUntilStart <= 2;
  const whenText =
    nextBooking.daysUntilStart <= 0
      ? "Hôm nay / Đang tới hạn"
      : `Còn ${nextBooking.daysUntilStart} ngày`;

  return (
    <div
      className={`flex items-start gap-2 rounded-lg border px-2.5 py-2 text-xs ${
        urgent
          ? "border-red-200 bg-red-50 text-red-800"
          : "border-amber-200 bg-amber-50 text-amber-800"
      }`}
    >
      <Calendar className="mt-0.5 h-3.5 w-3.5 shrink-0" />
      <div className="min-w-0 flex-1">
        <p className="font-semibold">
          Đơn sắp tới {nextBooking.bookingCode} · {whenText}
        </p>
        <p className="truncate text-[11px] opacity-90">
          Nhận {formatDateVN(nextBooking.rentalStartDate)}
          {nextBooking.customerName ? ` · ${nextBooking.customerName}` : ""}
        </p>
      </div>
    </div>
  );
}

export interface ProcessingDetailItem {
  kind: "garment" | "accessory";
  assetCode: string;
  name: string;
  sizeLabel?: string | null;
  categoryLabel?: string | null;
  materialLabel?: string | null;
  imageUrl?: string | null;
  statusLabel: string;
  statusBadgeClass: string;
  purchaseCost?: number | null;
  note?: string | null;
  conditionNote?: string | null;
  createdAt?: string | null;
  bookingId?: string | null;
  bookingCode?: string | null;
  customerName?: string | null;
  customerPhone?: string | null;
  rentalStartDate?: string | null;
  rentalEndDate?: string | null;
  inspectionSessionId?: string | null;
  inspectorName?: string | null;
  inspectedAt?: string | null;
  inspectionNote?: string | null;
  totalPenalty?: number | null;
  findings?: ProcessingFindingSummary[];
  photos?: ProcessingPhotoSummary[];
  nextBooking?: ProcessingNextBooking | null;
}

export function ProcessingDetailDrawer({
  item,
  onClose,
  onViewInspection,
  footerActions,
}: {
  item: ProcessingDetailItem | null;
  onClose: () => void;
  onViewInspection?: (bookingId: string, sessionId?: string) => void;
  footerActions?: React.ReactNode;
}) {
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!item) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (lightboxUrl) setLightboxUrl(null);
        else onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [item, lightboxUrl, onClose]);

  if (!item) return null;

  const photos = item.photos ?? [];
  const findings = item.findings ?? [];

  return (
    <>
      <div
        className="fixed inset-0 z-50 flex justify-end bg-black/35 backdrop-blur-[1px]"
        onClick={onClose}
      >
        <aside
          role="dialog"
          aria-modal="true"
          aria-label={`Chi tiết tài sản ${item.assetCode}`}
          onClick={(e) => e.stopPropagation()}
          className="flex h-full w-full max-w-xl flex-col bg-white shadow-2xl"
        >
          {/* Header */}
          <header className="flex items-start justify-between gap-3 border-b border-sand bg-parchment/40 px-5 py-4">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 rounded-md bg-mist px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-bronze">
                  {item.kind === "garment" ? (
                    <>
                      <Shirt className="h-3 w-3" /> Trang phục
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-3 w-3" /> Phụ kiện
                    </>
                  )}
                </span>
                <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${item.statusBadgeClass}`}>
                  {item.statusLabel}
                </span>
              </div>
              <h3 className="mt-1.5 text-lg font-semibold text-ink">
                {item.assetCode} — {item.name}
              </h3>
              <p className="mt-0.5 text-xs text-stone-500">
                {[
                  item.sizeLabel ? `Size ${item.sizeLabel}` : null,
                  item.categoryLabel,
                  item.materialLabel,
                  item.createdAt ? `Chờ ${formatElapsedSince(item.createdAt)}` : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Đóng chi tiết"
              className="rounded-full border border-sand bg-white p-2 text-stone-500 transition hover:bg-mist hover:text-ink"
            >
              <X className="h-4 w-4" />
            </button>
          </header>

          {/* Body */}
          <div className="flex-1 space-y-5 overflow-y-auto px-5 py-5">
            {/* Cảnh báo đơn thuê kế tiếp */}
            <NextBookingBanner nextBooking={item.nextBooking} />

            {/* Tổng quan tài sản */}
            <section className="flex gap-4 rounded-xl border border-sand p-4">
              {item.imageUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={item.imageUrl}
                  alt={item.name}
                  className="h-24 w-20 shrink-0 cursor-zoom-in rounded-lg border border-sand object-cover"
                  onClick={() => setLightboxUrl(item.imageUrl!)}
                />
              ) : (
                <div className="flex h-24 w-20 shrink-0 items-center justify-center rounded-lg border border-sand bg-mist text-stone-400">
                  {item.kind === "garment" ? (
                    <Shirt className="h-7 w-7" />
                  ) : (
                    <Package className="h-7 w-7" />
                  )}
                </div>
              )}

              <div className="min-w-0 flex-1 space-y-1.5 text-xs">
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <span className="text-stone-400">Nguyên giá tài sản</span>
                    <p className="font-semibold text-ink tabular-nums">
                      {item.purchaseCost != null && item.purchaseCost > 0
                        ? formatMoneyVND(item.purchaseCost)
                        : "Chưa cập nhật"}
                    </p>
                  </div>
                  <div>
                    <span className="text-stone-400">Phạt đã ghi nhận</span>
                    <p className="font-semibold text-red-700 tabular-nums">
                      {item.totalPenalty && item.totalPenalty > 0
                        ? formatMoneyVND(item.totalPenalty)
                        : "0đ"}
                    </p>
                  </div>
                </div>
                {(item.note || item.conditionNote) && (
                  <div className="pt-1">
                    <span className="text-stone-400">Ghi chú tình trạng: </span>
                    <span className="text-stone-700">{item.note || item.conditionNote}</span>
                  </div>
                )}
                {item.createdAt && (
                  <p className="text-stone-400">
                    Ghi nhận lúc: {formatDateTimeVN(item.createdAt)}
                  </p>
                )}
              </div>
            </section>

            {/* Thông tin đơn nguồn & người kiểm tra */}
            <section className="rounded-xl border border-sand p-4">
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-stone-500">
                Nguồn kiểm tra & Đơn thuê gần nhất
              </p>
              {item.bookingId || item.inspectorName || item.inspectedAt ? (
                <dl className="mt-3 space-y-2 text-sm">
                  {item.bookingId && (
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-xs text-stone-500">Đơn thuê</dt>
                      <dd className="flex items-center gap-2 font-semibold text-ink">
                        <span>{item.bookingCode ?? item.bookingId.slice(0, 8).toUpperCase()}</span>
                        <Link
                          href={`/dashboard/staff/booking/${item.bookingId}`}
                          className="inline-flex items-center gap-1 text-xs font-medium text-lotus hover:underline"
                        >
                          Mở đơn <ExternalLink className="h-3 w-3" />
                        </Link>
                      </dd>
                    </div>
                  )}
                  {(item.rentalStartDate || item.rentalEndDate) && (
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-xs text-stone-500">Thời gian thuê</dt>
                      <dd className="text-xs font-medium text-ink">
                        {formatDateVN(item.rentalStartDate)} – {formatDateVN(item.rentalEndDate)}
                      </dd>
                    </div>
                  )}
                  {item.customerName && (
                    <div className="flex items-center justify-between gap-2">
                      <dt className="flex items-center gap-1 text-xs text-stone-500">
                        <User className="h-3.5 w-3.5" /> Khách hàng
                      </dt>
                      <dd className="text-xs font-medium text-ink">{item.customerName}</dd>
                    </div>
                  )}
                  {item.customerPhone && (
                    <div className="flex items-center justify-between gap-2">
                      <dt className="flex items-center gap-1 text-xs text-stone-500">
                        <Phone className="h-3.5 w-3.5" /> Số điện thoại
                      </dt>
                      <dd className="text-xs font-medium text-ink">{item.customerPhone}</dd>
                    </div>
                  )}
                  {item.inspectorName && (
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-xs text-stone-500">Người kiểm tra</dt>
                      <dd className="text-xs font-medium text-ink">{item.inspectorName}</dd>
                    </div>
                  )}
                  {item.inspectedAt && (
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-xs text-stone-500">Thời điểm kiểm tra</dt>
                      <dd className="text-xs text-stone-600">{formatDateTimeVN(item.inspectedAt)}</dd>
                    </div>
                  )}
                  {item.inspectionNote && (
                    <div className="rounded-lg bg-mist/60 px-3 py-2 text-xs text-stone-700">
                      <span className="font-semibold">Nhận xét kiểm tra: </span>
                      {item.inspectionNote}
                    </div>
                  )}
                </dl>
              ) : (
                <p className="mt-2 text-xs text-stone-400">
                  Không gắn với phiên kiểm tra trả đồ (có thể được chuyển trực tiếp từ kho tài sản).
                </p>
              )}
            </section>

            {/* Chi tiết lỗi ghi nhận */}
            {findings.length > 0 && (
              <section className="rounded-xl border border-sand p-4">
                <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.14em] text-stone-500">
                  <Wrench className="h-3.5 w-3.5" /> Lỗi hư hỏng ghi nhận ({findings.length})
                </p>
                <div className="mt-3 space-y-2">
                  {findings.map((f) => {
                    const sev = getSeverityMeta(f.severity);
                    return (
                      <div
                        key={f.id}
                        className="flex items-start justify-between gap-3 rounded-lg border border-sand/80 bg-mist/30 p-3"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-semibold text-ink">{f.findingType}</span>
                            <span className={`rounded-full px-2 py-0.5 text-[11px] ${sev.badgeClass}`}>
                              {sev.label}
                            </span>
                          </div>
                          {f.description && (
                            <p className="mt-1 text-xs text-stone-600">{f.description}</p>
                          )}
                        </div>
                        <span className="shrink-0 text-xs font-semibold text-red-700 tabular-nums">
                          {f.penaltyAmount > 0 ? formatMoneyVND(f.penaltyAmount) : "0đ"}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {/* Ảnh hiện trường kiểm tra */}
            {photos.length > 0 && (
              <section className="rounded-xl border border-sand p-4">
                <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.14em] text-stone-500">
                  <Camera className="h-3.5 w-3.5" /> Ảnh hiện trường kiểm tra ({photos.length})
                </p>
                <div className="mt-3 grid grid-cols-3 gap-2">
                  {photos.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setLightboxUrl(p.imageUrl)}
                      className="group relative overflow-hidden rounded-lg border border-sand bg-mist text-left"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={p.imageUrl}
                        alt={p.note ?? p.photoType}
                        className="h-24 w-full object-cover transition group-hover:scale-105"
                      />
                      <span className="absolute bottom-1 left-1 rounded bg-black/60 px-1.5 py-0.5 text-[10px] text-white">
                        {p.photoType === "before" ? "Trước thuê" : "Sau trả"}
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            )}
          </div>

          {/* Footer */}
          <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-sand bg-mist/30 px-5 py-4">
            {item.kind === "garment" && item.bookingId && onViewInspection ? (
              <button
                type="button"
                onClick={() =>
                  onViewInspection(item.bookingId!, item.inspectionSessionId ?? undefined)
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-sand bg-white px-3 py-2 text-xs font-semibold text-ink transition hover:border-lotus hover:text-lotus"
              >
                <FileText className="h-3.5 w-3.5" />
                Xem biên bản kiểm tra
              </button>
            ) : (
              <span className="inline-flex items-center gap-1 text-xs text-stone-400">
                <AlertTriangle className="h-3.5 w-3.5" /> Kiểm tra lại trước khi xuất kho
              </span>
            )}
            <div className="flex flex-wrap items-center gap-2">{footerActions}</div>
          </footer>
        </aside>
      </div>

      {/* Lightbox phóng to ảnh */}
      {lightboxUrl && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 p-4"
          onClick={() => setLightboxUrl(null)}
        >
          <button
            type="button"
            onClick={() => setLightboxUrl(null)}
            aria-label="Đóng ảnh"
            className="absolute right-4 top-4 rounded-full bg-white/90 p-2 text-ink shadow"
          >
            <X className="h-5 w-5" />
          </button>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={lightboxUrl}
            alt="Ảnh phóng to"
            className="max-h-[88vh] max-w-[92vw] rounded-xl object-contain shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </>
  );
}
