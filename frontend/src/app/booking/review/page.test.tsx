/**
 * @blast-radius: ui
 * Behavioral unit tests for BookingReviewPage: empty cart, terms agreement, order confirmation.
 */
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const push = vi.fn();
const replace = vi.fn();
let mockSearchParams = new URLSearchParams({
  startDate: "2026-11-01",
  endDate: "2026-11-03",
  pickupMethod: "store_pickup",
});

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace }),
  useSearchParams: () => mockSearchParams,
}));

vi.mock("@/lib/cart", () => ({
  getCart: vi.fn(),
  clearCart: vi.fn(),
  removeFromCart: vi.fn(() => []),
}));

vi.mock("@/lib/accessory-selection", () => ({
  clearAccessorySelection: vi.fn(),
  flattenAccessorySelection: vi.fn(() => []),
  getAccessorySelection: vi.fn(() => ({})),
  pruneAccessorySelection: vi.fn(() => ({})),
  removeGarmentAccessories: vi.fn(() => ({})),
  setAccessorySelection: vi.fn(),
}));

vi.mock("@/lib/api", () => ({
  checkAvailability: vi.fn().mockResolvedValue({ success: true, data: { garmentSizeId: "s-1", available: true, availableCount: 2, totalAssets: 2 } }),
  createBooking: vi.fn(),
  createPaymentLink: vi.fn(),
  getAvailableVouchers: vi.fn().mockResolvedValue({ success: true, data: [] }),
  getGarmentAccessories: vi.fn().mockResolvedValue({ success: true, data: [] }),
  getMyAddresses: vi.fn().mockResolvedValue({ success: true, data: [] }),
  getMyLoyalty: vi.fn().mockResolvedValue({ success: true, data: null }),
  getRentalQuote: vi.fn().mockResolvedValue({
    success: true,
    data: [{ sizeId: "s-1", subtotal: 400000, breakdown: [] }],
  }),
  normalizePickupMethod: vi.fn((m) => m ?? "store_pickup"),
  validateVoucher: vi.fn(),
}));

vi.mock("@/components/customer/navbar", () => ({
  CustomerNavbar: () => <nav>Mock Navbar</nav>,
}));

vi.mock("@/components/customer/footer", () => ({
  CustomerFooter: () => <footer>Mock Footer</footer>,
}));

import { checkAvailability, createBooking, createPaymentLink, getRentalQuote } from "@/lib/api";
import { storeAuthSession } from "@/lib/auth";
import { getCart, clearCart } from "@/lib/cart";
import BookingReviewPage from "./page";

const mockedCheckAvailability = vi.mocked(checkAvailability);
const mockedGetCart = vi.mocked(getCart);
const mockedCreateBooking = vi.mocked(createBooking);
const mockedCreatePaymentLink = vi.mocked(createPaymentLink);

