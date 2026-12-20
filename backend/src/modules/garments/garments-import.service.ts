import { BadRequestException, Injectable, Optional } from "@nestjs/common";
import { AssetStatus, Prisma } from "@prisma/client";
import ExcelJS from "exceljs";
import { ok } from "../../common/api-response";
import { PrismaService } from "../../prisma/prisma.service";
import { RedisService } from "../redis/redis.service";

/**
 * Import trang phục từ Excel (.xlsx) cho kho.
 *
 * Định dạng: dòng 1 là header (xem GARMENT_IMPORT_HEADERS), mỗi dòng dữ liệu là
 * MỘT size của một sản phẩm. Các dòng cùng `ma_san_pham` (hoặc cùng
 * tên + danh mục khi không có mã) gom thành một trang phục có nhiều size.
 * Validate toàn bộ file trước khi ghi: có lỗi dòng nào thì không nhập gì cả.
 */
export const GARMENT_IMPORT_HEADERS = [
  "ma_san_pham",
  "ten_san_pham",
  "danh_muc",
  "mau_sac",
  "chat_lieu",
  "mo_ta",
  "occasion",
  "size",
  "gia_thue_ngay",
  "tien_coc",
  "so_luong_asset",
  "gia_von",
  "ghi_chu_asset",
  "image_url",
  "care_instructions",
  "usage_conditions",
  "vai_cm",
  "nguc_cm",
  "eo_cm",
  "mong_cm",
  "dai_cm",
  "tay_cm",
  "is_active",
] as const;

export const GARMENT_IMPORT_SAMPLE_ROWS: string[][] = [
  [
    "AD-GAM-SEN-01", "Áo dài gấm đỏ họa tiết sen", "Áo dài", "Đỏ", "Gấm; Lụa",
    "Áo dài gấm đỏ nền họa tiết hoa sen thêu tay, tà áo dài truyền thống, phù hợp lễ cưới và chụp ảnh.",
    "Đám cưới; Chụp ảnh; Lễ hội", "M", "250000", "1500000", "2", "6500000", "Mới nhập kho", "",
    "Giặt khô; Ủi nhiệt độ thấp; Tránh phơi nắng gắt",
    "Không mặc khi trời mưa lớn; Trả đồ đúng hẹn; Không tự ý sửa cắt may",
    "38", "92", "76", "98", "140", "55", "1",
  ],
  [
    "AD-GAM-SEN-01", "Áo dài gấm đỏ họa tiết sen", "Áo dài", "Đỏ", "Gấm; Lụa",
    "Áo dài gấm đỏ nền họa tiết hoa sen thêu tay, tà áo dài truyền thống, phù hợp lễ cưới và chụp ảnh.",
    "Đám cưới; Chụp ảnh; Lễ hội", "L", "270000", "1500000", "1", "6500000", "Mới nhập kho", "",
    "Giặt khô; Ủi nhiệt độ thấp; Tránh phơi nắng gắt",
    "Không mặc khi trời mưa lớn; Trả đồ đúng hẹn; Không tự ý sửa cắt may",
    "40", "98", "82", "104", "142", "57", "1",
  ],
  [
    "AT-LUA-VANG-01", "Áo tứ thân lụa vàng", "Cổ phục", "Vàng", "Lụa",
    "Áo tứ thân lụa vàng trơn, cổ tròn viền tay, kèm khăn đóng cùng chất liệu.",
    "Lễ hội; Chụp ảnh cổ trang", "M", "180000", "1000000", "3", "4200000", "Mới nhập kho", "",
    "Giặt tay nhẹ nhàng; Không ngâm lâu; Là mặt trái",
    "Giữ gìn khăn đóng đi kèm; Trả đồ đúng hẹn",
    "37", "94", "78", "100", "120", "52", "1",
  ],
];

export interface GarmentImportRow {
  row: number;
  code: string;
  name: string;
  categoryName: string | null;
  color: string | null;
  material: string[];
  description: string | null;
  occasion: string[];
  careInstructions: string[];
  usageConditions: string[];
  isActive: boolean;
  imageUrls: string[];
  sizeLabel: string;
  dailyPrice: number;
  depositAmount: number;
  assetQuantity: number;
  purchaseCost: number | null;
  assetNote: string | null;
  shoulderCm: number | null;
  bustCm: number | null;
  waistCm: number | null;
  hipCm: number | null;
  lengthCm: number | null;
  sleeveLengthCm: number | null;
}

export interface GarmentImportError {
  row: number;
  message: string;
}

export interface ParsedGarmentImport {
  rows: GarmentImportRow[];
  errors: GarmentImportError[];
}

