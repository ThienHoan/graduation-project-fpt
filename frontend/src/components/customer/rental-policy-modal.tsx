"use client";

import Link from "next/link";
import { useEffect } from "react";
import { ExternalLink, FileText, Printer, ShieldCheck, X } from "lucide-react";
import {
  DEFAULT_DAMAGE_FEE_POLICY_ROWS,
  DEFAULT_STORE_CONTACT,
  RENTAL_CONTRACT_SECTIONS,
  RENTAL_POLICY_EFFECTIVE_DATE,
  RENTAL_POLICY_VERSION,
} from "@/lib/rental-policy";

type Props = {
  open: boolean;
  onClose: () => void;
  onAccept?: () => void;
  storeInfo?: {
    name?: string | null;
    address?: string | null;
    phone?: string | null;
    businessHours?: string | null;
  } | null;
};

export function RentalPolicyModal({ open, onClose, onAccept, storeInfo }: Props) {
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  const storeName = storeInfo?.name?.trim() || DEFAULT_STORE_CONTACT.name;
  const storeAddress = storeInfo?.address?.trim() || DEFAULT_STORE_CONTACT.address;
  const storePhone = storeInfo?.phone?.trim() || DEFAULT_STORE_CONTACT.phone;
  const businessHours = storeInfo?.businessHours?.trim() || DEFAULT_STORE_CONTACT.businessHours;

  return (
    <div
      data-lenis-prevent
      data-lenis-prevent-wheel
      data-lenis-prevent-touch
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="rental-policy-modal-title"
        data-lenis-prevent
        data-lenis-prevent-wheel
        data-lenis-prevent-touch
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-sand bg-white shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-sand bg-parchment/70 px-6 py-5">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-lotus/10 text-lotus">
              <FileText className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 id="rental-policy-modal-title" className="font-display text-2xl font-bold text-ink">
                  Hợp Đồng &amp; Chính Sách Thuê Cổ Phục
                </h2>
                <span className="rounded-full bg-lotus/10 px-2.5 py-0.5 text-[11px] font-semibold text-lotus">
                  {RENTAL_POLICY_VERSION} · Hiệu lực {RENTAL_POLICY_EFFECTIVE_DATE}
                </span>
              </div>
              <p className="mt-1 text-xs text-stone-600">
                {storeName} · {storeAddress} · Hotline: {storePhone} ({businessHours})
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng hợp đồng"
            className="rounded-full p-2 text-stone-400 transition hover:bg-white hover:text-ink"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div
          data-lenis-prevent
          data-lenis-prevent-wheel
          data-lenis-prevent-touch
          className="min-h-0 flex-1 space-y-6 overflow-y-auto overscroll-contain px-6 py-6 text-sm text-stone-700"
        >
          <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 text-xs leading-relaxed text-amber-950">
            <p className="font-semibold">
              Lưu ý quan trọng trước khi xác nhận đặt lịch:
            </p>
            <p className="mt-1">
              Văn bản dưới đây quy định đầy đủ quyền, nghĩa vụ của Bên Cho Thuê ({storeName}) và Bên Thuê (Khách hàng),
              bao gồm thời hạn giữ chỗ đơn QR (30 phút), giữ tiền cọc 100%, phí trả trễ (10.000đ/ngày sau 00:00),
              biểu phí bồi thường hư hỏng/mất đồ và quy trình hoàn cọc.
            </p>
          </div>

          <div className="space-y-5">
            {RENTAL_CONTRACT_SECTIONS.map((section) => (
              <section key={section.id} className="rounded-xl border border-sand/80 bg-mist/40 p-4 sm:p-5">
                <div className="flex flex-wrap items-baseline gap-2 border-b border-sand/70 pb-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-lotus">{section.number}</span>
                  <h3 className="text-base font-bold text-ink">{section.title}</h3>
                </div>
                <ul className="mt-3 space-y-2 text-xs sm:text-sm leading-relaxed text-stone-700">
                  {section.items.map((item, idx) => (
                    <li key={idx} className="flex items-start gap-2">
                      <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-lotus" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>

          {/* Damage fee table */}
          <section className="rounded-xl border border-sand bg-white p-4 sm:p-5">
            <h3 className="text-base font-bold text-ink">
              Phụ lục: Bảng Định Mức Bồi Thường Hư Hỏng / Mất Đồ
            </h3>
            <p className="mt-1 text-xs text-stone-500">
              Tổng tiền phạt của một trang phục không vượt quá 100% giá trị định giá của trang phục đó.
            </p>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[540px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-sand bg-parchment/60 text-stone-600">
                    <th className="px-3 py-2.5 font-semibold">Loại lỗi / Hư hại</th>
                    <th className="px-3 py-2.5 font-semibold">Mức độ</th>
                    <th className="px-3 py-2.5 font-semibold">Mức bồi thường</th>
                    <th className="px-3 py-2.5 font-semibold">Ghi chú</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-sand/60">
                  {DEFAULT_DAMAGE_FEE_POLICY_ROWS.map((row) => (
                    <tr key={row.label}>
                      <td className="px-3 py-2.5 font-medium text-ink">{row.label}</td>
                      <td className="px-3 py-2.5 text-stone-600">{row.severityLabel}</td>
                      <td className="px-3 py-2.5 font-semibold text-lotus">{row.feeText}</td>
                      <td className="px-3 py-2.5 text-stone-500">{row.note}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-sand bg-mist/60 px-6 py-4">
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/policy"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border border-sand bg-white px-3.5 py-2 text-xs font-semibold text-stone-700 transition hover:border-lotus hover:text-lotus"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Mở trang riêng
            </Link>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-sand bg-white px-3.5 py-2 text-xs font-semibold text-stone-700 transition hover:border-lotus hover:text-lotus"
            >
              <Printer className="h-3.5 w-3.5" />
              In hợp đồng
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-sand bg-white px-4 py-2 text-xs font-semibold text-stone-600 transition hover:bg-stone-50"
            >
              Đóng
            </button>
            {onAccept && (
              <button
                type="button"
                onClick={() => {
                  onAccept();
                  onClose();
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-lotus px-4 py-2 text-xs font-semibold text-white transition hover:bg-oxblood"
              >
                <ShieldCheck className="h-4 w-4" />
                Tôi đồng ý điều khoản
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

