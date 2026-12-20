"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { uploadFile, deleteUploadedFile } from "@/lib/upload";
import { useRouter } from "next/navigation";
import { ManagerPortalShell } from "@/components/heritage/ui";
import { Pagination } from "@/components/common/pagination";
import { MediaLightbox } from "@/components/common/media-lightbox";
import { MediaThumbnailButton } from "@/components/common/media-thumbnail";
import { ManagerComplaintsTab } from "@/components/dashboard/manager-complaints-tab";
import {
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Sparkles,
  Shirt,
  Plus,
  X,
  Search,
  Eye,
  ShieldAlert,
  Pencil,
  Trash2,
  Images,
  TrendingUp,
  TrendingDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  ArrowRight,
  Upload,
  MessageSquare,
  Ban,
  ArrowLeftRight,
  ClipboardCheck,
  Waves,
  Wrench,
  Banknote,
  Wallet,
  RotateCcw,
  EyeOff,
  Receipt,
  Calendar,
  PieChart,
  Package,
  BarChart3,
  FileText,
  Download,
  FileSpreadsheet,
  ChevronDown,
  type LucideIcon,
} from "lucide-react";

import { InspectionDetailModal } from "@/components/bookings/inspection-detail-modal";
import { DamageFeeTableEditor } from "@/components/inspection/damage-fee-table-editor";
import { LaundryTab } from "@/components/dashboard/manager/laundry-tab";
import { DamagedTab } from "@/components/dashboard/manager/damaged-tab";
import { useAuth } from "@/components/auth/auth-provider";
import { STATUS_LABELS, statusBadgeClass } from "@/lib/status-labels";
import { useRealtimeInvalidation } from "@/lib/use-realtime-invalidation";
import {
  getStaffAllBookings,
  getBookingsNeedingAssets,
  getStaffCompletedRefundBookings,
  getAvailableAssets,
  assignAssetToBookingItem,
  autoAssignBookingAssets,
  getAccessoryAssets,
  assignAccessoryAssetToBookingItem,
  getPendingManagerRefunds,
  approveRefund,
  rejectRefund,
  type RefundResponse,
  getGarments,
  getGarmentById,
  getAssetsByGarment,
  getAssetById,
  getAssetInspectionHistory,
  getInspectionLog,
  getLaundryTickets,
  completeLaundryTicket,
  reportLaundryDamage,
  markAssetReady,
  getMaintenanceJobs,
  getDamagedGarmentAssets,
  completeMaintenanceJob,
  sendDamagedAssetToMaintenance,
  createGarment,
  updateGarment,
  deleteGarment,
  restoreGarment,
  addGarmentImage,
  removeGarmentImage,
  getGarmentCategories,
  importGarmentsExcel,
  downloadGarmentImportTemplate,
  getGarmentSizes,
  getGarmentSizesByGarment,
  getGarmentAccessories,
  addGarmentAccessory,
  updateGarmentAccessory,
  removeGarmentAccessory,
  getAccessories,
  getAccessoriesProcessing,
  getAccessoryInspectionLog,
  updateAccessoryAssetStatus,
  getCanonicalOccasions,
  createGarmentCategory,
  createGarmentSize,
  createAsset,
  getAllAssets,
  updateAssetStatus,
  type StaffBookingResponse,
  type BookingResponse,
  type AvailableAsset,
  type BookingAccessoryItem,
  type AccessoryProcessingItem,
  type AccessoryInspectionLogEntry,
  type GarmentSummary,
  type GarmentDetail,
  type GarmentMeasurements,
  type GarmentCategory,
  type GarmentSizeOption,
  type GarmentAccessoryLink,
  type AccessoryItem,
  type AssetDetail,
  type AssetInspectionHistory,
  type InspectionLogEntry,
  type LaundryTicketResponse,
  type MaintenanceJobResponse,
  type DamagedGarmentAssetItem,
  type CompleteMaintenanceStatus,
  getFinancialSummary,
  getRevenueByDay,
  getFinancialTransactions,
  getReconciliation,
  downloadFinancialReport,
  downloadAssetsInventoryReport,
  type FinancialExportParams,
  type FinancialSummaryResponse,
  type FinancialQueryParams,
  type FinancialTransactionItem,
  type ReconciliationResponse,
  recoverBookingHandover,
  type HandoverRecoveryPayload,
  getInspectionsPendingApproval,
  managerApproveInspection,
  managerRejectInspection,
  type PendingApprovalEntry,
} from "@/lib/api";

function formatDate(iso: string) {
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

function formatDateTime(iso: string | undefined) {
  if (!iso) return "—";
  try {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return iso;
    const hours = String(d.getHours()).padStart(2, "0");
    const minutes = String(d.getMinutes()).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    const month = String(d.getMonth() + 1).padStart(2, "0");
    const year = d.getFullYear();
    return `${hours}:${minutes} · ${day}/${month}/${year}`;
  } catch {
    return iso;
  }
}

function getOrderRecency(iso: string | undefined) {
  if (!iso) return null;
  const d = new Date(iso);
  const time = d.getTime();
  if (isNaN(time)) return null;
  const now = Date.now();
  const diffMs = now - time;
  const diffMinutes = Math.floor(diffMs / (1000 * 60));
  const diffHours = diffMs / (1000 * 60 * 60);

  // Đơn mới nếu tạo trong vòng 24 giờ
  const isNew = diffHours >= 0 && diffHours < 24;

  let label = "";
  if (diffMinutes < 1) label = "Vừa xong";
  else if (diffMinutes < 60) label = `${diffMinutes} phút trước`;
  else if (diffHours < 24) label = `${Math.floor(diffHours)} giờ trước`;
  else {
    const days = Math.floor(diffHours / 24);
    label = `${days} ngày trước`;
  }
  return { isNew, label, diffHours, diffMinutes };
}

function formatVND(amount: number) {
  const rounded = Math.round(Number(amount) || 0);
  return `${new Intl.NumberFormat("vi-VN").format(rounded)} ₫`;
}

function formatCompactVND(amount: number) {
  const val = Number(amount) || 0;
  if (val >= 1_000_000) {
    const formatted = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 1 }).format(val / 1_000_000);
    return `${formatted} tr`;
  }
  if (val >= 1_000) return `${Math.round(val / 1_000)} k`;
  return String(val);
}

const ASSET_STATUS_META: Record<string, { label: string; color: string }> = {
  available: {
    label: "Sẵn sàng",
    color:
      "bg-state-available/10 text-state-available border border-state-available/20",
  },
  reserved: {
    label: "Đã giữ chỗ",
    color: "bg-amber-100 text-amber-700 border border-amber-200",
  },
  rented: {
    label: "Đang thuê",
    color: "bg-state-rented/10 text-state-rented border border-state-rented/20",
  },
  inspection_pending: {
    label: "Chờ kiểm tra",
    color: "bg-orange-100 text-orange-700 border border-orange-200",
  },
  cleaned: {
    label: "Đã làm sạch",
    color: "bg-jade/10 text-jade border border-jade/20",
  },
  laundry: {
    label: "Giặt sấy",
    color:
      "bg-state-laundry/10 text-state-laundry border border-state-laundry/20",
  },
  maintenance: {
    label: "Bảo trì",
    color:
      "bg-state-maintenance/10 text-state-maintenance border border-state-maintenance/20",
  },
  damaged: {
    label: "Hư hỏng",
    color:
      "bg-state-damaged/10 text-state-damaged border border-state-damaged/20",
  },
  retired: {
    label: "Đã thanh lý",
    color: "bg-stone-100 text-stone-500 border border-stone-200",
  },
  lost: {
    label: "Mất",
    color: "bg-red-100 text-red-700 border border-red-200",
  },
};

const ASSET_STATUS_ORDER = [
  "available",
  "reserved",
  "rented",
  "inspection_pending",
  "laundry",
  "maintenance",
  "cleaned",
  "damaged",
  "retired",
  "lost",
] as const;

const ACTIVE_STATUSES = [
  "confirmed",
  "awaiting_payment",
  "paid",
  "preparing",
  "ready_for_pickup",
  "delivering",
  "renting",
  "returned",
  "inspection_pending",
  "overdue",
];

const REVENUE_STATUSES = [
  "completed",
  "renting",
  "returned",
  "inspection_pending",
];

type Tab =
  | "overview"
  | "assets"
  | "inventory"
  | "inspection-log"
  | "penalty-review"
  | "damage-fee-policy"
  | "laundry"
  | "damaged"
  | "finance"
  | "refunds"
  | "rejected-handovers"
  | "complaints";

const VALID_TABS: Tab[] = [
  "overview",
  "assets",
  "inventory",
  "inspection-log",
  "penalty-review",
  "complaints",
  "damage-fee-policy",
  "laundry",
  "damaged",
  "finance",
  "refunds",
  "rejected-handovers",
];

function tabFromHash(): Tab {
  const hash = window.location.hash.replace("#", "");
  return (VALID_TABS as string[]).includes(hash) ? (hash as Tab) : "overview";
}

const TAB_META: Record<Tab, { title: string; subtitle: string }> = {
  complaints: {
    title: "Khiếu Nại & Tranh Chấp",
    subtitle: "Xử lý khiếu nại giao nhận 30 phút, đổi trả và tranh chấp kiểm tra.",
  },
  overview: {
    title: "Tổng Quan Vận Hành",
    subtitle:
      "Theo dõi doanh thu, đơn thuê và tình trạng kho theo thời gian thực.",
  },
  assets: {
    title: "Gán Tài Sản",
    subtitle: "Gán tài sản vật lý cho các đơn đặt chỗ.",
  },
  inventory: {
    title: "Quản Lý Kho Trang Phục",
    subtitle: "Quản lý mẫu trang phục, ảnh catalog và tài sản vật lý.",
  },
  "inspection-log": {
    title: "Nhật Ký Kiểm Tra",
    subtitle: "Lịch sử kiểm tra tình trạng trang phục sau khi trả.",
  },
  "penalty-review": {
    title: "Duyệt Phạt Hư Hại",
    subtitle: "Phê duyệt biên bản kiểm tra có tiền phạt vượt 30% tiền cọc.",
  },
  "damage-fee-policy": {
    title: "Định Mức Bồi Thường & Tiền Phạt",
    subtitle: "Cấu hình danh mục lỗi và mức tiền phạt quy định khi kiểm tra trang phục hoàn trả.",
  },
  laundry: {
    title: "Giặt Sấy",
    subtitle: "Quản lý hàng chờ giặt sấy và điều phối.",
  },
  damaged: {
    title: "Hư Hỏng & Bảo Trì",
    subtitle: "Báo cáo tài sản hư hỏng, mất và điều phối sửa chữa.",
  },
  "rejected-handovers": {
    title: "Từ Chối Bàn Giao",
    subtitle: "Xử lý các biên bản bàn giao bị khách từ chối.",
  },
  finance: {
    title: "Đối Soát Tài Chính",
    subtitle: "Theo dõi doanh thu, tiền cọc và phí phạt phát sinh.",
  },
  refunds: {
    title: "Duyệt Hoàn Cọc",
    subtitle: "Kiểm duyệt yêu cầu hoàn tiền cọc cho khách.",
  },
};