export interface GarmentImportGroup {
  key: string;
  firstRow: number;
  code: string;
  name: string;
  categoryName: string | null;
  color: string | null;
  material: string[];
  description: string | null;
  occasion: string[];
  careInstructions: string[];
  usageConditions: string[];
  isActive: boolean;
  imageUrls: string[];
  sizes: GarmentImportRow[];
}

const MAX_IMPORT_ROWS = 1000;

function cellText(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === "object") {
    const v = value as { richText?: Array<{ text?: unknown }>; result?: unknown; text?: unknown };
    if (Array.isArray(v.richText)) return v.richText.map((part) => String(part?.text ?? "")).join("");
    if (v.result !== undefined) return cellText(v.result as ExcelJS.CellValue);
    if (v.text !== undefined) return String(v.text);
    return "";
  }
  return String(value).trim();
}

function parseLocalizedNumber(raw: string): number | null {
  const cleaned = raw.replace(/[^\d,.\-]/g, "");
  if (!cleaned || cleaned === "-") return null;
  let norm = cleaned;
  if (norm.includes(",") && norm.includes(".")) {
    norm = norm.replace(/\./g, "").replace(",", ".");
  } else if (norm.includes(",")) {
    norm = /^-?\d{1,3}(,\d{3})+$/.test(norm) ? norm.replace(/,/g, "") : norm.replace(",", ".");
  } else if (/^-?\d{1,3}(\.\d{3})+$/.test(norm)) {
    norm = norm.replace(/\./g, "");
  }
  const n = Number(norm);
  return Number.isFinite(n) ? n : null;
}

function splitList(raw: string): string[] {
  return raw.split(";").map((part) => part.trim()).filter(Boolean);
}

export function groupGarmentImportRows(rows: GarmentImportRow[]): GarmentImportGroup[] {
  const groups = new Map<string, GarmentImportGroup>();
  for (const row of rows) {
    const key = row.code
      ? `code:${row.code.toLowerCase()}`
      : `name:${row.name.toLowerCase()}|${(row.categoryName ?? "").toLowerCase()}`;
    const existing = groups.get(key);
    if (existing) {
      existing.sizes.push(row);
    } else {
      groups.set(key, {
        key,
        firstRow: row.row,
        code: row.code,
        name: row.name,
        categoryName: row.categoryName,
        color: row.color,
        material: row.material,
        description: row.description,
        occasion: row.occasion,
        careInstructions: row.careInstructions,
        usageConditions: row.usageConditions,
        isActive: row.isActive,
        imageUrls: row.imageUrls,
        sizes: [row],
      });
    }
  }
  return [...groups.values()];
}

function productSignature(row: GarmentImportRow): string {
  return [
    row.name.toLowerCase(),
    (row.categoryName ?? "").toLowerCase(),
    (row.color ?? "").toLowerCase(),
    row.material.join(";").toLowerCase(),
    (row.description ?? "").toLowerCase(),
    row.occasion.join(";").toLowerCase(),
    row.careInstructions.join(";").toLowerCase(),
    row.usageConditions.join(";").toLowerCase(),
    row.isActive ? "1" : "0",
    row.imageUrls.join(";").toLowerCase(),
  ].join("|");
}

const MEASUREMENT_HEADERS: Array<{ header: string; label: string; key: "shoulderCm" | "bustCm" | "waistCm" | "hipCm" | "lengthCm" | "sleeveLengthCm" }> = [
  { header: "vai_cm", label: "Số đo vai", key: "shoulderCm" },
  { header: "nguc_cm", label: "Số đo ngực", key: "bustCm" },
  { header: "eo_cm", label: "Số đo eo", key: "waistCm" },
  { header: "mong_cm", label: "Số đo mông", key: "hipCm" },
  { header: "dai_cm", label: "Số đo dài áo", key: "lengthCm" },
  { header: "tay_cm", label: "Số đo tay áo", key: "sleeveLengthCm" },
];

function parseOptionalMeasurement(
  raw: string,
  label: string,
  rowErrors: string[],
): number | null {
  if (!raw) return null;
  const parsed = parseLocalizedNumber(raw);
  if (parsed === null || parsed < 0) {
    rowErrors.push(`${label} không hợp lệ.`);
    return null;
  }
  return parsed;
}

function parseIsActive(raw: string, rowErrors: string[]): boolean {
  const v = raw.trim().toLowerCase();
  if (v === "" || v === "1" || v === "true" || v === "x" || v === "có" || v === "hiển thị") return true;
  if (v === "0" || v === "false" || v === "ẩn") return false;
  rowErrors.push("is_active chỉ nhận 1/0, true/false hoặc hiển thị/ẩn.");
  return true;
}

