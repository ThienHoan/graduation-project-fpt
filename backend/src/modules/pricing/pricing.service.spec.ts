import { describe, expect, it, vi } from "vitest";
import { ABSOLUTE_PERIOD_PRIORITY, PricingService } from "./pricing.service";

const BASE_DTO = {
  name: "Tết Nguyên Đán",
  occasionType: "holiday",
  fromDate: "2027-02-01",
  toDate: "2027-02-07",
};

function calendarRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "cal-1",
    name: "Tết Nguyên Đán",
    occasion_type: "holiday",
    from_date: new Date("2027-02-01T00:00:00.000Z"),
    to_date: new Date("2027-02-07T00:00:00.000Z"),
    adjustment_percent: 10,
    priority: 0,
    apply_all: true,
    target_garment_ids: [],
    is_active: true,
    note: null,
    created_at: new Date("2026-01-01T00:00:00.000Z"),
    ...overrides,
  };
}

function makeService(existing: Record<string, unknown> | null = null) {
  const prisma = {
    price_calendar: {
      findUnique: vi.fn().mockResolvedValue(existing),
      create: vi.fn().mockImplementation(async ({ data }: { data: Record<string, unknown> }) =>
        calendarRow(data),
      ),
      update: vi.fn().mockImplementation(async ({ data }: { data: Record<string, unknown> }) =>
        calendarRow({ ...(existing ?? {}), ...data }),
      ),
    },
  };
  return {
    prisma,
    service: new PricingService(prisma as never, {} as never),
  };
}

describe("PricingService.createCalendar", () => {
  it("lưu phạm vi sản phẩm cụ thể", async () => {
    const { prisma, service } = makeService();

    const result = await service.createCalendar({
      ...BASE_DTO,
      applyAll: false,
      targetGarmentIds: ["gar-1", "gar-1", " gar-2 "],
    });

    expect(prisma.price_calendar.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          apply_all: false,
          target_garment_ids: ["gar-1", "gar-2"],
        }),
      }),
    );
    expect(result.data).toMatchObject({
      applyAll: false,
      targetGarmentIds: ["gar-1", "gar-2"],
    });
  });

  it("mặc định áp dụng tất cả khi không chọn gì", async () => {
    const { prisma, service } = makeService();

    await service.createCalendar({ ...BASE_DTO });

    expect(prisma.price_calendar.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          apply_all: true,
          target_garment_ids: [],
        }),
      }),
    );
  });

  it("báo lỗi khi tắt áp dụng tất cả mà không chọn sản phẩm", async () => {
    const { prisma, service } = makeService();

    await expect(
      service.createCalendar({ ...BASE_DTO, applyAll: false }),
    ).rejects.toThrow("chọn ít nhất một sản phẩm");
    expect(prisma.price_calendar.create).not.toHaveBeenCalled();
  });
});

describe("PricingService.listCalendar", () => {
  function makeListService() {
    const prisma = {
      price_calendar: {
        findMany: vi.fn().mockResolvedValue([calendarRow()]),
        count: vi.fn().mockResolvedValue(1),
      },
    };
    return { prisma, service: new PricingService(prisma as never, {} as never) };
  }

  it("mặc định chỉ trả sự kiện đang bật", async () => {
    const { prisma, service } = makeListService();

    await service.listCalendar();

    expect(prisma.price_calendar.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ is_active: true }) }),
    );
  });

  it("trả cả sự kiện đã tắt khi includeInactive=true", async () => {
    const { prisma, service } = makeListService();

    await service.listCalendar({ includeInactive: true });

    const arg = prisma.price_calendar.findMany.mock.calls[0][0] as {
      where: Record<string, unknown>;
    };
    expect(arg.where.is_active).toBeUndefined();
  });
});

