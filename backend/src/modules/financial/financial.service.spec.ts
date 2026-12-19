import { describe, it, expect, vi, beforeEach } from "vitest";
import { FinancialService } from "./financial.service";
import { BookingStatus, PaymentStatus } from "@prisma/client";

// ── Mock PrismaService ──
function createMockPrisma() {
  return {
    booking: {
      aggregate: vi.fn().mockResolvedValue({ _sum: {}, _count: { _all: 0 } }),
      findMany: vi.fn().mockResolvedValue([]),
      count: vi.fn().mockResolvedValue(0),
      findUnique: vi.fn().mockResolvedValue(null),
    },
    refund: {
      aggregate: vi.fn().mockResolvedValue({ _sum: {}, _count: { _all: 0 } }),
      findMany: vi.fn().mockResolvedValue([]),
    },
    penalty: {
      aggregate: vi.fn().mockResolvedValue({ _sum: {} }),
      findMany: vi.fn().mockResolvedValue([]),
    },
    financialTransaction: {
      count: vi.fn().mockResolvedValue(0),
      findMany: vi.fn().mockResolvedValue([]),
    },
  };
}

describe("FinancialService", () => {
  let service: FinancialService;
  let prisma: ReturnType<typeof createMockPrisma>;

  beforeEach(() => {
    prisma = createMockPrisma();
    service = new FinancialService(prisma as any);
  });

  // ═══════════════════════════════════════════════════════════════════════════
  // Test 5 — Revenue Does NOT Include Deposit
  // ═══════════════════════════════════════════════════════════════════════════
  describe("Revenue excludes deposit", () => {
    const paidBooking = (extra: Record<string, unknown> = {}) => ({
      id: "b",
      status: BookingStatus.paid,
      paymentMethod: "payos",
      createdAt: new Date(),
      rentalTotal: 500_000,
      depositTotal: 1_000_000,
      penaltyTotal: 0,
      payments: [{ paidAt: new Date(), createdAt: new Date() }],
      refunds: [],
      ...extra,
    });

    function mockCounts() {
      prisma.booking.count
        .mockResolvedValueOnce(1) // totalBookings
        .mockResolvedValueOnce(1) // paidBookings
        .mockResolvedValueOnce(0); // unpaidBookings
    }

    it("should calculate rental revenue separately from deposit", async () => {
      prisma.booking.findMany.mockResolvedValue([paidBooking({ status: BookingStatus.renting })]);
      mockCounts();

      const result = await service.getSummary({});

      expect(result.success).toBe(true);
      expect(result.data?.rentalRevenue).toBe(500_000);
      expect(result.data?.rentalRevenue).not.toBe(1_500_000);
      expect(result.data?.depositReceived).toBe(1_000_000);
    });

    it("tăng doanh thu và tiền cọc đang giữ ngay khi khách thanh toán (status = paid)", async () => {
      prisma.booking.findMany.mockResolvedValue([paidBooking()]);
      mockCounts();

      const result = await service.getSummary({});
      expect(result.data?.rentalRevenue).toBe(500_000);
      expect(result.data?.depositHeld).toBe(1_000_000);
      expect(result.data?.depositHeldCount).toBe(1);

      // Truy vấn phải gồm các trạng thái đã thanh toán nhưng chưa giao đồ và quá hạn
      const where = prisma.booking.findMany.mock.calls[0][0].where;
      for (const s of [BookingStatus.paid, BookingStatus.delivering, BookingStatus.overdue, BookingStatus.completed]) {
        expect(where.status.in).toContain(s);
      }
    });

    it("không mất doanh thu khi đơn chuyển sang quá hạn (overdue)", async () => {
      prisma.booking.findMany.mockResolvedValue([paidBooking({ status: BookingStatus.overdue })]);
      mockCounts();

      const result = await service.getSummary({});
      expect(result.data?.rentalRevenue).toBe(500_000);
      expect(result.data?.depositHeld).toBe(1_000_000);
    });

    it("lọc theo ngày thanh toán, không theo ngày tạo đơn", async () => {
      prisma.booking.findMany.mockResolvedValue([
        // Tạo 30/11, thanh toán 02/12 → thuộc tháng 12
        paidBooking({ id: "a", createdAt: new Date("2026-11-30T10:00:00Z"), payments: [{ paidAt: new Date("2026-12-02T03:00:00Z"), createdAt: new Date("2026-11-30T10:00:00Z") }] }),
        // Tạo và thanh toán 28/11 → không thuộc tháng 12
        paidBooking({ id: "b", createdAt: new Date("2026-11-28T10:00:00Z"), payments: [{ paidAt: new Date("2026-11-28T10:05:00Z"), createdAt: new Date("2026-11-28T10:00:00Z") }] }),
      ]);
      mockCounts();

      const result = await service.getSummary({ preset: "custom", startDate: "2026-12-01", endDate: "2026-12-31" } as any);
      expect(result.data?.rentalRevenue).toBe(500_000);
    });

    it("đơn đã hoàn cọc xong không còn tính là đang giữ", async () => {
      prisma.booking.findMany.mockResolvedValue([
        paidBooking({ status: BookingStatus.completed, refunds: [{ amount: 1_000_000 }] }),
      ]);
      mockCounts();

      const result = await service.getSummary({});
      expect(result.data?.depositHeld).toBe(0);
      expect(result.data?.forfeitedDeposit).toBe(0);
    });

    it("cọc bị giữ toàn bộ (phạt ≥ cọc) không bị tính trùng vào tiền cọc đang giữ", async () => {
      prisma.booking.findMany.mockResolvedValue([
        paidBooking({ status: BookingStatus.completed, penaltyTotal: 1_200_000 }),
      ]);
      mockCounts();

      const result = await service.getSummary({});
      expect(result.data?.forfeitedDeposit).toBe(1_000_000);
      expect(result.data?.depositHeld).toBe(0);
    });

    it("\"Đã hoàn cọc\" loại tiền hoàn do huỷ đơn", async () => {
      prisma.booking.findMany.mockResolvedValue([]);
      mockCounts();

      await service.getSummary({});
      const where = prisma.refund.aggregate.mock.calls[0][0].where;
      expect(where.booking.status.notIn).toEqual([BookingStatus.cancelled, BookingStatus.rejected]);
    });
  });

  // ═══════════════════════════════════════════════════════════════════════════
  // Test 1 — Full Refund
  // ═══════════════════════════════════════════════════════════════════════════
  describe("Full Refund deposit status", () => {
    it("should show FULLY_REFUNDED when deposit is fully refunded", async () => {
      const booking = {
        id: "booking-1",
        customerId: "customer-1",
        depositTotal: 1_000_000,
        penaltyTotal: 0,
        status: BookingStatus.completed,
        createdAt: new Date(),
        updatedAt: new Date(),
        customer: {
          id: "customer-1",
          email: "test@test.com",
          profile: { fullName: "Test User", phone: "0123456789" },
        },
        refunds: [
          {
            id: "refund-1",
            amount: 1_000_000,
            status: PaymentStatus.refunded,
            reason: null,
            refund_method: "cash",
            processed_by: null,
            createdAt: new Date(),
            updated_at: new Date(),
          },
        ],
        penalties: [],
      };

      prisma.booking.findMany.mockResolvedValue([booking]);

      const result = await service.getDeposits({});

      expect(result.success).toBe(true);
      const deposits = result.data as any[];
      expect(deposits).toHaveLength(1);
      expect(deposits[0].status).toBe("FULLY_REFUNDED");
      expect(deposits[0].refundedAmount).toBe(1_000_000);
      expect(deposits[0].remainingAmount).toBe(0);
    });
  });

  // ═══════════════════════════════════════════════════════════════════════════
  // Test 2 — Partial Refund
  // ═══════════════════════════════════════════════════════════════════════════
  describe("Partial Refund deposit status", () => {
    it("should show PARTIALLY_REFUNDED when deposit is partially refunded", async () => {
      const booking = {
        id: "booking-2",
        customerId: "customer-1",
        depositTotal: 1_000_000,
        penaltyTotal: 200_000,
        status: BookingStatus.completed,
        createdAt: new Date(),
        updatedAt: new Date(),
        customer: {
          id: "customer-1",
          email: "test@test.com",
          profile: { fullName: "Test", phone: null },
        },
        refunds: [
          {
            id: "refund-2",
            amount: 800_000,
            status: PaymentStatus.refunded,
            reason: "Damage deduction",
            refund_method: "bank_transfer",
            processed_by: null,
            createdAt: new Date(),
            updated_at: new Date(),
          },
        ],
        penalties: [
          {
            id: "penalty-1",
            amount: 200_000,
            reason: "Hư hỏng áo dài",
            createdBy: null,
            createdAt: new Date(),
          },
        ],
      };

      prisma.booking.findMany.mockResolvedValue([booking]);

      const result = await service.getDeposits({});

      expect(result.success).toBe(true);
      const deposits = result.data as any[];
      expect(deposits).toHaveLength(1);
      expect(deposits[0].status).toBe("PARTIALLY_REFUNDED");
      expect(deposits[0].refundedAmount).toBe(800_000);
      expect(deposits[0].damageDeduction).toBe(200_000);
    });
  });

  // ═══════════════════════════════════════════════════════════════════════════
  // Test 3 — Full Forfeiture
  // ═══════════════════════════════════════════════════════════════════════════
  describe("Full Forfeiture deposit status", () => {
    it("should show FORFEITED when penalty >= deposit and no refund", async () => {
      const booking = {
        id: "booking-3",
        customerId: "customer-1",
        depositTotal: 1_000_000,
        penaltyTotal: 1_000_000,
        status: BookingStatus.completed,
        createdAt: new Date(),
        updatedAt: new Date(),
        customer: {
          id: "customer-1",
          email: "test@test.com",
          profile: { fullName: "Test", phone: null },
        },
        refunds: [],
        penalties: [
          {
            id: "penalty-2",
            amount: 1_000_000,
            reason: "Mất trang phục",
            createdBy: null,
            createdAt: new Date(),
          },
        ],
      };

      prisma.booking.findMany.mockResolvedValue([booking]);

      const result = await service.getDeposits({});

      expect(result.success).toBe(true);
      const deposits = result.data as any[];
      expect(deposits).toHaveLength(1);
      expect(deposits[0].status).toBe("FORFEITED");
      expect(deposits[0].forfeitedAmount).toBe(1_000_000);
      expect(deposits[0].refundedAmount).toBe(0);
    });
  });

  // ═══════════════════════════════════════════════════════════════════════════
  // Test 6 — Dashboard Daily Reconciliation
  // ═══════════════════════════════════════════════════════════════════════════
  describe("Daily Reconciliation", () => {
    it("should separate rental revenue, deposit, refund, and damage correctly", async () => {
      // Revenue bookings in range (đã thanh toán hôm nay)
      prisma.booking.findMany.mockResolvedValue([
        { status: BookingStatus.paid, createdAt: new Date(), payments: [{ paidAt: new Date(), createdAt: new Date() }], rentalTotal: 500_000, depositTotal: 1_000_000, penaltyTotal: 0, refunds: [] },
      ]);
      // Refunds in range
      prisma.refund.findMany.mockResolvedValue([
        { amount: 800_000 },
      ]);
      // Penalties in range
      prisma.penalty.findMany.mockResolvedValue([
        { amount: 200_000 },
      ]);
      // Transaction count
      prisma.financialTransaction.count.mockResolvedValue(4);

      const result = await service.getReconciliation({ preset: "today" });

      expect(result.success).toBe(true);
      const data = result.data as any;
      expect(data.rentalRevenue).toBe(500_000);
      expect(data.depositReceived).toBe(1_000_000);
      expect(data.refundedDeposit).toBe(800_000);
      expect(data.damageDeduction).toBe(200_000);
      // Net = 500_000 + 1_000_000 - 800_000 = 700_000
      expect(data.netCashFlow).toBe(700_000);
    });
  });

  // ═══════════════════════════════════════════════════════════════════════════
  // Test: Revenue by Day separates rental and deposit
  // ═══════════════════════════════════════════════════════════════════════════
  describe("Revenue by Day", () => {
    const row = (paidAt: string, rentalTotal: number, depositTotal: number) => ({
      status: BookingStatus.paid,
      createdAt: new Date("2026-09-30T00:00:00Z"),
      payments: [{ paidAt: new Date(paidAt), createdAt: new Date("2026-09-30T00:00:00Z") }],
      rentalTotal,
      depositTotal,
      penaltyTotal: 0,
      refunds: [],
    });

    it("should separate rental revenue from deposit per day (theo ngày thanh toán, giờ VN)", async () => {
      prisma.booking.findMany.mockResolvedValue([
        row("2026-10-01T02:00:00Z", 200_000, 500_000),
        row("2026-10-01T09:00:00Z", 300_000, 500_000),
        // 18:30 UTC ngày 01 = 01:30 ngày 02 giờ VN
        row("2026-10-01T18:30:00Z", 150_000, 300_000),
      ]);

      const result = await service.getRevenueByDay({ preset: "custom", startDate: "2026-10-01", endDate: "2026-10-31" } as any);

      expect(result.success).toBe(true);
      const days = result.data as any[];
      const day1 = days.find((d: any) => d.date === "2026-10-01");
      expect(day1).toBeDefined();
      expect(day1.rentalRevenue).toBe(500_000);
      expect(day1.depositReceived).toBe(1_000_000);
      expect(day1.rentalRevenue).not.toBe(1_500_000);
      expect(days.find((d: any) => d.date === "2026-10-02")?.rentalRevenue).toBe(150_000);
    });
  });

  // ═══════════════════════════════════════════════════════════════════════════
  // Test: mapTransactionType
  // ═══════════════════════════════════════════════════════════════════════════
  describe("Transaction type mapping", () => {
    it("should map refund transaction types correctly", async () => {
      prisma.financialTransaction.findMany.mockResolvedValue([
        {
          id: "tx-1",
          bookingId: "booking-1",
          transactionType: "refund_cash_pending",
          amount: 500_000,
          note: null,
          createdAt: new Date(),
          booking: {
            id: "booking-1",
            customerId: "c-1",
            paymentMethod: "cash",
            customer: { email: "test@t.com", profile: { fullName: "Test" } },
          },
          payment: null,
          refund: { id: "r-1", status: "pending", refund_method: "cash", processed_by: null },
          penalty: null,
        },
      ]);
      prisma.financialTransaction.count.mockResolvedValue(1);

      const result = await service.getTransactions({});

      expect(result.success).toBe(true);
      const items = (result.data as any).items;
      expect(items[0].type).toBe("REFUND");
    });
  });

  // ═══════════════════════════════════════════════════════════════════════════
  // Export Report
  // ═══════════════════════════════════════════════════════════════════════════
  describe("Export Report", () => {
    it("should export report as pdf by default", async () => {
      const mockExportService = {
        generateExcelReport: vi.fn(),
        generatePdfReport: vi.fn().mockResolvedValue(Buffer.from("%PDF-mock")),
      };
      const testService = new FinancialService(prisma as any, mockExportService as any);

      const result = await testService.exportReport({
        format: "pdf",
        from: "2026-11-01",
        to: "2026-11-10",
        getStartDate: () => "2026-11-01",
        getEndDate: () => "2026-11-10",
      } as any, "Admin");

      expect(result.contentType).toBe("application/pdf");
      expect(result.filename).toContain("bao-cao-tai-chinh");
      expect(result.filename).toContain(".pdf");
      expect(mockExportService.generatePdfReport).toHaveBeenCalled();
    });

    it("should export report as xlsx when format is xlsx", async () => {
      const mockExportService = {
        generateExcelReport: vi.fn().mockResolvedValue(Buffer.from("PK-mock")),
        generatePdfReport: vi.fn(),
      };
      const testService = new FinancialService(prisma as any, mockExportService as any);

      const result = await testService.exportReport({
        format: "xlsx",
        from: "2026-11-01",
        to: "2026-11-10",
        getStartDate: () => "2026-11-01",
        getEndDate: () => "2026-11-10",
      } as any, "Admin");

      expect(result.contentType).toBe("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
      expect(result.filename).toContain("bao-cao-tai-chinh");
      expect(result.filename).toContain(".xlsx");
      expect(mockExportService.generateExcelReport).toHaveBeenCalled();
    });
  });
});
