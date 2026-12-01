"use client";

import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Clock,
  Eye,
  FileText,
  Search,
  Shirt,
  Sparkles,
  User,
  Waves,
  Wrench,
} from "lucide-react";
import type {
  AccessoryProcessingItem,
  LaundryTicketResponse,
} from "@/lib/api";
import {
  NextBookingBanner,
  ProcessingDetailDrawer,
  formatDateTimeVN,
  formatElapsedSince,
  type ProcessingDetailItem,
} from "./processing-detail-drawer";

export interface LaundryTabProps {
  tickets: LaundryTicketResponse[];
  loading: boolean;
  actioningId: string | null;
  accLaundry: AccessoryProcessingItem[];
  onComplete: (id: string, note?: string) => Promise<void>;
  onCompleteDirectAsset: (assetId: string) => Promise<void>;
  onReportGarmentDamage: (
    assetId: string,
    targetStatus: "maintenance" | "damaged",
    note?: string,
  ) => Promise<void>;
  onCompleteAccessory: (assetId: string, note?: string) => Promise<void>;
  onAccessoryReportDamage: (
    assetId: string,
    targetStatus: "maintenance" | "damaged",
    note?: string,
  ) => Promise<void>;
  onViewInspection?: (bookingId: string, sessionId?: string) => void;
}

type KindFilter = "all" | "garment" | "accessory" | "urgent";

