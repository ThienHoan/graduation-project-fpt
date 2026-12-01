import { NotFoundException } from "@nestjs/common";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AccessoriesService } from "./accessories.service";

const ACCESSORY_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

function createMockPrisma() {
  return {
    accessories: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    garment_accessories: {
      findMany: vi.fn(),
    },
    accessory_assets: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    accessory_asset_history: {
      findMany: vi.fn(),
      create: vi.fn(),
    },
    bookingAccessoryItem: {
      findFirst: vi.fn(),
      findMany: vi.fn().mockResolvedValue([]),
    },
    userAccount: {
      findMany: vi.fn().mockResolvedValue([]),
    },
  };
}

type MockPrisma = ReturnType<typeof createMockPrisma>;

const ACCESSORY_ROW = {
  id: ACCESSORY_ID,
  code: "PK-A01",
  name: "Mấn vàng",
  category: "Mấn",
  description: null,
  material: null,
  color: "Vàng",
  image_url: null,
  is_active: true,
  created_at: new Date("2026-01-01T00:00:00.000Z"),
  updated_at: new Date("2026-01-01T00:00:00.000Z"),
  accessory_assets: [],
};

describe("AccessoriesService", () => {
  let prisma: MockPrisma;
  let service: AccessoriesService;

  beforeEach(() => {
    prisma = createMockPrisma();
    service = new AccessoriesService(prisma as never);
  });

  it("rejects duplicate accessory codes with a Vietnamese message", async () => {
    prisma.accessories.findUnique.mockResolvedValue(ACCESSORY_ROW);

    await expect(
      service.create({ code: "PK-A01", name: "Mấn khác" }),
    ).rejects.toThrow("đã tồn tại");
    expect(prisma.accessories.create).not.toHaveBeenCalled();
  });

  it("creates an accessory with normalized code", async () => {
    prisma.accessories.findUnique.mockResolvedValue(null);
    prisma.accessories.create.mockImplementation(async (args: any) => ({
      ...ACCESSORY_ROW,
      ...args.data,
      accessory_assets: [],
    }));

    const result = await service.create({ code: "  PK-A02 ", name: "Khăn đóng  " });

    expect(prisma.accessories.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ code: "PK-A02", name: "Khăn đóng" }),
      }),
    );
    expect(result.data).toMatchObject({ code: "PK-A02" });
  });

  it("throws NotFound for unknown accessory on update", async () => {
    prisma.accessories.findUnique.mockResolvedValue(null);

    await expect(
      service.update(ACCESSORY_ID, { name: "Mới" }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it("blocks deactivation while active garments still link the accessory", async () => {
    prisma.accessories.findUnique.mockResolvedValue(ACCESSORY_ROW);
    prisma.garment_accessories.findMany.mockResolvedValue([
      { garments: { name: "Áo dài đỏ" } },
      { garments: { name: "Nhật Bình xanh" } },
    ]);

    await expect(
      service.update(ACCESSORY_ID, { isActive: false }),
    ).rejects.toThrow("Áo dài đỏ, Nhật Bình xanh");
    expect(prisma.accessories.update).not.toHaveBeenCalled();
  });

  it("allows deactivation when no active garment links the accessory", async () => {
    prisma.accessories.findUnique.mockResolvedValue(ACCESSORY_ROW);
    prisma.garment_accessories.findMany.mockResolvedValue([]);
    prisma.accessories.update.mockImplementation(async (args: any) => ({
      ...ACCESSORY_ROW,
      ...args.data,
      accessory_assets: [],
    }));

    const result = await service.update(ACCESSORY_ID, { isActive: false });

    expect(prisma.garment_accessories.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ accessory_id: ACCESSORY_ID }),
      }),
    );
    expect(result.data).toMatchObject({ isActive: false });
  });

  it("rejects duplicate asset codes", async () => {
    prisma.accessories.findUnique.mockResolvedValue(ACCESSORY_ROW);
    prisma.accessory_assets.findUnique.mockResolvedValue({ id: "asset-1" });

    await expect(
      service.createAsset({ accessoryId: ACCESSORY_ID, assetCode: "PKA-001" }),
    ).rejects.toThrow("đã tồn tại");
    expect(prisma.accessory_assets.create).not.toHaveBeenCalled();
  });

  it("creates an asset as available and logs history", async () => {
    prisma.accessories.findUnique.mockResolvedValue(ACCESSORY_ROW);
    prisma.accessory_assets.findUnique.mockResolvedValue(null);
    prisma.accessory_assets.create.mockImplementation(async (args: any) => ({
      id: "asset-1",
      ...args.data,
      created_at: new Date("2026-01-01T00:00:00.000Z"),
      updated_at: new Date("2026-01-01T00:00:00.000Z"),
    }));

    const result = await service.createAsset(
      {
        accessoryId: ACCESSORY_ID,
        assetCode: "PKA-002",
      },
      "user-1",
    );

    expect(prisma.accessory_assets.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "available" }),
      }),
    );
    expect(prisma.accessory_asset_history.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: "created",
          new_status: "available",
          created_by: "user-1",
        }),
      }),
    );
    expect(result.data).toMatchObject({ assetCode: "PKA-002", status: "available" });
  });

  it("saves purchase cost when creating an asset", async () => {
    prisma.accessories.findUnique.mockResolvedValue(ACCESSORY_ROW);
    prisma.accessory_assets.findUnique.mockResolvedValue(null);
    prisma.accessory_assets.create.mockImplementation(async (args: any) => ({
      id: "asset-1",
      ...args.data,
      created_at: new Date("2026-01-01T00:00:00.000Z"),
      updated_at: new Date("2026-01-01T00:00:00.000Z"),
    }));

    const result = await service.createAsset(
      { accessoryId: ACCESSORY_ID, assetCode: "PKA-003", purchaseCost: 450000 },
      "user-1",
    );

    expect(prisma.accessory_assets.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ purchase_cost: 450000 }),
      }),
    );
    expect(result.data).toMatchObject({ purchaseCost: 450000 });
  });

  it("blocks purchase cost changes while the asset is in an unfinished booking", async () => {
    prisma.accessory_assets.findUnique.mockResolvedValue({
      id: "asset-1",
      accessory_id: ACCESSORY_ID,
      purchase_cost: 500000,
    });
    prisma.bookingAccessoryItem.findFirst.mockResolvedValue({ bookingId: "booking-1" });

    await expect(
      service.updateAsset("asset-1", { purchaseCost: 600000 }, "user-1"),
    ).rejects.toThrow("Không thể sửa giá vốn");
    expect(prisma.accessory_assets.update).not.toHaveBeenCalled();
  });

  it("locks purchase cost for all in-flight booking statuses", async () => {
    prisma.accessory_assets.findUnique.mockResolvedValue({
      id: "asset-1",
      accessory_id: ACCESSORY_ID,
      purchase_cost: 500000,
    });
    prisma.bookingAccessoryItem.findFirst.mockResolvedValue({ bookingId: "booking-1" });

    await expect(
      service.updateAsset("asset-1", { purchaseCost: 600000 }, "user-1"),
    ).rejects.toThrow("Không thể sửa giá vốn");

    const arg = prisma.bookingAccessoryItem.findFirst.mock.calls[0][0] as {
      where: { booking: { status: { in: string[] } } };
    };
    expect(arg.where.booking.status.in).toEqual(
      expect.arrayContaining([
        "delivering",
        "renting",
        "returned",
        "inspection_pending",
        "overdue",
        "refund_pending",
      ]),
    );
  });

  it("updates purchase cost and logs history when the asset is free", async () => {
    prisma.accessory_assets.findUnique.mockResolvedValue({
      id: "asset-1",
      accessory_id: ACCESSORY_ID,
      purchase_cost: 500000,
    });
    prisma.bookingAccessoryItem.findFirst.mockResolvedValue(null);
    prisma.accessory_assets.update.mockImplementation(async (args: any) => ({
      id: "asset-1",
      accessory_id: ACCESSORY_ID,
      status: "available",
      condition_note: null,
      purchase_cost: 500000,
      created_at: new Date("2026-01-01T00:00:00.000Z"),
      updated_at: new Date("2026-01-01T00:00:00.000Z"),
      ...args.data,
    }));
    prisma.accessories.findUnique.mockResolvedValue(ACCESSORY_ROW);

    const result = await service.updateAsset("asset-1", { purchaseCost: 600000 }, "user-1");

    expect(prisma.accessory_assets.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "asset-1" },
        data: expect.objectContaining({ purchase_cost: 600000 }),
      }),
    );
    expect(prisma.accessory_asset_history.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: "purchase_cost_change",
          created_by: "user-1",
        }),
      }),
    );
    expect(result.data).toMatchObject({ purchaseCost: 600000 });
  });

  it("logs history only when asset status actually changes", async () => {
    prisma.accessory_assets.findUnique.mockResolvedValue({
      id: "asset-1",
      accessory_id: ACCESSORY_ID,
      status: "available",
    });
    prisma.accessory_assets.update.mockImplementation(async (args: any) => ({
      id: "asset-1",
      accessory_id: ACCESSORY_ID,
      condition_note: null,
      created_at: new Date("2026-01-01T00:00:00.000Z"),
      updated_at: new Date("2026-01-01T00:00:00.000Z"),
      ...args.data,
    }));
    prisma.accessories.findUnique.mockResolvedValue(ACCESSORY_ROW);

    await service.updateAssetStatus("asset-1", { status: "rented" }, "user-1");
    expect(prisma.accessory_asset_history.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: "status_change",
          old_status: "available",
          new_status: "rented",
          created_by: "user-1",
        }),
      }),
    );

    vi.clearAllMocks();
    prisma.accessory_assets.findUnique.mockResolvedValue({
      id: "asset-1",
      accessory_id: ACCESSORY_ID,
      status: "rented",
    });
    prisma.accessory_assets.update.mockImplementation(async (args: any) => ({
      id: "asset-1",
      accessory_id: ACCESSORY_ID,
      condition_note: null,
      created_at: new Date("2026-01-01T00:00:00.000Z"),
      updated_at: new Date("2026-01-01T00:00:00.000Z"),
      ...args.data,
    }));

    await service.updateAssetStatus("asset-1", { status: "rented" });
    expect(prisma.accessory_asset_history.create).not.toHaveBeenCalled();
  });

  it("enriches processing accessory assets with image, category, booking customer, inspector, conditionImages and nextBooking", async () => {
    const now = new Date("2026-12-01T08:00:00.000Z");
    const nextStart = new Date(Date.now() + 3 * 86400000);
    const nextEnd = new Date(Date.now() + 5 * 86400000);

    prisma.accessory_assets.findMany.mockResolvedValue([
      {
        id: "aa-1",
        accessory_id: ACCESSORY_ID,
        asset_code: "MAN-01",
        status: "damaged",
        condition_note: "Bong hạt ngọc",
        purchase_cost: 450000,
        updated_at: now,
        accessories: {
          id: ACCESSORY_ID,
          name: "Mấn vàng",
          category: "Mấn",
          material: "Nhung thêu",
          image_url: "https://img.test/man.jpg",
        },
        booking_accessory_items: [
          {
            conditionNote: "Bong hạt ngọc",
            conditionStatus: "damaged",
            conditionImages: ["https://img.test/man-dmg.jpg"],
            penaltyAmount: 120000,
            inspectedAt: now,
            inspectedBy: "staff-1",
            booking: {
              id: "book-12345678",
              status: "completed",
              rentalStartDate: new Date("2026-11-26T00:00:00.000Z"),
              rentalEndDate: new Date("2026-11-28T00:00:00.000Z"),
              customer: {
                email: "c@example.com",
                profile: { fullName: "Khách A", phone: "0901112222" },
              },
            },
          },
        ],
      },
    ]);
    prisma.userAccount.findMany.mockResolvedValue([
      { id: "staff-1", email: "s@example.com", profile: { fullName: "Nhân Viên S" } },
    ]);
    prisma.bookingAccessoryItem.findMany.mockResolvedValue([
      {
        accessoryAssetId: "aa-1",
        booking: {
          id: "next-99998888",
          status: "paid",
          rentalStartDate: nextStart,
          rentalEndDate: nextEnd,
          customer: { email: "n@example.com", profile: { fullName: "Khách Kế" } },
        },
      },
    ]);

    const res = await service.findProcessingAssets();
    expect(res.data).toHaveLength(1);
    expect(res.data![0]).toMatchObject({
      id: "aa-1",
      assetCode: "MAN-01",
      category: "Mấn",
      material: "Nhung thêu",
      imageUrl: "https://img.test/man.jpg",
      bookingCode: "BOOK-123",
      customerName: "Khách A",
      customerPhone: "0901112222",
      penaltyAmount: 120000,
      inspectorName: "Nhân Viên S",
      conditionImages: ["https://img.test/man-dmg.jpg"],
    });
    expect(res.data![0].nextBooking).toMatchObject({
      bookingId: "next-99998888",
      bookingCode: "NEXT-999",
      customerName: "Khách Kế",
    });
  });
});