describe("PricingService.removeCalendar", () => {
  function makeRemoveService(pendingCount: number) {
    const prisma = {
      price_calendar: {
        findUnique: vi.fn().mockResolvedValue(calendarRow()),
        update: vi.fn().mockImplementation(async ({ data }: { data: Record<string, unknown> }) =>
          calendarRow(data),
        ),
      },
      price_suggestions: {
        count: vi.fn().mockResolvedValue(pendingCount),
      },
    };
    return { prisma, service: new PricingService(prisma as never, {} as never) };
  }

  it("chặn ẩn khi còn đề xuất chờ duyệt", async () => {
    const { prisma, service } = makeRemoveService(3);

    await expect(service.removeCalendar("cal-1")).rejects.toThrow(
      "còn 3 đề xuất chờ duyệt",
    );
    expect(prisma.price_calendar.update).not.toHaveBeenCalled();
  });

  it("ẩn được khi không còn đề xuất chờ duyệt", async () => {
    const { prisma, service } = makeRemoveService(0);

    const result = await service.removeCalendar("cal-1");

    expect(prisma.price_calendar.update).toHaveBeenCalledWith({
      where: { id: "cal-1" },
      data: { is_active: false },
    });
    expect(result.data).toMatchObject({ id: "cal-1", deactivated: true });
  });
});

describe("PricingService.computeDemandVelocity — bộ lọc trạng thái nhu cầu", () => {
  it("chỉ loại cancelled/rejected/refund_pending; completed/returned/inspection_pending vẫn tính nhu cầu", async () => {
    const count = vi
      .fn()
      .mockResolvedValueOnce(2) // recent 7 ngày
      .mockResolvedValueOnce(8); // baseline 4 tuần
    const prisma = { bookingItem: { count } };
    const service = new PricingService(prisma as never, {} as never);

    const result = await (service as unknown as {
      computeDemandVelocity: (id: string) => Promise<{ recent: number; baselinePerWeek: number; demandPressure: number }>;
    }).computeDemandVelocity("size-1");

    expect(count).toHaveBeenCalledTimes(2);
    for (const call of count.mock.calls) {
      expect(call[0].where.booking.status).toEqual({
        notIn: ["cancelled", "rejected", "refund_pending"],
      });
    }
    // recent 2/tuần vs baseline 8/4 = 2/tuần → demandPressure 0.
    expect(result).toMatchObject({ recent: 2, baselinePerWeek: 2, demandPressure: 0 });
  });
});

describe("PricingService.listSuggestions", () => {
  function makeSuggestionsService() {
    const prisma = {
      price_suggestions: {
        findMany: vi.fn().mockResolvedValue([]),
        count: vi.fn().mockResolvedValue(0),
      },
    };
    return { prisma, service: new PricingService(prisma as never, {} as never) };
  }

  it("tìm theo tên sự kiện (OR với sản phẩm / size)", async () => {
    const { prisma, service } = makeSuggestionsService();

    await service.listSuggestions({ search: "Tết" });

    const arg = prisma.price_suggestions.findMany.mock.calls[0][0] as {
      where: { OR?: Array<Record<string, unknown>> };
    };
    expect(arg.where.OR).toEqual(
      expect.arrayContaining([
        { price_calendar: { name: { contains: "Tết", mode: "insensitive" } } },
      ]),
    );
  });
});