export function LaundryTab({
  tickets,
  loading,
  actioningId,
  accLaundry,
  onComplete,
  onCompleteDirectAsset,
  onReportGarmentDamage,
  onCompleteAccessory,
  onAccessoryReportDamage,
  onViewInspection,
}: LaundryTabProps) {
  const [search, setSearch] = useState("");
  const [kindFilter, setKindFilter] = useState<KindFilter>("all");
  const [detailItem, setDetailItem] = useState<ProcessingDetailItem | null>(null);

  const [completeModal, setCompleteModal] = useState<{
    kind: "ticket" | "direct_asset" | "accessory";
    targetId: string;
    assetCode: string;
    name: string;
    note: string;
  } | null>(null);

  const [damageModal, setDamageModal] = useState<{
    kind: "garment" | "accessory";
    assetId: string;
    assetCode: string;
    name: string;
    targetStatus: "maintenance" | "damaged";
    note: string;
  } | null>(null);

  const q = search.trim().replace(/^#+/, "").toLowerCase();

  const urgentCount = useMemo(() => {
    const garmentUrgent = tickets.filter((t) => Boolean(t.nextBooking)).length;
    const accUrgent = accLaundry.filter((a) => Boolean(a.nextBooking)).length;
    return garmentUrgent + accUrgent;
  }, [tickets, accLaundry]);

  const filteredTickets = useMemo(() => {
    if (kindFilter === "accessory") return [];
    return tickets.filter((t) => {
      if (kindFilter === "urgent" && !t.nextBooking) return false;
      if (!q) return true;
      return [t.assetCode, t.garmentName, t.bookingCode, t.customerName, t.note]
        .filter(Boolean)
        .some((v) => v!.toLowerCase().includes(q));
    });
  }, [tickets, kindFilter, q]);

  const filteredAccessories = useMemo(() => {
    if (kindFilter === "garment") return [];
    return accLaundry.filter((a) => {
      if (kindFilter === "urgent" && !a.nextBooking) return false;
      if (!q) return true;
      return [a.assetCode, a.accessoryName, a.bookingCode, a.customerName, a.conditionNote]
        .filter(Boolean)
        .some((v) => v!.toLowerCase().includes(q));
    });
  }, [accLaundry, kindFilter, q]);

  const totalCount = tickets.length + accLaundry.length;

  function openGarmentDetail(t: LaundryTicketResponse) {
    setDetailItem({
      kind: "garment",
      assetCode: t.assetCode,
      name: t.garmentName,
      sizeLabel: t.sizeLabel,
      categoryLabel: t.categoryName,
      imageUrl: t.imageUrl,
      statusLabel: t.status === "open" ? "Chờ giặt" : "Đang giặt",
      statusBadgeClass: "bg-state-laundry/10 text-state-laundry",
      purchaseCost: t.purchaseCost,
      note: t.note,
      conditionNote: t.conditionNote,
      createdAt: t.createdAt,
      bookingId: t.bookingId,
      bookingCode: t.bookingCode,
      customerName: t.customerName,
      customerPhone: t.customerPhone,
      rentalStartDate: t.rentalStartDate,
      rentalEndDate: t.rentalEndDate,
      inspectionSessionId: t.inspectionSessionId,
      inspectorName: t.inspectorName,
      inspectedAt: t.inspectedAt,
      inspectionNote: t.inspectionNote,
      totalPenalty: t.totalPenalty,
      findings: t.findings,
      photos: t.photos,
      nextBooking: t.nextBooking,
    });
  }

  function openAccessoryDetail(a: AccessoryProcessingItem) {
    setDetailItem({
      kind: "accessory",
      assetCode: a.assetCode,
      name: a.accessoryName,
      categoryLabel: a.category,
      materialLabel: a.material,
      imageUrl: a.imageUrl,
      statusLabel: "Chờ giặt",
      statusBadgeClass: "bg-state-laundry/10 text-state-laundry",
      purchaseCost: a.purchaseCost,
      conditionNote: a.conditionNote,
      createdAt: a.updatedAt,
      bookingId: a.bookingId,
      bookingCode: a.bookingCode,
      customerName: a.customerName,
      customerPhone: a.customerPhone,
      rentalStartDate: a.rentalStartDate,
      rentalEndDate: a.rentalEndDate,
      inspectorName: a.inspectorName,
      inspectedAt: a.inspectedAt,
      totalPenalty: a.penaltyAmount,
      photos: (a.conditionImages ?? []).map((url, idx) => ({
        id: `acc-img-${idx}`,
        imageUrl: url,
        photoType: "after",
        note: null,
      })),
      nextBooking: a.nextBooking,
    });
  }

  async function submitCompleteModal() {
    if (!completeModal) return;
    const { kind, targetId, note } = completeModal;
    const cleanNote = note.trim() || undefined;
    setCompleteModal(null);
    if (kind === "ticket") {
      await onComplete(targetId, cleanNote);
    } else if (kind === "direct_asset") {
      await onCompleteDirectAsset(targetId);
    } else {
      await onCompleteAccessory(targetId, cleanNote);
    }
  }

  async function submitDamageModal() {
    if (!damageModal) return;
    const { kind, assetId, targetStatus, note } = damageModal;
    const cleanNote = note.trim() || undefined;
    setDamageModal(null);
    if (kind === "garment") {
      await onReportGarmentDamage(assetId, targetStatus, cleanNote);
    } else {
      await onAccessoryReportDamage(assetId, targetStatus, cleanNote);
    }
  }

  return (
    <div className="space-y-4">
      {/* Thống kê nhanh */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-sand bg-white p-4 shadow-xs">
          <p className="text-xs font-medium text-stone-500">Tổng chờ giặt sấy</p>
          <p className="mt-1 flex items-center gap-2 text-2xl font-bold text-ink tabular-nums">
            <Waves className="h-5 w-5 text-state-laundry" />
            {totalCount}
          </p>
        </div>
        <div className="rounded-xl border border-sand bg-white p-4 shadow-xs">
          <p className="text-xs font-medium text-stone-500">Trang phục</p>
          <p className="mt-1 flex items-center gap-2 text-2xl font-bold text-ink tabular-nums">
            <Shirt className="h-5 w-5 text-lotus" />
            {tickets.length}
          </p>
        </div>
        <div className="rounded-xl border border-sand bg-white p-4 shadow-xs">
          <p className="text-xs font-medium text-stone-500">Phụ kiện</p>
          <p className="mt-1 flex items-center gap-2 text-2xl font-bold text-ink tabular-nums">
            <Sparkles className="h-5 w-5 text-antique" />
            {accLaundry.length}
          </p>
        </div>
        <div className="rounded-xl border border-sand bg-white p-4 shadow-xs">
          <p className="text-xs font-medium text-stone-500">Sắp có đơn giao</p>
          <p className="mt-1 flex items-center gap-2 text-2xl font-bold text-amber-700 tabular-nums">
            <Calendar className="h-5 w-5 text-amber-600" />
            {urgentCount}
          </p>
        </div>
      </div>

      {/* Bộ lọc + Tìm kiếm */}
      <div className="flex flex-col gap-3 rounded-xl border border-sand bg-white p-3.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm mã tài sản, tên trang phục/phụ kiện, mã đơn, khách..."
            aria-label="Tìm đồ giặt sấy"
            className="w-full rounded-lg border border-sand bg-mist/60 py-2 pl-9 pr-3 text-sm text-ink outline-none focus:border-lotus focus:bg-white"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { key: "all", label: `Tất cả (${totalCount})` },
              { key: "garment", label: `Trang phục (${tickets.length})` },
              { key: "accessory", label: `Phụ kiện (${accLaundry.length})` },
              { key: "urgent", label: `Ưu tiên sắp giao (${urgentCount})` },
            ] as const
          ).map((f) => (
            <button
              key={f.key}
              type="button"
              onClick={() => setKindFilter(f.key)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                kindFilter === f.key
                  ? "bg-lotus text-white shadow-xs"
                  : "border border-sand bg-white text-stone-600 hover:bg-mist"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {/* Danh sách */}
      {loading ? (
        <div className="py-20 text-center text-stone-400">Đang tải...</div>
      ) : filteredTickets.length === 0 && filteredAccessories.length === 0 ? (
        <div className="rounded-xl border border-sand bg-white py-20 text-center text-stone-400">
          {totalCount === 0
            ? "Không có đồ cần giặt sấy."
            : "Không tìm thấy trang phục hoặc phụ kiện phù hợp."}
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {filteredTickets.map((t) => {
            const isDirect = t.hasOpenTicket === false;
            const busy = actioningId === t.id || actioningId === t.garmentAssetId;
            return (
              <div
                key={`laundry-${t.id}`}
                className="flex flex-col justify-between rounded-xl border border-sand bg-white p-4 shadow-sm transition hover:border-lotus/40"
              >
                <div className="space-y-3">
                  {/* Header: Thumbnail + Code + Status */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-start gap-3">
                      {t.imageUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={t.imageUrl}
                          alt={t.garmentName}
                          className="h-14 w-12 shrink-0 rounded-lg border border-sand object-cover"
                        />
                      ) : (
                        <div className="flex h-14 w-12 shrink-0 items-center justify-center rounded-lg border border-sand bg-mist text-stone-400">
                          <Shirt className="h-5 w-5" />
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="font-semibold text-ink">{t.assetCode}</p>
                          {t.sizeLabel && (
                            <span className="rounded bg-mist px-1.5 py-0.5 text-[11px] font-semibold text-stone-700">
                              Size {t.sizeLabel}
                            </span>
                          )}
                        </div>
                        <p className="truncate text-sm font-medium text-stone-700">
                          {t.garmentName}
                        </p>
                        {t.categoryName && (
                          <p className="text-[11px] text-stone-400">{t.categoryName}</p>
                        )}
                      </div>
                    </div>
                    <span className="shrink-0 rounded-full bg-state-laundry/10 px-2 py-0.5 text-xs font-semibold text-state-laundry">
                      {t.status === "open" ? "Chờ giặt" : "Đang giặt"}
                    </span>
                  </div>

                  {/* Next booking warning */}
                  <NextBookingBanner nextBooking={t.nextBooking} />

                  {/* Ngữ cảnh đơn & kiểm tra */}
                  <div className="space-y-1 rounded-lg bg-mist/50 p-2.5 text-xs text-stone-600">
                    {t.bookingId && (
                      <p className="flex items-center justify-between gap-2">
                        <span className="font-medium text-ink">
                          Đơn {t.bookingCode ?? t.bookingId.slice(0, 8).toUpperCase()}
                        </span>
                        {t.customerName && (
                          <span className="inline-flex items-center gap-1 truncate text-stone-500">
                            <User className="h-3 w-3 shrink-0" />
                            {t.customerName}
                          </span>
                        )}
                      </p>
                    )}
                    {t.inspectorName && (
                      <p className="text-stone-500">Kiểm tra: {t.inspectorName}</p>
                    )}
                    {(t.note || t.conditionNote) && (
                      <p className="line-clamp-2 text-stone-700">
                        Ghi chú: {t.note ?? t.conditionNote}
                      </p>
                    )}
                    <p className="flex items-center gap-1 text-[11px] text-stone-400">
                      <Clock className="h-3 w-3" />
                      Chờ {formatElapsedSince(t.createdAt)} · {formatDateTimeVN(t.createdAt)}
                    </p>
                  </div>
                </div>

                {/* Actions */}
                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-sand/60 pt-3">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openGarmentDetail(t)}
                      aria-label={`Chi tiết giặt sấy ${t.assetCode}`}
                      className="inline-flex items-center gap-1 rounded-lg border border-sand px-2.5 py-1.5 text-xs font-semibold text-stone-600 transition hover:border-lotus hover:text-lotus"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      Chi tiết
                    </button>
                    {t.bookingId && onViewInspection && (
                      <button
                        type="button"
                        onClick={() =>
                          onViewInspection(t.bookingId!, t.inspectionSessionId ?? undefined)
                        }
                        aria-label={`Xem biên bản ${t.assetCode}`}
                        className="inline-flex items-center gap-1 rounded-lg border border-sand px-2.5 py-1.5 text-xs font-semibold text-stone-600 transition hover:border-lotus hover:text-lotus"
                      >
                        <FileText className="h-3.5 w-3.5" />
                        Biên bản
                      </button>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        setDamageModal({
                          kind: "garment",
                          assetId: t.garmentAssetId,
                          assetCode: t.assetCode,
                          name: t.garmentName,
                          targetStatus: "maintenance",
                          note: "",
                        })
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-orange-300 px-2.5 py-1.5 text-xs font-semibold text-orange-700 transition hover:bg-orange-50 disabled:opacity-50"
                    >
                      <Wrench className="h-3.5 w-3.5" />
                      Phát hiện lỗi
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        setCompleteModal({
                          kind: isDirect ? "direct_asset" : "ticket",
                          targetId: isDirect ? t.garmentAssetId : t.id,
                          assetCode: t.assetCode,
                          name: t.garmentName,
                          note: "",
                        })
                      }
                      className="inline-flex items-center gap-1 rounded-lg bg-jade px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-forest disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      {busy ? "..." : "Hoàn tất giặt"}
                    </button>
                  </div>
                </div>
              </div>
            );
          })}

          {filteredAccessories.map((a) => {
            const busy = actioningId === `acc-${a.id}`;
            return (
              <div
                key={`acc-${a.id}`}
                className="flex flex-col justify-between rounded-xl border border-antique/40 bg-parchment/40 p-4 shadow-sm transition hover:border-antique"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-start gap-3">
                      {a.imageUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={a.imageUrl}
                          alt={a.accessoryName}
                          className="h-14 w-12 shrink-0 rounded-lg border border-sand object-cover"
                        />
                      ) : (
                        <div className="flex h-14 w-12 shrink-0 items-center justify-center rounded-lg border border-antique/30 bg-white text-antique">
                          <Sparkles className="h-5 w-5" />
                        </div>
                      )}
                      <div className="min-w-0">
                        <p className="flex items-center gap-1.5 font-semibold text-ink">
                          <Sparkles className="h-3.5 w-3.5 shrink-0 text-antique" />
                          {a.assetCode}
                        </p>
                        <p className="truncate text-sm font-medium text-stone-700">
                          Phụ kiện: {a.accessoryName}
                        </p>
                        {(a.category || a.material) && (
                          <p className="text-[11px] text-stone-400">
                            {[a.category, a.material].filter(Boolean).join(" · ")}
                          </p>
                        )}
                      </div>
                    </div>
                    <span className="shrink-0 rounded-full bg-state-laundry/10 px-2 py-0.5 text-xs font-semibold text-state-laundry">
                      Chờ giặt
                    </span>
                  </div>

                  <NextBookingBanner nextBooking={a.nextBooking} />

                  <div className="space-y-1 rounded-lg bg-white/80 p-2.5 text-xs text-stone-600">
                    {a.bookingId && (
                      <p className="flex items-center justify-between gap-2">
                        <span className="font-medium text-ink">
                          Đơn {a.bookingCode ?? a.bookingId.slice(0, 8).toUpperCase()}
                        </span>
                        {a.customerName && (
                          <span className="inline-flex items-center gap-1 truncate text-stone-500">
                            <User className="h-3 w-3 shrink-0" />
                            {a.customerName}
                          </span>
                        )}
                      </p>
                    )}
                    {a.inspectorName && (
                      <p className="text-stone-500">Kiểm tra: {a.inspectorName}</p>
                    )}
                    {a.conditionNote && (
                      <p className="line-clamp-2 text-stone-700">Ghi chú: {a.conditionNote}</p>
                    )}
                    <p className="flex items-center gap-1 text-[11px] text-stone-400">
                      <Clock className="h-3 w-3" />
                      Chờ {formatElapsedSince(a.updatedAt)} · {formatDateTimeVN(a.updatedAt)}
                    </p>
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-antique/20 pt-3">
                  <button
                    type="button"
                    onClick={() => openAccessoryDetail(a)}
                    aria-label={`Chi tiết giặt sấy ${a.assetCode}`}
                    className="inline-flex items-center gap-1 rounded-lg border border-sand bg-white px-2.5 py-1.5 text-xs font-semibold text-stone-600 transition hover:border-lotus hover:text-lotus"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    Chi tiết
                  </button>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        setDamageModal({
                          kind: "accessory",
                          assetId: a.id,
                          assetCode: a.assetCode,
                          name: a.accessoryName,
                          targetStatus: "maintenance",
                          note: "",
                        })
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-orange-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-orange-700 transition hover:bg-orange-50 disabled:opacity-50"
                    >
                      <Wrench className="h-3.5 w-3.5" />
                      Phát hiện lỗi
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        setCompleteModal({
                          kind: "accessory",
                          targetId: a.id,
                          assetCode: a.assetCode,
                          name: a.accessoryName,
                          note: "",
                        })
                      }
                      className="inline-flex items-center gap-1 rounded-lg bg-jade px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-forest disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      {busy ? "..." : "Hoàn tất giặt"}
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Drawer xem chi tiết */}
      <ProcessingDetailDrawer
        item={detailItem}
        onClose={() => setDetailItem(null)}
        onViewInspection={onViewInspection}
      />

      {/* Modal hoàn tất giặt sấy (có ghi chú tùy chọn) */}
      {completeModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={() => setCompleteModal(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Xác nhận hoàn tất giặt sấy"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-sand bg-white p-5 shadow-xl"
          >
            <h3 className="text-lg font-semibold text-ink">Hoàn tất giặt sấy</h3>
            <p className="mt-1 text-sm text-stone-600">
              Xác nhận <span className="font-semibold text-ink">{completeModal.assetCode}</span> (
              {completeModal.name}) đã vệ sinh sạch sẽ và sẵn sàng cho thuê lại?
            </p>
            {completeModal.kind !== "direct_asset" && (
              <div className="mt-4">
                <label className="mb-1 block text-xs font-semibold text-stone-600">
                  Ghi chú sau khi giặt (tùy chọn)
                </label>
                <textarea
                  rows={3}
                  value={completeModal.note}
                  onChange={(e) =>
                    setCompleteModal({ ...completeModal, note: e.target.value })
                  }
                  placeholder="Ví dụ: Đã xử lý vết bẩn, hấp ủi phẳng..."
                  className="w-full rounded-lg border border-sand bg-white px-3 py-2 text-sm text-ink outline-none focus:border-lotus"
                />
              </div>
            )}
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCompleteModal(null)}
                className="rounded-lg border border-sand px-4 py-2 text-xs font-semibold text-stone-600 hover:bg-mist"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={() => void submitCompleteModal()}
                className="rounded-lg bg-jade px-4 py-2 text-xs font-semibold text-white hover:bg-forest"
              >
                Xác nhận sẵn sàng
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal báo phát hiện hư hỏng khi đang giặt */}
      {damageModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={() => setDamageModal(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Phát hiện hư hỏng trong lúc giặt"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-sand bg-white p-5 shadow-xl"
          >
            <div className="flex items-center gap-2 text-orange-700">
              <AlertTriangle className="h-5 w-5" />
              <h3 className="text-lg font-semibold text-ink">Chuyển bảo trì / Báo hỏng</h3>
            </div>
            <p className="mt-1 text-sm text-stone-600">
              Tài sản <span className="font-semibold text-ink">{damageModal.assetCode}</span> (
              {damageModal.name}) gặp vấn đề khi giặt sấy?
            </p>
            <div className="mt-4 space-y-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-stone-600">
                  Chuyển sang trạng thái
                </label>
                <select
                  value={damageModal.targetStatus}
                  onChange={(e) =>
                    setDamageModal({
                      ...damageModal,
                      targetStatus: e.target.value as "maintenance" | "damaged",
                    })
                  }
                  className="w-full rounded-lg border border-sand bg-white px-3 py-2 text-sm text-ink outline-none focus:border-lotus"
                >
                  <option value="maintenance">Cần bảo trì / Sửa chữa</option>
                  <option value="damaged">Hư hỏng nặng</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-stone-600">
                  Mô tả lỗi phát hiện
                </label>
                <textarea
                  rows={3}
                  value={damageModal.note}
                  onChange={(e) =>
                    setDamageModal({ ...damageModal, note: e.target.value })
                  }
                  placeholder="Ví dụ: Bung đường chỉ cổ tay, vết ố không tẩy được..."
                  className="w-full rounded-lg border border-sand bg-white px-3 py-2 text-sm text-ink outline-none focus:border-lotus"
                />
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDamageModal(null)}
                className="rounded-lg border border-sand px-4 py-2 text-xs font-semibold text-stone-600 hover:bg-mist"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={() => void submitDamageModal()}
                className="rounded-lg bg-lotus px-4 py-2 text-xs font-semibold text-white hover:bg-oxblood"
              >
                Xác nhận chuyển
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
