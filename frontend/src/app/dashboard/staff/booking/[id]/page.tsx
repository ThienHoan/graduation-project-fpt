"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { StaffPortalShell, ConfirmModal } from "@/components/heritage/ui";
import { HandoverConfirmationModal } from "@/components/bookings/handover-confirmation-modal";
import { DispatchDeliveryModal } from "@/components/bookings/dispatch-delivery-modal";
import { ReturnPackageReceiptModal } from "@/components/bookings/return-package-receipt-modal";
import { HandoverSummary } from "@/components/customer/handover-summary";
import {
  getStaffBooking,
  advanceBookingStatus,
  confirmBookingExchangeReturn,
  markBookingReturned,
  markBookingPaid,
  createRefund,
  getDeliveryTrack,
  downloadHandoverSlip,
  downloadInspectionSlip,
  type BookingResponse,
  type StaffBookingResponse,
  type DeliveryTrackData,
} from "@/lib/api";
import { DeliveryTracker } from "@/components/location/delivery-tracker";
import { STATUS_LABELS, statusBadgeClass } from "@/lib/status-labels";
import { useRealtimeInvalidation } from "@/lib/use-realtime-invalidation";
import {
  ArrowLeft,
  CheckCircle2,
  AlertCircle,
  Shirt,
  Banknote,
  QrCode,
  Truck,
  Phone,
  Mail,
  AlertTriangle,
  Printer,
  ClipboardCheck,
  type LucideIcon,
} from "lucide-react";

