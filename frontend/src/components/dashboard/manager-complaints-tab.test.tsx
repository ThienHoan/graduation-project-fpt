import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ManagerComplaintsTab } from "./manager-complaints-tab";
import type { BookingComplaintResponse } from "@/lib/api";

vi.mock("@/lib/api", () => ({
  getStaffComplaints: vi.fn(),
  resolveStaffComplaint: vi.fn(),
}));

function makeComplaint(overrides?: Partial<BookingComplaintResponse>): BookingComplaintResponse {
  return {
    id: "comp-1",
    bookingId: "abcd1234-0000-4000-8000-000000000001",
    customerId: "cust-1",
    customerName: "Nguyễn Văn A",
    customerPhone: "0905123456",
    inspectionSessionId: null,
    category: "delivery_mismatch",
    faultParty: "pending",
    resolutionOption: "exchange",
    status: "open",
    description: "Shop giao nhầm size áo",
    evidenceImages: ["https://example.com/ev1.jpg"],
    deadlineAt: null,
    resolvedBy: null,
    resolverName: null,
    resolvedNote: null,
    resolvedAt: null,
    createdAt: "2026-12-10T08:00:00.000Z",
    updatedAt: "2026-12-10T08:00:00.000Z",
    bookingSummary: {
      id: "abcd1234-0000-4000-8000-000000000001",
      status: "delivering",
      pickupMethod: "delivery",
      rentalTotal: 300000,
      depositTotal: 500000,
      shippingFee: 35000,
      penaltyTotal: 0,
      totalPaid: 835000,
      refundIfShopFault: 835000,
      refundIfCustomerFault: 800000,
      items: [
        {
          id: "item-1",
          garmentName: "Áo Tấc Đỏ",
          sizeLabel: "M",
          assetCode: "AT-01",
          imageUrl: null,
          depositAmount: 300000,
        },
        {
          id: "item-2",
          garmentName: "Áo Ngũ Thân",
          sizeLabel: "L",
          assetCode: "NT-02",
          imageUrl: null,
          depositAmount: 200000,
        },
      ],
      layer1HandoverImages: ["https://example.com/l1.jpg"],
      layer2ReturnEvidence: {
        images: ["https://example.com/l2.jpg"],
        customerSubmittedAt: "2026-12-10T09:00:00.000Z",
        carrierName: "GHN",
        trackingCode: "GHN123",
        note: null,
      },
      layer3Inspections: [],
      refunds: [],
      returnImages: [],
    },
    ...overrides,
  };
}

