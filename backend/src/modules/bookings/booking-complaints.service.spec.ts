import { BadRequestException, ConflictException } from "@nestjs/common";
import { AppRole, BookingStatus, InspectionStatus, PaymentStatus, Prisma } from "@prisma/client";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { ensureCancellationRefunds } from "../../common/settlement/settlement.helper";
import { BookingComplaintsService } from "./booking-complaints.service";

const BOOKING_ID = "00000000-0000-4000-8000-000000000010";
const CUSTOMER_ID = "00000000-0000-4000-8000-000000000020";
const MANAGER_ID = "00000000-0000-4000-8000-000000000030";
const SESSION_ID = "00000000-0000-4000-8000-000000000040";
const COMPLAINT_ID = "00000000-0000-4000-8000-000000000050";

function evidenceUrl(ownerId: string, ext = "jpg") {
  return `https://example.supabase.co/storage/v1/object/public/products/complaint/${ownerId}/11111111-1111-4111-8111-111111111111.${ext}`;
}

function createHarness(overrides?: {
  booking?: Record<string, unknown> | null;
  complaint?: Record<string, unknown> | null;
}) {
  const createdComplaints: Array<Record<string, unknown>> = [];
  const updatedSessions: Array<Record<string, unknown>> = [];
  const updatedBookings: Array<Record<string, unknown>> = [];
  const createdRefunds: Array<Record<string, unknown>> = [];
  const updatedRefunds: Array<Record<string, unknown>> = [];
  const createdIncidents: Array<Record<string, unknown>> = [];
  const createdFindings: Array<Record<string, unknown>> = [];
  const createdFinancialTx: Array<Record<string, unknown>> = [];
  const updatedPenalties: Array<Record<string, unknown>> = [];

  let booking: any = overrides?.booking ?? {
    id: BOOKING_ID,
    customerId: CUSTOMER_ID,
    status: BookingStatus.delivering,
    pickupMethod: "delivery",
    rentalTotal: new Prisma.Decimal(300000),
    depositTotal: new Prisma.Decimal(500000),
    shippingFee: new Prisma.Decimal(35000),
    penaltyTotal: new Prisma.Decimal(0),
    confirmedAt: null,
    items: [{ id: "item-1", garmentAssetId: "asset-1", garmentAsset: { assetCode: "AO-01" } }],
    deliveryRecords: [{ method: "delivery", deliveredAt: new Date(Date.now() - 10 * 60 * 1000) }],
    complaints: [],
    inspections: [],
  };

  let complaint: any = overrides?.complaint ?? null;

  const tx: any = {
    $queryRawUnsafe: vi.fn().mockResolvedValue([]),
    booking: {
      findUnique: vi.fn().mockImplementation(async ({ include }: any) => {
        if (!booking) return null;
        if (include?.payments) {
          return {
            ...booking,
            payments: booking.payments ?? [
              { id: "pay-1", amount: new Prisma.Decimal(835000), status: PaymentStatus.paid, paymentMethod: "payos" },
            ],
            refunds: booking.refunds ?? [],
          };
        }
        return booking;
      }),
      update: vi.fn().mockImplementation(async ({ data }: any) => {
        updatedBookings.push(data);
        booking = { ...booking, ...data };
        return booking;
      }),
    },
    bookingComplaint: {
      create: vi.fn().mockImplementation(async ({ data }: any) => {
        const row = {
          id: COMPLAINT_ID,
          ...data,
          createdAt: new Date(),
          updatedAt: new Date(),
          customer: { id: CUSTOMER_ID, email: "c@test.com", profile: { fullName: "Khach A", phone: "0900" } },
          resolver: null,
        };
        createdComplaints.push(row);
        return row;
      }),
      findUnique: vi.fn().mockImplementation(async () =>
        complaint ? { ...complaint, booking } : null,
      ),
      update: vi.fn().mockImplementation(async ({ data }: any) => {
        complaint = { ...complaint, ...data, updatedAt: new Date() };
        return {
          ...complaint,
          customer: { id: CUSTOMER_ID, email: "c@test.com", profile: { fullName: "Khach A", phone: "0900" } },
          resolver: { id: MANAGER_ID, email: "m@test.com", profile: { fullName: "Quan ly" } },
        };
      }),
    },
    bookingStatusHistory: { create: vi.fn().mockResolvedValue({ id: "hist-1" }) },
    inspectionSession: {
      count: vi.fn().mockResolvedValue(1),
      update: vi.fn().mockImplementation(async ({ data }: any) => {
        updatedSessions.push(data);
        return { id: SESSION_ID, ...data };
      }),
    },
    inspectionFinding: {
      findMany: vi.fn().mockResolvedValue([]),
      update: vi.fn().mockResolvedValue({}),
      create: vi.fn().mockImplementation(async ({ data }: any) => {
        createdFindings.push(data);
        return { id: "finding-new", ...data };
      }),
    },
    bookingIncident: {
      findFirst: vi.fn().mockResolvedValue(null),
      create: vi.fn().mockImplementation(async ({ data }: any) => {
        createdIncidents.push(data);
        return { id: "inc-1", ...data };
      }),
      update: vi.fn().mockResolvedValue({ id: "inc-1" }),
      updateMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
    bookingAdjustment: {
      findMany: vi.fn().mockResolvedValue([]),
      updateMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
    bookingItem: { findMany: vi.fn().mockResolvedValue([]) },
    bookingAccessoryItem: { findMany: vi.fn().mockResolvedValue([]) },
    garmentAsset: { updateMany: vi.fn().mockResolvedValue({ count: 0 }) },
    refund: {
      findFirst: vi.fn().mockResolvedValue(overrides?.booking?.pendingRefund ?? null),
      aggregate: vi.fn().mockResolvedValue({ _sum: { amount: 0 } }),
      create: vi.fn().mockImplementation(async ({ data }: any) => {
        const r = { id: `ref-${createdRefunds.length + 1}`, ...data };
        createdRefunds.push(r);
        return r;
      }),
      update: vi.fn().mockImplementation(async ({ data }: any) => {
        updatedRefunds.push(data);
        return { id: "ref-pending", ...data };
      }),
    },
    payment: { findFirst: vi.fn().mockResolvedValue(null) },
    penalty: {
      findMany: vi.fn().mockResolvedValue([{ id: "pen-1", amount: new Prisma.Decimal(150000), reason: "Phạt ban đầu" }]),
      update: vi.fn().mockImplementation(async ({ data }: any) => {
        updatedPenalties.push(data);
        return { id: "pen-1", ...data };
      }),
      create: vi.fn().mockResolvedValue({ id: "pen-new" }),
    },
    financialTransaction: {
      create: vi.fn().mockImplementation(async ({ data }: any) => {
        createdFinancialTx.push(data);
        return { id: "ft-1", ...data };
      }),
    },
  };

  const prisma: any = {
    runSerializable: vi.fn().mockImplementation(async (fn: any) => fn(tx)),
    userAccount: { findMany: vi.fn().mockResolvedValue([]) },
  };

  const realtime: any = {
    bookingChanged: vi.fn(),
    bookingChangedForCustomer: vi.fn(),
    refundChanged: vi.fn(),
  };

  const service = new BookingComplaintsService(prisma, realtime);
  return {
    service,
    tx,
    createdComplaints,
    updatedSessions,
    updatedBookings,
    createdRefunds,
    updatedRefunds,
    createdIncidents,
    createdFindings,
    createdFinancialTx,
    updatedPenalties,
  };
}

describe("BookingComplaintsService & Shipping Exclusion Logic", () => {
  beforeEach(() => {
    process.env.SUPABASE_URL = "https://example.supabase.co";
    process.env.SUPABASE_ASSETS_BUCKET = "products";
  });

  it("allows customer delivery not_liked complaint within 30 minutes with evidence", async () => {
    const { service, createdComplaints } = createHarness();
    const res = await service.createComplaint(
      { id: CUSTOMER_ID, role: AppRole.customer },
      BOOKING_ID,
      {
        category: "not_liked",
        resolutionOption: "return_refund",
        description: "Màu thực tế không hợp với sự kiện của mình",
        evidenceImages: [evidenceUrl(CUSTOMER_ID)],
      },
    );

    expect(res.success).toBe(true);
    expect(createdComplaints).toHaveLength(1);
    expect(createdComplaints[0].resolutionOption).toBe("return_refund");
  });

  it("rejects delivery complaint when 30-minute window has expired", async () => {
    const { service } = createHarness({
      booking: {
        id: BOOKING_ID,
        customerId: CUSTOMER_ID,
        status: BookingStatus.renting,
        pickupMethod: "delivery",
        confirmedAt: new Date(Date.now() - 45 * 60 * 1000),
        items: [],
        deliveryRecords: [{ method: "delivery", deliveredAt: new Date(Date.now() - 90 * 60 * 1000) }],
        complaints: [],
        inspections: [],
      },
    });

    await expect(
      service.createComplaint(
        { id: CUSTOMER_ID, role: AppRole.customer },
        BOOKING_ID,
        {
          category: "not_liked",
          resolutionOption: "return_refund",
          description: "Quá 30 phút mới báo không thích",
          evidenceImages: [evidenceUrl(CUSTOMER_ID)],
        },
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it("allows delivery complaint while status is delivering even if shipper handoff deliveredAt was hours ago", async () => {
    const { service, createdComplaints } = createHarness({
      booking: {
        id: BOOKING_ID,
        customerId: CUSTOMER_ID,
        status: BookingStatus.delivering,
        pickupMethod: "delivery",
        confirmedAt: null,
        items: [],
        deliveryRecords: [{ method: "delivery", deliveredAt: new Date(Date.now() - 3 * 60 * 60 * 1000) }],
        complaints: [],
        inspections: [],
      },
    });

    const res = await service.createComplaint(
      { id: CUSTOMER_ID, role: AppRole.customer },
      BOOKING_ID,
      {
        category: "delivery_damage",
        resolutionOption: "return_refund",
        description: "Mở hộp thấy áo bị rách tay ngay khi shipper giao tới",
        evidenceImages: [evidenceUrl(CUSTOMER_ID)],
      },
    );

    expect(res.success).toBe(true);
    expect(createdComplaints).toHaveLength(1);
  });

  it("blocks delivery complaint when delivering is still in Phase 1 (handoverStatus = PENDING)", async () => {
    const { service } = createHarness({
      booking: {
        id: BOOKING_ID,
        customerId: CUSTOMER_ID,
        status: BookingStatus.delivering,
        handoverStatus: "PENDING",
        pickupMethod: "delivery",
        confirmedAt: null,
        items: [],
        deliveryRecords: [{ method: "delivery", deliveredAt: new Date() }],
        complaints: [],
        inspections: [],
      },
    });

    await expect(
      service.createComplaint(
        { id: CUSTOMER_ID, role: AppRole.customer },
        BOOKING_ID,
        {
          category: "delivery_damage",
          resolutionOption: "return_refund",
          description: "Muốn khiếu nại trước khi nhận kiện",
          evidenceImages: [evidenceUrl(CUSTOMER_ID)],
        },
      ),
    ).rejects.toThrow(/chờ nhận kiện hàng từ shipper/i);
  });

  it("enforces max 1 exchange for not_liked reason", async () => {
    const { service } = createHarness({
      booking: {
        id: BOOKING_ID,
        customerId: CUSTOMER_ID,
        status: BookingStatus.delivering,
        pickupMethod: "delivery",
        confirmedAt: null,
        items: [],
        deliveryRecords: [{ method: "delivery", deliveredAt: new Date(Date.now() - 5 * 60 * 1000) }],
        complaints: [{ id: "old-c", category: "not_liked", resolutionOption: "exchange", status: "resolved" }],
        inspections: [],
      },
    });

    await expect(
      service.createComplaint(
        { id: CUSTOMER_ID, role: AppRole.customer },
        BOOKING_ID,
        {
          category: "not_liked",
          resolutionOption: "exchange",
          description: "Muốn đổi mẫu lần thứ 2 vì không thích",
          evidenceImages: [evidenceUrl(CUSTOMER_ID)],
        },
      ),
    ).rejects.toThrow(/tối đa 1 (lần|khiếu nại giao nhận)/i);
  });

  it("allows objective delivery complaint (delivery_damage) after resolved not_liked exchange", async () => {
    const { service } = createHarness({
      booking: {
        id: BOOKING_ID,
        customerId: CUSTOMER_ID,
        status: BookingStatus.renting,
        pickupMethod: "delivery",
        confirmedAt: new Date(Date.now() - 5 * 60 * 1000),
        items: [],
        deliveryRecords: [{ method: "delivery", deliveredAt: new Date(Date.now() - 10 * 60 * 1000) }],
        complaints: [{ id: "old-c", category: "not_liked", resolutionOption: "exchange", status: "resolved" }],
        inspections: [],
      },
    });

    const result = await service.createComplaint(
      { id: CUSTOMER_ID, role: AppRole.customer },
      BOOKING_ID,
      {
        category: "delivery_damage",
        resolutionOption: "exchange",
        description: "Mẫu đổi giao tới bị rách ở đường may vai",
        evidenceImages: [evidenceUrl(CUSTOMER_ID)],
      },
    );

    expect(result.success).toBe(true);
    expect(result.data?.category).toBe("delivery_damage");
  });

  it("transitions InspectionSession to disputed on penalty_dispute within 24h", async () => {
    const { service, updatedSessions } = createHarness({
      booking: {
        id: BOOKING_ID,
        customerId: CUSTOMER_ID,
        status: BookingStatus.refund_pending,
        pickupMethod: "delivery",
        penaltyTotal: new Prisma.Decimal(150000),
        items: [],
        deliveryRecords: [],
        complaints: [],
        inspections: [
          {
            id: SESSION_ID,
            status: InspectionStatus.completed,
            completedAt: new Date(Date.now() - 2 * 60 * 60 * 1000),
            findings: [{ id: "f1", penaltyAmount: new Prisma.Decimal(150000) }],
          },
        ],
      },
    });

    const res = await service.createComplaint(
      { id: CUSTOMER_ID, role: AppRole.customer },
      BOOKING_ID,
      {
        category: "penalty_dispute",
        inspectionSessionId: SESSION_ID,
        description: "Áo đã chụp ảnh nguyên vẹn trước khi gửi shipper",
        evidenceImages: [evidenceUrl(CUSTOMER_ID)],
      },
    );

    expect(res.success).toBe(true);
    expect(updatedSessions).toEqual([{ status: InspectionStatus.disputed }]);
  });

  it("blocks return_refund resolution while item is still renting with customer", async () => {
    const { service } = createHarness({
      booking: {
        id: BOOKING_ID,
        customerId: CUSTOMER_ID,
        status: BookingStatus.renting,
        pickupMethod: "delivery",
        shippingFee: new Prisma.Decimal(35000),
        items: [],
        deliveryRecords: [],
        complaints: [],
        inspections: [],
      },
      complaint: {
        id: COMPLAINT_ID,
        bookingId: BOOKING_ID,
        customerId: CUSTOMER_ID,
        category: "not_liked",
        status: "open",
        resolutionOption: "return_refund",
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    });

    await expect(
      service.resolveComplaint(
        { id: MANAGER_ID, role: AppRole.manager_owner },
        COMPLAINT_ID,
        {
          action: "approve_return_refund",
          faultParty: "customer",
          resolvedNote: "Thử hoàn tiền trước khi nhận lại hàng",
        },
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it("excludes shippingFee from refund when faultParty is customer on returned booking", async () => {
    const { service, createdRefunds } = createHarness({
      booking: {
        id: BOOKING_ID,
        customerId: CUSTOMER_ID,
        status: BookingStatus.returned,
        pickupMethod: "delivery",
        shippingFee: new Prisma.Decimal(35000),
        items: [],
        deliveryRecords: [],
        complaints: [],
        inspections: [],
      },
      complaint: {
        id: COMPLAINT_ID,
        bookingId: BOOKING_ID,
        customerId: CUSTOMER_ID,
        category: "not_liked",
        status: "awaiting_return",
        resolutionOption: "return_refund",
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    });

    await service.resolveComplaint(
      { id: MANAGER_ID, role: AppRole.manager_owner },
      COMPLAINT_ID,
      {
        action: "approve_return_refund",
        faultParty: "customer",
        resolvedNote: "Đã nhận lại đồ nguyên vẹn, hoàn thuê + cọc, trừ phí ship giao đi",
      },
    );

    expect(createdRefunds).toHaveLength(1);
    expect(Number(createdRefunds[0].amount)).toBe(800000); // 835000 - 35000 shippingFee
  });

  it("refunds 100% including shippingFee via ensureCancellationRefunds when excludeShippingFee is false", async () => {
    const { tx, createdRefunds } = createHarness();
    const res = await ensureCancellationRefunds(tx, BOOKING_ID, MANAGER_ID, "Lỗi từ shop", {
      excludeShippingFee: false,
    });
    expect(res.created).toBe(true);
    expect(Number(createdRefunds[0].amount)).toBe(835000);
  });

  it("rejects delivery/not_liked complaints on store_pickup bookings", async () => {
    const { service } = createHarness({
      booking: {
        id: BOOKING_ID,
        customerId: CUSTOMER_ID,
        status: BookingStatus.renting,
        pickupMethod: "store_pickup",
        items: [],
        deliveryRecords: [],
        complaints: [],
        inspections: [],
      },
    });

    await expect(
      service.createComplaint(
        { id: CUSTOMER_ID, role: AppRole.customer },
        BOOKING_ID,
        {
          category: "not_liked",
          resolutionOption: "return_refund",
          description: "Đơn nhận tại shop nhưng bấm nhầm khiếu nại giao nhận",
          evidenceImages: [evidenceUrl(CUSTOMER_ID)],
        },
      ),
    ).rejects.toThrow(/nhận tại shop/i);
  });

  it("syncs pending Refund.amount and records FinancialTransaction when adjust_penalty waives penalty", async () => {
    const { service, updatedBookings, updatedRefunds, createdFindings, createdFinancialTx, updatedPenalties } = createHarness({
      booking: {
        id: BOOKING_ID,
        customerId: CUSTOMER_ID,
        status: BookingStatus.refund_pending,
        pickupMethod: "delivery",
        depositTotal: new Prisma.Decimal(500000),
        penaltyTotal: new Prisma.Decimal(150000),
        pendingRefund: { id: "ref-pending", amount: new Prisma.Decimal(350000), status: "pending" },
        items: [],
        deliveryRecords: [],
        complaints: [],
        inspections: [],
      },
      complaint: {
        id: COMPLAINT_ID,
        bookingId: BOOKING_ID,
        customerId: CUSTOMER_ID,
        inspectionSessionId: SESSION_ID,
        category: "penalty_dispute",
        status: "open",
        resolutionOption: "penalty_review",
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    });

    await service.resolveComplaint(
      { id: MANAGER_ID, role: AppRole.manager_owner },
      COMPLAINT_ID,
      {
        action: "adjust_penalty",
        faultParty: "carrier",
        resolvedNote: "Ảnh Lớp 2 nguyên vẹn, lỗi do vận chuyển -> miễn phạt 100%",
      },
    );

    expect(Number(updatedBookings[0].penaltyTotal)).toBe(0);
    expect(Number(updatedRefunds[0].amount)).toBe(500000);
    expect(createdFinancialTx[0]).toMatchObject({ transactionType: "penalty_adjustment" });
    expect(createdFindings[0]).toMatchObject({
      findingType: "[Quản lý từ chối phạt] Miễn phạt sau tranh chấp (Hoàn 100% cọc)",
    });
    expect(Number(createdFindings[0].penaltyAmount)).toBe(0);
    expect(Number(updatedPenalties[0].amount)).toBe(0);
  });

  it("creates BookingIncident with full snapshot when approve_exchange is resolved", async () => {
    const { service, createdIncidents } = createHarness({
      booking: {
        id: BOOKING_ID,
        customerId: CUSTOMER_ID,
        status: BookingStatus.delivering,
        pickupMethod: "delivery",
        items: [
          {
            id: "item-1",
            garmentId: "garment-1",
            garment_size_id: "size-1",
            garmentAssetId: "asset-1",
            dailyPrice: new Prisma.Decimal(150000),
            depositAmount: new Prisma.Decimal(500000),
            garmentAsset: { assetCode: "AO-01" },
            garment_sizes: {
              size_label: "M",
              garments: { name: "Áo Tấc", images: [{ imageUrl: "https://example.com/ao.jpg" }] },
            },
          },
        ],
        deliveryRecords: [],
        complaints: [],
        inspections: [],
      },
      complaint: {
        id: COMPLAINT_ID,
        bookingId: BOOKING_ID,
        customerId: CUSTOMER_ID,
        category: "delivery_mismatch",
        status: "open",
        resolutionOption: "exchange",
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    });

    const resolved = await service.resolveComplaint(
      { id: MANAGER_ID, role: AppRole.manager_owner },
      COMPLAINT_ID,
      {
        action: "approve_exchange",
        faultParty: "shop",
        resolvedNote: "Shop giao nhầm size M, duyệt đổi miễn phí ship",
      },
    );

    expect(resolved.data!.status).toBe("awaiting_return");
    expect(resolved.data!.resolvedAt).toBeNull();
    expect(createdIncidents).toHaveLength(1);
    expect(createdIncidents[0]).toMatchObject({
      reason: "complaint_shop_fault",
      status: "awaiting_customer",
      snapshot: expect.objectContaining({
        name: "Áo Tấc",
        garmentName: "Áo Tấc",
        sizeLabel: "M",
        assetCode: "AO-01",
        freeTwoWayShipping: true,
        complaintId: COMPLAINT_ID,
      }),
    });
  });

  it("confirms exchange return and resolves complaint without cancelling booking", async () => {
    const { service, tx } = createHarness({
      booking: {
        id: BOOKING_ID,
        customerId: CUSTOMER_ID,
        status: BookingStatus.delivering,
        pickupMethod: "delivery",
        items: [],
        deliveryRecords: [
          {
            id: "dr-ex-1",
            method: "exchange_return",
            returnImages: ["https://example.com/old-item.jpg"],
            receivedAt: null,
            note: "Khách gửi trả mẫu cũ",
          },
        ],
        complaints: [],
        inspections: [],
      },
      complaint: {
        id: COMPLAINT_ID,
        bookingId: BOOKING_ID,
        customerId: CUSTOMER_ID,
        category: "delivery_mismatch",
        status: "under_review",
        resolutionOption: "exchange",
        faultParty: "shop",
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    });
    (tx as any).deliveryRecord = { update: vi.fn().mockResolvedValue({}), create: vi.fn() };

    const res = await service.resolveComplaint(
      { id: MANAGER_ID, role: AppRole.manager_owner },
      COMPLAINT_ID,
      {
        action: "confirm_exchange_return",
        faultParty: "shop",
        resolvedNote: "Đã nhận lại mẫu cũ nguyên vẹn",
      },
    );

    expect(res.data!.status).toBe("resolved");
    expect((tx as any).deliveryRecord.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "dr-ex-1" },
        data: expect.objectContaining({ receivedAt: expect.any(Date) }),
      }),
    );
    expect(tx.booking.update).not.toHaveBeenCalled();
  });

  it("picks specified bookingItemId and computes multi-day lineRental on approve_exchange", async () => {
    const { service, createdIncidents } = createHarness({
      booking: {
        id: BOOKING_ID,
        customerId: CUSTOMER_ID,
        status: BookingStatus.delivering,
        pickupMethod: "delivery",
        rentalStartDate: new Date("2026-12-10T00:00:00.000Z"),
        rentalEndDate: new Date("2026-12-12T00:00:00.000Z"),
        items: [
          {
            id: "11111111-1111-4111-8111-111111111111",
            garmentId: "garment-1",
            garment_size_id: "size-1",
            garmentAssetId: "asset-1",
            dailyPrice: new Prisma.Decimal(100000),
            depositAmount: new Prisma.Decimal(300000),
            garmentAsset: { assetCode: "AO-01" },
            garment_sizes: { size_label: "S", garments: { name: "Áo 1", images: [] } },
          },
          {
            id: "22222222-2222-4222-8222-222222222222",
            garmentId: "garment-2",
            garment_size_id: "size-2",
            garmentAssetId: "asset-2",
            dailyPrice: new Prisma.Decimal(200000),
            depositAmount: new Prisma.Decimal(500000),
            garmentAsset: { assetCode: "AO-02" },
            garment_sizes: { size_label: "L", garments: { name: "Áo 2", images: [] } },
          },
        ],
        deliveryRecords: [],
        complaints: [],
        inspections: [],
      },
      complaint: {
        id: COMPLAINT_ID,
        bookingId: BOOKING_ID,
        customerId: CUSTOMER_ID,
        category: "delivery_mismatch",
        status: "open",
        resolutionOption: "exchange",
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    });

    await service.resolveComplaint(
      { id: MANAGER_ID, role: AppRole.manager_owner },
      COMPLAINT_ID,
      {
        action: "approve_exchange",
        faultParty: "shop",
        bookingItemId: "22222222-2222-4222-8222-222222222222",
        resolvedNote: "Đổi bộ thứ 2 bị nhầm size",
      },
    );

    expect(createdIncidents[0]).toMatchObject({
      bookingItemId: "22222222-2222-4222-8222-222222222222",
      snapshot: expect.objectContaining({
        name: "Áo 2",
        garmentName: "Áo 2",
        lineRental: 600000,
      }),
    });
  });

  it("blocks approve_return_refund while booking is still delivering", async () => {
    const { service } = createHarness({
      booking: {
        id: BOOKING_ID,
        customerId: CUSTOMER_ID,
        status: BookingStatus.delivering,
        pickupMethod: "delivery",
        shippingFee: new Prisma.Decimal(35000),
        items: [],
        deliveryRecords: [],
        complaints: [],
        inspections: [],
      },
      complaint: {
        id: COMPLAINT_ID,
        bookingId: BOOKING_ID,
        customerId: CUSTOMER_ID,
        category: "delivery_damage",
        status: "open",
        resolutionOption: "return_refund",
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    });

    await expect(
      service.resolveComplaint(
        { id: MANAGER_ID, role: AppRole.manager_owner },
        COMPLAINT_ID,
        {
          action: "approve_return_refund",
          faultParty: "shop",
          resolvedNote: "Chưa nhận lại hàng đã đòi hoàn",
        },
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it("preserves overdue fee when adjust_penalty waives garment inspection penalty", async () => {
    const { service, tx, updatedBookings, updatedRefunds, updatedPenalties } = createHarness({
      booking: {
        id: BOOKING_ID,
        customerId: CUSTOMER_ID,
        status: BookingStatus.refund_pending,
        pickupMethod: "delivery",
        depositTotal: new Prisma.Decimal(500000),
        penaltyTotal: new Prisma.Decimal(170000),
        pendingRefund: { id: "ref-pending", amount: new Prisma.Decimal(330000), status: "pending" },
        items: [],
        deliveryRecords: [],
        complaints: [],
        inspections: [],
      },
      complaint: {
        id: COMPLAINT_ID,
        bookingId: BOOKING_ID,
        customerId: CUSTOMER_ID,
        inspectionSessionId: SESSION_ID,
        category: "penalty_dispute",
        status: "open",
        resolutionOption: "penalty_review",
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    });

    tx.inspectionFinding.findMany.mockResolvedValue([
      { id: "f-1", findingType: "Rách gấu", penaltyAmount: new Prisma.Decimal(150000) },
    ]);
    tx.penalty.findMany.mockResolvedValue([
      { id: "pen-overdue", amount: new Prisma.Decimal(20000), reason: "Phí quá hạn trả đồ (10.000đ/ngày)" },
      { id: "pen-garment", amount: new Prisma.Decimal(150000), reason: "Phạt kiểm tra áo" },
    ]);

    await service.resolveComplaint(
      { id: MANAGER_ID, role: AppRole.manager_owner },
      COMPLAINT_ID,
      {
        action: "adjust_penalty",
        faultParty: "carrier",
        resolvedNote: "Miễn phạt hư hại áo, vẫn giữ 20k phí quá hạn",
      },
    );

    expect(Number(updatedBookings[0].penaltyTotal)).toBe(20000);
    expect(Number(updatedRefunds[0].amount)).toBe(480000);
    expect(updatedPenalties).toHaveLength(1);
    expect(Number(updatedPenalties[0].amount)).toBe(0);
  });

  it("normalizes faultParty to customer when rejecting complaint", async () => {
    const { service } = createHarness({
      booking: {
        id: BOOKING_ID,
        customerId: CUSTOMER_ID,
        status: BookingStatus.renting,
        pickupMethod: "delivery",
        items: [],
        deliveryRecords: [],
        complaints: [],
        inspections: [],
      },
      complaint: {
        id: COMPLAINT_ID,
        bookingId: BOOKING_ID,
        customerId: CUSTOMER_ID,
        category: "not_liked",
        status: "open",
        resolutionOption: "return_refund",
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    });

    const res = await service.resolveComplaint(
      { id: MANAGER_ID, role: AppRole.manager_owner },
      COMPLAINT_ID,
      {
        action: "reject",
        faultParty: "shop",
        resolvedNote: "Không đủ căn cứ đổi trả",
      },
    );

    expect(res.data?.status).toBe("rejected");
    expect(res.data?.faultParty).toBe("customer");
  });

  it("closes the complaint-linked incident when complaint is rejected", async () => {
    const { service, tx } = createHarness({
      booking: {
        id: BOOKING_ID,
        customerId: CUSTOMER_ID,
        status: BookingStatus.delivering,
        pickupMethod: "delivery",
        items: [],
        deliveryRecords: [],
        complaints: [],
        inspections: [],
      },
      complaint: {
        id: COMPLAINT_ID,
        bookingId: BOOKING_ID,
        customerId: CUSTOMER_ID,
        category: "delivery_mismatch",
        status: "open",
        resolutionOption: "exchange",
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    });

    await service.resolveComplaint(
      { id: MANAGER_ID, role: AppRole.manager_owner },
      COMPLAINT_ID,
      {
        action: "reject",
        faultParty: "customer",
        resolvedNote: "Bằng chứng cho thấy khách dùng sai size, không thuộc lỗi shop",
      },
    );

    expect(tx.bookingIncident.updateMany).toHaveBeenCalledWith({
      where: {
        bookingId: BOOKING_ID,
        dedupeKey: `complaint:${COMPLAINT_ID}`,
        status: { in: ["open", "awaiting_customer", "needs_manager"] },
      },
      data: expect.objectContaining({ status: "resolved", resolution: "complaint_closed" }),
    });
  });

  it("closes the complaint-linked incident when resolved note-only", async () => {
    const { service, tx } = createHarness({
      booking: {
        id: BOOKING_ID,
        customerId: CUSTOMER_ID,
        status: BookingStatus.delivering,
        pickupMethod: "delivery",
        items: [],
        deliveryRecords: [],
        complaints: [],
        inspections: [],
      },
      complaint: {
        id: COMPLAINT_ID,
        bookingId: BOOKING_ID,
        customerId: CUSTOMER_ID,
        category: "other",
        status: "open",
        resolutionOption: "none",
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    });

    await service.resolveComplaint(
      { id: MANAGER_ID, role: AppRole.manager_owner },
      COMPLAINT_ID,
      {
        action: "resolve_note_only",
        faultParty: "shop",
        resolvedNote: "Đã xin lỗi qua chat và khách xác nhận hài lòng, không cần đổi mẫu",
      },
    );

    expect(tx.bookingIncident.updateMany).toHaveBeenCalledWith({
      where: {
        bookingId: BOOKING_ID,
        dedupeKey: `complaint:${COMPLAINT_ID}`,
        status: { in: ["open", "awaiting_customer", "needs_manager"] },
      },
      data: expect.objectContaining({ status: "resolved", resolution: "complaint_closed" }),
    });
  });

  it("closes the complaint-linked incident after adjust_penalty", async () => {
    const { service, tx } = createHarness({
      booking: {
        id: BOOKING_ID,
        customerId: CUSTOMER_ID,
        status: BookingStatus.refund_pending,
        pickupMethod: "delivery",
        depositTotal: new Prisma.Decimal(500000),
        penaltyTotal: new Prisma.Decimal(150000),
        pendingRefund: { id: "ref-pending", amount: new Prisma.Decimal(350000), status: "pending" },
        items: [],
        deliveryRecords: [],
        complaints: [],
        inspections: [],
      },
      complaint: {
        id: COMPLAINT_ID,
        bookingId: BOOKING_ID,
        customerId: CUSTOMER_ID,
        inspectionSessionId: SESSION_ID,
        category: "penalty_dispute",
        status: "open",
        resolutionOption: "penalty_review",
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    });

    await service.resolveComplaint(
      { id: MANAGER_ID, role: AppRole.manager_owner },
      COMPLAINT_ID,
      {
        action: "adjust_penalty",
        faultParty: "carrier",
        resolvedNote: "Khiếu nại phạt đã chốt xong, đồng bộ đóng sự cố gắn khiếu nại",
      },
    );

    expect(tx.bookingIncident.updateMany).toHaveBeenCalledWith({
      where: {
        bookingId: BOOKING_ID,
        dedupeKey: `complaint:${COMPLAINT_ID}`,
        status: { in: ["open", "awaiting_customer", "needs_manager"] },
      },
      data: expect.objectContaining({ status: "resolved", resolution: "complaint_closed" }),
    });
  });

  it("closes the complaint-linked incident on approve_return_refund when booking already cancelled", async () => {
    const { service, tx } = createHarness({
      booking: {
        id: BOOKING_ID,
        customerId: CUSTOMER_ID,
        status: BookingStatus.cancelled,
        pickupMethod: "delivery",
        items: [],
        deliveryRecords: [],
        complaints: [],
        inspections: [],
      },
      complaint: {
        id: COMPLAINT_ID,
        bookingId: BOOKING_ID,
        customerId: CUSTOMER_ID,
        category: "not_liked",
        status: "awaiting_return",
        resolutionOption: "return_refund",
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    });

    await service.resolveComplaint(
      { id: MANAGER_ID, role: AppRole.manager_owner },
      COMPLAINT_ID,
      {
        action: "approve_return_refund",
        faultParty: "shop",
        resolvedNote: "Đơn đã huỷ trước đó, chốt khiếu nại và đóng sự cố gắn kèm",
      },
    );

    expect(tx.bookingIncident.updateMany).toHaveBeenCalledWith({
      where: {
        bookingId: BOOKING_ID,
        dedupeKey: `complaint:${COMPLAINT_ID}`,
        status: { in: ["open", "awaiting_customer", "needs_manager"] },
      },
      data: expect.objectContaining({ status: "resolved", resolution: "complaint_closed" }),
    });
  });

  it("keeps the complaint-linked incident open while mark_awaiting_return", async () => {
    const { service, tx } = createHarness({
      booking: {
        id: BOOKING_ID,
        customerId: CUSTOMER_ID,
        status: BookingStatus.renting,
        pickupMethod: "delivery",
        items: [],
        deliveryRecords: [],
        complaints: [],
        inspections: [],
      },
      complaint: {
        id: COMPLAINT_ID,
        bookingId: BOOKING_ID,
        customerId: CUSTOMER_ID,
        category: "not_liked",
        status: "open",
        resolutionOption: "return_refund",
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    });

    await service.resolveComplaint(
      { id: MANAGER_ID, role: AppRole.manager_owner },
      COMPLAINT_ID,
      {
        action: "mark_awaiting_return",
        faultParty: "customer",
        resolvedNote: "Chờ khách gửi trả hàng trước khi hoàn tiền",
      },
    );

    expect(tx.bookingIncident.updateMany).not.toHaveBeenCalled();
  });

  it("blocks a second penalty_dispute on the same inspectionSessionId even after rejection", async () => {
    const { service } = createHarness({
      booking: {
        id: BOOKING_ID,
        customerId: CUSTOMER_ID,
        status: BookingStatus.refund_pending,
        pickupMethod: "delivery",
        penaltyTotal: new Prisma.Decimal(150000),
        items: [],
        deliveryRecords: [],
        complaints: [
          {
            id: "old-dispute",
            category: "penalty_dispute",
            inspectionSessionId: SESSION_ID,
            status: "rejected",
          },
        ],
        inspections: [
          {
            id: SESSION_ID,
            status: InspectionStatus.completed,
            completedAt: new Date(Date.now() - 60 * 60 * 1000),
            findings: [{ id: "f1", penaltyAmount: new Prisma.Decimal(150000) }],
          },
        ],
      },
    });

    await expect(
      service.createComplaint(
        { id: CUSTOMER_ID, role: AppRole.customer },
        BOOKING_ID,
        {
          category: "penalty_dispute",
          inspectionSessionId: SESSION_ID,
          description: "Gửi tranh chấp lại lần 2 cho cùng biên bản",
        },
      ),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it("notifies managers on create and customer on resolve with localized templates", async () => {
    const notifications = {
      notifyRoles: vi.fn().mockResolvedValue({ success: true }),
      notifyUser: vi.fn().mockResolvedValue({ success: true }),
    };
    const { tx } = createHarness();
    const prisma: any = {
      runSerializable: vi.fn().mockImplementation(async (fn: any) => fn(tx)),
      userAccount: { findMany: vi.fn().mockResolvedValue([]) },
    };
    const realtime: any = {
      bookingChanged: vi.fn(),
      bookingChangedForCustomer: vi.fn(),
      refundChanged: vi.fn(),
    };
    const service = new BookingComplaintsService(prisma, realtime, notifications as any);

    await service.createComplaint(
      { id: CUSTOMER_ID, role: AppRole.customer },
      BOOKING_ID,
      {
        category: "not_liked",
        resolutionOption: "return_refund",
        description: "Áo không hợp với buổi chụp ảnh",
        evidenceImages: [evidenceUrl(CUSTOMER_ID)],
      },
    );

    expect(notifications.notifyRoles).toHaveBeenCalledWith(
      expect.objectContaining({
        roles: [AppRole.manager_owner, AppRole.admin],
        templateKey: "booking.complaint.created",
        linkUrl: "/dashboard/manager#complaints",
        data: expect.objectContaining({
          customerName: "Khach A",
          categoryLabel: "Không ưng ý / đổi ý",
          ctaLabel: "Mở trang xử lý khiếu nại",
          html: expect.stringContaining("Mở trang xử lý khiếu nại"),
        }),
      }),
    );

    const { tx: txResolve } = createHarness({
      booking: {
        id: BOOKING_ID,
        customerId: CUSTOMER_ID,
        status: BookingStatus.renting,
        pickupMethod: "delivery",
        items: [],
        deliveryRecords: [],
        complaints: [],
        inspections: [],
      },
      complaint: {
        id: COMPLAINT_ID,
        bookingId: BOOKING_ID,
        customerId: CUSTOMER_ID,
        category: "not_liked",
        status: "open",
        resolutionOption: "return_refund",
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    });
    const resolveService = new BookingComplaintsService(
      { runSerializable: vi.fn().mockImplementation(async (fn: any) => fn(txResolve)) } as any,
      realtime,
      notifications as any,
    );

    await resolveService.resolveComplaint(
      { id: MANAGER_ID, role: AppRole.manager_owner },
      COMPLAINT_ID,
      {
        action: "mark_awaiting_return",
        faultParty: "customer",
        resolvedNote: "Đồng ý cho khách gửi trả hàng",
      },
    );

    expect(notifications.notifyUser).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: CUSTOMER_ID,
        templateKey: "booking.complaint.resolved",
        linkUrl: "/dashboard/customer",
        data: expect.objectContaining({
          statusLabel: "Chờ gửi trả hàng",
          resolvedNote: "Đồng ý cho khách gửi trả hàng",
          ctaLabel: "Chụp ảnh & gửi trả hàng",
          html: expect.stringContaining("Hướng dẫn gửi trả hàng (Lớp 2)"),
        }),
      }),
    );
  });
});