export async function parseGarmentImportWorkbook(buffer: Buffer): Promise<ParsedGarmentImport> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as unknown as ExcelJS.Buffer);
  const sheet = workbook.worksheets[0];
  const errors: GarmentImportError[] = [];
  if (!sheet) {
    return { rows: [], errors: [{ row: 1, message: "File Excel không có sheet nào." }] };
  }

  const headerRow = sheet.getRow(1);
  const headerIndexByName = new Map<string, number>();
  for (let c = 1; c <= headerRow.cellCount; c++) {
    const name = cellText(headerRow.getCell(c).value).trim().toLowerCase();
    if (name) headerIndexByName.set(name, c);
  }
  const REQUIRED_HEADERS = ["ten_san_pham", "size", "gia_thue_ngay", "tien_coc"] as const;
  const missingHeaders = REQUIRED_HEADERS.filter((h) => !headerIndexByName.has(h));
  if (missingHeaders.length > 0) {
    return {
      rows: [],
      errors: [{
        row: 1,
        message: `Thiếu cột bắt buộc: ${missingHeaders.join(", ")}. Header mẫu: ${GARMENT_IMPORT_HEADERS.join(", ")}.`,
      }],
    };
  }
  const cellByHeader = (excelRow: ExcelJS.Row, header: string): string => {
    const index = headerIndexByName.get(header);
    return index === undefined ? "" : cellText(excelRow.getCell(index).value).trim();
  };

  const rows: GarmentImportRow[] = [];
  let dataRowCount = 0;
  for (let r = 2; r <= sheet.rowCount; r++) {
    const excelRow = sheet.getRow(r);
    const values = GARMENT_IMPORT_HEADERS.map((header) => cellByHeader(excelRow, header));
    if (values.every((v) => v === "")) continue;
    dataRowCount += 1;
    if (dataRowCount > MAX_IMPORT_ROWS) {
      errors.push({ row: r, message: `File vượt quá ${MAX_IMPORT_ROWS} dòng dữ liệu.` });
      break;
    }

    const [
      code, name, categoryName, color, materialRaw, description, occasionRaw, sizeLabel,
      dailyRaw, depositRaw, qtyRaw, purchaseRaw, assetNote, imageUrlRaw,
      careRaw, usageRaw,
    ] = values;
    const isActiveRaw = cellByHeader(excelRow, "is_active");
    const rowErrors: string[] = [];

    if (!name) rowErrors.push("Thiếu tên sản phẩm.");
    if (!sizeLabel) rowErrors.push("Thiếu size.");

    const dailyPrice = parseLocalizedNumber(dailyRaw);
    if (dailyRaw && (dailyPrice === null || dailyPrice < 0)) rowErrors.push("Giá thuê/ngày không hợp lệ.");
    if (!dailyRaw) rowErrors.push("Thiếu giá thuê/ngày.");
    const depositAmount = parseLocalizedNumber(depositRaw);
    if (depositRaw && (depositAmount === null || depositAmount < 0)) rowErrors.push("Tiền cọc không hợp lệ.");
    if (!depositRaw) rowErrors.push("Thiếu tiền cọc.");

    let assetQuantity = 1;
    if (qtyRaw) {
      const qty = parseLocalizedNumber(qtyRaw);
      if (qty === null || !Number.isInteger(qty) || qty < 0 || qty > 100) {
        rowErrors.push("Số lượng asset phải là số nguyên 0–100.");
      } else {
        assetQuantity = qty;
      }
    }

    let purchaseCost: number | null = null;
    if (purchaseRaw) {
      const parsedPurchase = parseLocalizedNumber(purchaseRaw);
      if (parsedPurchase === null || parsedPurchase < 0) rowErrors.push("Giá vốn không hợp lệ.");
      else purchaseCost = parsedPurchase;
    }

    const imageUrls = splitList(imageUrlRaw);
    if (imageUrls.some((url) => !/^https?:\/\//i.test(url))) {
      rowErrors.push("image_url phải bắt đầu bằng http:// hoặc https:// (nhiều ảnh cách nhau bằng dấu ;).");
    }

    const measurements = Object.fromEntries(
      MEASUREMENT_HEADERS.map(({ header, label, key }) => [
        key,
        parseOptionalMeasurement(cellByHeader(excelRow, header), label, rowErrors),
      ]),
    ) as Record<(typeof MEASUREMENT_HEADERS)[number]["key"], number | null>;
    const isActive = parseIsActive(isActiveRaw, rowErrors);

    if (rowErrors.length > 0) {
      for (const message of rowErrors) errors.push({ row: r, message });
      continue;
    }

    rows.push({
      row: r,
      code,
      name,
      categoryName: categoryName || null,
      color: color || null,
      material: splitList(materialRaw),
      description: description || null,
      occasion: splitList(occasionRaw),
      careInstructions: splitList(careRaw),
      usageConditions: splitList(usageRaw),
      isActive,
      imageUrls,
      sizeLabel,
      dailyPrice: dailyPrice ?? 0,
      depositAmount: depositAmount ?? 0,
      assetQuantity,
      purchaseCost,
      assetNote: assetNote || null,
      shoulderCm: measurements.shoulderCm,
      bustCm: measurements.bustCm,
      waistCm: measurements.waistCm,
      hipCm: measurements.hipCm,
      lengthCm: measurements.lengthCm,
      sleeveLengthCm: measurements.sleeveLengthCm,
    });
  }

  // Kiểm tra nhất quán thông tin sản phẩm + trùng size trong cùng một sản phẩm.
  const groups = groupGarmentImportRows(rows);
  const groupByKey = new Map(groups.map((g) => [g.key, g]));
  for (const row of rows) {
    const key = row.code
      ? `code:${row.code.toLowerCase()}`
      : `name:${row.name.toLowerCase()}|${(row.categoryName ?? "").toLowerCase()}`;
    const group = groupByKey.get(key);
    if (!group) continue;
    if (productSignature(row) !== productSignature(group.sizes[0])) {
      errors.push({ row: row.row, message: "Thông tin sản phẩm (tên/danh mục/màu/chất liệu/mô tả/dịp/ảnh) không nhất quán với các dòng trước của cùng sản phẩm." });
    }
  }
  for (const group of groups) {
    const seen = new Set<string>();
    for (const row of group.sizes) {
      const key = row.sizeLabel.toLowerCase();
      if (seen.has(key)) {
        errors.push({ row: row.row, message: `Size "${row.sizeLabel}" bị trùng trong cùng một sản phẩm.` });
      }
      seen.add(key);
    }
  }

  errors.sort((a, b) => a.row - b.row);
  return { rows, errors };
}

