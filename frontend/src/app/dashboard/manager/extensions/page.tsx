"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ManagerPortalShell } from "@/components/heritage/ui";
import {
  approveExtensionReview,
  listExtensionReviews,
  rejectExtensionReview,
  type ExtensionReviewItem,
} from "@/lib/api";
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  Loader2,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from "lucide-react";

function formatDate(iso: string) {
  const [y, m, d] = iso.slice(0, 10).split("-");
  return `${d}/${m}/${y}`;
}

function formatVND(amount: number) {
  return new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND" }).format(amount);
}

const STATUS_LABEL: Record<string, { label: string; className: string }> = {
  awaiting_review: { label: "Chờ duyệt", className: "bg-sky-50 text-sky-700 border-sky-200" },
  pending: { label: "Đã duyệt · chờ khách thanh toán", className: "bg-amber-50 text-amber-700 border-amber-200" },
  applied: { label: "Đã gia hạn", className: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  rejected: { label: "Đã từ chối", className: "bg-rose-50 text-rose-700 border-rose-200" },
  expired: { label: "Hết hạn", className: "bg-stone-100 text-stone-600 border-stone-200" },
  cancelled: { label: "Khách đã rút", className: "bg-stone-100 text-stone-600 border-stone-200" },
  failed: { label: "Thất bại", className: "bg-rose-50 text-rose-700 border-rose-200" },
};

/**
 * Quản lý duyệt yêu cầu gia hạn trùng lịch đơn đã đặt trước.
 * Nguyên tắc: đơn đặt trước luôn được ưu tiên. Chỉ duyệt được khi kho đủ
 * (vd. sau khi gán chiếc khác cùng size cho đơn đặt trước); hệ thống kiểm tra lại khi duyệt.
 */
export default function ManagerExtensionReviewsPage() {
  const [tab, setTab] = useState<"awaiting_review" | "reviewed">("awaiting_review");
  const [items, setItems] = useState<ExtensionReviewItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [actingId, setActingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const res = await listExtensionReviews(tab);
    if (res?.success && res.data) setItems(res.data);
    else setError(res?.message ?? "Không tải được danh sách yêu cầu gia hạn.");
    setLoading(false);
  }, [tab]);

  useEffect(() => {
    void load();
  }, [load]);

  async function approve(item: ExtensionReviewItem) {
    setActingId(item.id);
    setError(null);
    setNotice(null);
    const res = await approveExtensionReview(item.id, notes[item.id]?.trim() || undefined);
    setActingId(null);
    if (!res?.success) {
      setError(res?.message ?? "Không thể duyệt yêu cầu.");
      void load();
      return;
    }
    setNotice(
      res.data?.status === "applied"
        ? `Đã gia hạn đơn ${item.bookingCode} đến ${formatDate(item.newEndDate)} (không phát sinh phí).`
        : `Đã duyệt đơn ${item.bookingCode}. Lịch được giữ và link thanh toán đã gửi cho khách.`,
    );
    void load();
  }

  async function reject(item: ExtensionReviewItem) {
    setActingId(item.id);
    setError(null);
    setNotice(null);
    const res = await rejectExtensionReview(item.id, notes[item.id]?.trim() || undefined);
    setActingId(null);
    if (!res?.success) {
      setError(res?.message ?? "Không thể từ chối yêu cầu.");
      return;
    }
    setNotice(`Đã từ chối gia hạn đơn ${item.bookingCode}. Khách đã được thông báo, hạn trả giữ nguyên.`);
    void load();
  }

  return (
    <ManagerPortalShell
      active="extension-reviews"
      title="Duyệt gia hạn"
      subtitle="Yêu cầu gia hạn trùng lịch đơn đã đặt trước — đơn đặt trước luôn được ưu tiên"
    >
      <div className="space-y-5">
        <section className="rounded-xl border border-sky-200 bg-sky-50/70 p-4 text-sm text-sky-950">
          <p className="flex items-center gap-2 font-semibold">
            <ShieldCheck className="h-4 w-4" /> Nguyên tắc duyệt
          </p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-xs leading-relaxed text-sky-900">
            <li>Gia hạn không đụng đơn nào vẫn tự động như cũ; chỉ yêu cầu trùng đơn đặt trước mới vào đây.</li>
            <li>
              Chỉ duyệt được khi kho đủ cho cả đơn đặt trước, ví dụ sau khi{" "}
              <Link href="/dashboard/manager#assets" className="font-semibold underline">
                gán chiếc khác cùng size
              </Link>{" "}
              cho đơn đặt trước. Hệ thống kiểm tra lại kho lúc bấm duyệt.
            </li>
            <li>Không xếp được thì từ chối — khách được báo ngay và hạn trả giữ nguyên.</li>
          </ul>
        </section>

        <section className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex gap-2">
            {([
              ["awaiting_review", "Chờ duyệt"],
              ["reviewed", "Đã xử lý"],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setTab(key)}
                className={`rounded-full px-4 py-1.5 text-sm font-semibold transition ${
                  tab === key ? "bg-lotus text-white" : "border border-sand bg-white text-stone-600 hover:border-lotus"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-sand bg-white px-3 py-1.5 text-sm text-stone-600 hover:border-lotus"
          >
            <RefreshCw className="h-4 w-4" /> Kiểm tra lại kho
          </button>
        </section>

        {notice && (
          <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800">{notice}</p>
        )}
        {error && <p className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">{error}</p>}

        {loading ? (
          <div className="flex items-center justify-center gap-2 py-16 text-sm text-stone-500">
            <Loader2 className="h-4 w-4 animate-spin" /> Đang tải...
          </div>
        ) : items.length === 0 ? (
          <div className="rounded-xl border border-dashed border-sand bg-white py-16 text-center text-sm text-stone-500">
            {tab === "awaiting_review" ? "Không có yêu cầu gia hạn nào cần duyệt." : "Chưa có yêu cầu nào được xử lý."}
          </div>
        ) : (
          <div className="space-y-4">
            {items.map((item) => {
              const badge = STATUS_LABEL[item.status] ?? { label: item.status, className: "bg-stone-100 text-stone-600 border-stone-200" };
              const isOpen = item.status === "awaiting_review";
              const acting = actingId === item.id;
              return (
                <article key={item.id} className="space-y-4 rounded-xl border border-sand bg-white p-5 shadow-2xs">
                  <header className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded border border-sand bg-parchment px-2 py-0.5 font-mono text-sm font-bold text-lotus">
                          {item.bookingCode}
                        </span>
                        <span className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${badge.className}`}>{badge.label}</span>
                      </div>
                      <p className="mt-1.5 text-sm text-stone-600">
                        {item.customerName ?? "Khách hàng"}
                        {item.customerPhone ? ` · ${item.customerPhone}` : ""} ·{" "}
                        {item.garments.map((g) => `${g.name}${g.sizeLabel ? ` (${g.sizeLabel})` : ""}${g.assetCode ? ` · ${g.assetCode}` : ""}`).join(", ")}
                      </p>
                    </div>
                    <div className="text-right text-sm">
                      <p className="flex items-center justify-end gap-1.5 text-stone-600">
                        <CalendarClock className="h-4 w-4" />
                        {formatDate(item.previousEndDate)} <ArrowRight className="h-3.5 w-3.5" />
                        <strong className="text-ink">{formatDate(item.newEndDate)}</strong>
                        <span className="text-stone-400">(+{item.extraDays} ngày)</span>
                      </p>
                      <p className="mt-1 font-semibold text-lotus">{formatVND(item.amount)}</p>
                    </div>
                  </header>

                  {isOpen && item.liveConflicts && (
                    item.canApprove ? (
                      <div className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">
                        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                        <span>Kho hiện đã đủ cho cả đơn đặt trước và ngày gia hạn — có thể duyệt.</span>
                      </div>
                    ) : (
                      <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
                        <p className="flex items-center gap-1.5 font-semibold">
                          <AlertTriangle className="h-4 w-4" /> Kho chưa đủ — đơn đặt trước đang được ưu tiên
                        </p>
                        <ul className="list-disc space-y-0.5 pl-5 text-xs">
                          {item.liveConflicts.map((c, idx) => (
                            <li key={`${c.name}-${idx}`}>
                              <strong>{c.name}</strong>: {c.reason}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )
                  )}

                  {isOpen && item.conflictingBookings.length > 0 && (
                    <div className="overflow-x-auto">
                      <p className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-stone-500">
                        Đơn cần cùng size trong những ngày này
                      </p>
                      <table className="w-full text-left text-xs">
                        <thead className="text-stone-500">
                          <tr>
                            <th className="py-1 pr-3 font-medium">Đơn</th>
                            <th className="py-1 pr-3 font-medium">Khách</th>
                            <th className="py-1 pr-3 font-medium">Ngày thuê</th>
                            <th className="py-1 pr-3 font-medium">Trang phục</th>
                            <th className="py-1 pr-3 font-medium">Áo đã gán</th>
                          </tr>
                        </thead>
                        <tbody>
                          {item.conflictingBookings.map((b) => (
                            <tr key={`${b.bookingId}-${b.assetCode ?? "none"}`} className="border-t border-sand/70">
                              <td className="py-1.5 pr-3 font-mono font-semibold text-lotus">{b.bookingCode}</td>
                              <td className="py-1.5 pr-3">{b.customerName ?? "—"}</td>
                              <td className="py-1.5 pr-3">
                                {formatDate(b.rentalStartDate)} → {formatDate(b.rentalEndDate)}
                              </td>
                              <td className="py-1.5 pr-3">
                                {b.garmentName}
                                {b.sizeLabel ? ` (${b.sizeLabel})` : ""}
                              </td>
                              <td className="py-1.5 pr-3">{b.assetCode ?? <span className="text-amber-700">Chưa gán</span>}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {!isOpen && item.reviewNote && (
                    <p className="rounded-lg bg-parchment/50 px-3 py-2 text-xs text-stone-600">Ghi chú quản lý: {item.reviewNote}</p>
                  )}

                  {isOpen && (
                    <div className="flex flex-col gap-3 border-t border-sand pt-4 sm:flex-row sm:items-end">
                      <label className="flex-1 text-xs font-semibold text-stone-600">
                        Ghi chú gửi khách (không bắt buộc)
                        <input
                          type="text"
                          maxLength={500}
                          value={notes[item.id] ?? ""}
                          onChange={(e) => setNotes((prev) => ({ ...prev, [item.id]: e.target.value }))}
                          placeholder="VD: Đã có khách đặt từ 18/12, mong bạn thông cảm"
                          className="mt-1 w-full rounded-lg border border-sand px-3 py-2 text-sm font-normal text-ink focus:border-lotus focus:outline-none"
                        />
                      </label>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={acting}
                          onClick={() => void reject(item)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-white px-4 py-2 text-sm font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-60"
                        >
                          <XCircle className="h-4 w-4" /> Từ chối
                        </button>
                        <button
                          type="button"
                          disabled={acting || !item.canApprove}
                          title={item.canApprove ? undefined : "Kho chưa đủ — điều phối tài sản cho đơn đặt trước rồi bấm Kiểm tra lại kho"}
                          onClick={() => void approve(item)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-lotus px-4 py-2 text-sm font-semibold text-white hover:bg-oxblood disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {acting ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                          Duyệt & gửi link thanh toán
                        </button>
                      </div>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>
    </ManagerPortalShell>
  );
}
