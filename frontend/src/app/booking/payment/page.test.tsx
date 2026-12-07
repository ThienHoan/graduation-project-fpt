/**
 * @blast-radius: ui
 * Behavioral unit tests for BookingPaymentPage: pending polling, success redirect, cancel/retry.
 */
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const push = vi.fn();
let mockSearchParams = new URLSearchParams("bookingId=book-12345678");

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
  useSearchParams: () => mockSearchParams,
}));

vi.mock("@/lib/api", () => ({
  createPaymentLink: vi.fn(),
  getPaymentStatus: vi.fn(),
}));

import { createPaymentLink, getPaymentStatus } from "@/lib/api";
import BookingPaymentPage from "./page";

const mockedGetPaymentStatus = vi.mocked(getPaymentStatus);
const mockedCreatePaymentLink = vi.mocked(createPaymentLink);

describe("BookingPaymentPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSearchParams = new URLSearchParams("bookingId=book-12345678");
    localStorage.clear();
  });

  it("renders pending payment state with booking code", () => {
    mockedGetPaymentStatus.mockResolvedValue({
      success: true,
      data: { status: "pending", paid: false },
    });

    render(<BookingPaymentPage />);

    expect(screen.getByText("Đang chờ thanh toán")).toBeInTheDocument();
    expect(screen.getByText("BOOK-123")).toBeInTheDocument();
    expect(screen.getByText(/Đang chờ xác nhận thanh toán/i)).toBeInTheDocument();
  });

  it("transitions to success state when payment is confirmed", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      mockedGetPaymentStatus.mockResolvedValueOnce({
        success: true,
        data: { status: "paid", paid: true },
      });

      render(<BookingPaymentPage />);

      // Advance timer for polling interval (3000ms)
      await vi.advanceTimersByTimeAsync(3100);

      expect(await screen.findByText("Thanh toán thành công!")).toBeInTheDocument();
      expect(screen.getByText(/đã được thanh toán thành công/i)).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("renders cancelled/failed state and allows retry", async () => {
    const user = userEvent.setup();
    mockSearchParams = new URLSearchParams("bookingId=book-12345678&cancelled=1");

    mockedCreatePaymentLink.mockResolvedValueOnce({
      success: true,
      data: {
        amount: 500000,
        checkoutUrl: "https://checkout.stripe.test/123",
        qrCode: "qr-data",
        orderCode: 123456,
      },
    });

    const originalLocation = window.location;
    Object.defineProperty(window, "location", {
      value: { ...originalLocation, href: "" },
      writable: true,
      configurable: true,
    });

    render(<BookingPaymentPage />);

    expect(screen.getByText("Thanh toán đã bị huỷ")).toBeInTheDocument();
    const retryBtn = screen.getByRole("button", { name: /Thanh toán lại/i });
    await user.click(retryBtn);

    await waitFor(() => {
      expect(mockedCreatePaymentLink).toHaveBeenCalledWith("book-12345678");
      expect(window.location.href).toBe("https://checkout.stripe.test/123");
    });

    Object.defineProperty(window, "location", {
      value: originalLocation,
      writable: true,
      configurable: true,
    });
  });

  it("shows the hold countdown so the customer knows when the booking will be released", async () => {
    mockSearchParams = new URLSearchParams("bookingId=book-12345678&cancelled=1");
    mockedGetPaymentStatus.mockResolvedValue({
      success: true,
      data: {
        status: "cancelled",
        paid: false,
        bookingStatus: "pending_confirmation",
        paymentDueAt: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
      },
    });

    render(<BookingPaymentPage />);

    expect(await screen.findByText(/Đơn được giữ chỗ đến/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Thanh toán lại/i })).toBeInTheDocument();
  });

  it("shows the expired screen without retry once the system cancelled the booking", async () => {
    mockSearchParams = new URLSearchParams("bookingId=book-12345678&cancelled=1");
    mockedGetPaymentStatus.mockResolvedValue({
      success: true,
      data: { status: "cancelled", paid: false, bookingStatus: "cancelled", paymentDueAt: null },
    });

    render(<BookingPaymentPage />);

    expect(await screen.findByText("Đơn đã hết thời gian giữ chỗ")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Thanh toán lại/i })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Đặt lại trang phục/i })).toHaveAttribute("href", "/catalog");
  });

  it("does not offer a retry after the hold deadline has passed", async () => {
    mockSearchParams = new URLSearchParams("bookingId=book-12345678&cancelled=1");
    mockedGetPaymentStatus.mockResolvedValue({
      success: true,
      data: {
        status: "cancelled",
        paid: false,
        bookingStatus: "pending_confirmation",
        paymentDueAt: new Date(Date.now() - 60 * 1000).toISOString(),
      },
    });

    render(<BookingPaymentPage />);

    expect(await screen.findByText("Đơn đã hết thời gian giữ chỗ")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Thanh toán lại/i })).not.toBeInTheDocument();
  });

  it("offers 'Thanh toán ngay' for a created booking whose PayOS page never opened (resume=1)", async () => {
    const user = userEvent.setup();
    mockSearchParams = new URLSearchParams("bookingId=book-12345678&resume=1");
    mockedGetPaymentStatus.mockResolvedValue({
      success: true,
      data: {
        status: "none",
        paid: false,
        bookingStatus: "pending_confirmation",
        paymentDueAt: new Date(Date.now() + 20 * 60 * 1000).toISOString(),
      },
    });
    mockedCreatePaymentLink.mockResolvedValueOnce({
      success: true,
      data: { amount: 700000, checkoutUrl: "https://pay.payos.test/abc", qrCode: "qr", orderCode: 1 },
    });

    const originalLocation = window.location;
    Object.defineProperty(window, "location", {
      value: { ...originalLocation, href: "" },
      writable: true,
      configurable: true,
    });

    render(<BookingPaymentPage />);

    expect(await screen.findByText("Đơn hàng chưa được thanh toán")).toBeInTheDocument();
    expect(await screen.findByText(/Đơn được giữ chỗ đến/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Thanh toán ngay/i }));

    await waitFor(() => {
      expect(mockedCreatePaymentLink).toHaveBeenCalledWith("book-12345678");
      expect(window.location.href).toBe("https://pay.payos.test/abc");
    });

    Object.defineProperty(window, "location", {
      value: originalLocation,
      writable: true,
      configurable: true,
    });
  });

  it("lets the customer reopen the PayOS page while still waiting for payment", async () => {
    mockedGetPaymentStatus.mockResolvedValue({
      success: true,
      data: { status: "pending", paid: false },
    });

    render(<BookingPaymentPage />);

    expect(screen.getByText("Đang chờ thanh toán")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Mở lại trang thanh toán PayOS/i })).toBeInTheDocument();
  });
});
