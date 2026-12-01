import { BadRequestException } from "@nestjs/common";
import { describe, expect, it, vi } from "vitest";
import { InspectionsService } from "./inspections.service";

const ASSET_1 = "11111111-1111-4111-8111-111111111111";
const ASSET_2 = "22222222-2222-4222-8222-222222222222";
const BOOKING_1 = "33333333-3333-4333-8333-333333333333";
const BOOKING_NEXT = "44444444-4444-4444-8444-444444444444";
const TICKET_1 = "55555555-5555-4555-8555-555555555555";
const JOB_1 = "66666666-6666-4666-8666-666666666666";
const SESSION_1 = "77777777-7777-4777-8777-777777777777";

function createProcessingService(overrides: Record<string, any> = {}) {
  const tx = {
    laundryTicket: {
      findMany: vi.fn().mockResolvedValue([]),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    maintenanceJob: {
      findUnique: vi.fn(),
      findFirst: vi.fn().mockResolvedValue(null),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      findUniqueOrThrow: vi.fn(),
      create: vi.fn().mockResolvedValue({ id: JOB_1, garmentAssetId: ASSET_1, status: "open" }),
    },
    garmentAsset: {
      findUnique: vi.fn(),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      findUniqueOrThrow: vi.fn().mockResolvedValue({
        id: ASSET_1,
        assetCode: "NB-01",
        status: "available",
        conditionNote: null,
      }),
    },
  };

  const prisma = {
    laundryTicket: {
      findMany: vi.fn().mockResolvedValue([]),
    },
    maintenanceJob: {
      findMany: vi.fn().mockResolvedValue([]),
    },
    garmentAsset: {
      findUnique: vi.fn(),
      findMany: vi.fn().mockResolvedValue([]),
    },
    inspectionSession: {
      findMany: vi.fn().mockResolvedValue([]),
    },
    bookingItem: {
      findMany: vi.fn().mockResolvedValue([]),
    },
    $transaction: vi.fn().mockImplementation(async (cb: (client: typeof tx) => Promise<unknown>) => cb(tx)),
    runSerializable: vi.fn().mockImplementation(async (cb: (client: typeof tx) => Promise<unknown>) => cb(tx)),
    ...overrides,
  };

  const realtime = {
    laundryChanged: vi.fn(),
    maintenanceChanged: vi.fn(),
    assetChanged: vi.fn(),
  };

  const service = new InspectionsService(prisma as never, realtime as never);
  return { service, prisma, tx, realtime };
}

describe("InspectionsService processing enrichment", () => {
  it("findAllLaundry enriches tickets with size, image, bookingCode, customer, inspector, nextBooking and direct laundry assets", async () => {
    const now = new Date("2026-12-01T08:00:00.000Z");
    const nextStart = new Date(Date.now() + 2 * 86400000);
    const nextEnd = new Date(Date.now() + 4 * 86400000);

    const { service, prisma } = createProcessingService();
    prisma.laundryTicket.findMany.mockResolvedValue([
      {
        id: TICKET_1,
        garmentAssetId: ASSET_1,
        bookingId: BOOKING_1,
        status: "open",
        note: "Tạo từ inspection #123",
        createdAt: now,
        completedAt: null,
        garmentAsset: {
          id: ASSET_1,
          assetCode: "NB-01",
          status: "laundry",
          conditionNote: "Vết bẩn nhẹ ở gấu áo",
          purchaseCost: 2500000,
          garment_sizes: { size_label: "M" },
          garment: {
            id: "g-1",
            name: "Áo Nhật Bình Đỏ",
            category: { name: "Nhật Bình" },
            images: [{ imageUrl: "https://img.test/nb.jpg" }],
          },
        },
        booking: {
          id: BOOKING_1,
          status: "completed",
          rentalStartDate: new Date("2026-11-25T00:00:00.000Z"),
          rentalEndDate: new Date("2026-11-27T00:00:00.000Z"),
          customer: {
            email: "khach@example.com",
            profile: { fullName: "Nguyễn Thị Lan", phone: "0912345678" },
          },
        },
      },
    ]);

    // Một asset chuyển tay sang laundry không có ticket
    prisma.garmentAsset.findMany.mockResolvedValue([
      {
        id: ASSET_2,
        assetCode: "TP-02",
        status: "laundry",
        conditionNote: "Giặt định kỳ",
        purchaseCost: 1800000,
        createdAt: now,
        updatedAt: now,
        garment_sizes: { size_label: "L" },
        garment: {
          id: "g-2",
          name: "Áo Tấc Xanh",
          category: { name: "Áo Tấc" },
          images: [],
        },
      },
    ]);

    prisma.inspectionSession.findMany.mockResolvedValue([
      {
        id: SESSION_1,
        bookingId: BOOKING_1,
        garmentAssetId: ASSET_1,
        note: "Dính bụi nhẹ",
        completedAt: now,
        createdAt: now,
        inspector: { email: "staff@example.com", profile: { fullName: "Trần Nhân Viên" } },
        booking: {
          id: BOOKING_1,
          status: "completed",
          rentalStartDate: new Date("2026-11-25T00:00:00.000Z"),
          rentalEndDate: new Date("2026-11-27T00:00:00.000Z"),
          customer: {
            email: "khach@example.com",
            profile: { fullName: "Nguyễn Thị Lan", phone: "0912345678" },
          },
        },
        findings: [
          { id: "f-1", findingType: "Bẩn nhẹ", severity: "low", description: "Gấu áo", penaltyAmount: 0 },
        ],
        photos: [{ id: "p-1", imageUrl: "https://img.test/dirty.jpg", photoType: "after", note: null }],
      },
    ]);

    prisma.bookingItem.findMany.mockResolvedValue([
      {
        garmentAssetId: ASSET_1,
        booking: {
          id: BOOKING_NEXT,
          status: "paid",
          rentalStartDate: nextStart,
          rentalEndDate: nextEnd,
          customer: { email: "next@example.com", profile: { fullName: "Lê Minh" } },
        },
      },
    ]);

    const res = await service.findAllLaundry();

    expect(res.data).toHaveLength(2);
    expect(res.data![0]).toMatchObject({
      id: TICKET_1,
      ticketId: TICKET_1,
      hasOpenTicket: true,
      assetCode: "NB-01",
      garmentName: "Áo Nhật Bình Đỏ",
      sizeLabel: "M",
      categoryName: "Nhật Bình",
      imageUrl: "https://img.test/nb.jpg",
      bookingCode: "33333333",
      customerName: "Nguyễn Thị Lan",
      customerPhone: "0912345678",
      inspectorName: "Trần Nhân Viên",
      inspectionSessionId: SESSION_1,
    });
    expect(res.data![0].nextBooking).toMatchObject({
      bookingId: BOOKING_NEXT,
      bookingCode: "44444444",
      customerName: "Lê Minh",
    });
    expect(res.data![1]).toMatchObject({
      id: ASSET_2,
      ticketId: null,
      hasOpenTicket: false,
      assetCode: "TP-02",
      sizeLabel: "L",
      note: "Giặt định kỳ",
    });
  });

  it("findAllMaintenance enriches jobs with findings, photos, purchaseCost, booking & customer, and includes un-ticketed maintenance assets", async () => {
    const now = new Date("2026-12-01T08:00:00.000Z");
    const { service, prisma } = createProcessingService();

    prisma.maintenanceJob.findMany.mockResolvedValue([
      {
        id: JOB_1,
        garmentAssetId: ASSET_1,
        inspectionFindingId: null,
        status: "open",
        note: "Rách viền cổ tay",
        createdAt: now,
        completedAt: null,
        garmentAsset: {
          id: ASSET_1,
          assetCode: "NB-01",
          status: "maintenance",
          conditionNote: "Cần khâu lại chỉ vàng",
          purchaseCost: 3000000,
          garment_sizes: { size_label: "M" },
          garment: {
            id: "g-1",
            name: "Áo Nhật Bình Đỏ",
            category: { name: "Nhật Bình" },
            images: [{ imageUrl: "https://img.test/nb.jpg" }],
          },
        },
        inspectionFinding: null,
      },
    ]);

    prisma.garmentAsset.findMany.mockResolvedValue([]);
    prisma.inspectionSession.findMany.mockResolvedValue([
      {
        id: SESSION_1,
        bookingId: BOOKING_1,
        garmentAssetId: ASSET_1,
        note: "Rách tay áo",
        completedAt: now,
        createdAt: now,
        inspector: { email: "staff@example.com", profile: { fullName: "Staff Kiểm Tra" } },
        booking: {
          id: BOOKING_1,
          status: "completed",
          rentalStartDate: new Date("2026-11-25T00:00:00.000Z"),
          rentalEndDate: new Date("2026-11-27T00:00:00.000Z"),
          customer: {
            email: "khach@example.com",
            profile: { fullName: "Phạm Thu Hà", phone: "0988888888" },
          },
        },
        findings: [
          {
            id: "f-1",
            findingType: "[Quản lý phê duyệt] Rách tay áo",
            severity: "high",
            description: "Rách 3cm cổ tay trái",
            penaltyAmount: 350000,
          },
        ],
        photos: [{ id: "p-1", imageUrl: "https://img.test/tear.jpg", photoType: "after", note: "Cổ tay" }],
      },
    ]);

    const res = await service.findAllMaintenance();

    expect(res.data).toHaveLength(1);
    expect(res.data![0]).toMatchObject({
      id: JOB_1,
      jobId: JOB_1,
      hasOpenJob: true,
      assetCode: "NB-01",
      sizeLabel: "M",
      purchaseCost: 3000000,
      bookingCode: "33333333",
      customerName: "Phạm Thu Hà",
      inspectorName: "Staff Kiểm Tra",
      totalPenalty: 350000,
    });
    expect(res.data![0].findings).toHaveLength(1);
    expect(res.data![0].findings[0].severity).toBe("high");
    expect(res.data![0].photos).toHaveLength(1);
  });

  it("findDamagedAssets returns damaged and lost garment assets with inspection context", async () => {
    const now = new Date("2026-12-01T08:00:00.000Z");
    const { service, prisma } = createProcessingService();
    prisma.maintenanceJob.findMany.mockResolvedValue([]);
    prisma.garmentAsset.findMany.mockResolvedValue([
      {
        id: ASSET_1,
        assetCode: "NB-99",
        status: "damaged",
        conditionNote: "Cháy tà trước",
        purchaseCost: 4200000,
        createdAt: now,
        updatedAt: now,
        garment_sizes: { size_label: "S" },
        garment: {
          id: "g-1",
          name: "Áo Nhật Bình Phượng",
          category: { name: "Nhật Bình" },
          images: [{ imageUrl: "https://img.test/nb99.jpg" }],
        },
      },
    ]);

    const res = await service.findDamagedAssets();
    expect(res.data).toHaveLength(1);
    expect(res.data![0]).toMatchObject({
      garmentAssetId: ASSET_1,
      assetCode: "NB-99",
      status: "damaged",
      purchaseCost: 4200000,
      sizeLabel: "S",
      conditionNote: "Cháy tà trước",
    });
  });

  it("completeMaintenance allows starting an open job (open -> in_progress) without releasing asset", async () => {
    const { service, tx, realtime } = createProcessingService();
    tx.maintenanceJob.findUnique.mockResolvedValue({
      id: JOB_1,
      garmentAssetId: ASSET_1,
      status: "open",
      note: "Cần vá",
    });
    tx.maintenanceJob.findUniqueOrThrow.mockResolvedValue({
      id: JOB_1,
      garmentAssetId: ASSET_1,
      status: "in_progress",
      note: "Đang chuyển thợ may",
      completedAt: null,
    });

    const res = await service.completeMaintenance(JOB_1, {
      status: "in_progress",
      note: "Đang chuyển thợ may",
    });

    expect(res.data?.status).toBe("in_progress");
    expect(tx.garmentAsset.updateMany).not.toHaveBeenCalled();
    expect(realtime.maintenanceChanged).toHaveBeenCalledWith(
      expect.objectContaining({ id: JOB_1, status: "in_progress" }),
    );
  });

  it("reportLaundryDamage closes open laundry tickets, moves asset to maintenance, and creates a maintenance job", async () => {
    const { service, tx, realtime } = createProcessingService();
    tx.garmentAsset.findUnique.mockResolvedValue({
      id: ASSET_1,
      status: "laundry",
      conditionNote: null,
    });

    const res = await service.reportLaundryDamage(ASSET_1, {
      targetStatus: "maintenance",
      note: "Phát hiện bung cúc khi giặt",
    });

    expect(res.data).toMatchObject({ assetId: ASSET_1, status: "maintenance" });
    expect(tx.laundryTicket.updateMany).toHaveBeenCalled();
    expect(tx.maintenanceJob.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ garmentAssetId: ASSET_1, status: "open" }),
      }),
    );
    expect(realtime.laundryChanged).toHaveBeenCalled();
    expect(realtime.maintenanceChanged).toHaveBeenCalled();
    expect(realtime.assetChanged).toHaveBeenCalled();
  });

  it("sendAssetToMaintenance moves damaged asset to maintenance and creates an open maintenance job", async () => {
    const { service, tx, realtime } = createProcessingService();
    tx.garmentAsset.findUnique.mockResolvedValue({
      id: ASSET_1,
      status: "damaged",
      conditionNote: "Rách tà",
    });

    const res = await service.sendAssetToMaintenance(ASSET_1, {
      note: "Gửi thợ thêu phục chế",
    });

    expect(res.data).toMatchObject({ assetId: ASSET_1, status: "maintenance" });
    expect(tx.maintenanceJob.create).toHaveBeenCalled();
    expect(realtime.maintenanceChanged).toHaveBeenCalled();
    expect(realtime.assetChanged).toHaveBeenCalled();
  });

  it("sendAssetToMaintenance rejects assets not in damaged status", async () => {
    const { service, tx } = createProcessingService();
    tx.garmentAsset.findUnique.mockResolvedValue({
      id: ASSET_1,
      status: "available",
      conditionNote: null,
    });

    await expect(
      service.sendAssetToMaintenance(ASSET_1, {}),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it("findAllLaundry and findAllMaintenance filter out stale tickets/jobs whose asset is no longer laundry/maintenance", async () => {
    const { service, prisma } = createProcessingService();

    await service.findAllLaundry();
    expect(prisma.laundryTicket.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          garmentAsset: { status: "laundry" },
        }),
      }),
    );

    await service.findAllMaintenance();
    expect(prisma.maintenanceJob.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          garmentAsset: { status: "maintenance" },
        }),
      }),
    );
  });

  it("markAssetReady closes both open and in_progress maintenance jobs", async () => {
    const { service, prisma, tx } = createProcessingService();
    prisma.garmentAsset.findUnique.mockResolvedValue({
      id: ASSET_1,
      assetCode: "A0-101-A",
      status: "maintenance",
    });

    await service.markAssetReady(ASSET_1, "staff-1");

    expect(tx.maintenanceJob.updateMany).toHaveBeenCalledWith({
      where: {
        garmentAssetId: ASSET_1,
        status: { in: ["open", "in_progress"] },
      },
      data: expect.objectContaining({ status: "completed" }),
    });
  });
});
