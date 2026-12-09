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
  closeOpenIncidentsTx,
  releaseBookingAssets,
  voidPendingCredits,
} from "./booking-reservations";
import type { CreateComplaintDto, ResolveComplaintDto } from "./dto/complaint.dto";

export const DELIVERY_COMPLAINT_WINDOW_MS = 30 * 60 * 1000;
export const PENALTY_DISPUTE_WINDOW_MS = 24 * 60 * 60 * 1000;
export const OPEN_COMPLAINT_STATUSES = ["open", "awaiting_return", "under_review"] as const;
const DELIVERY_COMPLAINT_CATEGORIES = new Set(["delivery_mismatch", "delivery_damage", "not_liked"]);
const OPERATIONAL_ROLES: AppRole[] = [AppRole.staff, AppRole.manager_owner, AppRole.admin];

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
        const previousDeliveryComplaint = booking.complaints.find((c) =>
          DELIVERY_COMPLAINT_CATEGORIES.has(c.category),
        );
        if (previousDeliveryComplaint) {
          throw new ConflictException(
            "Mỗi đơn thuê chỉ được gửi tối đa 1 khiếu nại giao nhận.",
          );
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

    await this.notifyStaffComplaintCreated(bookingId, created.id, dto.category);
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
      where.OR = [
        { description: { contains: search, mode: "insensitive" } },
        { customer: { email: { contains: search, mode: "insensitive" } } },
        { customer: { profile: { fullName: { contains: search, mode: "insensitive" } } } },
      ];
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
    const resolved = await this.prisma.runSerializable(async (tx) => {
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

      if (dto.action === "mark_awaiting_return") {
        nextComplaintStatus = "awaiting_return";
        nextResolutionOption = "return_refund";
      } else if (dto.action === "approve_exchange") {
        nextResolutionOption = "exchange";
        nextComplaintStatus = "resolved";

        // Tái sử dụng luồng BookingIncident -> BookingChangeRequest để giữ chỗ & tính chênh lệch
        const firstItem = booking.items[0];
        if (firstItem) {
          const dedupeKey = `complaint:${complaint.id}`;
          const existingIncident = await tx.bookingIncident.findFirst({
            where: { bookingId: booking.id, dedupeKey },
            select: { id: true },
          });
          const dueAt = new Date(now.getTime() + 24 * 60 * 60 * 1000);
          if (existingIncident) {
            await tx.bookingIncident.update({
              where: { id: existingIncident.id },
              data: { status: "awaiting_customer", note: dto.resolvedNote.trim(), dueAt },
            });
          } else {
            await tx.bookingIncident.create({
              data: {
                bookingId: booking.id,
                itemKind: "garment",
                bookingItemId: firstItem.id,
                dedupeKey,
                reason: dto.faultParty === "shop" ? "complaint_shop_fault" : "complaint_exchange",
                assetId: firstItem.garmentAssetId,
                assetCode: firstItem.garmentAsset?.assetCode ?? null,
                snapshot: {
                  garmentId: firstItem.garmentId,
                  garmentSizeId: firstItem.garment_size_id,
                  garmentName: firstItem.garment_sizes?.garments?.name ?? "Trang phục",
                  sizeLabel: firstItem.garment_sizes?.size_label ?? null,
                  imageUrl: firstItem.garment_sizes?.garments?.images?.[0]?.imageUrl ?? null,
                  lineRental: Number(firstItem.dailyPrice ?? 0),
                  depositAmount: Number(firstItem.depositAmount ?? 0),
                  complaintId: complaint.id,
                  faultParty: dto.faultParty,
                  freeTwoWayShipping: dto.faultParty === "shop",
                  note: dto.resolvedNote.trim(),
                },
                status: "awaiting_customer",
                dueAt,
                note: dto.resolvedNote.trim(),
              },
            });
          }
        }
      } else if (dto.action === "approve_return_refund") {
        nextResolutionOption = "return_refund";
        nextComplaintStatus = "resolved";

        // Chốt chặn tài chính: nếu đồ đang ở tay khách (renting/overdue), BẮT BUỘC phải nhận lại hàng (returned) trước khi tạo Refund
        if (booking.status === BookingStatus.renting || booking.status === BookingStatus.overdue) {
          throw new BadRequestException(
            "Hàng đang ở chỗ khách. Vui lòng chuyển khiếu nại sang 'Chờ gửi trả' và xác nhận đã nhận lại hàng trước khi hoàn tiền.",
          );
        }

        if (booking.status !== BookingStatus.cancelled) {
          // Nếu hàng vừa hoàn về (`returned`) hoặc là khiếu nại hư hỏng (`delivery_damage`),
          // giữ tài sản ở `inspection_pending` để nhân viên kiểm tra hiện trạng trước khi cho thuê lại.
          if (booking.status === BookingStatus.returned) {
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
          const excludeShippingFee =
            booking.pickupMethod === "delivery" && dto.faultParty === "customer";
          await ensureCancellationRefunds(tx, booking.id, actor.id, dto.resolvedNote.trim(), {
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
              changedBy: actor.id,
              note: `Hủy & hoàn tiền theo khiếu nại (${dto.faultParty}): ${dto.resolvedNote.trim()}`,
            },
          });
          await closeOpenIncidentsTx(tx, {
            bookingId: booking.id,
            reason: dto.resolvedNote.trim(),
            actorId: actor.id,
          });
          await this.vouchers?.releaseForBooking(tx, booking.id);
        }
      } else if (dto.action === "resolve_note_only") {
        nextComplaintStatus = "resolved";
      } else if (dto.action === "adjust_penalty") {
        if (!complaint.inspectionSessionId) {
          throw new BadRequestException("Khiếu nại này không gắn với biên bản kiểm tra nào.");
        }
        nextResolutionOption = "penalty_review";
        nextComplaintStatus = "resolved";
        const oldBookingPenalty = Number(booking.penaltyTotal ?? 0);
        const sessionFindings = await tx.inspectionFinding?.findMany?.({
          where: { inspectionSessionId: complaint.inspectionSessionId },
          select: { id: true, findingType: true, penaltyAmount: true },
        }) ?? [];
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
        const sessionCount = await tx.inspectionSession?.count?.({
          where: { bookingId: booking.id },
        }) ?? 1;
        const oldSessionPenalty = sessionCount <= 1
          ? oldBookingPenalty
          : findingsPenaltySum > 0
            ? Math.min(oldBookingPenalty, findingsPenaltySum)
            : 0;
        const newSessionPenalty =
          dto.faultParty === "carrier" || dto.faultParty === "shop"
            ? 0
            : Math.max(0, dto.adjustedPenaltyTotal ?? oldSessionPenalty);
        const penaltyDelta = newSessionPenalty - oldSessionPenalty;
        const newBookingPenalty = Math.max(0, oldBookingPenalty + penaltyDelta);

        await tx.inspectionSession.update({
          where: { id: complaint.inspectionSessionId },
          data: {
            status: InspectionStatus.completed,
            note: dto.resolvedNote.trim(),
          },
        });
        await tx.booking.update({
          where: { id: booking.id },
          data: { penaltyTotal: new Prisma.Decimal(newBookingPenalty) },
        });

        // Lưu lịch sử các dòng cũ & ghi dòng kết luận chính thức mới vào inspection_findings
        // để Biên bản thẩm định ở cả 3 role (Customer/Staff/Manager) hiển thị đúng "Quản lý từ chối phạt" / mức mới.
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

          // Đồng bộ bảng `penalties` (FinancialService tính tổng doanh thu phạt từ bảng này)
          if (penaltyDelta < 0 && tx.penalty?.findMany) {
            let remainingToReduce = Math.abs(penaltyDelta);
            const existingPenalties = await tx.penalty.findMany({
              where: { bookingId: booking.id },
              orderBy: { createdAt: "desc" },
            });
            for (const p of existingPenalties as Array<{ id: string; amount: unknown; reason: string }>) {
              if (remainingToReduce <= 0) break;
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
                createdBy: actor.id,
              },
            });
          }
        }

        // Đồng bộ lại phiếu hoàn cọc đang pending (hoặc tạo phiếu hoàn bù nếu phiếu cũ đã giải ngân)
        const pendingRefund = await tx.refund.findFirst({
          where: { bookingId: booking.id, status: "pending" },
          orderBy: { createdAt: "desc" },
        });
        const credits = Number(await sumAccruedCredits(tx, booking.id));
        const recalculatedRefund = Math.max(
          0,
          Number(booking.depositTotal ?? 0) + credits - newBookingPenalty,
        );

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
                  processed_by: actor.id,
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
      } else if (dto.action === "reject") {
        nextComplaintStatus = "rejected";
        if (complaint.inspectionSessionId) {
          await tx.inspectionSession.update({
            where: { id: complaint.inspectionSessionId },
            data: { status: InspectionStatus.completed },
          });
        }
      }

      const updated = await tx.bookingComplaint.update({
        where: { id: complaintId },
        data: {
          status: nextComplaintStatus,
          faultParty: dto.faultParty,
          resolutionOption: nextResolutionOption,
          resolvedBy: actor.id,
          resolvedNote: dto.resolvedNote.trim(),
          resolvedAt: nextComplaintStatus === "awaiting_return" ? null : now,
          updatedAt: now,
        },
        include: {
          customer: { select: { id: true, email: true, profile: { select: { fullName: true, phone: true } } } },
          resolver: { select: { id: true, email: true, profile: { select: { fullName: true } } } },
        },
      });

      return updated;
    });

    this.realtime.bookingChanged({ id: resolved.bookingId, bookingId: resolved.bookingId });
    this.realtime.bookingChangedForCustomer(resolved.customerId, {
      id: resolved.bookingId,
      bookingId: resolved.bookingId,
    });
    this.realtime.refundChanged({ bookingId: resolved.bookingId });

    return ok(this.serializeComplaint(resolved));
  }

  private async notifyStaffComplaintCreated(bookingId: string, complaintId: string, category: string) {
    if (!this.notifications) return;
    try {
      await this.notifications.notifyRoles({
        roles: OPERATIONAL_ROLES,
        templateKey: "booking.complaint.created",
        linkUrl: "/dashboard/manager",
        data: { bookingId, bookingCode: bookingId.slice(0, 8).toUpperCase(), complaintId, category },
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
    const returnRecords = (booking?.deliveryRecords ?? []).filter((r: any) => r.method === "return");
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
            layer2ReturnEvidence: returnRecord
              ? {
                  images: Array.isArray(returnRecord.returnImages) ? returnRecord.returnImages : [],
                  customerSubmittedAt: returnRecord.customerSubmittedAt ? new Date(returnRecord.customerSubmittedAt).toISOString() : null,
                  carrierName: returnRecord.carrierName ?? null,
                  trackingCode: returnRecord.trackingCode ?? null,
                  note: returnRecord.note ?? null,
                }
              : null,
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
