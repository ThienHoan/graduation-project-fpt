import { describe, expect, it, vi } from "vitest";
import ExcelJS from "exceljs";
import { GarmentsExportService } from "./garments-export.service";
import {
  GARMENT_IMPORT_HEADERS,
  GARMENT_IMPORT_SAMPLE_ROWS,
  GarmentsImportService,
  groupGarmentImportRows,
  parseGarmentImportWorkbook,
} from "./garments-import.service";

async function buildWorkbook(rows: string[][]): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("SanPham");
  sheet.addRow([...GARMENT_IMPORT_HEADERS]);
  for (const row of rows) sheet.addRow(row);
  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
}

describe("parseGarmentImportWorkbook", () => {
  it("gom 2 sản phẩm: 1 sản phẩm 2 size, 1 sản phẩm 1 size", async () => {
    const parsed = await parseGarmentImportWorkbook(await buildWorkbook(GARMENT_IMPORT_SAMPLE_ROWS));

    expect(parsed.errors).toEqual([]);
    expect(parsed.rows).toHaveLength(3);

    const groups = groupGarmentImportRows(parsed.rows);
    expect(groups).toHaveLength(2);
    expect(groups[0]).toMatchObject({ name: "Áo dài gấm đỏ họa tiết sen" });
    expect(groups[0].sizes.map((s) => s.sizeLabel)).toEqual(["M", "L"]);
    expect(groups[0].sizes.map((s) => s.assetQuantity)).toEqual([2, 1]);
    // Thông tin đầy đủ như form tạo sản phẩm mới: bảo quản, điều kiện dùng, số đo theo size.
    expect(groups[0].careInstructions).toContain("Giặt khô");
    expect(groups[0].usageConditions).toContain("Trả đồ đúng hẹn");
    expect(groups[0].sizes[0]).toMatchObject({ shoulderCm: 38, bustCm: 92, waistCm: 76, hipCm: 98, lengthCm: 140, sleeveLengthCm: 55 });
    expect(groups[1]).toMatchObject({ name: "Áo tứ thân lụa vàng" });
    expect(groups[1].sizes).toHaveLength(1);
  });

  it("báo lỗi khi size trùng trong cùng sản phẩm và khi thiếu giá", async () => {
    const rows = [
      ["X1", "Áo lỗi", "", "", "", "", "", "M", "100000", "500000", "1", "", "", ""],
      ["X1", "Áo lỗi", "", "", "", "", "", "m", "100000", "500000", "1", "", "", ""],
      ["X2", "Áo thiếu giá", "", "", "", "", "", "L", "", "500000", "1", "", "", ""],
    ];
    const parsed = await parseGarmentImportWorkbook(await buildWorkbook(rows));

    expect(parsed.errors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ row: 3 }),
        expect.objectContaining({ row: 4 }),
      ]),
    );
  });

  it("báo lỗi khi thông tin sản phẩm không nhất quán giữa các dòng cùng mã", async () => {
    const rows = [
      ["X1", "Áo A", "Áo dài", "Đỏ", "", "", "", "M", "100000", "500000", "1", "", "", ""],
      ["X1", "Áo A", "Cổ phục", "Đỏ", "", "", "", "L", "100000", "500000", "1", "", "", ""],
    ];
    const parsed = await parseGarmentImportWorkbook(await buildWorkbook(rows));
    expect(parsed.errors).toEqual([
      expect.objectContaining({ row: 3 }),
    ]);
  });

  it("file cũ 14 cột (chưa có care/usage/số đo) vẫn parse được", async () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("SanPham");
    sheet.addRow(["ma_san_pham", "ten_san_pham", "danh_muc", "mau_sac", "chat_lieu", "mo_ta", "occasion", "size", "gia_thue_ngay", "tien_coc", "so_luong_asset", "gia_von", "ghi_chu_asset", "image_url"]);
    sheet.addRow(["OLD-01", "Áo dài cũ", "Áo dài", "Đỏ", "Lụa", "", "", "M", "100000", "500000", "1", "", "", ""]);
    const parsed = await parseGarmentImportWorkbook(Buffer.from(await workbook.xlsx.writeBuffer()));

    expect(parsed.errors).toEqual([]);
    expect(parsed.rows).toHaveLength(1);
    expect(parsed.rows[0]).toMatchObject({ careInstructions: [], usageConditions: [], isActive: true, shoulderCm: null });
  });

  it("file mẫu từ template parse sạch", async () => {
    const buffer = await new GarmentsExportService().generateImportTemplate();
    const parsed = await parseGarmentImportWorkbook(buffer);
    expect(parsed.errors).toEqual([]);
    expect(groupGarmentImportRows(parsed.rows)).toHaveLength(2);
  });
});

