import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import {
  AppRole,
  BookingStatus,
  InspectionStatus,
  Prisma,
} from "@prisma/client";
import { ok } from "../../common/api-response";
import { ensureCancellationRefunds, sumAccruedCredits } from "../../common/settlement/settlement.helper";
import { assertOwnedEvidenceUrls } from "../../common/validation/evidence-url";
import { PrismaService } from "../../prisma/prisma.service";
import type { AuthenticatedUser } from "../auth/auth-user";
import { NotificationsService } from "../notifications/notifications.service";
import { RealtimeService } from "../realtime/realtime.service";
import { VouchersService } from "../vouchers/vouchers.service";
import {
  DELIVERY_COMPLAINT_CATEGORIES,
  DELIVERY_COMPLAINT_WINDOW_MS,
  MANAGER_ROLES,
  OPEN_COMPLAINT_STATUSES,
  PENALTY_DISPUTE_WINDOW_MS,
  complaintActionLabel,
  complaintCategoryLabel,
  complaintResolutionLabel,
  complaintStatusLabel,
} from "./booking-complaints.constants";
import {
  buildComplaintCreatedEmail,
  buildComplaintResolvedEmail,
} from "./complaint-email.builder";
import {
  closeOpenIncidentsTx,
  releaseBookingAssets,
  voidPendingCredits,
} from "./booking-reservations";
import type { CreateComplaintDto, ResolveComplaintDto } from "./dto/complaint.dto";
import { serializeReturnPackageReceipt } from "./return-package.constants";

export {
  DELIVERY_COMPLAINT_WINDOW_MS,
  PENALTY_DISPUTE_WINDOW_MS,
  OPEN_COMPLAINT_STATUSES,
};