describe("ManagerComplaintsTab", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders 3-layer comparison and allows selecting specific garment item on approve_exchange", async () => {
    const { getStaffComplaints, resolveStaffComplaint } = await import("@/lib/api");
    vi.mocked(getStaffComplaints).mockResolvedValue({
      success: true,
      data: [makeComplaint()],
    });
    vi.mocked(resolveStaffComplaint).mockResolvedValue({
      success: true,
      data: makeComplaint({ status: "resolved", faultParty: "shop" }),
    });

    const onToast = vi.fn();
    render(<ManagerComplaintsTab onToast={onToast} />);

    await waitFor(() => {
      expect(screen.getByText(/Đơn #ABCD1234/)).toBeInTheDocument();
    });
    expect(screen.getByText(/Lớp 1 · Bàn giao đi \(1\)/)).toBeInTheDocument();
    expect(screen.getByText(/Lớp 2 · Khách gửi trả \(1\)/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Xử lý khiếu nại/i }));

    await waitFor(() => {
      expect(screen.getByText(/Chọn món cần đổi mẫu/i)).toBeInTheDocument();
    });

    const refundOption = screen.getByRole("option", { name: /Hoàn tất trả hàng & Tạo phiếu hoàn tiền/ });
    expect(refundOption).toBeDisabled();

    // combobox[0] is the status filter on the page; inside modal: [1]=faultParty, [2]=action, [3]=bookingItemId
    const itemSelect = screen.getAllByRole("combobox")[3];
    fireEvent.change(itemSelect, { target: { value: "item-2" } });

    fireEvent.change(screen.getByPlaceholderText(/Ghi rõ lý do/i), {
      target: { value: "Duyệt đổi bộ Áo Ngũ Thân size L" },
    });

    fireEvent.click(screen.getByRole("button", { name: /Xác nhận xử lý/i }));

    await waitFor(() => {
      expect(resolveStaffComplaint).toHaveBeenCalledWith(
        "comp-1",
        expect.objectContaining({
          action: "approve_exchange",
          faultParty: "shop",
          bookingItemId: "item-2",
          resolvedNote: "Duyệt đổi bộ Áo Ngũ Thân size L",
        }),
      );
    });
    expect(onToast).toHaveBeenCalledWith("success", expect.any(String));
  });

  it("normalizes faultParty to customer when switching action to reject", async () => {
    const { getStaffComplaints, resolveStaffComplaint } = await import("@/lib/api");
    vi.mocked(getStaffComplaints).mockResolvedValue({
      success: true,
      data: [makeComplaint({ resolutionOption: "return_refund" })],
    });
    vi.mocked(resolveStaffComplaint).mockResolvedValue({
      success: true,
      data: makeComplaint({ status: "rejected", faultParty: "customer" }),
    });

    render(<ManagerComplaintsTab />);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Xử lý khiếu nại/i })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: /Xử lý khiếu nại/i }));

    const actionSelect = screen.getAllByRole("combobox")[2];
    fireEvent.change(actionSelect, { target: { value: "reject" } });

    const faultSelect = screen.getAllByRole("combobox")[1] as HTMLSelectElement;
    expect(faultSelect.disabled).toBe(true);
    expect(faultSelect.value).toBe("customer");

    fireEvent.change(screen.getByPlaceholderText(/Ghi rõ lý do/i), {
      target: { value: "Bằng chứng không hợp lệ" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Xác nhận xử lý/i }));

    await waitFor(() => {
      expect(resolveStaffComplaint).toHaveBeenCalledWith(
        "comp-1",
        expect.objectContaining({
          action: "reject",
          faultParty: "customer",
        }),
      );
    });
  });

  it("hides approve_return_refund action when booking is already refund_pending", async () => {
    const { getStaffComplaints } = await import("@/lib/api");
    vi.mocked(getStaffComplaints).mockResolvedValue({
      success: true,
      data: [
        makeComplaint({
          bookingSummary: {
            ...makeComplaint().bookingSummary!,
            status: "refund_pending",
          },
        }),
      ],
    });

    render(<ManagerComplaintsTab />);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Xử lý khiếu nại/i })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: /Xử lý khiếu nại/i }));

    expect(screen.queryByRole("option", { name: /Hủy đơn & Tạo phiếu hoàn tiền/ })).not.toBeInTheDocument();
    expect(screen.getByRole("option", { name: /Xác nhận đã hỗ trợ/ })).toBeInTheDocument();
  });

  it("defaults to confirm_exchange_return when exchange complaint is awaiting_return or under_review", async () => {
    const { getStaffComplaints, resolveStaffComplaint } = await import("@/lib/api");
    vi.mocked(getStaffComplaints).mockResolvedValue({
      success: true,
      data: [
        makeComplaint({
          status: "under_review",
          resolutionOption: "exchange",
          faultParty: "shop",
        }),
      ],
    });
    vi.mocked(resolveStaffComplaint).mockResolvedValue({
      success: true,
      data: makeComplaint({ status: "resolved", resolutionOption: "exchange", faultParty: "shop" }),
    });

    render(<ManagerComplaintsTab />);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Xử lý khiếu nại/i })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: /Xử lý khiếu nại/i }));

    expect(
      screen.getByRole("option", { name: /Đã nhận lại mẫu cũ — Hoàn tất đổi mẫu/i }),
    ).toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText(/Ghi rõ lý do/i), {
      target: { value: "Đã nhận lại áo cũ từ shipper" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Xác nhận xử lý/i }));

    await waitFor(() => {
      expect(resolveStaffComplaint).toHaveBeenCalledWith(
        "comp-1",
        expect.objectContaining({
          action: "confirm_exchange_return",
          faultParty: "shop",
          resolvedNote: "Đã nhận lại áo cũ từ shipper",
        }),
      );
    });
  });
});