function assetCodePrefix(code: string, name: string): string {
  const base = (code || name || "SP")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return (base || "SP").slice(0, 16);
}

function sizeCodePart(sizeLabel: string): string {
  const part = sizeLabel.toUpperCase().replace(/[^A-Z0-9]+/g, "").slice(0, 4);
  return part || "FS";
}

@Injectable()
export class GarmentsImportService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly redisService?: RedisService,
  ) {}

  async importGarments(buffer: Buffer) {
    if (!buffer || buffer.length < 4 || buffer[0] !== 0x50 || buffer[1] !== 0x4b) {
      throw new BadRequestException("File không đúng định dạng .xlsx.");
    }

    let parsed: ParsedGarmentImport;
    try {
      parsed = await parseGarmentImportWorkbook(buffer);
    } catch {
      throw new BadRequestException("Không đọc được file Excel. Kiểm tra lại file .xlsx đúng mẫu.");
    }

    const errors: GarmentImportError[] = [...parsed.errors];
    const groups = groupGarmentImportRows(parsed.rows);

    if (parsed.rows.length === 0 && errors.length === 0) {
      errors.push({ row: 2, message: "File không có dòng sản phẩm nào." });
    }

    // Tên sản phẩm trùng nhau giữa các nhóm (mã khác nhau) → lỗi ở nhóm sau.
    const seenNames = new Map<string, GarmentImportGroup>();
    for (const group of groups) {
      const nameKey = group.name.toLowerCase();
      if (seenNames.has(nameKey) && seenNames.get(nameKey)?.key !== group.key) {
        errors.push({ row: group.firstRow, message: `Tên sản phẩm "${group.name}" trùng với sản phẩm khác trong file.` });
      } else {
        seenNames.set(nameKey, group);
      }
    }

    // Sản phẩm đã tồn tại trong kho → không nhập trùng.
    const existingGarments = await this.prisma.garment.findMany({
      where: { deletedAt: null },
      select: { name: true },
    });
    const existingNames = new Set(existingGarments.map((g) => g.name.trim().toLowerCase()));
    for (const group of groups) {
      if (existingNames.has(group.name.trim().toLowerCase())) {
        errors.push({ row: group.firstRow, message: `Sản phẩm "${group.name}" đã tồn tại trong kho.` });
      }
    }

    errors.sort((a, b) => a.row - b.row);
    if (errors.length > 0) {
      return ok({
        importedGarments: 0,
        importedSizes: 0,
        importedAssets: 0,
        categoriesCreated: 0,
        garments: [] as string[],
        errors,
      });
    }

    const prefixes = [...new Set(groups.map((g) => assetCodePrefix(g.code, g.name)))];
    const existingCodes = new Set(
      (
        await this.prisma.garmentAsset.findMany({
          where: { OR: prefixes.map((p) => ({ assetCode: { startsWith: p } })) },
          select: { assetCode: true },
        })
      ).map((a) => a.assetCode),
    );
    const codeCounters = new Map<string, number>();
    const nextAssetCode = (prefix: string, sizeLabel: string): string => {
      const counterKey = `${prefix}|${sizeCodePart(sizeLabel)}`;
      let seq = (codeCounters.get(counterKey) ?? 0) + 1;
      let candidate = `${prefix}-${sizeCodePart(sizeLabel)}-${String(seq).padStart(3, "0")}`;
      while (existingCodes.has(candidate)) {
        seq += 1;
        candidate = `${prefix}-${sizeCodePart(sizeLabel)}-${String(seq).padStart(3, "0")}`;
      }
      codeCounters.set(counterKey, seq);
      existingCodes.add(candidate);
      return candidate;
    };

    let importedSizes = 0;
    let importedAssets = 0;
    let categoriesCreated = 0;
    const garmentNames: string[] = [];

    await this.prisma.$transaction(async (tx) => {
      const categoryByName = new Map<string, string | null>();
      const existingCategories = await tx.garmentCategory.findMany({
        select: { id: true, name: true },
      });
      for (const c of existingCategories) categoryByName.set(c.name.trim().toLowerCase(), c.id);

      for (const group of groups) {
        let categoryId: string | null = null;
        if (group.categoryName) {
          const key = group.categoryName.trim().toLowerCase();
          categoryId = categoryByName.get(key) ?? null;
          if (!categoryId) {
            const created = await tx.garmentCategory.create({
              data: { name: group.categoryName.trim() },
              select: { id: true },
            });
            categoryId = created.id;
            categoryByName.set(key, created.id);
            categoriesCreated += 1;
          }
        }

        const garment = await tx.garment.create({
          data: {
            name: group.name,
            categoryId,
            description: group.description,
            color: group.color,
            material: group.material,
            occasion: group.occasion,
            careInstructions: group.careInstructions,
            usageConditions: group.usageConditions,
            isActive: group.isActive,
            garment_sizes: {
              create: group.sizes.map((s) => ({
                size_label: s.sizeLabel,
                daily_price: s.dailyPrice,
                deposit_amount: s.depositAmount,
                shoulder_cm: s.shoulderCm ?? undefined,
                bust_cm: s.bustCm ?? undefined,
                waist_cm: s.waistCm ?? undefined,
                hip_cm: s.hipCm ?? undefined,
                length_cm: s.lengthCm ?? undefined,
                sleeve_length_cm: s.sleeveLengthCm ?? undefined,
                is_active: true,
              })),
            },
            ...(group.imageUrls.length > 0
              ? {
                  images: {
                    create: group.imageUrls.map((imageUrl, index) => ({
                      imageUrl,
                      sortOrder: index,
                    })),
                  },
                }
              : {}),
          },
          include: { garment_sizes: true },
        });
        garmentNames.push(group.name);
        importedSizes += group.sizes.length;

        const sizeIdByLabel = new Map(
          (garment.garment_sizes ?? []).map((s) => [(s.size_label ?? "").trim().toLowerCase(), s.id]),
        );
        const prefix = assetCodePrefix(group.code, group.name);
        const assetRows: Prisma.GarmentAssetCreateManyInput[] = [];
        for (const sizeRow of group.sizes) {
          const garmentSizeId = sizeIdByLabel.get(sizeRow.sizeLabel.trim().toLowerCase());
          if (!garmentSizeId) continue;
          for (let i = 0; i < sizeRow.assetQuantity; i++) {
            assetRows.push({
              garmentId: garment.id,
              garment_size_id: garmentSizeId,
              assetCode: nextAssetCode(prefix, sizeRow.sizeLabel),
              status: AssetStatus.available,
              purchaseCost: sizeRow.purchaseCost ?? undefined,
              conditionNote: sizeRow.assetNote,
            });
          }
        }
        if (assetRows.length > 0) {
          await tx.garmentAsset.createMany({ data: assetRows });
          importedAssets += assetRows.length;
        }
      }
    });

    await this.redisService?.delPattern("garments:*").catch(() => undefined);

    return ok({
      importedGarments: groups.length,
      importedSizes,
      importedAssets,
      categoriesCreated,
      garments: garmentNames,
      errors: [] as GarmentImportError[],
    });
  }
}