describe("BookingReviewPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    mockedCheckAvailability.mockResolvedValue({
      success: true,
      data: { garmentSizeId: "s-1", available: true, availableCount: 2, totalAssets: 2 },
    });
    mockSearchParams = new URLSearchParams({
      startDate: "2026-11-01",
      endDate: "2026-11-03",
      pickupMethod: "store_pickup",
    });
  });

  it("renders empty cart state when no items in cart", () => {
    mockedGetCart.mockReturnValue([]);

    render(<BookingReviewPage />);

    expect(screen.getAllByText("Giỏ hàng trống").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole("link", { name: /Khám phá bộ sưu tập/i })).toBeInTheDocument();
  });

  it("submits booking after agreeing to terms and conditions", async () => {
    const user = userEvent.setup();
    storeAuthSession({
      accessToken: "valid-token",
      user: { id: "u-1", email: "khach@example.com", role: "customer", isActive: true, fullName: "Khách", phone: null },
    });
    mockedGetCart.mockReturnValue([
      {
        garmentId: "g-1",
        garmentSizeId: "s-1",
        name: "Áo Tấc Cung Đình",
        sizeLabel: "L",
        dailyPrice: 200000,
        depositAmount: 500000,
        imageUrl: "/img/ao-tac.jpg",
      },
    ]);

    mockedCreateBooking.mockResolvedValueOnce({
      success: true,
      data: {
        id: "book-success-999",
        status: "confirmed",
      } as never,
    });

    render(<BookingReviewPage />);

    expect(screen.getAllByText("Áo Tấc Cung Đình").length).toBeGreaterThanOrEqual(1);

    const confirmBtn = screen.getByRole("button", { name: /Xác nhận đặt lịch/i });
    expect(confirmBtn).toBeDisabled();

    // Check terms agreement checkbox
    const termsCheckbox = screen.getByRole("checkbox");
    await user.click(termsCheckbox);

    expect(confirmBtn).not.toBeDisabled();
    await user.click(confirmBtn);

    await waitFor(() => {
      expect(mockedCreateBooking).toHaveBeenCalledWith(
        expect.objectContaining({
          startDate: "2026-11-01",
          endDate: "2026-11-03",
          pickupMethod: "store_pickup",
          garmentSizeIds: ["s-1"],
        }),
      );
      expect(clearCart).toHaveBeenCalled();
      expect(push).toHaveBeenCalledWith(expect.stringContaining("/booking/success?bookingId=book-success-999"));
    });
  });

  it("keeps the created QR booking payable when the PayOS link cannot be opened (network drop)", async () => {
    const user = userEvent.setup();
    storeAuthSession({
      accessToken: "valid-token",
      user: { id: "u-1", email: "khach@example.com", role: "customer", isActive: true, fullName: "Khách", phone: null },
    });
    mockedGetCart.mockReturnValue([
      {
        garmentId: "g-1",
        garmentSizeId: "s-1",
        name: "Áo Tấc Cung Đình",
        sizeLabel: "L",
        dailyPrice: 200000,
        depositAmount: 500000,
        imageUrl: "/img/ao-tac.jpg",
      },
    ]);
    mockedCreateBooking.mockResolvedValueOnce({
      success: true,
      data: { id: "book-qr-777", status: "pending_confirmation" } as never,
    });
    mockedCreatePaymentLink.mockResolvedValueOnce({
      success: false,
      error: "NETWORK_ERROR",
      message: "Không thể kết nối đến máy chủ.",
    });

    const { container } = render(<BookingReviewPage />);

    const qrRadio = container.querySelector('input[value="qr_code"]') as HTMLInputElement;
    await user.click(qrRadio);
    await user.click(screen.getByRole("checkbox"));
    await user.click(screen.getByRole("button", { name: /Xác nhận đặt lịch/i }));

    await waitFor(() => {
      // Đơn đã tạo trên server → giỏ phải được dọn để khách không bấm tạo đơn trùng,
      // và khách được đưa tới trang thanh toán lại cho đúng đơn đó.
      expect(clearCart).toHaveBeenCalled();
      expect(replace).toHaveBeenCalledWith("/booking/payment?bookingId=book-qr-777&resume=1");
    });
    expect(mockedCreateBooking).toHaveBeenCalledTimes(1);
    expect(JSON.parse(localStorage.getItem("heritage-payment") ?? "{}")).toMatchObject({ bookingId: "book-qr-777" });
  });

  it("opens full rental contract modal and accepts terms from modal", async () => {
    const user = userEvent.setup();
    mockedGetCart.mockReturnValue([
      {
        garmentId: "g-1",
        garmentSizeId: "s-1",
        name: "Áo Tấc Cung Đình",
        sizeLabel: "L",
        dailyPrice: 200000,
        depositAmount: 500000,
        imageUrl: "/img/ao-tac.jpg",
      },
    ]);

    render(<BookingReviewPage />);

    const viewContractBtn = screen.getByRole("button", { name: /Xem toàn văn hợp đồng/i });
    await user.click(viewContractBtn);

    const dialog = screen.getByRole("dialog");
    expect(dialog).toBeInTheDocument();
    expect(dialog).toHaveAttribute("data-lenis-prevent");
    expect(dialog.querySelector(".overflow-y-auto")).toHaveClass("min-h-0");
    expect(screen.getByText(/Hợp Đồng & Chính Sách Thuê Cổ Phục/i)).toBeInTheDocument();

    const acceptBtn = screen.getByRole("button", { name: /Tôi đồng ý điều khoản/i });
    await user.click(acceptBtn);

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("checkbox")).toBeChecked();
  });

  it("restores draft dates and logistics when URL params are absent and shows Add more item link", async () => {
    mockSearchParams = new URLSearchParams({});
    localStorage.setItem(
      "co_phuc_booking_draft",
      JSON.stringify({
        startDate: "2026-12-24",
        endDate: "2026-12-26",
        pickupMethod: "store_pickup",
        lastStep: "review",
      }),
    );
    mockedGetCart.mockReturnValue([
      {
        garmentId: "g-1",
        garmentSizeId: "s-1",
        name: "Áo Tấc Cung Đình",
        sizeLabel: "L",
        dailyPrice: 200000,
        depositAmount: 500000,
        imageUrl: "/img/ao-tac.jpg",
      },
    ]);

    render(<BookingReviewPage />);

    expect(screen.getByText(/24\/12\/2026/)).toBeInTheDocument();
    expect(screen.getByText(/26\/12\/2026/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Thêm món khác/i })).toHaveAttribute("href", "/catalog");
  });

  it("blocks confirmation when a cart item is unavailable for the selected dates", async () => {
    const user = userEvent.setup();
    mockedGetCart.mockReturnValue([
      {
        garmentId: "g-1",
        garmentSizeId: "s-1",
        name: "Áo Tấc Cung Đình",
        sizeLabel: "L",
        dailyPrice: 200000,
        depositAmount: 500000,
        imageUrl: "/img/ao-tac.jpg",
      },
    ]);
    mockedCheckAvailability.mockResolvedValue({
      success: true,
      data: { garmentSizeId: "s-1", available: false, availableCount: 0, totalAssets: 1 },
    });

    render(<BookingReviewPage />);

    await waitFor(() => {
      expect(screen.getByText(/Hết đồ trong khoảng ngày đã chọn/i)).toBeInTheDocument();
    });
    await user.click(screen.getByRole("checkbox"));
    expect(screen.getByRole("button", { name: /Xác nhận đặt lịch/i })).toBeDisabled();
  });

  it("warns user and blocks submission when logged out or session expired", async () => {
    const user = userEvent.setup();
    mockedGetCart.mockReturnValue([
      {
        garmentId: "g-1",
        garmentSizeId: "s-1",
        name: "Áo Tấc Cung Đình",
        sizeLabel: "L",
        dailyPrice: 200000,
        depositAmount: 500000,
        imageUrl: "/img/ao-tac.jpg",
      },
    ]);

    render(<BookingReviewPage />);

    expect(screen.getAllByText(/Vui lòng đăng nhập để xác nhận đặt lịch/i).length).toBeGreaterThanOrEqual(1);
    await user.click(screen.getByRole("checkbox"));
    await user.click(screen.getByRole("button", { name: /Xác nhận đặt lịch/i }));

    expect(mockedCreateBooking).not.toHaveBeenCalled();
    expect(screen.getByText(/Phiên đăng nhập đã hết hạn hoặc bạn chưa đăng nhập/i)).toBeInTheDocument();
  });
});