describe("GarmentsImportService.importGarments", () => {
  function createService(existingNames: string[] = []) {
    const createdGarments: Array<Record<string, unknown>> = [];
    const createdAssets: Array<Record<string, unknown>> = [];
    let createdCategories = 0;

    const tx: any = {
      garmentCategory: {
        findMany: vi.fn().mockResolvedValue([{ id: "cat-ao-dai", name: "Áo dài" }]),
        create: vi.fn().mockImplementation(async ({ data }: any) => {
          createdCategories += 1;
          return { id: `cat-new-${createdCategories}`, name: data.name };
        }),
      },
      garment: {
        create: vi.fn().mockImplementation(async ({ data }: any) => {
          createdGarments.push(data);
          const garmentId = `garment-${createdGarments.length}`;
          return {
            id: garmentId,
            ...data,
            garment_sizes: (data.garment_sizes?.create ?? []).map((s: any, i: number) => ({
              id: `${garmentId}-size-${i}`,
              ...s,
            })),
          };
        }),
      },
      garmentAsset: {
        findMany: vi.fn().mockResolvedValue([]),
        createMany: vi.fn().mockImplementation(async ({ data }: any) => {
          createdAssets.push(...data);
          return { count: data.length };
        }),
      },
    };
    const prisma: any = {
      garment: {
        findMany: vi.fn().mockResolvedValue(existingNames.map((name) => ({ name }))),
      },
      garmentAsset: tx.garmentAsset,
      $transaction: vi.fn().mockImplementation(async (cb: any) => cb(tx)),
    };
    const service = new GarmentsImportService(prisma);
    return { service, tx, createdGarments, createdAssets };
  }

  it("nhập 2 sản phẩm (2 size + 1 size) kèm asset theo số lượng từng dòng", async () => {
    const { service, createdGarments, createdAssets } = createService();
    const buffer = await buildWorkbook(GARMENT_IMPORT_SAMPLE_ROWS);

    const res = await service.importGarments(buffer);
    const data = res.data as {
      importedGarments: number;
      importedSizes: number;
      importedAssets: number;
      categoriesCreated: number;
      errors: unknown[];
    };

    expect(data.errors).toEqual([]);
    expect(data.importedGarments).toBe(2);
    expect(data.importedSizes).toBe(3);
    // Sản phẩm 1: size M 2 asset + size L 1 asset; sản phẩm 2: size M 3 asset.
    expect(data.importedAssets).toBe(6);
    expect(createdGarments).toHaveLength(2);
    expect(createdAssets.map((a) => a.assetCode)).toEqual([
      "AD-GAM-SEN-01-M-001",
      "AD-GAM-SEN-01-M-002",
      "AD-GAM-SEN-01-L-001",
      "AT-LUA-VANG-01-M-001",
      "AT-LUA-VANG-01-M-002",
      "AT-LUA-VANG-01-M-003",
    ]);
    // Đủ thông tin như tạo sản phẩm mới: care/usage/isActive ở garment, số đo ở size.
    expect(createdGarments[0]).toMatchObject({
      careInstructions: expect.arrayContaining(["Giặt khô"]),
      usageConditions: expect.arrayContaining(["Trả đồ đúng hẹn"]),
      isActive: true,
    });
    expect((createdGarments[0].garment_sizes as { create: Array<Record<string, unknown>> }).create[0]).toMatchObject({
      shoulder_cm: 38,
      bust_cm: 92,
      waist_cm: 76,
      hip_cm: 98,
      length_cm: 140,
      sleeve_length_cm: 55,
    });
  });

  it("sản phẩm đã tồn tại trong kho → báo lỗi dòng, không tạo gì", async () => {
    const { service, tx, createdGarments } = createService(["Áo dài gấm đỏ họa tiết sen"]);
    const buffer = await buildWorkbook(GARMENT_IMPORT_SAMPLE_ROWS);

    const res = await service.importGarments(buffer);
    const data = res.data as { importedGarments: number; errors: Array<{ row: number; message: string }> };

    expect(data.importedGarments).toBe(0);
    expect(data.errors).toEqual([
      expect.objectContaining({ row: 2, message: expect.stringContaining("đã tồn tại") }),
    ]);
    expect(tx.garment.create).not.toHaveBeenCalled();
    expect(createdGarments).toHaveLength(0);
  });

  it("file không phải .xlsx → BadRequest", async () => {
    const { service } = createService();
    await expect(service.importGarments(Buffer.from("not excel"))).rejects.toThrow(".xlsx");
  });
});
