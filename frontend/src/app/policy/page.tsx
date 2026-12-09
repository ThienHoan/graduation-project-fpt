"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { CustomerNavbar } from "@/components/customer/navbar";
import { CustomerFooter } from "@/components/customer/footer";
import { getStoreInfo, type StoreInfo } from "@/lib/api";
import {
  DEFAULT_DAMAGE_FEE_POLICY_ROWS,
  DEFAULT_STORE_CONTACT,
  RENTAL_CONTRACT_SECTIONS,
  RENTAL_POLICY_EFFECTIVE_DATE,
  RENTAL_POLICY_VERSION,
} from "@/lib/rental-policy";
import {
  ArrowRight,
  Clock,
  FileText,
  MapPin,
  Phone,
  Printer,
  Scale,
  ShieldCheck,
} from "lucide-react";

export default function RentalPolicyPage() {
  const [storeInfo, setStoreInfo] = useState<StoreInfo | null>(null);

  useEffect(() => {
    let active = true;
    getStoreInfo()
      .then((res) => {
        if (active && res.success && res.data) {
          setStoreInfo(res.data);
        }
      })
      .catch(() => {
        // Giữ thông tin mặc định khi không tải được từ API
      });
    return () => {
      active = false;
    };
  }, []);

  const storeName = storeInfo?.name?.trim() || DEFAULT_STORE_CONTACT.name;
  const storeAddress = storeInfo?.address?.trim() || DEFAULT_STORE_CONTACT.address;
  const storePhone = storeInfo?.phone?.trim() || DEFAULT_STORE_CONTACT.phone;
  const businessHours = storeInfo?.businessHours?.trim() || DEFAULT_STORE_CONTACT.businessHours;

  return (
    <div className="flex min-h-screen flex-col bg-mist text-ink">
      <CustomerNavbar />

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-10 sm:px-6 lg:px-8">
        {/* Hero Header */}
        <section className="rounded-2xl border border-sand bg-white p-6 shadow-sm sm:p-10">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="max-w-3xl">
              <div className="inline-flex items-center gap-2 rounded-full border border-lotus/25 bg-lotus/5 px-3 py-1 text-xs font-semibold text-lotus">
                <Scale className="h-3.5 w-3.5" />
                <span>Văn bản pháp lý &amp; Quy chuẩn vận hành</span>
              </div>
              <h1 className="mt-4 font-display text-3xl font-bold text-ink sm:text-4xl">
                Hợp Đồng Cho Thuê &amp; Chính Sách Thuê Cổ Phục
              </h1>
              <p className="mt-3 text-sm leading-relaxed text-stone-600 sm:text-base">
                Quy định chính thức về đặt cọc, giữ chỗ, hủy đơn, bảo quản trang phục, phí trả trễ,
                kiểm tra hư hỏng và hoàn trả tiền cọc áp dụng cho mọi đơn thuê tại {storeName}.
              </p>
              <div className="mt-4 flex flex-wrap items-center gap-3 text-xs text-stone-500">
                <span className="rounded-md bg-parchment px-2.5 py-1 font-semibold text-ink">
                  Phiên bản: {RENTAL_POLICY_VERSION}
                </span>
                <span className="rounded-md bg-parchment px-2.5 py-1 font-semibold text-ink">
                  Ngày hiệu lực: {RENTAL_POLICY_EFFECTIVE_DATE}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 print:hidden">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-2 rounded-xl border border-sand bg-mist px-4 py-2.5 text-xs font-semibold text-ink transition hover:border-lotus hover:text-lotus"
              >
                <Printer className="h-4 w-4" />
                In / Lưu PDF
              </button>
              <Link
                href="/catalog"
                className="inline-flex items-center gap-2 rounded-xl bg-lotus px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-oxblood"
              >
                <span>Khám phá bộ sưu tập</span>
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </div>

          {/* Parties / Store Info */}
          <div className="mt-8 grid gap-4 rounded-xl border border-sand/80 bg-parchment/50 p-4 sm:grid-cols-3 sm:p-5">
            <div className="flex items-start gap-2.5">
              <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-lotus" />
              <div className="text-xs leading-relaxed">
                <p className="font-bold uppercase tracking-wider text-stone-500">Bên Cho Thuê (Bên A)</p>
                <p className="mt-1 font-semibold text-ink">{storeName}</p>
                <p className="text-stone-600">{storeAddress}</p>
              </div>
            </div>
            <div className="flex items-start gap-2.5">
              <Phone className="mt-0.5 h-4 w-4 shrink-0 text-lotus" />
              <div className="text-xs leading-relaxed">
                <p className="font-bold uppercase tracking-wider text-stone-500">Liên hệ hỗ trợ</p>
                <p className="mt-1 font-semibold text-ink">{storePhone}</p>
                <p className="text-stone-600">Tiếp nhận sự cố giao nhận &amp; hoàn cọc</p>
              </div>
            </div>
            <div className="flex items-start gap-2.5">
              <Clock className="mt-0.5 h-4 w-4 shrink-0 text-lotus" />
              <div className="text-xs leading-relaxed">
                <p className="font-bold uppercase tracking-wider text-stone-500">Giờ mở cửa showroom</p>
                <p className="mt-1 font-semibold text-ink">{businessHours} hằng ngày</p>
                <p className="text-stone-600">Mốc tính quá hạn tự động: 00:00 ngày kế tiếp</p>
              </div>
            </div>
          </div>
        </section>

        {/* Main Grid: TOC + Contract Content */}
        <div className="mt-8 grid gap-8 lg:grid-cols-12">
          {/* Table of contents */}
          <aside className="lg:col-span-4 print:hidden">
            <div className="rounded-2xl border border-sand bg-white p-5 shadow-xs lg:sticky lg:top-24">
              <div className="flex items-center gap-2 border-b border-sand pb-3">
                <FileText className="h-4 w-4 text-lotus" />
                <h2 className="text-sm font-bold uppercase tracking-wider text-ink">Mục lục điều khoản</h2>
              </div>
              <nav className="mt-3 space-y-1">
                {RENTAL_CONTRACT_SECTIONS.map((section) => (
                  <a
                    key={section.id}
                    href={`#${section.id}`}
                    className="block rounded-lg px-3 py-2 text-xs font-medium text-stone-600 transition hover:bg-parchment hover:text-lotus"
                  >
                    <span className="font-bold text-lotus">{section.number}:</span> {section.title}
                  </a>
                ))}
                <a
                  href="#bieu-phi-boi-thuong"
                  className="block rounded-lg px-3 py-2 text-xs font-medium text-stone-600 transition hover:bg-parchment hover:text-lotus"
                >
                  <span className="font-bold text-lotus">Phụ lục:</span> Bảng định mức bồi thường
                </a>
              </nav>

              <div className="mt-5 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 text-xs text-emerald-900">
                <div className="flex items-center gap-1.5 font-bold">
                  <ShieldCheck className="h-4 w-4 text-emerald-700" />
                  <span>Cam kết hoàn cọc minh bạch</span>
                </div>
                <p className="mt-1 leading-relaxed text-emerald-800/90">
                  Mọi khoản khấu trừ đều có biên bản, ảnh đối chiếu trước–sau và chứng từ hoàn tiền công khai trên tài khoản khách hàng.
                </p>
              </div>
            </div>
          </aside>

          {/* Contract Clauses */}
          <div className="space-y-6 lg:col-span-8">
            {RENTAL_CONTRACT_SECTIONS.map((section) => (
              <section
                key={section.id}
                id={section.id}
                className="scroll-mt-24 rounded-2xl border border-sand bg-white p-6 shadow-xs sm:p-7"
              >
                <div className="border-b border-sand pb-3">
                  <span className="text-xs font-bold uppercase tracking-[0.16em] text-lotus">
                    {section.number}
                  </span>
                  <h2 className="mt-1 font-display text-2xl font-bold text-ink">{section.title}</h2>
                  <p className="mt-1 text-xs text-stone-500">{section.summary}</p>
                </div>

                <ul className="mt-4 space-y-3 text-sm leading-relaxed text-stone-700">
                  {section.items.map((item, idx) => (
                    <li key={idx} className="flex items-start gap-2.5">
                      <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-lotus" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </section>
            ))}

            {/* Appendix: Damage Fee Table */}
            <section
              id="bieu-phi-boi-thuong"
              className="scroll-mt-24 rounded-2xl border border-sand bg-white p-6 shadow-xs sm:p-7"
            >
              <div className="border-b border-sand pb-3">
                <span className="text-xs font-bold uppercase tracking-[0.16em] text-lotus">
                  Phụ lục hợp đồng
                </span>
                <h2 className="mt-1 font-display text-2xl font-bold text-ink">
                  Bảng Định Mức Bồi Thường Hư Hỏng / Mất Đồ
                </h2>
                <p className="mt-1 text-xs text-stone-500">
                  Áp dụng khi trang phục phát sinh hư hại trong kỳ thuê. Tổng mức phạt của mỗi sản phẩm được giới hạn tối đa bằng 100% giá trị định giá sản phẩm đó.
                </p>
              </div>

              <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-[560px] border-collapse text-left text-xs sm:text-sm">
                  <thead>
                    <tr className="border-b border-sand bg-parchment/70 text-stone-600">
                      <th className="px-3.5 py-3 font-semibold">Hạng mục lỗi</th>
                      <th className="px-3.5 py-3 font-semibold">Mức độ</th>
                      <th className="px-3.5 py-3 font-semibold">Định mức phạt</th>
                      <th className="px-3.5 py-3 font-semibold">Ghi chú áp dụng</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-sand/70">
                    {DEFAULT_DAMAGE_FEE_POLICY_ROWS.map((row) => (
                      <tr key={row.label} className="hover:bg-mist/50">
                        <td className="px-3.5 py-3 font-medium text-ink">{row.label}</td>
                        <td className="px-3.5 py-3 text-stone-600">{row.severityLabel}</td>
                        <td className="px-3.5 py-3 font-bold text-lotus">{row.feeText}</td>
                        <td className="px-3.5 py-3 text-xs text-stone-500">{row.note}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        </div>
      </main>

      <CustomerFooter />
    </div>
  );
}

