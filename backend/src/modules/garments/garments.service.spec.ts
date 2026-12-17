import { BadRequestException } from "@nestjs/common";
import { describe, expect, it, vi } from "vitest";
import { GarmentsService } from "./garments.service";

describe("GarmentsService (multi-size & stable catalog identity)", () => {
  function makePrismaMock() {
    const tx = {
      garment: { update: vi.fn(), findUniqueOrThrow: vi.fn() },
      garment_sizes: { findMany: vi.fn(), update: vi.fn(), create: vi.fn() },
      garmentAsset: { count: vi.fn() },
    };
    const prisma: any = {
      garmentCategory: { findUnique: vi.fn() },
      garment: {
        create: vi.fn(),
        findUnique: vi.fn(),
        findMany: vi.fn(),
      },
      $transaction: vi.fn(async (cb: (client: typeof tx) => unknown) => cb(tx)),
      _tx: tx,
    };
    return prisma;
  }

  it("creates 1 garment with multiple sizes", async () => {
    const prisma = makePrismaMock();
    prisma.garment.create.mockResolvedValue({
      id: "g-1",
      name: "Áo Tấc Đỏ",
      description: "Mô tả",
      color: "Đỏ",
      material: [],
      occasion: [],
      careInstructions: [],
      usageConditions: [],
      isActive: true,
      categoryId: null,
      category: null,
      images: [],
      garment_sizes: [
        { id: "s-l", size_label: "L", daily_price: 220000, deposit_amount: 550000, is_active: true },
        { id: "s-m", size_label: "M", daily_price: 200000, deposit_amount: 500000, is_active: true },
      ],
    });

    const service = new GarmentsService(prisma);
    const res = await service.create({
      name: "Áo Tấc Đỏ",
      sizes: [
        { sizeLabel: "M", dailyPrice: 200000, depositAmount: 500000 },
        { sizeLabel: "L", dailyPrice: 220000, depositAmount: 550000 },
      ],
    });

    expect(prisma.garment.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          name: "Áo Tấc Đỏ",
          garment_sizes: {
            create: expect.arrayContaining([
              expect.objectContaining({ size_label: "M", daily_price: 200000 }),
              expect.objectContaining({ size_label: "L", daily_price: 220000 }),
            ]),
          },
        }),
      }),
    );
    expect(res.data?.sizes).toHaveLength(2);
  });

  it("rejects duplicate size labels in the same garment", async () => {
    const prisma = makePrismaMock();
    const service = new GarmentsService(prisma);

    await expect(
      service.create({
        name: "Áo Tấc Đỏ",
        sizes: [
          { sizeLabel: "M", dailyPrice: 200000, depositAmount: 500000 },
          { sizeLabel: " m ", dailyPrice: 210000, depositAmount: 500000 },
        ],
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it("does not merge two distinct garments with the same name in findAllGrouped and uses stable garmentId slug", async () => {
    const prisma = makePrismaMock();
    prisma.garment.findMany.mockResolvedValue([
      {
        id: "g-1",
        name: "Áo Nhật Bình",
        description: null,
        color: "Đỏ",
        material: [],
        occasion: [],
        careInstructions: [],
        usageConditions: [],
        category: { name: "Áo Nhật Bình" },
        images: [],
        garment_accessories: [],
        garment_sizes: [
          { id: "s-1", size_label: "M", daily_price: 300000, deposit_amount: 600000 },
          { id: "s-2", size_label: "L", daily_price: 320000, deposit_amount: 650000 },
        ],
      },
      {
        id: "g-2",
        name: "Áo Nhật Bình",
        description: null,
        color: "Xanh",
        material: [],
        occasion: [],
        careInstructions: [],
        usageConditions: [],
        category: { name: "Áo Nhật Bình" },
        images: [],
        garment_accessories: [],
        garment_sizes: [
          { id: "s-3", size_label: "S", daily_price: 280000, deposit_amount: 550000 },
        ],
      },
    ]);

    const service = new GarmentsService(prisma);
    const res = await service.findAllGrouped();

    expect(res.data).toHaveLength(2);
    expect(res.data[0].slug).toBe("g-1");
    expect(res.data[0].sizes.map((s: any) => s.sizeLabel)).toEqual(["L", "M"]);
    expect(res.data[1].slug).toBe("g-2");
    expect(res.data[1].sizes.map((s: any) => s.sizeLabel)).toEqual(["S"]);
  });

  it("blocks removing a size that still has physical assets attached", async () => {
    const prisma = makePrismaMock();
    prisma.garment.findUnique.mockResolvedValue({ id: "g-1", name: "Áo Tấc" });
    prisma._tx.garment_sizes.findMany.mockResolvedValue([
      { id: "s-m", size_label: "M", is_active: true },
      { id: "s-l", size_label: "L", is_active: true },
    ]);
    prisma._tx.garmentAsset.count.mockResolvedValue(2);

    const service = new GarmentsService(prisma);
    await expect(
      service.update("g-1", {
        sizes: [{ id: "s-m", sizeLabel: "M", dailyPrice: 200000, depositAmount: 500000 }],
      }),
    ).rejects.toThrow(BadRequestException);
  });
});
