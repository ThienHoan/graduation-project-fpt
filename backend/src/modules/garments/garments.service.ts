import {
  BadRequestException,
  Injectable,
  ConflictException,
  NotFoundException,
} from "@nestjs/common";
import { AssetStatus, Prisma } from "@prisma/client";
import { createClient } from "@supabase/supabase-js";
import { ok } from "../../common/api-response";
import { PrismaService } from "../../prisma/prisma.service";
import { assertAssetScheduleAvailable } from "../bookings/booking-reservations";
import type { CreateGarmentDto } from "./dto/create-garment.dto";
import type { UpdateGarmentDto } from "./dto/update-garment.dto";
import type { AddGarmentImageDto } from "./dto/add-image.dto";
import type { CreateGarmentAccessoryDto } from "./dto/create-garment-accessory.dto";
import type { UpdateGarmentAccessoryDto } from "./dto/update-garment-accessory.dto";
import { normalizeStringArray, type GarmentMeasurementsDto } from "./dto/garment-details.dto";
import { RedisService } from "../redis/redis.service";
import {
  GarmentsExportService,
  type GarmentAssetExportItem,
  type GarmentCatalogExportItem,
} from "./garments-export.service";

type GarmentWithCategory = {
  id: string;
  name: string;
  description: string | null;
  color: string | null;
  material: string[];
  occasion: string[];
  careInstructions: string[];
  usageConditions: string[];
  isActive: boolean;
  category?: { name: string } | null;
  garment_sizes?: Array<any>;
};

type GarmentWithImages = GarmentWithCategory & {
  images?: Array<{ id: string; imageUrl: string; altText: string | null; sortOrder: number }>;
};

