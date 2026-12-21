"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { StaffPortalShell, ConfirmModal } from "@/components/heritage/ui";
import {
  getStaffPendingBookings,
  getStaffAllBookings,
  getStaffCompletedRefundBookings,
  getDeliveryMap,
  advanceBookingStatus,
  confirmBookingExchangeReturn,
  markBookingReturned,
  markBookingPaid,
  getPaymentStatus,
  createRefund,
  updateRefundDetails,
  closeBookingWithoutRefund,
  downloadHandoverSlip,
  downloadInspectionSlip,
  type BookingResponse,
  type StaffBookingResponse,
  type StaffRefundSummary,
  type DeliveryPoint,
} from "@/lib/api";
import { DeliveryMap } from "@/components/location/delivery-map";
import { STATUS_LABELS, statusBadgeClass } from "@/lib/status-labels";
import { useRealtimeInvalidation } from "@/lib/use-realtime-invalidation";
import { HandoverConfirmationModal } from "@/components/bookings/handover-confirmation-modal";
import { DispatchDeliveryModal } from "@/components/bookings/dispatch-delivery-modal";
import { ReturnPackageReceiptModal } from "@/components/bookings/return-package-receipt-modal";
import { staffRefundDue } from "./refund-due";
import {
  Map,
  Search,
  CheckCircle2,
  AlertTriangle,
  PackageOpen,
  Sparkles,
  Clock,
  ChevronLeft,
  ChevronRight,
  Banknote,
  QrCode,
  CreditCard,
  Building2,
  Eye,
  X,
  AlertCircle,
  LayoutDashboard,
  FileText,
  RotateCcw,
  Shirt,
  Loader2,
  Printer,
  ClipboardCheck,
  type LucideIcon,
} from "lucide-react";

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

const NEXT_ACTIONS: Partial<Record<string, { status: string; label: string; style: string }[]>> = {
  pending_confirmation: [
    { status: "confirmed", label: "Xác nhận", style: "bg-lotus text-white hover:bg-oxblood" },
    { status: "rejected", label: "Từ chối", style: "border border-red-300 text-red-700 hover:bg-red-50" },
  ],
  confirmed: [
    { status: "awaiting_payment", label: "Chờ thanh toán", style: "bg-lotus text-white hover:bg-oxblood" },
    { status: "cancelled", label: "Hủy", style: "border border-red-300 text-red-700 hover:bg-red-50" },
  ],
  awaiting_payment: [
    // "paid" không dùng advanceBookingStatus nữa — staff phải qua dialog mark-paid
  ],
  paid: [
    { status: "preparing", label: "Bắt đầu chuẩn bị", style: "bg-lotus text-white hover:bg-oxblood" },
  ],
  preparing: [
    { status: "ready_for_pickup", label: "Sẵn sàng nhận", style: "bg-lotus text-white hover:bg-oxblood" },
  ],
  ready_for_pickup: [],
  delivering: [],
  renting: [
    { status: "overdue", label: "Đánh dấu quá hạn", style: "border border-red-300 text-red-700 hover:bg-red-50" },
  ],
  returned: [
    { status: "inspection_pending", label: "Bắt đầu kiểm tra", style: "bg-lotus text-white hover:bg-oxblood" },
  ],
  // inspection_pending → completed: bị cấm ở staff overview.
  // Việc hoàn tất chỉ được thực hiện qua màn Kiểm tra (/dashboard/staff/inspection).
  overdue: [],
};

type Tab = "all" | "pending" | "refunds" | "map";

type PaymentDialog = {
  bookingId: string;
  customerName: string | null;
  rentalTotal: number;
  depositTotal: number;
} | null;

const PAYMENT_METHODS: { key: string; label: string; icon: LucideIcon }[] = [
  { key: "cash", label: "Tiền mặt", icon: Banknote },
  { key: "qr_code", label: "QR Code", icon: QrCode },
];

const PAYMENT_METHOD_LABELS: Record<string, string> = {
  cash: "Tiền mặt",
  bank_transfer: "Chuyển khoản",
  qr_code: "Chuyển khoản (QR)",
  pos_card: "Thẻ POS",
  online: "Online",
};

const STAFF_PAGE_SIZE = 5;

// Danh sách số trang rút gọn: 1 … 4 5 6 … 20
function buildPageList(current: number, total: number): (number | "...")[] {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const wanted = [1, total, current - 1, current, current + 1]
    .filter((p) => p >= 1 && p <= total)
    .sort((a, b) => a - b);
  const pages: (number | "...")[] = [];
  let prev = 0;
  for (const p of [...new Set(wanted)]) {
    if (p - prev > 1) pages.push("...");
    pages.push(p);
    prev = p;
  }
  return pages;
}

// Statuses mà item chưa có asset là vấn đề cần báo manager
const ASSET_NEEDED_STATUSES = [
  "confirmed",
  "awaiting_payment",
  "paid",
  "preparing",
];

