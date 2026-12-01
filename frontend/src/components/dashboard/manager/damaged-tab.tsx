"use client";

import React, { useMemo, useState } from "react";
import {
  AlertOctagon,
  AlertTriangle,
  ArchiveX,
  Calendar,
  Camera,
  CheckCircle2,
  Clock,
  Eye,
  FileText,
  Play,
  Search,
  SearchX,
  Shirt,
  Sparkles,
  User,
  Wrench,
} from "lucide-react";
import type {
  AccessoryProcessingItem,
  CompleteMaintenanceStatus,
  DamagedGarmentAssetItem,
  MaintenanceJobResponse,
} from "@/lib/api";
import {
  NextBookingBanner,
  ProcessingDetailDrawer,
  formatDateTimeVN,
  formatElapsedSince,
  formatMoneyVND,
  getSeverityMeta,
  type ProcessingDetailItem,
} from "./processing-detail-drawer";

export interface DamagedTabProps {
  jobs: MaintenanceJobResponse[];
  damagedAssets: DamagedGarmentAssetItem[];
  loading: boolean;
  actioningId: string | null;
  onComplete: (
    id: string,
    status: CompleteMaintenanceStatus,
    note?: string,
  ) => Promise<void>;
  onCompleteDirectMaintenanceAsset: (assetId: string) => Promise<void>;
  onDirectMaintenanceCannotRepair: (assetId: string, note?: string) => Promise<void>;
  onSendToMaintenance: (assetId: string, note?: string) => Promise<void>;
  onRetireGarmentAsset: (assetId: string, note?: string) => Promise<void>;
  accDamaged: AccessoryProcessingItem[];
  onAccCompleteMaintenance: (assetId: string, note?: string) => Promise<void>;
  onAccToMaintenance: (assetId: string, note?: string) => Promise<void>;
  onAccRetire: (assetId: string, note?: string) => Promise<void>;
  onViewInspection?: (bookingId: string, sessionId?: string) => void;
}

type KindFilter = "all" | "garment" | "accessory";
type StatusFilter = "all" | "open" | "in_progress" | "damaged" | "lost";