@Injectable()
export class GarmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redisService?: RedisService,
    private readonly garmentsExportService?: GarmentsExportService,
  ) { }

  async findAll(includeDeleted = false) {
    const where: Prisma.GarmentWhereInput = includeDeleted
      ? {}
      : { isActive: true, deletedAt: null };

    const garments = await this.prisma.garment.findMany({
      where,
      include: {
        category: true,
        garment_sizes: { where: { is_active: true }, orderBy: { size_label: "asc" } },
        images: { orderBy: { sortOrder: "asc" } },
      },
      orderBy: { createdAt: "desc" },
    });
    return ok(garments.map((g) => ({
      id: g.id,
      name: g.name,
      categoryName: g.category?.name ?? null,
      sizeId: g.garment_sizes[0]?.id ?? null,
      sizeLabel: g.garment_sizes[0]?.size_label ?? null,
      color: g.color ?? null,
      dailyPrice: Number(g.garment_sizes[0]?.daily_price ?? 0),
      depositAmount: Number(g.garment_sizes[0]?.deposit_amount ?? 0),
      sizes: g.garment_sizes.map((s) => ({
        id: s.id,
        sizeLabel: s.size_label ?? null,
        dailyPrice: Number(s.daily_price ?? 0),
        depositAmount: Number(s.deposit_amount ?? 0),
        measurements: this.toSizeMeasurements(s),
        isActive: s.is_active ?? true,
      })),
      isActive: g.isActive,
      deletedAt: g.deletedAt ? g.deletedAt.toISOString() : null,
      images: g.images.map((img) => ({
        id: img.id,
        imageUrl: img.imageUrl,
        altText: img.altText,
        sortOrder: img.sortOrder,
      })),
    })));
  }

  async findOne(id: string) {
    const garment = await this.prisma.garment.findFirst({
      where: { id },
      include: {
        category: true,
        garment_sizes: { where: { is_active: true }, orderBy: { size_label: "asc" } },
        images: { orderBy: { sortOrder: "asc" } },
      },
    });
    if (!garment) throw new NotFoundException("Garment not found.");
    return ok(this.serialize(garment));
  }

  // ── Manager / Owner: Create ────────────────────────────────────────────────

  private buildSizeRowsForCreate(dto: CreateGarmentDto) {
    if (dto.sizes && dto.sizes.length > 0) {
      const seen = new Set<string>();
      return dto.sizes.map((s) => {
        const label = s.sizeLabel?.trim();
        if (!label) {
          throw new BadRequestException("Tên size không được để trống.");
        }
        const key = label.toLowerCase();
        if (seen.has(key)) {
          throw new BadRequestException(`Size "${label}" bị trùng lặp trong cùng một trang phục.`);
        }
        seen.add(key);
        return {
          size_label: label,
          daily_price: s.dailyPrice ?? 0,
          deposit_amount: s.depositAmount ?? 0,
          ...this.toSizeMeasurementColumns(s.measurements),
          is_active: s.isActive ?? true,
        };
      });
    }

    if (dto.dailyPrice === undefined || dto.depositAmount === undefined) {
      throw new BadRequestException("Vui lòng cung cấp ít nhất một size với giá thuê và tiền cọc.");
    }

    return [{
      size_label: dto.sizeLabel?.trim() || null,
      daily_price: dto.dailyPrice,
      deposit_amount: dto.depositAmount,
      ...this.toSizeMeasurementColumns(dto.measurements),
      is_active: true,
    }];
  }

  async create(dto: CreateGarmentDto) {
    if (dto.categoryId) {
      const category = await this.prisma.garmentCategory.findUnique({
        where: { id: dto.categoryId },
      });
      if (!category) throw new NotFoundException("Category not found.");
    }

    const sizeRows = this.buildSizeRowsForCreate(dto);

    const garment = await this.prisma.garment.create({
      data: {
        name: dto.name,
        categoryId: dto.categoryId ?? null,
        description: dto.description ?? null,
        color: dto.color ?? null,
        material: normalizeStringArray(dto.material),
        occasion: normalizeStringArray(dto.occasion),
        careInstructions: normalizeStringArray(dto.careInstructions),
        usageConditions: normalizeStringArray(dto.usageConditions),
        garment_sizes: {
          create: sizeRows,
        },
        isActive: dto.isActive ?? true,
      },
      include: {
        category: true,
        images: { orderBy: { sortOrder: "asc" } },
        garment_sizes: { where: { is_active: true }, orderBy: { size_label: "asc" } },
      },
    });

    await this.redisService?.delPattern("garments:*");
    return ok(this.serialize(garment));
  }

  // ── Manager / Owner: Update ────────────────────────────────────────────────

  async update(id: string, dto: UpdateGarmentDto) {
    const garment = await this.prisma.garment.findUnique({ where: { id } });
    if (!garment) throw new NotFoundException("Garment not found.");

    if (dto.categoryId !== undefined && dto.categoryId) {
      const category = await this.prisma.garmentCategory.findUnique({
        where: { id: dto.categoryId },
      });
      if (!category) throw new NotFoundException("Category not found.");
    }

    const scalarData: Prisma.GarmentUpdateInput = {
      ...(dto.name !== undefined ? { name: dto.name } : {}),
      ...(dto.categoryId !== undefined
        ? dto.categoryId
          ? { category: { connect: { id: dto.categoryId } } }
          : { category: { disconnect: true } }
        : {}),
      ...(dto.description !== undefined ? { description: dto.description } : {}),
      ...(dto.color !== undefined ? { color: dto.color } : {}),
      ...(dto.material !== undefined ? { material: normalizeStringArray(dto.material) } : {}),
      ...(dto.occasion !== undefined ? { occasion: normalizeStringArray(dto.occasion) } : {}),
      ...(dto.careInstructions !== undefined ? { careInstructions: normalizeStringArray(dto.careInstructions) } : {}),
      ...(dto.usageConditions !== undefined ? { usageConditions: normalizeStringArray(dto.usageConditions) } : {}),
      ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
    };

    if (dto.sizes !== undefined) {
      if (dto.sizes.length === 0) {
        throw new BadRequestException("Trang phục phải có ít nhất một size.");
      }

      const seen = new Set<string>();
      for (const s of dto.sizes) {
        const label = s.sizeLabel?.trim();
        if (!label) {
          throw new BadRequestException("Tên size không được để trống.");
        }
        const key = label.toLowerCase();
        if (seen.has(key)) {
          throw new BadRequestException(`Size "${label}" bị trùng lặp trong cùng một trang phục.`);
        }
        seen.add(key);
      }

      const updated = await this.prisma.$transaction(async (tx) => {
        await tx.garment.update({
          where: { id },
          data: scalarData,
        });

        const existingSizes = await tx.garment_sizes.findMany({
          where: { garment_id: id },
        });
        const keptIds = new Set<string>();

        for (const s of dto.sizes!) {
          const label = s.sizeLabel.trim();
          const matched =
            (s.id ? existingSizes.find((e) => e.id === s.id) : undefined) ??
            existingSizes.find(
              (e) =>
                !keptIds.has(e.id) &&
                (e.size_label ?? "").trim().toLowerCase() === label.toLowerCase(),
            );

          if (matched) {
            keptIds.add(matched.id);
            await tx.garment_sizes.update({
              where: { id: matched.id },
              data: {
                size_label: label,
                daily_price: s.dailyPrice,
                deposit_amount: s.depositAmount,
                ...this.toSizeMeasurementColumns(s.measurements),
                is_active: s.isActive ?? true,
              },
            });
          } else {
            const created = await tx.garment_sizes.create({
              data: {
                garment_id: id,
                size_label: label,
                daily_price: s.dailyPrice,
                deposit_amount: s.depositAmount,
                ...this.toSizeMeasurementColumns(s.measurements),
                is_active: s.isActive ?? true,
              },
            });
            keptIds.add(created.id);
          }
        }

        const removedActive = existingSizes.filter(
          (e) => e.is_active && !keptIds.has(e.id),
        );
        for (const rem of removedActive) {
          const assetCount = await tx.garmentAsset.count({
            where: { garment_size_id: rem.id },
          });
          if (assetCount > 0) {
            throw new BadRequestException(
              `Không thể xoá size "${rem.size_label ?? ""}" vì đang có ${assetCount} tài sản vật lý gắn với size này.`,
            );
          }
          await tx.garment_sizes.update({
            where: { id: rem.id },
            data: { is_active: false },
          });
        }

        return tx.garment.findUniqueOrThrow({
          where: { id },
          include: {
            category: true,
            images: { orderBy: { sortOrder: "asc" } },
            garment_sizes: { where: { is_active: true }, orderBy: { size_label: "asc" } },
          },
        });
      });

      await this.redisService?.delPattern("garments:*");
      return ok(this.serialize(updated));
    }

    const updated = await this.prisma.garment.update({
      where: { id },
      data: {
        ...scalarData,
        garment_sizes: {
          updateMany: {
            where: { is_active: true },
            data: {
              ...(dto.sizeLabel !== undefined ? { size_label: dto.sizeLabel || null } : {}),
              ...(dto.dailyPrice !== undefined ? { daily_price: dto.dailyPrice } : {}),
              ...(dto.depositAmount !== undefined ? { deposit_amount: dto.depositAmount } : {}),
              ...this.toSizeMeasurementColumns(dto.measurements),
            },
          },
        },
      },
      include: {
        category: true,
        images: { orderBy: { sortOrder: "asc" } },
        garment_sizes: { where: { is_active: true }, orderBy: { size_label: "asc" } },
      },
    });

    await this.redisService?.delPattern("garments:*");
    return ok(this.serialize(updated));
  }

  // ── Manager / Owner: Delete ────────────────────────────────────────────────

  private async deleteFromSupabase(imageUrls: string[]) {
    const supabaseUrl = process.env.SUPABASE_URL?.replace(/\/$/, "");
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const bucket = process.env.SUPABASE_ASSETS_BUCKET?.trim() || "products";

    if (!supabaseUrl || !serviceRoleKey || !imageUrls.length) return;

    const supabase = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false },
    });

    const pathsToRemove: string[] = [];
    const prefix = `/storage/v1/object/public/${bucket}/`;

    for (const url of imageUrls) {
      if (!url.startsWith(supabaseUrl)) continue;
      const matchIndex = url.indexOf(prefix);
      if (matchIndex !== -1) {
        const objectPath = url.substring(matchIndex + prefix.length);
        if (objectPath) pathsToRemove.push(objectPath);
      }
    }

    if (pathsToRemove.length > 0) {
      const { error } = await supabase.storage.from(bucket).remove(pathsToRemove);
      if (error) {
        console.error("[GarmentsService] Failed to delete from Supabase:", error);
      }
    }
  }

  async remove(id: string) {
    const garment = await this.prisma.garment.findFirst({
      where: { id, deletedAt: null },
    });
    if (!garment) throw new NotFoundException("Garment not found.");

    await this.prisma.garment.update({
      where: { id },
      data: { deletedAt: new Date() },
    });
    await this.redisService?.delPattern("garments:*");
    return ok({ id, deleted: true });
  }

  async restore(id: string) {
    const garment = await this.prisma.garment.findFirst({
      where: { id },
    });
    if (!garment) throw new NotFoundException("Garment not found.");

    await this.prisma.garment.update({
      where: { id },
      data: { deletedAt: null, isActive: true },
    });
    await this.redisService?.delPattern("garments:*");
    return ok({ id, restored: true });
  }

  // ── Manager / Owner: Add image ─────────────────────────────────────────────

  async addImage(garmentId: string, dto: AddGarmentImageDto) {
    const garment = await this.prisma.garment.findUnique({
      where: { id: garmentId },
    });
    if (!garment) throw new NotFoundException("Garment not found.");

    const nextSortOrder = await this.prisma.garmentImage.aggregate({
      where: { garmentId },
      _max: { sortOrder: true },
    });
    const sortOrder = dto.sortOrder !== undefined
      ? Number(dto.sortOrder)
      : (nextSortOrder._max.sortOrder ?? -1) + 1;

    const image = await this.prisma.garmentImage.create({
      data: {
        garmentId,
        imageUrl: dto.imageUrl,
        altText: dto.altText ?? null,
        sortOrder,
      },
    });

    return ok({
      id: image.id,
      garmentId: image.garmentId,
      imageUrl: image.imageUrl,
      altText: image.altText,
      sortOrder: image.sortOrder,
    });
  }

  async removeImage(garmentId: string, imageId: string) {
    const image = await this.prisma.garmentImage.findFirst({
      where: { id: imageId, garmentId },
    });
    if (!image) throw new NotFoundException("Garment image not found.");

    await this.prisma.garmentImage.delete({ where: { id: imageId } });

    await this.deleteFromSupabase([image.imageUrl]);

    return ok({ id: imageId, deleted: true });
  }

  // ── Available assets for booking ───────────────────────────────────────────

  async findAvailableAssets(garmentId: string, garmentSizeId?: string, bookingId?: string) {
    const garment = await this.prisma.garment.findFirst({
      where: { id: garmentId, isActive: true, deletedAt: null },
    });
    if (!garment) throw new NotFoundException("Garment not found.");

    if (garmentSizeId) {
      const size = await this.prisma.garment_sizes.findFirst({
        where: { id: garmentSizeId, garment_id: garmentId, is_active: true },
      });
      if (!size) throw new NotFoundException("Garment size not found.");
    }

    const booking = bookingId ? await this.prisma.booking.findUnique({ where: { id: bookingId } }) : null;
    if (bookingId && !booking) throw new NotFoundException("Booking not found.");
    const assets = await this.prisma.garmentAsset.findMany({
      where: {
        garmentId,
        status: booking ? { in: [AssetStatus.available, AssetStatus.reserved, AssetStatus.rented] } : AssetStatus.available,
        ...(garmentSizeId ? { garment_size_id: garmentSizeId } : {}),
      },
      orderBy: { assetCode: "asc" },
    });
    const available = [];
    for (const asset of assets) {
      if (booking) {
        try {
          await assertAssetScheduleAvailable(this.prisma, {
            assetId: asset.id, bookingId: booking.id, garmentId, garmentSizeId,
            startDay: booking.rentalStartDate, endDay: booking.rentalEndDate,
          });
        } catch (error) {
          if (error instanceof ConflictException || error instanceof BadRequestException) continue;
          throw error;
        }
      }
      available.push({ id: asset.id, assetCode: asset.assetCode, status: asset.status, conditionNote: asset.conditionNote });
    }
    return ok(available);
  }

  async findAllGrouped(search?: string, category?: string) {
    const cacheKey = `garments:grouped:${search?.trim().toLowerCase() || "all"}:${category || "all"}`;
    const cached = await this.redisService?.get(cacheKey);
    if (cached) {
      return cached as any;
    }

    // occasion là TEXT[] → Prisma không hỗ trợ ILIKE trên phần tử mảng,
    // nên lấy id khớp dịp bằng raw query rồi đưa vào OR cùng name/description/color.
    const keyword = search?.trim();
    let occasionIds: string[] = [];
    if (keyword) {
      const rows = await this.prisma.$queryRaw<Array<{ id: string }>>(
        Prisma.sql`
          SELECT g.id AS id
          FROM public.garments g
          WHERE g.is_active = true AND g.deleted_at IS NULL
            AND EXISTS (
              SELECT 1
              FROM unnest(g.occasion) AS occ
              WHERE occ ILIKE ${"%" + keyword + "%"}
            )
        `,
      );
      occasionIds = rows.map((r) => r.id);
    }

    const garments = await this.prisma.garment.findMany({
      where: {
        isActive: true,
        deletedAt: null,
        ...(search
          ? {
              OR: [
                { name: { contains: search, mode: "insensitive" } },
                { description: { contains: search, mode: "insensitive" } },
                { color: { contains: search, mode: "insensitive" } },
                { category: { name: { contains: search, mode: "insensitive" } } },
                ...(occasionIds.length > 0 ? [{ id: { in: occasionIds } }] : []),
              ],
            }
          : {}),
        ...(category ? { category: { name: { equals: category, mode: "insensitive" } } } : {}),
      },
      include: {
        category: true,
        images: { orderBy: { sortOrder: "asc" } },
        garment_sizes: { where: { is_active: true }, orderBy: { size_label: "asc" } },
        garment_accessories: { include: { accessories: true } },
      },
      orderBy: { name: "asc" },
    });

    // Mỗi Garment là 1 sản phẩm độc lập, sở hữu danh sách garment_sizes của chính nó.
    // Không gom nhóm theo tên để tránh đổi tên bị tách/gộp nhầm sản phẩm.
    const items = garments
      .filter((g) => g.garment_sizes.length > 0)
      .map((g) => {
        const accessories = (g.garment_accessories ?? [])
          .filter((link) => link.accessories)
          .map((link) => ({
            accessoryId: link.accessories.id,
            code: link.accessories.code,
            name: link.accessories.name,
            imageUrl: link.accessories.image_url ?? null,
            quantity: link.quantity ?? 1,
            isIncluded: link.is_included ?? true,
            extraPrice: Number(link.extra_price ?? 0),
          }))
          .sort((a, b) => a.name.localeCompare(b.name, "vi"));

        const sizes = g.garment_sizes
          .map((s) => ({
            garmentSizeId: s.id,
            garmentId: g.id,
            sizeLabel: s.size_label,
            dailyPrice: Number(s.daily_price ?? 0),
            depositAmount: Number(s.deposit_amount ?? 0),
            measurements: this.toSizeMeasurements(s),
            accessories,
          }))
          .sort((a, b) => (a.sizeLabel ?? "").localeCompare(b.sizeLabel ?? ""));

        return {
          name: g.name.trim(),
          slug: g.id,
          garmentId: g.id,
          categoryName: g.category?.name ?? null,
          description: g.description,
          color: g.color ?? null,
          material: g.material ?? [],
          occasion: g.occasion ?? [],
          careInstructions: g.careInstructions ?? [],
          usageConditions: g.usageConditions ?? [],
          imageUrl: g.images[0]?.imageUrl ?? null,
          images: g.images.map((img) => ({
            id: img.id,
            imageUrl: img.imageUrl,
            altText: img.altText,
            sortOrder: img.sortOrder,
          })),
          sizes,
          accessories,
        };
      });

    const result = ok(items);
    await this.redisService?.set(cacheKey, result, 300); // 5 phút TTL
    return result;
  }

  // ── Garment accessories (phụ kiện đi kèm) ─────────────────────────────────

  /**
   * Số lượng gắn cho 1 mẫu không được vượt số tài sản khả dụng
   * (loại trừ retired/lost) của phụ kiện đó.
   */
  private async assertAccessoryQuantity(accessoryId: string, quantity: number) {
    const usable = await this.prisma.accessory_assets.count({
      where: {
        accessory_id: accessoryId,
        status: { notIn: [AssetStatus.retired, AssetStatus.lost] },
      },
    });
    if (quantity > usable) {
      throw new BadRequestException(
        `Số lượng (${quantity}) vượt quá số tài sản khả dụng của phụ kiện (hiện có ${usable} món). Hãy nhập kho thêm hoặc giảm số lượng.`,
      );
    }
  }

  private serializeGarmentAccessory(link: {
    id: string;
    quantity: number;
    is_included: boolean;
    extra_price: unknown;
    note: string | null;
    accessories: {
      id: string;
      code: string;
      name: string;
      category: string | null;
      color: string | null;
      image_url: string | null;
    };
  }) {
    return {
      id: link.id,
      quantity: link.quantity,
      isIncluded: link.is_included,
      extraPrice: Number(link.extra_price ?? 0),
      note: link.note,
      accessory: {
        id: link.accessories.id,
        code: link.accessories.code,
        name: link.accessories.name,
        category: link.accessories.category,
        color: link.accessories.color,
        imageUrl: link.accessories.image_url,
      },
    };
  }

  async findGarmentAccessories(garmentId: string) {
    const garment = await this.prisma.garment.findFirst({
      where: { id: garmentId, isActive: true },
    });
    if (!garment) throw new NotFoundException("Garment not found.");

    const links = await this.prisma.garment_accessories.findMany({
      where: { garment_id: garmentId },
      include: { accessories: true },
      orderBy: { created_at: "asc" },
    });
    return ok(links.map((l) => this.serializeGarmentAccessory(l)));
  }

  async addGarmentAccessory(garmentId: string, dto: CreateGarmentAccessoryDto) {
    const garment = await this.prisma.garment.findFirst({
      where: { id: garmentId, isActive: true },
    });
    if (!garment) throw new NotFoundException("Garment not found.");

    const accessory = await this.prisma.accessories.findUnique({
      where: { id: dto.accessoryId },
    });
    if (!accessory || !accessory.is_active) {
      throw new NotFoundException("Phụ kiện không tồn tại hoặc đã ngừng sử dụng.");
    }

    const dup = await this.prisma.garment_accessories.findUnique({
      where: { garment_id_accessory_id: { garment_id: garmentId, accessory_id: dto.accessoryId } },
    });
    if (dup) {
      throw new BadRequestException("Phụ kiện này đã được gắn cho trang phục. Hãy sửa thay vì thêm mới.");
    }

    try {
      await this.assertAccessoryQuantity(dto.accessoryId, dto.quantity ?? 1);
      const link = await this.prisma.garment_accessories.create({
        data: {
          garment_id: garmentId,
          accessory_id: dto.accessoryId,
          quantity: dto.quantity ?? 1,
          is_included: dto.isIncluded ?? true,
          extra_price: dto.extraPrice ?? 0,
          note: dto.note?.trim() || null,
        },
        include: { accessories: true },
      });
      return ok(this.serializeGarmentAccessory(link));
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        throw new BadRequestException("Phụ kiện này đã được gắn cho trang phục.");
      }
      throw error;
    }
  }

  async updateGarmentAccessory(
    garmentId: string,
    accessoryId: string,
    dto: UpdateGarmentAccessoryDto,
  ) {
    const link = await this.prisma.garment_accessories.findUnique({
      where: { garment_id_accessory_id: { garment_id: garmentId, accessory_id: accessoryId } },
      include: { accessories: true },
    });
    if (!link) throw new NotFoundException("Chưa gắn phụ kiện này cho trang phục.");

    if (dto.quantity !== undefined) {
      await this.assertAccessoryQuantity(accessoryId, dto.quantity);
    }

    const updated = await this.prisma.garment_accessories.update({
      where: { id: link.id },
      data: {
        ...(dto.quantity !== undefined ? { quantity: dto.quantity } : {}),
        ...(dto.isIncluded !== undefined ? { is_included: dto.isIncluded } : {}),
        ...(dto.extraPrice !== undefined ? { extra_price: dto.extraPrice } : {}),
        ...(dto.note !== undefined ? { note: dto.note?.trim() || null } : {}),
      },
      include: { accessories: true },
    });
    return ok(this.serializeGarmentAccessory(updated));
  }

  async removeGarmentAccessory(garmentId: string, accessoryId: string) {
    const link = await this.prisma.garment_accessories.findUnique({
      where: { garment_id_accessory_id: { garment_id: garmentId, accessory_id: accessoryId } },
    });
    if (!link) throw new NotFoundException("Chưa gắn phụ kiện này cho trang phục.");

    await this.prisma.garment_accessories.delete({ where: { id: link.id } });
    return ok({ garmentId, accessoryId, removed: true });
  }

  // ── Category CRUD ──────────────────────────────────────────────────────────

  // ── Sizes of one garment (for asset creation) ────────────────────────────

  async findSizesByGarment(garmentId: string) {
    const garment = await this.prisma.garment.findFirst({
      where: { id: garmentId, isActive: true },
    });
    if (!garment) throw new NotFoundException("Garment not found.");

    const sizes = await this.prisma.garment_sizes.findMany({
      where: { garment_id: garmentId, is_active: true },
      orderBy: { size_label: "asc" },
    });
    return ok(
      sizes.map((s) => ({
        id: s.id,
        sizeLabel: s.size_label,
      })),
    );
  }

  async findAllSizes() {    const sizes = await this.prisma.garment_sizes.findMany({
      select: { size_label: true },
      distinct: ["size_label"],
      where: { size_label: { not: null, notIn: [""] } },
      orderBy: { size_label: "asc" },
    });
    return ok(sizes.map((s) => s.size_label).filter(Boolean));
  }

  async createSize(sizeLabel: string) {
    const label = sizeLabel?.trim();
    if (!label) throw new BadRequestException("sizeLabel is required.");
    return ok({ sizeLabel: label });
  }

  async findAllCategories() {
    const cacheKey = "garments:categories";
    const cached = await this.redisService?.get(cacheKey);
    if (cached) return cached as any;

    const categories = await this.prisma.garmentCategory.findMany({
      where: { isActive: true },
      orderBy: { name: "asc" },
    });
    const result = ok(
      categories.map((c) => ({
        id: c.id,
        name: c.name,
        description: c.description,
        isActive: c.isActive,
      })),
    );
    await this.redisService?.set(cacheKey, result, 600); // 10 phút TTL
    return result;
  }

  async createCategory(name: string, description?: string) {
    const existing = await this.prisma.garmentCategory.findUnique({
      where: { name },
    });
    if (existing) {
      throw new BadRequestException("Category with this name already exists.");
    }

    const category = await this.prisma.garmentCategory.create({
      data: { name, description: description ?? null },
    });
    return ok({
      id: category.id,
      name: category.name,
      description: category.description,
    });
  }

  // ── Shared measurement helpers ───────────────────────────────────────────

  private toSizeMeasurements(s: {
    shoulder_cm: unknown; bust_cm: unknown; waist_cm: unknown;
    hip_cm: unknown; length_cm: unknown; sleeve_length_cm: unknown;
  }) {
    const num = (v: unknown): number | null => {
      if (v === null || v === undefined) return null;
      const n = Number(v);
      return Number.isFinite(n) && n > 0 ? n : null;
    };
    const m = {
      shoulderCm: num(s.shoulder_cm),
      bustCm: num(s.bust_cm),
      waistCm: num(s.waist_cm),
      hipCm: num(s.hip_cm),
      lengthCm: num(s.length_cm),
      sleeveLengthCm: num(s.sleeve_length_cm),
    };
    return Object.values(m).some((v) => v !== null) ? m : null;
  }

  private toSizeMeasurementColumns(dto?: GarmentMeasurementsDto) {
    if (!dto) return {};
    const cols: Record<string, number | null> = {};
    if (dto.shoulderCm !== undefined) cols.shoulder_cm = dto.shoulderCm ?? null;
    if (dto.bustCm !== undefined) cols.bust_cm = dto.bustCm ?? null;
    if (dto.waistCm !== undefined) cols.waist_cm = dto.waistCm ?? null;
    if (dto.hipCm !== undefined) cols.hip_cm = dto.hipCm ?? null;
    if (dto.lengthCm !== undefined) cols.length_cm = dto.lengthCm ?? null;
    if (dto.sleeveLengthCm !== undefined) cols.sleeve_length_cm = dto.sleeveLengthCm ?? null;
    return cols;
  }

  // ── Similar Garments Recommendation ───────────────────────────────────────

  async findSimilarGarments(garmentId: string, limit = 6) {
    const target = await this.prisma.garment.findFirst({
      where: { id: garmentId, isActive: true, deletedAt: null },
      include: {
        category: true,
        garment_sizes: { where: { is_active: true } },
      },
    });
    if (!target) throw new NotFoundException("Garment not found.");

    const targetPrices = target.garment_sizes
      .map((s) => Number(s.daily_price ?? 0))
      .filter((p) => p > 0);
    const targetMinPrice = targetPrices.length > 0 ? Math.min(...targetPrices) : 0;
    const targetColor = target.color?.trim().toLowerCase() ?? "";
    const targetOccasions = (target.occasion ?? []).map((o) => o.trim().toLowerCase());

    const candidates = await this.prisma.garment.findMany({
      where: {
        id: { not: garmentId },
        isActive: true,
        deletedAt: null,
      },
      include: {
        category: true,
        images: { orderBy: { sortOrder: "asc" }, take: 1 },
        garment_sizes: { where: { is_active: true }, orderBy: { daily_price: "asc" } },
      },
    });

    const scored = candidates
      .filter((c) => c.garment_sizes.length > 0)
      .map((c) => {
        let score = 0;
        const reasons: string[] = [];

        // 1. Cùng danh mục: +40 điểm
        if (target.categoryId && c.categoryId === target.categoryId) {
          score += 40;
          if (c.category?.name) {
            reasons.push(`Cùng kiểu dáng ${c.category.name}`);
          }
        }

        // 2. Màu sắc: +25 điểm nếu khớp hoàn toàn, +15 nếu chứa nhau
        const candColor = c.color?.trim().toLowerCase() ?? "";
        if (targetColor && candColor) {
          if (candColor === targetColor) {
            score += 25;
            reasons.push(`Cùng tông màu ${c.color}`);
          } else if (candColor.includes(targetColor) || targetColor.includes(candColor)) {
            score += 15;
            reasons.push(`Tông màu tương tự (${c.color})`);
          }
        }

        // 3. Dịp sử dụng: +20 điểm nếu trùng ít nhất 1 dịp
        const candOccasions = (c.occasion ?? []).map((o) => o.trim().toLowerCase());
        const sharedOccasions = targetOccasions.filter((to) =>
          candOccasions.some((co) => co.includes(to) || to.includes(co)),
        );
        if (sharedOccasions.length > 0) {
          score += 20;
          reasons.push(`Phù hợp cho ${sharedOccasions.slice(0, 2).join(", ")}`);
        }

        // 4. Giá tiền: +15 điểm nếu chênh lệch <= 25%, +10 điểm nếu <= 50%
        const candPrices = c.garment_sizes
          .map((s) => Number(s.daily_price ?? 0))
          .filter((p) => p > 0);
        const candMinPrice = candPrices.length > 0 ? Math.min(...candPrices) : 0;

        if (targetMinPrice > 0 && candMinPrice > 0) {
          const diffRatio = Math.abs(candMinPrice - targetMinPrice) / targetMinPrice;
          if (diffRatio <= 0.25) {
            score += 15;
            reasons.push("Mức giá tương đương");
          } else if (diffRatio <= 0.5) {
            score += 10;
            reasons.push("Mức giá cận kề");
          } else if (diffRatio <= 1.0) {
            score += 5;
          }
        }

        return {
          garmentId: c.id,
          name: c.name,
          categoryName: c.category?.name ?? null,
          color: c.color ?? null,
          imageUrl: c.images[0]?.imageUrl ?? null,
          dailyPrice: candMinPrice,
          depositAmount: Number(c.garment_sizes[0]?.deposit_amount ?? 0),
          sizeId: c.garment_sizes[0]?.id ?? null,
          sizeLabel: c.garment_sizes[0]?.size_label ?? null,
          similarityScore: score,
          reasons: reasons.length > 0 ? reasons : ["Gợi ý phổ biến"],
        };
      })
      .filter((item) => item.similarityScore >= 15)
      .sort((a, b) => b.similarityScore - a.similarityScore)
      .slice(0, limit);

    return ok(scored);
  }

  // ── Inventory Excel Export / Import ─────────────────────────────────────────

  async generateImportTemplateExcel(): Promise<{ filename: string; buffer: Buffer }> {
    const exportService = this.garmentsExportService ?? new GarmentsExportService();
    const buffer = await exportService.generateImportTemplate();
    return { filename: "mau-import-trang-phuc.xlsx", buffer };
  }

  async exportAssetsExcel(actorName?: string): Promise<{ filename: string; buffer: Buffer }> {
    const [assets, garments] = await Promise.all([
      this.prisma.garmentAsset.findMany({
        include: {
          garment: {
            include: {
              category: {
                select: { name: true },
              },
            },
          },
          garment_sizes: {
            select: {
              size_label: true,
              daily_price: true,
              deposit_amount: true,
            },
          },
          _count: {
            select: { bookingItems: true },
          },
        },
        orderBy: { assetCode: "asc" },
      }),
      this.prisma.garment.findMany({
        where: { deletedAt: null },
        include: {
          category: { select: { name: true } },
          garment_sizes: {
            select: {
              size_label: true,
              daily_price: true,
              deposit_amount: true,
            },
            orderBy: { size_label: "asc" },
          },
          assets: {
            select: {
              id: true,
              status: true,
            },
          },
          _count: {
            select: {
              bookingItems: true,
              assets: true,
            },
          },
        },
        orderBy: { name: "asc" },
      }),
    ]);

    const items: GarmentAssetExportItem[] = assets.map((a) => ({
      id: a.id,
      assetCode: a.assetCode,
      garmentName: a.garment?.name ?? "Trang phục không xác định",
      categoryName: a.garment?.category?.name ?? null,
      sizeLabel: a.garment_sizes?.size_label ?? null,
      status: a.status,
      purchaseCost: a.purchaseCost ? Number(a.purchaseCost) : 0,
      dailyPrice: a.garment_sizes?.daily_price ? Number(a.garment_sizes.daily_price) : 0,
      depositAmount: a.garment_sizes?.deposit_amount ? Number(a.garment_sizes.deposit_amount) : 0,
      conditionNote: a.conditionNote,
      rentalCount: a._count?.bookingItems ?? 0,
      createdAt: a.createdAt,
      updatedAt: a.updatedAt,
    }));

    const catalogs: GarmentCatalogExportItem[] = garments.map((g) => {
      const sizes = g.garment_sizes ?? [];
      const sizeLabels = sizes.map((s) => s.size_label).filter(Boolean);
      const sizesSummary = sizeLabels.length > 0 ? sizeLabels.join(", ") : "-";

      const dailyPrices = sizes
        .map((s) => (s.daily_price ? Number(s.daily_price) : 0))
        .filter((p) => p > 0);
      const deposits = sizes
        .map((s) => (s.deposit_amount ? Number(s.deposit_amount) : 0))
        .filter((d) => d > 0);

      const dailyPriceMin = dailyPrices.length > 0 ? Math.min(...dailyPrices) : 0;
      const dailyPriceMax = dailyPrices.length > 0 ? Math.max(...dailyPrices) : 0;
      const depositAmountMin = deposits.length > 0 ? Math.min(...deposits) : 0;
      const depositAmountMax = deposits.length > 0 ? Math.max(...deposits) : 0;

      const assetsList = g.assets ?? [];
      const totalAssets = g._count?.assets ?? assetsList.length;
      const availableAssets = assetsList.filter(
        (a) => a.status === "available" || a.status === "cleaned",
      ).length;
      const rentedAssets = assetsList.filter((a) => a.status === "rented").length;
      const maintenanceAssets = assetsList.filter(
        (a) =>
          a.status === "laundry" ||
          a.status === "maintenance" ||
          a.status === "damaged" ||
          a.status === "inspection_pending",
      ).length;

      const materialStr =
        Array.isArray(g.material) && g.material.length > 0
          ? g.material.join(", ")
          : null;

      return {
        id: g.id,
        name: g.name,
        categoryName: g.category?.name ?? null,
        color: g.color ?? null,
        material: materialStr,
        sizesSummary,
        dailyPriceMin,
        dailyPriceMax,
        depositAmountMin,
        depositAmountMax,
        totalAssets,
        availableAssets,
        rentedAssets,
        maintenanceAssets,
        rentalCount: g._count?.bookingItems ?? 0,
      };
    });

    const exportService = this.garmentsExportService ?? new GarmentsExportService();
    const now = new Date();
    const buffer = await exportService.generateAssetsExcel({
      items,
      catalogs,
      generatedAt: now,
      actorName: actorName ?? "Quản lý Cổ Phục",
    });

    const dateStr = now.toISOString().split("T")[0];
    const filename = `Kiem_Ke_Kho_Hien_Vat_${dateStr}.xlsx`;

    return { filename, buffer };
  }

  // ── Serialization ──────────────────────────────────────────────────────────

  private serialize(garment: GarmentWithImages) {
    const sizes = (garment.garment_sizes ?? []).map((s) => ({
      id: s.id,
      sizeLabel: s.size_label ?? null,
      dailyPrice: Number(s.daily_price ?? 0),
      depositAmount: Number(s.deposit_amount ?? 0),
      measurements: this.toSizeMeasurements(s),
      isActive: s.is_active ?? true,
    }));

    return {
      id: garment.id,
      name: garment.name,
      description: garment.description,
      categoryName: garment.category?.name ?? null,
      categoryId: (garment as any).categoryId ?? null,
      sizeId: sizes[0]?.id ?? null,
      sizeLabel: sizes[0]?.sizeLabel ?? null,
      color: garment.color,
      material: garment.material ?? [],
      occasion: garment.occasion ?? [],
      careInstructions: garment.careInstructions ?? [],
      usageConditions: garment.usageConditions ?? [],
      dailyPrice: sizes[0]?.dailyPrice ?? 0,
      depositAmount: sizes[0]?.depositAmount ?? 0,
      measurements: sizes[0]?.measurements ?? null,
      sizes,
      isActive: garment.isActive,
      images: (garment.images ?? []).map((img) => ({
        id: img.id,
        imageUrl: img.imageUrl,
        altText: img.altText,
        sortOrder: img.sortOrder,
      })),
    };
  }
}