export default function StaffBookingManagementPage() {
  const [mounted, setMounted] = useState(false);
  const [tab, setTab] = useState<Tab>("all");
  const [statusFilter, setStatusFilter] = useState<string | null>(null);
  const [pendingCount, setPendingCount] = useState<number | null>(null);
  const [bookings, setBookings] = useState<StaffBookingResponse[]>([]);

  useEffect(() => {
    setMounted(true);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      let statusParam = url.searchParams.get("status");
      if (!statusParam && window.location.hash.includes("?")) {
        const hashParams = new URLSearchParams(window.location.hash.split("?")[1]);
        statusParam = hashParams.get("status");
      }
      if (statusParam) {
        setStatusFilter(statusParam);
      }
    }
  }, []);
  const [loading, setLoading] = useState(true);
  const [actioningId, setActioningId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [errorDialog, setErrorDialog] = useState<string | null>(null);
  const [successId, setSuccessId] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const successTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  function showSuccess(id: string, message: string) {
    setSuccessId(id);
    setSuccessMsg(message);
    if (successTimerRef.current) clearTimeout(successTimerRef.current);
    successTimerRef.current = setTimeout(() => { setSuccessId(null); setSuccessMsg(null); }, 4000);
  }

  useEffect(() => () => {
    if (successTimerRef.current) clearTimeout(successTimerRef.current);
  }, []);
  const [confirmDialog, setConfirmDialog] = useState<{ title: string; message: string; danger?: boolean; onConfirm: () => void } | null>(null);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [paymentDialog, setPaymentDialog] = useState<PaymentDialog>(null);
  const [handoverBooking, setHandoverBooking] = useState<StaffBookingResponse | null>(null);
  const [dispatchBooking, setDispatchBooking] = useState<StaffBookingResponse | null>(null);
  // Đơn giao tận nơi: ghi nhận trả đồ phải kèm biên bản nhận kiện (bảo vệ khách).
  const [returnReceiptBooking, setReturnReceiptBooking] = useState<StaffBookingResponse | null>(null);
  const [returnReceiptMode, setReturnReceiptMode] = useState<"return" | "exchange_return">("return");
  const [selectedPaymentMethod, setSelectedPaymentMethod] = useState("cash");
  const [printingBookingId, setPrintingBookingId] = useState<string | null>(null);
  const [printingInspectionId, setPrintingInspectionId] = useState<string | null>(null);

  const handlePrintSlip = async (bookingId: string, pickupMethod?: string | null) => {
    setPrintingBookingId(bookingId);
    try {
      const res = await downloadHandoverSlip(bookingId);
      if (!res.success) {
        setErrorDialog(res.error ?? "Không thể tải phiếu vận hành đơn hàng.");
      } else {
        showSuccess(
          bookingId,
          pickupMethod === "delivery"
            ? `Đã tải phiếu đóng gói & vận đơn giao hàng: ${res.filename}`
            : `Đã tải biên bản bàn giao & thu hộ tiền cọc: ${res.filename}`,
        );
      }
    } catch (err) {
      console.error("Print slip error:", err);
      setErrorDialog(err instanceof Error ? err.message : "Lỗi khi tải phiếu.");
    } finally {
      setPrintingBookingId(null);
    }
  };

  const handlePrintInspection = async (bookingId: string) => {
    setPrintingInspectionId(bookingId);
    try {
      const res = await downloadInspectionSlip(bookingId);
      if (!res.success) {
        setErrorDialog(res.error ?? "Không thể tải biên bản kiểm tra.");
      } else {
        showSuccess(bookingId, `Đã tải biên bản kiểm tra: ${res.filename}`);
      }
    } catch (err) {
      console.error("Print inspection slip error:", err);
      setErrorDialog(err instanceof Error ? err.message : "Lỗi khi tải biên bản.");
    } finally {
      setPrintingInspectionId(null);
    }
  };

  // Refund form state
  const [refundDialog, setRefundDialog] = useState<{
    bookingId: string;
    refundId?: string;
    customerName: string | null;
    refundMethod: "cash" | "bank_transfer";
    depositTotal: number;
    penaltyTotal: number;
    /** Credit đổi mẫu/bỏ món còn treo (đã gộp vào số hoàn) — có sẵn trên danh sách. */
    creditTotal: number;
    /** Đơn đã huỷ/từ chối: số hoàn = tiền thực thu − phiếu hoàn đã tạo (không dùng cọc−phạt). */
    cancellationPayable?: number | null;
  } | null>(null);
  const [refundBankName, setRefundBankName] = useState("");
  const [refundBankAccount, setRefundBankAccount] = useState("");
  const [refundBankHolder, setRefundBankHolder] = useState("");

  const switchTab = useCallback((newTab: Tab, newFilterStatus?: string) => {
    setPage(1);
    if (newFilterStatus !== undefined) {
      setStatusFilter(newFilterStatus);
    } else if (newTab !== tab) {
      // Reset filter when switching to a different tab without explicit filter
      setStatusFilter(null);
    }
    setTab(newTab);
    if (typeof window !== "undefined") {
      window.history.replaceState(null, "", `#${newTab}`);
    }
  }, [tab]);

  useEffect(() => {
    const handleHash = () => {
      const rawHash = window.location.hash.replace("#", "").split("?")[0] as Tab;
      if (rawHash === "pending" || rawHash === "all" || rawHash === "refunds" || rawHash === "map") {
        setTab((prev) => (prev !== rawHash ? rawHash : prev));
      }
      if (typeof window !== "undefined") {
        const url = new URL(window.location.href);
        let statusParam = url.searchParams.get("status");
        if (!statusParam && window.location.hash.includes("?")) {
          const hashParams = new URLSearchParams(window.location.hash.split("?")[1]);
          statusParam = hashParams.get("status");
        }
        if (statusParam) {
          setStatusFilter(statusParam);
        }
      }
    };
    window.addEventListener("hashchange", handleHash);
    return () => window.removeEventListener("hashchange", handleHash);
  }, []);

  useEffect(() => {
    const hash = typeof window !== "undefined" ? (window.location.hash.replace("#", "").split("?")[0] as Tab) : "";
    if (hash && (hash === "pending" || hash === "all" || hash === "refunds" || hash === "map")) {
      if (hash !== tab) {
        setTab(hash);
        return;
      }
    }

    let cancelled = false;
    setPage(1);
    if (tab === "map") {
      setLoading(false);
      return;
    }
    setLoading(true);
    setErrorMsg(null);

    const fetcher =
      tab === "refunds"
        ? getStaffCompletedRefundBookings
        : tab === "pending"
          ? getStaffPendingBookings
          : () => getStaffAllBookings(statusFilter ? { status: statusFilter } : undefined);

    fetcher()
      .then((res) => {
        if (cancelled) return;
        if (res.success && res.data) {
          setBookings(res.data);
          if (tab === "pending" || tab === "all") {
            setPendingCount(res.data.filter((b) => b.status === "pending_confirmation").length);
          }
        } else {
          setErrorMsg(res.message ?? "Không thể tải danh sách đơn.");
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setErrorMsg(err instanceof Error ? err.message : "Không thể tải danh sách đơn.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [tab, statusFilter]);

  const refreshActiveTab = useCallback(async () => {
    if (tab === "map") return;
    const fetcher =
      tab === "refunds"
        ? getStaffCompletedRefundBookings
        : tab === "pending"
          ? getStaffPendingBookings
          : () => getStaffAllBookings(statusFilter ? { status: statusFilter } : undefined);
    const res = await fetcher();
    if (res.success && res.data) {
      const nextBookings = res.data;
      setBookings(nextBookings);
      setHandoverBooking((prev) => (prev ? nextBookings.find((b) => b.id === prev.id) ?? prev : null));
      setDispatchBooking((prev) => (prev ? nextBookings.find((b) => b.id === prev.id) ?? prev : null));
      setReturnReceiptBooking((prev) => (prev ? nextBookings.find((b) => b.id === prev.id) ?? prev : null));
      if (tab === "pending" || tab === "all") {
        setPendingCount(nextBookings.filter((b) => b.status === "pending_confirmation").length);
      }
    }
  }, [tab, statusFilter]);

  useRealtimeInvalidation({
    bookings: refreshActiveTab,
    refunds: refreshActiveTab,
  }, tab !== "map");

  useEffect(() => {
    if (tab === "map") return;
    const onFocus = () => void refreshActiveTab();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [tab, refreshActiveTab]);

  const CONFIRM_REQUIRED = new Set(["cancelled", "rejected", "overdue"]);

  function openHandover(booking: StaffBookingResponse) {
    setHandoverBooking(booking);
  }

  function handleHandoverCompleted(updated: BookingResponse, message: string) {
    setHandoverBooking(null);
    setBookings((prev) => prev.map((booking) => (
      booking.id === updated.id ? { ...booking, ...updated } : booking
    )));
    showSuccess(updated.id, message);
    if (tab === "pending" && updated.status !== "pending_confirmation") {
      setTimeout(() => setBookings((prev) => prev.filter((booking) => booking.id !== updated.id)), 4500);
    }
  }

  async function handleConfirmExchangeReturnStore(id: string) {
    setActioningId(id);
    setErrorMsg(null);
    const res = await confirmBookingExchangeReturn(id);
    setActioningId(null);
    if (res.success && res.data) {
      setBookings((prev) => prev.map((booking) => booking.id === id ? { ...booking, ...res.data } : booking));
      showSuccess(id, "Đã xác nhận thu hồi mẫu cũ từ yêu cầu đổi mẫu.");
    } else {
      setErrorMsg(res.message ?? "Không thể xác nhận thu hồi mẫu cũ.");
    }
  }

  function handleDispatchCompleted(updated: BookingResponse, message: string) {
    setDispatchBooking(null);
    setBookings((prev) => prev.map((booking) => (
      booking.id === updated.id ? { ...booking, ...updated } : booking
    )));
    showSuccess(updated.id, message);
  }

  async function handleOperationalTransition(id: string, action: "returned") {
    setActioningId(id);
    setErrorMsg(null);
    const res = await markBookingReturned(id);
    setActioningId(null);
    if (res.success && res.data) {
      setBookings((prev) => prev.map((booking) => booking.id === id ? { ...booking, ...res.data } : booking));
      showSuccess(id, "Đã ghi nhận khách trả trang phục.");
    } else {
      setErrorMsg(res.message ?? "Thao tác thất bại.");
    }
  }

  async function handleAction(id: string, status: string) {
    setActioningId(id);
    setErrorMsg(null);
    const res = await advanceBookingStatus(id, status);
    setActioningId(null);
    if (res.success && res.data) {
      setBookings((prev) =>
        prev.map((b) => (b.id === id ? { ...b, status: res.data!.status, paidPaymentMethod: res.data!.paidPaymentMethod ?? b.paidPaymentMethod } : b)),
      );
      const bookingCode = id.slice(0, 8).toUpperCase();
      const statusLabel = STATUS_LABELS[res.data.status]?.label ?? res.data.status;
      showSuccess(id, `Đơn ${bookingCode} đã chuyển sang trạng thái ${statusLabel}.`);
      if (tab === "pending" && status !== "pending_confirmation") {
        setTimeout(() => setBookings((prev) => prev.filter((b) => b.id !== id)), 4500);
      }
    } else {
      // Nếu lỗi liên quan đến asset thì hiển thị popup thay vì banner
      if (res.message?.includes("assigned asset")) {
        setErrorDialog(
          "Không thể chuyển trạng thái vì các món trong đơn chưa được gán tài sản vật lý.\n\n" +
          "Vui lòng báo cho Quản lý / Chủ cửa hàng để gán asset cho từng món hàng trước khi chuyển sang trạng thái này.",
        );
      } else {
        setErrorMsg(res.message ?? "Thao tác thất bại.");
      }
    }
  }

  function openPaymentDialog(booking: StaffBookingResponse) {
    // Tự chọn sẵn phương thức khách đã đăng ký với đơn (cash | qr_code)
    setSelectedPaymentMethod(booking.paymentMethod === "qr_code" ? "qr_code" : "cash");
    setPaymentDialog({
      bookingId: booking.id,
      customerName: booking.customerName,
      rentalTotal: booking.rentalTotal,
      depositTotal: booking.depositTotal,
    });
  }

  async function handleMarkPaid() {
    if (!paymentDialog) return;
    const id = paymentDialog.bookingId;
    setActioningId(id);
    setErrorMsg(null);
    setPaymentDialog(null);
    const res = await markBookingPaid(id, selectedPaymentMethod);
    setActioningId(null);
    if (res.success && res.data) {
      setBookings((prev) =>
        prev.map((b) => (b.id === id ? { ...b, status: res.data!.status, paidPaymentMethod: res.data!.paidPaymentMethod ?? b.paidPaymentMethod } : b)),
      );
      const bookingCode = id.slice(0, 8).toUpperCase();
      showSuccess(id, `Đơn ${bookingCode} đã thanh toán thành công.`);
    } else {
      setErrorMsg(res.message ?? "Không thể ghi nhận thanh toán.");
    }
  }

  async function handleMarkDeliveryPaid(bookingId: string) {
    setActioningId(bookingId);
    setErrorMsg(null);
    const bookingCode = bookingId.slice(0, 8).toUpperCase();
    // Đối soát trực tiếp với PayOS trước: webhook có thể bị lỡ (mất mạng, server restart)
    // dù khách đã chuyển khoản. Endpoint trạng thái tự ghi nhận tiền nếu PayOS báo PAID.
    const sync = await getPaymentStatus(bookingId);
    if (sync.success && sync.data?.paid) {
      setActioningId(null);
      setBookings((prev) =>
        prev.map((b) => (b.id === bookingId ? { ...b, status: "paid", paidPaymentMethod: "qr_code" } : b)),
      );
      showSuccess(bookingId, `Đơn ${bookingCode} đã được đối soát với PayOS: khách đã thanh toán.`);
      return;
    }
    const res = await markBookingPaid(bookingId, "qr_code");
    setActioningId(null);
    if (res.success && res.data) {
      setBookings((prev) =>
        prev.map((b) => (b.id === bookingId ? { ...b, status: res.data!.status, paidPaymentMethod: res.data!.paidPaymentMethod ?? b.paidPaymentMethod } : b)),
      );
      showSuccess(bookingId, `Đơn ${bookingCode} đã thanh toán thành công.`);
    } else if (sync.success && sync.data && !sync.data.paid) {
      setErrorMsg(
        `Chưa nhận được tiền PayOS cho đơn ${bookingCode}. Khách có thể vào "Đơn hàng của tôi" → "Thanh toán ngay" để thanh toán lại trước khi hết hạn giữ chỗ.`,
      );
    } else {
      setErrorMsg(res.message ?? "Không thể xác nhận thanh toán online.");
    }
  }

  function refundMethodForBooking(booking: StaffBookingResponse): "cash" | "bank_transfer" {
    return booking.paidPaymentMethod === "cash" ? "cash" : "bank_transfer";
  }

  function openRefundDialog(booking: StaffBookingResponse, refund?: StaffRefundSummary) {
    setRefundBankName(refund?.bankName ?? "");
    setRefundBankAccount(refund?.bankAccountNumber ?? "");
    setRefundBankHolder(refund?.bankAccountHolder ?? "");
    setRefundDialog({
      bookingId: booking.id,
      refundId: refund?.id,
      customerName: booking.customerName,
      refundMethod: refund?.refundMethod === "cash" ? "cash" : refundMethodForBooking(booking),
      depositTotal: booking.depositTotal,
      penaltyTotal: booking.penaltyTotal ?? 0,
      creditTotal: booking.accruedCreditTotal ?? 0,
      cancellationPayable:
        booking.status === "cancelled" || booking.status === "rejected"
          ? staffRefundDue(booking)
          : null,
    });
  }

  /**
   * Số tiền thực phải hoàn của đơn (khớp đúng số Quản lý duyệt).
   * Xem `staffRefundDue` — đơn huỷ hoàn toàn bộ tiền thực thu, không dùng cọc−phạt.
   */
  function refundDueOf(booking: StaffBookingResponse): number {
    return staffRefundDue(booking);
  }

  async function refreshRefundBookings() {
    const res = await getStaffCompletedRefundBookings();
    if (res.success && res.data) setBookings(res.data);
    else setErrorMsg(res.message ?? "Không thể tải lại danh sách hoàn cọc.");
  }

  async function handleCashRefund(bookingId?: string) {
    const id = bookingId ?? refundDialog?.bookingId;
    if (!id) return;
    setActioningId(id);
    setErrorMsg(null);
    setRefundDialog(null);
    const res = await createRefund({
      bookingId: id,
      refundMethod: "cash",
      reason: "Hoàn cọc tiền mặt tại quầy",
    });
    setActioningId(null);
    if (res.success && res.data) {
      await refreshRefundBookings();
    } else {
      setErrorMsg(res.message ?? "Không thể hoàn cọc.");
    }
  }

  // Đơn chờ hoàn cọc nhưng phạt >= cọc → không có gì để hoàn, đóng đơn về hoàn tất
  async function handleCloseWithoutRefund(bookingId: string) {
    setActioningId(bookingId);
    setErrorMsg(null);
    const res = await closeBookingWithoutRefund(bookingId);
    setActioningId(null);
    if (res.success && res.data) {
      await refreshRefundBookings();
    } else {
      setErrorMsg(res.message ?? "Không thể đóng đơn.");
    }
  }

  async function handleBankTransferRefund() {
    if (!refundDialog) return;
    const id = refundDialog.bookingId;
    setActioningId(id);
    setErrorMsg(null);
    setRefundDialog(null);
    const res = refundDialog.refundId
      ? await updateRefundDetails(refundDialog.refundId, {
        bankName: refundBankName,
        bankAccountNumber: refundBankAccount,
        bankAccountHolder: refundBankHolder,
      })
      : await createRefund({
        bookingId: id,
        refundMethod: "bank_transfer",
        reason: "Yêu cầu hoàn cọc chuyển khoản",
        bankName: refundBankName,
        bankAccountNumber: refundBankAccount,
        bankAccountHolder: refundBankHolder,
      });
    setActioningId(null);
    if (res.success) {
      await refreshRefundBookings();
    } else {
      setErrorMsg(res.message ?? "Không thể cập nhật yêu cầu hoàn cọc.");
    }
  }

  const refundAmount = refundDialog
    ? (refundDialog.cancellationPayable ??
      Math.max(0, refundDialog.depositTotal + refundDialog.creditTotal - refundDialog.penaltyTotal))
    : 0;

  const pendingRefundCount = pendingCount ?? (tab === "pending" ? bookings.filter((b) => b.status === "pending_confirmation").length : 0);
  // Đảm bảo đơn mới nhất luôn ở đầu theo ngày tạo.
  // Tab refunds giữ nguyên thứ tự backend (đã sắp theo lần cập nhật hoàn cọc).
  const sortedBookings =
    tab === "refunds"
      ? bookings
      : [...bookings].sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      );

  // Tìm kiếm theo mã đơn / tên khách / SĐT / tên trang phục và kiểm tra statusFilter
  const searchQuery = search.trim().toLowerCase().replace(/^#/, "");
  const allowedStatuses = statusFilter ? statusFilter.split(",").map((s) => s.trim()) : null;
  const filteredBookings = sortedBookings.filter((b) => {
    if (allowedStatuses && tab === "all" && !allowedStatuses.includes(b.status)) return false;
    if (!searchQuery) return true;
    return (
      b.id.toLowerCase().includes(searchQuery) ||
      (b.customerName ?? "").toLowerCase().includes(searchQuery) ||
      (b.customerPhone ?? "").includes(searchQuery) ||
      b.items.some((item) => (item.garmentName ?? "").toLowerCase().includes(searchQuery))
    );
  });

  // Phân trang danh sách đơn
  const totalPages = Math.max(1, Math.ceil(filteredBookings.length / STAFF_PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pagedBookings = filteredBookings.slice((currentPage - 1) * STAFF_PAGE_SIZE, currentPage * STAFF_PAGE_SIZE);

  if (!mounted) {
    return null;
  }

  return (
    <StaffPortalShell
      active={tab}
      title="Quản lý đơn thuê"
      subtitle="Xác nhận, theo dõi và điều phối vòng đời đơn thuê trang phục."
      onTabChange={(key) => {
        if (key === "pending" || key === "all" || key === "refunds" || key === "map") {
          switchTab(key as Tab);
        } else {
          switchTab("all");
        }
      }}
    >
      {/* Tab bar */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 border-b border-sand pb-4">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => switchTab("all")}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition ${tab === "all"
                ? "bg-lotus text-white shadow-xs"
                : "border border-sand bg-white text-stone-600 hover:border-antique hover:text-lotus"
              }`}
          >
            <FileText className="h-4 w-4" />
            Tất cả đơn
          </button>
          <button
            type="button"
            onClick={() => switchTab("pending")}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition ${tab === "pending"
                ? "bg-lotus text-white shadow-xs"
                : "border border-sand bg-white text-stone-600 hover:border-antique hover:text-lotus"
              }`}
          >
            <Clock className="h-4 w-4" />
            Chờ xác nhận
            {pendingRefundCount > 0 && (
              <span className={`rounded-full px-2 py-0.5 text-xs font-bold tabular-nums ${tab === "pending" ? "bg-white/20 text-white" : "bg-lotus/10 text-lotus"
                }`}>
                {pendingRefundCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => switchTab("refunds")}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition ${tab === "refunds"
                ? "bg-lotus text-white shadow-xs"
                : "border border-sand bg-white text-stone-600 hover:border-antique hover:text-lotus"
              }`}
          >
            <RotateCcw className="h-4 w-4" />
            Yêu cầu hoàn cọc
          </button>
          <button
            type="button"
            onClick={() => switchTab("map")}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition ${tab === "map"
                ? "bg-lotus text-white shadow-xs"
                : "border border-sand bg-white text-stone-600 hover:border-antique hover:text-lotus"
              }`}
          >
            <Map className="h-4 w-4" />
            Bản đồ giao hàng
          </button>
        </div>

        {tab !== "map" && (
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-stone-400" />
            <input
              className="w-72 rounded-xl border border-sand bg-white py-2 pl-9 pr-4 text-sm text-ink outline-none transition focus:border-antique focus:ring-1 focus:ring-antique"
              placeholder="Tìm mã đơn, khách hàng..."
              type="text"
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            />
          </div>
        )}
      </div>

      {statusFilter && tab === "all" && (
        <div className="flex items-center gap-2 mb-4 p-2.5 rounded-xl bg-lotus/10 text-lotus text-xs font-semibold">
          <span>
            Đang lọc đơn theo trạng thái:{" "}
            <strong>
              {statusFilter
                .split(",")
                .map((s) => STATUS_LABELS[s.trim()]?.label || s.trim())
                .join(" · ")}
            </strong>
          </span>
          <button
            onClick={() => setStatusFilter(null)}
            className="p-1 hover:bg-lotus/20 rounded-md transition"
            title="Bỏ lọc trạng thái"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {errorMsg && (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          {errorMsg}
        </div>
      )}

      {tab === "map" ? (
        <DeliveryMapPanel />
      ) : loading ? (
        <div className="flex h-64 flex-col items-center justify-center rounded-xl border border-sand bg-white py-12 text-center shadow-xs">
          <Loader2 className="h-7 w-7 animate-spin text-lotus" />
          <p className="mt-3 text-sm text-stone-500">Đang tải danh sách đơn...</p>
        </div>
      ) : filteredBookings.length === 0 ? (
        <div className="py-20 text-center text-stone-400">
          {searchQuery
            ? `Không tìm thấy đơn phù hợp với "${search.trim()}".`
            : tab === "pending" ? "Không có đơn nào đang chờ xác nhận." : tab === "refunds" ? "Không có đơn nào cần hoàn cọc." : "Chưa có đơn nào."}
        </div>
      ) : (
        <div className="space-y-4">
          {pagedBookings.map((booking) => {
            const s = STATUS_LABELS[booking.status] ?? { label: booking.status, color: "bg-stone-100 text-stone-600" };
            const actions = NEXT_ACTIONS[booking.status] ?? [];
            const isActioning = actioningId === booking.id;
            const garmentName = booking.items[0]?.garmentName ?? "—";
            const sizeLabel = booking.items[0]?.sizeLabel ?? "—";
            const garmentImageUrl = booking.items[0]?.imageUrl ?? null;
            // Refund info for completed bookings
            // Đơn huỷ có thể có NHIỀU phiếu hoàn (vd 1 phiếu cọc cũ đã huỷ + phiếu
            // hoàn toàn bộ tiền thực thu) → ưu tiên phiếu đang chờ/đã hoàn.
            const refund =
              booking.refunds?.find((r) => r.status === "pending" || r.status === "refunding") ??
              booking.refunds?.find((r) => r.status === "refunded" || r.status === "partially_refunded") ??
              booking.refunds?.[0];
            // Số hoàn thực (khớp số Quản lý duyệt): đơn huỷ = tiền thực thu − phiếu
            // hoàn đã tạo; đơn hoàn cọc thường = cọc + credit − phạt.
            const refundDue = refundDueOf(booking);
            const isRefunded = refund && (refund.status === "refunded" || refund.status === "partially_refunded");
            const isPendingRefund = refund && (refund.status === "pending" || refund.status === "refunding");
            const paidMethod = booking.paidPaymentMethod
              ? PAYMENT_METHOD_LABELS[booking.paidPaymentMethod] ?? booking.paidPaymentMethod
              : null;
            const expectedRefundMethod = refundMethodForBooking(booking);
            const needsBankDetails = isPendingRefund && refund?.refundMethod === "bank_transfer" && !refund.bankDetailsComplete;
            const recency = getOrderRecency(booking.createdAt);
            const isNew = recency?.isNew;

            const canPrintSlip =
              booking.pickupMethod === "delivery"
                ? [
                  "ready_for_pickup",
                  "delivering",
                  "renting",
                  "returned",
                  "inspection_pending",
                  "refund_pending",
                  "completed",
                ].includes(booking.status)
                : [
                  "renting",
                  "returned",
                  "inspection_pending",
                  "refund_pending",
                  "completed",
                ].includes(booking.status) ||
                booking.handover?.status === "CONFIRMED";

            const canPrintInspection =
              ["inspection_pending", "refund_pending", "completed"].includes(booking.status) ||
              Boolean(booking.allAssignedAssetsInspected);

            return (
              <div key={booking.id}>
                {successId === booking.id && (
                  <div className="mb-2 flex items-center gap-2 rounded-lg border border-jade/30 bg-jade/5 p-4 text-sm text-jade">
                    <CheckCircle2 className="h-4 w-4 text-jade shrink-0" />
                    <span>{successMsg}</span>
                  </div>
                )}
                <div className={`overflow-hidden rounded-xl border bg-white shadow-xs transition ${isNew
                    ? "border-l-4 border-l-emerald-500 border-emerald-300 ring-1 ring-emerald-200/50"
                    : "border-sand shadow-sm"
                  }`}>
                  <div className={`flex flex-wrap items-center justify-between gap-3 border-b px-6 py-3 ${isNew ? "border-emerald-200/70 bg-emerald-50/40" : "border-sand bg-parchment"
                    }`}>
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="font-sans font-bold tracking-tight text-ink">{booking.id.slice(0, 8).toUpperCase()}</span>
                      {isNew ? (
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300 bg-emerald-100/90 px-2.5 py-0.5 text-xs font-bold text-emerald-800 shadow-2xs">
                          <span className="relative flex h-2 w-2">
                            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                            <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
                          </span>
                          ĐƠN MỚI · {recency.label}
                        </span>
                      ) : recency ? (
                        <span className="inline-flex items-center gap-1 rounded-full border border-sand bg-white/80 px-2.5 py-0.5 text-[11px] font-medium text-stone-600">
                          <Clock className="h-3 w-3 text-stone-400" />
                          {recency.label}
                        </span>
                      ) : null}
                      <span className={statusBadgeClass(s.color)}>
                        {s.label}
                      </span>
                      {booking.pickupMethod === "delivery" && booking.status === "delivering" && booking.handover?.status === "PENDING" && (
                        <span className="rounded-full bg-amber-50 border border-amber-200 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800">
                          Đã xuất kho · Chờ shipper giao kiện
                        </span>
                      )}
                      {(booking.complaints ?? []).some(
                        (c) => c.resolutionOption === "exchange" && (c.status === "awaiting_return" || c.status === "under_review"),
                      ) && (
                        <span className="rounded-full bg-blue-50 border border-blue-200 px-2.5 py-0.5 text-[11px] font-semibold text-blue-800">
                          {booking.exchangeOldItem?.sizeLabel && booking.items[0]?.sizeLabel
                            ? `Đơn đổi mẫu · Size ${booking.exchangeOldItem.sizeLabel} → Size ${booking.items[0].sizeLabel}`
                            : "Đơn đổi mẫu · Chờ thu hồi mẫu cũ"}
                        </span>
                      )}
                      {tab === "refunds" && isRefunded && (
                        <span className="rounded-full px-3 py-1 text-xs font-semibold uppercase tracking-[0.14em] bg-jade/10 text-jade">
                          Đã hoàn cọc
                        </span>
                      )}
                      {tab === "refunds" && isPendingRefund && (
                        <span className="rounded-full px-3 py-1 text-xs font-semibold uppercase tracking-[0.14em] bg-amber-50 text-amber-700">
                          Chờ duyệt hoàn cọc
                        </span>
                      )}
                    </div>
                    <span className="text-xs text-stone-400" title={booking.createdAt}>
                      Đặt lúc {formatDateTime(booking.createdAt)}
                    </span>
                  </div>

                  <div className={`grid gap-6 p-6 sm:grid-cols-2 ${paidMethod ? "lg:grid-cols-5" : "lg:grid-cols-4"}`}>
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-[0.14em] text-stone-500">Khách hàng</p>
                      <p className="mt-1 font-medium text-ink">{booking.customerName ?? "—"}</p>
                      {booking.customerPhone && (
                        <p className="text-sm text-stone-500">{booking.customerPhone}</p>
                      )}
                    </div>
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-[0.14em] text-stone-500">Trang phục</p>
                      <div className="mt-1 flex items-center gap-3">
                        {garmentImageUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={garmentImageUrl}
                            alt={garmentName}
                            className="h-16 w-12 shrink-0 rounded-lg border border-sand object-cover shadow-xs"
                          />
                        ) : (
                          <div className="flex h-16 w-12 shrink-0 items-center justify-center rounded-lg border border-sand bg-parchment text-stone-300">
                            <Shirt className="h-5 w-5 text-stone-400" />
                          </div>
                        )}
                        <div>
                          <p className="font-medium text-ink">{garmentName}</p>
                          <p className="text-sm text-stone-500">Size: {sizeLabel}</p>
                        </div>
                      </div>
                    </div>
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-[0.14em] text-stone-500">Thời gian thuê</p>
                      <p className="mt-1 font-medium text-ink">
                        {formatDate(booking.rentalStartDate)} – {formatDate(booking.rentalEndDate)}
                      </p>
                      <p className="text-sm text-stone-500">{booking.days} ngày</p>
                    </div>
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-[0.14em] text-stone-500">Hoàn cọc</p>
                      {booking.cancellationRefund ? (
                        <>
                          <p className="mt-1 font-medium text-ink">
                            Đã thu: {formatVND(booking.cancellationRefund.paidTotal)}
                          </p>
                          <p className="text-sm text-stone-500">
                            Đã tạo phiếu hoàn: {formatVND(booking.cancellationRefund.coveringRefundsTotal)} → Hoàn:{" "}
                            <span className="font-semibold text-jade">{formatVND(refundDue)}</span>
                          </p>
                        </>
                      ) : (
                        <>
                          <p className="mt-1 font-medium text-ink">
                            Cọc: {formatVND(booking.depositTotal)}
                          </p>
                          <p className="text-sm text-stone-500">
                            Phạt: {formatVND(booking.penaltyTotal ?? 0)}
                            {(booking.accruedCreditTotal ?? 0) > 0
                              ? ` · Điều chỉnh: +${formatVND(booking.accruedCreditTotal ?? 0)}`
                              : ""}{" "}
                            → Hoàn:{" "}
                            <span className="font-semibold text-jade">{formatVND(refundDue)}</span>
                          </p>
                        </>
                      )}
                      {refund && (
                        <p className="mt-1 text-xs text-stone-400">
                          {refund.refundMethod === "cash" ? "Tiền mặt" : "Chuyển khoản"} · {refund.status === "refunded" ? "Đã hoàn" : refund.status === "pending" ? "Chờ duyệt" : refund.status}
                        </p>
                      )}
                    </div>
                    {paidMethod && (
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-stone-500">Phương thức thanh toán</p>
                        <p className="mt-1 flex items-center gap-1.5 font-medium text-ink">
                          {booking.paidPaymentMethod === "cash" ? (
                            <Banknote className="h-4 w-4 text-jade" />
                          ) : booking.paidPaymentMethod === "pos_card" ? (
                            <CreditCard className="h-4 w-4 text-jade" />
                          ) : booking.paidPaymentMethod === "qr_code" ? (
                            <QrCode className="h-4 w-4 text-jade" />
                          ) : (
                            <Building2 className="h-4 w-4 text-jade" />
                          )}
                          {paidMethod}
                        </p>
                        <p className="text-sm text-jade font-medium">Đã thanh toán</p>
                      </div>
                    )}
                  </div>

                  {/* Cảnh báo: item chưa có asset — staff không có quyền gán, phải báo manager */}
                  {tab !== "refunds" && ASSET_NEEDED_STATUSES.includes(booking.status) && (booking.items.some((item) => !item.garmentAssetId) || (booking.accessories ?? []).some((acc) => !acc.accessoryAssetId)) && (
                    <div className="border-t border-amber-200 bg-amber-50/70 px-6 py-4">
                      <div className="flex items-start gap-3">
                        <AlertTriangle className="mt-0.5 h-5 w-5 text-amber-600 shrink-0" />
                        <div>
                          <p className="text-sm font-semibold text-amber-700">
                            Cần gán tài sản — vui lòng báo Quản lý
                          </p>
                          <p className="mt-1 text-xs leading-relaxed text-amber-600">
                            Các item dưới đây chưa được gán tài sản vật lý. Việc gán asset thuộc quyền của{" "}
                            <strong>Quản lý / Chủ cửa hàng</strong> (manager_owner).
                            Nhân viên không thể tự gán. Vui lòng thông báo cho quản lý để gán asset trước khi chuyển trạng thái tiếp theo.
                          </p>
                          <ul className="mt-2 space-y-1">
                            {booking.items.filter((item) => !item.garmentAssetId).map((item) => (
                              <li key={item.id} className="text-xs text-amber-700 flex items-center gap-1.5">
                                <PackageOpen className="h-3.5 w-3.5 text-amber-600" />
                                {item.garmentName ?? "Trang phục"}
                                {item.sizeLabel ? ` (${item.sizeLabel})` : ""}
                              </li>
                            ))}
                            {(booking.accessories ?? []).filter((acc) => !acc.accessoryAssetId).map((acc) => (
                              <li key={acc.id} className="text-xs text-amber-700 flex items-center gap-1.5">
                                <Sparkles className="h-3.5 w-3.5 text-amber-600" />
                                {acc.accessoryName ?? "Phụ kiện"} (phụ kiện
                                {acc.quantity > 1 ? ` × ${acc.quantity}` : ""})
                              </li>
                            ))}
                          </ul>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Actions bar — luôn hiện "Xem chi tiết" cho mọi booking */}
                  <div className="flex flex-wrap justify-end gap-2 border-t border-sand px-6 py-4">
                    {canPrintSlip && (
                      <button
                        type="button"
                        disabled={printingBookingId === booking.id}
                        onClick={() => handlePrintSlip(booking.id, booking.pickupMethod)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-sand bg-white px-3.5 py-2 text-sm font-semibold text-stone-700 shadow-xs hover:bg-stone-50 hover:text-ink disabled:opacity-50 transition"
                        title={
                          booking.pickupMethod === "delivery"
                            ? "In phiếu đóng gói & vận đơn giao hàng (PDF)"
                            : "In biên bản bàn giao & thu hộ tiền cọc (PDF)"
                        }
                      >
                        {printingBookingId === booking.id ? (
                          <Loader2 className="h-4 w-4 animate-spin text-lotus" />
                        ) : (
                          <Printer className="h-4 w-4 text-lotus" />
                        )}
                        <span>
                          {printingBookingId === booking.id
                            ? "Đang xuất..."
                            : booking.pickupMethod === "delivery"
                              ? "In Phiếu Vận Đơn"
                              : "In Phiếu Bàn Giao"}
                        </span>
                      </button>
                    )}
                    {canPrintInspection && (
                      <button
                        type="button"
                        disabled={printingInspectionId === booking.id}
                        onClick={() => handlePrintInspection(booking.id)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2 text-sm font-semibold text-amber-900 shadow-xs hover:bg-amber-100 disabled:opacity-50 transition"
                        title="In biên bản kiểm định & khấu trừ bồi thường hư hại (PDF)"
                      >
                        {printingInspectionId === booking.id ? (
                          <Loader2 className="h-4 w-4 animate-spin text-amber-700" />
                        ) : (
                          <ClipboardCheck className="h-4 w-4 text-amber-700" />
                        )}
                        <span>
                          {printingInspectionId === booking.id
                            ? "Đang xuất..."
                            : "In Biên Bản Kiểm Tra"}
                        </span>
                      </button>
                    )}
                    <Link
                      href={`/dashboard/staff/booking/${booking.id}`}
                      className="rounded-lg border border-sand px-4 py-2 text-sm font-semibold text-stone-600 transition hover:bg-stone-50"
                    >
                      Xem chi tiết
                    </Link>
                    {tab === "refunds" ? (
                      !isRefunded && (
                        isPendingRefund ? (
                          <div className="flex flex-wrap items-center gap-2 rounded-lg bg-amber-50 border border-amber-200 px-4 py-2 text-sm text-yellow-700">
                            <Clock className="h-4 w-4 mr-1 text-amber-700" />
                            {needsBankDetails
                              ? "Cần bổ sung tài khoản nhận hoàn trước khi Quản lý duyệt"
                              : refund.refundMethod === "bank_transfer"
                                ? "Đã gửi yêu cầu hoàn cọc — chờ Quản lý duyệt chuyển khoản"
                                : "Đã gửi yêu cầu hoàn cọc tiền mặt — chờ Quản lý duyệt"}
                            {needsBankDetails && (
                              <button
                                type="button"
                                disabled={isActioning}
                                onClick={() => openRefundDialog(booking, refund)}
                                className="rounded-md bg-lotus px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-oxblood disabled:opacity-50"
                              >
                                Bổ sung tài khoản
                              </button>
                            )}
                          </div>
                        ) : refundDue <= 0 ? (
                          booking.status === "refund_pending" ? (
                            <button
                              type="button"
                              disabled={isActioning}
                              onClick={() => handleCloseWithoutRefund(booking.id)}
                              className="rounded-lg bg-stone-700 px-4 py-2 text-sm font-semibold text-white transition hover:bg-stone-800 disabled:opacity-50"
                            >
                              {isActioning ? "Đang xử lý..." : "Hoàn tất — phạt ≥ cọc, không hoàn"}
                            </button>
                          ) : (
                            <span className="rounded-lg bg-stone-100 px-4 py-2 text-sm text-stone-500">
                              Không hoàn cọc (phạt ≥ cọc)
                            </span>
                          )
                        ) : (
                          <>
                            {expectedRefundMethod === "bank_transfer" ? (
                              <button
                                type="button"
                                disabled={isActioning}
                                onClick={() => openRefundDialog(booking)}
                                className="rounded-lg bg-lotus px-4 py-2 text-sm font-semibold text-white transition hover:bg-oxblood disabled:opacity-50"
                              >
                                {isActioning ? "Đang xử lý..." : "Tạo yêu cầu hoàn cọc (chuyển khoản)"}
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={isActioning}
                                onClick={() => {
                                  setRefundDialog({
                                    bookingId: booking.id,
                                    customerName: booking.customerName,
                                    refundMethod: "cash",
                                    depositTotal: booking.depositTotal,
                                    penaltyTotal: booking.penaltyTotal ?? 0,
                                    creditTotal: booking.accruedCreditTotal ?? 0,
                                    cancellationPayable:
                                      booking.status === "cancelled" || booking.status === "rejected"
                                        ? staffRefundDue(booking)
                                        : null,
                                  });
                                  handleCashRefund(booking.id);
                                }}
                                className="rounded-lg bg-jade px-4 py-2 text-sm font-semibold text-white transition hover:bg-forest disabled:opacity-50"
                              >
                                {isActioning ? "Đang xử lý..." : `Tạo yêu cầu hoàn cọc tiền mặt (${formatVND(refundDue)})`}
                              </button>
                            )}
                          </>
                        )
                      )
                    ) : (
                      (actions.length > 0 ||
                        booking.status === "awaiting_payment" ||
                        booking.status === "ready_for_pickup" ||
                        booking.status === "delivering" ||
                        booking.status === "renting" ||
                        booking.status === "overdue") && (
                        <>
                          {booking.status === "awaiting_payment" && booking.pickupMethod !== "delivery" && (
                            <button
                              type="button"
                              disabled={isActioning}
                              onClick={() => openPaymentDialog(booking)}
                              className="rounded-lg bg-jade px-4 py-2 text-sm font-semibold text-white transition hover:bg-forest disabled:opacity-50"
                            >
                              {isActioning ? "Đang xử lý..." : `Đã thanh toán (${formatVND(booking.rentalTotal + booking.depositTotal)})`}
                            </button>
                          )}
                          {booking.status === "ready_for_pickup" && booking.pickupMethod === "delivery" && booking.handover?.status !== "REJECTED" && (
                            <button
                              type="button"
                              disabled={isActioning}
                              onClick={() => setDispatchBooking(booking)}
                              className="rounded-lg bg-jade px-4 py-2 text-sm font-semibold text-white transition hover:bg-forest disabled:opacity-50"
                            >
                              {isActioning ? "Đang xử lý..." : "Lập biên bản xuất kho & Giao VC"}
                            </button>
                          )}
                          {((booking.status === "ready_for_pickup" && booking.pickupMethod === "store_pickup") || booking.status === "delivering" || booking.status === "renting") &&
                            booking.handover?.status !== "CONFIRMED" &&
                            booking.handover?.status !== "REJECTED" && (
                            <button
                              type="button"
                              disabled={isActioning}
                              onClick={() => openHandover(booking)}
                              className="rounded-lg bg-jade px-4 py-2 text-sm font-semibold text-white transition hover:bg-forest disabled:opacity-50"
                            >
                              {isActioning
                                ? "Đang xử lý..."
                                : booking.pickupMethod === "delivery" && booking.handover?.status === "PENDING"
                                  ? "Xác nhận giao kiện (Đóng biên bản)"
                                  : "Xác nhận bàn giao"}
                            </button>
                          )}
                          {(booking.status === "renting" || booking.status === "overdue") && (
                            <button
                              type="button"
                              disabled={isActioning}
                              onClick={() => {
                                if (booking.pickupMethod === "delivery") {
                                  setReturnReceiptMode("return");
                                  setReturnReceiptBooking(booking);
                                } else {
                                  void handleOperationalTransition(booking.id, "returned");
                                }
                              }}
                              className="rounded-lg bg-lotus px-4 py-2 text-sm font-semibold text-white transition hover:bg-oxblood disabled:opacity-50"
                            >
                              {isActioning ? "Đang xử lý..." : "Ghi nhận đã trả đồ"}
                            </button>
                          )}
                          {actions.map((action) => {
                            const needsConfirm = CONFIRM_REQUIRED.has(action.status);
                            return (
                              <button
                                key={action.status}
                                type="button"
                                disabled={isActioning}
                                onClick={() => {
                                  if (needsConfirm) {
                                    const labels: Record<string, string> = { cancelled: "hủy", rejected: "từ chối", overdue: "đánh dấu quá hạn" };
                                    setConfirmDialog({
                                      title: "Xác nhận",
                                      message: `Bạn có chắc muốn ${labels[action.status] ?? action.status} đơn này?`,
                                      danger: true,
                                      onConfirm: () => handleAction(booking.id, action.status),
                                    });
                                  } else {
                                    handleAction(booking.id, action.status);
                                  }
                                }}
                                className={`rounded-lg px-4 py-2 text-sm font-semibold transition disabled:opacity-50 ${action.style}`}
                              >
                                {isActioning ? "Đang xử lý..." : action.label}
                              </button>
                            );
                          })}
                        </>
                      )
                    )}
                  </div>
                  {(() => {
                    const activeExchange = (booking.complaints ?? []).find(
                      (c) => c.resolutionOption === "exchange" && (c.status === "awaiting_return" || c.status === "under_review"),
                    );
                    const resolvedExchanges = (booking.exchangeHistory ?? []).filter((h) => h.status === "resolved");
                    if (!activeExchange && resolvedExchanges.length === 0) return null;
                    const oldItem = booking.exchangeOldItem;
                    const oldLabel = oldItem
                      ? `${oldItem.garmentName}${oldItem.sizeLabel ? ` · Size ${oldItem.sizeLabel}` : ""}${oldItem.assetCode ? ` (${oldItem.assetCode})` : ""}`
                      : "Mẫu cũ của đơn";
                    const exchangePhotoCount = booking.exchangeReturnEvidence?.images?.length ?? 0;

                    return (
                      <div className="mt-3 space-y-2 border-t border-sand/60 pt-3">
                        {activeExchange && (
                          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50/70 px-3.5 py-2.5 text-xs">
                            <div>
                              <p className="font-bold text-amber-900">
                                Thu hồi mẫu cũ: {oldLabel}
                              </p>
                              <p className="text-[11px] text-amber-800">
                                {exchangePhotoCount > 0
                                  ? `Khách đã chụp ${exchangePhotoCount} ảnh/video gửi trả mẫu cũ.`
                                  : "Khách chưa tải lên ảnh gửi trả mẫu cũ."}
                              </p>
                            </div>
                            <button
                              type="button"
                              disabled={isActioning}
                              onClick={() => {
                                if (booking.pickupMethod === "delivery") {
                                  setReturnReceiptMode("exchange_return");
                                  setReturnReceiptBooking(booking);
                                } else {
                                  void handleConfirmExchangeReturnStore(booking.id);
                                }
                              }}
                              className="rounded-lg border border-amber-400 bg-amber-600 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-amber-700 disabled:opacity-50"
                            >
                              {isActioning ? "Đang xử lý..." : "Thu hồi mẫu cũ (Đổi mẫu)"}
                            </button>
                          </div>
                        )}
                        {resolvedExchanges.map((entry) => {
                          const resolvedOldLabel = entry.oldItem
                            ? `${entry.oldItem.garmentName}${entry.oldItem.sizeLabel ? ` · Size ${entry.oldItem.sizeLabel}` : ""}${entry.oldItem.assetCode ? ` (${entry.oldItem.assetCode})` : ""}`
                            : "mẫu cũ";
                          return (
                            <div
                              key={entry.complaintId}
                              className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-3.5 py-2 text-xs text-emerald-900"
                            >
                              ✔ Đã thu hồi <strong>{resolvedOldLabel}</strong>
                              {entry.resolvedAt ? ` lúc ${formatDateTime(entry.resolvedAt)}` : ""}
                            </div>
                          );
                        })}
                      </div>
                    );
                  })()}
                </div>
              </div>
            );
          })}

          {/* Phân trang */}
          {totalPages > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sand bg-white px-6 py-4 shadow-sm">
              <p className="text-xs text-stone-500">
                Hiển thị {(currentPage - 1) * STAFF_PAGE_SIZE + 1}–{Math.min(currentPage * STAFF_PAGE_SIZE, filteredBookings.length)} trong {filteredBookings.length} đơn
              </p>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={currentPage <= 1}
                  onClick={() => setPage(currentPage - 1)}
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-sand bg-white text-stone-600 transition hover:border-lotus hover:text-lotus disabled:cursor-not-allowed disabled:opacity-40"
                  aria-label="Trang trước"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                {buildPageList(currentPage, totalPages).map((p, idx) =>
                  p === "..." ? (
                    <span key={`ellipsis-${idx}`} className="px-1 text-xs text-stone-400">…</span>
                  ) : (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setPage(p)}
                      className={
                        p === currentPage
                          ? "flex h-8 min-w-8 items-center justify-center rounded-lg bg-lotus px-2 text-xs font-semibold text-white"
                          : "flex h-8 min-w-8 items-center justify-center rounded-lg border border-sand bg-white px-2 text-xs font-semibold text-stone-600 transition hover:border-lotus hover:text-lotus"
                      }
                    >
                      {p}
                    </button>
                  ),
                )}
                <button
                  type="button"
                  disabled={currentPage >= totalPages}
                  onClick={() => setPage(currentPage + 1)}
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-sand bg-white text-stone-600 transition hover:border-lotus hover:text-lotus disabled:cursor-not-allowed disabled:opacity-40"
                  aria-label="Trang sau"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ── Refund dialog (for bank_transfer) ── */}
      {refundDialog && refundDialog.refundMethod === "bank_transfer" && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 backdrop-blur-sm">
          <div className="mx-4 w-full max-w-md rounded-lg border border-sand bg-white p-8 shadow-2xl">
            <h3 className="text-2xl text-ink">{refundDialog.refundId ? "Bổ sung tài khoản nhận hoàn" : "Tạo yêu cầu hoàn cọc chuyển khoản"}</h3>
            <p className="mt-1 text-sm text-stone-500">
              Khách: <strong>{refundDialog.customerName ?? "—"}</strong>. Sau khi tạo, yêu cầu sẽ chờ Quản lý duyệt.
            </p>

            <div className="mt-6 rounded-xl bg-jade/5 border border-jade/30 p-4">
              {refundDialog.cancellationPayable ? (
                <>
                  <p className="text-sm text-stone-600">
                    Đơn đã huỷ — hoàn toàn bộ tiền khách đã thực thu (không trừ phạt).
                  </p>
                  <div className="mt-3 flex justify-between text-base">
                    <span className="font-semibold text-ink">Tiền hoàn</span>
                    <span className="font-bold text-jade">{formatVND(refundAmount)}</span>
                  </div>
                </>
              ) : (
                <>
                  <div className="flex justify-between text-sm">
                    <span className="text-stone-600">Tiền cọc</span>
                    <span className="font-semibold text-ink">{formatVND(refundDialog.depositTotal)}</span>
                  </div>
                  {refundDialog.creditTotal > 0 && (
                    <div className="mt-2 flex justify-between text-sm">
                      <span className="text-stone-600">Điều chỉnh đổi mẫu / bỏ món</span>
                      <span className="font-semibold text-jade">+{formatVND(refundDialog.creditTotal)}</span>
                    </div>
                  )}
                  <div className="mt-2 flex justify-between text-sm">
                    <span className="text-stone-600">Phí phạt</span>
                    <span className="font-semibold text-red-700">-{formatVND(refundDialog.penaltyTotal)}</span>
                  </div>
                  <div className="mt-3 border-t border-jade/30 pt-3 flex justify-between text-base">
                    <span className="font-semibold text-ink">Tiền hoàn</span>
                    <span className="font-bold text-jade">{formatVND(refundAmount)}</span>
                  </div>
                </>
              )}
            </div>

            <div className="mt-6 space-y-4">
              <div>
                <label className="mb-2 block text-sm font-semibold text-stone-500">Tên ngân hàng</label>
                <input
                  className="w-full rounded-lg border border-sand px-3 py-2 text-sm outline-none focus:border-antique"
                  placeholder="VD: Vietcombank, MB Bank..."
                  value={refundBankName}
                  onChange={(e) => setRefundBankName(e.target.value)}
                />
              </div>
              <div>
                <label className="mb-2 block text-sm font-semibold text-stone-500">Số tài khoản</label>
                <input
                  className="w-full rounded-lg border border-sand px-3 py-2 text-sm outline-none focus:border-antique"
                  placeholder="Nhập số tài khoản khách"
                  value={refundBankAccount}
                  onChange={(e) => setRefundBankAccount(e.target.value)}
                />
              </div>
              <div>
                <label className="mb-2 block text-sm font-semibold text-stone-500">Chủ tài khoản</label>
                <input
                  className="w-full rounded-lg border border-sand px-3 py-2 text-sm outline-none focus:border-antique"
                  placeholder="Tên chủ tài khoản"
                  value={refundBankHolder}
                  onChange={(e) => setRefundBankHolder(e.target.value)}
                />
              </div>
            </div>

            <div className="mt-8 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setRefundDialog(null)}
                className="rounded-lg border border-sand px-5 py-2.5 text-sm font-semibold text-stone-600 transition hover:bg-stone-50"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={actioningId === refundDialog.bookingId || !refundBankName.trim() || !refundBankAccount.trim() || !refundBankHolder.trim()}
                onClick={handleBankTransferRefund}
                className="rounded-lg bg-lotus px-6 py-2.5 text-sm font-semibold text-white transition hover:bg-oxblood disabled:opacity-50"
              >
                {actioningId === refundDialog.bookingId ? "Đang xử lý..." : refundDialog.refundId ? "Lưu thông tin — chờ Quản lý duyệt" : "Tạo yêu cầu — chờ Quản lý duyệt"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Payment method dialog ── */}
      {paymentDialog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 backdrop-blur-sm">
          <div className="mx-4 w-full max-w-md rounded-lg border border-sand bg-white p-8 shadow-2xl">
            <h3 className="text-2xl text-ink">Xác nhận thanh toán</h3>
            <p className="mt-1 text-sm text-stone-500">
              Khách: <strong>{paymentDialog.customerName ?? "—"}</strong>
            </p>

            <div className="mt-6 rounded-xl bg-jade/5 border border-jade/30 p-4">
              <div className="flex justify-between text-sm">
                <span className="text-stone-600">Tiền thuê</span>
                <span className="font-semibold text-ink">{formatVND(paymentDialog.rentalTotal)}</span>
              </div>
              <div className="mt-2 flex justify-between text-sm">
                <span className="text-stone-600">Tiền cọc</span>
                <span className="font-semibold text-ink">{formatVND(paymentDialog.depositTotal)}</span>
              </div>
              <div className="mt-3 border-t border-jade/30 pt-3 flex justify-between text-base">
                <span className="font-semibold text-ink">Tổng thu</span>
                <span className="font-bold text-jade">
                  {formatVND(paymentDialog.rentalTotal + paymentDialog.depositTotal)}
                </span>
              </div>
            </div>

            <div className="mt-6">
              <label className="mb-3 block text-sm font-semibold uppercase tracking-[0.16em] text-stone-500">
                Phương thức thanh toán
              </label>
              {/* Highlight customer's chosen method */}
              {(() => {
                const customerMethod = PAYMENT_METHODS.find((pm) => pm.key === selectedPaymentMethod);
                return customerMethod ? (
                  <div className="mb-3 flex items-center gap-2 rounded-lg bg-jade/10 border border-jade/30 px-3 py-2 text-sm text-jade">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    <span>Khách đã chọn: <strong>{customerMethod.label}</strong></span>
                  </div>
                ) : null;
              })()}
              <div className="grid grid-cols-2 gap-3">
                {PAYMENT_METHODS.map((pm) => {
                  const PmIcon = pm.icon;
                  return (
                    <button
                      key={pm.key}
                      type="button"
                      onClick={() => setSelectedPaymentMethod(pm.key)}
                      className={`flex items-center gap-3 rounded-xl border p-3 text-sm font-medium transition ${selectedPaymentMethod === pm.key
                          ? "border-lotus bg-parchment text-lotus"
                          : "border-sand bg-white text-stone-600 hover:bg-mist"
                        }`}
                    >
                      <PmIcon className="h-5 w-5" />
                      {pm.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="mt-8 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setPaymentDialog(null)}
                className="rounded-lg border border-sand px-5 py-2.5 text-sm font-semibold text-stone-600 transition hover:bg-stone-50"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={actioningId === paymentDialog.bookingId}
                onClick={handleMarkPaid}
                className="rounded-lg bg-jade px-6 py-2.5 text-sm font-semibold text-white transition hover:bg-forest disabled:opacity-50"
              >
                {actioningId === paymentDialog.bookingId ? "Đang xử lý..." : "Xác nhận đã thu tiền"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Error popup dialog ── */}
      {errorDialog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 backdrop-blur-sm">
          <div className="mx-4 w-full max-w-md rounded-2xl border border-sand bg-white p-8 shadow-2xl">
            <div className="flex flex-col items-center text-center">
              <AlertTriangle className="h-12 w-12 text-amber-500 mb-4" />
              <h3 className="text-2xl text-ink">Không thể chuyển trạng thái</h3>
              <p className="mt-4 text-sm leading-relaxed text-stone-600 whitespace-pre-line">
                {errorDialog}
              </p>
              <div className="mt-6 rounded-xl bg-amber-50 border border-amber-200 px-4 py-3 text-left w-full">
                <p className="text-xs font-semibold text-amber-700 uppercase tracking-[0.14em] mb-1">Gợi ý</p>
                <p className="text-xs leading-relaxed text-amber-600">
                  Quay lại tab <strong>&quot;Tất cả đơn&quot;</strong>, tìm đơn này và kiểm tra cột trạng thái. Nếu thấy cảnh báo màu vàng, hãy báo cho Quản lý để gán tài sản.
                </p>
              </div>
            </div>
            <div className="mt-8 flex justify-center">
              <button
                type="button"
                onClick={() => setErrorDialog(null)}
                className="rounded-lg bg-lotus px-8 py-2.5 text-sm font-semibold text-white transition hover:bg-oxblood"
              >
                Đã hiểu
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal open={!!confirmDialog} title={confirmDialog?.title ?? ""} message={confirmDialog?.message ?? ""} danger={confirmDialog?.danger} onConfirm={() => { confirmDialog?.onConfirm(); setConfirmDialog(null); }} onCancel={() => setConfirmDialog(null)} />
      <HandoverConfirmationModal
        booking={handoverBooking}
        onClose={() => setHandoverBooking(null)}
        onCompleted={handleHandoverCompleted}
        onError={(message) => setErrorMsg(message)}
      />
      <DispatchDeliveryModal
        booking={dispatchBooking}
        onClose={() => setDispatchBooking(null)}
        onCompleted={handleDispatchCompleted}
        onError={(message) => setErrorMsg(message)}
      />
      <ReturnPackageReceiptModal
        booking={returnReceiptBooking}
        mode={returnReceiptMode}
        onClose={() => setReturnReceiptBooking(null)}
        onCompleted={(updated, message) => {
          setReturnReceiptBooking(null);
          setBookings((prev) => prev.map((b) => (b.id === updated.id ? { ...b, ...updated } : b)));
          showSuccess(updated.id, message);
        }}
        onError={(message) => setErrorMsg(message)}
      />
    </StaffPortalShell>
  );
}

function DeliveryMapPanel() {
  const [points, setPoints] = useState<DeliveryPoint[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    getDeliveryMap()
      .then((res) => {
        if (res.success && res.data) setPoints(res.data);
      })
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return <div className="py-20 text-center text-stone-400">Đang tải bản đồ giao hàng...</div>;
  }

  return <DeliveryMap points={points} />;
}