describe("PricingService.approveSuggestion — priority của period", () => {
  const d = (s: string) => new Date(`${s}T00:00:00.000Z`);

  function makeApproveService(opts: { source?: string; validPrice?: number; calendarPriority?: number } = {}) {
    const suggestion: Record<string, unknown> = {
      id: "sug-1",
      garment_size_id: "size-1",
      calendar_id: "cal-1",
      from_date: d("2026-10-05"),
      to_date: d("2026-10-07"),
      base_price: 100_000,
      purchase_cost: 3_000_000,
      target_rental_days: 30,
      recommended_adjustment_pct: 20,
      suggested_price: 120_000,
      min_price: 100_000,
      max_price: 150_000,
      valid_price: opts.validPrice ?? 120_000,
      demand_score: null,
      booking_score: null,
      confidence: null,
      reason_json: {},
      status: "pending",
      source: opts.source ?? "ai",
      reviewed_by: null,
      reviewed_at: null,
      applied_at: null,
      created_at: d("2026-10-01"),
      updated_at: d("2026-10-01"),
      garment_sizes: {
        id: "size-1",
        garment_id: "g1",
        size_label: "M",
        garments: { name: "Áo A" },
      },
      price_calendar: { name: "Lễ", occasion_type: "holiday" },
    };
    const createdPeriods: Array<Record<string, unknown>> = [];
    const tx = {
      price_periods: {
        create: vi.fn().mockImplementation(async ({ data }: { data: Record<string, unknown> }) => {
          createdPeriods.push(data);
          return data;
        }),
      },
      price_suggestions: {
        update: vi.fn().mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
          ...suggestion,
          ...data,
          garment_sizes: suggestion.garment_sizes,
          price_calendar: suggestion.price_calendar,
        })),
      },
    };
    const prisma = {
      price_suggestions: { findUnique: vi.fn().mockResolvedValue(suggestion) },
      systemSetting: { findUnique: vi.fn().mockResolvedValue(null) },
      garment_sizes: {
        findUnique: vi.fn().mockResolvedValue({
          id: "size-1",
          garment_id: "g1",
          size_label: "M",
          daily_price: 100_000,
          garments: { name: "Áo A", description: "", occasion: [], categoryId: null },
        }),
      },
      garmentAsset: { aggregate: vi.fn().mockResolvedValue({ _max: { purchaseCost: 3_000_000 } }) },
      price_periods: { findFirst: vi.fn().mockResolvedValue(null) },
      price_calendar: {
        findUnique: vi.fn().mockResolvedValue({ priority: opts.calendarPriority ?? 30, occasion_type: "holiday" }),
      },
      $transaction: vi.fn().mockImplementation(async (cb: (t: typeof tx) => Promise<unknown>) => cb(tx)),
    };
    return { service: new PricingService(prisma as never, {} as never), createdPeriods };
  }

  it("duyệt thường: period kế thừa priority của calendar gốc", async () => {
    const { service, createdPeriods } = makeApproveService({ calendarPriority: 30 });

    await service.approveSuggestion("sug-1", undefined, {});

    expect(createdPeriods).toHaveLength(1);
    expect(createdPeriods[0]).toMatchObject({ priority: 30, source: "ai_suggestion" });
  });

  it("duyệt tuyệt đối: period mang priority cao nhất", async () => {
    const { service, createdPeriods } = makeApproveService({ calendarPriority: 30 });

    await service.approveSuggestion("sug-1", undefined, { absolutePriority: true });

    expect(createdPeriods[0]).toMatchObject({ priority: ABSOLUTE_PERIOD_PRIORITY });
  });

  it("đề xuất của chủ shop: period luôn tuyệt đối dù không bấm tuyệt đối", async () => {
    const { service, createdPeriods } = makeApproveService({ source: "owner", validPrice: 999_000 });

    await service.approveSuggestion("sug-1", undefined, {});

    expect(createdPeriods[0]).toMatchObject({ priority: ABSOLUTE_PERIOD_PRIORITY, source: "owner" });
  });
});

describe("PricingService.updateCalendar", () => {
  it("cập nhật phạm vi sản phẩm mới", async () => {
    const { prisma, service } = makeService(
      calendarRow({ apply_all: false, target_garment_ids: ["gar-1"] }),
    );

    await service.updateCalendar("cal-1", {
      targetGarmentIds: ["gar-2"],
    });

    expect(prisma.price_calendar.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          apply_all: false,
          target_garment_ids: ["gar-2"],
        }),
      }),
    );
  });

  it("chuyển sang áp dụng tất cả", async () => {
    const { prisma, service } = makeService(
      calendarRow({ apply_all: false, target_garment_ids: ["gar-1"] }),
    );

    await service.updateCalendar("cal-1", { applyAll: true });

    expect(prisma.price_calendar.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ apply_all: true }),
      }),
    );
  });
});