export default function ManagerDashboardPage() {
  const router = useRouter();
  const { user, signOut } = useAuth();
  const [hasMounted, setHasMounted] = useState(false);
  const [currentDateLabel, setCurrentDateLabel] = useState("");
  const [tab, setTab] = useState<Tab>("overview");
  const [bookings, setBookings] = useState<StaffBookingResponse[]>([]);
  const [bookingsNeedingAssets, setBookingsNeedingAssets] = useState<StaffBookingResponse[]>([]);
  // Đơn completed còn cọc (kèm trạng thái refund) — dùng để tính "tiền cọc đang giữ"
  const [completedRefundBookings, setCompletedRefundBookings] = useState<
    StaffBookingResponse[]
  >([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successAssignId, setSuccessAssignId] = useState<string | null>(null);
  const [successAssignMsg, setSuccessAssignMsg] = useState<string | null>(null);
  const successAssignTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  const [toast, setToast] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [inspectingBookingId, setInspectingBookingId] = useState<string | null>(null);
  const [inspectingSessionId, setInspectingSessionId] = useState<string | null>(null);

  function showToast(type: "success" | "error", message: string) {
    setToast({ type, message });
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 4000);
  }

  function showSuccessAssign(id: string, message: string) {
    setSuccessAssignId(id);
    setSuccessAssignMsg(message);
    if (successAssignTimerRef.current)
      clearTimeout(successAssignTimerRef.current);
    successAssignTimerRef.current = setTimeout(() => {
      setSuccessAssignId(null);
      setSuccessAssignMsg(null);
    }, 4000);
  }

  useEffect(
    () => () => {
      if (successAssignTimerRef.current)
        clearTimeout(successAssignTimerRef.current);
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    },
    [],
  );

  // Refund approval state
  const [pendingRefunds, setPendingRefunds] = useState<RefundResponse[]>([]);
  const [loadingRefunds, setLoadingRefunds] = useState(false);
  const [approvingId, setApprovingId] = useState<string | null>(null);

  // Inventory state
  const [garments, setGarments] = useState<GarmentSummary[]>([]);
  const [selectedGarmentId, setSelectedGarmentId] = useState<string | null>(
    null,
  );
  const [assets, setAssets] = useState<AssetDetail[]>([]);
  const [allAssets, setAllAssets] = useState<AssetDetail[]>([]);
  const [assetsLoading, setAssetsLoading] = useState(false);

  // Asset assignment state (gán tài sản)
  // Dùng chung cho cả trang phục (AvailableAsset) và phụ kiện (AccessoryAsset):
  // picker chỉ cần id / assetCode / conditionNote.
  type AssetAssignState = Record<
    string,
    {
      assets: { id: string; assetCode: string; conditionNote: string | null }[];
      loading: boolean;
      selected: string;
      open: boolean;
    }
  >;
  const [assetAssignState, setAssetAssignState] = useState<AssetAssignState>(
    {},
  );
  const [actioningId, setActioningId] = useState<string | null>(null);
  // Dòng nào đang gán (theo itemKey) — để chỉ dòng được nhấn mới hiện "...",
  // các dòng khác trong cùng đơn không bị ảnh hưởng.
  const [assigningKey, setAssigningKey] = useState<string | null>(null);
  const [autoAssigningId, setAutoAssigningId] = useState<string | null>(null);
  // Lỗi gán theo từng dòng (vd. asset đã bị gán trùng) — hiện ngay dưới dòng đó.
  const [assignError, setAssignError] = useState<Record<string, string>>({});

  function clearAssignError(itemKey: string) {
    setAssignError((prev) => {
      if (!prev[itemKey]) return prev;
      const next = { ...prev };
      delete next[itemKey];
      return next;
    });
  }
  const [selectedAssetId, setSelectedAssetId] = useState<string | null>(null);
  const [selectedAsset, setSelectedAsset] = useState<AssetDetail | null>(null);
  const [assetHistory, setAssetHistory] = useState<AssetInspectionHistory[]>(
    [],
  );
  const [assetHistoryLoading, setAssetHistoryLoading] = useState(false);

  // Inspection log state
  const [inspectionLog, setInspectionLog] = useState<InspectionLogEntry[]>([]);
  const [inspectionLogLoading, setInspectionLogLoading] = useState(false);
  const [accInspectionLog, setAccInspectionLog] = useState<AccessoryInspectionLogEntry[]>([]);

  // Pending penalty approval state (phạt > 30% cọc cần Manager duyệt)
  const [pendingApprovals, setPendingApprovals] = useState<PendingApprovalEntry[]>([]);
  const [pendingApprovalsLoading, setPendingApprovalsLoading] = useState(false);
  const [approvalActionId, setApprovalActionId] = useState<string | null>(null);

  // Laundry state
  const [laundryTickets, setLaundryTickets] = useState<LaundryTicketResponse[]>(
    [],
  );
  const [laundryLoading, setLaundryLoading] = useState(false);

  // Maintenance & damaged state
  const [maintenanceJobs, setMaintenanceJobs] = useState<
    MaintenanceJobResponse[]
  >([]);
  const [damagedGarmentAssets, setDamagedGarmentAssets] = useState<
    DamagedGarmentAssetItem[]
  >([]);
  const [maintenanceLoading, setMaintenanceLoading] = useState(false);

  // Accessory processing state (phụ kiện cần giặt / sửa / hỏng / mất sau kiểm tra)
  const [accProcessing, setAccProcessing] = useState<AccessoryProcessingItem[]>(
    [],
  );

  // Garment management state
  const [categories, setCategories] = useState<GarmentCategory[]>([]);
  const [sizes, setSizes] = useState<string[]>([]);
  const [garmentModalOpen, setGarmentModalOpen] = useState(false);
  const [editingGarment, setEditingGarment] = useState<GarmentDetail | null>(
    null,
  );
  const [garmentToDeleteId, setGarmentToDeleteId] = useState<string | null>(
    null,
  );
  const [assetModalOpen, setAssetModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    setHasMounted(true);
    setCurrentDateLabel(
      new Intl.DateTimeFormat("vi-VN", {
        weekday: "long",
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
      }).format(new Date()),
    );
  }, []);

  // ── Sync tab with URL hash ──
  useEffect(() => {
    setTab(tabFromHash());
    const onHash = () => setTab(tabFromHash());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  function goToTab(next: Tab) {
    if (next === "overview") {
      history.replaceState(null, "", "/dashboard/manager");
    } else {
      window.location.hash = next;
    }
    setTab(next);
  }

  // ── Load data ──

  useEffect(() => {
    setLoading(true);
    setErrorMsg(null);
    Promise.all([
      getStaffAllBookings().then((res) => {
        if (res.success && res.data) setBookings(res.data);
      }),
      getBookingsNeedingAssets().then((res) => {
        if (res.success && res.data) setBookingsNeedingAssets(res.data);
      }),
      getStaffCompletedRefundBookings().then((res) => {
        if (res.success && res.data) setCompletedRefundBookings(res.data);
      }),
      getGarments(true).then((res) => {
        if (res.success && res.data) setGarments(res.data);
      }),
      getAllAssets().then((res) => {
        if (res.success && res.data) setAllAssets(res.data);
      }),
      getGarmentCategories().then((res) => {
        if (res.success && res.data) setCategories(res.data);
      }),
      getGarmentSizes().then((res) => {
        if (res.success && res.data) setSizes(res.data);
      }),
    ])
      .catch(() => {
        setErrorMsg("Có lỗi xảy ra khi tải dữ liệu.");
      })
      .finally(() => setLoading(false));
  }, []);

  function refreshGarments() {
    return getGarments(true).then((res) => {
      if (res.success && res.data) setGarments(res.data);
    });
  }

  function refreshAssets(garmentId: string) {
    return getAssetsByGarment(garmentId).then((res) => {
      if (res.success && res.data) setAssets(res.data);
    });
  }

  function refreshAllAssets() {
    return getAllAssets().then((res) => {
      if (res.success && res.data) setAllAssets(res.data);
    });
  }

  function refreshCategories() {
    return getGarmentCategories().then((res) => {
      if (res.success && res.data) setCategories(res.data);
    });
  }

  function refreshSizes() {
    return getGarmentSizes().then((res) => {
      if (res.success && res.data) setSizes(res.data);
    });
  }

  async function handleCreateGarment(
    payload: Parameters<typeof createGarment>[0],
    imagesToAdd: string[],
  ) {
    setSubmitting(true);
    setErrorMsg(null);
    const res = await createGarment(payload);
    if (res.success && res.data) {
      for (const imgUrl of imagesToAdd) {
        await addGarmentImage(res.data.id, { imageUrl: imgUrl });
      }
      // Re-fetch the created garment to get its updated images[]
      const fresh = await getGarmentById(res.data.id);
      if (fresh.success && fresh.data) {
        setGarments((prev) => [...prev, fresh.data!]);
      } else {
        await refreshGarments();
      }
      setSelectedGarmentId(res.data.id);
      setGarmentModalOpen(false);
      setEditingGarment(null);
    } else {
      setErrorMsg(res.message ?? "Không thể tạo trang phục.");
      for (const url of imagesToAdd) {
        await deleteUploadedFile(url, "products").catch(() => false);
      }
    }
    setSubmitting(false);
  }

  async function handleUpdateGarment(
    id: string,
    payload: Parameters<typeof updateGarment>[1],
    imagesToAdd: string[],
    imageIdsToRemove: string[],
  ) {
    setSubmitting(true);
    setErrorMsg(null);
    const res = await updateGarment(id, payload);
    if (res.success) {
      let imageOpsFailed = false;
      for (const imgUrl of imagesToAdd) {
        const addRes = await addGarmentImage(id, { imageUrl: imgUrl });
        if (!addRes.success) imageOpsFailed = true;
      }
      if (!imageOpsFailed) {
        for (const imageId of imageIdsToRemove) {
          const removeRes = await removeGarmentImage(id, imageId);
          if (!removeRes.success) imageOpsFailed = true;
        }
      } else {
        for (const url of imagesToAdd) {
          await deleteUploadedFile(url, "products").catch(() => false);
        }
      }
      // Re-fetch the updated garment to get its current images[]
      const fresh = await getGarmentById(id);
      if (fresh.success && fresh.data) {
        setGarments((prev) => prev.map((g) => (g.id === id ? fresh.data! : g)));
      } else {
        await refreshGarments();
      }
      if (imageOpsFailed) {
        setErrorMsg("Không thể cập nhật đầy đủ ảnh. Vui lòng thử lại.");
        setSubmitting(false);
        return;
      }
      setGarmentModalOpen(false);
      setEditingGarment(null);
    } else {
      setErrorMsg(res.message ?? "Không thể cập nhật trang phục.");
      for (const url of imagesToAdd) {
        await deleteUploadedFile(url, "products").catch(() => false);
      }
    }
    setSubmitting(false);
  }

  async function handleDeleteGarment(id: string) {
    setSubmitting(true);
    const res = await deleteGarment(id);
    if (res.success) {
      await refreshGarments();
      showToast("success", "Đã xóa mềm trang phục thành công (trang phục chuyển sang danh mục Đã ẩn).");
      setGarmentToDeleteId(null);
    } else {
      setErrorMsg(res.message ?? "Không thể xoá trang phục.");
    }
    setSubmitting(false);
  }

  async function handleRestoreGarment(id: string) {
    setSubmitting(true);
    const res = await restoreGarment(id);
    if (res.success) {
      await refreshGarments();
      showToast("success", "Đã khôi phục trang phục thành công.");
    } else {
      setErrorMsg(res.message ?? "Không thể khôi phục trang phục.");
    }
    setSubmitting(false);
  }

  async function handleCreateAsset(payload: Parameters<typeof createAsset>[0]) {
    setSubmitting(true);
    setErrorMsg(null);
    const res = await createAsset(payload);
    setSubmitting(false);
    if (res.success) {
      if (selectedGarmentId) await refreshAssets(selectedGarmentId);
      await refreshAllAssets();
      setAssetModalOpen(false);
      showToast("success", `Đã thêm tài sản ${payload.assetCode}.`);
    } else {
      const message = res.message ?? "Không thể tạo tài sản.";
      setErrorMsg(message);
      showToast("error", message);
    }
  }

  async function handleUpdateAssetStatus(assetId: string, status: string) {
    setErrorMsg(null);
    const res = await updateAssetStatus(assetId, status);
    if (res.success) {
      if (selectedGarmentId) await refreshAssets(selectedGarmentId);
      await refreshAllAssets();
      if (selectedAssetId === assetId) {
        const detail = await getAssetById(assetId);
        if (detail.success && detail.data) setSelectedAsset(detail.data);
      }
    } else {
      setErrorMsg(res.message ?? "Không thể cập nhật trạng thái.");
    }
  }

  function openCreateGarment() {
    setEditingGarment(null);
    setGarmentModalOpen(true);
  }

  async function openEditGarment(garment: GarmentSummary) {
    const res = await getGarmentById(garment.id);
    if (res.success && res.data) {
      setEditingGarment(res.data as GarmentDetail);
    } else {
      setEditingGarment({
        ...garment,
        description: null,
        categoryId: null,
        color: null,
        material: [],
        occasion: [],
        careInstructions: [],
        usageConditions: [],
        measurements: null,
        isActive: true,
        images: garment.images ?? [],
      } as GarmentDetail);
    }
    setGarmentModalOpen(true);
  }

  // ── Load garments ──
  useEffect(() => {
    getGarments(true).then((res) => {
      if (res.success && res.data) {
        setGarments(res.data);
        if (res.data.length > 0 && !selectedGarmentId) {
          setSelectedGarmentId(res.data[0].id);
        }
      }
    });
  }, []);

  // Load pending refunds when refund tab is selected
  useEffect(() => {
    if (tab !== "refunds") return;
    setLoadingRefunds(true);
    getPendingManagerRefunds()
      .then((res) => {
        if (res.success && res.data) setPendingRefunds(res.data);
        else setPendingRefunds([]);
      })
      .finally(() => setLoadingRefunds(false));
  }, [tab]);

  async function handleApproveRefund(
    refundId: string,
    proofImageUrl: string,
    approveNote: string,
  ) {
    const refund = pendingRefunds.find((r) => r.id === refundId);
    // Bill chuyển khoản và đủ thông tin ngân hàng là bắt buộc với refund bank_transfer; tiền mặt duyệt trực tiếp.
    if (
      refund?.refundMethod === "bank_transfer" &&
      (!refund.bankDetailsComplete || !proofImageUrl.trim())
    )
      return;
    setApprovingId(refundId);
    setErrorMsg(null);
    const res = await approveRefund(refundId, {
      status: "refunded",
      proofImageUrl: proofImageUrl.trim() || undefined,
      note: approveNote || undefined,
    });
    setApprovingId(null);
    if (res.success) {
      setPendingRefunds((prev) => prev.filter((r) => r.id !== refundId));
      // Tải lại danh sách đơn completed để "tiền cọc đang giữ" trừ ngay cọc vừa hoàn
      const refreshed = await getStaffCompletedRefundBookings();
      if (refreshed.success && refreshed.data)
        setCompletedRefundBookings(refreshed.data);
    } else {
      setErrorMsg(res.message ?? "Không thể duyệt hoàn cọc.");
      // Số tiền lệch có thể khiến backend tự huỷ yêu cầu này — đồng bộ lại danh sách.
      const refreshedPending = await getPendingManagerRefunds();
      if (refreshedPending.success && refreshedPending.data)
        setPendingRefunds(refreshedPending.data);
    }
  }

  async function handleRejectRefund(refundId: string, reason: string) {
    setApprovingId(refundId);
    setErrorMsg(null);
    const res = await rejectRefund(refundId, reason || undefined);
    setApprovingId(null);
    if (res.success) {
      setPendingRefunds((prev) => prev.filter((r) => r.id !== refundId));
    } else {
      setErrorMsg(res.message ?? "Không thể từ chối yêu cầu hoàn cọc.");
    }
  }

  async function handleManagerApprove(
    sessionId: string,
    payload: {
      findings?: { id: string; penaltyAmount: number; description?: string }[];
      totalPenaltyOverride?: number;
      note: string;
    },
  ) {
    setApprovalActionId(sessionId);
    setErrorMsg(null);
    const res = await managerApproveInspection(sessionId, payload);
    setApprovalActionId(null);
    if (res.success) {
      showToast("success", "Đã phê duyệt biên bản phạt thành công.");
      setPendingApprovals((prev) => prev.filter((s) => s.id !== sessionId));
      void refreshPendingApprovals();
      void refreshBookings();
      void refreshInspectionLog();
      void refreshPendingRefunds();
      void refreshCompletedRefunds();
      return true;
    } else {
      showToast("error", res.message ?? "Lỗi khi phê duyệt biên bản phạt.");
      return false;
    }
  }

  async function handleManagerReject(sessionId: string, reason: string) {
    setApprovalActionId(sessionId);
    setErrorMsg(null);
    const res = await managerRejectInspection(sessionId, { reason });
    setApprovalActionId(null);
    if (res.success) {
      showToast("success", "Đã từ chối phạt. Biên bản được hoàn tất với mức phạt 0đ.");
      setPendingApprovals((prev) => prev.filter((s) => s.id !== sessionId));
      void refreshPendingApprovals();
      void refreshBookings();
      void refreshInspectionLog();
      void refreshPendingRefunds();
      void refreshCompletedRefunds();
      return true;
    } else {
      showToast("error", res.message ?? "Lỗi khi từ chối phạt.");
      return false;
    }
  }

  // ── Asset assignment helpers ──

  // Đồng bộ ngay tab "cần gán" sau mỗi lần gán (trang phục hoặc phụ kiện):
  // đơn gán đủ thì biến khỏi danh sách, chưa đủ thì cập nhật tại chỗ.
  function syncNeedingAssetsAfterAssign(updated: BookingResponse) {
    setBookings((prev) =>
      prev.map((booking) => {
        if (booking.id !== updated.id) return booking;
        return {
          ...booking,
          ...updated,
          customerName: booking.customerName,
          customerPhone: booking.customerPhone,
        };
      }),
    );
    setBookingsNeedingAssets((prev) => {
      const stillNeeds =
        (updated.items ?? []).some((i) => !i.garmentAssetId) ||
        (updated.accessories ?? []).some((a) => !a.accessoryAssetId);
      if (!stillNeeds) return prev.filter((b) => b.id !== updated.id);
      return prev.map((b) =>
        b.id === updated.id
          ? {
              ...b,
              ...updated,
              customerName: b.customerName,
              customerPhone: b.customerPhone,
            }
          : b,
      );
    });
  }

  async function openAssetPicker(
    itemKey: string,
    bookingId: string,
    garmentId: string,
    garmentSizeId: string,
  ) {
    clearAssignError(itemKey);
    setAssetAssignState((prev) => ({
      ...prev,
      [itemKey]: { assets: [], loading: true, selected: "", open: true },
    }));
    const res = await getAvailableAssets(garmentId, garmentSizeId, bookingId);
    if (res.success && res.data) {
      const data = res.data;
      setAssetAssignState((prev) => ({
        ...prev,
        [itemKey]: {
          assets: data,
          loading: false,
          selected: data.length > 0 ? data[0].id : "",
          open: true,
        },
      }));
    } else {
      setAssetAssignState((prev) => ({
        ...prev,
        [itemKey]: { assets: [], loading: false, selected: "", open: true },
      }));
    }
  }

  async function handleAssignAsset(
    bookingId: string,
    itemId: string,
    itemKey: string,
  ) {
    const state = assetAssignState[itemKey];
    if (!state?.selected) return;
    setAssigningKey(itemKey);
    clearAssignError(itemKey);
    setErrorMsg(null);
    const res = await assignAssetToBookingItem(
      bookingId,
      itemId,
      state.selected,
    );
    setAssigningKey(null);
    if (res.success) {
      setAssetAssignState((prev) => {
        const next = { ...prev };
        delete next[itemKey];
        return next;
      });
      const bookingCode = bookingId.slice(0, 8).toUpperCase();
      if (res.data) syncNeedingAssetsAfterAssign(res.data);
      await refreshAllAssets();
      showSuccessAssign(
        bookingId,
        `Đơn ${bookingCode} đã gắn sản phẩm thành công.`,
      );
    } else {
      setErrorMsg(res.message ?? "Không thể gán tài sản.");
      setAssignError((prev) => ({
        ...prev,
        [itemKey]: res.message ?? "Không thể gán tài sản.",
      }));
    }
  }

  // ── Tự gán tài sản (hệ thống chọn chiếc ít hao mòn, không nối đuôi sát lịch) ──
  async function refreshAfterAutoAssign() {
    await Promise.all([
      getBookingsNeedingAssets().then((res) => {
        if (res.success && res.data) setBookingsNeedingAssets(res.data);
      }),
      getStaffAllBookings().then((res) => {
        if (res.success && res.data) setBookings(res.data);
      }),
      refreshAllAssets(),
    ]);
  }

  async function handleAutoAssign(bookingId: string) {
    const bookingCode = bookingId.slice(0, 8).toUpperCase();
    setAutoAssigningId(bookingId);
    setErrorMsg(null);
    const res = await autoAssignBookingAssets(bookingId);
    if (!res.success || !res.data) {
      setAutoAssigningId(null);
      showToast("error", res.message ?? `Không thể tự gán cho đơn ${bookingCode}.`);
      return;
    }
    await refreshAfterAutoAssign();
    setAutoAssigningId(null);
    const { assigned, missingItems, missingAccessories } = res.data;
    const missing = missingItems + missingAccessories;
    if (assigned.length === 0) {
      showToast("error", `Đơn ${bookingCode}: không còn tài sản phù hợp để tự gán, vui lòng chọn tay.`);
    } else if (missing > 0) {
      showToast("success", `Đơn ${bookingCode}: đã tự gán ${assigned.join(", ")}. Còn ${missing} món cần chọn tay.`);
    } else {
      showToast("success", `Đơn ${bookingCode}: đã tự gán ${assigned.join(", ")}.`);
    }
  }

  async function handleAutoAssignAll(bookingIds: string[]) {
    if (bookingIds.length === 0) return;
    setAutoAssigningId("all");
    setErrorMsg(null);
    let assignedCount = 0;
    let incomplete = 0;
    let failed = 0;
    for (const bookingId of bookingIds) {
      const res = await autoAssignBookingAssets(bookingId);
      if (!res.success || !res.data) {
        failed += 1;
        continue;
      }
      assignedCount += res.data.assigned.length;
      if (!res.data.complete) incomplete += 1;
    }
    await refreshAfterAutoAssign();
    setAutoAssigningId(null);
    const parts = [`Đã tự gán ${assignedCount} tài sản cho ${bookingIds.length} đơn`];
    if (incomplete > 0) parts.push(`${incomplete} đơn còn thiếu cần chọn tay`);
    if (failed > 0) parts.push(`${failed} đơn không tự gán được`);
    showToast(assignedCount > 0 ? "success" : "error", `${parts.join(" · ")}.`);
  }

  function closeAssetPicker(itemKey: string) {
    clearAssignError(itemKey);
    setAssetAssignState((prev) => {
      const next = { ...prev };
      delete next[itemKey];
      return next;
    });
  }

  async function openAccessoryPicker(
    itemKey: string,
    bookingId: string,
    accessoryId: string,
    excludeAssetIds: string[] = [],
  ) {
    clearAssignError(itemKey);
    setAssetAssignState((prev) => ({
      ...prev,
      [itemKey]: { assets: [], loading: true, selected: "", open: true },
    }));
    const res = await getAccessoryAssets(accessoryId);
    // Chỉ hiện asset còn trống: bỏ asset đã gán cho dòng khác trong cùng đơn
    // (mỗi đơn vị phụ kiện cần 1 asset riêng, backend cũng chặn gán trùng).
    const excluded = new Set(excludeAssetIds);
    const available =
      res.success && res.data
        ? res.data.filter(
            (a) => a.status === "available" && !excluded.has(a.id),
          )
        : [];
    setAssetAssignState((prev) => ({
      ...prev,
      [itemKey]: {
        assets: available,
        loading: false,
        selected: available.length > 0 ? available[0].id : "",
        open: true,
      },
    }));
  }

  async function handleAssignAccessoryAsset(
    bookingId: string,
    accessoryItemId: string,
    itemKey: string,
  ) {
    const state = assetAssignState[itemKey];
    if (!state?.selected) return;
    setAssigningKey(itemKey);
    clearAssignError(itemKey);
    setErrorMsg(null);
    const res = await assignAccessoryAssetToBookingItem(
      bookingId,
      accessoryItemId,
      state.selected,
    );
    setAssigningKey(null);
    if (res.success) {
      setAssetAssignState((prev) => {
        const next = { ...prev };
        delete next[itemKey];
        return next;
      });
      const bookingCode = bookingId.slice(0, 8).toUpperCase();
      if (res.data) syncNeedingAssetsAfterAssign(res.data);
      await refreshAllAssets();
      showSuccessAssign(
        bookingId,
        `Đơn ${bookingCode} đã gắn tài sản phụ kiện thành công.`,
      );
    } else {
      setErrorMsg(res.message ?? "Không thể gán tài sản phụ kiện.");
      setAssignError((prev) => ({
        ...prev,
        [itemKey]: res.message ?? "Không thể gán tài sản phụ kiện.",
      }));
    }
  }

  // ── Accessory processing actions (tab Giặt sấy / Hư hỏng) ──
  // Phụ kiện không có ticket riêng như trang phục: đổi trạng thái asset trực tiếp.
  async function handleAccessoryProcessingAction(
    assetId: string,
    status: string,
    successMsg: string,
    note?: string,
  ) {
    setActioningId(`acc-${assetId}`);
    const res = await updateAccessoryAssetStatus(assetId, {
      status,
      ...(note ? { note } : {}),
    });
    setActioningId(null);
    if (res.success) {
      const refresh = await getAccessoriesProcessing();
      if (refresh.success && refresh.data) setAccProcessing(refresh.data);
      showToast("success", successMsg);
    } else {
      showToast(
        "error",
        res.message ?? "Không thể cập nhật trạng thái phụ kiện.",
      );
    }
  }

  // ── Load assets when garment selected ──
  useEffect(() => {
    if (!selectedGarmentId) return;
    setAssetsLoading(true);
    getAssetsByGarment(selectedGarmentId)
      .then((res) => {
        if (res.success && res.data) setAssets(res.data);
        else setAssets([]);
      })
      .finally(() => setAssetsLoading(false));
  }, [selectedGarmentId]);

  // ── Load asset detail + history when asset selected ──
  useEffect(() => {
    if (!selectedAssetId) {
      setSelectedAsset(null);
      setAssetHistory([]);
      return;
    }
    getAssetById(selectedAssetId).then((res) => {
      if (res.success && res.data) setSelectedAsset(res.data);
    });
    setAssetHistoryLoading(true);
    getAssetInspectionHistory(selectedAssetId)
      .then((res) => {
        if (res.success && res.data) setAssetHistory(res.data);
        else setAssetHistory([]);
      })
      .finally(() => setAssetHistoryLoading(false));
  }, [selectedAssetId]);

  // ── Load inspection log ──
  useEffect(() => {
    if (tab !== "inspection-log") return;
    setInspectionLogLoading(true);
    Promise.all([getInspectionLog(), getAccessoryInspectionLog()])
      .then(([logRes, accRes]) => {
        if (logRes.success && logRes.data) setInspectionLog(logRes.data);
        if (accRes.success && accRes.data) setAccInspectionLog(accRes.data);
      })
      .finally(() => setInspectionLogLoading(false));
  }, [tab]);

  // ── Load pending penalty approvals ──
  useEffect(() => {
    if (tab !== "penalty-review") return;
    setPendingApprovalsLoading(true);
    getInspectionsPendingApproval()
      .then((res) => {
        if (res.success && res.data) setPendingApprovals(res.data);
      })
      .finally(() => setPendingApprovalsLoading(false));
  }, [tab]);

  // ── Load laundry ──
  useEffect(() => {
    if (tab !== "laundry") return;
    setLaundryLoading(true);
    Promise.all([getLaundryTickets(), getAccessoriesProcessing()])
      .then(([ticketsRes, accRes]) => {
        if (ticketsRes.success && ticketsRes.data) setLaundryTickets(ticketsRes.data);
        if (accRes.success && accRes.data) setAccProcessing(accRes.data);
      })
      .finally(() => setLaundryLoading(false));
  }, [tab]);

  // ── Load maintenance and direct damaged assets ──
  useEffect(() => {
    if (tab !== "damaged") return;
    setMaintenanceLoading(true);
    Promise.all([
      getMaintenanceJobs(),
      getDamagedGarmentAssets(),
      getAllAssets(),
      getAccessoriesProcessing(),
    ])
      .then(([maintenanceRes, damagedRes, assetsRes, accRes]) => {
        if (maintenanceRes.success && maintenanceRes.data)
          setMaintenanceJobs(maintenanceRes.data);
        if (damagedRes.success && damagedRes.data)
          setDamagedGarmentAssets(damagedRes.data);
        if (assetsRes.success && assetsRes.data) setAllAssets(assetsRes.data);
        if (accRes.success && accRes.data) setAccProcessing(accRes.data);
      })
      .finally(() => setMaintenanceLoading(false));
  }, [tab]);

  // ── Realtime: refetch REST snapshot khi có thay đổi ở server ──
  const refreshBookings = useCallback(
    () =>
      Promise.all([
        getStaffAllBookings().then((res) => {
          if (res.success && res.data) setBookings(res.data);
        }),
        getBookingsNeedingAssets().then((res) => {
          if (res.success && res.data) setBookingsNeedingAssets(res.data);
        }),
      ]),
    [],
  );
  const refreshCompletedRefunds = useCallback(
    () =>
      getStaffCompletedRefundBookings().then((res) => {
        if (res.success && res.data) setCompletedRefundBookings(res.data);
      }),
    [],
  );
  const refreshPendingRefunds = useCallback(() => {
    if (tab !== "refunds") return Promise.resolve();
    return getPendingManagerRefunds().then((res) => {
      if (res.success && res.data) setPendingRefunds(res.data);
      else setPendingRefunds([]);
    });
  }, [tab]);
  const refreshInspectionLog = useCallback(() => {
    if (tab !== "inspection-log") return Promise.resolve();
    return Promise.all([getInspectionLog(), getAccessoryInspectionLog()]).then(
      ([logRes, accRes]) => {
        if (logRes.success && logRes.data) setInspectionLog(logRes.data);
        if (accRes.success && accRes.data) setAccInspectionLog(accRes.data);
      },
    );
  }, [tab]);
  const refreshLaundry = useCallback(() => {
    if (tab !== "laundry") return Promise.resolve();
    return Promise.all([getLaundryTickets(), getAccessoriesProcessing()]).then(
      ([ticketsRes, accRes]) => {
        if (ticketsRes.success && ticketsRes.data) setLaundryTickets(ticketsRes.data);
        if (accRes.success && accRes.data) setAccProcessing(accRes.data);
      },
    );
  }, [tab]);
  const refreshPendingApprovals = useCallback(() => {
    if (tab !== "penalty-review") return Promise.resolve();
    return getInspectionsPendingApproval().then((res) => {
      if (res.success && res.data) setPendingApprovals(res.data);
      else setPendingApprovals([]);
    });
  }, [tab]);
  const refreshMaintenanceAndAssets = useCallback(() => {
    if (tab !== "damaged") return Promise.resolve();
    return Promise.all([
      getMaintenanceJobs(),
      getDamagedGarmentAssets(),
      getAllAssets(),
      getAccessoriesProcessing(),
    ]).then(([maintenanceRes, damagedRes, assetsRes, accRes]) => {
      if (maintenanceRes.success && maintenanceRes.data)
        setMaintenanceJobs(maintenanceRes.data);
      if (damagedRes.success && damagedRes.data)
        setDamagedGarmentAssets(damagedRes.data);
      if (assetsRes.success && assetsRes.data) setAllAssets(assetsRes.data);
      if (accRes.success && accRes.data) setAccProcessing(accRes.data);
    });
  }, [tab]);

  useRealtimeInvalidation({
    bookings: () => {
      void refreshBookings();
      void refreshCompletedRefunds();
      void refreshPendingRefunds();
    },
    payments: () => {
      void refreshBookings();
      void refreshCompletedRefunds();
    },
    refunds: () => {
      void refreshPendingRefunds();
      void refreshCompletedRefunds();
      void refreshBookings();
    },
    inspections: () => {
      void refreshInspectionLog();
      void refreshPendingApprovals();
      void refreshMaintenanceAndAssets();
      void refreshCompletedRefunds();
    },
    assets: () => {
      void refreshAllAssets();
      void refreshMaintenanceAndAssets();
    },
    maintenance: () => {
      void refreshMaintenanceAndAssets();
      void refreshAllAssets();
    },
    laundry: () => {
      void refreshLaundry();
      void refreshAllAssets();
    },
  });

  // ── Derived metrics ──
  const activeBookings = bookings.filter((b) =>
    ACTIVE_STATUSES.includes(b.status),
  );
  // bookingsNeedingAssets is loaded from the server-side dedicated API
  // (GET /bookings/staff/assets-needed) instead of being derived client-side
  // from the paginated bookings list, which may miss older entries.
  const totalRentalRevenue = bookings
    .filter((b) => REVENUE_STATUSES.includes(b.status))
    .reduce((sum, b) => sum + b.rentalTotal, 0);
  // Tiền cọc đang giữ = cọc đã thu và CHƯA hoàn cho khách.
  // - Đơn từ lúc thanh toán (paid) đến khi kiểm tra xong: đang giữ cọc.
  // - Đơn completed: vẫn giữ cọc cho đến khi yêu cầu hoàn cọc được DUYỆT.
  // - Khi duyệt hoàn: trừ TRỌN tiền cọc của đơn (tiền phạt hạch toán riêng, không liên quan).
  const DEPOSIT_HOLDING_STATUSES = [
    "paid",
    "preparing",
    "ready_for_pickup",
    "delivering",
    "renting",
    "returned",
    "inspection_pending",
    "overdue",
  ];
  const depositHoldingActive = bookings.filter((b) =>
    DEPOSIT_HOLDING_STATUSES.includes(b.status),
  );
  const depositHoldingCompleted = completedRefundBookings.filter((b) => {
    const refund = (
      b as StaffBookingResponse & { refunds?: Array<{ status: string }> }
    ).refunds?.[0];
    return !(
      refund &&
      (refund.status === "refunded" || refund.status === "partially_refunded")
    );
  });
  const depositHoldingCount =
    depositHoldingActive.length + depositHoldingCompleted.length;
  const totalDepositHeld =
    depositHoldingActive.reduce((sum, b) => sum + b.depositTotal, 0) +
    depositHoldingCompleted.reduce((sum, b) => sum + b.depositTotal, 0);
  const totalPenalties = bookings.reduce(
    (sum, b) => sum + (b.penaltyTotal ?? 0),
    0,
  );
  const rentedItemCount = bookings
    .filter((b) => b.status === "renting")
    .reduce(
      (sum, b) => sum + b.items.filter((i) => i.garmentAssetId).length,
      0,
    );
  const totalAvailable = allAssets.filter(
    (a) => a.status === "available",
  ).length;
  const operationalAssets = allAssets.filter((asset) =>
    [
      "available",
      "reserved",
      "rented",
      "inspection_pending",
      "laundry",
      "maintenance",
    ].includes(asset.status),
  );
  const utilizationDenominator = operationalAssets.length;
  const utilizationPct =
    utilizationDenominator > 0
      ? Math.round((rentedItemCount / utilizationDenominator) * 100)
      : 0;

  const countBy = (statuses: string[]) =>
    bookings.filter((b) => statuses.includes(b.status)).length;

  const meta = TAB_META[tab];

  return (
    <ManagerPortalShell
      active={tab as any}
      title={meta.title}
      subtitle={meta.subtitle}
      onTabChange={(key) => {
        if (
          key !== "reviews" &&
          key !== "chat" &&
          key !== "pricing" &&
          key !== "accessories" &&
          key !== "vouchers" &&
          key !== "product-stats" &&
          key !== "faq" &&
          key !== "customer-care" &&
          key !== "incidents" &&
          key !== "extension-reviews"
        )
          goToTab(key);
      }}
      managerName={
        hasMounted
          ? (user?.fullName ?? user?.email?.split("@")[0] ?? "Quản lý cửa hàng")
          : "Quản lý cửa hàng"
      }
      managerEmail={hasMounted ? (user?.email ?? null) : null}
      currentDateLabel={hasMounted ? currentDateLabel : ""}
      onProfile={() => router.push("/dashboard/manager/profile")}
      onSignOut={() => {
        signOut();
        router.replace("/login");
      }}
    >
      {errorMsg && (
        <div className="mb-6 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          {errorMsg}
        </div>
      )}
      {loading ? (
        <div className="py-20 text-center text-stone-400">
          Đang tải dữ liệu...
        </div>
      ) : tab === "overview" ? (
        <OverviewTab
          totalRentalRevenue={totalRentalRevenue}
          totalDepositHeld={totalDepositHeld}
          bookings={bookings}
          activeBookings={activeBookings}
          depositHoldingCount={depositHoldingCount}
          utilizationPct={utilizationPct}
          rentedItemCount={rentedItemCount}
          utilizationDenominator={utilizationDenominator}
          countBy={countBy}
          garments={garments}
          onGoToTab={goToTab}
          bookingsNeedingAssets={bookingsNeedingAssets}
          allAssets={allAssets}
          laundryTickets={laundryTickets}
          maintenanceJobs={maintenanceJobs}
          assets={assets}
        />
      ) : tab === "assets" ? (
        <AssetsAssignTab
          bookingsNeedingAssets={bookingsNeedingAssets}
          assetAssignState={assetAssignState}
          assigningKey={assigningKey}
          assignError={assignError}
          successAssignId={successAssignId}
          successAssignMsg={successAssignMsg}
          onOpenPicker={openAssetPicker}
          onAssign={handleAssignAsset}
          onClosePicker={closeAssetPicker}
          onSelectChange={(itemKey, value) => {
            clearAssignError(itemKey);
            setAssetAssignState((prev) => ({
              ...prev,
              [itemKey]: { ...prev[itemKey], selected: value },
            }));
          }}
          onOpenAccessoryPicker={openAccessoryPicker}
          onAssignAccessory={handleAssignAccessoryAsset}
          autoAssigningId={autoAssigningId}
          onAutoAssign={handleAutoAssign}
          onAutoAssignAll={handleAutoAssignAll}
        />
      ) : tab === "inventory" ? (
        <InventoryTab
          garments={garments}
          categories={categories}
          sizes={sizes}
          selectedGarmentId={selectedGarmentId}
          onSelectGarment={setSelectedGarmentId}
          assets={assets}
          assetsLoading={assetsLoading}
          selectedAssetId={selectedAssetId}
          onSelectAsset={setSelectedAssetId}
          selectedAsset={selectedAsset}
          assetHistory={assetHistory}
          assetHistoryLoading={assetHistoryLoading}
          onCreateGarment={openCreateGarment}
          onEditGarment={openEditGarment}
          onCreateAsset={() => setAssetModalOpen(true)}
          onUpdateAssetStatus={handleUpdateAssetStatus}
          garmentModalOpen={garmentModalOpen}
          editingGarment={editingGarment}
          onCloseGarmentModal={() => {
            setGarmentModalOpen(false);
            setEditingGarment(null);
          }}
          onSubmitGarment={(id, p, images, imageIdsToRemove) =>
            id
              ? handleUpdateGarment(id, p, images, imageIdsToRemove)
              : handleCreateGarment(p, images)
          }
          submitting={submitting}
          assetModalOpen={assetModalOpen}
          onCloseAssetModal={() => setAssetModalOpen(false)}
          onSubmitAsset={handleCreateAsset}
          onDeleteGarment={setGarmentToDeleteId}
          onRestoreGarment={handleRestoreGarment}
          onCategoryCreated={(cat) => setCategories((prev) => [...prev, cat])}
          onSizeCreated={(label) =>
            setSizes((prev) =>
              [...prev.filter((s) => s !== label), label].sort(),
            )
          }
          onGarmentsImported={() => {
            void refreshGarments();
            void refreshCategories();
            void refreshAllAssets();
          }}
          showToast={showToast}
        />
      ) : tab === "inspection-log" ? (
        <InspectionLogTab
          log={inspectionLog}
          loading={inspectionLogLoading}
          accLog={accInspectionLog}
          onViewInspection={(bId, sId) => {
            setInspectingBookingId(bId);
            setInspectingSessionId(sId ?? null);
          }}
        />
      ) : tab === "penalty-review" ? (
        <PenaltyReviewTab
          pendingApprovals={pendingApprovals}
          loading={pendingApprovalsLoading}
          onApprove={handleManagerApprove}
          onReject={handleManagerReject}
          actioningId={approvalActionId}
          onRefresh={refreshPendingApprovals}
          onViewInspection={(bId, sId) => {
            setInspectingBookingId(bId);
            setInspectingSessionId(sId ?? null);
          }}
        />
      ) : tab === "damage-fee-policy" ? (
        <section className="rounded-2xl border border-sand bg-white p-6 shadow-sm">
          <header className="mb-6 border-b border-sand pb-4">
            <h3 className="text-lg font-bold text-ink">Bảng định mức bồi thường & phạt hư hại</h3>
            <p className="mt-1 text-xs text-stone-500">
              Quản lý và Chủ cửa hàng trực tiếp điều chỉnh chính sách lỗi và mức tiền phạt. Nhân viên hậu kiểm sẽ tự động nạp bảng này để tính tiền phạt minh bạch cho khách hàng.
            </p>
          </header>
          <DamageFeeTableEditor
            standalone={true}
            onSuccessNotice={(msg) => showToast("success", msg)}
            onErrorNotice={(msg) => showToast("error", msg)}
          />
        </section>
      ) : tab === "laundry" ? (
        <LaundryTab
          tickets={laundryTickets}
          loading={laundryLoading}
          actioningId={actioningId}
          accLaundry={accProcessing.filter((a) => a.status === "laundry")}
          onCompleteAccessory={(id, note) =>
            handleAccessoryProcessingAction(
              id,
              "available",
              "Phụ kiện đã giặt xong, sẵn sàng cho thuê.",
              note,
            )
          }
          onAccessoryReportDamage={(id, targetStatus, note) =>
            handleAccessoryProcessingAction(
              id,
              targetStatus,
              targetStatus === "maintenance"
                ? "Đã chuyển phụ kiện sang hàng chờ bảo trì."
                : "Đã ghi nhận phụ kiện hư hỏng nặng.",
              note,
            )
          }
          onComplete={async (id, note) => {
            setActioningId(id);
            const res = await completeLaundryTicket(id, note);
            setActioningId(null);
            if (res.success) {
              const refresh = await getLaundryTickets();
              if (refresh.success && refresh.data)
                setLaundryTickets(refresh.data);
              showToast(
                "success",
                "Đã hoàn tất giặt sấy. Trang phục đã sẵn sàng cho khách hàng thuê.",
              );
            } else {
              showToast(
                "error",
                res.message ?? "Không thể hoàn tất giặt sấy. Vui lòng thử lại.",
              );
            }
          }}
          onCompleteDirectAsset={async (assetId) => {
            setActioningId(assetId);
            const res = await markAssetReady(assetId);
            setActioningId(null);
            if (res.success) {
              const refresh = await getLaundryTickets();
              if (refresh.success && refresh.data)
                setLaundryTickets(refresh.data);
              showToast(
                "success",
                "Đã hoàn tất giặt sấy. Trang phục đã sẵn sàng cho khách hàng thuê.",
              );
            } else {
              showToast(
                "error",
                res.message ?? "Không thể hoàn tất giặt sấy. Vui lòng thử lại.",
              );
            }
          }}
          onReportGarmentDamage={async (assetId, targetStatus, note) => {
            setActioningId(assetId);
            const res = await reportLaundryDamage(assetId, targetStatus, note);
            setActioningId(null);
            if (res.success) {
              const refresh = await getLaundryTickets();
              if (refresh.success && refresh.data)
                setLaundryTickets(refresh.data);
              showToast(
                "success",
                targetStatus === "maintenance"
                  ? "Đã chuyển trang phục sang hàng chờ bảo trì."
                  : "Đã ghi nhận trang phục hư hỏng nặng.",
              );
            } else {
              showToast(
                "error",
                res.message ?? "Không thể báo lỗi trang phục. Vui lòng thử lại.",
              );
            }
          }}
          onViewInspection={(bId, sId) => {
            setInspectingBookingId(bId);
            setInspectingSessionId(sId ?? null);
          }}
        />
      ) : tab === "damaged" ? (
        <DamagedTab
          jobs={maintenanceJobs}
          damagedAssets={damagedGarmentAssets}
          loading={maintenanceLoading}
          actioningId={actioningId}
          accDamaged={accProcessing.filter((a) =>
            ["maintenance", "damaged", "lost"].includes(a.status),
          )}
          onAccCompleteMaintenance={(id, note) =>
            handleAccessoryProcessingAction(
              id,
              "available",
              "Phụ kiện đã bảo trì xong, sẵn sàng cho thuê.",
              note,
            )
          }
          onAccToMaintenance={(id, note) =>
            handleAccessoryProcessingAction(
              id,
              "maintenance",
              "Đã chuyển phụ kiện sang bảo trì.",
              note,
            )
          }
          onAccRetire={(id, note) =>
            handleAccessoryProcessingAction(
              id,
              "retired",
              "Đã đánh dấu phụ kiện ngừng sử dụng.",
              note,
            )
          }
          onComplete={async (id, status, note) => {
            setActioningId(id);
            const res = await completeMaintenanceJob(id, status, note);
            setActioningId(null);
            if (res.success) {
              await refreshMaintenanceAndAssets();
              showToast(
                "success",
                status === "in_progress"
                  ? "Đã chuyển phiếu bảo trì sang trạng thái Đang sửa."
                  : status === "completed"
                    ? "Đã hoàn tất bảo trì. Trang phục đã sẵn sàng cho khách hàng thuê."
                    : "Đã ghi nhận trang phục không thể sửa chữa.",
              );
            } else {
              showToast(
                "error",
                res.message ?? "Không thể cập nhật bảo trì. Vui lòng thử lại.",
              );
            }
          }}
          onCompleteDirectMaintenanceAsset={async (assetId) => {
            setActioningId(assetId);
            const res = await markAssetReady(assetId);
            setActioningId(null);
            if (res.success) {
              await refreshMaintenanceAndAssets();
              showToast("success", "Đã hoàn tất bảo trì. Trang phục đã sẵn sàng cho khách hàng thuê.");
            } else {
              showToast("error", res.message ?? "Không thể hoàn tất bảo trì.");
            }
          }}
          onDirectMaintenanceCannotRepair={async (assetId, note) => {
            setActioningId(assetId);
            const res = await updateAssetStatus(assetId, "damaged", note);
            setActioningId(null);
            if (res.success) {
              await refreshMaintenanceAndAssets();
              showToast("success", "Đã chuyển tài sản sang trạng thái hư hỏng.");
            } else {
              showToast("error", res.message ?? "Không thể cập nhật trạng thái tài sản.");
            }
          }}
          onSendToMaintenance={async (assetId, note) => {
            setActioningId(assetId);
            const res = await sendDamagedAssetToMaintenance(assetId, note);
            setActioningId(null);
            if (res.success) {
              await refreshMaintenanceAndAssets();
              showToast("success", "Đã mở phiếu bảo trì cho tài sản.");
            } else {
              showToast("error", res.message ?? "Không thể chuyển sang bảo trì.");
            }
          }}
          onRetireGarmentAsset={async (assetId, note) => {
            setActioningId(assetId);
            const res = await updateAssetStatus(assetId, "retired", note);
            setActioningId(null);
            if (res.success) {
              await refreshMaintenanceAndAssets();
              showToast("success", "Đã đánh dấu tài sản ngừng sử dụng.");
            } else {
              showToast("error", res.message ?? "Không thể cập nhật trạng thái tài sản.");
            }
          }}
          onViewInspection={(bId, sId) => {
            setInspectingBookingId(bId);
            setInspectingSessionId(sId ?? null);
          }}
        />
      ) : tab === "refunds" ? (
        <RefundsTab
          pendingRefunds={pendingRefunds}
          loadingRefunds={loadingRefunds}
          handleApproveRefund={handleApproveRefund}
          handleRejectRefund={handleRejectRefund}
          approvingId={approvingId}
          onViewInspection={(bId) => {
            setInspectingBookingId(bId);
            setInspectingSessionId(null);
          }}
        />
      ) : tab === "rejected-handovers" ? (
        <RejectedHandoversTab
          bookings={bookings.filter((b) => b.handover?.status === "REJECTED")}
          showToast={showToast}
          onRecover={async (id, payload) => {
            const res = await recoverBookingHandover(id, payload);
            if (res.success) {
              showToast("success", "Đã xử lý từ chối bàn giao thành công.");
              void refreshBookings();
              void refreshAllAssets();
            } else {
              showToast(
                "error",
                res.message ?? "Lỗi khi xử lý từ chối bàn giao.",
              );
            }
          }}
        />
      ) : tab === "complaints" ? (
        <ManagerComplaintsTab
          onToast={showToast}
          onViewInspection={(bId, sId) => {
            setInspectingBookingId(bId);
            setInspectingSessionId(sId ?? null);
          }}
          onResolved={() => {
            void refreshBookings();
            void refreshAllAssets();
          }}
        />
      ) : (
        <FinanceTab
          totalRentalRevenue={totalRentalRevenue}
          totalDepositHeld={totalDepositHeld}
          totalPenalties={totalPenalties}
          depositHoldingCount={depositHoldingCount}
          bookings={bookings}
        />
      )}

      {garmentModalOpen && (
        <GarmentFormModal
          garment={editingGarment}
          categories={categories}
          sizes={sizes}
          submitting={submitting}
          onClose={() => {
            setGarmentModalOpen(false);
            setEditingGarment(null);
          }}
          onSubmit={(payload, images, removedImageIds) => {
            if (editingGarment)
              handleUpdateGarment(
                editingGarment.id,
                payload,
                images,
                removedImageIds,
              );
            else handleCreateGarment(payload, images);
          }}
          onCategoryCreated={(cat) => setCategories((prev) => [...prev, cat])}
          onSizeCreated={(label) =>
            setSizes((prev) =>
              [...prev.filter((s) => s !== label), label].sort(),
            )
          }
        />
      )}

      {/* Delete Confirmation Modal */}
      {garmentToDeleteId && (
        <DeleteGarmentConfirmModal
          submitting={submitting}
          onCancel={() => setGarmentToDeleteId(null)}
          onConfirm={() => handleDeleteGarment(garmentToDeleteId)}
        />
      )}

      {/* Chi tiết biên bản kiểm tra & Duyệt/Điều chỉnh phạt cho Quản lý */}
      <InspectionDetailModal
        isOpen={Boolean(inspectingBookingId || inspectingSessionId)}
        onClose={() => {
          setInspectingBookingId(null);
          setInspectingSessionId(null);
        }}
        bookingId={inspectingBookingId}
        sessionId={inspectingSessionId}
        isManager={true}
        onUpdated={() => {
          void refreshInspectionLog();
          void refreshPendingRefunds();
          void refreshBookings();
          void refreshLaundry();
          void refreshMaintenanceAndAssets();
        }}
        showToast={showToast}
      />

      {/* Toast thông báo trên màn hình */}
      {toast && (
        <div className="fixed bottom-6 left-1/2 z-50 w-[calc(100%-2rem)] max-w-md -translate-x-1/2">
          <div
            role="status"
            className={
              "flex items-start gap-3 rounded-xl border px-4 py-3 shadow-lg " +
              (toast.type === "success"
                ? "border-jade/30 bg-white text-forest"
                : "border-red-200 bg-white text-red-700")
            }
          >
            {toast.type === "success" ? <CheckCircle2 className="h-5 w-5 shrink-0" /> : <AlertCircle className="h-5 w-5 shrink-0" />}
            <p className="flex-1 text-sm font-medium">{toast.message}</p>
            <button
              type="button"
              onClick={() => setToast(null)}
              className="text-stone-400 transition hover:text-stone-600"
              aria-label="Đóng thông báo"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}
    </ManagerPortalShell>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// TAB: Assets Assignment (Gán tài sản)
// ═══════════════════════════════════════════════════════════════════════════════

type AssignPickerState = {
  assets: { id: string; assetCode: string; conditionNote: string | null }[];
  loading: boolean;
  selected: string;
  open: boolean;
};

// Một dòng "món chưa gán" dùng chung cho cả trang phục và phụ kiện:
// bên trái là thông tin món, bên phải là nút mở picker / dropdown chọn asset.
function UnassignedAssetRow({
  title,
  subtitle,
  itemKey,
  state,
  actioning,
  error,
  onOpen,
  onAssign,
  onClose,
  onSelectChange,
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  itemKey: string;
  state: AssignPickerState | undefined;
  actioning: boolean;
  error?: string | null;
  onOpen: () => void;
  onAssign: () => void;
  onClose: (itemKey: string) => void;
  onSelectChange: (itemKey: string, value: string) => void;
}) {
  return (
    <div
      key={itemKey}
      className="rounded-lg border border-amber-200 bg-amber-50/50 p-4"
    >
      <div className="flex items-center gap-4">
      <div className="min-w-0 flex-1">
        <p className="font-medium text-ink">{title}</p>
        {subtitle && (
          <div className="mt-1 flex gap-4 text-xs text-stone-500">
            {subtitle}
          </div>
        )}
      </div>
      {!state?.open ? (
        <button
          type="button"
          className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-2 text-sm font-semibold text-amber-700 transition hover:bg-amber-100"
          onClick={onOpen}
        >
          <Plus className="mr-1 inline h-4 w-4 align-middle" />
          Gán tài sản
        </button>
      ) : state.loading ? (
        <span className="text-sm text-stone-400">Đang tải...</span>
      ) : state.assets.length === 0 ? (
        <div className="flex items-center gap-2">
          <span className="text-sm font-medium text-red-600">
            Hết tài sản khả dụng
          </span>
          <button
            type="button"
            className="text-sm text-stone-500 underline"
            onClick={() => onClose(itemKey)}
          >
            Đóng
          </button>
        </div>
      ) : (
        <div className="flex items-center gap-3">
          <select
            className="min-w-[200px] rounded-lg border border-sand bg-white px-3 py-2 text-sm outline-none focus:border-antique"
            value={state.selected}
            onChange={(e) => onSelectChange(itemKey, e.target.value)}
            aria-label="Chọn tài sản"
          >
            {state.assets.map((a) => (
              <option key={a.id} value={a.id}>
                {a.assetCode}{" "}
                {a.conditionNote ? `— ${a.conditionNote}` : ""}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={actioning || !state.selected}
            className="rounded-lg bg-jade px-4 py-2 text-sm font-semibold text-white transition hover:bg-forest disabled:opacity-50"
            onClick={onAssign}
            title={
              state.assets.find((a) => a.id === state.selected)?.assetCode
                ? `Gán ${state.assets.find((a) => a.id === state.selected)?.assetCode} cho món này`
                : "Chọn tài sản để gán"
            }
          >
            {actioning
              ? "..."
              : `Xác nhận gán${state.assets.find((a) => a.id === state.selected)?.assetCode ? ` ${state.assets.find((a) => a.id === state.selected)?.assetCode}` : ""}`}
          </button>
          <button
            type="button"
            className="text-sm text-stone-500 underline"
            onClick={() => onClose(itemKey)}
          >
            Hủy
          </button>
        </div>
      )}
      </div>
      {error && (
        <p className="mt-2 flex items-start gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium leading-5 text-red-700">
          <AlertCircle className="h-4 w-4 shrink-0" />
          {error}
        </p>
      )}
    </div>
  );
}

function AssetsAssignTab({
  bookingsNeedingAssets,
  assetAssignState,
  assigningKey,
  assignError,
  successAssignId,
  successAssignMsg,
  onOpenPicker,
  onAssign,
  onClosePicker,
  onSelectChange,
  onOpenAccessoryPicker,
  onAssignAccessory,
  autoAssigningId,
  onAutoAssign,
  onAutoAssignAll,
}: {
  bookingsNeedingAssets: StaffBookingResponse[];
  assetAssignState: Record<string, AssignPickerState>;
  assigningKey: string | null;
  assignError: Record<string, string>;
  successAssignId: string | null;
  successAssignMsg: string | null;
  onOpenPicker: (
    itemKey: string,
    bookingId: string,
    garmentId: string,
    garmentSizeId: string,
  ) => void;
  onAssign: (bookingId: string, itemId: string, itemKey: string) => void;
  onClosePicker: (itemKey: string) => void;
  onSelectChange: (itemKey: string, value: string) => void;
  onOpenAccessoryPicker: (
    itemKey: string,
    bookingId: string,
    accessoryId: string,
    excludeAssetIds: string[],
  ) => void;
  onAssignAccessory: (
    bookingId: string,
    accessoryItemId: string,
    itemKey: string,
  ) => void;
  /** Id đơn đang được hệ thống tự gán, hoặc "all" khi tự gán hàng loạt. */
  autoAssigningId: string | null;
  onAutoAssign: (bookingId: string) => void;
  onAutoAssignAll: (bookingIds: string[]) => void;
}) {
  // Sắp xếp đơn mới nhất lên đầu tiên theo createdAt
  const sortedBookings = useMemo(() => {
    return [...bookingsNeedingAssets].sort((a, b) => {
      const timeA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
      const timeB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
      return timeB - timeA;
    });
  }, [bookingsNeedingAssets]);

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(5);
  const [searchTerm, setSearchTerm] = useState("");
  const [onlyNewFilter, setOnlyNewFilter] = useState(false);

  const newOrdersCount = useMemo(() => {
    return sortedBookings.filter((b) => getOrderRecency(b.createdAt)?.isNew).length;
  }, [sortedBookings]);

  const filteredBookings = useMemo(() => {
    return sortedBookings.filter((b) => {
      if (onlyNewFilter) {
        const rec = getOrderRecency(b.createdAt);
        if (!rec?.isNew) return false;
      }
      if (!searchTerm.trim()) return true;
      const q = searchTerm.trim().toLowerCase();
      const code = b.id.toLowerCase();
      const name = (b.customerName ?? "").toLowerCase();
      const phone = (b.customerPhone ?? "").toLowerCase();
      return code.includes(q) || name.includes(q) || phone.includes(q);
    });
  }, [sortedBookings, onlyNewFilter, searchTerm]);

  const totalPages = Math.max(1, Math.ceil(filteredBookings.length / pageSize));
  const safePage = Math.min(page, totalPages);

  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  const pagedBookings = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredBookings.slice(start, start + pageSize);
  }, [filteredBookings, safePage, pageSize]);

  return (
    <div className="space-y-6">
      {bookingsNeedingAssets.length === 0 ? (
        <div className="py-20 text-center text-stone-400">
          <CheckCircle2 className="mb-4 block mx-auto h-12 w-12 text-stone-200" />
          Tất cả đơn đều đã được gán tài sản. Không có gì cần xử lý.
        </div>
      ) : (
        <>
          {/* Thanh công cụ: Tìm kiếm, lọc đơn mới & Chọn kích thước trang */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sand bg-white p-4 shadow-2xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-ink text-sm">
                {filteredBookings.length} đơn cần gán tài sản
              </span>
              <button
                type="button"
                onClick={() => onAutoAssignAll(filteredBookings.map((b) => b.id))}
                disabled={autoAssigningId !== null || filteredBookings.length === 0}
                className="inline-flex items-center gap-1.5 rounded-full bg-lotus px-3 py-1 text-xs font-bold text-white shadow-2xs transition hover:bg-oxblood disabled:cursor-not-allowed disabled:opacity-60"
                title="Hệ thống tự chọn chiếc ít hao mòn nhất, không nối đuôi sát lịch thuê khác"
              >
                <Sparkles className={`h-3.5 w-3.5 ${autoAssigningId === "all" ? "animate-spin" : ""}`} />
                {autoAssigningId === "all" ? "Đang tự gán..." : "Tự gán tất cả"}
              </button>
              {newOrdersCount > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setOnlyNewFilter((prev) => !prev);
                    setPage(1);
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold transition ${
                    onlyNewFilter
                      ? "bg-emerald-600 text-white shadow-2xs"
                      : "border border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                  }`}
                  title={onlyNewFilter ? "Bấm để xem tất cả đơn" : "Bấm để chỉ lọc đơn mới trong 24h"}
                >
                  <span className="relative flex h-2 w-2">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                    <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
                  </span>
                  {newOrdersCount} đơn mới (24h)
                  {onlyNewFilter && " ✕"}
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {/* Tìm kiếm */}
              <div className="relative">
                <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-stone-400" />
                <input
                  type="text"
                  placeholder="Tìm mã đơn, tên KH..."
                  value={searchTerm}
                  onChange={(e) => {
                    setSearchTerm(e.target.value);
                    setPage(1);
                  }}
                  className="h-8 rounded-lg border border-sand pl-8 pr-3 text-xs outline-none focus:border-antique focus:ring-1 focus:ring-antique"
                />
              </div>

              {/* Chọn số đơn mỗi trang */}
              <div className="flex items-center gap-1.5 text-xs text-stone-500">
                <span>Hiển thị:</span>
                <select
                  value={pageSize}
                  onChange={(e) => {
                    setPageSize(Number(e.target.value));
                    setPage(1);
                  }}
                  className="h-8 rounded-lg border border-sand bg-white px-2 text-xs font-medium outline-none focus:border-antique"
                >
                  <option value={5}>5 đơn / trang</option>
                  <option value={10}>10 đơn / trang</option>
                  <option value={20}>20 đơn / trang</option>
                </select>
              </div>
            </div>
          </div>

          {filteredBookings.length === 0 ? (
            <div className="rounded-xl border border-sand bg-white p-12 text-center text-stone-400">
              Không tìm thấy đơn nào phù hợp với bộ lọc.
            </div>
          ) : (
            <div className="space-y-4">
              {pagedBookings.map((booking) => {
                const s = STATUS_LABELS[booking.status] ?? {
                  label: booking.status,
                  color: "bg-stone-100 text-stone-600",
                };
                const unassignedItems = booking.items.filter(
                  (item) => !item.garmentAssetId,
                );
                const unassignedAccessories = (booking.accessories ?? []).filter(
                  (acc) => !acc.accessoryAssetId,
                );
                const totalUnassigned =
                  unassignedItems.length + unassignedAccessories.length;
                const recency = getOrderRecency(booking.createdAt);
                const isNew = recency?.isNew;

                return (
                  <div key={booking.id}>
                    {successAssignId === booking.id && (
                      <div className="mb-2 flex items-center gap-2 rounded-lg border border-jade/30 bg-jade/5 p-4 text-sm text-jade">
                        <CheckCircle2 className="h-4 w-4 text-jade" />
                        <span>{successAssignMsg}</span>
                      </div>
                    )}
                    <div
                      className={`overflow-hidden rounded-xl border bg-white shadow-xs transition ${
                        isNew
                          ? "border-l-4 border-l-emerald-500 border-emerald-300 ring-1 ring-emerald-200/50"
                          : "border-sand"
                      }`}
                    >
                      <div
                        className={`flex flex-wrap items-center justify-between gap-3 border-b px-6 py-3 ${
                          isNew
                            ? "border-emerald-200/70 bg-emerald-50/40"
                            : "border-sand bg-mist"
                        }`}
                      >
                        <div className="flex flex-wrap items-center gap-2.5">
                          <span className="font-sans font-bold tracking-tight text-ink">
                            {booking.id.slice(0, 8).toUpperCase()}
                          </span>
                          {isNew ? (
                            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300 bg-emerald-100/90 px-2.5 py-0.5 text-xs font-bold text-emerald-800 shadow-2xs">
                              <span className="relative flex h-2 w-2">
                                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                                <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
                              </span>
                              ĐƠN MỚI · {recency.label}
                            </span>
                          ) : recency ? (
                            <span className="inline-flex items-center gap-1 rounded-full border border-sand bg-stone-100 px-2.5 py-0.5 text-[11px] font-medium text-stone-600">
                              <Clock className="h-3 w-3 text-stone-400" />
                              {recency.label}
                            </span>
                          ) : null}
                          <span
                            className={`rounded-full px-3 py-0.5 text-xs font-semibold uppercase tracking-[0.14em] ${s.color}`}
                          >
                            {s.label}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-3 text-xs text-stone-500">
                          <span className="font-medium text-ink">
                            {booking.customerName ?? "—"}
                            {booking.customerPhone && (
                              <span className="ml-1 text-stone-400 font-normal">
                                ({booking.customerPhone})
                              </span>
                            )}
                          </span>
                          <span>·</span>
                          <span>
                            {formatDate(booking.rentalStartDate)} –{" "}
                            {formatDate(booking.rentalEndDate)}
                          </span>
                          {booking.createdAt && (
                            <>
                              <span>·</span>
                              <span className="text-stone-400" title={booking.createdAt}>
                                Đặt lúc: {formatDateTime(booking.createdAt)}
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                      <div className="space-y-3 px-6 py-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.16em] text-amber-700">
                            <AlertTriangle className="h-4 w-4 text-amber-600" />
                            {totalUnassigned} món chưa gán tài sản
                            {unassignedAccessories.length > 0 && (
                              <span className="normal-case tracking-normal">
                                ({unassignedItems.length} trang phục ·{" "}
                                {unassignedAccessories.length} phụ kiện)
                              </span>
                            )}
                          </p>
                          <button
                            type="button"
                            onClick={() => onAutoAssign(booking.id)}
                            disabled={autoAssigningId !== null}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-lotus/40 bg-white px-3 py-1.5 text-xs font-semibold text-lotus transition hover:bg-[#fff0ee] disabled:cursor-not-allowed disabled:opacity-60"
                          >
                            <Sparkles className={`h-3.5 w-3.5 ${autoAssigningId === booking.id ? "animate-spin" : ""}`} />
                            {autoAssigningId === booking.id ? "Đang tự gán..." : "Tự gán"}
                          </button>
                        </div>
                        {unassignedItems.map((item) => {
                          const itemKey = `${booking.id}-${item.id}`;
                          const state = assetAssignState[itemKey];
                          return (
                            <UnassignedAssetRow
                              key={itemKey}
                              title={
                                <>
                                  {item.garmentName ?? "Trang phục"}
                                  {item.sizeLabel && (
                                    <span className="ml-1 text-stone-500">
                                      ({item.sizeLabel})
                                    </span>
                                  )}
                                </>
                              }
                              subtitle={
                                <>
                                  <span>
                                    {formatVND(item.dailyPrice)}/ngày
                                  </span>
                                  <span>
                                    Cọc: {formatVND(item.depositAmount)}
                                  </span>
                                </>
                              }
                              itemKey={itemKey}
                              state={state}
                              actioning={assigningKey === itemKey}
                              error={assignError[itemKey]}
                              onOpen={() =>
                                item.garmentSizeId &&
                                onOpenPicker(
                                  itemKey,
                                  booking.id,
                                  item.garmentId,
                                  item.garmentSizeId,
                                )
                              }
                              onAssign={() =>
                                onAssign(booking.id, item.id, itemKey)
                              }
                              onClose={onClosePicker}
                              onSelectChange={onSelectChange}
                            />
                          );
                        })}
                        {unassignedAccessories.length > 0 && (
                          <div className="pt-1">
                            <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.16em] text-amber-700">
                              <Sparkles className="h-4 w-4 text-antique" />
                              Phụ kiện chưa gán tài sản
                            </p>
                            <p className="mt-1 text-[11px] leading-5 text-stone-500">
                              Mỗi đơn vị cần 1 asset riêng. Asset đã gán cho dòng
                              khác trong đơn sẽ không hiện trong danh sách chọn —
                              nếu hết asset trống, dòng đó sẽ báo &quot;Hết tài sản khả
                              dụng&quot;, cần nhập kho thêm.
                            </p>
                          </div>
                        )}
                        {unassignedAccessories.map((acc) => {
                          const itemKey = `${booking.id}-acc-${acc.id}`;
                          const state = assetAssignState[itemKey];
                          const assignedInBooking = (booking.accessories ?? [])
                            .map((a) => a.accessoryAssetId)
                            .filter((id): id is string => Boolean(id));
                          return (
                            <UnassignedAssetRow
                              key={itemKey}
                              title={
                                <>
                                  <Sparkles className="mr-1 inline h-4 w-4 align-middle text-amber-600" />
                                  {acc.accessoryName ?? "Phụ kiện"}
                                  {acc.quantity > 1 && (
                                    <span className="ml-1 text-stone-500">
                                      × {acc.quantity}
                                    </span>
                                  )}
                                </>
                              }
                              subtitle={
                                <>
                                  {acc.assetCode ? (
                                    <span>Mã: {acc.assetCode}</span>
                                  ) : (
                                    <span>Chưa gán asset</span>
                                  )}
                                  <span>
                                    {acc.isIncluded
                                      ? "Đi kèm miễn phí"
                                      : `Thuê kèm ${formatVND(acc.unitPrice)}/ngày`}
                                  </span>
                                </>
                              }
                              itemKey={itemKey}
                              state={state}
                              actioning={assigningKey === itemKey}
                              error={assignError[itemKey]}
                              onOpen={() =>
                                onOpenAccessoryPicker(
                                  itemKey,
                                  booking.id,
                                  acc.accessoryId,
                                  assignedInBooking,
                                )
                              }
                              onAssign={() =>
                                onAssignAccessory(booking.id, acc.id, itemKey)
                              }
                              onClose={onClosePicker}
                              onSelectChange={onSelectChange}
                            />
                          );
                        })}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Phân trang dưới cùng */}
          {totalPages > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sand bg-white px-4 py-3 text-sm text-stone-600 shadow-2xs">
              <span className="text-xs text-stone-500">
                Hiển thị{" "}
                <strong className="text-ink font-semibold">
                  {(safePage - 1) * pageSize + 1}
                </strong>{" "}
                –{" "}
                <strong className="text-ink font-semibold">
                  {Math.min(safePage * pageSize, filteredBookings.length)}
                </strong>{" "}
                trong tổng số{" "}
                <strong className="text-ink font-semibold">
                  {filteredBookings.length}
                </strong>{" "}
                đơn
              </span>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="inline-flex items-center gap-1 rounded-lg border border-sand px-3 py-1.5 text-xs font-semibold hover:border-antique hover:text-lotus disabled:opacity-40"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  Trước
                </button>

                {Array.from({ length: totalPages }, (_, i) => i + 1).map((p) => {
                  if (
                    totalPages > 7 &&
                    p !== 1 &&
                    p !== totalPages &&
                    Math.abs(p - safePage) > 1
                  ) {
                    if (p === 2 || p === totalPages - 1) {
                      return (
                        <span key={p} className="px-1 text-stone-400 text-xs">
                          ...
                        </span>
                      );
                    }
                    return null;
                  }
                  return (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setPage(p)}
                      className={`h-8 min-w-[32px] rounded-lg px-2 text-xs font-semibold transition ${
                        safePage === p
                          ? "bg-lotus text-white shadow-2xs"
                          : "border border-sand hover:border-antique hover:text-lotus"
                      }`}
                    >
                      {p}
                    </button>
                  );
                })}

                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="inline-flex items-center gap-1 rounded-lg border border-sand px-3 py-1.5 text-xs font-semibold hover:border-antique hover:text-lotus disabled:opacity-40"
                >
                  Sau
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// TAB: Overview
// ═══════════════════════════════════════════════════════════════════════════════

function OverviewTab({
  totalRentalRevenue,
  totalDepositHeld,
  bookings,
  activeBookings,
  depositHoldingCount,
  utilizationPct,
  rentedItemCount,
  utilizationDenominator,
  countBy,
  garments,
  onGoToTab,
  bookingsNeedingAssets,
  allAssets,
  laundryTickets,
  maintenanceJobs,
  assets,
}: {
  totalRentalRevenue: number;
  totalDepositHeld: number;
  bookings: StaffBookingResponse[];
  activeBookings: StaffBookingResponse[];
  depositHoldingCount: number;
  utilizationPct: number;
  rentedItemCount: number;
  utilizationDenominator: number;
  countBy: (s: string[]) => number;
  garments: GarmentSummary[];
  onGoToTab: (t: Tab) => void;
  bookingsNeedingAssets: StaffBookingResponse[];
  allAssets: AssetDetail[];
  laundryTickets: LaundryTicketResponse[];
  maintenanceJobs: MaintenanceJobResponse[];
  assets: AssetDetail[];
}) {
  const effectiveAssets =
    allAssets.length > 0
      ? allAssets
      : assets.length > 0
        ? assets
        : activeBookings
            .flatMap((booking) => booking.items)
            .filter((item) => item.assetStatus)
            .map((item) => ({ status: item.assetStatus! }));
  const assetCounts = effectiveAssets.reduce<Record<string, number>>(
    (acc: Record<string, number>, asset: { status: string }) => {
      acc[asset.status] = (acc[asset.status] ?? 0) + 1;
      return acc;
    },
    {},
  );
  const returnedWaiting = countBy([
    "returned",
    "inspection_pending",
    "overdue",
  ]);
  const rejectedHandoversCount = bookings.filter(
    (b) => b.handover?.status === "REJECTED",
  ).length;

  return (
    <div className="space-y-8">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
        <SnapshotCard
          label="Doanh thu (đang phát sinh)"
          value={formatVND(totalRentalRevenue)}
          hint="Từ đơn completed + đang thuê"
          icon={Banknote}
          tone="lotus"
        />
        <SnapshotCard
          label="Tiền cọc đang giữ"
          value={formatVND(totalDepositHeld)}
          hint={`${depositHoldingCount} đơn đang giữ cọc — trừ khi duyệt hoàn`}
          icon={Wallet}
          tone="antique"
        />
        <SnapshotCard
          label="Đơn đặt chỗ hiện tại"
          value={String(activeBookings.length)}
          hint="Đang trong luồng vận hành"
          icon={Calendar}
          tone="jade"
        />
        <SnapshotCard
          label="Hiệu suất lấp đầy"
          value={garments.length === 0 ? "—" : `${utilizationPct}%`}
          hint={`${rentedItemCount} đang thuê / ${utilizationDenominator} khả dụng`}
          icon={PieChart}
          tone="bronze"
          progress={garments.length === 0 ? null : utilizationPct}
        />
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <section className="rounded-xl border border-sand bg-white p-6 shadow-xs xl:col-span-2">
          <MonthlyFinanceChart bookings={bookings} />
        </section>

        <section className="flex flex-col rounded-xl border border-sand bg-white p-6 shadow-xs">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-2xl text-ink">Việc cần xử lý</h2>
              <p className="text-sm text-stone-500">
                Ưu tiên vận hành trong ngày
              </p>
            </div>
            <CheckCircle2 className="h-5 w-5 text-lotus" />
          </div>
          <div className="flex flex-1 flex-col justify-between gap-3">
            <QuickWorkItem
              icon={Ban}
              label="Từ chối bàn giao"
              value={rejectedHandoversCount}
              tone="red"
              onClick={() => onGoToTab("rejected-handovers")}
            />
            <QuickWorkItem
              icon={ArrowLeftRight}
              label="Cần gán tài sản"
              value={bookingsNeedingAssets.length}
              tone="amber"
              onClick={() => onGoToTab("assets")}
            />
            <QuickWorkItem
              icon={ClipboardCheck}
              label="Chờ kiểm tra"
              value={returnedWaiting}
              tone="orange"
              onClick={() => onGoToTab("inspection-log")}
            />
            <QuickWorkItem
              icon={Waves}
              label="Đang giặt sấy"
              value={Math.max(
                laundryTickets.length,
                assetCounts["laundry"] ?? 0,
              )}
              tone="laundry"
              onClick={() => onGoToTab("laundry")}
            />
            <QuickWorkItem
              icon={Wrench}
              label="Cần bảo trì"
              value={Math.max(
                maintenanceJobs.filter(
                  (j) =>
                    j.status !== "completed" && j.status !== "cannot_repair",
                ).length,
                assetCounts["maintenance"] ?? 0,
              )}
              tone="red"
              onClick={() => onGoToTab("damaged")}
            />
          </div>
        </section>
      </div>

      <section className="rounded-xl border border-sand bg-white p-6 shadow-xs">
        <div className="mb-5 flex items-center justify-between">
          <div>
            <h2 className="text-2xl text-ink">
              Tổng Quan Kho Tài Sản
            </h2>
            <p className="text-sm text-stone-500">
              Tình trạng hiện vật đang vận hành trong cửa hàng
            </p>
          </div>
          <span className="rounded-full border border-sand bg-mist px-3 py-1 text-xs font-semibold uppercase tracking-[0.16em] text-bronze">
            {effectiveAssets.length} tài sản
          </span>
        </div>

        {effectiveAssets.length > 0 && (
          <div className="mb-5">
            <div className="flex h-3 w-full overflow-hidden rounded-full border border-sand/60 bg-mist">
              {ASSET_STATUS_ORDER.filter((s) => (assetCounts[s] ?? 0) > 0).map(
                (status) => (
                  <div
                    key={status}
                    title={`${ASSET_STATUS_META[status]?.label ?? status}: ${assetCounts[status]}`}
                    style={{
                      width: `${((assetCounts[status] ?? 0) / effectiveAssets.length) * 100}%`,
                      backgroundColor: DONUT_COLORS[status] ?? "#9ca3af",
                    }}
                  />
                ),
              )}
            </div>
            <p className="mt-2 text-xs text-stone-400">
              Phân bố trạng thái trên tổng số tài sản
            </p>
          </div>
        )}

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {ASSET_STATUS_ORDER.map((status) => {
            const meta = ASSET_STATUS_META[status] ?? {
              label: status,
              color: "bg-stone-100 text-stone-600",
            };
            const count = assetCounts[status] ?? 0;
            return (
              <button
                key={status}
                type="button"
                onClick={() => onGoToTab("inventory")}
                className="group flex items-center gap-3 rounded-lg border border-sand bg-white p-3.5 text-left transition hover:-translate-y-0.5 hover:border-lotus/40 hover:shadow-sm"
              >
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{
                    backgroundColor:
                      count > 0
                        ? (DONUT_COLORS[status] ?? "#9ca3af")
                        : "#d6d3d1",
                  }}
                />
                <span className="min-w-0">
                  <span className="block truncate text-xs font-semibold text-stone-500">
                    {meta.label}
                  </span>
                  <span
                    className={`block font-sans font-bold text-2xl tracking-tight tabular-nums ${count > 0 ? "text-ink" : "text-stone-300"}`}
                  >
                    {count}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="rounded-xl border border-sand bg-white p-6 shadow-xs lg:col-span-2">
          <h2 className="mb-5 text-2xl text-ink">
            Tình Trạng Vận Hành
          </h2>
          <BookingPipelineChart countBy={countBy} />
          <div className="mt-5 flex items-start gap-4 rounded-r-lg border-l-4 border-lotus bg-parchment p-4">
            <AlertTriangle className="mt-0.5 h-5 w-5 text-lotus" />
            <div>
              <h3 className="text-sm font-semibold text-ink">
                Cảnh Báo Vận Hành
              </h3>
              <p className="mt-1 text-sm text-stone-600">
                {bookingsNeedingAssets.length > 0
                  ? `${bookingsNeedingAssets.length} đơn đang chờ gán tài sản. Cần xử lý ngay để không trễ tiến độ giao trang phục.`
                  : "Không có cảnh báo. Tất cả đơn đang chờ đều đã được gán tài sản."}
              </p>
              {bookingsNeedingAssets.length > 0 && (
                <button
                  type="button"
                  onClick={() => onGoToTab("assets")}
                  className="mt-2 text-sm font-semibold text-lotus underline hover:text-oxblood"
                >
                  Đi tới kho trang phục →
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-6">
          <div className="rounded-xl border border-sand bg-white p-6 shadow-xs">
            <h2 className="mb-4 text-xl text-ink">Kho Tài Sản</h2>
            <AssetDonutChart
              assetCounts={assetCounts}
              total={effectiveAssets.length}
            />
          </div>
          <div className="flex flex-col rounded-xl border border-sand bg-white p-6 shadow-xs">
            <h2 className="mb-4 text-xl text-ink">
              Truy Cập Nhanh
            </h2>
            <div className="flex flex-1 flex-col gap-3">
              <ShortcutButton
                icon={Package}
                label="Kho trang phục"
                badge={bookingsNeedingAssets.length}
                tone="bronze"
                onClick={() => onGoToTab("assets")}
              />
              <ShortcutButton
                icon={ClipboardCheck}
                label="Nhật ký kiểm tra"
                tone="jade"
                onClick={() => onGoToTab("inspection-log")}
              />
              <ShortcutButton
                icon={BarChart3}
                label="Báo cáo tài chính"
                tone="antique"
                onClick={() => onGoToTab("finance")}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// TAB: Inventory (split layout)
// ═══════════════════════════════════════════════════════════════════════════════

function InventoryTab({
  garments,
  categories,
  sizes,
  selectedGarmentId,
  onSelectGarment,
  assets,
  assetsLoading,
  selectedAssetId,
  onSelectAsset,
  selectedAsset,
  assetHistory,
  assetHistoryLoading,
  onCreateGarment,
  onEditGarment,
  onCreateAsset,
  onUpdateAssetStatus,
  garmentModalOpen,
  editingGarment,
  onCloseGarmentModal,
  onSubmitGarment,
  submitting,
  assetModalOpen,
  onCloseAssetModal,
  onSubmitAsset,
  onDeleteGarment,
  onRestoreGarment,
  onCategoryCreated,
  onSizeCreated,
  onGarmentsImported,
  showToast,
}: {
  garments: GarmentSummary[];
  categories: GarmentCategory[];
  sizes: string[];
  selectedGarmentId: string | null;
  onSelectGarment: (id: string) => void;
  assets: AssetDetail[];
  assetsLoading: boolean;
  selectedAssetId: string | null;
  onSelectAsset: (id: string | null) => void;
  selectedAsset: AssetDetail | null;
  assetHistory: AssetInspectionHistory[];
  assetHistoryLoading: boolean;
  onCreateGarment: () => void;
  onEditGarment: (g: GarmentSummary) => void;
  onCreateAsset: () => void;
  onUpdateAssetStatus: (assetId: string, status: string) => Promise<void>;
  garmentModalOpen: boolean;
  editingGarment: GarmentDetail | null;
  onCloseGarmentModal: () => void;
  onSubmitGarment: (
    id: string | null,
    payload: Parameters<typeof createGarment>[0],
    imagesToAdd: string[],
    imageIdsToRemove: string[],
  ) => Promise<void>;
  submitting: boolean;
  assetModalOpen: boolean;
  onCloseAssetModal: () => void;
  onSubmitAsset: (payload: Parameters<typeof createAsset>[0]) => Promise<void>;
  onDeleteGarment: (id: string) => void;
  onRestoreGarment: (id: string) => void;
  onCategoryCreated: (cat: GarmentCategory) => void;
  onSizeCreated: (label: string) => void;
  /** Sau khi import Excel thành công: parent tải lại danh mục/assets. */
  onGarmentsImported?: () => void;
  showToast?: (type: "success" | "error", message: string) => void;
}) {
  const [garmentSearch, setGarmentSearch] = useState("");
  const [garmentFilter, setGarmentFilter] = useState<"all" | "active" | "deleted">("all");
  const [assetSearch, setAssetSearch] = useState("");
  const [assetStatusFilter, setAssetStatusFilter] = useState("all");
  const [exportingInventory, setExportingInventory] = useState(false);
  const [importingGarments, setImportingGarments] = useState(false);
  const [downloadingTemplate, setDownloadingTemplate] = useState(false);
  const [importErrors, setImportErrors] = useState<string[]>([]);
  const importFileRef = useRef<HTMLInputElement | null>(null);

  const handleDownloadImportTemplate = async () => {
    setDownloadingTemplate(true);
    try {
      const res = await downloadGarmentImportTemplate();
      if (!res.success) {
        showToast?.("error", res.error ?? "Không thể tải file mẫu import.");
      }
    } catch (err) {
      showToast?.("error", err instanceof Error ? err.message : "Lỗi khi tải file mẫu.");
    } finally {
      setDownloadingTemplate(false);
    }
  };

  const handleImportGarments = async (file: File | undefined) => {
    if (!file) return;
    setImportingGarments(true);
    setImportErrors([]);
    try {
      const res = await importGarmentsExcel(file);
      if (!res.success || !res.data) {
        showToast?.("error", res.message ?? "Không thể import trang phục.");
        return;
      }
      if (res.data.errors.length > 0) {
        setImportErrors(res.data.errors.map((e) => `Dòng ${e.row}: ${e.message}`));
        showToast?.("error", "Import thất bại — xem chi tiết lỗi bên dưới. Chưa có dữ liệu nào được tạo.");
        return;
      }
      showToast?.(
        "success",
        `Đã nhập ${res.data.importedGarments} trang phục, ${res.data.importedSizes} size, ${res.data.importedAssets} asset.`,
      );
      onGarmentsImported?.();
    } catch (err) {
      showToast?.("error", err instanceof Error ? err.message : "Lỗi khi import trang phục.");
    } finally {
      setImportingGarments(false);
      if (importFileRef.current) importFileRef.current.value = "";
    }
  };

  const handleExportInventory = async () => {
    setExportingInventory(true);
    try {
      const res = await downloadAssetsInventoryReport();
      if (!res.success) {
        showToast?.("error", res.error ?? "Không thể xuất file kiểm kê kho.");
      } else {
        showToast?.("success", `Đã tải xuống file kiểm kê kho: ${res.filename}`);
      }
    } catch (err) {
      console.error("Export assets inventory error:", err);
      showToast?.("error", err instanceof Error ? err.message : "Lỗi khi xuất file kiểm kê.");
    } finally {
      setExportingInventory(false);
    }
  };

  const activeCount = useMemo(() => garments.filter((g) => !g.deletedAt).length, [garments]);
  const deletedCount = useMemo(() => garments.filter((g) => Boolean(g.deletedAt)).length, [garments]);

  const filteredGarments = useMemo(() => {
    const q = garmentSearch.trim().toLowerCase();
    return garments.filter((g) => {
      const isDeleted = Boolean(g.deletedAt);
      if (garmentFilter === "active" && isDeleted) return false;
      if (garmentFilter === "deleted" && !isDeleted) return false;

      if (q) {
        return [
          g.name,
          g.categoryName,
          g.sizeLabel,
          ...(g.sizes ?? []).map((s) => s.sizeLabel),
        ].some((v) => v?.toLowerCase().includes(q));
      }
      return true;
    });
  }, [garments, garmentSearch, garmentFilter]);

  const filteredAssets = useMemo(() => {
    const q = assetSearch.trim().toLowerCase();
    return assets.filter((asset) => {
      const byText = q
        ? [
            asset.assetCode,
            asset.garmentName,
            asset.sizeLabel,
            asset.conditionNote,
          ].some((v) => v?.toLowerCase().includes(q))
        : true;
      const byStatus =
        assetStatusFilter === "all" ? true : asset.status === assetStatusFilter;
      return byText && byStatus;
    });
  }, [assets, assetSearch, assetStatusFilter]);

  const selectedGarment =
    garments.find((g) => g.id === selectedGarmentId) ?? null;

  return (
    <div className="space-y-4">
      {/* ── Top Header Toolbar cho Kho Hiện Vật: Nút Xuất Kiểm Kê đặt độc lập ở góc trên bên phải ── */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-ink">Kho Hiện Vật &amp; Trang Phục</h2>
          <p className="text-xs text-stone-500">
            Quản lý tập trung {garments.length} mẫu cổ phục và {assets.length} hiện vật vật lý lưu kho
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleDownloadImportTemplate()}
            disabled={downloadingTemplate}
            className="inline-flex items-center gap-2 rounded-xl border border-sand bg-white px-4 py-2 text-xs font-semibold text-stone-700 shadow-sm transition hover:border-antique hover:text-antique disabled:opacity-50"
            title="Tải file Excel mẫu để nhập trang phục mới vào kho"
          >
            <Download className="h-4 w-4 text-stone-500" />
            <span>{downloadingTemplate ? "Đang tải mẫu..." : "Tải file mẫu import"}</span>
          </button>
          <button
            type="button"
            onClick={() => importFileRef.current?.click()}
            disabled={importingGarments}
            className="inline-flex items-center gap-2 rounded-xl border border-sand bg-white px-4 py-2 text-xs font-semibold text-lotus shadow-sm transition hover:border-lotus hover:bg-lotus/5 disabled:opacity-50"
            title="Import trang phục (kèm size + asset) từ file Excel theo mẫu"
          >
            <Upload className="h-4 w-4" />
            <span>{importingGarments ? "Đang nhập dữ liệu..." : "Nhập dữ liệu (.xlsx)"}</span>
          </button>
          <input
            ref={importFileRef}
            type="file"
            accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              void handleImportGarments(file);
            }}
          />
          <button
            type="button"
            onClick={handleExportInventory}
            disabled={exportingInventory}
            className="inline-flex items-center gap-2 rounded-xl border border-sand bg-white px-4 py-2 text-xs font-semibold text-emerald-800 shadow-sm transition hover:bg-emerald-50 hover:border-emerald-300 disabled:opacity-50"
            title="Xuất file Excel danh mục toàn bộ hiện vật và tỷ lệ khấu hao"
          >
            <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
            <span>{exportingInventory ? "Đang xuất Excel..." : "Xuất Kiểm Kê (.xlsx)"}</span>
          </button>
        </div>
      </div>

      {importErrors.length > 0 ? (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <p className="font-semibold">Import thất bại — chưa có dữ liệu nào được tạo. Lỗi:</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            {importErrors.map((message, index) => (
              <li key={`${message}-${index}`}>{message}</li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="flex h-[calc(100vh-280px)] -mx-4 sm:-mx-6 lg:-mx-8 overflow-hidden border-y border-sand bg-white">
        {/* Left Pane: Garment Catalog Grid */}
      <section className="w-1/2 flex flex-col border-r border-sand bg-warm-ivory">
        <div className="p-4 border-b border-sand bg-surface-container-low sticky top-0 z-10 flex justify-between items-center">
          <div className="flex items-center gap-3">
            <h2 className="text-xl text-ink">
              Danh mục Tuyệt tác
            </h2>
            <span className="text-xs text-stone-500">
              {garments.length} mẫu
            </span>
          </div>
          <button
            type="button"
            onClick={onCreateGarment}
            className="flex items-center gap-1 rounded-lg bg-lotus px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-oxblood"
          >
            <Plus className="h-4 w-4" />
            Thêm trang phục
          </button>
        </div>
        <div className="border-b border-sand bg-white px-4 py-3 space-y-2.5">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-stone-400" />
            <input
              value={garmentSearch}
              onChange={(e) => setGarmentSearch(e.target.value)}
              className="w-full rounded-lg border border-sand bg-mist py-2 pl-10 pr-3 text-sm outline-none focus:border-antique"
              placeholder="Tìm trang phục, danh mục, size..."
            />
          </div>
          <div className="flex items-center gap-1.5 text-xs">
            <button
              type="button"
              onClick={() => setGarmentFilter("all")}
              className={`rounded-lg px-2.5 py-1 font-medium transition ${
                garmentFilter === "all"
                  ? "bg-stone-800 text-white font-semibold"
                  : "bg-stone-100 text-stone-600 hover:bg-stone-200"
              }`}
            >
              Tất cả ({garments.length})
            </button>
            <button
              type="button"
              onClick={() => setGarmentFilter("active")}
              className={`rounded-lg px-2.5 py-1 font-medium transition ${
                garmentFilter === "active"
                  ? "bg-lotus text-white font-semibold"
                  : "bg-stone-100 text-stone-600 hover:bg-stone-200"
              }`}
            >
              Đang hoạt động ({activeCount})
            </button>
            <button
              type="button"
              onClick={() => setGarmentFilter("deleted")}
              className={`rounded-lg px-2.5 py-1 font-medium transition flex items-center gap-1 ${
                garmentFilter === "deleted"
                  ? "bg-amber-600 text-white font-semibold"
                  : "bg-amber-50 border border-amber-200 text-amber-800 hover:bg-amber-100"
              }`}
            >
              <EyeOff className="h-3 w-3" />
              <span>Đã xóa mềm ({deletedCount})</span>
            </button>
          </div>
        </div>
        <div className="flex-1 overflow-y-auto p-4">
          {filteredGarments.length === 0 ? (
            <div className="py-20 text-center text-stone-400">
              Chưa có trang phục.
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-4">
              {filteredGarments.map((g) => {
                const isSelected = g.id === selectedGarmentId;
                const isDeleted = Boolean(g.deletedAt);
                return (
                  <div
                    key={g.id}
                    className={`group rounded-lg border overflow-hidden text-left transition relative ${
                      isDeleted
                        ? "opacity-75 grayscale-[0.35] border-dashed border-amber-300 bg-amber-50/20"
                        : isSelected
                        ? "border-lotus ring-2 ring-lotus/20"
                        : "border-outline-variant hover:shadow-md"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectGarment(g.id)}
                      className="w-full text-left"
                    >
                      <div className="aspect-[3/4] relative overflow-hidden bg-lotus/5">
                        {g.images && g.images.length > 0 ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={g.images[0].imageUrl}
                            alt={g.name}
                            className="h-full w-full object-cover transition duration-500 group-hover:scale-105"
                          />
                        ) : (
                          <div className="flex h-full items-center justify-center bg-surface-container-highest">
                            <Shirt className="h-12 w-12 text-antique/30" />
                          </div>
                        )}
                        {isDeleted ? (
                          <div className="absolute top-2 left-2 rounded bg-amber-700/90 px-2 py-0.5 text-[10px] font-bold text-white backdrop-blur-sm flex items-center gap-1 shadow-2xs">
                            <EyeOff className="h-3 w-3" />
                            <span>Đã xóa mềm (Ẩn)</span>
                          </div>
                        ) : (
                          <div className="absolute top-2 left-2 rounded bg-white/90 px-2 py-0.5 text-[10px] font-semibold text-ink backdrop-blur-sm">
                            {g.categoryName ?? "Trang phục"}
                          </div>
                        )}
                      </div>
                      <div className="p-3">
                        <h3 className="text-base text-ink line-clamp-1">
                          {g.name}
                        </h3>
                        <div className="mt-1 text-xs text-stone-500">
                          Size:{" "}
                          {g.sizes && g.sizes.length > 0
                            ? g.sizes
                                .map((s) => s.sizeLabel)
                                .filter(Boolean)
                                .join(", ") || "—"
                            : (g.sizeLabel ?? "—")}{" "}
                          • Màu: {g.color ?? "—"}
                        </div>
                        <div className="mt-2 flex justify-between items-center border-t border-surface-variant pt-2 text-xs">
                          <span className="font-semibold text-lotus">
                            {(() => {
                              const prices = (g.sizes ?? [])
                                .map((s) => s.dailyPrice)
                                .filter((p) => p > 0);
                              if (prices.length > 1) {
                                const minP = Math.min(...prices);
                                const maxP = Math.max(...prices);
                                if (minP !== maxP) {
                                  return `${formatVND(minP)} – ${formatVND(maxP)}/ngày`;
                                }
                              }
                              return `${formatVND(g.dailyPrice)}/ngày`;
                            })()}
                          </span>
                          <span className="text-stone-500">
                            Cọc {formatVND(g.depositAmount)}
                          </span>
                        </div>
                      </div>
                    </button>
                    <div className="absolute top-2 right-2 flex items-center gap-1">
                      {isDeleted ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onRestoreGarment(g.id);
                          }}
                          className="rounded-md bg-emerald-600 px-2 py-1 text-white text-xs font-semibold shadow-xs hover:bg-emerald-700 transition flex items-center gap-1"
                          title="Khôi phục lại trang phục kinh doanh"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          <span>Khôi phục</span>
                        </button>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => onEditGarment(g)}
                            className="rounded-md bg-white/90 backdrop-blur-sm p-1.5 text-stone-500 hover:text-lotus transition"
                            aria-label="Chỉnh sửa"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteGarment(g.id)}
                            className="rounded-md bg-white/90 backdrop-blur-sm p-1.5 text-stone-500 hover:text-red-500 transition"
                            aria-label="Xoá"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* Right Pane: Asset Inventory Table + Detail Drawer */}
      <section className="w-1/2 flex flex-col bg-surface">
        <div className="p-4 border-b border-sand bg-surface-container-low sticky top-0 z-10 flex justify-between items-center">
          <div className="flex items-center gap-3">
            <h2 className="text-xl text-ink">Quản lý Hiện vật</h2>
            <span className="text-xs text-stone-500">
              {assets.length} tài sản
            </span>
          </div>
          <div>
            {selectedGarmentId && (
              <button
                type="button"
                onClick={onCreateAsset}
                className="flex items-center gap-1 rounded-lg bg-lotus px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-oxblood"
              >
                <Plus className="h-4 w-4" />
                Thêm tài sản
              </button>
            )}
          </div>
        </div>
        <div className="border-b border-sand bg-white px-4 py-3">
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-stone-400" />
              <input
                value={assetSearch}
                onChange={(e) => setAssetSearch(e.target.value)}
                className="w-full rounded-lg border border-sand bg-mist py-2 pl-10 pr-3 text-sm outline-none focus:border-antique"
                placeholder="Tìm mã tài sản..."
              />
            </div>
            <select
              value={assetStatusFilter}
              onChange={(e) => setAssetStatusFilter(e.target.value)}
              className="rounded-lg border border-sand bg-white px-3 py-2 text-sm outline-none focus:border-antique"
              aria-label="Lọc trạng thái tài sản"
            >
              <option value="all">Tất cả</option>
              {Object.entries(ASSET_STATUS_META).map(([key, meta]) => (
                <option key={key} value={key}>
                  {meta.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {assetsLoading ? (
          <div className="flex-1 flex items-center justify-center text-sm text-stone-400">
            Đang tải...
          </div>
        ) : filteredAssets.length === 0 ? (
          <div className="flex-1 flex items-center justify-center text-sm text-stone-400">
            {selectedGarmentId
              ? "Chưa có tài sản cho mẫu này."
              : "Chọn một mẫu trang phục."}
          </div>
        ) : (
          <div className="flex-1 flex overflow-hidden">
            {/* Asset table */}
            <div className="flex-1 overflow-auto">
              <table className="w-full text-left border-collapse">
                <thead className="bg-surface-container-highest border-b border-outline-variant sticky top-0">
                  <tr>
                    <th className="font-label-sm text-label-sm text-on-surface-variant py-3 px-4 font-semibold uppercase tracking-wider">
                      Mã hiện vật
                    </th>
                    <th className="font-label-sm text-label-sm text-on-surface-variant py-3 px-4 font-semibold uppercase tracking-wider">
                      Size
                    </th>
                    <th className="font-label-sm text-label-sm text-on-surface-variant py-3 px-4 font-semibold uppercase tracking-wider">
                      Trạng thái
                    </th>
                    <th className="font-label-sm text-label-sm text-on-surface-variant py-3 px-4 font-semibold uppercase tracking-wider">
                      Tình trạng
                    </th>
                  </tr>
                </thead>
                <tbody className="font-body-sm text-body-sm">
                  {filteredAssets.map((a) => {
                    const sm = ASSET_STATUS_META[a.status] ?? {
                      label: a.status,
                      color: "bg-stone-100 text-stone-600",
                    };
                    const isSelected = a.id === selectedAssetId;
                    return (
                      <tr
                        key={a.id}
                        onClick={() => onSelectAsset(isSelected ? null : a.id)}
                        className={`border-b border-outline-variant cursor-pointer transition-colors ${
                          isSelected
                            ? "bg-surface-container hover:bg-surface-container-high"
                            : "hover:bg-surface-container-high"
                        }`}
                      >
                        <td
                          className={`py-4 px-4 font-label-md text-label-md text-on-surface border-l-4 ${isSelected ? "border-primary" : "border-transparent"}`}
                        >
                          {a.assetCode}
                        </td>
                        <td className="py-4 px-4">
                          <span className="inline-flex items-center rounded-md border border-sand bg-stone-50 px-2 py-0.5 text-xs font-semibold text-ink">
                            {a.sizeLabel ?? "—"}
                          </span>
                        </td>
                        <td className="py-4 px-4">
                          <span
                            className={`inline-flex items-center px-2 py-1 rounded-full text-xs font-semibold ${sm.color}`}
                          >
                            {sm.label}
                          </span>
                        </td>
                        <td className="py-4 px-4 text-on-surface-variant">
                          {a.conditionNote ??
                            (a.status === "available" ? "Tốt" : "—")}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Side Detail Drawer */}
            {selectedAsset && (
              <aside className="w-80 bg-surface-container-low border-l border-outline-variant flex flex-col flex-shrink-0 shadow-[-4px_0_15px_-3px_rgba(74,4,4,0.05)] z-20">
                <div className="p-4 border-b border-outline-variant flex justify-between items-center bg-warm-ivory">
                  <h3 className="text-lg text-ink">
                    {selectedAsset.assetCode}
                  </h3>
                  <button
                    type="button"
                    onClick={() => onSelectAsset(null)}
                    className="text-stone-500 hover:text-lotus"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>
                <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-5">
                  {/* Garment preview */}
                  <div className="overflow-hidden rounded border border-outline-variant bg-lotus/5">
                    <div className="aspect-square">
                      {selectedGarment?.images &&
                      selectedGarment.images.length > 0 ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={selectedGarment.images[0].imageUrl}
                          alt={selectedGarment.name}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full items-center justify-center bg-surface-container-highest">
                          <Shirt className="h-12 w-12 text-antique/30" />
                        </div>
                      )}
                    </div>
                    <div className="border-t border-outline-variant bg-white px-3 py-2 text-xs text-stone-500">
                      {selectedGarment?.name ?? selectedAsset.garmentName}
                    </div>
                  </div>

                  {/* Status with update control */}
                  <div>
                    <label className="font-label-sm text-label-sm text-on-surface-variant uppercase mb-1 block">
                      Cập nhật trạng thái
                    </label>
                    <select
                      value={selectedAsset.status}
                      onChange={(e) =>
                        onUpdateAssetStatus(selectedAsset.id, e.target.value)
                      }
                      className="w-full rounded-lg border border-sand bg-white px-3 py-2 text-sm outline-none focus:border-antique"
                    >
                      {[
                        selectedAsset.status,
                        ...(selectedAsset.status === "available"
                          ? ["reserved", "retired"]
                          : []),
                        ...(selectedAsset.status === "reserved"
                          ? ["rented", "available"]
                          : []),
                        ...(selectedAsset.status === "rented"
                          ? ["inspection_pending"]
                          : []),
                        ...(selectedAsset.status === "inspection_pending"
                          ? ["damaged", "laundry", "cleaned", "maintenance"]
                          : []),
                        ...(selectedAsset.status === "laundry"
                          ? ["cleaned", "damaged"]
                          : []),
                        ...(selectedAsset.status === "maintenance"
                          ? ["damaged", "cleaned"]
                          : []),
                        ...(selectedAsset.status === "cleaned"
                          ? ["available", "retired"]
                          : []),
                        ...(selectedAsset.status === "damaged"
                          ? ["maintenance", "retired"]
                          : []),
                      ]
                        .filter((key, index, all) => all.indexOf(key) === index)
                        .map((key) => (
                          <option key={key} value={key}>
                            {ASSET_STATUS_META[key]?.label ?? key}
                          </option>
                        ))}
                    </select>
                  </div>

                  {/* Info */}
                  <div className="space-y-2 text-sm">
                    <div className="flex justify-between">
                      <span className="text-stone-500">Trang phục</span>
                      <span className="font-medium text-ink">
                        {selectedAsset.garmentName}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-stone-500">Size</span>
                      <span className="font-medium text-ink">
                        {selectedAsset.sizeLabel ?? "—"}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-stone-500">Giá thuê</span>
                      <span className="font-medium text-lotus">
                        {formatVND(selectedAsset.dailyPrice)}/ngày
                      </span>
                    </div>
                    {selectedAsset.conditionNote && (
                      <div className="flex justify-between">
                        <span className="text-stone-500">Ghi chú</span>
                        <span className="font-medium text-ink text-right max-w-[180px]">
                          {selectedAsset.conditionNote}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Condition History */}
                  <div>
                    <h4 className="font-label-md text-label-md text-on-surface border-b border-outline-variant pb-2 mb-3">
                      Lịch sử kiểm tra
                    </h4>
                    {assetHistoryLoading ? (
                      <p className="text-xs text-stone-400">Đang tải...</p>
                    ) : assetHistory.length === 0 ? (
                      <p className="text-xs text-stone-400">
                        Chưa có lịch kiểm tra.
                      </p>
                    ) : (
                      <div className="relative pl-5 border-l border-outline-variant ml-2 space-y-4">
                        {assetHistory.slice(0, 5).map((h) => (
                          <div key={h.id} className="relative">
                            <div
                              className={`absolute -left-[23px] top-1 w-2.5 h-2.5 rounded-full border-2 border-surface-container-low ${
                                h.status === "completed"
                                  ? "bg-antique-gold"
                                  : "bg-outline"
                              }`}
                            />
                            <div className="font-label-sm text-label-sm text-on-surface-variant mb-1">
                              {h.createdAt.slice(0, 10)} —{" "}
                              {h.status === "completed"
                                ? "Đã kiểm tra"
                                : h.status}
                            </div>
                            <div className="font-body-sm text-body-sm text-on-surface bg-surface p-2 rounded border border-surface-variant">
                              {h.findings.length > 0
                                ? (() => {
                                    const total = h.findings.reduce(
                                      (sum, f) => sum + f.penaltyAmount,
                                      0,
                                    );
                                    return `${h.findings.length} ghi nhận${total > 0 ? ` · Phạt ${formatVND(total)}` : ""}`;
                                  })()
                                : "Không có ghi nhận"}
                              {h.inspectorName && (
                                <span className="block text-xs text-stone-400 mt-1">
                                  Bởi: {h.inspectorName}
                                </span>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </aside>
            )}
          </div>
        )}
        {selectedGarmentId && (
          <GarmentAccessoriesSection garmentId={selectedGarmentId} />
        )}
      </section>

      {/* Garment Create/Edit Modal */}
      {garmentModalOpen && (
        <GarmentFormModal
          garment={editingGarment}
          categories={categories}
          sizes={sizes}
          submitting={submitting}
          onClose={onCloseGarmentModal}
          onSubmit={(payload, imagesToAdd, imageIdsToRemove) =>
            onSubmitGarment(
              editingGarment?.id ?? null,
              payload,
              imagesToAdd,
              imageIdsToRemove,
            )
          }
          onCategoryCreated={onCategoryCreated}
          onSizeCreated={onSizeCreated}
        />
      )}

      {/* Asset Create Modal */}
      {assetModalOpen && selectedGarmentId && selectedGarment && (
        <AssetFormModal
          garmentName={selectedGarment.name}
          garmentId={selectedGarmentId}
          submitting={submitting}
          onClose={onCloseAssetModal}
          onSubmit={onSubmitAsset}
        />
      )}
    </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// Modal: Garment Create/Edit
// ═══════════════════════════════════════════════════════════════════════════════

function GarmentFormModal({
  garment,
  categories,
  sizes,
  submitting,
  onClose,
  onSubmit,
  onCategoryCreated,
  onSizeCreated,
}: {
  garment: GarmentDetail | null;
  categories: GarmentCategory[];
  sizes: string[];
  submitting: boolean;
  onClose: () => void;
  onSubmit: (
    payload: Parameters<typeof createGarment>[0],
    imagesToAdd: string[],
    imageIdsToRemove: string[],
  ) => void;
  onCategoryCreated: (cat: GarmentCategory) => void;
  onSizeCreated: (label: string) => void;
}) {
  type SizeRowDraft = {
    key: string;
    id?: string;
    sizeLabel: string;
    dailyPrice: string;
    depositAmount: string;
    measurements: {
      shoulderCm: string;
      bustCm: string;
      waistCm: string;
      hipCm: string;
      lengthCm: string;
      sleeveLengthCm: string;
    };
  };

  const toMeasurementDraft = (m?: GarmentMeasurements | null) => ({
    shoulderCm: m?.shoulderCm != null ? String(m.shoulderCm) : "",
    bustCm: m?.bustCm != null ? String(m.bustCm) : "",
    waistCm: m?.waistCm != null ? String(m.waistCm) : "",
    hipCm: m?.hipCm != null ? String(m.hipCm) : "",
    lengthCm: m?.lengthCm != null ? String(m.lengthCm) : "",
    sleeveLengthCm: m?.sleeveLengthCm != null ? String(m.sleeveLengthCm) : "",
  });

  const makeEmptySizeRow = (idx: number): SizeRowDraft => ({
    key: `new-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
    sizeLabel: "",
    dailyPrice: "",
    depositAmount: "",
    measurements: toMeasurementDraft(null),
  });

  const [sizeRows, setSizeRows] = useState<SizeRowDraft[]>(() => {
    if (garment?.sizes && garment.sizes.length > 0) {
      return garment.sizes.map((s, idx) => ({
        key: s.id || `existing-${idx}`,
        id: s.id,
        sizeLabel: s.sizeLabel ?? "",
        dailyPrice: s.dailyPrice ? s.dailyPrice.toLocaleString("vi-VN") : "",
        depositAmount: s.depositAmount ? s.depositAmount.toLocaleString("vi-VN") : "",
        measurements: toMeasurementDraft(s.measurements),
      }));
    }
    if (garment) {
      return [{
        key: garment.sizeId || "existing-0",
        id: garment.sizeId ?? undefined,
        sizeLabel: garment.sizeLabel ?? "",
        dailyPrice: garment.dailyPrice ? garment.dailyPrice.toLocaleString("vi-VN") : "",
        depositAmount: garment.depositAmount ? garment.depositAmount.toLocaleString("vi-VN") : "",
        measurements: toMeasurementDraft(garment.measurements),
      }];
    }
    return [makeEmptySizeRow(0)];
  });

  const [name, setName] = useState(garment?.name ?? "");
  const [categoryId, setCategoryId] = useState(garment?.categoryId ?? "");
  const [description, setDescription] = useState(garment?.description ?? "");
  const STANDARD_COLORS = [
    "Đỏ",
    "Trắng",
    "Đen",
    "Vàng",
    "Xanh dương",
    "Xanh ngọc",
    "Xanh lá",
    "Hồng",
    "Tím",
    "Cam",
    "Nâu",
    "Xám",
    "Nhiều màu",
    "Họa tiết",
  ];
  const CUSTOM_COLOR_VALUE = "__custom";
  const initialIsCustom =
    !!garment?.color && !STANDARD_COLORS.includes(garment.color);
  const [colorSelect, setColorSelect] = useState(
    !garment?.color ? "" : initialIsCustom ? CUSTOM_COLOR_VALUE : garment.color,
  );
  const [customColor, setCustomColor] = useState(
    initialIsCustom ? (garment?.color ?? "") : "",
  );
  const [material, setMaterial] = useState(
    (garment?.material ?? []).join(", "),
  );
  const [occasion, setOccasion] = useState<string[]>(garment?.occasion ?? []);
  const [occasionOptions, setOccasionOptions] = useState<string[]>([]);
  const [careInstructions, setCareInstructions] = useState(
    (garment?.careInstructions ?? []).join("\n"),
  );
  const [usageConditions, setUsageConditions] = useState(
    (garment?.usageConditions ?? []).join("\n"),
  );

  useEffect(() => {
    getCanonicalOccasions().then((res) => {
      if (res.success && res.data) setOccasionOptions(res.data);
    });
  }, []);

  function toggleOccasion(value: string) {
    setOccasion((prev) =>
      prev.includes(value) ? prev.filter((o) => o !== value) : [...prev, value],
    );
  }

  // Inline add state
  const [addingCategory, setAddingCategory] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState("");
  const [savingCategory, setSavingCategory] = useState(false);
  const [addingSize, setAddingSize] = useState(false);
  const [newSizeLabel, setNewSizeLabel] = useState("");
  const [savingSize, setSavingSize] = useState(false);

  async function handleAddCategory() {
    const name = newCategoryName.trim();
    if (!name) return;
    setSavingCategory(true);
    const res = await createGarmentCategory(name);
    setSavingCategory(false);
    if (res.success && res.data) {
      onCategoryCreated(res.data);
      setCategoryId(res.data.id);
      setNewCategoryName("");
      setAddingCategory(false);
    } else {
      alert(res.message ?? "Không thể tạo danh mục.");
    }
  }

  async function handleAddSize() {
    const label = newSizeLabel.trim();
    if (!label) return;
    setSavingSize(true);
    const res = await createGarmentSize(label);
    setSavingSize(false);
    if (res.success && res.data) {
      onSizeCreated(res.data.sizeLabel);
      setSizeRows((prev) => {
        const emptyIdx = prev.findIndex((r) => !r.sizeLabel.trim());
        if (emptyIdx >= 0) {
          return prev.map((r, i) =>
            i === emptyIdx ? { ...r, sizeLabel: res.data!.sizeLabel } : r,
          );
        }
        return [
          ...prev,
          { ...makeEmptySizeRow(prev.length), sizeLabel: res.data!.sizeLabel },
        ];
      });
      setNewSizeLabel("");
      setAddingSize(false);
    } else {
      alert(res.message ?? "Không thể thêm size.");
    }
  }
  const [existingImages, setExistingImages] = useState(garment?.images ?? []);
  const [pendingImages, setPendingImages] = useState<string[]>([]);
  const [removedImageIds, setRemovedImageIds] = useState<string[]>([]);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  async function handleClose() {
    for (const url of pendingImages) {
      await deleteUploadedFile(url, "products").catch(() => false);
    }
    onClose();
  }

  function handleRemovePendingImage(index: number) {
    const urlToRemove = pendingImages[index];
    setPendingImages((prev) => prev.filter((_, idx) => idx !== index));
    deleteUploadedFile(urlToRemove, "products").catch(() => false);
  }

  function handleSizeCurrencyChange(
    rowKey: string,
    field: "dailyPrice" | "depositAmount",
    raw: string,
  ) {
    const numeric = raw.replace(/\D/g, "");
    const formatted = numeric ? Number(numeric).toLocaleString("vi-VN") : "";
    setSizeRows((prev) =>
      prev.map((r) => (r.key === rowKey ? { ...r, [field]: formatted } : r)),
    );
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();

    const splitList = (v: string) =>
      v
        .split(/[,;\n]+/)
        .map((s) => s.trim())
        .filter(Boolean);
    const parseMeasure = (v: string) => {
      const t = v.trim().replace(",", ".");
      if (!t) return undefined;
      const n = Number(t);
      return Number.isFinite(n) && n > 0 ? n : undefined;
    };

    const newErrors: Record<string, string> = {};
    if (!name.trim()) newErrors.name = "Vui lòng nhập tên trang phục.";
    if (!categoryId) newErrors.categoryId = "Vui lòng chọn danh mục.";

    const effectiveColor =
      colorSelect === CUSTOM_COLOR_VALUE
        ? customColor.trim()
        : colorSelect.trim();
    if (!effectiveColor) newErrors.color = "Vui lòng nhập màu sắc.";

    if (sizeRows.length === 0) {
      newErrors.sizes = "Vui lòng thêm ít nhất một size.";
    } else {
      const seenLabels = new Set<string>();
      sizeRows.forEach((row, idx) => {
        const label = row.sizeLabel.trim();
        if (!label) {
          newErrors[`size_${idx}_label`] = "Vui lòng chọn size.";
        } else {
          const lk = label.toLowerCase();
          if (seenLabels.has(lk)) {
            newErrors[`size_${idx}_label`] = `Size "${label}" bị trùng.`;
          }
          seenLabels.add(lk);
        }
        const price = Number(row.dailyPrice.replace(/\D/g, ""));
        const dep = Number(row.depositAmount.replace(/\D/g, ""));
        if (!price || price <= 0) {
          newErrors[`size_${idx}_price`] = "Giá thuê phải > 0.";
        }
        if (!dep || dep <= 0) {
          newErrors[`size_${idx}_deposit`] = "Tiền cọc phải > 0.";
        }
      });
    }

    if (!description.trim()) newErrors.description = "Vui lòng nhập mô tả.";
    if (existingImages.length + pendingImages.length === 0) {
      newErrors.images = "Vui lòng thêm ít nhất 1 ảnh.";
    }

    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      return;
    }

    setErrors({});
    const mappedSizes = sizeRows.map((row) => ({
      ...(row.id ? { id: row.id } : {}),
      sizeLabel: row.sizeLabel.trim(),
      dailyPrice: Number(row.dailyPrice.replace(/\D/g, "")),
      depositAmount: Number(row.depositAmount.replace(/\D/g, "")),
      measurements: {
        shoulderCm: parseMeasure(row.measurements.shoulderCm),
        bustCm: parseMeasure(row.measurements.bustCm),
        waistCm: parseMeasure(row.measurements.waistCm),
        hipCm: parseMeasure(row.measurements.hipCm),
        lengthCm: parseMeasure(row.measurements.lengthCm),
        sleeveLengthCm: parseMeasure(row.measurements.sleeveLengthCm),
      },
    }));

    onSubmit(
      {
        name,
        categoryId: categoryId || undefined,
        description: description || undefined,
        sizeLabel: mappedSizes[0]?.sizeLabel,
        dailyPrice: mappedSizes[0]?.dailyPrice,
        depositAmount: mappedSizes[0]?.depositAmount,
        measurements: mappedSizes[0]?.measurements,
        sizes: mappedSizes,
        color: effectiveColor || undefined,
        material: splitList(material),
        occasion,
        careInstructions: splitList(careInstructions),
        usageConditions: splitList(usageConditions),
      },
      pendingImages,
      removedImageIds,
    );
  }

  function handleRemoveExistingImage(imageId: string) {
    setExistingImages((prev) => prev.filter((img) => img.id !== imageId));
    setRemovedImageIds((prev) =>
      prev.includes(imageId) ? prev : [...prev, imageId],
    );
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;
    setUploadingImage(true);
    try {
      for (const file of files) {
        const url = await uploadFile(file, "catalog");
        if (url) {
          setPendingImages((prev) => [...prev, url]);
        }
      }
    } catch (err: any) {
      alert("Lỗi upload: " + err.message);
    } finally {
      e.target.value = "";
      setUploadingImage(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 backdrop-blur-sm p-4">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-lg border border-sand bg-white p-6 shadow-2xl"
      >
        <div className="mb-6 flex items-center justify-between">
          <h3 className="text-2xl text-ink">
            {garment ? "Sửa trang phục" : "Thêm trang phục mới"}
          </h3>
          <button
            type="button"
            onClick={handleClose}
            className="text-stone-500 hover:text-lotus"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-stone-500">
              Tên trang phục *
            </label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              className={`w-full rounded-lg border ${errors.name ? "border-red-500" : "border-sand"} px-3 py-2 text-sm outline-none focus:border-antique`}
              placeholder="Vd: Nhật Bình Hoàng Phái"
            />
            {errors.name && (
              <p className="mt-1 text-xs text-red-500">{errors.name}</p>
            )}
          </div>
          <div>
            <div className="mb-1 flex items-center justify-between">
              <label className="text-xs font-semibold uppercase tracking-wider text-stone-500">
                Danh mục *
              </label>
              {!addingCategory && (
                <button
                  type="button"
                  onClick={() => setAddingCategory(true)}
                  className="flex items-center gap-0.5 text-xs font-semibold text-lotus hover:text-oxblood"
                >
                  <Plus className="h-3.5 w-3.5" /> Thêm mới
                </button>
              )}
            </div>
            {addingCategory ? (
              <div className="flex gap-2">
                <input
                  autoFocus
                  value={newCategoryName}
                  onChange={(e) => setNewCategoryName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleAddCategory();
                    }
                    if (e.key === "Escape") {
                      setAddingCategory(false);
                      setNewCategoryName("");
                    }
                  }}
                  className="flex-1 rounded-lg border border-antique px-3 py-2 text-sm outline-none focus:border-lotus"
                  placeholder="Tên danh mục mới"
                />
                <button
                  type="button"
                  onClick={handleAddCategory}
                  disabled={savingCategory || !newCategoryName.trim()}
                  className="rounded-lg bg-lotus px-3 py-2 text-xs font-semibold text-white disabled:opacity-50 hover:bg-oxblood"
                >
                  {savingCategory ? "..." : "Lưu"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAddingCategory(false);
                    setNewCategoryName("");
                  }}
                  className="rounded-lg border border-sand px-3 py-2 text-xs text-stone-500 hover:bg-stone-50"
                >
                  Huỷ
                </button>
              </div>
            ) : (
              <select
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                className={`w-full rounded-lg border ${errors.categoryId ? "border-red-500" : "border-sand"} bg-white px-3 py-2 text-sm outline-none focus:border-antique`}
              >
                <option value="">— Chọn danh mục —</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            )}
            {errors.categoryId ? (
              <p className="mt-1 text-xs text-red-500">{errors.categoryId}</p>
            ) : (
              <p className="mt-1 text-xs text-stone-400">
                Danh mục dùng để phân loại trang phục.
              </p>
            )}
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-stone-500">
              Màu *
            </label>
            <select
              value={colorSelect}
              onChange={(e) => setColorSelect(e.target.value)}
              className={`w-full rounded-lg border ${errors.color ? "border-red-500" : "border-sand"} bg-white px-3 py-2 text-sm outline-none focus:border-antique`}
            >
              <option value="">— Chọn màu —</option>
              {STANDARD_COLORS.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
              <option value={CUSTOM_COLOR_VALUE}>
                Màu khác (nhập tay)...
              </option>
            </select>
            {colorSelect === CUSTOM_COLOR_VALUE && (
              <input
                value={customColor}
                onChange={(e) => setCustomColor(e.target.value)}
                className={`mt-2 w-full rounded-lg border ${errors.color ? "border-red-500" : "border-sand"} px-3 py-2 text-sm outline-none focus:border-antique`}
                placeholder="Vd: Tím lavender, Xanh rêu..."
              />
            )}
            {errors.color && (
              <p className="mt-1 text-xs text-red-500">{errors.color}</p>
            )}
          </div>

          <div className="space-y-3 rounded-lg border border-sand bg-stone-50/50 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-stone-500">
                  Biến thể Size & Giá thuê *
                </label>
                <p className="text-[11px] text-stone-400">
                  Một mẫu trang phục có thể có nhiều size (M, L, XL...) với giá và số đo riêng.
                </p>
              </div>
              <div className="flex items-center gap-2">
                {!addingSize && (
                  <button
                    type="button"
                    onClick={() => setAddingSize(true)}
                    className="flex items-center gap-0.5 text-xs font-semibold text-stone-600 hover:text-lotus"
                  >
                    <Plus className="h-3.5 w-3.5" /> Tạo nhãn size mới
                  </button>
                )}
                <button
                  type="button"
                  onClick={() =>
                    setSizeRows((prev) => [...prev, makeEmptySizeRow(prev.length)])
                  }
                  className="flex items-center gap-1 rounded-lg bg-lotus px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-oxblood transition"
                >
                  <Plus className="h-3.5 w-3.5" /> Thêm size
                </button>
              </div>
            </div>

            {addingSize && (
              <div className="flex items-center gap-2 rounded-lg border border-antique/40 bg-white p-2">
                <input
                  autoFocus
                  value={newSizeLabel}
                  onChange={(e) => setNewSizeLabel(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleAddSize();
                    }
                    if (e.key === "Escape") {
                      setAddingSize(false);
                      setNewSizeLabel("");
                    }
                  }}
                  className="flex-1 rounded-lg border border-sand px-3 py-1.5 text-sm outline-none focus:border-lotus"
                  placeholder="VD: XS, 3XL, 90cm"
                />
                <button
                  type="button"
                  onClick={handleAddSize}
                  disabled={savingSize || !newSizeLabel.trim()}
                  className="rounded-lg bg-lotus px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50 hover:bg-oxblood"
                >
                  {savingSize ? "..." : "Lưu"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAddingSize(false);
                    setNewSizeLabel("");
                  }}
                  className="rounded-lg border border-sand px-3 py-1.5 text-xs font-semibold text-stone-500 hover:bg-stone-50"
                >
                  Huỷ
                </button>
              </div>
            )}

            {errors.sizes && (
              <p className="text-xs text-red-500">{errors.sizes}</p>
            )}

            <div className="space-y-3">
              {sizeRows.map((row, idx) => {
                const allSizeOptions = [
                  ...new Set(
                    [...sizes, ...sizeRows.map((r) => r.sizeLabel)].filter(Boolean),
                  ),
                ];
                return (
                  <div
                    key={row.key}
                    className="rounded-lg border border-sand bg-white p-3 space-y-3"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-ink">
                        Size #{idx + 1}
                      </span>
                      {sizeRows.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setSizeRows((prev) =>
                              prev.filter((r) => r.key !== row.key),
                            )
                          }
                          className="text-xs font-semibold text-red-600 hover:text-red-700"
                        >
                          Xoá size này
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-3 gap-2.5">
                      <div>
                        <label className="mb-1 block text-[11px] font-medium text-stone-500">
                          Size *
                        </label>
                        <select
                          value={row.sizeLabel}
                          onChange={(e) =>
                            setSizeRows((prev) =>
                              prev.map((r) =>
                                r.key === row.key
                                  ? { ...r, sizeLabel: e.target.value }
                                  : r,
                              ),
                            )
                          }
                          className={`w-full rounded-lg border ${errors[`size_${idx}_label`] ? "border-red-500" : "border-sand"} bg-white px-2.5 py-2 text-sm outline-none focus:border-antique`}
                        >
                          <option value="">— Chọn —</option>
                          {allSizeOptions.map((s) => (
                            <option key={s} value={s}>
                              {s}
                            </option>
                          ))}
                        </select>
                        {errors[`size_${idx}_label`] && (
                          <p className="mt-1 text-[11px] text-red-500">
                            {errors[`size_${idx}_label`]}
                          </p>
                        )}
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] font-medium text-stone-500">
                          Giá thuê/ngày *
                        </label>
                        <input
                          value={row.dailyPrice}
                          onChange={(e) =>
                            handleSizeCurrencyChange(
                              row.key,
                              "dailyPrice",
                              e.target.value,
                            )
                          }
                          type="text"
                          className={`w-full rounded-lg border ${errors[`size_${idx}_price`] ? "border-red-500" : "border-sand"} px-2.5 py-2 text-sm outline-none focus:border-antique`}
                          placeholder="350.000"
                        />
                        {errors[`size_${idx}_price`] && (
                          <p className="mt-1 text-[11px] text-red-500">
                            {errors[`size_${idx}_price`]}
                          </p>
                        )}
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] font-medium text-stone-500">
                          Tiền cọc *
                        </label>
                        <input
                          value={row.depositAmount}
                          onChange={(e) =>
                            handleSizeCurrencyChange(
                              row.key,
                              "depositAmount",
                              e.target.value,
                            )
                          }
                          type="text"
                          className={`w-full rounded-lg border ${errors[`size_${idx}_deposit`] ? "border-red-500" : "border-sand"} px-2.5 py-2 text-sm outline-none focus:border-antique`}
                          placeholder="1.000.000"
                        />
                        {errors[`size_${idx}_deposit`] && (
                          <p className="mt-1 text-[11px] text-red-500">
                            {errors[`size_${idx}_deposit`]}
                          </p>
                        )}
                      </div>
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-stone-500">
                        Số đo áo (cm) — tuỳ chọn
                      </label>
                      <div className="grid grid-cols-6 gap-2">
                        {(
                          [
                            ["shoulderCm", "Vai"],
                            ["bustCm", "Ngực"],
                            ["waistCm", "Eo"],
                            ["hipCm", "Hông"],
                            ["lengthCm", "Dài áo"],
                            ["sleeveLengthCm", "Dài tay"],
                          ] as const
                        ).map(([mKey, mLabel]) => (
                          <div key={mKey}>
                            <label className="mb-0.5 block text-[10px] text-stone-400">
                              {mLabel}
                            </label>
                            <input
                              value={row.measurements[mKey]}
                              onChange={(e) =>
                                setSizeRows((prev) =>
                                  prev.map((r) =>
                                    r.key === row.key
                                      ? {
                                          ...r,
                                          measurements: {
                                            ...r.measurements,
                                            [mKey]: e.target.value,
                                          },
                                        }
                                      : r,
                                  ),
                                )
                              }
                              type="number"
                              min={0}
                              step="0.5"
                              className="w-full rounded-lg border border-sand px-2 py-1.5 text-xs outline-none focus:border-antique"
                              placeholder="—"
                            />
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-stone-500">
              Mô tả *
            </label>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={3}
              className={`w-full rounded-lg border ${errors.description ? "border-red-500" : "border-sand"} px-3 py-2 text-sm outline-none focus:border-antique`}
              placeholder="Mô tả trang phục..."
            />
            {errors.description && (
              <p className="mt-1 text-xs text-red-500">{errors.description}</p>
            )}
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-stone-500">
              Chất liệu
            </label>
            <input
              value={material}
              onChange={(e) => setMaterial(e.target.value)}
              className="w-full rounded-lg border border-sand px-3 py-2 text-sm outline-none focus:border-antique"
              placeholder="Vd: Lụa tơ tằm, Gấm (cách nhau bằng dấu phẩy)"
            />
            <p className="mt-1 text-xs text-stone-400">
              Nhiều chất liệu cách nhau bằng dấu phẩy.
            </p>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-stone-500">
              Dịp sử dụng
            </label>
            {occasionOptions.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {occasionOptions.map((o) => {
                  const active = occasion.includes(o);
                  return (
                    <button
                      key={o}
                      type="button"
                      onClick={() => toggleOccasion(o)}
                      className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition ${active ? "border-lotus bg-lotus text-white" : "border-sand bg-white text-stone-600 hover:border-antique"}`}
                    >
                      {o}
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="text-xs text-stone-400">
                Đang tải danh sách dịp sử dụng...
              </p>
            )}
          </div>
          <div className="grid grid-cols-1 gap-3">
            <div>
              <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-stone-500">
                Hướng dẫn bảo quản
              </label>
              <textarea
                value={careInstructions}
                onChange={(e) => setCareInstructions(e.target.value)}
                rows={2}
                className="w-full rounded-lg border border-sand px-3 py-2 text-sm outline-none focus:border-antique"
                placeholder="Mỗi dòng một hướng dẫn..."
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-stone-500">
                Điều kiện sử dụng
              </label>
              <textarea
                value={usageConditions}
                onChange={(e) => setUsageConditions(e.target.value)}
                rows={2}
                className="w-full rounded-lg border border-sand px-3 py-2 text-sm outline-none focus:border-antique"
                placeholder="Mỗi dòng một điều kiện..."
              />
            </div>
          </div>
        </div>

        <div
          className={`mt-6 rounded-xl border ${errors.images ? "border-red-500 bg-red-50" : "border-sand bg-mist"} p-4`}
        >
          <div className="flex items-center justify-between gap-3 mb-3">
            <div>
              <h4 className="text-sm font-semibold text-ink">
                Ảnh trang phục *
              </h4>
              <p className="text-xs text-stone-500">
                Ảnh hiện có và ảnh mới sẽ được quản lý riêng.
              </p>
            </div>
            <span className="text-xs text-stone-400">
              {existingImages.length + pendingImages.length} ảnh
            </span>
          </div>
          {errors.images && (
            <p className="mb-3 text-xs text-red-500 font-semibold">
              {errors.images}
            </p>
          )}

          {existingImages.length > 0 && (
            <div className="mt-3">
              <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-stone-400">
                Ảnh hiện có
              </p>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {existingImages.map((img, index) => (
                  <div
                    key={img.id}
                    className="group relative overflow-hidden rounded border border-sand bg-white"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={img.imageUrl}
                      alt={img.altText ?? "Ảnh trang phục"}
                      className="h-24 w-full object-cover"
                    />
                    <div className="absolute left-2 top-2 rounded bg-white/90 px-1.5 py-0.5 text-[10px] font-semibold text-ink">
                      {index === 0 ? "Ảnh chính" : `Ảnh ${index + 1}`}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemoveExistingImage(img.id)}
                      className="absolute right-2 top-2 flex h-6 w-6 items-center justify-center rounded-full bg-black/60 text-white transition hover:bg-black/80"
                      aria-label="Xóa ảnh"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {pendingImages.length > 0 && (
            <div className="mt-4">
              <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-stone-400">
                Ảnh mới
              </p>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {pendingImages.map((imgUrl, i) => (
                  <div
                    key={`${imgUrl}-${i}`}
                    className="group relative overflow-hidden rounded border border-lotus bg-white"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={imgUrl}
                      alt="Pending"
                      className="h-24 w-full object-cover opacity-90"
                    />
                    <button
                      type="button"
                      onClick={() => handleRemovePendingImage(i)}
                      className="absolute right-2 top-2 flex h-6 w-6 items-center justify-center rounded-full bg-black/60 text-white transition hover:bg-black/80"
                      aria-label="Xóa ảnh mới"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="rounded border border-sand bg-white p-3">
              <label className="mb-2 block text-xs font-semibold uppercase tracking-wider text-stone-500">
                Tải ảnh lên (File)
              </label>
              <input
                type="file"
                accept="image/*"
                multiple
                onChange={handleFileUpload}
                disabled={uploadingImage}
                className="block w-full text-xs text-stone-500 file:mr-3 file:rounded file:border-0 file:bg-sand/30 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-ink hover:file:bg-sand/50"
              />
              {uploadingImage && (
                <p className="mt-1 text-[10px] text-stone-400">
                  Đang tải lên...
                </p>
              )}
            </div>
          </div>
        </div>

        <div className="mt-6 flex justify-end gap-3">
          <button
            type="button"
            onClick={handleClose}
            className="rounded-lg border border-sand px-5 py-2.5 text-sm font-semibold text-stone-600 hover:bg-stone-50"
          >
            Hủy
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="rounded-lg bg-lotus px-6 py-2.5 text-sm font-semibold text-white hover:bg-oxblood disabled:opacity-50"
          >
            {submitting
              ? "Đang lưu..."
              : garment
                ? "Lưu thay đổi"
                : "Tạo trang phục"}
          </button>
        </div>
      </form>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// Section + Modal: Garment <-> Accessory links (Phụ kiện đi kèm)
// ═══════════════════════════════════════════════════════════════════════════════

function GarmentAccessoriesSection({ garmentId }: { garmentId: string }) {
  const [links, setLinks] = useState<GarmentAccessoryLink[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<GarmentAccessoryLink | null>(null);
  const [saving, setSaving] = useState(false);

  async function load() {
    setLoading(true);
    setError(null);
    const res = await getGarmentAccessories(garmentId);
    setLoading(false);
    if (res.success && res.data) {
      setLinks(res.data);
    } else {
      setError(res.message ?? "Không thể tải phụ kiện đi kèm.");
    }
  }

  useEffect(() => {
    setEditing(null);
    setModalOpen(false);
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [garmentId]);

  async function handleSave(
    payload: {
      accessoryId: string;
      quantity: number;
      isIncluded: boolean;
      extraPrice: number;
      note?: string;
    },
    link?: GarmentAccessoryLink | null,
  ): Promise<string | null> {
    setSaving(true);
    const res = link
      ? await updateGarmentAccessory(garmentId, link.accessory.id, {
          quantity: payload.quantity,
          isIncluded: payload.isIncluded,
          extraPrice: payload.isIncluded ? 0 : payload.extraPrice,
          note: payload.note,
        })
      : await addGarmentAccessory(garmentId, {
          ...payload,
          extraPrice: payload.isIncluded ? 0 : payload.extraPrice,
        });
    setSaving(false);
    if (res.success) {
      setModalOpen(false);
      setEditing(null);
      await load();
      return null;
    }
    return res.message ?? "Không thể lưu. Vui lòng thử lại.";
  }

  async function handleRemove(link: GarmentAccessoryLink) {
    if (!window.confirm(`Gỡ "${link.accessory.name}" khỏi trang phục?`)) return;
    const res = await removeGarmentAccessory(garmentId, link.accessory.id);
    if (res.success) {
      await load();
    } else {
      setError(res.message ?? "Không thể gỡ. Vui lòng thử lại.");
    }
  }

  return (
    <div className="border-t border-sand bg-white">
      <div className="flex items-center justify-between gap-3 px-4 py-3">
        <h3 className="text-lg text-ink">
          Phụ kiện đi kèm{" "}
          <span className="text-xs font-sans font-medium text-stone-500">
            ({links.length})
          </span>
        </h3>
        <button
          type="button"
          onClick={() => {
            setEditing(null);
            setModalOpen(true);
          }}
          className="flex items-center gap-1 rounded-lg bg-lotus px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-oxblood"
        >
          <Plus className="h-4 w-4" />
          Gắn phụ kiện
        </button>
      </div>
      <div className="max-h-48 overflow-y-auto px-4 pb-4">
        {loading ? (
          <p className="py-3 text-center text-xs text-stone-400">Đang tải...</p>
        ) : error ? (
          <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
            {error}
          </p>
        ) : links.length === 0 ? (
          <p className="rounded-lg border border-dashed border-sand bg-mist py-4 text-center text-xs text-stone-500">
            Chưa gắn phụ kiện nào cho mẫu này.
          </p>
        ) : (
          <ul className="space-y-2">
            {links.map((l) => (
              <li
                key={l.id}
                className="flex items-center gap-3 rounded-lg border border-sand bg-mist/50 p-2.5"
              >
                {l.accessory.imageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={l.accessory.imageUrl}
                    alt={l.accessory.name}
                    className="h-10 w-10 shrink-0 rounded object-cover"
                  />
                ) : (
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded bg-white">
                    <Sparkles className="h-5 w-5 text-stone-300" />
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-ink">
                    {l.accessory.name}
                  </p>
                  <p className="text-xs text-stone-500">
                    {l.accessory.code} · SL {l.quantity} ·{" "}
                    {l.isIncluded ? (
                      <span className="font-medium text-jade">
                        Đi kèm miễn phí
                      </span>
                    ) : (
                      <span className="font-medium text-bronze">
                        Thuê kèm +{formatVND(l.extraPrice)}
                      </span>
                    )}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setEditing(l);
                    setModalOpen(true);
                  }}
                  className="rounded-md p-1.5 text-stone-500 transition hover:text-lotus"
                  aria-label="Sửa"
                >
                  <Pencil className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => void handleRemove(l)}
                  className="rounded-md p-1.5 text-stone-500 transition hover:text-red-500"
                  aria-label="Gỡ"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {modalOpen && (
        <GarmentAccessoryLinkModal
          garmentId={garmentId}
          link={editing}
          saving={saving}
          onClose={() => {
            setModalOpen(false);
            setEditing(null);
          }}
          onSubmit={handleSave}
        />
      )}
    </div>
  );
}

function GarmentAccessoryLinkModal({
  link,
  saving,
  onClose,
  onSubmit,
}: {
  garmentId: string;
  link: GarmentAccessoryLink | null;
  saving: boolean;
  onClose: () => void;
  onSubmit: (
    payload: {
      accessoryId: string;
      quantity: number;
      isIncluded: boolean;
      extraPrice: number;
      note?: string;
    },
    link?: GarmentAccessoryLink | null,
  ) => Promise<string | null>;
}) {
  const [options, setOptions] = useState<AccessoryItem[]>([]);
  const [accessoryId, setAccessoryId] = useState(link?.accessory.id ?? "");
  const [quantity, setQuantity] = useState(link ? String(link.quantity) : "1");
  const [isIncluded, setIsIncluded] = useState(link ? link.isIncluded : true);
  const [extraPrice, setExtraPrice] = useState(
    link && !link.isIncluded ? String(link.extraPrice) : "",
  );
  const [note, setNote] = useState(link?.note ?? "");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getAccessories().then((res) => {
      if (res.success && res.data) setOptions(res.data);
    });
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!link && !accessoryId) {
      setError("Vui lòng chọn phụ kiện.");
      return;
    }
    const qty = Number(quantity);
    if (!Number.isInteger(qty) || qty < 1) {
      setError("Số lượng phải là số nguyên lớn hơn 0.");
      return;
    }
    const price = extraPrice.trim() ? Number(extraPrice.replace(/\D/g, "")) : 0;
    if (!Number.isFinite(price) || price < 0) {
      setError("Phụ phí không hợp lệ.");
      return;
    }
    setError(null);
    const saveError = await onSubmit(
      {
        accessoryId: link ? link.accessory.id : accessoryId,
        quantity: qty,
        isIncluded,
        extraPrice: price,
        note: note.trim() || undefined,
      },
      link,
    );
    if (saveError) setError(saveError);
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4 backdrop-blur-sm">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md rounded-lg border border-sand bg-white p-6 shadow-2xl"
      >
        <div className="mb-6 flex items-center justify-between">
          <h3 className="text-2xl text-ink">
            {link ? "Sửa phụ kiện đi kèm" : "Gắn phụ kiện"}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="text-stone-500 hover:text-lotus"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-stone-500">
              Phụ kiện *
            </label>
            {link ? (
              <p className="rounded-lg border border-sand bg-stone-50 px-3 py-2 text-sm font-semibold text-ink">
                {link.accessory.name}{" "}
                <span className="font-normal text-stone-400">
                  ({link.accessory.code})
                </span>
              </p>
            ) : (
              <select
                value={accessoryId}
                onChange={(e) => setAccessoryId(e.target.value)}
                className="w-full rounded-lg border border-sand bg-white px-3 py-2 text-sm outline-none focus:border-antique"
              >
                <option value="">— Chọn phụ kiện —</option>
                {options.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name} ({o.code}) — kho: {o.assetCount} món
                  </option>
                ))}
              </select>
            )}
            <p className="mt-1 text-xs text-stone-400">
              Số lượng gắn không được vượt số tài sản khả dụng của phụ kiện.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-stone-500">
                Số lượng *
              </label>
              <input
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                type="number"
                min={1}
                step={1}
                className="w-full rounded-lg border border-sand px-3 py-2 text-sm outline-none focus:border-antique"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-stone-500">
                Phụ phí thuê kèm (VNĐ)
              </label>
              <input
                value={extraPrice}
                onChange={(e) =>
                  setExtraPrice(e.target.value.replace(/\D/g, ""))
                }
                type="text"
                inputMode="numeric"
                disabled={isIncluded}
                className="w-full rounded-lg border border-sand px-3 py-2 text-sm outline-none focus:border-antique disabled:bg-stone-50 disabled:text-stone-400"
                placeholder="0"
              />
            </div>
          </div>
          <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-ink">
            <input
              type="checkbox"
              checked={isIncluded}
              onChange={(e) => setIsIncluded(e.target.checked)}
              className="h-4 w-4 accent-[#8B0000]"
            />
            Đi kèm miễn phí (không tính phụ phí)
          </label>
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-stone-500">
              Ghi chú
            </label>
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="w-full rounded-lg border border-sand px-3 py-2 text-sm outline-none focus:border-antique"
              placeholder="Vd: Mấn đi kèm bộ Nhật Bình"
            />
          </div>
          {error && <p className="text-xs text-red-500">{error}</p>}
        </div>
        <div className="mt-6 flex justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-sand px-5 py-2.5 text-sm font-semibold text-stone-600 hover:bg-stone-50"
          >
            Hủy
          </button>
          <button
            type="submit"
            disabled={saving}
            className="rounded-lg bg-lotus px-6 py-2.5 text-sm font-semibold text-white transition hover:bg-oxblood disabled:opacity-50"
          >
            {saving ? "Đang lưu..." : link ? "Lưu thay đổi" : "Gắn phụ kiện"}
          </button>
        </div>
      </form>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// Modal: Delete Garment Confirm
// ═══════════════════════════════════════════════════════════════════════════════

function DeleteGarmentConfirmModal({
  submitting,
  onCancel,
  onConfirm,
}: {
  submitting: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 backdrop-blur-sm p-4">
      <div className="w-full max-w-sm rounded-lg border border-sand bg-white p-6 shadow-2xl">
        <div className="mb-4">
          <h3 className="text-xl text-ink">Xóa trang phục</h3>
          <p className="mt-2 text-sm text-stone-500">
            Bạn có chắc chắn muốn xóa trang phục này không? Trang phục sẽ được
            xóa mềm (ẩn khỏi danh mục công khai) và chuyển vào tab &ldquo;Đã xóa mềm&rdquo;. Bạn có thể khôi phục lại bất kỳ lúc nào.
          </p>
        </div>
        <div className="flex justify-end gap-3 mt-6">
          <button
            type="button"
            onClick={onCancel}
            disabled={submitting}
            className="rounded-lg border border-sand px-4 py-2 text-sm font-semibold text-stone-600 hover:bg-stone-50 disabled:opacity-50"
          >
            Hủy
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={submitting}
            className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
          >
            {submitting ? "Đang xóa..." : "Xóa"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// Modal: Asset Create
// ═══════════════════════════════════════════════════════════════════════════════

function AssetFormModal({
  garmentId,
  garmentName,
  submitting,
  onClose,
  onSubmit,
}: {
  garmentId: string;
  garmentName: string;
  submitting: boolean;
  onClose: () => void;
  onSubmit: (payload: Parameters<typeof createAsset>[0]) => void;
}) {
  const [assetCode, setAssetCode] = useState("");
  const [conditionNote, setConditionNote] = useState("");
  const [purchaseCost, setPurchaseCost] = useState("");
  const [sizeOptions, setSizeOptions] = useState<GarmentSizeOption[]>([]);
  const [selectedSizeId, setSelectedSizeId] = useState("");
  const [sizesLoading, setSizesLoading] = useState(true);

  useEffect(() => {
    setSizesLoading(true);
    getGarmentSizesByGarment(garmentId).then((res) => {
      if (res.success && res.data) {
        setSizeOptions(res.data);
        if (res.data.length === 1) setSelectedSizeId(res.data[0].id);
      }
      setSizesLoading(false);
    });
  }, [garmentId]);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (sizeOptions.length > 1 && !selectedSizeId) return;
    onSubmit({
      garmentId,
      assetCode,
      garmentSizeId: selectedSizeId || undefined,
      conditionNote: conditionNote || undefined,
      purchaseCost: purchaseCost ? Number(purchaseCost) : undefined,
    });
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 backdrop-blur-sm p-4">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md rounded-lg border border-sand bg-white p-6 shadow-2xl"
      >
        <div className="mb-6 flex items-center justify-between">
          <h3 className="text-2xl text-ink">Thêm tài sản mới</h3>
          <button
            type="button"
            onClick={onClose}
            className="text-stone-500 hover:text-lotus"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <p className="mb-4 text-sm text-stone-500">
          Trang phục: <strong className="text-ink">{garmentName}</strong>
        </p>

        <div className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-stone-500">
              Size *
            </label>
            {sizesLoading ? (
              <p className="text-xs text-stone-400">Đang tải size...</p>
            ) : sizeOptions.length === 0 ? (
              <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                Mẫu này chưa có size nào. Hãy thêm size cho trang phục trước khi
                tạo tài sản.
              </p>
            ) : sizeOptions.length === 1 ? (
              <p className="w-full rounded-lg border border-sand bg-stone-50 px-3 py-2 text-sm font-semibold text-ink">
                {sizeOptions[0].sizeLabel ?? "—"}{" "}
                <span className="font-normal text-stone-400">
                  (size duy nhất, tự động gán)
                </span>
              </p>
            ) : (
              <select
                value={selectedSizeId}
                onChange={(e) => setSelectedSizeId(e.target.value)}
                required
                className="w-full rounded-lg border border-sand bg-white px-3 py-2 text-sm outline-none focus:border-antique"
              >
                <option value="">— Chọn size —</option>
                {sizeOptions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.sizeLabel ?? "—"}
                  </option>
                ))}
              </select>
            )}
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-stone-500">
              Mã tài sản *
            </label>
            <input
              value={assetCode}
              onChange={(e) => setAssetCode(e.target.value)}
              required
              className="w-full rounded-lg border border-sand px-3 py-2 text-sm outline-none focus:border-antique"
              placeholder="Vd: NB-005"
            />
            <p className="mt-1 text-xs text-stone-400">
              Mã duy nhất cho món đồ vật lý.
            </p>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-stone-500">
              Ghi chú tình trạng
            </label>
            <input
              value={conditionNote}
              onChange={(e) => setConditionNote(e.target.value)}
              className="w-full rounded-lg border border-sand px-3 py-2 text-sm outline-none focus:border-antique"
              placeholder="Vd: Mới 100%"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-stone-500">
              Giá mua (VNĐ)
            </label>
            <input
              value={purchaseCost}
              onChange={(e) => setPurchaseCost(e.target.value)}
              type="number"
              min={0}
              className="w-full rounded-lg border border-sand px-3 py-2 text-sm outline-none focus:border-antique"
              placeholder="Vd: 5000000"
            />
          </div>
        </div>

        <div className="mt-6 flex justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-sand px-5 py-2.5 text-sm font-semibold text-stone-600 hover:bg-stone-50"
          >
            Hủy
          </button>
          <button
            type="submit"
            disabled={submitting || sizesLoading || sizeOptions.length === 0}
            className="rounded-lg bg-jade px-6 py-2.5 text-sm font-semibold text-white hover:bg-forest disabled:opacity-50"
          >
            {submitting ? "Đang tạo..." : "Tạo tài sản"}
          </button>
        </div>
      </form>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// TAB: Inspection Log
// ═══════════════════════════════════════════════════════════════════════════════

const INSPECTION_STATUS_META: Record<string, { label: string; color: string }> =
  {
    pending: { label: "Chờ xử lý", color: "bg-stone-100 text-stone-600" },
    in_progress: {
      label: "Đang kiểm tra",
      color: "bg-amber-100 text-amber-700",
    },
    completed: { label: "Hoàn tất", color: "bg-jade/10 text-jade" },
    disputed: { label: "Tranh chấp", color: "bg-red-50 text-red-600" },
  };

function InspectionLogTab({
  log,
  loading,
  accLog,
  onViewInspection,
}: {
  log: InspectionLogEntry[];
  loading: boolean;
  accLog: AccessoryInspectionLogEntry[];
  onViewInspection?: (bookingId: string, sessionId?: string) => void;
}) {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [penaltyFilter, setPenaltyFilter] = useState("all");
  const [accStatusFilter, setAccStatusFilter] = useState("all");
  const [subTab, setSubTab] = useState<"garments" | "accessories">("garments");
  const [viewingImages, setViewingImages] = useState<{ title: string; images: string[] } | null>(null);
  const [garmentsPage, setGarmentsPage] = useState(1);
  const [accessoriesPage, setAccessoriesPage] = useState(1);
  const PAGE_SIZE = 10;

  useEffect(() => {
    setGarmentsPage(1);
  }, [search, statusFilter, penaltyFilter]);

  useEffect(() => {
    setAccessoriesPage(1);
  }, [search, accStatusFilter, penaltyFilter]);

  const filteredLog = useMemo(() => {
    const q = search.trim().toLowerCase();
    return log.filter((entry) => {
      const byText = q
        ? [entry.assetCode, entry.garmentName, entry.inspectorName].some((v) =>
            v?.toLowerCase().includes(q),
          )
        : true;
      const byStatus =
        statusFilter === "all" ? true : entry.status === statusFilter;
      const byPenalty =
        penaltyFilter === "all"
          ? true
          : penaltyFilter === "with"
            ? entry.totalPenalty > 0
            : entry.totalPenalty === 0;
      return byText && byStatus && byPenalty;
    });
  }, [log, search, statusFilter, penaltyFilter]);

  const accConditionMeta: Record<string, { label: string; color: string }> = {
    good: { label: "Tốt", color: "bg-jade/10 text-jade" },
    laundry: { label: "Cần giặt sấy", color: "bg-amber-100 text-amber-700" },
    maintenance: { label: "Cần bảo trì", color: "bg-orange-100 text-orange-700" },
    damaged: { label: "Hư hỏng", color: "bg-red-100 text-red-700" },
    lost: { label: "Mất", color: "bg-red-200 text-red-800" },
  };
  const filteredAccLog = useMemo(() => {
    const q = search.trim().toLowerCase();
    return accLog.filter((entry) => {
      const byText = q
        ? [entry.assetCode, entry.accessoryName, entry.inspectorName].some((v) =>
            v?.toLowerCase().includes(q),
          )
        : true;
      const byStatus =
        accStatusFilter === "all" ? true : entry.conditionStatus === accStatusFilter;
      const byPenalty =
        penaltyFilter === "all"
          ? true
          : penaltyFilter === "with"
            ? entry.penaltyAmount > 0
            : entry.penaltyAmount === 0;
      return byText && byStatus && byPenalty;
    });
  }, [accLog, search, accStatusFilter, penaltyFilter]);
 
  const paginatedLog = useMemo(() => {
    const start = (garmentsPage - 1) * PAGE_SIZE;
    return filteredLog.slice(start, start + PAGE_SIZE);
  }, [filteredLog, garmentsPage]);

  const paginatedAccLog = useMemo(() => {
    const start = (accessoriesPage - 1) * PAGE_SIZE;
    return filteredAccLog.slice(start, start + PAGE_SIZE);
  }, [filteredAccLog, accessoriesPage]);

  return (
    <div className="space-y-4">
      {loading ? (
        <div className="py-20 text-center text-stone-400">Đang tải...</div>
      ) : (
        <>
          <div className="flex gap-2 rounded-xl border border-sand bg-white p-1.5 shadow-sm">
            {(
              [
                { key: "garments", label: `Trang phục (${log.length})`, icon: Shirt },
                { key: "accessories", label: `Phụ kiện (${accLog.length})`, icon: Sparkles },
              ] as const
            ).map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => setSubTab(t.key)}
                className={`flex flex-1 items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold transition ${
                  subTab === t.key
                    ? "bg-lotus text-white shadow"
                    : "text-stone-500 hover:bg-mist"
                }`}
              >
                {(() => { const TabIcon = t.icon; return <TabIcon className="h-4 w-4" />; })()}
                {t.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-stone-400" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full rounded-lg border border-sand bg-mist py-2 pl-10 pr-3 text-sm outline-none focus:border-antique"
                placeholder={
                  subTab === "garments"
                    ? "Tìm mã tài sản, trang phục, người kiểm tra..."
                    : "Tìm mã tài sản, phụ kiện, người kiểm tra..."
                }
              />
            </div>
            <select
              value={penaltyFilter}
              onChange={(e) => setPenaltyFilter(e.target.value)}
              className="rounded-lg border border-sand bg-white px-3 py-2 text-sm outline-none focus:border-antique"
              aria-label="Lọc theo phạt"
            >
              <option value="all">Tất cả phạt</option>
              <option value="with">Có phạt</option>
              <option value="without">Không phạt</option>
            </select>
            {subTab === "accessories" && (
              <select
                value={accStatusFilter}
                onChange={(e) => setAccStatusFilter(e.target.value)}
                className="rounded-lg border border-sand bg-white px-3 py-2 text-sm outline-none focus:border-antique"
                aria-label="Lọc kết quả kiểm tra phụ kiện"
              >
                <option value="all">Tất cả kết quả</option>
                <option value="good">Tốt</option>
                <option value="laundry">Cần giặt sấy</option>
                <option value="maintenance">Cần bảo trì</option>
                <option value="damaged">Hư hỏng</option>
                <option value="lost">Mất</option>
              </select>
            )}
          </div>

          {subTab === "garments" ? (
          <>
          <div className="flex flex-wrap gap-2">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-lg border border-sand bg-white px-3 py-2 text-sm outline-none focus:border-antique"
              aria-label="Lọc trạng thái kiểm tra"
            >
              <option value="all">Tất cả trạng thái</option>
              {Object.entries(INSPECTION_STATUS_META).map(([key, meta]) => (
                <option key={key} value={key}>
                  {meta.label}
                </option>
              ))}
            </select>
          </div>

          {filteredLog.length === 0 ? (
            <div className="py-20 text-center text-stone-400">
              {log.length === 0 ? "Chưa có phiên kiểm tra nào." : "Không tìm thấy phiên kiểm tra phù hợp."}
            </div>
          ) : (
            <div className="overflow-hidden rounded-xl border border-sand bg-white shadow-sm">
              <table className="w-full text-left text-sm">
                <thead className="bg-mist text-xs uppercase tracking-[0.14em] text-stone-500">
                  <tr>
                    <th className="px-6 py-3">Mã tài sản</th>
                    <th className="px-6 py-3">Trang phục</th>
                    <th className="px-6 py-3">Trạng thái</th>
                    <th className="px-6 py-3">Người kiểm tra</th>
                    <th className="px-6 py-3">Ghi nhận</th>
                    <th className="px-6 py-3">Phạt</th>
                    <th className="px-6 py-3">Ngày tạo</th>
                    <th className="px-6 py-3 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-sand">
                  {paginatedLog.map((entry) => {
                    const sm = INSPECTION_STATUS_META[entry.status] ?? {
                      label: entry.status,
                      color: "bg-stone-100 text-stone-600",
                    };
                    return (
                      <tr key={entry.id} className="transition hover:bg-mist">
                        <td className="px-6 py-4 font-semibold text-ink">
                          {entry.assetCode}
                        </td>
                        <td className="px-6 py-4 text-stone-600">
                          {entry.garmentName}
                        </td>
                        <td className="px-6 py-4">
                          <span
                            className={`rounded-full px-2 py-0.5 text-xs font-semibold ${sm.color}`}
                          >
                            {sm.label}
                          </span>
                        </td>
                        <td className="px-6 py-4 text-stone-600">
                          {entry.inspectorName ?? "—"}
                        </td>
                        <td className="px-6 py-4 text-stone-600">
                          {entry.findingsCount}
                        </td>
                        <td className="px-6 py-4 text-red-700 font-medium tabular-nums">
                          {entry.totalPenalty > 0
                            ? formatVND(entry.totalPenalty)
                            : "—"}
                        </td>
                        <td className="px-6 py-4 text-stone-500">
                          {entry.createdAt.slice(0, 10)}
                        </td>
                        <td className="px-6 py-4 text-right">
                          <button
                            type="button"
                            onClick={() => onViewInspection?.(entry.bookingId, entry.id)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-sand bg-white px-3 py-1.5 text-xs font-semibold text-stone-700 hover:border-lotus hover:text-lotus hover:bg-mist transition shadow-sm"
                          >
                            <FileText className="h-3.5 w-3.5" />
                            <span>Xem biên bản</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>

              <Pagination
                currentPage={garmentsPage}
                totalItems={filteredLog.length}
                pageSize={PAGE_SIZE}
                onPageChange={setGarmentsPage}
                itemLabel="phiên kiểm tra"
              />
            </div>
          )}
          </>
          ) : (
          <>
          {/* Accessory inspection log */}
          <div>
            {filteredAccLog.length === 0 ? (
              <div className="rounded-xl border border-dashed border-sand bg-white py-10 text-center text-sm text-stone-400">
                Chưa có lượt kiểm tra phụ kiện nào.
              </div>
            ) : (
              <div className="overflow-hidden rounded-xl border border-sand bg-white shadow-sm">
                <table className="w-full text-left text-sm">
                  <thead className="bg-mist text-xs uppercase tracking-[0.14em] text-stone-500">
                    <tr>
                      <th className="px-6 py-3">Mã tài sản</th>
                      <th className="px-6 py-3">Phụ kiện</th>
                      <th className="px-6 py-3">Kết quả</th>
                      <th className="px-6 py-3">Người kiểm tra</th>
                      <th className="px-6 py-3">Ghi chú</th>
                      <th className="px-6 py-3">Phạt</th>
                      <th className="px-6 py-3">Ảnh</th>
                      <th className="px-6 py-3">Đơn</th>
                      <th className="px-6 py-3">Ngày kiểm tra</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-sand">
                    {paginatedAccLog.map((entry) => {
                      const meta = accConditionMeta[entry.conditionStatus ?? ""] ?? {
                        label: entry.conditionStatus ?? "—",
                        color: "bg-stone-100 text-stone-600",
                      };
                      return (
                        <tr key={entry.id} className="transition hover:bg-mist">
                          <td className="px-6 py-4 font-semibold text-ink">
                            {entry.assetCode ?? "—"}
                          </td>
                          <td className="px-6 py-4 text-stone-600">
                            {entry.accessoryName}
                            {entry.quantity > 1 ? ` × ${entry.quantity}` : ""}
                          </td>
                          <td className="px-6 py-4">
                            <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${meta.color}`}>
                              {meta.label}
                            </span>
                          </td>
                          <td className="px-6 py-4 text-stone-600">
                            {entry.inspectorName ?? "—"}
                          </td>
                          <td className="max-w-[220px] truncate px-6 py-4 text-stone-600" title={entry.conditionNote ?? ""}>
                            {entry.conditionNote ?? "—"}
                          </td>
                          <td className="px-6 py-4 text-red-700 font-medium tabular-nums">
                            {entry.penaltyAmount > 0 ? formatVND(entry.penaltyAmount) : "—"}
                          </td>
                          <td className="px-6 py-4">
                            {entry.conditionStatus === "damaged" && (entry.imageUrls ?? []).length > 0 ? (
                              <button
                                type="button"
                                onClick={() =>
                                  setViewingImages({
                                    title: `${entry.accessoryName} (${entry.assetCode ?? "—"})`,
                                    images: entry.imageUrls ?? [],
                                  })
                                }
                                className="inline-flex items-center gap-1 rounded-lg border border-sand px-3 py-1.5 text-xs font-semibold text-lotus transition hover:bg-parchment"
                              >
                                <Images className="h-4 w-4" />
                                Xem ảnh ({(entry.imageUrls ?? []).length})
                              </button>
                            ) : (
                              <span className="text-stone-300">—</span>
                            )}
                          </td>
                          <td className="px-6 py-4 font-mono text-xs text-stone-500">
                            {entry.bookingId.slice(0, 8).toUpperCase()}
                          </td>
                          <td className="px-6 py-4 text-stone-500">
                            {entry.inspectedAt ? entry.inspectedAt.slice(0, 10) : "—"}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>

                <Pagination
                  currentPage={accessoriesPage}
                  totalItems={filteredAccLog.length}
                  pageSize={PAGE_SIZE}
                  onPageChange={setAccessoriesPage}
                  itemLabel="lượt kiểm tra phụ kiện"
                />
              </div>
            )}
          </div>
          </>
          )}
        </>
      )}

      {viewingImages && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          onClick={() => setViewingImages(null)}
        >
          <div
            className="w-full max-w-3xl rounded-xl bg-white p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-4 flex items-center justify-between">
              <h3 className="font-semibold text-ink">
                Ảnh hư hỏng — {viewingImages.title}
              </h3>
              <button
                type="button"
                onClick={() => setViewingImages(null)}
                className="rounded-full p-1.5 text-stone-400 transition hover:bg-mist hover:text-ink"
                aria-label="Đóng"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="grid max-h-[70vh] gap-3 overflow-y-auto sm:grid-cols-2 lg:grid-cols-3">
              {viewingImages.images.map((url, idx) => (
                <a
                  key={`${url}-${idx}`}
                  href={url}
                  target="_blank"
                  rel="noreferrer"
                  className="block overflow-hidden rounded-lg border border-sand bg-mist"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={url}
                    alt={`Ảnh hư hỏng ${idx + 1}`}
                    className="aspect-square w-full object-cover transition hover:scale-105"
                  />
                </a>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// LaundryTab & DamagedTab đã được tách sang @/components/dashboard/manager/{laundry-tab,damaged-tab}.tsx

// ═══════════════════════════════════════════════════════════════════════════════
// TAB: Finance
// ═══════════════════════════════════════════════════════════════════════════════

function FinanceTab({
  totalRentalRevenue: _legacyRevenue,
  totalDepositHeld: _legacyDeposit,
  totalPenalties: _legacyPenalties,
  depositHoldingCount: _legacyCount,
  bookings: _legacyBookings,
}: {
  totalRentalRevenue: number;
  totalDepositHeld: number;
  totalPenalties: number;
  depositHoldingCount: number;
  bookings: StaffBookingResponse[];
}) {
  // ── State ──
  const [summary, setSummary] = useState<FinancialSummaryResponse | null>(null);
  const [revenueByDay, setRevenueByDay] = useState<
    { date: string; rentalRevenue: number; depositReceived: number }[]
  >([]);
  const [transactions, setTransactions] = useState<FinancialTransactionItem[]>(
    [],
  );
  const [txTotal, setTxTotal] = useState(0);
  const [txPage, setTxPage] = useState(1);
  const [reconciliation, setReconciliation] =
    useState<ReconciliationResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [preset, setPreset] =
    useState<FinancialQueryParams["preset"]>("this_month");
  const [customStart, setCustomStart] = useState("");
  const [customEnd, setCustomEnd] = useState("");
  const [txStatusFilter, setTxStatusFilter] = useState("");
  const [txMethodFilter, setTxMethodFilter] = useState("");
  const [subView, setSubView] = useState<
    "overview" | "transactions" | "reconciliation"
  >("overview");
  const [isExporting, setIsExporting] = useState<"pdf" | "xlsx" | null>(null);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);

  const handleExport = async (format: "pdf" | "xlsx") => {
    setIsExporting(format);
    setExportMenuOpen(false);
    try {
      const exportParams: FinancialExportParams = { format };
      if (preset === "custom") {
        if (!customStart || !customEnd) {
          alert("Vui lòng chọn đầy đủ ngày bắt đầu và kết thúc trước khi xuất báo cáo.");
          setIsExporting(null);
          return;
        }
        exportParams.preset = "custom";
        exportParams.startDate = customStart;
        exportParams.endDate = customEnd;
        exportParams.from = customStart;
        exportParams.to = customEnd;
      } else if (preset) {
        exportParams.preset = preset;
      }

      const res = await downloadFinancialReport(exportParams);
      if (!res.success) {
        alert(res.error || "Xuất báo cáo thất bại.");
      }
    } catch {
      alert("Đã xảy ra lỗi khi xuất báo cáo.");
    } finally {
      setIsExporting(null);
    }
  };

  const buildParams = (): FinancialQueryParams | null => {
    const params: FinancialQueryParams = {};
    if (preset) {
      if (preset === "custom") {
        if (!customStart || !customEnd) return null; // Wait until both dates are selected
        if (new Date(customStart) > new Date(customEnd)) return null;
        params.preset = preset;
        params.startDate = customStart;
        params.endDate = customEnd;
      } else {
        params.preset = preset;
      }
    }
    if (txStatusFilter) params.transactionStatus = txStatusFilter;
    if (txMethodFilter) params.method = txMethodFilter;
    return params;
  };

  const fetchData = async () => {
    const params = buildParams();
    if (!params) {
      // Clear data if custom date range is incomplete/invalid to avoid stale data
      setSummary(null);
      setRevenueByDay([]);
      setTransactions([]);
      setReconciliation(null);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const [summaryRes, revenueRes, txRes, reconRes] = await Promise.all([
        getFinancialSummary(params),
        getRevenueByDay(params),
        getFinancialTransactions({ ...params, page: txPage, limit: 20 }),
        getReconciliation(params),
      ]);
      if (summaryRes.success && summaryRes.data) setSummary(summaryRes.data);
      if (revenueRes.success && revenueRes.data)
        setRevenueByDay(revenueRes.data);
      if (txRes.success && txRes.data) {
        setTransactions(txRes.data.items);
        setTxTotal(txRes.data.total);
      }
      if (reconRes.success && reconRes.data) setReconciliation(reconRes.data);
    } catch {
      setError("Không thể tải dữ liệu tài chính.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [preset, customStart, customEnd, txStatusFilter, txMethodFilter, txPage]);

  // ── Chart data ──
  const maxRevenue = Math.max(
    ...revenueByDay.map((d) => Math.max(d.rentalRevenue, d.depositReceived)),
    1,
  );

  const DEPOSIT_STATUS_LABELS: Record<
    string,
    { label: string; color: string }
  > = {
    PENDING: { label: "Đang giữ", color: "bg-amber-100 text-amber-700" },
    PARTIALLY_REFUNDED: {
      label: "Hoàn 1 phần",
      color: "bg-blue-100 text-blue-700",
    },
    FULLY_REFUNDED: {
      label: "Đã hoàn",
      color: "bg-emerald-100 text-emerald-700",
    },
    DEDUCTED: { label: "Đã trừ", color: "bg-orange-100 text-orange-700" },
    FORFEITED: { label: "Bị giữ", color: "bg-red-100 text-red-700" },
  };

  const TX_TYPE_LABELS: Record<string, { label: string; color: string }> = {
    RENTAL: { label: "Thuê", color: "bg-jade/10 text-jade" },
    DEPOSIT: { label: "Cọc", color: "bg-amber-100 text-amber-700" },
    REFUND: { label: "Hoàn cọc", color: "bg-blue-100 text-blue-700" },
    DAMAGE_DEDUCTION: { label: "Phạt", color: "bg-red-100 text-red-700" },
    FORFEITED_DEPOSIT: {
      label: "Giữ cọc",
      color: "bg-stone-100 text-stone-600",
    },
  };

  if (loading && !summary) {
    return (
      <div className="py-20 text-center text-stone-400">
        Đang tải dữ liệu tài chính...
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-center text-red-700">
        {error}
        <button
          onClick={fetchData}
          className="ml-4 rounded-lg bg-red-600 px-4 py-1.5 text-sm font-semibold text-white hover:bg-red-700"
        >
          Thử lại
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* ── Top Header Toolbar cho Đối Soát Tài Chính: Nút Xuất Báo Cáo độc lập ở trên cùng ── */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-ink">Báo Cáo &amp; Đối Soát Doanh Thu</h2>
          <p className="text-xs text-stone-500">
            Dữ liệu dòng tiền, cọc giữ và doanh thu thực nhận theo kỳ hạch toán
          </p>
        </div>

        {/* Nút Xuất Báo Cáo độc lập ở trên cùng bên phải */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setExportMenuOpen((prev) => !prev)}
            disabled={isExporting !== null}
            className="flex items-center gap-2 rounded-xl border border-sand bg-white px-4 py-2 text-xs font-semibold text-lotus shadow-sm transition hover:bg-lotus/5 hover:border-lotus/40 disabled:opacity-50"
            title="Xuất báo cáo tài chính gửi kế toán hoặc in ấn"
          >
            <Download className="h-4 w-4 text-lotus" />
            <span>
              {isExporting
                ? `Đang xuất ${isExporting.toUpperCase()}...`
                : "Xuất báo cáo"}
            </span>
            <ChevronDown className="h-3.5 w-3.5 opacity-70" />
          </button>

          {exportMenuOpen && (
            <div className="absolute right-0 top-full z-30 mt-1.5 w-56 rounded-xl border border-sand bg-white p-1.5 shadow-xl">
              <button
                type="button"
                onClick={() => handleExport("pdf")}
                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium text-stone-700 transition hover:bg-red-50 hover:text-red-700"
              >
                <FileText className="h-4 w-4 shrink-0 text-red-600" />
                <div>
                  <div className="font-semibold">Xuất file PDF (.pdf)</div>
                  <div className="text-[10px] text-stone-400">
                    Chuẩn in ấn &amp; lưu trữ kế toán
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => handleExport("xlsx")}
                className="mt-1 flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium text-stone-700 transition hover:bg-emerald-50 hover:text-emerald-700"
              >
                <FileSpreadsheet className="h-4 w-4 shrink-0 text-emerald-600" />
                <div>
                  <div className="font-semibold">Xuất file Excel (.xlsx)</div>
                  <div className="text-[10px] text-stone-400">
                    3 sheet, công thức &amp; định dạng VND
                  </div>
                </div>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* ── Filter Bar: Chỉ còn chức năng bộ lọc thời gian và chuyển góc nhìn ── */}
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-sand bg-white px-5 py-3 shadow-sm">
        <span className="text-xs font-semibold uppercase tracking-[0.16em] text-stone-500">
          Bộ lọc:
        </span>
        {(["today", "this_month", "this_year"] as const).map((p) => {
          const labels = {
            today: "Hôm nay",
            this_month: "Tháng này",
            this_year: "Năm nay",
          } as const;
          return (
            <button
              key={p}
              onClick={() => {
                setPreset(p);
                setTxPage(1);
              }}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${preset === p ? "bg-lotus text-white" : "bg-mist text-stone-600 hover:bg-stone-200"}`}
            >
              {labels[p]}
            </button>
          );
        })}
        <button
          onClick={() => {
            setPreset("custom");
            setTxPage(1);
          }}
          className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${preset === "custom" ? "bg-lotus text-white" : "bg-mist text-stone-600 hover:bg-stone-200"}`}
        >
          Tuỳ chọn
        </button>
        {preset === "custom" && (
          <>
            <input
              type="date"
              value={customStart}
              onChange={(e) => setCustomStart(e.target.value)}
              className="rounded-lg border border-sand px-3 py-1.5 text-xs"
            />
            <span className="text-stone-400">→</span>
            <input
              type="date"
              value={customEnd}
              onChange={(e) => setCustomEnd(e.target.value)}
              className="rounded-lg border border-sand px-3 py-1.5 text-xs"
            />
          </>
        )}
        <div className="ml-auto flex items-center gap-2">
          {(["overview", "transactions", "reconciliation"] as const).map(
            (v) => {
              const vLabels = {
                overview: "Tổng quan",
                transactions: "Giao dịch",
                reconciliation: "Đối soát",
              };
              return (
                <button
                  key={v}
                  onClick={() => setSubView(v)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${subView === v ? "bg-antique text-white" : "bg-mist text-stone-600 hover:bg-stone-200"}`}
                >
                  {vLabels[v]}
                </button>
              );
            },
          )}
        </div>
      </div>

      {subView === "overview" && summary && (
        <>
          {/* ── KPI Cards ── */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
            <KPICard
              label="Doanh thu cho thuê"
              value={formatVND(summary.rentalRevenue)}
              icon={Banknote}
              tone="jade"
              hint="Không bao gồm tiền cọc"
            />
            <KPICard
              label="Tiền cọc đang giữ"
              value={formatVND(summary.depositHeld)}
              icon={Wallet}
              tone="amber"
              hint={`${summary.depositHeldCount} đơn`}
            />
            <KPICard
              label="Đã hoàn cọc"
              value={formatVND(summary.refundedDeposit)}
              icon={RotateCcw}
              tone="blue"
            />
            <KPICard
              label="Khấu trừ hư hỏng"
              value={formatVND(summary.damageDeduction)}
              icon={AlertTriangle}
              tone="red"
            />
            <KPICard
              label="Cọc bị giữ"
              value={formatVND(summary.forfeitedDeposit)}
              icon={Ban}
              tone="stone"
            />
            <KPICard
              label="Số giao dịch"
              value={String(summary.totalTransactions)}
              icon={Receipt}
              tone="purple"
            />
          </div>

          {/* ── Charts ── */}
          <div className="grid gap-6 lg:grid-cols-2">
            {/* Revenue by Day Chart */}
            <div className="rounded-xl border border-sand bg-white p-6 shadow-sm">
              <h3 className="mb-1 text-sm font-semibold uppercase tracking-[0.16em] text-stone-500">
                Doanh thu theo ngày
              </h3>
              <p className="mb-4 text-xs text-stone-400">
                Chỉ tính tiền thuê — không bao gồm tiền cọc
              </p>
              {revenueByDay.length === 0 ? (
                <div className="flex h-40 items-center justify-center text-sm text-stone-400">
                  Chưa có dữ liệu trong khoảng thời gian này.
                </div>
              ) : (
                <div
                  className="flex items-end gap-1 overflow-x-auto"
                  style={{ minHeight: 160 }}
                >
                  {revenueByDay.map((d) => (
                    <div
                      key={d.date}
                      className="flex flex-col items-center gap-1"
                      style={{ flex: "1 0 32px", maxWidth: 48 }}
                    >
                      <div
                        title={`${d.date}: ${formatVND(d.rentalRevenue)}`}
                        className="w-full rounded-t-md bg-jade transition-all hover:bg-emerald-700"
                        style={{
                          height: `${Math.max((d.rentalRevenue / maxRevenue) * 120, d.rentalRevenue > 0 ? 4 : 1)}px`,
                        }}
                      />
                      <span className="text-[9px] text-stone-400">
                        {d.date.slice(5)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Rental vs Deposit Chart */}
            <div className="rounded-xl border border-sand bg-white p-6 shadow-sm">
              <h3 className="mb-1 text-sm font-semibold uppercase tracking-[0.16em] text-stone-500">
                Thuê vs Cọc theo ngày
              </h3>
              <div className="mb-4 flex items-center gap-4 text-xs text-stone-500">
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-block h-2.5 w-2.5 rounded-sm bg-jade" />{" "}
                  Tiền thuê
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-block h-2.5 w-2.5 rounded-sm bg-antique" />{" "}
                  Tiền cọc
                </span>
              </div>
              {revenueByDay.length === 0 ? (
                <div className="flex h-40 items-center justify-center text-sm text-stone-400">
                  Chưa có dữ liệu.
                </div>
              ) : (
                <div
                  className="flex items-end gap-1 overflow-x-auto"
                  style={{ minHeight: 160 }}
                >
                  {revenueByDay.map((d) => {
                    const localMax = Math.max(
                      d.rentalRevenue,
                      d.depositReceived,
                      1,
                    );
                    return (
                      <div
                        key={d.date}
                        className="flex flex-col items-center gap-1"
                        style={{ flex: "1 0 32px", maxWidth: 48 }}
                      >
                        <div
                          className="flex w-full items-end justify-center gap-0.5"
                          style={{ height: 120 }}
                        >
                          <div
                            title={`Thuê: ${formatVND(d.rentalRevenue)}`}
                            className="w-1/2 rounded-t-md bg-jade transition-all hover:bg-emerald-700"
                            style={{
                              height: `${Math.max((d.rentalRevenue / maxRevenue) * 100, d.rentalRevenue > 0 ? 3 : 1)}%`,
                            }}
                          />
                          <div
                            title={`Cọc: ${formatVND(d.depositReceived)}`}
                            className="w-1/2 rounded-t-md bg-antique transition-all hover:bg-bronze"
                            style={{
                              height: `${Math.max((d.depositReceived / maxRevenue) * 100, d.depositReceived > 0 ? 3 : 1)}%`,
                            }}
                          />
                        </div>
                        <span className="text-[9px] text-stone-400">
                          {d.date.slice(5)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* ── Booking Stats ── */}
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="rounded-xl border border-sand bg-white p-5 shadow-sm text-center">
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-stone-500">
                Tổng đơn
              </p>
              <p className="mt-2 font-sans font-bold text-2xl tracking-tight text-ink tabular-nums">
                {summary.totalBookings}
              </p>
              <p className="mt-1 text-[10px] text-stone-400">
                Bao gồm tất cả trạng thái
              </p>
            </div>
            <div className="rounded-xl border border-sand bg-white p-5 shadow-sm text-center">
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-stone-500">
                Đã thanh toán
              </p>
              <p className="mt-2 font-sans font-bold text-2xl tracking-tight text-jade tabular-nums">
                {summary.paidBookings}
              </p>
              <p className="mt-1 text-[10px] text-stone-400">
                Hoàn tất thanh toán
              </p>
            </div>
            <div className="rounded-xl border border-sand bg-white p-5 shadow-sm text-center">
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-stone-500">
                Chưa thanh toán
              </p>
              <p className="mt-2 font-sans font-bold text-2xl tracking-tight text-amber-700 tabular-nums">
                {summary.unpaidBookings}
              </p>
              <p className="mt-1 text-[10px] text-stone-400">
                Chờ khách thanh toán
              </p>
            </div>
          </div>
        </>
      )}

      {subView === "transactions" && (
        <div className="overflow-hidden rounded-xl border border-sand bg-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-sand px-6 py-4">
            <h3 className="text-sm font-semibold uppercase tracking-[0.16em] text-stone-500">
              Giao dịch tài chính
            </h3>
            <div className="flex gap-2">
              <select
                value={txStatusFilter}
                onChange={(e) => {
                  setTxStatusFilter(e.target.value);
                  setTxPage(1);
                }}
                className="rounded-lg border border-sand bg-white px-3 py-2 text-sm outline-none focus:border-antique"
                aria-label="Lọc loại giao dịch"
              >
                <option value="">Tất cả loại giao dịch</option>
                <option value="RENTAL">Thanh toán tiền thuê</option>
                <option value="DEPOSIT">Tiền cọc</option>
                <option value="REFUND">Hoàn cọc</option>
                <option value="DAMAGE_DEDUCTION">Khấu trừ hư hỏng</option>
              </select>
              <select
                value={txMethodFilter}
                onChange={(e) => {
                  setTxMethodFilter(e.target.value);
                  setTxPage(1);
                }}
                className="rounded-lg border border-sand bg-white px-3 py-2 text-sm outline-none focus:border-antique"
                aria-label="Lọc phương thức"
              >
                <option value="">Tất cả phương thức</option>
                <option value="cash">Tiền mặt (CASH)</option>
                <option value="bank_transfer">Chuyển khoản (QR/BANK)</option>
              </select>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-mist text-xs uppercase tracking-[0.14em] text-stone-500">
                <tr>
                  <th className="px-6 py-3">ID</th>
                  <th className="px-6 py-3">Đơn hàng</th>
                  <th className="px-6 py-3">Khách hàng</th>
                  <th className="px-6 py-3">Loại</th>
                  <th className="px-6 py-3">Số tiền</th>
                  <th className="px-6 py-3">Phương thức</th>
                  <th className="px-6 py-3">Trạng thái</th>
                  <th className="px-6 py-3">Thời gian</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-sand">
                {transactions.length === 0 ? (
                  <tr>
                    <td
                      colSpan={8}
                      className="px-6 py-10 text-center text-stone-400"
                    >
                      Chưa có giao dịch nào.
                    </td>
                  </tr>
                ) : (
                  transactions.map((tx) => {
                    const typeMeta = TX_TYPE_LABELS[tx.type] ?? {
                      label: tx.rawType,
                      color: "bg-stone-100 text-stone-600",
                    };
                    return (
                      <tr key={tx.id} className="transition hover:bg-mist">
                        <td className="px-6 py-3 font-mono text-xs text-stone-500">
                          {tx.id.slice(0, 8)}
                        </td>
                        <td className="px-6 py-3 font-semibold text-ink">
                          {tx.bookingId
                            ? `${tx.bookingId.slice(0, 8).toUpperCase()}`
                            : "—"}
                        </td>
                        <td className="px-6 py-3 text-stone-600">
                          {tx.customerName ?? "—"}
                        </td>
                        <td className="px-6 py-3">
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${typeMeta.color}`}
                          >
                            {typeMeta.label}
                          </span>
                        </td>
                        <td className="px-6 py-3 text-ink font-semibold tabular-nums">
                          {formatVND(tx.amount)}
                        </td>
                        <td className="px-6 py-3 text-stone-500 text-xs uppercase">
                          {tx.method ?? "—"}
                        </td>
                        <td className="px-6 py-3 text-xs text-stone-500">
                          {tx.status}
                        </td>
                        <td className="px-6 py-3 text-xs text-stone-400">
                          {new Date(tx.createdAt).toLocaleString("vi-VN")}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          {txTotal > 20 && (
            <div className="flex items-center justify-between border-t border-sand px-6 py-3">
              <span className="text-xs text-stone-500">
                Trang {txPage} / {Math.ceil(txTotal / 20)} — {txTotal} giao dịch
              </span>
              <div className="flex gap-2">
                <button
                  disabled={txPage <= 1}
                  onClick={() => setTxPage((p) => p - 1)}
                  className="rounded-lg border border-sand px-3 py-1.5 text-xs font-semibold text-stone-600 disabled:opacity-40"
                >
                  ← Trước
                </button>
                <button
                  disabled={txPage >= Math.ceil(txTotal / 20)}
                  onClick={() => setTxPage((p) => p + 1)}
                  className="rounded-lg border border-sand px-3 py-1.5 text-xs font-semibold text-stone-600 disabled:opacity-40"
                >
                  Tiếp →
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {subView === "reconciliation" && reconciliation && (
        <div className="space-y-6">
          <div className="rounded-xl border border-sand bg-white p-6 shadow-sm">
            <h3 className="mb-4 text-sm font-semibold uppercase tracking-[0.16em] text-stone-500">
              Đối soát giao dịch
            </h3>
            <p className="mb-6 text-xs text-stone-400">
              Kỳ:{" "}
              {new Date(reconciliation.period.start).toLocaleDateString(
                "vi-VN",
              )}{" "}
              →{" "}
              {new Date(reconciliation.period.end).toLocaleDateString("vi-VN")}
            </p>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <ReconCard
                label="Doanh thu cho thuê"
                value={formatVND(reconciliation.rentalRevenue)}
                color="text-jade"
              />
              <ReconCard
                label="Tiền cọc đã thu"
                value={formatVND(reconciliation.depositReceived)}
                color="text-amber-700"
              />
              <ReconCard
                label="Đã hoàn cọc"
                value={formatVND(reconciliation.refundedDeposit)}
                color="text-blue-600"
              />
              <ReconCard
                label="Phạt hư hỏng"
                value={formatVND(reconciliation.damageDeduction)}
                color="text-red-600"
              />
              <ReconCard
                label="Số giao dịch"
                value={String(reconciliation.transactionCount)}
                color="text-stone-700"
              />
              <ReconCard
                label="Dòng tiền ròng"
                value={formatVND(reconciliation.netCashFlow)}
                color="text-ink"
                highlight
              />
            </div>
          </div>

          {/* Reconciliation verification */}
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-5">
            <h4 className="mb-2 text-xs font-semibold uppercase tracking-[0.16em] text-emerald-700">
              Kiểm tra nghiệp vụ
            </h4>
            <ul className="space-y-1 text-sm text-emerald-800">
              <li>
                ✓ Doanh thu cho thuê <b>KHÔNG</b> bao gồm tiền cọc
              </li>
              <li>
                ✓ Dòng tiền ròng = Doanh thu + Cọc thu − Cọc hoàn ={" "}
                {formatVND(
                  reconciliation.rentalRevenue +
                    reconciliation.depositReceived -
                    reconciliation.refundedDeposit,
                )}
              </li>
              <li>
                ✓ Tiền phạt được ghi nhận riêng:{" "}
                {formatVND(reconciliation.damageDeduction)}
              </li>
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}

function KPICard({
  label,
  value,
  icon: Icon,
  tone,
  hint,
}: {
  label: string;
  value: string;
  icon: LucideIcon;
  tone: string;
  hint?: string;
}) {
  const toneMap: Record<string, string> = {
    jade: "border-emerald-200 bg-emerald-50",
    amber: "border-amber-200 bg-amber-50",
    blue: "border-blue-200 bg-blue-50",
    red: "border-red-200 bg-red-50",
    stone: "border-stone-200 bg-stone-50",
    purple: "border-purple-200 bg-purple-50",
  };
  const textMap: Record<string, string> = {
    jade: "text-jade",
    amber: "text-amber-700",
    blue: "text-blue-700",
    red: "text-red-700",
    stone: "text-stone-600",
    purple: "text-purple-700",
  };
  return (
    <div
      className={`rounded-xl border p-4 shadow-sm ${toneMap[tone] ?? "border-sand bg-white"}`}
    >
      <div className="flex items-center gap-2 mb-2">
        <Icon className={`h-4 w-4 ${textMap[tone] ?? "text-stone-500"}`} />
        <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-stone-500 leading-tight">
          {label}
        </p>
      </div>
      <p className={`font-sans font-bold text-lg sm:text-xl tracking-tight tabular-nums ${textMap[tone] ?? "text-ink"}`}>
        {value}
      </p>
      {hint && <p className="mt-1 text-[10px] text-stone-400">{hint}</p>}
    </div>
  );
}

function ReconCard({
  label,
  value,
  color,
  highlight,
}: {
  label: string;
  value: string;
  color: string;
  highlight?: boolean;
}) {
  return (
    <div
      className={`rounded-lg border p-4 ${highlight ? "border-ink bg-parchment" : "border-sand bg-mist"}`}
    >
      <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-stone-500">
        {label}
      </p>
      <p className={`mt-1 font-sans font-bold text-lg sm:text-xl tracking-tight tabular-nums ${color}`}>{value}</p>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// Shared presentational components
// ═══════════════════════════════════════════════════════════════════════════════

const TONE_CLASSES: Record<string, { text: string; bg: string; bar: string }> =
  {
    lotus: { text: "text-lotus", bg: "bg-lotus/10", bar: "bg-lotus" },
    antique: { text: "text-antique", bg: "bg-antique/10", bar: "bg-antique" },
    jade: { text: "text-jade", bg: "bg-jade/10", bar: "bg-jade" },
    bronze: { text: "text-bronze", bg: "bg-bronze/10", bar: "bg-bronze" },
  };

// ─────────────────────────────────────────────────────────────────────────────
// Chart: Booking Pipeline (horizontal bar chart)
// ─────────────────────────────────────────────────────────────────────────────
// ─────────────────────────────────────────────────────────────────────────────
// Chart: Monthly Revenue & Deposit (grouped bars, last 6 months)
// ─────────────────────────────────────────────────────────────────────────────
function MonthlyFinanceChart({
  bookings,
}: {
  bookings: StaffBookingResponse[];
}) {
  const months = useMemo(() => {
    const now = new Date();
    const buckets: {
      key: string;
      label: string;
      revenue: number;
      deposit: number;
    }[] = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      buckets.push({
        key: `${d.getFullYear()}-${d.getMonth()}`,
        label: `T${d.getMonth() + 1}/${String(d.getFullYear()).slice(2)}`,
        revenue: 0,
        deposit: 0,
      });
    }
    const map = new Map(buckets.map((b) => [b.key, b]));
    for (const b of bookings) {
      if (["cancelled", "rejected", "draft"].includes(b.status)) continue;
      const d = new Date(b.createdAt);
      const bucket = map.get(`${d.getFullYear()}-${d.getMonth()}`);
      if (!bucket) continue;
      if (REVENUE_STATUSES.includes(b.status)) bucket.revenue += b.rentalTotal;
      bucket.deposit += b.depositTotal;
    }
    return buckets;
  }, [bookings]);

  const maxVal = Math.max(...months.flatMap((m) => [m.revenue, m.deposit]), 1);
  const current = months[months.length - 1];
  const previous = months[months.length - 2];
  const delta =
    previous.revenue > 0
      ? Math.round(
          ((current.revenue - previous.revenue) / previous.revenue) * 100,
        )
      : null;
  const hasData = months.some((m) => m.revenue > 0 || m.deposit > 0);

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-2xl text-ink">
            Doanh Thu & Tiền Cọc Theo Tháng
          </h2>
          <p className="text-sm text-stone-500">
            6 tháng gần nhất, tính theo thời điểm tạo đơn
          </p>
        </div>
        {delta !== null ? (
          <span
            className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold ${delta >= 0 ? "bg-jade/10 text-jade" : "bg-red-50 text-red-600"}`}
          >
            {delta >= 0 ? <TrendingUp className="h-4 w-4" /> : <TrendingDown className="h-4 w-4" />}
            {delta >= 0 ? "+" : ""}
            {delta}% so với tháng trước
          </span>
        ) : current.revenue > 0 ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-jade/10 px-3 py-1 text-xs font-semibold text-jade">
            <TrendingUp className="h-4 w-4" />
            Tháng trước chưa có doanh thu
          </span>
        ) : null}
      </div>

      <div className="mt-3 flex items-center gap-5 text-xs text-stone-500">
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-sm bg-lotus" />
          Doanh thu
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-sm bg-antique" />
          Tiền cọc
        </span>
      </div>

      {!hasData ? (
        <div className="flex h-56 items-center justify-center text-sm text-stone-400">
          Chưa có dữ liệu doanh thu trong 6 tháng gần nhất.
        </div>
      ) : (
        <div className="mt-6 flex items-end gap-2 sm:gap-3">
          {months.map((m, i) => {
            const isCurrent = i === months.length - 1;
            return (
              <div
                key={m.key}
                className={`flex flex-1 flex-col items-center gap-2 rounded-lg pb-2 pt-3 ${isCurrent ? "bg-parchment" : ""}`}
              >
                <div className="flex h-40 w-full items-end justify-center gap-1.5 px-2">
                  <div
                    title={`Doanh thu ${m.label}: ${formatVND(m.revenue)}`}
                    className="w-1/2 max-w-[26px] rounded-t-md bg-lotus transition-all duration-500 hover:bg-oxblood"
                    style={{
                      height: `${Math.max((m.revenue / maxVal) * 100, m.revenue > 0 ? 3 : 1)}%`,
                    }}
                  />
                  <div
                    title={`Tiền cọc ${m.label}: ${formatVND(m.deposit)}`}
                    className="w-1/2 max-w-[26px] rounded-t-md bg-antique transition-all duration-500 hover:bg-bronze"
                    style={{
                      height: `${Math.max((m.deposit / maxVal) * 100, m.deposit > 0 ? 3 : 1)}%`,
                    }}
                  />
                </div>
                <div className="text-center">
                  <p
                    className={`text-[11px] font-semibold uppercase tracking-wide ${isCurrent ? "text-lotus" : "text-stone-500"}`}
                  >
                    {m.label}
                  </p>
                  <p className="text-[11px] text-stone-400">
                    {m.revenue > 0 ? formatCompactVND(m.revenue) : "–"}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function BookingPipelineChart({
  countBy,
}: {
  countBy: (s: string[]) => number;
}) {
  const stages = [
    {
      label: "Chờ xử lý",
      statuses: ["pending_confirmation", "awaiting_payment"],
      color: "#d97706",
    },
    {
      label: "Đang chuẩn bị",
      statuses: ["paid", "preparing", "ready_for_pickup", "delivering"],
      color: "#7c3aed",
    },
    { label: "Đang thuê", statuses: ["renting"], color: "#c0392b" },
    {
      label: "Chờ kiểm tra",
      statuses: ["returned", "inspection_pending"],
      color: "#ea580c",
    },
    { label: "Hoàn thành", statuses: ["completed"], color: "#059669" },
  ];
  const values = stages.map((s) => countBy(s.statuses));
  const max = Math.max(...values, 1);

  return (
    <div className="space-y-3">
      {stages.map((stage, i) => {
        const pct = (values[i] / max) * 100;
        return (
          <div key={stage.label} className="flex items-center gap-3">
            <span className="w-28 flex-shrink-0 text-xs font-semibold text-stone-500 text-right leading-tight">
              {stage.label}
            </span>
            <div className="relative flex-1 h-7 rounded-md bg-stone-100 overflow-hidden">
              <div
                className="h-full rounded-md transition-all duration-500"
                style={{
                  width: `${pct}%`,
                  backgroundColor: stage.color,
                  minWidth: values[i] > 0 ? "2rem" : 0,
                }}
              />
              {values[i] > 0 && (
                <span
                  className="absolute inset-0 flex items-center pl-2 text-xs font-bold text-white mix-blend-luminosity"
                  style={{ color: "#fff" }}
                >
                  {values[i]}
                </span>
              )}
            </div>
            <span className="w-6 flex-shrink-0 text-xs font-bold text-stone-600 text-right">
              {values[i]}
            </span>
          </div>
        );
      })}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Chart: Asset Status Donut
// ─────────────────────────────────────────────────────────────────────────────
const DONUT_COLORS: Record<string, string> = {
  available: "#059669",
  reserved: "#d97706",
  rented: "#c0392b",
  inspection_pending: "#ea580c",
  laundry: "#0284c7",
  maintenance: "#7c3aed",
  damaged: "#dc2626",
  retired: "#9ca3af",
  lost: "#4b5563",
};

function AssetDonutChart({
  assetCounts,
  total,
}: {
  assetCounts: Record<string, number>;
  total: number;
}) {
  if (total === 0) {
    return (
      <div className="flex h-40 items-center justify-center text-sm text-stone-400">
        Chưa có tài sản nào.
      </div>
    );
  }
  const slices = Object.entries(assetCounts).filter(([, v]) => v > 0);
  const cx = 60;
  const cy = 60;
  const r = 50;
  const innerR = 32;
  let cumAngle = -Math.PI / 2;
  const paths: { d: string; color: string; label: string; count: number }[] =
    [];

  for (const [status, count] of slices) {
    const angle = (count / total) * 2 * Math.PI;
    const x1 = cx + r * Math.cos(cumAngle);
    const y1 = cy + r * Math.sin(cumAngle);
    const x2 = cx + r * Math.cos(cumAngle + angle);
    const y2 = cy + r * Math.sin(cumAngle + angle);
    const ix1 = cx + innerR * Math.cos(cumAngle);
    const iy1 = cy + innerR * Math.sin(cumAngle);
    const ix2 = cx + innerR * Math.cos(cumAngle + angle);
    const iy2 = cy + innerR * Math.sin(cumAngle + angle);
    const large = angle > Math.PI ? 1 : 0;
    const d = `M ${ix1} ${iy1} L ${x1} ${y1} A ${r} ${r} 0 ${large} 1 ${x2} ${y2} L ${ix2} ${iy2} A ${innerR} ${innerR} 0 ${large} 0 ${ix1} ${iy1} Z`;
    paths.push({
      d,
      color: DONUT_COLORS[status] ?? "#9ca3af",
      label: ASSET_STATUS_META[status]?.label ?? status,
      count,
    });
    cumAngle += angle;
  }

  return (
    <div className="flex items-center gap-4">
      <svg viewBox="0 0 120 120" className="w-28 h-28 flex-shrink-0">
        {paths.map((p, i) => (
          <path key={i} d={p.d} fill={p.color} />
        ))}
        <text
          x={cx}
          y={cy - 4}
          textAnchor="middle"
          className="text-lg font-bold"
          style={{ fontSize: 14, fontWeight: 700, fill: "#1c1c1c" }}
        >
          {total}
        </text>
        <text
          x={cx}
          y={cy + 10}
          textAnchor="middle"
          style={{ fontSize: 7, fill: "#78716c" }}
        >
          tài sản
        </text>
      </svg>
      <div className="flex-1 space-y-1.5">
        {paths.map((p, i) => (
          <div key={i} className="flex items-center justify-between text-xs">
            <div className="flex items-center gap-1.5">
              <span
                className="inline-block h-2.5 w-2.5 rounded-sm flex-shrink-0"
                style={{ backgroundColor: p.color }}
              />
              <span className="text-stone-600">{p.label}</span>
            </div>
            <span className="font-semibold text-ink">{p.count}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function QuickWorkItem({
  icon: Icon,
  label,
  value,
  tone,
  onClick,
}: {
  icon: LucideIcon;
  label: string;
  value: number;
  tone: "amber" | "orange" | "laundry" | "red";
  onClick: () => void;
}) {
  const chip = {
    amber: "bg-amber-50 text-amber-700",
    orange: "bg-orange-50 text-orange-700",
    laundry: "bg-sky-50 text-sky-700",
    red: "bg-red-50 text-red-700",
  }[tone];
  return (
    <button
      type="button"
      onClick={onClick}
      className="group flex w-full items-center gap-4 rounded-lg border border-sand bg-white p-4 text-left transition hover:-translate-y-0.5 hover:border-lotus/40 hover:shadow-sm"
    >
      <span
        className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-lg ${chip}`}
      >
        <Icon className="h-5 w-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-xs font-semibold uppercase tracking-[0.14em] text-stone-500">
          {label}
        </span>
        <span
          className={`mt-0.5 block font-sans font-bold text-2xl tracking-tight tabular-nums ${value > 0 ? "text-ink" : "text-stone-300"}`}
        >
          {value}
        </span>
      </span>
      {value > 0 && (
        <span className="rounded-full bg-lotus/10 px-2.5 py-0.5 text-[11px] font-semibold text-lotus">
          Cần xử lý
        </span>
      )}
      <ChevronRight className="h-4 w-4 text-stone-300 transition group-hover:translate-x-0.5 group-hover:text-lotus" />
    </button>
  );
}

function SnapshotCard({
  label,
  value,
  hint,
  icon: Icon,
  tone,
  progress,
}: {
  label: string;
  value: string;
  hint: string;
  icon: LucideIcon;
  tone: "lotus" | "antique" | "jade" | "bronze";
  progress?: number | null;
}) {
  const t = TONE_CLASSES[tone];
  return (
    <div className="relative overflow-hidden rounded-xl border border-sand bg-white p-6 shadow-xs">
      <div className="mb-4 flex items-start justify-between">
        <span className="text-sm font-semibold text-stone-500">{label}</span>
        <span className={`rounded-lg p-2 ${t.text} ${t.bg}`}><Icon className="h-5 w-5" /></span>
      </div>
      <div className="mb-2 font-sans font-bold text-2xl sm:text-3xl tracking-tight text-ink tabular-nums">{value}</div>
      {typeof progress === "number" ? (
        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-lotus/20">
          <div
            className={`h-full rounded-full ${t.bar}`}
            style={{ width: `${progress}%` }}
          />
        </div>
      ) : (
        <div className="text-sm text-stone-500">{hint}</div>
      )}
      {typeof progress === "number" && (
        <div className="mt-2 text-sm text-stone-500">{hint}</div>
      )}
    </div>
  );
}

const CELL_TONES: Record<string, { num: string; bg: string; border: string }> =
  {
    amber: {
      num: "text-amber-700",
      bg: "bg-amber-50",
      border: "border-[#fde6c8]",
    },
    purple: {
      num: "text-purple-700",
      bg: "bg-lotus/5",
      border: "border-[#e8e2ff]",
    },
    lotus: { num: "text-lotus", bg: "bg-lotus/10", border: "border-[#f7d2cd]" },
    orange: {
      num: "text-orange-700",
      bg: "bg-rose-50",
      border: "border-[#feddc6]",
    },
    jade: { num: "text-jade", bg: "bg-jade/10", border: "border-[#cfe7df]" },
  };

function StatusCell({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone: keyof typeof CELL_TONES;
}) {
  const t = CELL_TONES[tone];
  return (
    <div
      className={`flex flex-col items-center justify-center rounded-lg border p-4 ${t.bg} ${t.border}`}
    >
      <span className={`font-sans font-bold text-2xl tracking-tight tabular-nums ${t.num}`}>{value}</span>
      <span
        className={`mt-1 text-center text-xs font-semibold uppercase ${t.num}`}
      >
        {label}
      </span>
    </div>
  );
}

function ShortcutButton({
  icon: Icon,
  label,
  badge,
  tone,
  onClick,
}: {
  icon: LucideIcon;
  label: string;
  badge?: number;
  tone: "bronze" | "jade" | "antique";
  onClick: () => void;
}) {
  const hover = {
    bronze: "hover:border-bronze",
    jade: "hover:border-jade",
    antique: "hover:border-antique",
  }[tone];
  return (
    <button
      type="button"
      onClick={onClick}
      className={`group flex w-full items-center justify-between rounded-lg border border-sand p-4 transition hover:bg-mist ${hover}`}
    >
      <div className="flex items-center gap-3">
        <div
          className={`rounded-md bg-bronze/10 p-2 ${TONE_CLASSES[tone].text} transition group-hover:bg-current`}
        >
          <Icon className="h-5 w-5" />
        </div>
        <span className="text-sm font-semibold text-ink">{label}</span>
      </div>
      <div className="flex items-center gap-2">
        {typeof badge === "number" && badge > 0 && (
          <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-amber-500 px-1 text-xs text-white">
            {badge}
          </span>
        )}
        <ArrowRight className="h-4 w-4 text-stone-400 group-hover:text-current" />
      </div>
    </button>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// TAB: Refunds (Duyệt hoàn cọc)
// ═══════════════════════════════════════════════════════════════════════════════

function RefundCard({
  refund,
  approvingId,
  handleApproveRefund,
  handleRejectRefund,
  onViewInspection,
}: {
  refund: any;
  approvingId: string | null;
  handleApproveRefund: (
    id: string,
    proofImageUrl: string,
    approveNote: string,
  ) => void;
  handleRejectRefund: (id: string, reason: string) => void;
  onViewInspection?: (bookingId: string) => void;
}) {
  const [proofImageUrl, setProofImageUrl] = useState("");
  const [approveNote, setApproveNote] = useState("");
  const [uploadingProof, setUploadingProof] = useState(false);
  const [proofError, setProofError] = useState<string | null>(null);
  const [showRejectConfirm, setShowRejectConfirm] = useState(false);
  const isBankTransfer = refund.refundMethod === "bank_transfer";
  const bankDetailsComplete =
    !isBankTransfer || Boolean(refund.bankDetailsComplete);
  const isZeroRefund = Number(refund.amount) === 0;
  const canApprove =
    isZeroRefund || !isBankTransfer || (bankDetailsComplete && Boolean(proofImageUrl.trim()));

  return (
    <div className="overflow-hidden rounded-xl border border-sand bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-sand bg-mist px-6 py-3">
        <div className="flex items-center gap-3">
          <span className="font-semibold text-ink">
            {refund.bookingId.slice(0, 8).toUpperCase()}
          </span>
          <span className="rounded-full px-3 py-1 text-xs font-semibold uppercase tracking-[0.14em] bg-yellow-100 text-yellow-700">
            Chờ duyệt
          </span>
          <span
            className={`rounded-full px-3 py-1 text-xs font-semibold uppercase tracking-[0.14em] ${isBankTransfer ? "bg-lotus/10 text-lotus" : "bg-jade/10 text-jade"}`}
          >
            {isBankTransfer ? "Chuyển khoản" : "Tiền mặt"}
          </span>
        </div>
        <span className="text-xs text-stone-400">
          Yêu cầu lúc {new Date(refund.createdAt).toLocaleString("vi-VN")}
        </span>
      </div>

      <div className="grid gap-6 p-6 sm:grid-cols-2">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-stone-500">
            Khách hàng
          </p>
          <p className="mt-1 font-medium text-ink">
            {refund.booking.customerName ?? "—"}
          </p>
          {refund.booking.customerPhone && (
            <p className="text-sm text-stone-500">
              {refund.booking.customerPhone}
            </p>
          )}
        </div>
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-stone-500">
            Số tiền hoàn
          </p>
          <p className="mt-1 font-sans font-bold text-2xl tracking-tight text-jade tabular-nums">
            {formatVND(refund.amount)}
          </p>
          <p className="text-sm text-stone-500 tabular-nums">
            Cọc: {formatVND(refund.booking.depositTotal)} — Phạt:{" "}
            {formatVND(refund.booking.penaltyTotal)}
          </p>
          <div className="mt-2.5">
            <button
              type="button"
              onClick={() => onViewInspection?.(refund.bookingId)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-sand bg-mist px-3 py-1.5 text-xs font-semibold text-stone-700 hover:border-lotus hover:text-lotus transition shadow-sm"
            >
              <FileText className="h-3.5 w-3.5 text-lotus" />
              <span>
                {Number(refund.booking.penaltyTotal) > 0
                  ? `Xem biên bản phạt (${formatVND(refund.booking.penaltyTotal)})`
                  : "Xem biên bản kiểm tra đồ"}
              </span>
            </button>
          </div>
        </div>
      </div>

      {(refund.booking.items?.length ?? 0) > 0 && (
        <div className="border-t border-sand px-6 py-4">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-stone-500 mb-3">
            Trang phục
          </p>
          <div className="flex flex-wrap gap-4">
            {refund.booking.items.map((item: any) => (
              <div
                key={item.id}
                className="flex items-center gap-3 rounded-lg border border-sand bg-mist/50 p-2 pr-4"
              >
                {item.imageUrl ? (
                  <img
                    src={item.imageUrl}
                    alt={item.garmentName ?? "Trang phục"}
                    className="h-14 w-14 rounded-md object-cover"
                  />
                ) : (
                  <div className="flex h-14 w-14 items-center justify-center rounded-md bg-stone-100 text-stone-400">
                    <Shirt className="h-6 w-6 text-stone-400" />
                  </div>
                )}
                <div>
                  <p className="text-sm font-medium text-ink">
                    {item.garmentName ?? "—"}
                  </p>
                  {item.sizeLabel && (
                    <p className="text-xs text-stone-500">
                      Size: {item.sizeLabel}
                    </p>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {isBankTransfer ? (
        <div className="border-t border-sand bg-mist px-6 py-4">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-stone-500 mb-3">
            Thông tin chuyển khoản
          </p>
          {!bankDetailsComplete && (
            <div className="mb-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
              Chờ nhân viên bổ sung đầy đủ thông tin ngân hàng trước khi Quản lý
              duyệt hoàn cọc.
            </div>
          )}
          <div className="grid gap-3 sm:grid-cols-3 text-sm">
            <div>
              <span className="text-stone-500">Ngân hàng: </span>
              <span className="font-medium text-ink">
                {refund.bankName ?? "—"}
              </span>
            </div>
            <div>
              <span className="text-stone-500">Số TK: </span>
              <span className="font-medium text-ink">
                {refund.bankAccountNumber ?? "—"}
              </span>
            </div>
            <div>
              <span className="text-stone-500">Chủ TK: </span>
              <span className="font-medium text-ink">
                {refund.bankAccountHolder ?? "—"}
              </span>
            </div>
          </div>
        </div>
      ) : (
        <div className="border-t border-sand bg-mist px-6 py-4">
          <p className="text-sm text-stone-500">
            Nhân viên hoàn cọc{" "}
            <strong className="text-ink">tiền mặt tại quầy</strong> — duyệt để
            xác nhận đã chi tiền và hoàn tất đơn.
          </p>
        </div>
      )}

      <div className="border-t border-sand px-6 py-4 space-y-4">
        {isBankTransfer && (
          <div>
            <label className="mb-2 block text-sm font-semibold text-stone-500">
              Ảnh bill chuyển khoản
            </label>
            <div className="flex flex-wrap items-center gap-4">
              <label
                className={`inline-flex cursor-pointer items-center gap-2 rounded-lg border border-sand px-4 py-2.5 text-sm font-semibold text-stone-600 transition hover:border-antique hover:text-antique ${uploadingProof || !bankDetailsComplete ? "pointer-events-none opacity-50" : ""}`}
              >
                <Upload className="h-4 w-4" />
                {uploadingProof
                  ? "Đang tải ảnh..."
                  : proofImageUrl
                    ? "Chọn ảnh khác"
                    : "Tải ảnh bill từ máy"}
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  disabled={uploadingProof || !bankDetailsComplete}
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (!file) return;
                    setProofError(null);
                    setUploadingProof(true);
                    try {
                      const url = await uploadFile(file, "refund-proof");
                      setProofImageUrl(url);
                    } catch {
                      setProofError("Tải ảnh thất bại. Vui lòng thử lại.");
                    } finally {
                      setUploadingProof(false);
                    }
                  }}
                />
              </label>
              {proofImageUrl && (
                <a
                  href={proofImageUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="block"
                >
                  <img
                    src={proofImageUrl}
                    alt="Bill chuyển khoản"
                    className="h-20 rounded-lg border border-sand object-cover"
                  />
                </a>
              )}
            </div>
            {proofError && (
              <p className="mt-2 text-sm text-red-600">{proofError}</p>
            )}
          </div>
        )}
        <div>
          <label className="mb-2 block text-sm font-semibold text-stone-500">
            Ghi chú (tuỳ chọn)
          </label>
          <input
            className="w-full rounded-lg border border-sand px-3 py-2 text-sm outline-none focus:border-antique"
            placeholder="Ghi chú nội bộ..."
            value={approveNote}
            onChange={(e) => setApproveNote(e.target.value)}
          />
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          {/* Mọi yêu cầu hoàn cọc (kể cả tiền mặt) đều nhắn được với khách;
              trang chat tự get-or-create conversation nếu khách chưa từng chat. */}
          <a
            href={
              refund.booking.customerId
                ? `/chat?customer=${refund.booking.customerId}&booking=${refund.bookingId}`
                : "/chat"
            }
            className="inline-flex items-center gap-2 rounded-lg border border-sand px-5 py-3 text-sm font-semibold text-stone-600 transition hover:border-lotus hover:text-lotus"
          >
            <MessageSquare className="h-4 w-4" />
            Nhắn tin
          </a>
          {showRejectConfirm ? (
            <div className="flex items-center gap-2">
              <span className="text-sm text-stone-500">
                Từ chối yêu cầu này?
              </span>
              <button
                type="button"
                disabled={approvingId === refund.id}
                onClick={() => {
                  setShowRejectConfirm(false);
                  handleRejectRefund(refund.id, approveNote);
                }}
                className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-red-700 disabled:opacity-50"
              >
                Xác nhận từ chối
              </button>
              <button
                type="button"
                onClick={() => setShowRejectConfirm(false)}
                className="rounded-lg border border-sand px-4 py-2 text-sm font-semibold text-stone-600 transition hover:bg-stone-50"
              >
                Huỷ
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={approvingId === refund.id}
              onClick={() => setShowRejectConfirm(true)}
              className="rounded-lg border border-red-200 px-5 py-3 text-sm font-semibold text-red-600 transition hover:bg-red-50 disabled:opacity-50"
            >
              Từ chối
            </button>
          )}
          <button
            type="button"
            disabled={
              approvingId === refund.id || uploadingProof || !canApprove
            }
            onClick={() =>
              handleApproveRefund(refund.id, proofImageUrl, approveNote)
            }
            className="rounded-lg bg-jade px-6 py-3 text-sm font-semibold text-white transition hover:bg-forest disabled:opacity-50"
          >
            {approvingId === refund.id
              ? "Đang xử lý..."
              : isZeroRefund
                ? "Xác nhận duyệt khấu trừ 100% cọc"
                : !bankDetailsComplete
                  ? "Chờ bổ sung thông tin ngân hàng"
                  : `Duyệt hoàn cọc ${formatVND(refund.amount)}`}
          </button>
        </div>
      </div>
    </div>
  );
}

function RefundsTab({
  pendingRefunds,
  loadingRefunds,
  handleApproveRefund,
  handleRejectRefund,
  approvingId,
  onViewInspection,
}: {
  pendingRefunds: any[];
  loadingRefunds: boolean;
  handleApproveRefund: (
    id: string,
    proofImageUrl: string,
    approveNote: string,
  ) => void;
  handleRejectRefund: (id: string, reason: string) => void;
  approvingId: string | null;
  onViewInspection?: (bookingId: string) => void;
}) {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 5;

  useEffect(() => {
    setPage(1);
  }, [search]);

  const query = search.trim().replace(/^#/, "").toLowerCase();
  const filteredRefunds = query
    ? pendingRefunds.filter(
        (r) =>
          r.bookingId.toLowerCase().includes(query) ||
          (r.booking?.customerName ?? "").toLowerCase().includes(query),
      )
    : pendingRefunds;

  const paginatedRefunds = useMemo(() => {
    const start = (page - 1) * PAGE_SIZE;
    return filteredRefunds.slice(start, start + PAGE_SIZE);
  }, [filteredRefunds, page]);

  return (
    <div className="space-y-6">
      {!loadingRefunds && pendingRefunds.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sand bg-white p-4 shadow-sm">
          <div className="relative flex-1 min-w-[240px] max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-stone-400" />
            <input
              className="w-full rounded-lg border border-sand bg-mist/60 py-2.5 pl-10 pr-3 text-sm outline-none focus:border-antique focus:bg-white"
              placeholder="Tìm theo mã đơn hoặc tên khách..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <span className="text-xs sm:text-sm font-medium text-stone-600 bg-sand/30 px-3 py-1.5 rounded-lg">
            Hiển thị {filteredRefunds.length > 0 ? (page - 1) * PAGE_SIZE + 1 : 0} -{" "}
            {Math.min(page * PAGE_SIZE, filteredRefunds.length)} trong{" "}
            <span className="font-semibold text-lotus">{filteredRefunds.length}</span> yêu cầu chờ duyệt
          </span>
        </div>
      )}
      {loadingRefunds ? (
        <div className="py-20 text-center text-stone-400">
          Đang tải danh sách hoàn cọc...
        </div>
      ) : pendingRefunds.length === 0 ? (
        <div className="py-20 text-center text-stone-400">
          <CheckCircle2 className="mb-4 block mx-auto h-12 w-12 text-stone-200" />
          Không có yêu cầu hoàn cọc nào đang chờ duyệt.
        </div>
      ) : filteredRefunds.length === 0 ? (
        <div className="py-20 text-center text-stone-400">
          Không tìm thấy yêu cầu hoàn cọc phù hợp với &ldquo;{search.trim()}
          &rdquo;.
        </div>
      ) : (
        <>
          <div className="space-y-6">
            {paginatedRefunds.map((refund) => (
              <RefundCard
                key={refund.id}
                refund={refund}
                approvingId={approvingId}
                handleApproveRefund={handleApproveRefund}
                handleRejectRefund={handleRejectRefund}
                onViewInspection={onViewInspection}
              />
            ))}
          </div>

          <Pagination
            currentPage={page}
            totalItems={filteredRefunds.length}
            pageSize={PAGE_SIZE}
            onPageChange={setPage}
            itemLabel="yêu cầu hoàn cọc"
            className="rounded-xl border border-sand bg-white shadow-sm"
          />
        </>
      )}
    </div>
  );
}
function RejectedHandoversTab({
  bookings,
  showToast,
  onRecover,
}: {
  bookings: StaffBookingResponse[];
  showToast?: (type: "success" | "error", message: string) => void;
  onRecover: (id: string, payload: HandoverRecoveryPayload) => Promise<void>;
}) {
  const [selectedBooking, setSelectedBooking] =
    useState<StaffBookingResponse | null>(null);
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [lightboxState, setLightboxState] = useState<{ urls: string[]; index: number } | null>(null);
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 6;

  const paginatedBookings = useMemo(() => {
    const start = (page - 1) * PAGE_SIZE;
    return bookings.slice(start, start + PAGE_SIZE);
  }, [bookings, page]);

  const handleSubmit = async () => {
    if (!selectedBooking) return;
    if (!reason.trim())
      return showToast?.("error", "Vui lòng nhập lý do xử lý");
    const payload: HandoverRecoveryPayload = {
      action: "cancel",
      reason: reason.trim(),
      expectedDecidedAt: selectedBooking.handover?.decidedAt!,
    };
    setSubmitting(true);
    await onRecover(selectedBooking.id, payload);
    setSubmitting(false);
    setSelectedBooking(null);
    setReason("");
  };

  return (
    <div className="space-y-6">
      {bookings.length === 0 ? (
        <div className="py-20 text-center text-stone-400">
          <CheckCircle2 className="mb-4 block mx-auto h-12 w-12 text-stone-200" />
          Không có biên bản bàn giao nào bị từ chối.
        </div>
      ) : (
        <>
          <div className="space-y-4">
            {paginatedBookings.map((booking) => (
              <div
                key={booking.id}
                className="rounded-xl border border-red-200 bg-white p-5 shadow-sm"
              >
                <div className="flex items-start justify-between">
                  <div>
                    <h3 className="text-lg text-ink">
                      Đơn {booking.id.split("-")[0].toUpperCase()}
                    </h3>
                    <p className="text-sm text-stone-500">
                      Khách hàng: {booking.customerName}
                    </p>
                    <p className="text-sm text-red-600 mt-2 font-medium">
                      Lý do từ chối: {booking.handover?.note || "Không rõ"}
                    </p>
                    {booking.handover?.deliveryFailureReason && (
                      <p className="text-xs font-semibold text-amber-800 mt-1">
                        Phân loại:{" "}
                        {booking.handover.deliveryFailureReason === "carrier_issue"
                          ? "Lỗi vận chuyển / Kiện hư hỏng trên đường (Hoàn 100% gồm phí ship)"
                          : "Khách từ chối nhận / Bom hàng (Trừ phí ship)"}
                      </p>
                    )}
                    {(() => {
                      const garmentMedia = booking.handover?.images ?? [];
                      const packageMedia = booking.handover?.deliveryPackageImages ?? [];
                      const combined = [...garmentMedia, ...packageMedia];
                      if (combined.length === 0) return null;
                      return (
                        <div className="mt-3 space-y-2">
                          {garmentMedia.length > 0 && (
                            <div>
                              <p className="text-[11px] font-semibold text-stone-500">
                                Ảnh / Video xuất kho ({garmentMedia.length})
                              </p>
                              <div className="mt-1 flex flex-wrap gap-2">
                                {garmentMedia.map((url: string, i: number) => (
                                  <MediaThumbnailButton
                                    key={`garment-${i}`}
                                    url={url}
                                    alt={`Ảnh xuất kho ${i + 1}`}
                                    onClick={() => setLightboxState({ urls: combined, index: i })}
                                    className="h-20 w-20 rounded-lg border border-sand bg-mist"
                                  />
                                ))}
                              </div>
                            </div>
                          )}
                          {packageMedia.length > 0 && (
                            <div>
                              <p className="text-[11px] font-semibold text-red-700">
                                Ảnh / Video kiện shipper giao thất bại ({packageMedia.length})
                              </p>
                              <div className="mt-1 flex flex-wrap gap-2">
                                {packageMedia.map((url: string, i: number) => (
                                  <MediaThumbnailButton
                                    key={`pkg-${i}`}
                                    url={url}
                                    alt={`Ảnh kiện shipper ${i + 1}`}
                                    onClick={() =>
                                      setLightboxState({ urls: combined, index: garmentMedia.length + i })
                                    }
                                    className="h-20 w-20 rounded-lg border border-red-300 bg-mist"
                                  />
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })()}
                  </div>
                  <button
                    onClick={() => {
                      setSelectedBooking(booking);
                      setReason("");
                    }}
                    className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700"
                  >
                    Xử lý
                  </button>
                </div>
              </div>
            ))}
          </div>

          <Pagination
            currentPage={page}
            totalItems={bookings.length}
            pageSize={PAGE_SIZE}
            onPageChange={setPage}
            itemLabel="biên bản từ chối"
            className="rounded-xl border border-sand bg-white shadow-sm"
          />
        </>
      )}

      {selectedBooking && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/50 p-4 backdrop-blur-sm">
          <div className="w-full max-w-2xl rounded-2xl bg-white p-6 shadow-xl max-h-[90vh] overflow-y-auto">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-xl text-ink">
                Xử lý từ chối - Đơn{" "}
                {selectedBooking.id.split("-")[0].toUpperCase()}
              </h3>
              <button
                onClick={() => setSelectedBooking(null)}
                className="text-stone-400 hover:text-ink"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mb-4">
              <div className="flex items-center justify-between mb-1">
                <label className="block text-sm font-medium text-ink">
                  Lý do/Ghi chú xử lý
                </label>
                <span className="text-xs text-stone-400">{reason.trim().length}/1000</span>
              </div>
              <textarea
                className="w-full rounded-lg border border-sand p-3 text-sm focus:border-lotus outline-none"
                rows={3}
                maxLength={1000}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Nhập ghi chú hoặc lý do xử lý..."
              />
            </div>

            <div className="mb-6 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700 space-y-1">
              <p>
                Đơn sẽ bị <strong>huỷ toàn bộ</strong> và tạo phiếu hoàn tiền theo chính sách:
              </p>
              {(() => {
                const failureCode = selectedBooking.handover?.deliveryFailureReason;
                const excludeShipping =
                  selectedBooking.pickupMethod === "delivery" &&
                  (failureCode
                    ? failureCode === "customer_refused"
                    : selectedBooking.handover?.conditionBeforeRental === "GOOD");

                if (excludeShipping) {
                  return (
                    <p className="font-semibold">
                      • Khách từ chối nhận / Đổi ý (kiện nguyên vẹn): Hoàn tiền thuê + tiền cọc,{" "}
                      <u>KHÔNG hoàn phí vận chuyển giao đi</u> (
                      {Number(selectedBooking.shippingFee ?? 0).toLocaleString("vi-VN")}đ).
                    </p>
                  );
                }
                return (
                  <p className="font-semibold">
                    • {failureCode === "carrier_issue" ? "Lỗi vận chuyển / Kiện hư hỏng trên đường" : "Hàng lỗi / Nhận tại shop"}: Hoàn 100% toàn bộ số tiền đã thanh toán (bao gồm cả phí ship nếu có).
                  </p>
                );
              })()}
            </div>

            <div className="flex justify-end gap-3 pt-4 border-t border-sand">
              <button
                onClick={() => setSelectedBooking(null)}
                className="rounded-lg border border-sand px-4 py-2 text-sm font-medium hover:bg-stone-50"
              >
                Hủy
              </button>
              <button
                onClick={handleSubmit}
                disabled={submitting}
                className="rounded-lg bg-lotus px-6 py-2 text-sm font-medium text-white hover:bg-oxblood disabled:opacity-50"
              >
                {submitting ? "Đang xử lý..." : "Xác nhận"}
              </button>
            </div>
          </div>
        </div>
      )}
      <MediaLightbox
        urls={lightboxState?.urls ?? []}
        activeIndex={lightboxState?.index ?? null}
        onClose={() => setLightboxState(null)}
        onChangeIndex={(nextIndex) =>
          setLightboxState((prev) => (prev ? { ...prev, index: nextIndex } : null))
        }
      />
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// TAB: DUYỆT PHẠT HƯ HẠI (Manager Penalty Approval)
// Phê duyệt các biên bản kiểm tra có tiền phạt vượt 30% tiền cọc hoặc vượt cọc
// ─────────────────────────────────────────────────────────────────────────────

function PenaltyReviewTab({
  pendingApprovals,
  loading,
  onApprove,
  onReject,
  actioningId,
  onRefresh,
  onViewInspection,
}: {
  pendingApprovals: PendingApprovalEntry[];
  loading: boolean;
  onApprove: (
    sessionId: string,
    payload: {
      findings?: { id: string; penaltyAmount: number; description?: string }[];
      totalPenaltyOverride?: number;
      note: string;
    },
  ) => Promise<boolean>;
  onReject: (sessionId: string, reason: string) => Promise<boolean>;
  actioningId: string | null;
  onRefresh: () => void;
  onViewInspection?: (bookingId: string, sessionId?: string) => void;
}) {
  const [search, setSearch] = useState("");
  const [selectedForApprove, setSelectedForApprove] = useState<PendingApprovalEntry | null>(null);
  const [selectedForReject, setSelectedForReject] = useState<PendingApprovalEntry | null>(null);
  const [viewingPhotoUrl, setViewingPhotoUrl] = useState<string | null>(null);

  // State form duyệt
  const [findingAdjustments, setFindingAdjustments] = useState<Record<string, number>>({});
  const [totalOverrideStr, setTotalOverrideStr] = useState("");
  const [approveNote, setApproveNote] = useState("");
  const [submittingApprove, setSubmittingApprove] = useState(false);

  // State form từ chối
  const [rejectReason, setRejectReason] = useState("");
  const [submittingReject, setSubmittingReject] = useState(false);

  // Khởi tạo form khi chọn biên bản để duyệt
  function openApproveModal(item: PendingApprovalEntry) {
    setSelectedForApprove(item);
    const initialAdjustments: Record<string, number> = {};
    (item.findings || []).forEach((f) => {
      initialAdjustments[f.id] = Number(f.penaltyAmount) || 0;
    });
    setFindingAdjustments(initialAdjustments);
    setTotalOverrideStr("");
    setApproveNote(`Đã kiểm tra bằng chứng hình ảnh & xác nhận mức bồi thường hư hại cho đơn.`);
  }

  function openRejectModal(item: PendingApprovalEntry) {
    setSelectedForReject(item);
    setRejectReason("");
  }

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return pendingApprovals;
    return pendingApprovals.filter((item) => {
      const garmentName = item.asset?.garment?.name || "";
      const assetCode = item.asset?.assetCode || "";
      const customerName = item.customerName || "";
      const inspectorName = item.inspector?.fullName || "";
      const bookingCode = item.bookingId || "";
      return (
        garmentName.toLowerCase().includes(q) ||
        assetCode.toLowerCase().includes(q) ||
        customerName.toLowerCase().includes(q) ||
        inspectorName.toLowerCase().includes(q) ||
        bookingCode.toLowerCase().includes(q)
      );
    });
  }, [pendingApprovals, search]);

  // Thống kê nhanh
  const totalPendingCount = pendingApprovals.length;
  const totalProposedPenalty = pendingApprovals.reduce((s, it) => s + (Number(it.totalPenalty) || 0), 0);
  const totalDepositInRisk = pendingApprovals.reduce((s, it) => s + (Number(it.depositAmount) || 0), 0);

  // Tính tổng tiền phạt trong modal duyệt
  const calculatedApproveTotal = useMemo(() => {
    if (totalOverrideStr.trim() !== "") {
      const parsed = parseFloat(totalOverrideStr);
      return isNaN(parsed) ? 0 : parsed;
    }
    return Object.values(findingAdjustments).reduce((sum, val) => sum + (Number(val) || 0), 0);
  }, [findingAdjustments, totalOverrideStr]);

  const severityMeta: Record<string, { label: string; badge: string }> = {
    low: { label: "Nhẹ", badge: "bg-blue-100 text-blue-800 border-blue-200" },
    minor: { label: "Nhẹ", badge: "bg-blue-100 text-blue-800 border-blue-200" },
    medium: { label: "Trung bình", badge: "bg-amber-100 text-amber-800 border-amber-300" },
    moderate: { label: "Trung bình", badge: "bg-amber-100 text-amber-800 border-amber-300" },
    high: { label: "Nặng", badge: "bg-orange-100 text-orange-800 border-orange-300" },
    severe: { label: "Nghiêm trọng", badge: "bg-red-100 text-red-800 border-red-300 font-semibold" },
    critical: { label: "Nghiêm trọng", badge: "bg-rose-200 text-rose-900 border-rose-400 font-semibold" },
  };

  const assetStatusLabels: Record<string, string> = {
    laundry: "Chuyển Giặt Sấy",
    maintenance: "Chuyển Bảo Trì / Sửa Chữa",
    damaged: "Báo Hỏng Nặng",
    retired: "Ngừng Kinh Doanh",
  };

  return (
    <div className="space-y-6">
      {/* Thẻ thống kê & Banner hướng dẫn */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-sand bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-stone-500">Chờ phê duyệt</span>
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-50 text-amber-700">
              <ShieldAlert className="h-5 w-5" />
            </span>
          </div>
          <p className="mt-3 text-3xl font-bold text-stone-900">{totalPendingCount}</p>
          <p className="mt-1 text-xs text-amber-700">Biên bản phạt &gt; 30% tiền cọc hoặc vượt cọc</p>
        </div>

        <div className="rounded-2xl border border-sand bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-stone-500">Tổng phạt đề xuất</span>
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-red-50 text-red-700">
              <AlertTriangle className="h-5 w-5" />
            </span>
          </div>
          <p className="mt-3 text-3xl font-bold text-red-700">
            {totalProposedPenalty.toLocaleString("vi-VN")}đ
          </p>
          <p className="mt-1 text-xs text-stone-500">Mức phạt hệ thống/nhân viên đề xuất</p>
        </div>

        <div className="rounded-2xl border border-sand bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-stone-500">Tổng tiền cọc liên quan</span>
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-stone-100 text-stone-700">
              <CheckCircle2 className="h-5 w-5" />
            </span>
          </div>
          <p className="mt-3 text-3xl font-bold text-stone-800">
            {totalDepositInRisk.toLocaleString("vi-VN")}đ
          </p>
          <p className="mt-1 text-xs text-stone-500">Tiền cọc của các món đồ liên quan</p>
        </div>
      </div>

      {/* Thanh công cụ: Tìm kiếm & Làm mới */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm theo mã tài sản, tên đồ, khách hàng, nhân viên..."
            className="w-full rounded-xl border border-sand bg-white py-2.5 pl-10 pr-4 text-sm text-stone-800 placeholder-stone-400 transition focus:border-lotus focus:outline-none focus:ring-1 focus:ring-lotus"
          />
        </div>
        <button
          type="button"
          onClick={onRefresh}
          className="inline-flex items-center gap-2 rounded-xl border border-sand bg-white px-4 py-2.5 text-sm font-semibold text-stone-700 transition hover:bg-stone-50"
        >
          <RotateCcw className="h-4 w-4" />
          Làm mới danh sách
        </button>
      </div>

      {/* Danh sách biên bản chờ duyệt */}
      {loading ? (
        <div className="py-20 text-center text-stone-400">
          <div className="inline-block h-8 w-8 animate-spin rounded-full border-4 border-solid border-lotus border-r-transparent align-[-0.125em]" />
          <p className="mt-3 text-sm">Đang tải danh sách biên bản chờ duyệt...</p>
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="rounded-2xl border border-sand bg-white py-16 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-jade/10 text-forest">
            <CheckCircle2 className="h-7 w-7" />
          </div>
          <h3 className="mt-4 text-base font-semibold text-stone-900">Không có biên bản nào cần duyệt</h3>
          <p className="mt-1 text-sm text-stone-500 max-w-md mx-auto">
            Hiện tại không có biên bản kiểm tra nào có mức phạt vượt 30% tiền cọc. Mọi biên bản thông thường đã được nhân viên tự xử lý theo quy định.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredItems.map((item) => {
            const isExcessDeposit = item.totalPenalty > item.depositAmount;
            const excessAmount = Math.max(0, item.totalPenalty - item.depositAmount);
            const ratioPercent = Math.round((item.penaltyRatio || 0) * 100);
            const isActioning = actioningId === item.id;

            return (
              <div
                key={item.id}
                className="overflow-hidden rounded-2xl border border-amber-200/80 bg-white shadow-sm transition hover:shadow-md"
              >
                {/* Header của thẻ */}
                <div className="border-b border-amber-100 bg-amber-50/50 px-6 py-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="font-mono text-xs font-bold uppercase tracking-wider text-stone-700 bg-white border border-sand px-2.5 py-1 rounded-lg">
                      Đơn {item.bookingId.slice(0, 8)}
                    </span>
                    <span className="text-sm font-semibold text-stone-900">
                      Khách hàng: {item.customerName || "Khách hàng"}
                    </span>
                    <span className="text-xs text-stone-500">
                      • Nhân viên kiểm tra: <span className="font-medium text-stone-700">{item.inspector?.fullName || "Staff"}</span>
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    {isExcessDeposit ? (
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-red-300 bg-red-100 px-3 py-1 text-xs font-bold text-red-800">
                        <AlertTriangle className="h-3.5 w-3.5" />
                        Phạt vượt cọc ({ratioPercent}%)
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-amber-100 px-3 py-1 text-xs font-bold text-amber-800">
                        <AlertTriangle className="h-3.5 w-3.5" />
                        Phạt vượt 30% cọc ({ratioPercent}%)
                      </span>
                    )}
                  </div>
                </div>

                {/* Nội dung thông tin chính */}
                <div className="p-6">
                  <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
                    {/* Cột 1: Thông tin trang phục & Hướng xử lý */}
                    <div className="space-y-3 lg:col-span-1 border-b lg:border-b-0 lg:border-r border-sand/60 pb-5 lg:pb-0 lg:pr-6">
                      <div className="flex items-start gap-3">
                        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-lotus/10 text-lotus">
                          <Shirt className="h-6 w-6" />
                        </div>
                        <div>
                          <h4 className="font-semibold text-stone-900">
                            {item.asset?.garment?.name || "Trang phục"}
                          </h4>
                          <p className="text-xs font-mono text-stone-500 mt-0.5">
                            Mã: <span className="font-bold text-stone-700">{item.asset?.assetCode}</span>
                            {item.asset?.garment?.sizeLabel && (
                              <span className="ml-2 font-sans font-medium text-stone-600">
                                (Size {item.asset?.garment?.sizeLabel})
                              </span>
                            )}
                          </p>
                        </div>
                      </div>

                      <div className="rounded-xl bg-stone-50 p-3 text-xs space-y-1.5 text-stone-600">
                        <div>
                          <span className="text-stone-400">Hướng điều phối sau kiểm tra:</span>{" "}
                          <span className="font-semibold text-stone-800">
                            {assetStatusLabels[item.finalAssetStatus] || item.finalAssetStatus}
                          </span>
                        </div>
                        {item.note && (
                          <div>
                            <span className="text-stone-400">Ghi chú của nhân viên:</span>{" "}
                            <span className="text-stone-700 italic">&quot;{item.note}&quot;</span>
                          </div>
                        )}
                        <div>
                          <span className="text-stone-400">Thời gian tạo biên bản:</span>{" "}
                          <span className="text-stone-700 font-mono">
                            {new Date(item.createdAt).toLocaleString("vi-VN")}
                          </span>
                        </div>
                      </div>

                      {/* Ảnh bàn giao (Lớp 1) & Ảnh khách gửi trả (Lớp 2) */}
                      {item.handoverImages && item.handoverImages.length > 0 && (
                        <div>
                          <p className="text-xs font-semibold text-jade mb-2">
                            Ảnh bàn giao lúc đi (Lớp 1):
                          </p>
                          <div className="flex flex-wrap gap-2">
                            {item.handoverImages.map((url, idx) => (
                              <button
                                key={`pr-l1-${idx}-${url}`}
                                type="button"
                                onClick={() => setViewingPhotoUrl(url)}
                                className="group relative h-16 w-16 overflow-hidden rounded-lg border border-jade/40 transition hover:border-jade hover:opacity-90"
                              >
                                <img src={url} alt={`Bàn giao ${idx + 1}`} className="h-full w-full object-cover" />
                                <span className="absolute inset-0 flex items-center justify-center bg-black/30 opacity-0 transition group-hover:opacity-100">
                                  <Eye className="h-4 w-4 text-white" />
                                </span>
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      {item.customerReturnEvidence && item.customerReturnEvidence.images.length > 0 && (
                        <div>
                          <p className="text-xs font-semibold text-emerald-800 mb-1">
                            Ảnh khách chụp trước khi gửi trả (Lớp 2):
                          </p>
                          {(item.customerReturnEvidence.carrierName || item.customerReturnEvidence.trackingCode) && (
                            <p className="text-[11px] text-emerald-700 mb-2">
                              {item.customerReturnEvidence.carrierName ?? "Vận chuyển"}
                              {item.customerReturnEvidence.trackingCode ? ` · ${item.customerReturnEvidence.trackingCode}` : ""}
                            </p>
                          )}
                          <div className="flex flex-wrap gap-2">
                            {item.customerReturnEvidence.images.map((url, idx) => (
                              <button
                                key={`pr-l2-${idx}-${url}`}
                                type="button"
                                onClick={() => setViewingPhotoUrl(url)}
                                className="group relative h-16 w-16 overflow-hidden rounded-lg border border-emerald-400 transition hover:border-emerald-600 hover:opacity-90"
                              >
                                <img src={url} alt={`Khách gửi trả ${idx + 1}`} className="h-full w-full object-cover" />
                                <span className="absolute inset-0 flex items-center justify-center bg-black/30 opacity-0 transition group-hover:opacity-100">
                                  <Eye className="h-4 w-4 text-white" />
                                </span>
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Ảnh chụp biên bản (Lớp 3) */}
                      {item.photos && item.photos.length > 0 && (
                        <div>
                          <p className="text-xs font-semibold text-stone-600 mb-2">Ảnh chứng cứ kiểm tra tại shop (Lớp 3):</p>
                          <div className="flex flex-wrap gap-2">
                            {item.photos.map((ph) => (
                              <button
                                key={ph.id}
                                type="button"
                                onClick={() => setViewingPhotoUrl(ph.imageUrl)}
                                className="group relative h-16 w-16 overflow-hidden rounded-lg border border-sand transition hover:border-lotus hover:opacity-90"
                              >
                                <img
                                  src={ph.imageUrl}
                                  alt="Chứng cứ hư hại"
                                  className="h-full w-full object-cover"
                                />
                                <span className="absolute inset-0 flex items-center justify-center bg-black/30 opacity-0 transition group-hover:opacity-100">
                                  <Eye className="h-4 w-4 text-white" />
                                </span>
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Cột 2 & 3: Bảng lỗi hư hỏng & Tài chính */}
                    <div className="lg:col-span-2 space-y-4">
                      {/* Bảng so sánh tài chính */}
                      {(() => {
                        const itemGarmentValue = Number(item.garmentValue) || Number(item.asset?.purchaseCost) || 0;
                        return (
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 rounded-xl border border-sand bg-stone-50/80 p-3 text-center">
                            <div>
                              <p className="text-xs text-stone-500">Giá trị trang phục</p>
                              <p className="text-base font-bold text-stone-900 mt-0.5">
                                {itemGarmentValue > 0 ? `${itemGarmentValue.toLocaleString("vi-VN")}đ` : "—"}
                              </p>
                            </div>
                            <div className="border-l border-sand">
                              <p className="text-xs text-stone-500">Tiền cọc giữ</p>
                              <p className="text-base font-bold text-stone-800 mt-0.5">
                                {item.depositAmount.toLocaleString("vi-VN")}đ
                              </p>
                            </div>
                            <div className="border-l border-sand">
                              <p className="text-xs text-stone-500">Phạt đề xuất</p>
                              <p className="text-base font-bold text-red-600 mt-0.5">
                                {item.totalPenalty.toLocaleString("vi-VN")}đ
                              </p>
                              {itemGarmentValue > 0 && (
                                <p className="text-[10px] text-stone-500 font-medium mt-0.5">
                                  ~{Math.min(100, Math.round(item.totalPenalty / itemGarmentValue * 100))}% giá trị áo
                                </p>
                              )}
                            </div>
                            <div className="border-l border-sand">
                              <p className="text-xs text-stone-500">
                                {isExcessDeposit ? "Khách cần bù thêm" : "Cọc hoàn lại dự kiến"}
                              </p>
                              <p
                                className={
                                  "text-base font-bold mt-0.5 " +
                                  (isExcessDeposit ? "text-red-700" : "text-forest")
                                }
                              >
                                {isExcessDeposit
                                  ? `+${excessAmount.toLocaleString("vi-VN")}đ`
                                  : `${(item.depositAmount - item.totalPenalty).toLocaleString("vi-VN")}đ`}
                              </p>
                            </div>
                          </div>
                        );
                      })()}

                      {/* Chi tiết từng lỗi phát hiện (Findings) */}
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-wider text-stone-500 mb-2">
                          Chi tiết các lỗi hư hỏng ghi nhận ({item.findings?.length || 0})
                        </p>
                        <div className="space-y-2">
                          {(item.findings || []).map((f) => {
                            const sevKey = (f.severity || "low").toLowerCase();
                            const sev = severityMeta[sevKey] || severityMeta.low;
                            return (
                              <div
                                key={f.id}
                                className="flex items-center justify-between gap-3 rounded-xl border border-sand/80 bg-white p-3 text-sm"
                              >
                                <div className="space-y-1">
                                  <div className="flex items-center gap-2">
                                    <span className="font-semibold text-stone-800">{f.findingType}</span>
                                    <span
                                      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium ${sev.badge}`}
                                    >
                                      {sev.label}
                                    </span>
                                  </div>
                                  {f.description && (() => {
                                    const parts = f.description.split("\n\n");
                                    const managerAudit = parts.find((p) => p.startsWith("[Quản lý"));
                                    const mainDesc = parts.filter((p) => !p.startsWith("[Quản lý")).join("\n\n");
                                    return (
                                      <div className="space-y-1 text-xs text-stone-500">
                                        <p className="line-clamp-2">{mainDesc || f.description}</p>
                                        {managerAudit && (
                                          <p className="text-amber-800 font-medium bg-amber-50 px-2 py-0.5 rounded border border-amber-200 text-[11px] inline-block">
                                            🛡️ {managerAudit.replace(/^\[|\]$/g, "")}
                                          </p>
                                        )}
                                      </div>
                                    );
                                  })()}
                                </div>
                                <div className="text-right shrink-0">
                                  <span className="text-sm font-bold text-red-600">
                                    {Number(f.penaltyAmount).toLocaleString("vi-VN")}đ
                                  </span>
                                  {Number(f.penaltyAmount) > 0 && (Number(item.garmentValue) || Number(item.asset?.purchaseCost) || 0) > 0 && (
                                    <p className="text-[10px] text-stone-500 font-normal mt-0.5">
                                      ~{Math.round(Number(f.penaltyAmount) / (Number(item.garmentValue) || Number(item.asset?.purchaseCost) || 1) * 100)}% giá trị áo
                                    </p>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>

                      {/* Nút hành động */}
                      <div className="flex flex-wrap items-center justify-end gap-3 pt-3 border-t border-sand/60">
                        {onViewInspection && (
                          <button
                            type="button"
                            onClick={() => onViewInspection(item.bookingId, item.id)}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-sand px-3 py-2 text-xs font-semibold text-stone-700 transition hover:bg-stone-50"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            Xem toàn bộ biên bản
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={isActioning}
                          onClick={() => openRejectModal(item)}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-red-50/60 px-4 py-2 text-xs font-semibold text-red-700 transition hover:bg-red-100 disabled:opacity-50"
                        >
                          <X className="h-4 w-4" />
                          Từ chối phạt (Huỷ 0đ)
                        </button>
                        <button
                          type="button"
                          disabled={isActioning}
                          onClick={() => openApproveModal(item)}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-forest px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-emerald-800 disabled:opacity-50"
                        >
                          <CheckCircle2 className="h-4 w-4" />
                          Xem &amp; Phê duyệt mức phạt
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ── Modal Phê Duyệt Phạt (Cho phép điều chỉnh từng lỗi) ── */}
      {selectedForApprove && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-stone-900/60 backdrop-blur-sm transition-opacity"
            onClick={() => !submittingApprove && setSelectedForApprove(null)}
          />
          <div className="relative w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl border border-sand bg-white p-6 shadow-2xl space-y-5">
            <div className="flex items-start justify-between border-b border-sand pb-4">
              <div>
                <h3 className="text-lg font-bold text-stone-900">
                  Phê Duyệt Biên Bản Phạt Hư Hại
                </h3>
                <p className="text-xs text-stone-500 mt-1">
                  Đơn {selectedForApprove.bookingId.slice(0, 8)} •{" "}
                  {selectedForApprove.asset?.garment?.name} ({selectedForApprove.asset?.assetCode})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedForApprove(null)}
                className="text-stone-400 hover:text-stone-600"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-4 text-xs text-amber-900 space-y-1">
              <p className="font-semibold flex items-center gap-1.5">
                <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
                Lưu ý dành cho Quản Lý:
              </p>
              <p>
                Bạn có thể giữ nguyên hoặc điều chỉnh mức phạt của từng lỗi bên dưới cho công bằng và hợp lý với khách hàng trước khi ký duyệt.
              </p>
            </div>

            {/* Điều chỉnh từng finding */}
            <div className="space-y-3">
              <p className="text-xs font-semibold uppercase tracking-wider text-stone-600">
                Điều chỉnh số tiền phạt cho từng lỗi phát hiện:
              </p>
              {(selectedForApprove.findings || []).map((f) => (
                <div
                  key={f.id}
                  className="rounded-xl border border-sand bg-stone-50/50 p-3 space-y-2"
                >
                  <div className="flex items-center justify-between">
                    <div>
                      <span className="text-sm font-semibold text-stone-800">{f.findingType}</span>
                      <span className="ml-2 text-xs text-stone-500">
                        (Đề xuất: {Number(f.penaltyAmount).toLocaleString("vi-VN")}đ
                        {(Number(selectedForApprove.garmentValue) || Number(selectedForApprove.asset?.purchaseCost) || 0) > 0 && (
                          <> ~ {Math.round(Number(f.penaltyAmount) / (Number(selectedForApprove.garmentValue) || Number(selectedForApprove.asset?.purchaseCost) || 1) * 100)}% giá trị áo</>
                        )})
                      </span>
                      {findingAdjustments[f.id] !== undefined && findingAdjustments[f.id] < Number(f.penaltyAmount) && (
                        <span className="ml-2 rounded bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-800 border border-emerald-200">
                          Giảm -{(Number(f.penaltyAmount) - findingAdjustments[f.id]).toLocaleString("vi-VN")}đ
                        </span>
                      )}
                      {findingAdjustments[f.id] !== undefined && findingAdjustments[f.id] > Number(f.penaltyAmount) && (
                        <span className="ml-2 rounded bg-rose-100 px-2 py-0.5 text-[11px] font-bold text-rose-800 border border-rose-200">
                          Tăng +{(findingAdjustments[f.id] - Number(f.penaltyAmount)).toLocaleString("vi-VN")}đ
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <label className="text-xs font-medium text-stone-600 shrink-0">
                      Mức phạt duyệt (VNĐ):
                    </label>
                    <input
                      type="number"
                      min={0}
                      step={10000}
                      disabled={totalOverrideStr.trim() !== ""}
                      value={findingAdjustments[f.id] ?? 0}
                      onChange={(e) => {
                        const val = Math.max(0, parseInt(e.target.value, 10) || 0);
                        setFindingAdjustments((prev) => ({ ...prev, [f.id]: val }));
                      }}
                      className="w-48 rounded-lg border border-sand bg-white px-3 py-1.5 text-sm font-bold text-red-600 focus:border-lotus focus:outline-none"
                    />
                  </div>
                </div>
              ))}
            </div>

            {/* Hoặc ghi đè tổng tiền trực tiếp */}
            <div className="rounded-xl border border-sand/80 bg-stone-50/60 p-3 text-xs space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-stone-700">
                  Hoặc ghi đè trực tiếp Tổng Tiền Phạt Toàn Biên Bản:
                </span>
                <span className="text-stone-400">(Để trống nếu tính theo từng lỗi trên)</span>
              </div>
              <input
                type="number"
                min={0}
                step={50000}
                placeholder="Ví dụ: 300000"
                value={totalOverrideStr}
                onChange={(e) => setTotalOverrideStr(e.target.value)}
                className="w-full rounded-lg border border-sand bg-white px-3 py-2 text-sm font-bold text-stone-800 focus:border-lotus focus:outline-none"
              />
            </div>

            {/* Tổng tiền phạt duyệt & So sánh cọc & Giá trị trang phục */}
            {(() => {
              const approveGarmentValue = Number(selectedForApprove.garmentValue) || Number(selectedForApprove.asset?.purchaseCost) || 0;
              return (
                <div className="rounded-xl border border-sand bg-stone-100 p-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <p className="text-xs text-stone-500">Giá trị trang phục</p>
                    <p className="text-sm font-bold text-stone-900 mt-0.5">
                      {approveGarmentValue > 0 ? `${approveGarmentValue.toLocaleString("vi-VN")}đ` : "—"}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-stone-500">Tiền cọc của món đồ</p>
                    <p className="text-sm font-semibold text-stone-800 mt-0.5">
                      {selectedForApprove.depositAmount.toLocaleString("vi-VN")}đ
                    </p>
                  </div>
                  <div className="sm:text-right">
                    <p className="text-xs text-stone-500">Tổng tiền phạt sẽ áp dụng</p>
                    <p className="text-xl font-bold text-red-600 mt-0.5">
                      {calculatedApproveTotal.toLocaleString("vi-VN")}đ
                    </p>
                    {approveGarmentValue > 0 && (
                      <p className="text-[11px] text-stone-600 font-medium">
                        Chiếm ~{Math.min(100, Math.round(calculatedApproveTotal / approveGarmentValue * 100))}% giá trị áo
                      </p>
                    )}
                    {calculatedApproveTotal > selectedForApprove.depositAmount && (
                      <p className="text-xs font-semibold text-red-700 mt-0.5">
                        Khách cần bù thêm: {(calculatedApproveTotal - selectedForApprove.depositAmount).toLocaleString("vi-VN")}đ
                      </p>
                    )}
                  </div>
                </div>
              );
            })()}

            {/* Ghi chú phê duyệt */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-stone-700">
                Ghi chú / Căn cứ phê duyệt của Quản Lý <span className="text-red-500">*</span>:
              </label>
              <textarea
                rows={3}
                value={approveNote}
                onChange={(e) => setApproveNote(e.target.value)}
                placeholder="Nhập căn cứ xử lý (sẽ được lưu vào hồ sơ đối soát tài chính & biên bản khách hàng)..."
                className="w-full rounded-xl border border-sand p-3 text-sm text-stone-800 focus:border-lotus focus:outline-none"
              />
            </div>

            <div className="flex justify-end gap-3 pt-3 border-t border-sand">
              <button
                type="button"
                disabled={submittingApprove}
                onClick={() => setSelectedForApprove(null)}
                className="rounded-xl border border-sand px-4 py-2 text-sm font-medium hover:bg-stone-50"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={submittingApprove || !approveNote.trim()}
                onClick={async () => {
                  setSubmittingApprove(true);
                  const payload: {
                    findings?: { id: string; penaltyAmount: number; description?: string }[];
                    totalPenaltyOverride?: number;
                    note: string;
                  } = {
                    note: approveNote.trim(),
                  };

                  if (totalOverrideStr.trim() !== "") {
                    payload.totalPenaltyOverride = parseFloat(totalOverrideStr) || 0;
                  } else {
                    payload.findings = Object.entries(findingAdjustments).map(([id, penaltyAmount]) => ({
                      id,
                      penaltyAmount,
                    }));
                  }

                  const ok = await onApprove(selectedForApprove.id, payload);
                  setSubmittingApprove(false);
                  if (ok) setSelectedForApprove(null);
                }}
                className="inline-flex items-center gap-2 rounded-xl bg-forest px-6 py-2.5 text-sm font-semibold text-white shadow hover:bg-emerald-800 disabled:opacity-50"
              >
                {submittingApprove ? "Đang xử lý..." : "Xác nhận duyệt phạt"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Modal Từ Chối Phạt (Huỷ phạt 0đ) ── */}
      {selectedForReject && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-stone-900/60 backdrop-blur-sm transition-opacity"
            onClick={() => !submittingReject && setSelectedForReject(null)}
          />
          <div className="relative w-full max-w-lg rounded-2xl border border-sand bg-white p-6 shadow-2xl space-y-4">
            <div className="flex items-start justify-between border-b border-sand pb-4">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-red-100 text-red-700">
                  <X className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-stone-900">Từ Chối Phạt Hư Hại</h3>
                  <p className="text-xs text-stone-500 mt-0.5">
                    Đơn {selectedForReject.bookingId.slice(0, 8)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedForReject(null)}
                className="text-stone-400 hover:text-stone-600"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <p className="text-sm text-stone-600">
              Bạn có chắc chắn muốn <span className="font-semibold text-stone-900">từ chối mức phạt</span> cho biên bản này?
              Toàn bộ số tiền phạt dự kiến ({selectedForReject.totalPenalty.toLocaleString("vi-VN")}đ) sẽ được điều chỉnh về <span className="font-bold text-forest">0đ</span> và khách hàng được hoàn đủ tiền cọc.
            </p>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-stone-700">
                Lý do từ chối phạt <span className="text-red-500">*</span>:
              </label>
              <textarea
                rows={3}
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="Ví dụ: Vết bẩn nằm trong hao mòn tự nhiên được miễn phí giặt; Hoặc khách hàng thân thiết được miễn trừ bồi thường..."
                className="w-full rounded-xl border border-sand p-3 text-sm text-stone-800 focus:border-lotus focus:outline-none"
              />
            </div>

            <div className="flex justify-end gap-3 pt-3 border-t border-sand">
              <button
                type="button"
                disabled={submittingReject}
                onClick={() => setSelectedForReject(null)}
                className="rounded-xl border border-sand px-4 py-2 text-sm font-medium hover:bg-stone-50"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={submittingReject || !rejectReason.trim()}
                onClick={async () => {
                  setSubmittingReject(true);
                  const ok = await onReject(selectedForReject.id, rejectReason.trim());
                  setSubmittingReject(false);
                  if (ok) setSelectedForReject(null);
                }}
                className="inline-flex items-center gap-2 rounded-xl bg-red-600 px-6 py-2.5 text-sm font-semibold text-white shadow hover:bg-red-700 disabled:opacity-50"
              >
                {submittingReject ? "Đang xử lý..." : "Xác nhận từ chối phạt"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Lightbox phóng to ảnh ── */}
      {viewingPhotoUrl && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
          onClick={() => setViewingPhotoUrl(null)}
        >
          <div className="relative max-h-[90vh] max-w-3xl overflow-hidden rounded-2xl bg-black">
            <button
              type="button"
              onClick={() => setViewingPhotoUrl(null)}
              className="absolute right-4 top-4 z-10 flex h-9 w-9 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black"
            >
              <X className="h-5 w-5" />
            </button>
            <img
              src={viewingPhotoUrl}
              alt="Ảnh phóng to"
              className="max-h-[85vh] w-auto object-contain"
            />
          </div>
        </div>
      )}
    </div>
  );
}