export function DamagedTab({
  jobs,
  damagedAssets,
  loading,
  actioningId,
  onComplete,
  onCompleteDirectMaintenanceAsset,
  onDirectMaintenanceCannotRepair,
  onSendToMaintenance,
  onRetireGarmentAsset,
  accDamaged,
  onAccCompleteMaintenance,
  onAccToMaintenance,
  onAccRetire,
  onViewInspection,
}: DamagedTabProps) {
  const [search, setSearch] = useState("");
  const [kindFilter, setKindFilter] = useState<KindFilter>("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [detailItem, setDetailItem] = useState<ProcessingDetailItem | null>(null);

  const [actionModal, setActionModal] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    danger?: boolean;
    noteLabel: string;
    notePlaceholder: string;
    note: string;
    onConfirm: (note?: string) => Promise<void>;
  } | null>(null);

  const maintenanceAssetIds = useMemo(
    () => new Set(jobs.map((job) => job.garmentAssetId)),
    [jobs],
  );
  const directDamagedAssets = useMemo(
    () => damagedAssets.filter((asset) => !maintenanceAssetIds.has(asset.garmentAssetId)),
    [damagedAssets, maintenanceAssetIds],
  );

  const q = search.trim().replace(/^#+/, "").toLowerCase();

  const filteredJobs = useMemo(() => {
    if (kindFilter === "accessory") return [];
    return jobs.filter((j) => {
      if (statusFilter === "open" && j.status !== "open") return false;
      if (statusFilter === "in_progress" && j.status !== "in_progress") return false;
      if (statusFilter === "damaged" || statusFilter === "lost") return false;
      if (!q) return true;
      return [
        j.assetCode,
        j.garmentName,
        j.bookingCode,
        j.customerName,
        j.note,
        ...(j.findings ?? []).map((f) => f.findingType),
      ]
        .filter(Boolean)
        .some((v) => v!.toLowerCase().includes(q));
    });
  }, [jobs, kindFilter, statusFilter, q]);

  const filteredDamaged = useMemo(() => {
    if (kindFilter === "accessory") return [];
    return directDamagedAssets.filter((a) => {
      if (statusFilter === "open" || statusFilter === "in_progress") return false;
      if (statusFilter === "damaged" && a.status !== "damaged") return false;
      if (statusFilter === "lost" && a.status !== "lost") return false;
      if (!q) return true;
      return [
        a.assetCode,
        a.garmentName,
        a.bookingCode,
        a.customerName,
        a.conditionNote,
        ...(a.findings ?? []).map((f) => f.findingType),
      ]
        .filter(Boolean)
        .some((v) => v!.toLowerCase().includes(q));
    });
  }, [directDamagedAssets, kindFilter, statusFilter, q]);

  const filteredAccessories = useMemo(() => {
    if (kindFilter === "garment") return [];
    return accDamaged.filter((a) => {
      if (statusFilter === "open" && a.status !== "maintenance") return false;
      if (statusFilter === "in_progress") return false;
      if (statusFilter === "damaged" && a.status !== "damaged") return false;
      if (statusFilter === "lost" && a.status !== "lost") return false;
      if (!q) return true;
      return [a.assetCode, a.accessoryName, a.bookingCode, a.customerName, a.conditionNote]
        .filter(Boolean)
        .some((v) => v!.toLowerCase().includes(q));
    });
  }, [accDamaged, kindFilter, statusFilter, q]);

  const summary = useMemo(() => {
    const maintenanceCount =
      jobs.length + accDamaged.filter((a) => a.status === "maintenance").length;
    const damagedCount =
      directDamagedAssets.filter((a) => a.status === "damaged").length +
      accDamaged.filter((a) => a.status === "damaged").length;
    const lostCount =
      directDamagedAssets.filter((a) => a.status === "lost").length +
      accDamaged.filter((a) => a.status === "lost").length;
    const affectedNextCount =
      jobs.filter((j) => Boolean(j.nextBooking)).length +
      directDamagedAssets.filter((a) => Boolean(a.nextBooking)).length +
      accDamaged.filter((a) => Boolean(a.nextBooking)).length;
    return {
      total: jobs.length + directDamagedAssets.length + accDamaged.length,
      maintenanceCount,
      damagedCount,
      lostCount,
      affectedNextCount,
    };
  }, [jobs, directDamagedAssets, accDamaged]);

  const accStatusMeta: Record<string, { label: string; color: string }> = {
    maintenance: { label: "Cần bảo trì", color: "bg-orange-100 text-orange-700" },
    damaged: { label: "Hư hỏng", color: "bg-red-100 text-red-700" },
    lost: { label: "Mất — đã tính đền", color: "bg-red-200 text-red-800" },
  };

  function openJobDetail(j: MaintenanceJobResponse) {
    const statusLabel =
      j.status === "open"
        ? "Cần xử lý"
        : j.status === "in_progress"
          ? "Đang sửa"
          : "Hoàn tất";
    const statusBadgeClass =
      j.status === "open"
        ? "bg-red-100 text-red-700"
        : j.status === "in_progress"
          ? "bg-amber-100 text-amber-700"
          : "bg-jade/10 text-jade";
    setDetailItem({
      kind: "garment",
      assetCode: j.assetCode,
      name: j.garmentName,
      sizeLabel: j.sizeLabel,
      categoryLabel: j.categoryName,
      imageUrl: j.imageUrl,
      statusLabel,
      statusBadgeClass,
      purchaseCost: j.purchaseCost,
      note: j.note,
      conditionNote: j.conditionNote,
      createdAt: j.createdAt,
      bookingId: j.bookingId,
      bookingCode: j.bookingCode,
      customerName: j.customerName,
      customerPhone: j.customerPhone,
      rentalStartDate: j.rentalStartDate,
      rentalEndDate: j.rentalEndDate,
      inspectionSessionId: j.inspectionSessionId,
      inspectorName: j.inspectorName,
      inspectedAt: j.inspectedAt,
      inspectionNote: j.inspectionNote,
      totalPenalty: j.totalPenalty,
      findings: j.findings,
      photos: j.photos,
      nextBooking: j.nextBooking,
    });
  }

  function openDamagedDetail(a: DamagedGarmentAssetItem) {
    const isLost = a.status === "lost";
    setDetailItem({
      kind: "garment",
      assetCode: a.assetCode,
      name: a.garmentName,
      sizeLabel: a.sizeLabel,
      categoryLabel: a.categoryName,
      imageUrl: a.imageUrl,
      statusLabel: isLost ? "Thất lạc" : "Hư hỏng nặng",
      statusBadgeClass: isLost ? "bg-red-200 text-red-800" : "bg-red-100 text-red-700",
      purchaseCost: a.purchaseCost,
      conditionNote: a.conditionNote,
      createdAt: a.updatedAt ?? a.createdAt,
      bookingId: a.bookingId,
      bookingCode: a.bookingCode,
      customerName: a.customerName,
      customerPhone: a.customerPhone,
      rentalStartDate: a.rentalStartDate,
      rentalEndDate: a.rentalEndDate,
      inspectionSessionId: a.inspectionSessionId,
      inspectorName: a.inspectorName,
      inspectedAt: a.inspectedAt,
      inspectionNote: a.inspectionNote,
      totalPenalty: a.totalPenalty,
      findings: a.findings,
      photos: a.photos,
      nextBooking: a.nextBooking,
    });
  }

  function openAccDetail(a: AccessoryProcessingItem) {
    const meta = accStatusMeta[a.status] ?? {
      label: a.status,
      color: "bg-stone-100 text-stone-600",
    };
    setDetailItem({
      kind: "accessory",
      assetCode: a.assetCode,
      name: a.accessoryName,
      categoryLabel: a.category,
      materialLabel: a.material,
      imageUrl: a.imageUrl,
      statusLabel: meta.label,
      statusBadgeClass: meta.color,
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

  const hasAnyVisible =
    filteredJobs.length > 0 || filteredDamaged.length > 0 || filteredAccessories.length > 0;

  return (
    <div className="space-y-4">
      {/* Thống kê tổng quan */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <div className="rounded-xl border border-sand bg-white p-4 shadow-xs">
          <p className="text-xs font-medium text-stone-500">Tổng cần xử lý</p>
          <p className="mt-1 text-2xl font-bold text-ink tabular-nums">{summary.total}</p>
        </div>
        <div className="rounded-xl border border-sand bg-white p-4 shadow-xs">
          <p className="text-xs font-medium text-stone-500">Đang / Chờ bảo trì</p>
          <p className="mt-1 flex items-center gap-1.5 text-2xl font-bold text-orange-700 tabular-nums">
            <Wrench className="h-5 w-5" />
            {summary.maintenanceCount}
          </p>
        </div>
        <div className="rounded-xl border border-sand bg-white p-4 shadow-xs">
          <p className="text-xs font-medium text-stone-500">Hư hỏng nặng</p>
          <p className="mt-1 flex items-center gap-1.5 text-2xl font-bold text-red-700 tabular-nums">
            <AlertOctagon className="h-5 w-5" />
            {summary.damagedCount}
          </p>
        </div>
        <div className="rounded-xl border border-sand bg-white p-4 shadow-xs">
          <p className="text-xs font-medium text-stone-500">Thất lạc</p>
          <p className="mt-1 flex items-center gap-1.5 text-2xl font-bold text-rose-800 tabular-nums">
            <SearchX className="h-5 w-5" />
            {summary.lostCount}
          </p>
        </div>
        <div className="rounded-xl border border-sand bg-white p-4 shadow-xs">
          <p className="text-xs font-medium text-stone-500">Ảnh hưởng đơn sắp tới</p>
          <p className="mt-1 flex items-center gap-1.5 text-2xl font-bold text-amber-700 tabular-nums">
            <Calendar className="h-5 w-5" />
            {summary.affectedNextCount}
          </p>
        </div>
      </div>

      {/* Tìm kiếm & Lọc */}
      <div className="flex flex-col gap-3 rounded-xl border border-sand bg-white p-3.5 lg:flex-row lg:items-center lg:justify-between">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm mã tài sản, tên đồ, lỗi ghi nhận, mã đơn, khách hàng..."
            aria-label="Tìm tài sản hư hỏng và bảo trì"
            className="w-full rounded-lg border border-sand bg-mist/60 py-2 pl-9 pr-3 text-sm text-ink outline-none focus:border-lotus focus:bg-white"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={kindFilter}
            onChange={(e) => setKindFilter(e.target.value as KindFilter)}
            aria-label="Lọc loại tài sản"
            className="rounded-lg border border-sand bg-white px-3 py-2 text-xs font-semibold text-stone-700 outline-none focus:border-lotus"
          >
            <option value="all">Tất cả loại</option>
            <option value="garment">Trang phục</option>
            <option value="accessory">Phụ kiện</option>
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
            aria-label="Lọc trạng thái xử lý"
            className="rounded-lg border border-sand bg-white px-3 py-2 text-xs font-semibold text-stone-700 outline-none focus:border-lotus"
          >
            <option value="all">Tất cả trạng thái</option>
            <option value="open">Chờ bảo trì</option>
            <option value="in_progress">Đang sửa chữa</option>
            <option value="damaged">Hư hỏng nặng</option>
            <option value="lost">Thất lạc</option>
          </select>
        </div>
      </div>

      {/* Danh sách thẻ */}
      {loading ? (
        <div className="py-20 text-center text-stone-400">Đang tải...</div>
      ) : !hasAnyVisible ? (
        <div className="rounded-xl border border-sand bg-white py-20 text-center text-stone-400">
          {summary.total === 0
            ? "Không có tài sản hư hỏng hoặc bảo trì."
            : "Không có tài sản phù hợp bộ lọc hiện tại."}
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {/* 1. Phiếu bảo trì trang phục */}
          {filteredJobs.map((j) => {
            const isDirect = j.hasOpenJob === false;
            const busy = actioningId === j.id || actioningId === j.garmentAssetId;
            const findings = j.findings ?? [];
            const photoCount = j.photos?.length ?? 0;

            return (
              <div
                key={`job-${j.id}`}
                className="flex flex-col justify-between rounded-xl border border-sand bg-white p-4 shadow-sm transition hover:border-lotus/40"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-start gap-3">
                      {j.imageUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={j.imageUrl}
                          alt={j.garmentName}
                          className="h-14 w-12 shrink-0 rounded-lg border border-sand object-cover"
                        />
                      ) : (
                        <div className="flex h-14 w-12 shrink-0 items-center justify-center rounded-lg border border-sand bg-mist text-stone-400">
                          <Shirt className="h-5 w-5" />
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="font-semibold text-ink">{j.assetCode}</p>
                          {j.sizeLabel && (
                            <span className="rounded bg-mist px-1.5 py-0.5 text-[11px] font-semibold text-stone-700">
                              Size {j.sizeLabel}
                            </span>
                          )}
                        </div>
                        <p className="truncate text-sm font-medium text-stone-700">
                          {j.garmentName}
                        </p>
                        {j.purchaseCost != null && j.purchaseCost > 0 && (
                          <p className="text-[11px] text-stone-500 tabular-nums">
                            Nguyên giá: {formatMoneyVND(j.purchaseCost)}
                          </p>
                        )}
                      </div>
                    </div>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${
                        j.status === "open"
                          ? "bg-red-100 text-red-700"
                          : j.status === "in_progress"
                            ? "bg-amber-100 text-amber-700"
                            : "bg-jade/10 text-jade"
                      }`}
                    >
                      {j.status === "open"
                        ? isDirect
                          ? "Bảo trì (từ kho)"
                          : "Cần xử lý"
                        : j.status === "in_progress"
                          ? "Đang sửa"
                          : "Hoàn tất"}
                    </span>
                  </div>

                  <NextBookingBanner nextBooking={j.nextBooking} />

                  {/* Lỗi & mức độ */}
                  {findings.length > 0 && (
                    <div className="space-y-1.5 rounded-lg border border-orange-100 bg-orange-50/60 p-2.5">
                      <div className="flex items-center justify-between text-[11px] font-semibold text-orange-800">
                        <span>Lỗi ghi nhận ({findings.length})</span>
                        {j.totalPenalty && j.totalPenalty > 0 ? (
                          <span className="text-red-700 tabular-nums">
                            Phạt {formatMoneyVND(j.totalPenalty)}
                          </span>
                        ) : null}
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {findings.slice(0, 3).map((f) => {
                          const sev = getSeverityMeta(f.severity);
                          return (
                            <span
                              key={f.id}
                              className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] ${sev.badgeClass}`}
                            >
                              {f.findingType}
                            </span>
                          );
                        })}
                        {findings.length > 3 && (
                          <span className="text-[11px] text-stone-500">
                            +{findings.length - 3} lỗi khác
                          </span>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Nguồn đơn, ghi chú, ảnh, thời gian */}
                  <div className="space-y-1 rounded-lg bg-mist/50 p-2.5 text-xs text-stone-600">
                    {j.bookingId && (
                      <p className="flex items-center justify-between gap-2">
                        <span className="font-medium text-ink">
                          Đơn {j.bookingCode ?? j.bookingId.slice(0, 8).toUpperCase()}
                        </span>
                        {j.customerName && (
                          <span className="inline-flex items-center gap-1 truncate text-stone-500">
                            <User className="h-3 w-3 shrink-0" />
                            {j.customerName}
                          </span>
                        )}
                      </p>
                    )}
                    {(j.note || j.conditionNote) && (
                      <p className="line-clamp-2 text-stone-700">
                        Ghi chú: {j.note ?? j.conditionNote}
                      </p>
                    )}
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-stone-400">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3 w-3" />
                        Tồn {formatElapsedSince(j.createdAt)} · {formatDateTimeVN(j.createdAt)}
                      </span>
                      {photoCount > 0 && (
                        <span className="inline-flex items-center gap-1 font-medium text-lotus">
                          <Camera className="h-3 w-3" /> {photoCount} ảnh
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Actions */}
                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-sand/60 pt-3">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openJobDetail(j)}
                      aria-label={`Chi tiết bảo trì ${j.assetCode}`}
                      className="inline-flex items-center gap-1 rounded-lg border border-sand px-2.5 py-1.5 text-xs font-semibold text-stone-600 transition hover:border-lotus hover:text-lotus"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      Chi tiết
                    </button>
                    {j.bookingId && onViewInspection && (
                      <button
                        type="button"
                        onClick={() =>
                          onViewInspection(j.bookingId!, j.inspectionSessionId ?? undefined)
                        }
                        aria-label={`Xem biên bản ${j.assetCode}`}
                        className="inline-flex items-center gap-1 rounded-lg border border-sand px-2.5 py-1.5 text-xs font-semibold text-stone-600 transition hover:border-lotus hover:text-lotus"
                      >
                        <FileText className="h-3.5 w-3.5" />
                        Biên bản
                      </button>
                    )}
                  </div>

                  {j.status !== "completed" && j.status !== "cannot_repair" && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {j.status === "open" && !isDirect && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void onComplete(j.id, "in_progress")}
                          className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs font-semibold text-amber-800 transition hover:bg-amber-100 disabled:opacity-50"
                        >
                          <Play className="h-3 w-3" />
                          Bắt đầu sửa
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          setActionModal({
                            title: "Hoàn tất bảo trì",
                            message: `Xác nhận ${j.assetCode} (${j.garmentName}) đã sửa chữa xong và sẵn sàng cho thuê lại?`,
                            confirmLabel: "Hoàn tất",
                            noteLabel: "Ghi chú kết quả sửa chữa (tùy chọn)",
                            notePlaceholder: "Ví dụ: Đã khâu lại đường chỉ và hấp phẳng...",
                            note: "",
                            onConfirm: (note) =>
                              isDirect
                                ? onCompleteDirectMaintenanceAsset(j.garmentAssetId)
                                : onComplete(j.id, "completed", note),
                          })
                        }
                        className="inline-flex items-center gap-1 rounded-lg bg-jade px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-forest disabled:opacity-50"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {busy ? "..." : "Hoàn tất"}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          setActionModal({
                            title: "Không sửa được",
                            message: `Xác nhận ${j.assetCode} không thể phục hồi? Tài sản sẽ chuyển sang trạng thái hư hỏng nặng.`,
                            confirmLabel: "Xác nhận không sửa được",
                            danger: true,
                            noteLabel: "Lý do không sửa được",
                            notePlaceholder: "Ví dụ: Rách mảng lớn phần thêu tay không phục chế được...",
                            note: "",
                            onConfirm: (note) =>
                              isDirect
                                ? onDirectMaintenanceCannotRepair(j.garmentAssetId, note)
                                : onComplete(j.id, "cannot_repair", note),
                          })
                        }
                        className="rounded-lg border border-red-300 px-2.5 py-1.5 text-xs font-semibold text-red-700 transition hover:bg-red-50 disabled:opacity-50"
                      >
                        Không sửa được
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}

          {/* 2. Trang phục hư hỏng nặng / thất lạc */}
          {filteredDamaged.map((asset) => {
            const isLost = asset.status === "lost";
            const busy = actioningId === asset.garmentAssetId || actioningId === asset.id;
            const findings = asset.findings ?? [];
            const photoCount = asset.photos?.length ?? 0;

            return (
              <div
                key={`damaged-${asset.id}`}
                className={`flex flex-col justify-between rounded-xl border bg-white p-4 shadow-sm ${
                  isLost ? "border-rose-300" : "border-red-200"
                }`}
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-start gap-3">
                      {asset.imageUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={asset.imageUrl}
                          alt={asset.garmentName}
                          className="h-14 w-12 shrink-0 rounded-lg border border-sand object-cover"
                        />
                      ) : (
                        <div className="flex h-14 w-12 shrink-0 items-center justify-center rounded-lg border border-red-200 bg-red-50/50 text-red-400">
                          <Shirt className="h-5 w-5" />
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="font-semibold text-ink">{asset.assetCode}</p>
                          {asset.sizeLabel && (
                            <span className="rounded bg-mist px-1.5 py-0.5 text-[11px] font-semibold text-stone-700">
                              Size {asset.sizeLabel}
                            </span>
                          )}
                        </div>
                        <p className="truncate text-sm font-medium text-stone-700">
                          {asset.garmentName}
                        </p>
                        {asset.purchaseCost != null && asset.purchaseCost > 0 && (
                          <p className="text-[11px] font-medium text-red-700 tabular-nums">
                            {isLost ? "Giá trị đền: " : "Nguyên giá: "}
                            {formatMoneyVND(asset.purchaseCost)}
                          </p>
                        )}
                      </div>
                    </div>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${
                        isLost ? "bg-red-200 text-red-900" : "bg-red-100 text-red-700"
                      }`}
                    >
                      {isLost ? "Thất lạc" : "Hư hỏng"}
                    </span>
                  </div>

                  <NextBookingBanner nextBooking={asset.nextBooking} />

                  {findings.length > 0 && (
                    <div className="flex flex-wrap gap-1 rounded-lg border border-red-100 bg-red-50/50 p-2">
                      {findings.slice(0, 3).map((f) => {
                        const sev = getSeverityMeta(f.severity);
                        return (
                          <span
                            key={f.id}
                            className={`rounded px-1.5 py-0.5 text-[11px] ${sev.badgeClass}`}
                          >
                            {f.findingType}
                          </span>
                        );
                      })}
                      {asset.totalPenalty && asset.totalPenalty > 0 ? (
                        <span className="ml-auto text-[11px] font-semibold text-red-700 tabular-nums">
                          Phạt {formatMoneyVND(asset.totalPenalty)}
                        </span>
                      ) : null}
                    </div>
                  )}

                  <div className="space-y-1 rounded-lg bg-mist/50 p-2.5 text-xs text-stone-600">
                    {asset.bookingId && (
                      <p className="flex items-center justify-between gap-2">
                        <span className="font-medium text-ink">
                          Đơn {asset.bookingCode ?? asset.bookingId.slice(0, 8).toUpperCase()}
                        </span>
                        {asset.customerName && (
                          <span className="inline-flex items-center gap-1 truncate text-stone-500">
                            <User className="h-3 w-3 shrink-0" />
                            {asset.customerName}
                          </span>
                        )}
                      </p>
                    )}
                    {asset.conditionNote && (
                      <p className="line-clamp-2 text-stone-700">Ghi chú: {asset.conditionNote}</p>
                    )}
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-stone-400">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3 w-3" />
                        Cập nhật {formatDateTimeVN(asset.updatedAt)}
                      </span>
                      {photoCount > 0 && (
                        <span className="inline-flex items-center gap-1 font-medium text-lotus">
                          <Camera className="h-3 w-3" /> {photoCount} ảnh
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-sand/60 pt-3">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openDamagedDetail(asset)}
                      aria-label={`Chi tiết hư hỏng ${asset.assetCode}`}
                      className="inline-flex items-center gap-1 rounded-lg border border-sand px-2.5 py-1.5 text-xs font-semibold text-stone-600 transition hover:border-lotus hover:text-lotus"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      Chi tiết
                    </button>
                    {asset.bookingId && onViewInspection && (
                      <button
                        type="button"
                        onClick={() =>
                          onViewInspection(
                            asset.bookingId!,
                            asset.inspectionSessionId ?? undefined,
                          )
                        }
                        aria-label={`Xem biên bản ${asset.assetCode}`}
                        className="inline-flex items-center gap-1 rounded-lg border border-sand px-2.5 py-1.5 text-xs font-semibold text-stone-600 transition hover:border-lotus hover:text-lotus"
                      >
                        <FileText className="h-3.5 w-3.5" />
                        Biên bản
                      </button>
                    )}
                  </div>

                  {!isLost && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          setActionModal({
                            title: "Chuyển bảo trì",
                            message: `Mở phiếu bảo trì để thử sửa chữa tài sản ${asset.assetCode}?`,
                            confirmLabel: "Chuyển bảo trì",
                            noteLabel: "Yêu cầu sửa chữa",
                            notePlaceholder: "Ví dụ: Gửi thợ may kiểm tra thay khóa kéo / vá tà...",
                            note: asset.conditionNote ?? "",
                            onConfirm: (note) => onSendToMaintenance(asset.garmentAssetId, note),
                          })
                        }
                        className="inline-flex items-center gap-1 rounded-lg border border-orange-300 px-2.5 py-1.5 text-xs font-semibold text-orange-700 transition hover:bg-orange-50 disabled:opacity-50"
                      >
                        <Wrench className="h-3.5 w-3.5" />
                        Chuyển bảo trì
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          setActionModal({
                            title: "Ngừng sử dụng tài sản",
                            message: `Đánh dấu ${asset.assetCode} ngừng kinh doanh (retired)? Hành động này không thể hoàn tác.`,
                            confirmLabel: "Ngừng sử dụng",
                            danger: true,
                            noteLabel: "Lý do thanh lý / ngừng dùng",
                            notePlaceholder: "Ví dụ: Hư hỏng quá nặng, không thể phục hồi...",
                            note: asset.conditionNote ?? "",
                            onConfirm: (note) => onRetireGarmentAsset(asset.garmentAssetId, note),
                          })
                        }
                        className="inline-flex items-center gap-1 rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs font-semibold text-stone-700 transition hover:bg-stone-100 disabled:opacity-50"
                      >
                        <ArchiveX className="h-3.5 w-3.5" />
                        Ngừng dùng
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}

          {/* 3. Phụ kiện cần xử lý */}
          {filteredAccessories.map((a) => {
            const meta = accStatusMeta[a.status] ?? {
              label: a.status,
              color: "bg-stone-100 text-stone-600",
            };
            const busy = actioningId === `acc-${a.id}`;
            const imgCount = a.conditionImages?.length ?? 0;

            return (
              <div
                key={`acc-${a.id}`}
                className="flex flex-col justify-between rounded-xl border border-antique/40 bg-parchment/40 p-4 shadow-sm"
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
                    <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${meta.color}`}>
                      {meta.label}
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
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      {a.status === "lost" ? (
                        <span className="font-semibold text-red-700 tabular-nums">
                          Đền {formatMoneyVND(a.purchaseCost)} — Sẽ trừ vào cọc
                        </span>
                      ) : a.penaltyAmount && a.penaltyAmount > 0 ? (
                        <span className="font-semibold text-red-700 tabular-nums">
                          Phạt đã ghi: {formatMoneyVND(a.penaltyAmount)}
                        </span>
                      ) : (
                        <span className="text-stone-400">
                          Nguyên giá: {formatMoneyVND(a.purchaseCost)}
                        </span>
                      )}
                      {imgCount > 0 && (
                        <span className="inline-flex items-center gap-1 font-medium text-lotus">
                          <Camera className="h-3 w-3" /> {imgCount} ảnh
                        </span>
                      )}
                    </div>
                    <p className="flex items-center gap-1 text-[11px] text-stone-400">
                      <Clock className="h-3 w-3" />
                      Tồn {formatElapsedSince(a.updatedAt)} · {formatDateTimeVN(a.updatedAt)}
                    </p>
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-antique/20 pt-3">
                  <button
                    type="button"
                    onClick={() => openAccDetail(a)}
                    aria-label={`Chi tiết phụ kiện ${a.assetCode}`}
                    className="inline-flex items-center gap-1 rounded-lg border border-sand bg-white px-2.5 py-1.5 text-xs font-semibold text-stone-600 transition hover:border-lotus hover:text-lotus"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    Chi tiết
                  </button>

                  {a.status !== "lost" && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {a.status === "maintenance" ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            setActionModal({
                              title: "Hoàn tất bảo trì phụ kiện",
                              message: `Xác nhận phụ kiện ${a.assetCode} (${a.accessoryName}) đã sửa xong và sẵn sàng cho thuê?`,
                              confirmLabel: "Hoàn tất",
                              noteLabel: "Ghi chú bảo trì (tùy chọn)",
                              notePlaceholder: "Ví dụ: Đã gắn lại đá và đánh bóng...",
                              note: "",
                              onConfirm: (note) => onAccCompleteMaintenance(a.id, note),
                            })
                          }
                          className="inline-flex items-center gap-1 rounded-lg bg-jade px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-forest disabled:opacity-50"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          {busy ? "..." : "Hoàn tất"}
                        </button>
                      ) : (
                        <>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              setActionModal({
                                title: "Chuyển bảo trì phụ kiện",
                                message: `Chuyển phụ kiện ${a.assetCode} sang trạng thái đang bảo trì?`,
                                confirmLabel: "Chuyển bảo trì",
                                noteLabel: "Ghi chú bảo trì",
                                notePlaceholder: "Ví dụ: Gắn lại hạt ngọc, sửa móc cài...",
                                note: a.conditionNote ?? "",
                                onConfirm: (note) => onAccToMaintenance(a.id, note),
                              })
                            }
                            className="inline-flex items-center gap-1 rounded-lg border border-orange-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-orange-700 transition hover:bg-orange-50 disabled:opacity-50"
                          >
                            <Wrench className="h-3.5 w-3.5" />
                            Chuyển bảo trì
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              setActionModal({
                                title: "Ngừng dùng phụ kiện",
                                message: `Đánh dấu phụ kiện ${a.assetCode} ngừng sử dụng (retired)?`,
                                confirmLabel: "Ngừng dùng",
                                danger: true,
                                noteLabel: "Lý do ngừng sử dụng",
                                notePlaceholder: "Ví dụ: Gãy khung không thể phục hồi...",
                                note: a.conditionNote ?? "",
                                onConfirm: (note) => onAccRetire(a.id, note),
                              })
                            }
                            className="inline-flex items-center gap-1 rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-stone-700 transition hover:bg-stone-100 disabled:opacity-50"
                          >
                            <ArchiveX className="h-3.5 w-3.5" />
                            Ngừng dùng
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Drawer chi tiết */}
      <ProcessingDetailDrawer
        item={detailItem}
        onClose={() => setDetailItem(null)}
        onViewInspection={onViewInspection}
      />

      {/* Modal xác nhận thao tác kèm ghi chú */}
      {actionModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={() => setActionModal(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={actionModal.title}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-sand bg-white p-5 shadow-xl"
          >
            <div className="flex items-center gap-2">
              {actionModal.danger && <AlertTriangle className="h-5 w-5 text-red-600" />}
              <h3 className="text-lg font-semibold text-ink">{actionModal.title}</h3>
            </div>
            <p className="mt-1.5 text-sm text-stone-600">{actionModal.message}</p>
            <div className="mt-4">
              <label className="mb-1 block text-xs font-semibold text-stone-600">
                {actionModal.noteLabel}
              </label>
              <textarea
                rows={3}
                value={actionModal.note}
                onChange={(e) =>
                  setActionModal({ ...actionModal, note: e.target.value })
                }
                placeholder={actionModal.notePlaceholder}
                className="w-full rounded-lg border border-sand bg-white px-3 py-2 text-sm text-ink outline-none focus:border-lotus"
              />
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setActionModal(null)}
                className="rounded-lg border border-sand px-4 py-2 text-xs font-semibold text-stone-600 hover:bg-mist"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={async () => {
                  const current = actionModal;
                  setActionModal(null);
                  await current.onConfirm(current.note.trim() || undefined);
                }}
                className={`rounded-lg px-4 py-2 text-xs font-semibold text-white transition ${
                  actionModal.danger
                    ? "bg-red-600 hover:bg-red-700"
                    : "bg-lotus hover:bg-oxblood"
                }`}
              >
                {actionModal.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