function formatDate(iso: string) {
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

function formatDateTime(iso: string) {
  const d = new Date(iso);
  return d.toLocaleString("vi-VN");
}

function formatVND(amount: number) {
  const rounded = Math.round(Number(amount) || 0);
  return `${new Intl.NumberFormat("vi-VN").format(rounded)} ₫`;
}

const NEXT_ACTIONS: Partial<Record<string, { status: string; label: string; style: string }[]>> = {
  pending_confirmation: [
    { status: "confirmed", label: "Xác nhận", style: "bg-lotus text-white hover:bg-oxblood" },
    { status: "rejected",  label: "Từ chối",  style: "border border-red-300 text-red-700 hover:bg-red-50" },
  ],
  // Giữ lại lối đi cho các đơn cũ lỡ đang ở trạng thái "confirmed".
  confirmed: [
    { status: "awaiting_payment", label: "Chờ thanh toán", style: "bg-lotus text-white hover:bg-oxblood" },
    { status: "cancelled",        label: "Hủy",            style: "border border-red-300 text-red-700 hover:bg-red-50" },
  ],
  awaiting_payment: [],
  paid: [
    { status: "preparing", label: "Bắt đầu chuẩn bị", style: "bg-lotus text-white hover:bg-oxblood" },
  ],
  preparing: [
    { status: "ready_for_pickup", label: "Sẵn sàng nhận", style: "bg-lotus text-white hover:bg-oxblood" },
  ],
  ready_for_pickup: [],
  delivering: [],
  renting: [
    { status: "overdue",  label: "Đánh dấu quá hạn", style: "border border-red-300 text-red-700 hover:bg-red-50" },
  ],
  returned: [
    { status: "inspection_pending", label: "Bắt đầu kiểm tra", style: "bg-lotus text-white hover:bg-oxblood" },
  ],
  overdue: [],
};

const PAYMENT_METHODS: { key: string; label: string; icon: LucideIcon }[] = [
  { key: "cash", label: "Tiền mặt", icon: Banknote },
  { key: "qr_code", label: "QR Code", icon: QrCode },
];

export default function StaffBookingDetailPage() {
  const params = useParams();
  const router = useRouter();
  const bookingId = params.id as string;

  const [booking, setBooking] = useState<StaffBookingResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actioning, setActioning] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ type: "success" | "error"; message: string } | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  function showToast(type: "success" | "error", message: string) {
    setToast({ type, message });
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 4000);
  }

  useEffect(() => () => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
  }, []);

  const [paymentDialog, setPaymentDialog] = useState(false);
  const [selectedPaymentMethod, setSelectedPaymentMethod] = useState("cash");
  const [refundDialog, setRefundDialog] = useState(false);
  const [handoverBooking, setHandoverBooking] = useState<StaffBookingResponse | null>(null);
  const [dispatchBooking, setDispatchBooking] = useState<StaffBookingResponse | null>(null);
  const [returnReceiptOpen, setReturnReceiptOpen] = useState(false);
  const [returnReceiptMode, setReturnReceiptMode] = useState<"return" | "exchange_return">("return");
  const [confirmDialog, setConfirmDialog] = useState<{title:string; message:string; danger?:boolean; onConfirm:()=>void} | null>(null);
  const [refundBankName, setRefundBankName] = useState("");
  const [refundBankAccount, setRefundBankAccount] = useState("");
  const [refundBankHolder, setRefundBankHolder] = useState("");
  const [deliveryTrack, setDeliveryTrack] = useState<DeliveryTrackData | null>(null);
  const [isExportingSlip, setIsExportingSlip] = useState(false);
  const [isExportingInspection, setIsExportingInspection] = useState(false);

  async function handlePrintSlip() {
    if (!booking) return;
    setIsExportingSlip(true);
    try {
      const res = await downloadHandoverSlip(booking.id);
      if (!res.success) {
        showToast("error", res.error ?? "Không thể in phiếu.");
      }
    } catch {
      showToast("error", "Lỗi kết nối khi tải phiếu.");
    } finally {
      setIsExportingSlip(false);
    }
  }

  async function handlePrintInspection() {
    if (!booking) return;
    setIsExportingInspection(true);
    try {
      const res = await downloadInspectionSlip(booking.id);
      if (!res.success) {
        showToast("error", res.error ?? "Không thể in biên bản kiểm tra.");
      } else {
        showToast("success", `Đã tải xuống biên bản kiểm tra: ${res.filename}`);
      }
    } catch {
      showToast("error", "Lỗi kết nối khi tải biên bản kiểm tra.");
    } finally {
      setIsExportingInspection(false);
    }
  }

  useEffect(() => {
    if (!bookingId) return;
    setLoading(true);
    getStaffBooking(bookingId)
      .then((res) => {
        if (res.success && res.data) setBooking(res.data);
        else setError(res.message ?? "Không tìm thấy đơn thuê.");
      })
      .finally(() => setLoading(false));
  }, [bookingId]);

  const refreshBooking = useCallback(async () => {
    if (!bookingId) return;
    const res = await getStaffBooking(bookingId);
    if (res.success && res.data) setBooking(res.data);
  }, [bookingId]);

  useEffect(() => {
    if (!bookingId || booking?.pickupMethod !== "delivery") return;
    getDeliveryTrack(bookingId).then((res) => {
      if (res.success && res.data) {
        setDeliveryTrack(res.data);
      }
    });
  }, [bookingId, booking?.pickupMethod, booking?.status]);

  useRealtimeInvalidation({ bookings: refreshBooking }, Boolean(bookingId));

  const CONFIRM_REQUIRED = new Set(["cancelled", "rejected", "overdue"]);

  function handleHandoverCompleted(updated: BookingResponse, message: string) {
    setHandoverBooking(null);
    setBooking((prev) => (prev ? { ...prev, ...updated } : prev));
    showToast("success", message);
  }

  async function handleConfirmExchangeReturnStore() {
    if (!booking) return;
    setActioning(true);
    setActionError(null);
    const res = await confirmBookingExchangeReturn(booking.id);
    setActioning(false);
    if (res.success && res.data) {
      setBooking((prev) => (prev ? { ...prev, ...res.data } : prev));
      showToast("success", "Đã xác nhận thu hồi mẫu cũ từ yêu cầu đổi mẫu.");
    } else {
      setActionError(res.message ?? "Không thể xác nhận thu hồi mẫu cũ.");
    }
  }

  function handleDispatchCompleted(updated: BookingResponse, message: string) {
    setDispatchBooking(null);
    setBooking((prev) => (prev ? { ...prev, ...updated } : prev));
    showToast("success", message);
  }

  async function handleOperationalTransition(action: "returned") {
    if (!booking) return;
    setActioning(true);
    setActionError(null);
    const res = await markBookingReturned(booking.id);
    setActioning(false);
    if (res.success && res.data) {
      setBooking((prev) => (prev ? { ...prev, ...res.data } : prev));
      showToast("success", "Đã ghi nhận khách trả trang phục.");
    } else {
      setActionError(res.message ?? "Thao tác thất bại.");
    }
  }

  async function handleAction(status: string) {
    if (!booking) return;
    setActioning(true);
    setActionError(null);
    const res = await advanceBookingStatus(booking.id, status);
    setActioning(false);
    if (res.success && res.data) {
      setBooking((prev) => (prev ? { ...prev, status: res.data!.status } : prev));
      const bookingCode = booking.id.slice(0, 8).toUpperCase();
      const statusLabel = STATUS_LABELS[res.data.status]?.label ?? res.data.status;
      showToast("success", `Đơn ${bookingCode} đã chuyển sang trạng thái ${statusLabel}.`);
    } else {
      setActionError(res.message ?? "Thao tác thất bại.");
    }
  }

  async function handleMarkPaid() {
    if (!booking) return;
    setActioning(true);
    setActionError(null);
    setPaymentDialog(false);
    const res = await markBookingPaid(booking.id, selectedPaymentMethod);
    setActioning(false);
    if (res.success && res.data) {
      setBooking((prev) => (prev ? { ...prev, status: res.data!.status } : prev));
      const bookingCode = booking.id.slice(0, 8).toUpperCase();
      showToast("success", `Đơn ${bookingCode} đã thanh toán thành công.`);
    } else {
      setActionError(res.message ?? "Không thể ghi nhận thanh toán.");
    }
  }

  async function handleMarkDeliveryPaid() {
    if (!booking) return;
    setActioning(true);
    setActionError(null);
    const res = await markBookingPaid(booking.id, "qr_code");
    setActioning(false);
    if (res.success && res.data) {
      setBooking((prev) => (prev ? { ...prev, status: res.data!.status } : prev));
      const bookingCode = booking.id.slice(0, 8).toUpperCase();
      showToast("success", `Đơn ${bookingCode} đã thanh toán thành công.`);
    } else {
      setActionError(res.message ?? "Không thể xác nhận thanh toán QR.");
    }
  }

  async function handleCashRefund() {
    if (!booking) return;
    setActioning(true);
    setActionError(null);
    setRefundDialog(false);
    const res = await createRefund({
      bookingId: booking.id,
      refundMethod: "cash",
      reason: "Hoàn cọc tiền mặt tại quầy",
    });
    setActioning(false);
    if (res.success) {
      setBooking(null);
      router.push("/dashboard/staff");
    } else {
      setActionError(res.message ?? "Không thể hoàn cọc.");
    }
  }

  async function handleBankRefund() {
    if (!booking) return;
    setActioning(true);
    setActionError(null);
    setRefundDialog(false);
    const res = await createRefund({
      bookingId: booking.id,
      refundMethod: "bank_transfer",
      reason: "Yêu cầu hoàn cọc chuyển khoản",
      bankName: refundBankName,
      bankAccountNumber: refundBankAccount,
      bankAccountHolder: refundBankHolder,
    });
    setActioning(false);
    if (res.success) {
      setBooking(null);
      router.push("/dashboard/staff");
    } else {
      setActionError(res.message ?? "Không thể tạo yêu cầu hoàn cọc.");
    }
  }

  if (loading) {
    return (
      <StaffPortalShell active="overview" title="Chi tiết đơn thuê" subtitle="Đang tải...">
        <div className="py-20 text-center text-stone-400">Đang tải...</div>
      </StaffPortalShell>
    );
  }

  if (error || !booking) {
    return (
      <StaffPortalShell active="overview" title="Chi tiết đơn thuê" subtitle="Không tìm thấy">
        <div className="py-20 text-center">
          <p className="text-stone-400">{error ?? "Không tìm thấy đơn thuê."}</p>
          <Link href="/dashboard/staff" className="mt-4 inline-block text-lotus hover:underline">
            ← Quay lại danh sách
          </Link>
        </div>
      </StaffPortalShell>
    );
  }

  const s = STATUS_LABELS[booking.status] ?? { label: booking.status, color: "bg-stone-100 text-stone-600" };
  const actions = NEXT_ACTIONS[booking.status] ?? [];
  const isOverdue = booking.status === "overdue" || (booking.overdueDays ?? 0) > 0;
  const canPrintSlip = Boolean(
    booking &&
      (booking.pickupMethod === "delivery"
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
          booking.handover?.status === "CONFIRMED")
  );
  const canPrintInspection = Boolean(
    booking &&
      ([
        "inspection_pending",
        "refund_pending",
        "completed",
      ].includes(booking.status) ||
        Boolean(booking.allAssignedAssetsInspected))
  );

  return (
    <StaffPortalShell
      active="overview"
      title="Chi tiết đơn thuê"
      subtitle={`${booking.id.slice(0, 8).toUpperCase()}`}
    >
      {/* Back link */}
      <Link
        href="/dashboard/staff/booking"
        className="mb-6 inline-flex items-center gap-2 text-sm font-semibold text-lotus transition hover:text-oxblood"
      >
        <ArrowLeft className="h-4 w-4" />
        Quay lại danh sách
      </Link>

      {/* Banner quá hạn – nổi bật ngay dưới breadcrumb để nhân viên liên hệ ngay */}
      {isOverdue && (
        <div className="mb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-rose-300 bg-rose-50 px-5 py-4">
          <div className="flex items-start gap-3">
            <AlertTriangle className="h-5 w-5 text-rose-600 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-rose-800 text-sm">
                Đơn quá hạn {(booking.overdueDays ?? 0) > 0 ? `${booking.overdueDays} ngày` : ""}
              </p>
              <p className="text-xs text-rose-600 mt-0.5">
                Liên hệ ngay với khách để thu hồi trang phục.
                {(booking.overdueDays ?? 0) > 0 && ` Phụ phí tạm tính: ${new Intl.NumberFormat("vi-VN").format((booking.overdueDays ?? 0) * (booking.overdueFeePerDay ?? 100000))} ₫`}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {booking.customerPhone && (
              <a
                href={`tel:${booking.customerPhone}`}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-rose-600 text-white text-sm font-semibold hover:bg-rose-700 transition"
              >
                <Phone className="h-4 w-4" />
                Gọi ngay
              </a>
            )}
            {booking.customerEmail && (
              <a
                href={`mailto:${booking.customerEmail}?subject=Thông báo quá hạn trả trang phục - Đơn %23${booking.id.slice(0,8).toUpperCase()}`}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-rose-300 text-rose-700 bg-white text-sm font-semibold hover:bg-rose-50 transition"
              >
                <Mail className="h-4 w-4" />
                Gửi email
              </a>
            )}
          </div>
        </div>
      )}

      {actionError && (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          {actionError}
        </div>
      )}

      {toast && (
        <div className={`mb-4 flex items-center gap-2 rounded-lg border p-4 text-sm ${toast.type === "success" ? "border-jade/30 bg-jade/5 text-jade" : "border-red-200 bg-red-50 text-red-700"}`}>
          {toast.type === "success" ? (
            <CheckCircle2 className="h-4 w-4 text-jade shrink-0" />
          ) : (
            <AlertCircle className="h-4 w-4 text-red-600 shrink-0" />
          )}
          <span>{toast.message}</span>
        </div>
      )}

      {/* Header card */}
      <div className="mb-6 overflow-hidden rounded-xl border border-sand bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-sand bg-mist px-6 py-4">
          <div className="flex items-center gap-3">
            <span className="text-lg font-bold text-ink">{booking.id.slice(0, 8).toUpperCase()}</span>
            <span className={`rounded-full px-3 py-1 text-xs font-semibold uppercase tracking-[0.14em] ${s.color}`}>
              {s.label}
            </span>
            {booking.pickupMethod === "delivery" && booking.status === "delivering" && booking.handover?.status === "PENDING" && (
              <span className="rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800">
                Đã xuất kho · Chờ shipper giao kiện
              </span>
            )}
            {(booking.complaints ?? []).some(
              (c) => c.resolutionOption === "exchange" && (c.status === "awaiting_return" || c.status === "under_review"),
            ) && (
              <span className="rounded-full border border-blue-200 bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-800">
                {booking.exchangeOldItem?.sizeLabel && booking.items[0]?.sizeLabel
                  ? `Đơn đổi mẫu · Size ${booking.exchangeOldItem.sizeLabel} → Size ${booking.items[0].sizeLabel}`
                  : "Đơn đổi mẫu · Chờ thu hồi mẫu cũ"}
              </span>
            )}
          </div>
          <div className="flex items-center gap-3">
            <span className="text-xs text-stone-400">
              Tạo lúc {formatDateTime(booking.createdAt)}
            </span>
            {canPrintSlip && (
              <button
                type="button"
                onClick={handlePrintSlip}
                disabled={isExportingSlip}
                className="inline-flex items-center gap-1.5 rounded-lg border border-sand bg-white px-3 py-1.5 text-xs font-semibold text-lotus shadow-sm transition hover:bg-lotus/5 disabled:opacity-50"
                title={booking.pickupMethod === "delivery" ? "In phiếu đóng gói và vận đơn giao hàng" : "In biên bản bàn giao trang phục tại quầy"}
              >
                <Printer className="h-3.5 w-3.5" />
                <span>
                  {isExportingSlip
                    ? "Đang tạo PDF..."
                    : booking.pickupMethod === "delivery"
                      ? "In Phiếu Vận Đơn"
                      : "In Phiếu Bàn Giao"}
                </span>
              </button>
            )}
            {canPrintInspection && (
              <button
                type="button"
                onClick={handlePrintInspection}
                disabled={isExportingInspection}
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900 shadow-sm transition hover:bg-amber-100 disabled:opacity-50"
                title="In biên bản kiểm tra & khấu trừ bồi thường hư hại (PDF)"
              >
                <ClipboardCheck className="h-3.5 w-3.5 text-amber-700" />
                <span>
                  {isExportingInspection ? "Đang xuất PDF..." : "In Biên Bản Kiểm Tra"}
                </span>
              </button>
            )}
          </div>
        </div>

        <div className="grid gap-6 p-6 sm:grid-cols-2 lg:grid-cols-5">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-stone-500">Khách hàng</p>
            <p className="mt-1 font-medium text-ink">{booking.customerName ?? "—"}</p>
            {booking.customerPhone && (
              <a
                href={`tel:${booking.customerPhone}`}
                className="mt-1 inline-flex items-center gap-1.5 text-sm text-lotus hover:text-oxblood font-mono transition"
              >
                <Phone className="h-3.5 w-3.5" />
                {booking.customerPhone}
              </a>
            )}
            {!booking.customerPhone && booking.customerEmail && (
              <a
                href={`mailto:${booking.customerEmail}`}
                className="mt-1 inline-flex items-center gap-1.5 text-sm text-lotus hover:text-oxblood transition break-all"
              >
                <Mail className="h-3.5 w-3.5 shrink-0" />
                {booking.customerEmail}
              </a>
            )}
            {!booking.customerPhone && !booking.customerEmail && (
              <p className="mt-1 text-xs text-stone-400 italic">Chưa có thông tin liên hệ</p>
            )}
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-stone-500">Thời gian thuê</p>
            <p className="mt-1 font-medium text-ink">
              {formatDate(booking.rentalStartDate)} – {formatDate(booking.rentalEndDate)}
            </p>
            <p className="text-sm text-stone-500">{booking.days} ngày</p>
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-stone-500">Phương thức</p>
            <p className="mt-1 font-medium text-ink">
              {booking.pickupMethod === "delivery" ? "Giao hàng" : "Nhận tại cửa hàng"}
            </p>
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-stone-500">Trang phục</p>
            <p className="mt-1 font-medium text-ink">{booking.items.length} món</p>
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-stone-500">Phụ kiện</p>
            <p className="mt-1 font-medium text-ink">{(booking.accessories ?? []).length} món</p>
          </div>
        </div>
      </div>

      {/* Items table */}
      <div className="mb-6 overflow-hidden rounded-xl border border-sand bg-white shadow-sm">
        <div className="border-b border-sand bg-stone-50 px-6 py-3">
          <h3 className="text-sm font-bold uppercase tracking-[0.14em] text-stone-600">Trang phục trong đơn</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-sand text-left text-xs font-semibold uppercase tracking-[0.14em] text-stone-500">
                <th className="px-6 py-3">Tên trang phục</th>
                <th className="px-6 py-3">Size</th>
                <th className="px-6 py-3">Đơn giá/ngày</th>
                <th className="px-6 py-3">Tiền cọc</th>
                <th className="px-6 py-3">Mã asset</th>
                <th className="px-6 py-3">Trạng thái asset</th>
              </tr>
            </thead>
            <tbody>
              {booking.items.map((item) => (
                <tr key={item.id} className="border-b border-sand last:border-b-0 hover:bg-stone-50">
                  <td className="px-6 py-3 font-medium text-ink">
                    <div className="flex items-center gap-3">
                      {item.imageUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={item.imageUrl}
                          alt={item.garmentName ?? "Trang phục"}
                          className="h-14 w-11 shrink-0 rounded-md border border-sand object-cover"
                        />
                      ) : (
                        <div className="flex h-14 w-11 shrink-0 items-center justify-center rounded-md border border-sand bg-parchment text-stone-300">
                          <Shirt className="h-5 w-5 text-stone-400" />
                        </div>
                      )}
                      <span>{item.garmentName ?? "—"}</span>
                    </div>
                  </td>
                  <td className="px-6 py-3 text-stone-600">{item.sizeLabel ?? "—"}</td>
                  <td className="px-6 py-3 text-stone-600">{formatVND(item.dailyPrice)}</td>
                  <td className="px-6 py-3 text-stone-600">{formatVND(item.depositAmount)}</td>
                  <td className="px-6 py-3">
                    {item.assetCode ? (
                      <span className="font-mono text-xs text-lotus">{item.assetCode}</span>
                    ) : (
                      <span className="text-stone-400">—</span>
                    )}
                  </td>
                  <td className="px-6 py-3 text-stone-600">{item.assetStatus ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Accessories table */}
      {(booking.accessories ?? []).length > 0 && (
        <div className="mb-6 overflow-hidden rounded-xl border border-sand bg-white shadow-sm">
          <div className="border-b border-sand bg-stone-50 px-6 py-3">
            <h3 className="text-sm font-bold uppercase tracking-[0.14em] text-stone-600">Phụ kiện thuê kèm</h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-sand text-left text-xs font-semibold uppercase tracking-[0.14em] text-stone-500">
                  <th className="px-6 py-3">Tên phụ kiện</th>
                  <th className="px-6 py-3">Số lượng</th>
                  <th className="px-6 py-3">Giá thuê</th>
                  <th className="px-6 py-3">Mã asset</th>
                </tr>
              </thead>
              <tbody>
                {(booking.accessories ?? []).map((acc) => (
                  <tr key={acc.id} className="border-b border-sand last:border-b-0 hover:bg-stone-50">
                    <td className="px-6 py-3 font-medium text-ink">{acc.accessoryName ?? "—"}</td>
                    <td className="px-6 py-3 text-stone-600">× {acc.quantity}</td>
                    <td className="px-6 py-3 text-stone-600">
                      {acc.isIncluded ? (
                        <span className="font-medium text-jade">Đi kèm miễn phí</span>
                      ) : (
                        `${formatVND(acc.unitPrice)}/ngày`
                      )}
                    </td>
                    <td className="px-6 py-3">
                      {acc.assetCode ? (
                        <span className="font-mono text-xs text-lotus">{acc.assetCode}</span>
                      ) : (
                        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-700">
                          Chưa gán
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Financial summary */}
      <div className="mb-6 overflow-hidden rounded-xl border border-sand bg-white shadow-sm">
        <div className="border-b border-sand bg-stone-50 px-6 py-3">
          <h3 className="text-sm font-bold uppercase tracking-[0.14em] text-stone-600">Thông tin tài chính</h3>
        </div>
        <div className="grid gap-4 p-6 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-stone-500">Tiền thuê</p>
            <p className="mt-1 text-lg font-bold text-ink">{formatVND(booking.rentalTotal)}</p>
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-stone-500">Tiền cọc</p>
            <p className="mt-1 text-lg font-bold text-ink">{formatVND(booking.depositTotal)}</p>
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-stone-500">Tiền phạt</p>
            <p className="mt-1 text-lg font-bold text-red-600">{formatVND(booking.penaltyTotal ?? 0)}</p>
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-stone-500">Hoàn cọc (dự kiến)</p>
            <p className="mt-1 text-lg font-bold text-jade">
              {formatVND(Math.max(0, booking.depositTotal - (booking.penaltyTotal ?? 0)))}
            </p>
          </div>
          {(booking.overdueDays ?? 0) > 0 && (
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-stone-500">Quá hạn</p>
              <p className="mt-1 text-lg font-bold text-red-600">{booking.overdueDays} ngày</p>
              <p className="text-xs text-stone-500">
                Phí quá hạn {formatVND(booking.overdueAmount ?? 0)} ({booking.overdueFeePerDay?.toLocaleString("vi-VN")}đ/ngày)
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Delivery address & Live Delivery Tracker */}
      {(booking.deliverySnapshot ?? booking.deliveryAddress) && (() => {
        const address = booking.deliverySnapshot ?? booking.deliveryAddress!;
        return (
          <div className="mb-6 space-y-4">
            <div className="overflow-hidden rounded-xl border border-sand bg-white shadow-sm">
              <div className="border-b border-sand bg-stone-50 px-6 py-3 flex items-center justify-between">
                <h3 className="text-sm font-bold uppercase tracking-[0.14em] text-stone-600 flex items-center gap-2">
                  <Truck className="h-4 w-4 text-antique" />
                  Địa chỉ giao nhận tận nơi
                </h3>
                {booking.status === "delivering" && (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-800">
                    <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                    Đang trên đường giao hàng
                  </span>
                )}
              </div>
              <div className="p-6">
                <p className="font-medium text-ink">{address.receiverName} - {address.phone}</p>
                <p className="mt-1 text-sm text-stone-600">
                  {[address.line1, address.ward, address.district, address.city].filter(Boolean).join(", ")}
                </p>
              </div>
            </div>

            {deliveryTrack && (
              <div className="space-y-3">
                <h3 className="text-sm font-bold uppercase tracking-[0.14em] text-stone-600 flex items-center gap-2">
                  <Truck className="h-4 w-4 text-antique" />
                  Tiến trình di chuyển của Shipper (Bản đồ thực tế OSRM)
                </h3>
                <DeliveryTracker data={deliveryTrack} />
              </div>
            )}
          </div>
        );
      })()}

      {/* Biên bản bàn giao (Pha 1 xuất kho & Pha 2 giao kiện / tại quầy) */}
      {(booking.handover?.status || booking.status === "ready_for_pickup" || booking.status === "delivering") && (
        <div className="mb-6">
          <HandoverSummary handover={booking.handover} />
        </div>
      )}

      {/* Notes */}
      {booking.note && (
        <div className="mb-6 overflow-hidden rounded-xl border border-sand bg-white shadow-sm">
          <div className="border-b border-sand bg-stone-50 px-6 py-3">
            <h3 className="text-sm font-bold uppercase tracking-[0.14em] text-stone-600">Ghi chú</h3>
          </div>
          <div className="p-6">
            <p className="whitespace-pre-wrap text-sm text-stone-700">{booking.note}</p>
          </div>
        </div>
      )}

      {/* Box B — Thu hồi mẫu cũ (tách biệt với thao tác giao mẫu mới) */}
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
          <div className="mb-6 space-y-2">
            {activeExchange && (
              <div className="rounded-xl border border-amber-300 bg-amber-50/70 p-4 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-1">
                    <p className="font-bold uppercase tracking-wider text-amber-900">
                      Box B · Thu hồi mẫu cũ (Đổi mẫu)
                    </p>
                    <p className="text-amber-950">
                      Mẫu cũ cần thu hồi: <strong>{oldLabel}</strong>
                    </p>
                    <p className="text-amber-800">
                      {exchangePhotoCount > 0
                        ? `Khách đã chụp ${exchangePhotoCount} ảnh/video gửi trả mẫu cũ.`
                        : "Khách chưa tải lên ảnh gửi trả mẫu cũ."}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={actioning}
                    onClick={() => {
                      if (booking.pickupMethod === "delivery") {
                        setReturnReceiptMode("exchange_return");
                        setReturnReceiptOpen(true);
                      } else {
                        void handleConfirmExchangeReturnStore();
                      }
                    }}
                    className="rounded-lg border border-amber-400 bg-amber-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-amber-700 disabled:opacity-50"
                  >
                    {actioning ? "Đang xử lý..." : "Thu hồi mẫu cũ (Đổi mẫu)"}
                  </button>
                </div>
              </div>
            )}

            {resolvedExchanges.map((entry) => {
              const resolvedOldLabel = entry.oldItem
                ? `${entry.oldItem.garmentName}${entry.oldItem.sizeLabel ? ` · Size ${entry.oldItem.sizeLabel}` : ""}${entry.oldItem.assetCode ? ` (${entry.oldItem.assetCode})` : ""}`
                : "mẫu cũ";
              return (
                <div
                  key={entry.complaintId}
                  className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-2.5 text-xs text-emerald-900"
                >
                  ✔ Đã thu hồi <strong>{resolvedOldLabel}</strong>
                  {entry.resolvedAt ? ` lúc ${formatDateTime(entry.resolvedAt)}` : ""}
                </div>
              );
            })}
          </div>
        );
      })()}

      {/* Actions */}
      {(actions.length > 0 || booking.status === "awaiting_payment" || booking.status === "ready_for_pickup" || booking.status === "delivering") && (
        <div className="flex flex-wrap justify-end gap-3 border-t border-sand pt-6">
          {booking.status === "awaiting_payment" && (
            booking.pickupMethod === "delivery" ? (
              <button
                type="button"
                disabled={actioning}
                onClick={handleMarkDeliveryPaid}
                className="rounded-lg bg-jade px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-forest disabled:opacity-50"
              >
                {actioning ? "Đang xử lý..." : `Xác nhận đã nhận tiền QR (${formatVND(booking.rentalTotal + booking.depositTotal + (booking.shippingFee ?? 0))})`}
              </button>
            ) : (
              <button
                type="button"
                disabled={actioning}
                onClick={() => { setSelectedPaymentMethod(booking.paymentMethod === "qr_code" ? "qr_code" : "cash"); setPaymentDialog(true); }}
                className="rounded-lg bg-jade px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-forest disabled:opacity-50"
              >
                {actioning ? "Đang xử lý..." : `Đã thanh toán (${formatVND(booking.rentalTotal + booking.depositTotal + (booking.shippingFee ?? 0))})`}
              </button>
            )
          )}
          {booking.status === "ready_for_pickup" && booking.pickupMethod === "delivery" && booking.handover?.status !== "REJECTED" && (
            <button
              type="button"
              disabled={actioning}
              onClick={() => setDispatchBooking(booking)}
              className="rounded-lg bg-jade px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-forest disabled:opacity-50"
            >
              {actioning ? "Đang xử lý..." : "Lập biên bản xuất kho & Giao VC"}
            </button>
          )}
          {((booking.status === "ready_for_pickup" && booking.pickupMethod === "store_pickup") || booking.status === "delivering" || booking.status === "renting") &&
            booking.handover?.status !== "CONFIRMED" &&
            booking.handover?.status !== "REJECTED" && (
            <button
              type="button"
              disabled={actioning}
              onClick={() => setHandoverBooking(booking)}
              className="rounded-lg bg-jade px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-forest disabled:opacity-50"
            >
              {actioning
                ? "Đang xử lý..."
                : booking.pickupMethod === "delivery" && booking.handover?.status === "PENDING"
                  ? "Xác nhận giao kiện (Đóng biên bản)"
                  : "Xác nhận bàn giao"}
            </button>
          )}
          {(booking.status === "renting" || booking.status === "overdue") && (
            <button
              type="button"
              disabled={actioning}
              onClick={() => {
                if (booking.pickupMethod === "delivery") {
                  setReturnReceiptMode("return");
                  setReturnReceiptOpen(true);
                } else {
                  void handleOperationalTransition("returned");
                }
              }}
              className="rounded-lg bg-lotus px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-oxblood disabled:opacity-50"
            >
              {actioning ? "Đang xử lý..." : "Ghi nhận đã trả đồ"}
            </button>
          )}
          {actions.map((action) => {
            const needsConfirm = CONFIRM_REQUIRED.has(action.status);
            return (
              <button
                key={action.status}
                type="button"
                disabled={actioning}
                onClick={() => {
                  if (needsConfirm) {
                    const labels: Record<string, string> = { cancelled: "hủy", rejected: "từ chối", overdue: "đánh dấu quá hạn" };
                    setConfirmDialog({
                      title: "Xác nhận",
                      message: `Bạn có chắc muốn ${labels[action.status] ?? action.status} đơn này?`,
                      danger: true,
                      onConfirm: () => handleAction(action.status),
                    });
                  } else {
                    handleAction(action.status);
                  }
                }}
                className={`rounded-lg px-5 py-2.5 text-sm font-semibold transition disabled:opacity-50 ${action.style}`}
              >
                {actioning ? "Đang xử lý..." : action.label}
              </button>
            );
          })}
        </div>
      )}

      {/* Payment dialog */}
      {paymentDialog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 backdrop-blur-sm">
          <div className="mx-4 w-full max-w-md rounded-lg border border-sand bg-white p-8 shadow-2xl">
            <h3 className="text-2xl text-ink">Xác nhận thanh toán</h3>
            <p className="mt-1 text-sm text-stone-500">
              Khách: <strong>{booking.customerName ?? "—"}</strong>
            </p>
            <div className="mt-6 rounded-xl bg-jade/5 border border-jade/30 p-4">
              <div className="flex justify-between text-sm">
                <span className="text-stone-600">Tiền thuê</span>
                <span className="font-semibold text-ink">{formatVND(booking.rentalTotal)}</span>
              </div>
              <div className="mt-2 flex justify-between text-sm">
                <span className="text-stone-600">Tiền cọc</span>
                <span className="font-semibold text-ink">{formatVND(booking.depositTotal)}</span>
              </div>
              <div className="mt-3 border-t border-jade/30 pt-3 flex justify-between text-base">
                <span className="font-semibold text-ink">Tổng thu</span>
                <span className="font-bold text-jade">{formatVND(booking.rentalTotal + booking.depositTotal + (booking.shippingFee ?? 0))}</span>
              </div>
            </div>
            <div className="mt-6">
              <label className="mb-3 block text-sm font-semibold uppercase tracking-[0.16em] text-stone-500">
                Phương thức thanh toán
              </label>
              <div className="grid grid-cols-2 gap-3">
                {PAYMENT_METHODS.map((pm) => {
                  const PmIcon = pm.icon;
                  return (
                    <button
                      key={pm.key}
                      type="button"
                      onClick={() => setSelectedPaymentMethod(pm.key)}
                      className={`flex items-center gap-3 rounded-xl border p-3 text-sm font-medium transition ${
                        selectedPaymentMethod === pm.key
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
                onClick={() => setPaymentDialog(false)}
                className="rounded-lg border border-sand px-5 py-2.5 text-sm font-semibold text-stone-600 transition hover:bg-stone-50"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={actioning}
                onClick={handleMarkPaid}
                className="rounded-lg bg-jade px-6 py-2.5 text-sm font-semibold text-white transition hover:bg-forest disabled:opacity-50"
              >
                {actioning ? "Đang xử lý..." : "Xác nhận đã thu tiền"}
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal open={!!confirmDialog} title={confirmDialog?.title??""} message={confirmDialog?.message??""} danger={confirmDialog?.danger} onConfirm={() => { confirmDialog?.onConfirm(); setConfirmDialog(null); }} onCancel={() => setConfirmDialog(null)} />
      <HandoverConfirmationModal
        booking={handoverBooking}
        onClose={() => setHandoverBooking(null)}
        onCompleted={handleHandoverCompleted}
        onError={(message) => setActionError(message)}
      />
      <DispatchDeliveryModal
        booking={dispatchBooking}
        onClose={() => setDispatchBooking(null)}
        onCompleted={handleDispatchCompleted}
        onError={(message) => setActionError(message)}
      />
      <ReturnPackageReceiptModal
        booking={returnReceiptOpen ? booking : null}
        mode={returnReceiptMode}
        onClose={() => setReturnReceiptOpen(false)}
        onCompleted={(updated, message) => {
          setReturnReceiptOpen(false);
          setBooking((prev) => (prev ? { ...prev, ...updated } : prev));
          showToast("success", message);
        }}
        onError={(message) => setActionError(message)}
      />
    </StaffPortalShell>
  );
}