@Injectable()
export class BookingComplaintsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeService,
    @Optional() private readonly notifications?: NotificationsService,
    @Optional() private readonly vouchers?: VouchersService,
  ) {}

  async createComplaint(
    user: Pick<AuthenticatedUser, "id" | "role">,
    bookingId: string,
    dto: CreateComplaintDto,
  ) {
    const evidenceImages = dto.evidenceImages?.length
      ? assertOwnedEvidenceUrls(dto.evidenceImages, { purpose: "complaint", ownerId: user.id })
      : [];

    const now = new Date();
    const created = await this.prisma.runSerializable(async (tx) => {
      const booking = await tx.booking.findUnique({
        where: { id: bookingId },
        include: {
          items: true,
          deliveryRecords: { orderBy: { createdAt: "desc" } },
          complaints: { orderBy: { createdAt: "desc" } },
          inspections: { include: { findings: true } },
        },
      });
      if (!booking) throw new NotFoundException("Không tìm thấy đơn thuê.");
      if (booking.customerId !== user.id) {
        throw new ForbiddenException("Bạn không có quyền gửi khiếu nại cho đơn thuê này.");
      }

      const duplicateOpen = booking.complaints.find(
        (c) =>
          c.category === dto.category &&
          (OPEN_COMPLAINT_STATUSES as readonly string[]).includes(c.status) &&
          (!dto.inspectionSessionId || c.inspectionSessionId === dto.inspectionSessionId),
      );
      if (duplicateOpen) {
        throw new ConflictException("Đơn thuê này đang có khiếu nại cùng loại chưa xử lý xong.");
      }

      if (DELIVERY_COMPLAINT_CATEGORIES.has(dto.category)) {
        const openDeliveryComplaint = booking.complaints.find(
          (c) =>
            DELIVERY_COMPLAINT_CATEGORIES.has(c.category) &&
            (OPEN_COMPLAINT_STATUSES as readonly string[]).includes(c.status),
        );
        if (openDeliveryComplaint) {
          throw new ConflictException(
            "Đơn thuê này đang có khiếu nại giao nhận chưa xử lý xong.",
          );
        }
        if (dto.category === "not_liked") {
          const previousNotLiked = booking.complaints.find((c) => c.category === "not_liked");
          if (previousNotLiked) {
            throw new ConflictException(
              "Mỗi đơn thuê chỉ được gửi tối đa 1 lần khiếu nại không ưng ý / đổi ý.",
            );
          }
        }
      }

      let deadlineAt: Date | null = null;
      let resolutionOption = dto.resolutionOption ?? "none";

      if (DELIVERY_COMPLAINT_CATEGORIES.has(dto.category)) {
        if (booking.pickupMethod !== "delivery") {
          throw new BadRequestException(
            "Đơn nhận tại shop được đồng kiểm trực tiếp tại quầy, không áp dụng khiếu nại giao nhận tận nơi.",
          );
        }
        if (booking.status !== BookingStatus.delivering && booking.status !== BookingStatus.renting) {
          throw new BadRequestException(
            "Chỉ có thể gửi khiếu nại giao nhận khi đơn đang giao hoặc vừa nhận hàng.",
          );
        }
        if (booking.status === BookingStatus.delivering && booking.handoverStatus === "PENDING") {
          throw new BadRequestException(
            "Đơn hàng đang được vận chuyển tới bạn — vui lòng chờ nhận kiện hàng từ shipper trước khi gửi khiếu nại giao nhận.",
          );
        }
        if (evidenceImages.length === 0) {
          throw new BadRequestException(
            "Vui lòng tải lên ít nhất 1 ảnh/video bằng chứng tình trạng sản phẩm khi nhận hàng.",
          );
        }

        const deliveryRecord = booking.deliveryRecords.find(
          (r) => r.method === "delivery" && r.deliveredAt,
        );
        // Khi đang ở `delivering` (chưa xác nhận bàn giao) thì chưa tính hết hạn 30 phút
        // theo mốc giao cho shipper; mốc 30 phút tính từ lúc khách xác nhận nhận (`confirmedAt`).
        if (booking.status === BookingStatus.renting) {
          const referenceTime = booking.confirmedAt ?? deliveryRecord?.deliveredAt;
          if (referenceTime) {
            deadlineAt = new Date(referenceTime.getTime() + DELIVERY_COMPLAINT_WINDOW_MS);
            if (now.getTime() > deadlineAt.getTime()) {
              throw new BadRequestException(
                "Đã quá thời hạn 30 phút kể từ lúc nhận hàng để gửi khiếu nại/đổi trả giao nhận.",
              );
            }
          }
        }

        if (dto.category === "not_liked") {
          if (resolutionOption === "none") {
            resolutionOption = "return_refund";
          }
          if (resolutionOption === "exchange") {
            const previousNotLikedExchange = booking.complaints.some(
              (c) =>
                c.category === "not_liked" &&
                c.resolutionOption === "exchange" &&
                c.status === "resolved",
            );
            if (previousNotLikedExchange) {
              throw new BadRequestException(
                "Mỗi đơn chỉ được hỗ trợ đổi mẫu tối đa 1 lần cho lý do không ưng ý.",
              );
            }
          }
        } else if (resolutionOption === "none") {
          resolutionOption = "exchange";
        }
      }

      if (dto.category === "penalty_dispute") {
        if (!dto.inspectionSessionId) {
          throw new BadRequestException("Vui lòng chọn biên bản kiểm tra cần khiếu nại.");
        }
        const alreadyDisputedSession = booking.complaints.find(
          (c) => c.category === "penalty_dispute" && c.inspectionSessionId === dto.inspectionSessionId,
        );
        if (alreadyDisputedSession) {
          throw new ConflictException(
            "Biên bản kiểm tra này chỉ được khiếu nại 1 lần duy nhất.",
          );
        }
        const session = booking.inspections.find((s) => s.id === dto.inspectionSessionId);
        if (!session) {
          throw new NotFoundException("Không tìm thấy biên bản kiểm tra thuộc đơn thuê này.");
        }
        if (session.status !== InspectionStatus.completed) {
          throw new BadRequestException("Chỉ có thể khiếu nại biên bản kiểm tra đã hoàn tất.");
        }
        const totalSessionPenalty = session.findings.reduce(
          (sum, f) => sum + Number(f.penaltyAmount ?? 0),
          0,
        );
        if (session.findings.length === 0 && totalSessionPenalty <= 0 && Number(booking.penaltyTotal ?? 0) <= 0) {
          throw new BadRequestException("Biên bản kiểm tra này không có khoản phạt nào để khiếu nại.");
        }
        if (session.completedAt) {
          deadlineAt = new Date(session.completedAt.getTime() + PENALTY_DISPUTE_WINDOW_MS);
          if (now.getTime() > deadlineAt.getTime()) {
            throw new BadRequestException(
              "Đã quá thời hạn 24 giờ kể từ khi hoàn tất biên bản kiểm tra để gửi tranh chấp.",
            );
          }
        }
        resolutionOption = "penalty_review";

        await tx.inspectionSession.update({
          where: { id: session.id },
          data: { status: InspectionStatus.disputed },
        });
      }

      if (dto.category === "refund_issue") {
        if (
          booking.status !== BookingStatus.refund_pending &&
          booking.status !== BookingStatus.cancelled &&
          booking.status !== BookingStatus.completed
        ) {
          throw new BadRequestException(
            "Chỉ có thể gửi khiếu nại hoàn tiền khi đơn đang chờ hoàn, đã hủy hoặc đã hoàn tất.",
          );
        }
      }

      const complaint = await tx.bookingComplaint.create({
        data: {
          bookingId,
          customerId: user.id,
          inspectionSessionId: dto.inspectionSessionId ?? null,
          category: dto.category,
          faultParty: "pending",
          resolutionOption,
          status: "open",
          description: dto.description.trim(),
          evidenceImages: evidenceImages.length > 0 ? evidenceImages : Prisma.JsonNull,
          deadlineAt,
        },
        include: {
          customer: { select: { id: true, email: true, profile: { select: { fullName: true, phone: true } } } },
          resolver: { select: { id: true, email: true, profile: { select: { fullName: true } } } },
        },
      });

      await tx.bookingStatusHistory.create({
        data: {
          bookingId,
          fromStatus: booking.status,
          toStatus: booking.status,
          changedBy: user.id,
          note: `Khách gửi khiếu nại (${dto.category}): ${dto.description.trim().slice(0, 200)}`,
        },
      });

      return complaint;
    });

    await this.notifyStaffComplaintCreated({
      bookingId,
      complaintId: created.id,
      category: dto.category,
      resolutionOption: created.resolutionOption,
      customerName: created.customer?.profile?.fullName ?? created.customer?.email ?? "Khách hàng",
      customerPhone: created.customer?.profile?.phone ?? null,
      description: dto.description,
      evidenceCount: evidenceImages.length,
    });
    this.realtime.bookingChanged({ id: bookingId, bookingId });
    this.realtime.bookingChangedForCustomer(user.id, { id: bookingId, bookingId });

    return ok(this.serializeComplaint(created));
  }

  async listForBooking(user: Pick<AuthenticatedUser, "id" | "role">, bookingId: string) {
    const booking = await this.prisma.booking.findUnique({
      where: { id: bookingId },
      select: { id: true, customerId: true },
    });
    if (!booking) throw new NotFoundException("Không tìm thấy đơn thuê.");
    if (user.role === AppRole.customer && booking.customerId !== user.id) {
      throw new ForbiddenException("Bạn không có quyền xem khiếu nại của đơn này.");
    }

    const rows = await this.prisma.bookingComplaint.findMany({
      where: { bookingId },
      orderBy: { createdAt: "desc" },
      include: {
        customer: { select: { id: true, email: true, profile: { select: { fullName: true, phone: true } } } },
        resolver: { select: { id: true, email: true, profile: { select: { fullName: true } } } },
      },
    });
    return ok(rows.map((r) => this.serializeComplaint(r)));
  }

  async listForStaff(query?: { status?: string; q?: string }) {
    const where: Prisma.BookingComplaintWhereInput = {};
    if (query?.status && query.status !== "all") {
      where.status = query.status;
    }
    if (query?.q?.trim()) {
      const search = query.q.trim();
      const cleanCode = search.replace(/^#/, "").trim();
      const orConditions: Prisma.BookingComplaintWhereInput[] = [
        { description: { contains: search, mode: "insensitive" } },
        { customer: { email: { contains: search, mode: "insensitive" } } },
        { customer: { profile: { fullName: { contains: search, mode: "insensitive" } } } },
      ];
      if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cleanCode)) {
        orConditions.push({ bookingId: { equals: cleanCode.toLowerCase() } });
      } else if (/^[0-9a-f]{4,8}$/i.test(cleanCode) && typeof (this.prisma as any).$queryRaw === "function") {
        const prefixPattern = `${cleanCode.toLowerCase()}%`;
        const matchedBookings = await this.prisma.$queryRaw<Array<{ id: string }>>(
          Prisma.sql`SELECT id::text AS id FROM bookings WHERE id::text ILIKE ${prefixPattern} LIMIT 50`,
        );
        if (matchedBookings.length > 0) {
          orConditions.push({ bookingId: { in: matchedBookings.map((b) => b.id) } });
        }
      }
      where.OR = orConditions;
    }

    const rows = await this.prisma.bookingComplaint.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: 100,
      include: {
        booking: {
          select: {
            id: true,
            status: true,
            pickupMethod: true,
            rentalTotal: true,
            depositTotal: true,
            shippingFee: true,
            penaltyTotal: true,
            conditionImages: true,
            conditionBeforeRental: true,
            items: {
              include: {
                garmentAsset: true,
                garment_sizes: {
                  include: { garments: { include: { images: { orderBy: { sortOrder: "asc" }, take: 1 } } } },
                },
              },
            },
            payments: { where: { status: "paid" }, select: { amount: true } },
            refunds: {
              orderBy: { createdAt: "desc" },
              select: {
                id: true,
                amount: true,
                status: true,
                refund_method: true,
                bank_name: true,
                bank_account_number: true,
                bank_account_holder: true,
                proof_image_url: true,
                reason: true,
                createdAt: true,
              },
            },
            deliveryRecords: { orderBy: { createdAt: "desc" } },
            incidents: {
              where: { reason: { in: ["complaint_shop_fault", "complaint_exchange"] } },
              orderBy: { detectedAt: "desc" },
              take: 5,
            },
            complaints: {
              where: { resolutionOption: "exchange" },
              orderBy: { createdAt: "desc" },
              select: { id: true, resolutionOption: true, createdAt: true },
            },
            changeRequests: {
              where: { status: "applied" },
              orderBy: { appliedAt: "desc" },
              take: 10,
              select: { id: true, selection: true, appliedAt: true },
            },
            adjustments: {
              orderBy: { createdAt: "desc" },
              take: 10,
            },
            inspections: {
              include: {
                photos: true,
                findings: true,
                garmentAsset: {
                  include: {
                    garment_sizes: { include: { garments: true } },
                  },
                },
              },
              orderBy: { createdAt: "desc" },
            },
          },
        },
        customer: { select: { id: true, email: true, profile: { select: { fullName: true, phone: true } } } },
        resolver: { select: { id: true, email: true, profile: { select: { fullName: true } } } },
      },
    });
    return ok(rows.map((r) => this.serializeComplaint(r)));
  }

  async resolveComplaint(
    actor: Pick<AuthenticatedUser, "id" | "role">,
    complaintId: string,
    dto: ResolveComplaintDto,
  ) {
    if (actor.role !== AppRole.manager_owner && actor.role !== AppRole.admin) {
      throw new ForbiddenException("Chỉ Quản lý hoặc Admin được xử lý chốt phương án khiếu nại.");
    }

    const now = new Date();
    const { updated: resolved, adjustedPenaltyApplied } = await this.prisma.runSerializable(async (tx) => {
      const complaint = await tx.bookingComplaint.findUnique({
        where: { id: complaintId },
        include: {
          booking: {
            include: {
              items: {
                include: {
                  garmentAsset: true,
                  garment_sizes: {
                    include: { garments: { include: { images: { orderBy: { sortOrder: "asc" }, take: 1 } } } },
                  },
                },
              },
              deliveryRecords: { orderBy: { createdAt: "desc" } },
            },
          },
        },
      });
      if (!complaint) throw new NotFoundException("Không tìm thấy khiếu nại.");
      if (!(OPEN_COMPLAINT_STATUSES as readonly string[]).includes(complaint.status)) {
        throw new ConflictException("Khiếu nại này đã được xử lý trước đó.");
      }

      const booking = complaint.booking;
      let nextComplaintStatus = "resolved";
      let nextResolutionOption = complaint.resolutionOption;
      let nextFaultParty: "shop" | "customer" | "carrier" = dto.faultParty;
      let adjustedPenaltyApplied: number | null = null;

      // Đóng sự cố do khiếu nại tạo ("complaint:<id>") khi khiếu nại chốt ở trạng thái
      // cuối mà không còn đổi mẫu qua change-request. `approve_exchange` cố ý giữ sự cố
      // mở chờ khách xác nhận; `mark_awaiting_return` chưa chốt cuối. Riêng
      // `approve_return_refund` đã đóng mọi sự cố mở khi hủy đơn — nhánh này chỉ bổ
      // sung trường hợp đơn đã `cancelled` từ trước (updateMany no-op nếu đã đóng).
      const shouldCloseComplaintIncident =
        dto.action === "resolve_note_only" ||
        dto.action === "adjust_penalty" ||
        dto.action === "reject" ||
        (dto.action === "approve_return_refund" && booking.status === BookingStatus.cancelled);

      if (dto.action === "mark_awaiting_return") {
        nextComplaintStatus = "awaiting_return";
        nextResolutionOption = "return_refund";
      } else if (dto.action === "approve_exchange") {
        if (complaint.status !== "open") {
          throw new ConflictException("Khiếu nại này đã được duyệt đổi mẫu trước đó.");
        }
        nextResolutionOption = "exchange";
        const hasSubmittedExchangeReturn = (booking.deliveryRecords ?? []).some(
          (r: any) =>
            (r.method === "exchange_return" || r.method === "return") &&
            Array.isArray(r.returnImages) &&
            r.returnImages.length > 0 &&
            !r.receivedAt,
        );
        nextComplaintStatus = hasSubmittedExchangeReturn ? "under_review" : "awaiting_return";
        await this.applyExchangeResolutionTx(tx, { complaint, booking, dto, now });
      } else if (dto.action === "confirm_exchange_return") {
        if (complaint.resolutionOption !== "exchange") {
          throw new BadRequestException("Thao tác xác nhận thu hồi mẫu cũ chỉ áp dụng cho khiếu nại đổi mẫu.");
        }
        nextResolutionOption = "exchange";
        nextComplaintStatus = "resolved";
        await this.confirmExchangeReturnOnComplaintTx(tx, { booking, actorId: actor.id, dto, now });
      } else if (dto.action === "approve_return_refund") {
        nextResolutionOption = "return_refund";
        nextComplaintStatus = "resolved";
        await this.applyReturnRefundResolutionTx(tx, { complaint, booking, actorId: actor.id, dto });
      } else if (dto.action === "resolve_note_only") {
        nextComplaintStatus = "resolved";
      } else if (dto.action === "adjust_penalty") {
        nextResolutionOption = "penalty_review";
        nextComplaintStatus = "resolved";
        adjustedPenaltyApplied = await this.applyPenaltyAdjustmentTx(tx, {
          complaint,
          booking,
          actorId: actor.id,
          dto,
          now,
        });
      } else if (dto.action === "reject") {
        nextComplaintStatus = "rejected";
        if (nextFaultParty === "shop") {
          nextFaultParty = "customer";
        }
        if (complaint.inspectionSessionId) {
          await tx.inspectionSession.update({
            where: { id: complaint.inspectionSessionId },
            data: { status: InspectionStatus.completed },
          });
        }
      }

      if (shouldCloseComplaintIncident) {
        await tx.bookingIncident.updateMany({
          where: {
            bookingId: booking.id,
            dedupeKey: `complaint:${complaint.id}`,
            status: { in: ["open", "awaiting_customer", "needs_manager"] },
          },
          data: {
            status: "resolved",
            resolution: "complaint_closed",
            resolvedAt: now,
            resolvedBy: actor.id,
            note: dto.resolvedNote.trim(),
          },
        });
      }

      const updated = await tx.bookingComplaint.update({
        where: { id: complaintId },
        data: {
          status: nextComplaintStatus,
          faultParty: nextFaultParty,
          resolutionOption: nextResolutionOption,
          resolvedBy: actor.id,
          resolvedNote: dto.resolvedNote.trim(),
          resolvedAt: nextComplaintStatus === "awaiting_return" || nextComplaintStatus === "under_review" ? null : now,
          updatedAt: now,
        },
        include: {
          customer: { select: { id: true, email: true, profile: { select: { fullName: true, phone: true } } } },
          resolver: { select: { id: true, email: true, profile: { select: { fullName: true } } } },
        },
      });

      return { updated, adjustedPenaltyApplied };
    });

    await this.notifyCustomerComplaintResolved({
      customerId: resolved.customerId,
      customerName: resolved.customer?.profile?.fullName ?? resolved.customer?.email ?? null,
      bookingId: resolved.bookingId,
      category: resolved.category,
      status: resolved.status,
      action: dto.action,
      faultParty: resolved.faultParty,
      resolvedNote: resolved.resolvedNote ?? dto.resolvedNote,
      adjustedPenaltyTotal: adjustedPenaltyApplied,
    });

    this.realtime.bookingChanged({ id: resolved.bookingId, bookingId: resolved.bookingId });
    this.realtime.bookingChangedForCustomer(resolved.customerId, {
      id: resolved.bookingId,
      bookingId: resolved.bookingId,
    });
    this.realtime.refundChanged({ bookingId: resolved.bookingId });

    return ok(this.serializeComplaint(resolved));
  }

  private async applyExchangeResolutionTx(
    tx: Prisma.TransactionClient,
    input: { complaint: any; booking: any; dto: ResolveComplaintDto; now: Date },
  ) {
    const { complaint, booking, dto, now } = input;
    // Tái sử dụng luồng BookingIncident -> BookingChangeRequest để giữ chỗ & tính chênh lệch
    const targetItem = dto.bookingItemId
      ? booking.items.find((item: any) => item.id === dto.bookingItemId)
      : booking.items[0];
    if (dto.bookingItemId && !targetItem) {
      throw new BadRequestException("Không tìm thấy sản phẩm được chọn trong đơn thuê.");
    }
    if (!targetItem) return;

    const dedupeKey = `complaint:${complaint.id}`;
    const existingIncident = await tx.bookingIncident.findFirst({
      where: { bookingId: booking.id, dedupeKey },
      select: { id: true },
    });
    const dueAt = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    const garmentName = targetItem.garment_sizes?.garments?.name ?? "Trang phục";
    const days =
      booking.rentalStartDate && booking.rentalEndDate
        ? Math.max(
            1,
            Math.round(
              (new Date(booking.rentalEndDate).getTime() - new Date(booking.rentalStartDate).getTime()) /
                (24 * 60 * 60 * 1000),
            ) + 1,
          )
        : 1;
    const dailyPrice = Number(targetItem.dailyPrice ?? 0);
    const snapshotPayload = {
      garmentId: targetItem.garmentId,
      garmentSizeId: targetItem.garment_size_id,
      assetId: targetItem.garmentAssetId ?? null,
      assetCode: targetItem.garmentAsset?.assetCode ?? null,
      name: garmentName,
      garmentName,
      sizeLabel: targetItem.garment_sizes?.size_label ?? null,
      imageUrl: targetItem.garment_sizes?.garments?.images?.[0]?.imageUrl ?? null,
      dailyPrice,
      lineRental: dailyPrice * days,
      depositAmount: Number(targetItem.depositAmount ?? 0),
      quantity: 1,
      complaintId: complaint.id,
      faultParty: dto.faultParty,
      freeTwoWayShipping: dto.faultParty === "shop",
      note: dto.resolvedNote.trim(),
    };
    if (existingIncident) {
      await tx.bookingIncident.update({
        where: { id: existingIncident.id },
        data: {
          bookingItemId: targetItem.id,
          assetId: targetItem.garmentAssetId,
          assetCode: targetItem.garmentAsset?.assetCode ?? null,
          snapshot: snapshotPayload,
          status: "awaiting_customer",
          note: dto.resolvedNote.trim(),
          dueAt,
        },
      });
      return;
    }

    await tx.bookingIncident.create({
      data: {
        bookingId: booking.id,
        itemKind: "garment",
        bookingItemId: targetItem.id,
        dedupeKey,
        reason: dto.faultParty === "shop" ? "complaint_shop_fault" : "complaint_exchange",
        assetId: targetItem.garmentAssetId,
        assetCode: targetItem.garmentAsset?.assetCode ?? null,
        snapshot: snapshotPayload,
        status: "awaiting_customer",
        dueAt,
        note: dto.resolvedNote.trim(),
      },
    });
  }

  private async confirmExchangeReturnOnComplaintTx(
    tx: Prisma.TransactionClient,
    input: { booking: any; actorId: string; dto: ResolveComplaintDto; now: Date },
  ) {
    const { booking, actorId, dto, now } = input;
    const records: any[] = booking.deliveryRecords ?? [];
    const pendingExchangeReturn =
      records.find((r) => r.method === "exchange_return" && !r.receivedAt) ??
      records.find((r) => r.method === "return" && !r.receivedAt);

    if (pendingExchangeReturn) {
      await tx.deliveryRecord.update({
        where: { id: pendingExchangeReturn.id },
        data: {
          receivedAt: now,
          note: dto.resolvedNote.trim() || pendingExchangeReturn.note,
        },
      });
    } else if (typeof (tx as any).deliveryRecord?.create === "function") {
      await tx.deliveryRecord.create({
        data: {
          bookingId: booking.id,
          method: "exchange_return",
          receivedAt: now,
          note: dto.resolvedNote.trim() || "Đã nhận lại mẫu cũ từ yêu cầu đổi mẫu.",
        },
      });
    }

    await tx.bookingStatusHistory.create({
      data: {
        bookingId: booking.id,
        fromStatus: booking.status,
        toStatus: booking.status,
        changedBy: actorId,
        note: `Đã thu hồi mẫu cũ (đổi mẫu): ${dto.resolvedNote.trim()}`,
      },
    });
  }

  private async applyReturnRefundResolutionTx(
    tx: Prisma.TransactionClient,
    input: { complaint: any; booking: any; actorId: string; dto: ResolveComplaintDto },
  ) {
    const { complaint, booking, actorId, dto } = input;
    // Chốt chặn tài chính: hàng đang giao hoặc đang ở tay khách thì BẮT BUỘC phải nhận lại hàng (returned) trước khi tạo Refund
    if (
      booking.status === BookingStatus.delivering ||
      booking.status === BookingStatus.renting ||
      booking.status === BookingStatus.overdue
    ) {
      throw new BadRequestException(
        "Hàng chưa về lại cửa hàng. Vui lòng chuyển khiếu nại sang 'Chờ gửi trả' và xác nhận đã nhận lại hàng trước khi hoàn tiền.",
      );
    }
    if (booking.status === BookingStatus.refund_pending || booking.status === BookingStatus.completed) {
      throw new BadRequestException(
        "Đơn hàng đã hoàn tất trả đồ/kiểm tra, không thể hủy và hoàn toàn bộ đơn qua thao tác này.",
      );
    }
    if (booking.status === BookingStatus.cancelled) return;

    // Nếu hàng vừa hoàn về (`returned`) hoặc là khiếu nại hư hỏng (`delivery_damage`),
    // giữ tài sản ở `inspection_pending` để nhân viên kiểm tra hiện trạng trước khi cho thuê lại.
    if (booking.status === BookingStatus.returned || complaint.category === "delivery_damage") {
      const assetIds = booking.items
        .map((item: any) => item.garmentAssetId)
        .filter((assetId: unknown): assetId is string => typeof assetId === "string" && assetId.length > 0);
      if (assetIds.length > 0) {
        await tx.garmentAsset.updateMany({
          where: { id: { in: assetIds }, status: { in: ["reserved", "rented"] } },
          data: { status: "inspection_pending" },
        });
      }
    } else {
      await releaseBookingAssets(tx, booking.id);
    }

    await voidPendingCredits(tx, booking.id);
    const excludeShippingFee = booking.pickupMethod === "delivery" && dto.faultParty === "customer";
    await ensureCancellationRefunds(tx, booking.id, actorId, dto.resolvedNote.trim(), {
      excludeShippingFee,
    });
    await tx.booking.update({
      where: { id: booking.id },
      data: { status: BookingStatus.cancelled },
    });
    await tx.bookingStatusHistory.create({
      data: {
        bookingId: booking.id,
        fromStatus: booking.status,
        toStatus: BookingStatus.cancelled,
        changedBy: actorId,
        note: `Hủy & hoàn tiền theo khiếu nại (${dto.faultParty}): ${dto.resolvedNote.trim()}`,
      },
    });
    await closeOpenIncidentsTx(tx, {
      bookingId: booking.id,
      reason: dto.resolvedNote.trim(),
      actorId,
    });
    await this.vouchers?.releaseForBooking(tx, booking.id);
  }

  private async applyPenaltyAdjustmentTx(
    tx: Prisma.TransactionClient,
    input: { complaint: any; booking: any; actorId: string; dto: ResolveComplaintDto; now: Date },
  ): Promise<number> {
    const { complaint, booking, actorId, dto, now } = input;
    if (!complaint.inspectionSessionId) {
      throw new BadRequestException("Khiếu nại này không gắn với biên bản kiểm tra nào.");
    }

    const oldBookingPenalty = Number(booking.penaltyTotal ?? 0);
    const sessionFindings =
      (await tx.inspectionFinding?.findMany?.({
        where: { inspectionSessionId: complaint.inspectionSessionId },
        select: { id: true, findingType: true, penaltyAmount: true },
      })) ?? [];
    const hasManagerRejected = sessionFindings.some((f: any) =>
      String(f.findingType ?? "").startsWith("[Quản lý từ chối phạt]"),
    );
    const managerApprovedFindings = sessionFindings.filter((f: any) =>
      String(f.findingType ?? "").startsWith("[Quản lý"),
    );
    const officialFindings = managerApprovedFindings.length > 0 ? managerApprovedFindings : sessionFindings;
    const findingsPenaltySum = hasManagerRejected
      ? 0
      : officialFindings.reduce((sum: number, f: any) => sum + Number(f.penaltyAmount ?? 0), 0);
    const sessionCount =
      (await tx.inspectionSession?.count?.({
        where: { bookingId: booking.id },
      })) ?? 1;
    const allPenalties =
      (await tx.penalty?.findMany?.({
        where: { bookingId: booking.id },
        orderBy: { createdAt: "desc" },
      })) ?? [];
    const isNonGarmentPenalty = (reason?: string | null) => {
      const r = String(reason ?? "");
      return r.startsWith("Phí quá hạn") || r.startsWith("Mất phụ kiện ") || r.startsWith("Hư hỏng phụ kiện ");
    };
    const nonGarmentPenaltySum = (allPenalties as Array<{ amount: unknown; reason?: string }>)
      .filter((p) => isNonGarmentPenalty(p.reason))
      .reduce((sum, p) => sum + Number(p.amount ?? 0), 0);
    const garmentPenaltyBaseline = Math.max(0, oldBookingPenalty - nonGarmentPenaltySum);
    const oldSessionPenalty =
      sessionCount <= 1
        ? findingsPenaltySum > 0
          ? Math.min(garmentPenaltyBaseline, findingsPenaltySum)
          : garmentPenaltyBaseline
        : findingsPenaltySum > 0
          ? Math.min(garmentPenaltyBaseline, findingsPenaltySum)
          : 0;
    const newSessionPenalty =
      dto.faultParty === "carrier" || dto.faultParty === "shop"
        ? 0
        : Math.max(0, dto.adjustedPenaltyTotal ?? oldSessionPenalty);
    const penaltyDelta = newSessionPenalty - oldSessionPenalty;
    const newBookingPenalty = Math.max(0, oldBookingPenalty + penaltyDelta);

    await tx.inspectionSession.update({
      where: { id: complaint.inspectionSessionId },
      data: { status: InspectionStatus.completed, note: dto.resolvedNote.trim() },
    });
    await tx.booking.update({
      where: { id: booking.id },
      data: { penaltyTotal: new Prisma.Decimal(newBookingPenalty) },
    });

    for (const f of sessionFindings as Array<{ id?: string; findingType?: string }>) {
      if (!f.id) continue;
      const ft = String(f.findingType ?? "");
      if (ft.startsWith("[Quản lý")) {
        const cleaned = ft.replace(/^\[Quản lý[^\]]*\]\s*/i, "").trim();
        await tx.inspectionFinding?.update?.({
          where: { id: f.id },
          data: { findingType: `[Duyệt trước tranh chấp] ${cleaned}` },
        });
      } else if (!ft.startsWith("[Staff") && !ft.startsWith("[Duyệt trước tranh chấp]")) {
        await tx.inspectionFinding?.update?.({
          where: { id: f.id },
          data: { findingType: `[Staff thẩm định] ${ft}` },
        });
      }
    }
    await tx.inspectionFinding?.create?.({
      data: {
        inspectionSessionId: complaint.inspectionSessionId,
        findingType:
          newSessionPenalty === 0
            ? "[Quản lý từ chối phạt] Miễn phạt sau tranh chấp (Hoàn 100% cọc)"
            : "[Quản lý phê duyệt] Điều chỉnh mức phạt sau tranh chấp",
        severity: "low",
        description: dto.resolvedNote.trim(),
        penaltyAmount: new Prisma.Decimal(newSessionPenalty),
      },
    });

    if (penaltyDelta !== 0) {
      await tx.financialTransaction.create({
        data: {
          bookingId: booking.id,
          transactionType: "penalty_adjustment",
          amount: new Prisma.Decimal(penaltyDelta),
          note: `Điều chỉnh phạt sau tranh chấp (${dto.faultParty}): ${oldBookingPenalty.toLocaleString("vi-VN")}đ -> ${newBookingPenalty.toLocaleString("vi-VN")}đ`,
        },
      });

      if (penaltyDelta < 0 && typeof (tx as any).penalty?.update === "function") {
        let remainingToReduce = Math.abs(penaltyDelta);
        const sortedPenalties = [...(allPenalties as Array<{ id: string; amount: unknown; reason: string }>)].sort(
          (a, b) => Number(isNonGarmentPenalty(a.reason)) - Number(isNonGarmentPenalty(b.reason)),
        );
        for (const p of sortedPenalties) {
          if (remainingToReduce <= 0) break;
          if (isNonGarmentPenalty(p.reason)) continue;
          const currentAmt = Number(p.amount ?? 0);
          if (currentAmt <= 0) continue;
          const deduct = Math.min(currentAmt, remainingToReduce);
          remainingToReduce -= deduct;
          await tx.penalty.update({
            where: { id: p.id },
            data: {
              amount: new Prisma.Decimal(currentAmt - deduct),
              reason: `${p.reason} [Điều chỉnh tranh chấp: -${deduct.toLocaleString("vi-VN")}đ]`,
            },
          });
        }
      } else if (penaltyDelta > 0 && tx.penalty?.create) {
        await tx.penalty.create({
          data: {
            bookingId: booking.id,
            amount: new Prisma.Decimal(penaltyDelta),
            reason: `[Điều chỉnh tăng phạt sau tranh chấp] ${dto.resolvedNote.trim()}`,
            createdBy: actorId,
          },
        });
      }
    }

    const pendingRefund = await tx.refund.findFirst({
      where: { bookingId: booking.id, status: "pending" },
      orderBy: { createdAt: "desc" },
    });
    const credits = Number(await sumAccruedCredits(tx, booking.id));
    const recalculatedRefund = Math.max(0, Number(booking.depositTotal ?? 0) + credits - newBookingPenalty);

    if (pendingRefund) {
      await tx.refund.update({
        where: { id: pendingRefund.id },
        data: {
          amount: new Prisma.Decimal(recalculatedRefund),
          reason: `Hoàn cọc sau thẩm định tranh chấp (${dto.faultParty}): ${dto.resolvedNote.trim()}`,
          updated_at: now,
        },
      });
    } else if (oldBookingPenalty > newBookingPenalty) {
      const refundedTotal = await tx.refund.aggregate({
        where: { bookingId: booking.id, status: { in: ["refunded", "refunding", "partially_refunded"] } },
        _sum: { amount: true },
      });
      const alreadyRefunded = Number(refundedTotal._sum.amount ?? 0);
      const diffToRefund = Math.max(0, recalculatedRefund - alreadyRefunded);
      if (diffToRefund > 0) {
        const paidPayment = await tx.payment.findFirst({
          where: { bookingId: booking.id, status: "paid" },
          orderBy: { createdAt: "asc" },
        });
        if (paidPayment) {
          await tx.refund.create({
            data: {
              bookingId: booking.id,
              paymentId: paidPayment.id,
              amount: new Prisma.Decimal(diffToRefund),
              status: "pending",
              refund_method: paidPayment.paymentMethod === "cash" ? "cash" : "bank_transfer",
              reason: `Hoàn bổ sung chênh lệch giảm phạt sau tranh chấp: ${dto.resolvedNote.trim()}`,
              processed_by: actorId,
            },
          });
          if (booking.status === BookingStatus.completed) {
            await tx.booking.update({
              where: { id: booking.id },
              data: { status: BookingStatus.refund_pending },
            });
          }
        }
      }
    }

    return newBookingPenalty;
  }

  private async notifyStaffComplaintCreated(input: {
    bookingId: string;
    complaintId: string;
    category: string;
    resolutionOption: string;
    customerName: string;
    customerPhone?: string | null;
    description: string;
    evidenceCount: number;
  }) {
    if (!this.notifications) return;
    try {
      const bookingCode = input.bookingId.slice(0, 8).toUpperCase();
      const emailPayload = buildComplaintCreatedEmail({
        bookingId: input.bookingId,
        bookingCode,
        complaintId: input.complaintId,
        category: input.category,
        resolutionOption: input.resolutionOption,
        customerName: input.customerName,
        customerPhone: input.customerPhone,
        description: input.description,
        evidenceCount: input.evidenceCount,
      });
      await this.notifications.notifyRoles({
        roles: MANAGER_ROLES,
        templateKey: "booking.complaint.created",
        linkUrl: "/dashboard/manager#complaints",
        data: {
          bookingId: input.bookingId,
          bookingCode,
          complaintId: input.complaintId,
          category: input.category,
          categoryLabel: complaintCategoryLabel(input.category),
          resolutionLabel: complaintResolutionLabel(input.resolutionOption),
          customerName: input.customerName,
          description: input.description.trim().slice(0, 300),
          ctaLabel: "Mở trang xử lý khiếu nại",
          html: emailPayload.html,
        },
      });
    } catch {
      // Best-effort notification
    }
  }

  private async notifyCustomerComplaintResolved(input: {
    customerId: string;
    customerName?: string | null;
    bookingId: string;
    category: string;
    status: string;
    action: string;
    faultParty: string;
    resolvedNote: string;
    adjustedPenaltyTotal?: number | null;
  }) {
    if (!this.notifications) return;
    try {
      const bookingCode = input.bookingId.slice(0, 8).toUpperCase();
      const emailPayload = buildComplaintResolvedEmail({
        bookingId: input.bookingId,
        bookingCode,
        customerName: input.customerName,
        category: input.category,
        status: input.status,
        action: input.action,
        faultParty: input.faultParty,
        resolvedNote: input.resolvedNote,
        adjustedPenaltyTotal: input.adjustedPenaltyTotal,
      });
      const linkUrl =
        input.action === "approve_exchange"
          ? `/booking/incidents/${input.bookingId}`
          : "/dashboard/customer";
      const ctaLabel =
        input.action === "approve_exchange"
          ? "Chọn mẫu thay thế"
          : input.action === "mark_awaiting_return"
            ? "Chụp ảnh & gửi trả hàng"
            : "Xem đơn thuê của tôi";
      await this.notifications.notifyUser({
        userId: input.customerId,
        templateKey: "booking.complaint.resolved",
        linkUrl,
        data: {
          bookingId: input.bookingId,
          bookingCode,
          categoryLabel: complaintCategoryLabel(input.category),
          statusLabel: complaintStatusLabel(input.status),
          actionLabel: complaintActionLabel(input.action),
          resolvedNote: input.resolvedNote.trim().slice(0, 500),
          ctaLabel,
          html: emailPayload.html,
        },
      });
    } catch {
      // Best-effort notification
    }
  }

  private extractHandoverImages(raw: any): string[] {
    if (!raw) return [];
    const isUrl = (val: string) => typeof val === "string" && (val.startsWith("http://") || val.startsWith("https://") || val.startsWith("/"));
    if (Array.isArray(raw)) return raw.filter(isUrl);
    if (typeof raw === "object" && Array.isArray(raw.images)) return raw.images.filter(isUrl);
    return [];
  }

  private serializeComplaint(row: any) {
    const booking = row.booking;
    const isExchange = row.resolutionOption === "exchange";
    const exchangeRecords = (booking?.deliveryRecords ?? []).filter((r: any) => r.method === "exchange_return");
    const regularReturnRecords = (booking?.deliveryRecords ?? []).filter((r: any) => r.method === "return");
    const returnRecords =
      isExchange && exchangeRecords.length > 0 ? exchangeRecords : regularReturnRecords;
    const returnRecord =
      returnRecords.find((r: any) => Array.isArray(r.returnImages) && r.returnImages.length > 0) ??
      returnRecords[0];
    const deliveryRecord = booking?.deliveryRecords?.find?.((r: any) => r.method === "delivery" && r.deliveredAt);
    const totalPaid = Array.isArray(booking?.payments)
      ? booking.payments.reduce((sum: number, p: any) => sum + Number(p.amount ?? 0), 0)
      : 0;
    const shippingFee = Number(booking?.shippingFee ?? 0);
    const layer1HandoverImages = this.extractHandoverImages(booking?.conditionImages);

    return {
      id: row.id,
      bookingId: row.bookingId,
      customerId: row.customerId,
      customerName: row.customer?.profile?.fullName ?? row.customer?.email ?? null,
      customerPhone: row.customer?.profile?.phone ?? null,
      inspectionSessionId: row.inspectionSessionId ?? null,
      category: row.category,
      faultParty: row.faultParty,
      resolutionOption: row.resolutionOption,
      status: row.status,
      description: row.description,
      evidenceImages: Array.isArray(row.evidenceImages) ? row.evidenceImages : [],
      deadlineAt: row.deadlineAt ? new Date(row.deadlineAt).toISOString() : null,
      resolvedBy: row.resolvedBy ?? null,
      resolverName: row.resolver?.profile?.fullName ?? row.resolver?.email ?? null,
      resolvedNote: row.resolvedNote ?? null,
      resolvedAt: row.resolvedAt ? new Date(row.resolvedAt).toISOString() : null,
      createdAt: new Date(row.createdAt).toISOString(),
      updatedAt: new Date(row.updatedAt).toISOString(),
      bookingSummary: booking
        ? {
            id: booking.id,
            status: booking.status,
            pickupMethod: booking.pickupMethod,
            rentalTotal: Number(booking.rentalTotal ?? 0),
            depositTotal: Number(booking.depositTotal ?? 0),
            shippingFee,
            penaltyTotal: Number(booking.penaltyTotal ?? 0),
            totalPaid,
            refundIfShopFault: totalPaid,
            refundIfCustomerFault: Math.max(0, totalPaid - shippingFee),
            deliveredAt: deliveryRecord?.deliveredAt ? new Date(deliveryRecord.deliveredAt).toISOString() : null,
            conditionBeforeRental: booking.conditionBeforeRental ?? null,
            items: Array.isArray(booking.items)
              ? booking.items.map((item: any) => ({
                  id: item.id,
                  garmentName: item.garment_sizes?.garments?.name ?? "Trang phục",
                  sizeLabel: item.garment_sizes?.size_label ?? null,
                  assetCode: item.garmentAsset?.assetCode ?? null,
                  imageUrl: item.garment_sizes?.garments?.images?.[0]?.imageUrl ?? null,
                  depositAmount: Number(item.depositAmount ?? 0),
                }))
              : [],
            layer1HandoverImages,
            exchangeComparison: (() => {
              if (row.resolutionOption !== "exchange") return null;
              const incidents: any[] = booking.incidents ?? [];
              const matched =
                incidents.find((inc: any) => (inc.snapshot as any)?.complaintId === row.id) ??
                incidents[0];
              if (!matched) return null;
              const snap = (matched.snapshot ?? {}) as Record<string, unknown>;
              const swapped = matched.status === "resolved" && matched.resolution === "replaced";

              const changeRequests: any[] = booking.changeRequests ?? [];
              const matchedCr = matched.changeRequestId
                ? changeRequests.find((cr: any) => cr.id === matched.changeRequestId) ?? null
                : null;
              const crReplacements = Array.isArray((matchedCr?.selection as any)?.replacements)
                ? ((matchedCr.selection as any).replacements as Array<Record<string, unknown>>)
                : [];
              const crReplacement =
                crReplacements.find((r) => r.incidentId === matched.id) ?? crReplacements[0] ?? null;

              let newItem: { garmentName: string; sizeLabel: string | null; assetCode: string | null } | null = null;
              if (swapped) {
                if (crReplacement?.name || crReplacement?.sizeLabel) {
                  newItem = {
                    garmentName: (crReplacement.name as string) ?? "Mẫu mới",
                    sizeLabel: (crReplacement.sizeLabel as string | null) ?? null,
                    assetCode: null,
                  };
                } else {
                  const exchangeComplaints: any[] = booking.complaints ?? [];
                  const idx = exchangeComplaints.findIndex((c: any) => c.id === row.id);
                  const newerComplaint = idx > 0 ? exchangeComplaints[idx - 1] : null;
                  const newerIncident = newerComplaint
                    ? incidents.find((inc: any) => (inc.snapshot as any)?.complaintId === newerComplaint.id) ?? null
                    : null;
                  if (newerIncident) {
                    const nSnap = (newerIncident.snapshot ?? {}) as Record<string, unknown>;
                    newItem = {
                      garmentName: (nSnap.garmentName as string) ?? (nSnap.name as string) ?? "Mẫu mới",
                      sizeLabel: (nSnap.sizeLabel as string | null) ?? null,
                      assetCode: (nSnap.assetCode as string | null) ?? newerIncident.assetCode ?? null,
                    };
                  } else if (Array.isArray(booking.items) && booking.items[0]) {
                    const cur = booking.items[0];
                    newItem = {
                      garmentName: cur.garment_sizes?.garments?.name ?? "Trang phục",
                      sizeLabel: cur.garment_sizes?.size_label ?? null,
                      assetCode: cur.garmentAsset?.assetCode ?? null,
                    };
                  }
                }
              }

              const adjustments: any[] = booking.adjustments ?? [];
              const chargeAmount = adjustments
                .filter((a: any) => a.direction === "charge")
                .reduce((sum: number, a: any) => sum + Number(a.amount ?? 0), 0);
              const creditAmount = adjustments
                .filter((a: any) => a.direction === "credit")
                .reduce((sum: number, a: any) => sum + Number(a.amount ?? 0), 0);
              return {
                swapped,
                oldItem: {
                  garmentName: (snap.garmentName as string) ?? (snap.name as string) ?? "Mẫu cũ",
                  sizeLabel: (snap.sizeLabel as string | null) ?? null,
                  assetCode: (snap.assetCode as string | null) ?? matched.assetCode ?? null,
                },
                newItem,
                chargeAmount,
                creditAmount,
              };
            })(),
            layer2ReturnEvidence: returnRecord
              ? {
                  images: Array.isArray(returnRecord.returnImages) ? returnRecord.returnImages : [],
                  customerSubmittedAt: returnRecord.customerSubmittedAt ? new Date(returnRecord.customerSubmittedAt).toISOString() : null,
                  carrierName: returnRecord.carrierName ?? null,
                  trackingCode: returnRecord.trackingCode ?? null,
                  note: returnRecord.note ?? null,
                }
              : null,
            /** Lớp 2.5 — biên bản nhận kiện CHƯA MỞ do shop lập khi nhận từ vận chuyển. */
            packageReceipt: serializeReturnPackageReceipt(
              returnRecords.find((r: any) => Boolean(r.packageCondition)) ?? null,
            ),
            layer3Inspections: Array.isArray(booking.inspections)
              ? booking.inspections.map((s: any) => ({
                  id: s.id,
                  status: s.status,
                  garmentName: s.garmentAsset?.garment_sizes?.garments?.name ?? "Trang phục",
                  assetCode: s.garmentAsset?.assetCode ?? null,
                  completedAt: s.completedAt ? new Date(s.completedAt).toISOString() : null,
                  photos: Array.isArray(s.photos)
                    ? s.photos.map((p: any) => ({
                        id: p.id,
                        imageUrl: p.imageUrl,
                        photoType: p.photoType ?? "after",
                        note: p.note ?? null,
                      }))
                    : [],
                  findings: Array.isArray(s.findings)
                    ? s.findings.map((f: any) => ({
                        id: f.id,
                        findingType: f.findingType,
                        severity: f.severity,
                        description: f.description ?? null,
                        penaltyAmount: Number(f.penaltyAmount ?? 0),
                      }))
                    : [],
                }))
              : [],
            refunds: Array.isArray(booking.refunds)
              ? booking.refunds.map((rf: any) => ({
                  id: rf.id,
                  amount: Number(rf.amount ?? 0),
                  status: rf.status,
                  refundMethod: rf.refund_method ?? "cash",
                  bankName: rf.bank_name ?? null,
                  bankAccountNumber: rf.bank_account_number ?? null,
                  bankAccountHolder: rf.bank_account_holder ?? null,
                  proofImageUrl: rf.proof_image_url ?? null,
                  reason: rf.reason ?? null,
                  createdAt: rf.createdAt ? new Date(rf.createdAt).toISOString() : null,
                }))
              : [],
            returnImages: Array.isArray(returnRecord?.returnImages) ? returnRecord.returnImages : [],
          }
        : null,
    };
  }
}
