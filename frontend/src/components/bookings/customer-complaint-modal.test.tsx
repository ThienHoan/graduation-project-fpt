import { render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { CustomerComplaintModal } from "./customer-complaint-modal";
import type { BookingResponse } from "@/lib/api";

vi.mock("@/lib/api", () => ({
  createBookingComplaint: vi.fn(),
  getBookingComplaints: vi.fn().mockResolvedValue({ success: true, data: [] }),
  getCustomerBookingInspections: vi.fn().mockResolvedValue({ success: true, data: [] }),
}));

vi.mock("@/lib/upload", () => ({
  uploadFile: vi.fn(),
}));

function makeBooking(overrides?: Partial<BookingResponse>): BookingResponse {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    status: "renting",
    rentalStartDate: "2026-12-10",
    rentalEndDate: "2026-12-12",
    days: 3,
    pickupMethod: "store_pickup",
    rentalTotal: 300000,
    depositTotal: 500000,
    shippingFee: 0,
    paymentMethod: "cash",
    note: null,
    createdAt: "2026-12-09T10:00:00.000Z",
    items: [],
    ...overrides,
  };
}

describe("CustomerComplaintModal — context filtering", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("hides all delivery categories and shipping options for store_pickup bookings", async () => {
    render(
      <CustomerComplaintModal
        booking={makeBooking({ pickupMethod: "store_pickup", status: "renting" })}
        onClose={vi.fn()}
        onCreated={vi.fn()}
        onError={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText(/đồng kiểm trực tiếp 1-1 tại quầy/i)).toBeInTheDocument();
    });

    expect(screen.queryByText(/Không ưng ý \/ đổi ý khi nhận hàng giao tận nơi/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Giao sai mẫu \/ sai size/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Phương án hỗ trợ mong muốn/)).not.toBeInTheDocument();
  });

  it("shows delivery categories and 30-min countdown for delivery bookings within window", async () => {
    const tenMinutesAgo = new Date(Date.now() - 10 * 60 * 1000).toISOString();
    render(
      <CustomerComplaintModal
        booking={makeBooking({
          pickupMethod: "delivery",
          status: "renting",
          deliveredAt: tenMinutesAgo,
        })}
        onClose={vi.fn()}
        onCreated={vi.fn()}
        onError={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText(/Không ưng ý \/ đổi ý khi nhận hàng giao tận nơi/)).toBeInTheDocument();
    });
    expect(screen.getByText(/cửa sổ 30 phút/i)).toBeInTheDocument();
  });

  it("hides delivery complaint categories while delivering in Phase 1 (handoverStatus = PENDING)", async () => {
    render(
      <CustomerComplaintModal
        booking={makeBooking({
          pickupMethod: "delivery",
          status: "delivering",
          handover: {
            status: "PENDING",
            conditionBeforeRental: "GOOD",
            images: [],
            note: null,
            receiverName: null,
            deliveryPersonName: null,
            receiverPhone: null,
            correctProduct: true,
            noVisibleDefect: true,
            customerAgreed: false,
            decidedAt: null,
            receivedAt: null,
            confirmedBy: null,
            history: [],
          },
        })}
        onClose={vi.fn()}
        onCreated={vi.fn()}
        onError={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText(/Gửi Khiếu Nại \/ Yêu Cầu Đổi Trả/i)).toBeInTheDocument();
    });
    expect(screen.queryByText(/Không ưng ý \/ đổi ý khi nhận hàng giao tận nơi/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Giao sai mẫu \/ sai size/)).not.toBeInTheDocument();
  });
});
