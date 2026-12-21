import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, Optional, Inject, forwardRef } from "@nestjs/common";
import { BookingsExportService, type HandoverSlipData } from "./bookings-export.service";
import { AppRole, AssetStatus, BookingStatus, InspectionStatus, PaymentStatus, Prisma } from "@prisma/client";
import { ok } from "../../common/api-response";
import { PrismaService } from "../../prisma/prisma.service";
import { PricingService } from "../pricing/pricing.service";
import { NotificationsService } from "../notifications/notifications.service";
import { LocationsService } from "../locations/locations.service";
import { RealtimeService } from "../realtime/realtime.service";
import { VouchersService, type VoucherOrderLine } from "../vouchers/vouchers.service";
import { InspectionsService } from "../inspections/inspections.service";
import type { CheckAvailabilityDto } from "./dto/check-availability.dto";
import type { CheckAccessoryAvailabilityDto } from "./dto/check-accessory-availability.dto";
import type { SizeAvailabilityCalendarDto } from "./dto/size-availability-calendar.dto";
import type { CreateBookingDto } from "./dto/create-booking.dto";
import type { UpdateBookingStatusDto } from "./dto/update-booking-status.dto";
import type { AssignAssetDto } from "./dto/assign-asset.dto";
import type { AssignAccessoryAssetDto } from "./dto/assign-accessory-asset.dto";
import type { InspectBookingAccessoryDto } from "./dto/inspect-booking-accessory.dto";
import type { ConfirmHandoverDto } from "./dto/confirm-handover.dto";
import type { DispatchDeliveryDto } from "./dto/dispatch-delivery.dto";
import type { MarkPaidDto } from "./dto/mark-paid.dto";
import type { ManagerCancelDto } from "./dto/manager-cancel.dto";
import type { RecoverHandoverDto } from "./dto/recover-handover.dto";
import type { MarkDeliveryDto } from "./dto/mark-delivery.dto";
import type { SubmitReturnDto } from "./dto/submit-return.dto";
import type { AuthenticatedUser } from "../auth/auth-user";
import { loadSizeInventory, parseRentalDateRange, sizeAvailability, sizeAvailabilityCalendar, vietnamToday, loadAccessoryInventory, accessoryAvailability, RENTABLE_ASSET_STATUSES } from "./booking-inventory";
import { AUTO_ASSIGN_LEAD_DAYS, AUTO_ASSIGNABLE_STATUSES, rankAssetCandidates } from "./booking-auto-assign";
import { assertAccessoryAssetScheduleAvailable, assertAssetScheduleAvailable, cancelBookingTx, claimBookingAssets, closeOpenIncidentsTx, releaseBookingAssets, transitionAccessoryBookingAssets, transitionBookingAssets, voidPendingCredits, STAFF_CANCELLABLE_STATUSES } from "./booking-reservations";
import { readBookingDeliverySnapshot, serializeAddressSnapshot } from "./booking-delivery";
import { BookingPickupReminderBuilder, type PickupStoreConfig } from "./booking-pickup-reminder.builder";
import { BookingReturnReminderBuilder, type ReturnStoreConfig } from "./booking-return-reminder.builder";
import { PickupReminderIdempotencyService } from "./pickup-reminder-idempotency.service";
import { ReturnReminderIdempotencyService } from "./return-reminder-idempotency.service";
import { BookingEmailAdapter } from "./email/booking-email.adapter";
import { EmailTemplateBuilder } from "./email/email-templates.builder";
import { ensureCancellationRefunds } from "../../common/settlement/settlement.helper";
import { assertOwnedEvidenceUrls } from "../../common/validation/evidence-url";
import {
  RETURN_PACKAGE_CONDITION_LABELS,
  RETURN_PACKAGE_MIN_IMAGES,
  serializeReturnPackageReceipt,
} from "./return-package.constants";
import { BookingIncidentsService } from "./booking-incidents.service";

const BOOKING_STATUS_LABELS: Record<string, string> = {
  draft: "Nháp",
  pending_confirmation: "Chờ xác nhận",
  confirmed: "Đã xác nhận",
  awaiting_payment: "Chờ thanh toán",
  paid: "Đã thanh toán",
  preparing: "Đang chuẩn bị",
  ready_for_pickup: "Sẵn sàng nhận",
  delivering: "Đang giao",
  renting: "Đang thuê",
  returned: "Đã trả",
  inspection_pending: "Chờ kiểm tra",
  refund_pending: "Chờ hoàn cọc",
  completed: "Hoàn thành",
  cancelled: "Đã hủy",
  rejected: "Từ chối",
  overdue: "Quá hạn",
};

const MS_PER_DAY = 1000 * 60 * 60 * 24;
const VN_UTC_OFFSET_MS = 7 * 60 * 60 * 1000;

/** Trạng thái phiếu hoàn được tính là "đã/đang hoàn" khi đối chiếu tiền thực thu. */
const COVERING_REFUND_STATUSES: PaymentStatus[] = [
  PaymentStatus.pending,
  PaymentStatus.refunding,
  PaymentStatus.refunded,
  PaymentStatus.partially_refunded,
];
const OVERDUE_FEE_PER_DAY = 10_000;
const OVERDUE_PENALTY_REASON = "Phí quá hạn trả đồ (10.000đ/ngày)";
// Đơn thanh toán QR chỉ giữ size trong khoảng này nếu khách chưa trả tiền; quá hạn
// thì cron tự huỷ để nhả tồn kho. Đơn tiền mặt chờ nhân viên duyệt nên không có hạn này.
const ONLINE_PAYMENT_HOLD_MS = 30 * 60 * 1000;
// Đơn nhận tại cửa hàng có 2 giờ để thanh toán sau khi chuyển sang chờ thanh toán.
const STORE_PICKUP_PAYMENT_WINDOW_MS = 2 * 60 * 60 * 1000;
// Mặc định cho quy tắc tự duyệt đơn (admin chỉnh trong Cấu hình hệ thống).
const DEFAULT_AUTO_CONFIRM_MAX_TOTAL = 3_000_000;
const DEFAULT_AUTO_CONFIRM_MIN_COMPLETED = 1;
// Đơn còn hiệu lực sắp đến ngày nhận đồ → được nhắc trước 1 ngày.
const PICKUP_REMINDER_STATUSES: BookingStatus[] = [
  BookingStatus.confirmed,
  BookingStatus.awaiting_payment,
  BookingStatus.paid,
  BookingStatus.preparing,
  BookingStatus.ready_for_pickup,
];
// Các trạng thái chưa thanh toán mà cron được phép tự huỷ khi paymentDueAt đã qua.
// `confirmed` chỉ có paymentDueAt khi là đơn QR đã được duyệt nhưng khách chưa trả tiền
// (đơn tiền mặt luôn bị xoá hạn khi duyệt), nên thêm vào đây không ảnh hưởng đơn tiền mặt.
const PAYMENT_EXPIRABLE_STATUSES: BookingStatus[] = [
  BookingStatus.pending_confirmation,
  BookingStatus.confirmed,
  BookingStatus.awaiting_payment,
];
// Trạng thái mà đơn vẫn còn giữ đồ → ngày trễ vẫn có nghĩa và phí vẫn còn chạy.
// Đã trả / đã hủy / đã hoàn tất thì ngày trễ không còn ý nghĩa nữa.
const OVERDUE_ELIGIBLE_STATUSES: BookingStatus[] = [BookingStatus.renting, BookingStatus.overdue];

// Kept as a compatibility reference while legacy booking status queries migrate to booking-inventory.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
const RELEASED_STATUSES: BookingStatus[] = [
  BookingStatus.cancelled,
  BookingStatus.rejected,
  // refund_pending: đồ đã trả & kiểm tra xong, chỉ còn chờ hoàn cọc — không giữ hàng nữa.
  BookingStatus.refund_pending,
  BookingStatus.completed,
  BookingStatus.returned,
  BookingStatus.inspection_pending,
];

const CANCELLABLE_STATUSES: BookingStatus[] = [
  BookingStatus.draft,
  BookingStatus.pending_confirmation,
  BookingStatus.confirmed,
  BookingStatus.awaiting_payment,
];

const RETURN_QUEUE_STATUSES: BookingStatus[] = [
  BookingStatus.returned,
  BookingStatus.inspection_pending,
  BookingStatus.overdue,
];

// ── Asset Status State Machine ───────────────────────────────────────────────
// Chỉ cho phép chuyển trạng thái theo luồng quy định. Không chuyển tùy ý.
const ASSET_STATUS_TRANSITIONS: Record<AssetStatus, AssetStatus[]> = {
  [AssetStatus.available]: [AssetStatus.reserved, AssetStatus.retired],
  [AssetStatus.reserved]: [AssetStatus.rented, AssetStatus.available],
  [AssetStatus.rented]: [AssetStatus.inspection_pending],
  [AssetStatus.inspection_pending]: [AssetStatus.damaged, AssetStatus.laundry, AssetStatus.cleaned, AssetStatus.maintenance],
  [AssetStatus.laundry]: [AssetStatus.cleaned, AssetStatus.damaged],
  [AssetStatus.maintenance]: [AssetStatus.damaged, AssetStatus.cleaned],
  [AssetStatus.cleaned]: [AssetStatus.available, AssetStatus.retired],
  [AssetStatus.damaged]: [AssetStatus.maintenance, AssetStatus.retired],
  [AssetStatus.retired]: [],
  [AssetStatus.lost]: [],
};

// Kept as a compatibility reference while availability is served by booking-inventory.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
const RENTABLE_CAPACITY_STATUSES: AssetStatus[] = [
  AssetStatus.available,
  AssetStatus.reserved,
  AssetStatus.rented,
];

const ASSET_REQUIRED_STATUSES: BookingStatus[] = [
  BookingStatus.preparing,
  BookingStatus.ready_for_pickup,
  BookingStatus.delivering,
  BookingStatus.renting,
];

const HANDOVER_BOOKING_STATUSES: BookingStatus[] = [
  BookingStatus.ready_for_pickup,
  BookingStatus.delivering,
  BookingStatus.renting,
];

const OPERATIONAL_ROLES: AppRole[] = [
  AppRole.staff,
  AppRole.manager_owner,
  AppRole.admin,
];

/** Đơn đã trả đồ mới được kiểm tra phụ kiện (mirror garment inspection). */
const ACCESSORY_INSPECTABLE_STATUSES: BookingStatus[] = [
  BookingStatus.returned,
  BookingStatus.inspection_pending,
];

/** Kết quả kiểm tra phụ kiện → trạng thái asset (mirror garment complete). */
const ACCESSORY_CONDITION_TO_ASSET_STATUS: Record<string, AssetStatus> = {
  good: AssetStatus.available,
  laundry: AssetStatus.laundry,
  maintenance: AssetStatus.maintenance,
  damaged: AssetStatus.damaged,
  lost: AssetStatus.lost,
};

const STAFF_ALLOWED_TRANSITIONS: Partial<Record<BookingStatus, BookingStatus[]>> = {
  [BookingStatus.pending_confirmation]: [BookingStatus.awaiting_payment, BookingStatus.confirmed, BookingStatus.rejected],
  [BookingStatus.confirmed]: [BookingStatus.awaiting_payment, BookingStatus.cancelled],
  [BookingStatus.awaiting_payment]: [BookingStatus.paid],
  [BookingStatus.paid]: [BookingStatus.preparing],
  [BookingStatus.preparing]: [BookingStatus.ready_for_pickup],
  [BookingStatus.ready_for_pickup]: [BookingStatus.delivering, BookingStatus.renting],
  [BookingStatus.delivering]: [BookingStatus.renting],
  [BookingStatus.renting]: [BookingStatus.returned, BookingStatus.overdue],
  [BookingStatus.returned]: [BookingStatus.inspection_pending],
  [BookingStatus.overdue]: [BookingStatus.returned],
};

@Injectable()
export class BookingsService {
  private readonly logger = new Logger(BookingsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notificationsService: NotificationsService,
    private readonly locations: LocationsService,
    private readonly pricing: PricingService,
    private readonly realtime: RealtimeService,
    @Optional() private readonly vouchers?: VouchersService,
    @Optional() private readonly inspections?: InspectionsService,
    @Optional() private readonly pickupReminderBuilder?: BookingPickupReminderBuilder,
    @Optional() private readonly pickupReminderIdempotency?: PickupReminderIdempotencyService,
    @Optional() private readonly returnReminderBuilder?: BookingReturnReminderBuilder,
    @Optional() private readonly returnReminderIdempotency?: ReturnReminderIdempotencyService,
    @Optional() private readonly emailAdapter?: BookingEmailAdapter,
    @Optional() private readonly bookingsExportService?: BookingsExportService,
    @Optional() @Inject(forwardRef(() => BookingIncidentsService)) private readonly incidents?: BookingIncidentsService,
  ) { }

  private get exportService(): BookingsExportService {
    return this.bookingsExportService ?? new BookingsExportService();
  }

  /**
   * Kiểm tra sự cố ngay sau khi tạo/xác nhận/thanh toán đơn — NGOÀI transaction,
   * lỗi chỉ log để không làm hỏng luồng chính. Không truyền `incidents` (test cũ,
   * ngữ cảnh không liên quan) thì bỏ qua.
   */
  private async evaluateIncidentsQuietly(bookingId: string) {
    if (!this.incidents) return;
    try {
      await this.incidents.evaluateBooking(bookingId);
    } catch (error) {
      this.logger.warn(
        `Không quét được sự cố cho đơn ${bookingId}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  private get reminderBuilder(): BookingPickupReminderBuilder {
    return this.pickupReminderBuilder ?? new BookingPickupReminderBuilder();
  }

  private get returnBuilder(): BookingReturnReminderBuilder {
    return this.returnReminderBuilder ?? new BookingReturnReminderBuilder();
  }

  private get idempotencyService(): PickupReminderIdempotencyService {
    return this.pickupReminderIdempotency ?? new PickupReminderIdempotencyService(this.prisma);
  }

  private get returnIdempotencyService(): ReturnReminderIdempotencyService {
    return this.returnReminderIdempotency ?? new ReturnReminderIdempotencyService(this.prisma);
  }

  private get emailAdapterService(): BookingEmailAdapter {
    return this.emailAdapter ?? new BookingEmailAdapter(new EmailTemplateBuilder());
  }

  // Ngày hiện tại theo giờ Việt Nam, dạng "YYYY-MM-DD"
  private vnTodayStr(): string {
    return new Date(Date.now() + VN_UTC_OFFSET_MS).toISOString().slice(0, 10);
  }

  /**
   * Validate asset status transition theo state machine.
   * Khi newStatus là 'damaged', chỉ chuyển được sang 'maintenance' hoặc 'retired' — không sang 'available'.
   */
  private validateAssetTransition(current: AssetStatus, next: AssetStatus): void {
    const allowed = ASSET_STATUS_TRANSITIONS[current];
    if (!allowed.includes(next)) {
      throw new BadRequestException(
        `Không thể chuyển asset từ '${current}' sang '${next}'. ` +
        `Các trạng thái hợp lệ: ${allowed.length ? allowed.join(', ') : 'không có (trạng thái cuối cùng).'}`,
      );
    }
  }

  /**
   * Validate rằng asset không ở trạng thái 'damaged' hoặc 'retired' khi hiển thị cho thuê.
   */
  private assertAssetRentable(status: AssetStatus): void {
    if (status === AssetStatus.damaged) {
      throw new BadRequestException("Sản phẩm đang bị hư hỏng, không thể cho thuê.");
    }
    if (status === AssetStatus.retired) {
      throw new BadRequestException("Sản phẩm đã ngừng kinh doanh, không thể cho thuê.");
    }
    if (status === AssetStatus.lost) {
      throw new BadRequestException("Sản phẩm bị mất, không thể cho thuê.");
    }
  }

  // Số ngày quá hạn so với rentalEndDate (0 nếu chưa quá hạn)
  private overdueDays(rentalEndDate: Date): number {
    const endStr = new Date(rentalEndDate).toISOString().slice(0, 10);
    return Math.max(0, Math.round((Date.parse(this.vnTodayStr()) - Date.parse(endStr)) / MS_PER_DAY));
  }

  // ── Availability ───────────────────────────────────────────────────────────

  /**
   * Lấy tên hiển thị của khách: ưu tiên fullName trong hồ sơ, fallback về email.
   */
  private async resolveCustomerName(customerId: string): Promise<string | null> {
    const user = await this.prisma.userAccount.findUnique({
      where: { id: customerId },
      select: { email: true, profile: { select: { fullName: true } } },
    });
    return user?.profile?.fullName ?? user?.email ?? null;
  }

  /**
   * Nguồn chân lý duy nhất về tồn kho cho một size trong một khoảng ngày.
   * Đếm theo NHU CẦU (booking item của các đơn còn hiệu lực, trùng ngày — gồm cả
   * đơn chưa gán asset) so với SỨC CHỨA (asset chưa retired/lost). Cả endpoint
   * checkAvailability lẫn create() đều dùng hàm này để không lệch cách tính.
   * Nhận `client` để chạy được cả với prisma thường lẫn transaction client.
   */
  private async computeSizeAvailability(
    client: Prisma.TransactionClient,
    garmentSizeId: string,
    startDay: Date,
    endDay: Date,
    options: { excludeBookingId?: string; laundryBufferDays?: number } = {},
  ) {
    return sizeAvailability(await loadSizeInventory(client, garmentSizeId, startDay, endDay, options));
  }

  async checkAvailability(dto: CheckAvailabilityDto) {
    const size = await this.prisma.garment_sizes.findFirst({
      where: { id: dto.garmentSizeId, is_active: true },
    });
    if (!size) throw new NotFoundException("Garment size not found.");

    const { startDay, endDay } = parseRentalDateRange(dto.startDate, dto.endDate);
    const bufferDays = await this.laundryBufferDays();

    const { capacity, available } = await this.computeSizeAvailability(
      this.prisma,
      dto.garmentSizeId,
      startDay,
      endDay,
      { laundryBufferDays: bufferDays },
    );

    return ok({
      garmentSizeId: dto.garmentSizeId,
      available: available > 0,
      availableCount: available,
      totalAssets: capacity,
    });
  }

  /**
   * Tồn kho phụ kiện theo khoảng ngày: nhu cầu (các dòng phụ kiện của đơn còn
   * hiệu lực, trùng ngày) so với sức chứa (asset khả dụng). Dùng cho trang
   * chọn ngày thuê để báo đỏ phụ kiện hết hàng như trang phục.
   */
  async checkAccessoryAvailability(dto: CheckAccessoryAvailabilityDto) {
    const accessory = await this.prisma.accessories.findFirst({
      where: { id: dto.accessoryId, is_active: true },
    });
    if (!accessory) throw new NotFoundException("Accessory not found.");

    const { startDay, endDay } = parseRentalDateRange(dto.startDate, dto.endDate);
    const needed = dto.quantity ?? 1;
    const bufferDays = await this.laundryBufferDays();

    const { capacity, available } = accessoryAvailability(
      await loadAccessoryInventory(this.prisma, dto.accessoryId, startDay, endDay, { laundryBufferDays: bufferDays }),
    );

    return ok({
      accessoryId: dto.accessoryId,
      available: available >= needed,
      availableCount: available,
      totalAssets: capacity,
    });
  }

  /**
   * Lịch còn hàng theo từng ngày cho 1 size trong [fromDate, toDate].
   * Dùng 2 query (sức chứa + booking trùng toàn cửa sổ) rồi quét từng ngày
   * bằng so sánh chuỗi YYYY-MM-DD để tránh lệch múi giờ.
   * Ngữ nghĩa trùng ngày GIỐNG HỆT computeSizeAvailability để không lệch.
   */
  async getSizeAvailabilityCalendar(dto: SizeAvailabilityCalendarDto) {
    const size = await this.prisma.garment_sizes.findFirst({
      where: { id: dto.garmentSizeId, is_active: true },
    });
    if (!size) throw new NotFoundException("Garment size not found.");

    const { startDay, endDay, days } = parseRentalDateRange(dto.fromDate, dto.toDate);
    const MAX_CALENDAR_DAYS = 366;
    if (days > MAX_CALENDAR_DAYS) {
      throw new BadRequestException(
        `Khoảng ngày tra cứu tối đa ${MAX_CALENDAR_DAYS} ngày.`,
      );
    }

    const bufferDays = await this.laundryBufferDays();
    const snapshot = await loadSizeInventory(this.prisma, dto.garmentSizeId, startDay, endDay, { laundryBufferDays: bufferDays });
    const { capacity } = sizeAvailability(snapshot);
    return ok({ garmentSizeId: dto.garmentSizeId, capacity, days: sizeAvailabilityCalendar(snapshot) });
  }

  // ── Create Booking ─────────────────────────────────────────────────────────

  async create(customerId: string, dto: CreateBookingDto) {
    const { startDay, endDay, days } = parseRentalDateRange(dto.startDate, dto.endDate);
    if (startDay < vietnamToday()) throw new BadRequestException("Ngày thuê không được nằm trong quá khứ.");

    const sizes = await this.prisma.garment_sizes.findMany({
      where: { id: { in: dto.garmentSizeIds }, is_active: true, garments: { isActive: true, deletedAt: null } },
      include: { garments: true },
    });

    if (sizes.length !== new Set(dto.garmentSizeIds).size) {
      const found = new Set(sizes.map((s) => s.id));
      const missing = dto.garmentSizeIds.filter((id) => !found.has(id));
      throw new NotFoundException(`Không tìm thấy size: ${missing.join(", ")}`);
    }

    // Số lượng yêu cầu cho mỗi size trong chính đơn này (garmentSizeIds có thể trùng).
    const requestedQtyBySize = new Map<string, number>();
    for (const sizeId of dto.garmentSizeIds) {
      requestedQtyBySize.set(sizeId, (requestedQtyBySize.get(sizeId) ?? 0) + 1);
    }

    let deliveryAddressForRecord: any = null;
    // Phí ship luôn được tính lại ở server theo địa chỉ giao — không tin giá trị client gửi.
    let shippingFee = 0;
    if (dto.pickupMethod === "delivery") {
      if (dto.paymentMethod && dto.paymentMethod !== "qr_code") {
        throw new BadRequestException("Đơn giao tận nơi phải thanh toán bằng chuyển khoản QR.");
      }
      if (!dto.deliveryAddressId) {
        throw new BadRequestException("Vui lòng chọn địa chỉ giao nhận.");
      }

      const address = await this.prisma.address.findFirst({
        where: { id: dto.deliveryAddressId, customerId },
      });
      if (!address) {
        throw new BadRequestException("Địa chỉ giao nhận không hợp lệ.");
      }
      deliveryAddressForRecord = address;

      try {
        const estimate = await this.locations.estimateShippingFee(dto.deliveryAddressId);
        shippingFee = Number(estimate.estimatedFee) || 0;
      } catch {
        throw new BadRequestException("Không thể tính phí giao hàng cho địa chỉ này. Vui lòng thử lại.");
      }

    }

    const sizeMap = new Map(sizes.map((s) => [s.id, s]));
    // Giá tính theo TỪNG NGÀY thuê: giá chốt thủ công (price_periods) → luật giá tự động
    // (price_rules, ưu tiên cao nhất) → giá gốc. Không sửa giá gốc của sản phẩm.
    const quotes = await this.pricing.quoteRental(dto.garmentSizeIds, startDay, endDay);
    let subtotal = 0;
    let depositTotal = 0;
    const voucherLines: VoucherOrderLine[] = [];
    const itemsData: Array<{
      garmentId: string;
      garment_size_id: string;
      dailyPrice: number;
      basePrice: number;
      discountPrice: number;
      appliedPriceRule: Prisma.InputJsonValue | typeof Prisma.JsonNull;
      depositAmount: number;
    }> = [];
    for (const sizeId of dto.garmentSizeIds) {
      const size = sizeMap.get(sizeId)!;
      const quote = quotes.get(sizeId);
      const basePrice = Number(size.daily_price ?? 0);
      const lineTotal = quote?.rentalTotal ?? basePrice * days;
      const dp = quote?.discountPrice ?? basePrice;
      const da = Number(size.deposit_amount ?? 0);
      subtotal += lineTotal;
      depositTotal += da;
      voucherLines.push({ garmentId: size.garment_id, categoryId: size.garments.categoryId ?? null, amount: lineTotal });
      itemsData.push({
        garmentId: size.garment_id,
        garment_size_id: sizeId,
        dailyPrice: dp,
        basePrice,
        discountPrice: dp,
        appliedPriceRule: quote?.appliedPriceRule
          ? ({ ...quote.appliedPriceRule, rules: quote.appliedRules } as unknown as Prisma.InputJsonValue)
          : Prisma.JsonNull,
        depositAmount: da,
      });
    }

    // Tiền thuê gốc của trang phục (không bao gồm phụ kiện thuê thêm)
    const garmentRentalSubtotal = subtotal;

    // Ưu đãi thành viên: Giảm trực tiếp trên TIỀN THUÊ trang phục (Basic: 0%, Plus: 5%, Premium: 10%)
    // Tiền cọc (depositTotal) GIỮ NGUYÊN 100% để bảo đảm an toàn tài sản cho cổ phục.
    const customerAccount = await this.prisma.userAccount.findUnique({
      where: { id: customerId },
    });
    const loyaltyTier = (customerAccount as { loyaltyTier?: string } | null)?.loyaltyTier;
    const memberDiscountRate =
      loyaltyTier === "premium" ? 0.10 :
        loyaltyTier === "plus" ? 0.05 : 0;
    const memberDiscountAmount = Math.round(garmentRentalSubtotal * memberDiscountRate);

    const voucherCode = dto.voucherCode?.trim();
    if (voucherCode && !this.vouchers) {
      throw new BadRequestException("Hệ thống voucher chưa sẵn sàng.");
    }

    // ── Phụ kiện thuê kèm (booking_accessory_items) ──────────────────────────
    // Client gửi [{ garmentSizeId, accessoryId }] — mỗi cặp gắn vào 1 booking item.
    // Validate: size phải thuộc đơn + phụ kiện phải được gắn với garment đó
    // (bảng garment_accessories). Giá snapshot từ extra_price (₫/ngày).
    type ResolvedAccessory = {
      garmentSizeId: string;
      accessoryId: string;
      quantity: number;
      unitPrice: number;
      isIncluded: boolean;
      lineTotal: number;
    };
    let resolvedAccessories: ResolvedAccessory[] = [];
    // Số đơn vị yêu cầu cho mỗi phụ kiện trong chính đơn này.
    const requestedQtyByAccessory = new Map<string, number>();
    if (dto.accessories?.length) {
      const seen = new Set<string>();
      const deduped = (dto.accessories ?? []).filter((a) => {
        const key = `${a.garmentSizeId}::${a.accessoryId}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
      const sizeIdsInOrder = new Set(dto.garmentSizeIds);
      for (const a of deduped) {
        if (!sizeIdsInOrder.has(a.garmentSizeId)) {
          throw new BadRequestException("Phụ kiện phải thuộc một sản phẩm trong đơn.");
        }
      }
      const garmentIds = [...new Set(sizes.map((s) => s.garment_id))];
      const links = await this.prisma.garment_accessories.findMany({
        where: {
          garment_id: { in: garmentIds },
          accessory_id: { in: [...new Set(deduped.map((a) => a.accessoryId))] },
        },
      });
      const linkByKey = new Map(links.map((l) => [`${l.garment_id}::${l.accessory_id}`, l]));
      let accessorySubtotal = 0;
      for (const a of deduped) {
        const size = sizeMap.get(a.garmentSizeId)!;
        const link = linkByKey.get(`${size.garment_id}::${a.accessoryId}`);
        if (!link) {
          throw new BadRequestException(
            `Phụ kiện không thuộc sản phẩm "${size.garments.name}". Vui lòng chọn lại.`,
          );
        }
        const quantity = link.quantity ?? 1;
        const isIncluded = link.is_included ?? true;
        const unitPrice = isIncluded ? 0 : Number(link.extra_price ?? 0);
        requestedQtyByAccessory.set(
          a.accessoryId,
          (requestedQtyByAccessory.get(a.accessoryId) ?? 0) + quantity,
        );
        // Mỗi đơn vị phụ kiện là 1 dòng riêng (quantity = 1) để gán được
        // từng tài sản vật lý (1 asset cho 1 đơn vị).
        const lineTotalPerUnit = unitPrice * days;
        accessorySubtotal += lineTotalPerUnit * quantity;
        for (let u = 0; u < quantity; u++) {
          resolvedAccessories.push({
            garmentSizeId: a.garmentSizeId,
            accessoryId: a.accessoryId,
            quantity: 1,
            unitPrice,
            isIncluded,
            lineTotal: lineTotalPerUnit,
          });
        }
      }
      subtotal += accessorySubtotal;
    }

    // Kiểm tra tồn kho + tạo đơn trong cùng một transaction Serializable để tránh
    // oversell khi hai khách đặt đồng thời cho size gần hết hàng.
    const bufferDays = await this.laundryBufferDays();
    const booking = await this.prisma.runSerializable(async (tx) => {
      for (const [sizeId, requestedQty] of requestedQtyBySize) {
        const activeSize = await tx.garment_sizes.findFirst({
          where: { id: sizeId, is_active: true, garments: { isActive: true, deletedAt: null } },
          select: { id: true },
        });
        if (!activeSize) throw new BadRequestException("Sản phẩm hoặc size không còn được cho thuê.");
        const { capacity, committed } = await this.computeSizeAvailability(
          tx,
          sizeId,
          startDay,
          endDay,
          { laundryBufferDays: bufferDays },
        );

        if (committed + requestedQty > capacity) {
          const s = sizeMap.get(sizeId)!;
          throw new BadRequestException(
            `"${s.garments.name}" (${s.size_label ?? "—"}) không còn đủ sản phẩm khả dụng cho khoảng thời gian đã chọn.`,
          );
        }
      }

      // Tồn kho phụ kiện đi kèm: chặn đơn khi phụ kiện đã tick không còn đủ
      // asset khả dụng cho khoảng ngày (tính chung transaction để tránh oversell).
      if (requestedQtyByAccessory.size > 0) {
        const accNames = new Map(
          (await tx.accessories.findMany({
            where: { id: { in: [...requestedQtyByAccessory.keys()] } },
            select: { id: true, name: true },
          })).map((a) => [a.id, a.name] as const),
        );
        for (const [accessoryId, requestedQty] of requestedQtyByAccessory) {
          const { capacity, committed } = accessoryAvailability(
            await loadAccessoryInventory(tx, accessoryId, startDay, endDay, { laundryBufferDays: bufferDays }),
          );
          if (committed + requestedQty > capacity) {
            throw new BadRequestException(
              `Phụ kiện "${accNames.get(accessoryId) ?? accessoryId}" không còn đủ số lượng khả dụng cho khoảng thời gian đã chọn.`,
            );
          }
        }
      }

      // Voucher được kiểm tra lại HOÀN TOÀN ở backend trong cùng transaction.
      const voucherEval = voucherCode
        ? await this.vouchers!.evaluate(tx, voucherCode, customerId, voucherLines)
        : null;
      const voucherDiscount = voucherEval?.discountAmount ?? 0;

      // So sánh ưu đãi: Chọn mức giảm tối ưu nhất cho khách hàng, không cộng dồn chồng chéo
      let discountTotal = 0;
      let appliedVoucher = null;
      let discountReasonNote: string | null = null;

      if (voucherEval && voucherDiscount >= memberDiscountAmount) {
        // Voucher giảm nhiều hơn hoặc bằng ưu đãi thành viên -> Dùng voucher
        discountTotal = voucherDiscount;
        appliedVoucher = voucherEval;
      } else if (memberDiscountAmount > 0) {
        // Ưu đãi thành viên tốt hơn -> Dùng ưu đãi hạng, bảo lưu voucher cho khách
        discountTotal = memberDiscountAmount;
        appliedVoucher = null;
        const tierLabel = loyaltyTier === "premium" ? "Premium (giảm 10%)" : "Plus (giảm 5%)";
        discountReasonNote = `Ưu đãi thành viên ${tierLabel}: -${memberDiscountAmount.toLocaleString("vi-VN")}đ`;
      }

      const rentalTotal = Math.max(0, subtotal - discountTotal);
      const paymentMethod = dto.pickupMethod === "delivery" ? "qr_code" : (dto.paymentMethod ?? "cash");

      const created = await tx.booking.create({
        data: {
          customerId,
          status: BookingStatus.pending_confirmation,
          subtotal,
          discountTotal,
          voucherId: appliedVoucher?.voucher.id ?? null,
          voucherCode: appliedVoucher?.voucher.code ?? null,
          rentalStartDate: startDay,
          rentalEndDate: endDay,
          pickupMethod: dto.pickupMethod ?? "store_pickup",
          deliveryAddressId: dto.pickupMethod === "delivery" ? dto.deliveryAddressId : null,
          rentalTotal,
          depositTotal,
          shippingFee,
          note: [
            dto.note,
            discountReasonNote,
            shippingFee ? `Phí giao hàng: ${shippingFee.toLocaleString("vi-VN")} VND` : null,
          ]
            .filter(Boolean)
            .join("\n\n") || null,
          items: { create: itemsData },
          deliveryRecords: dto.pickupMethod === "delivery" && deliveryAddressForRecord
            ? { create: { method: "delivery", addressSnapshot: serializeAddressSnapshot(deliveryAddressForRecord) } }
            : undefined,
          paymentMethod,
          // Đơn QR chỉ giữ chỗ tạm: khách bỏ dở trang thanh toán thì cron tự huỷ để nhả size.
          paymentDueAt: paymentMethod === "qr_code" ? new Date(Date.now() + ONLINE_PAYMENT_HOLD_MS) : null,
        },
        include: {
          items: {
            include: {
              garment_sizes: {
                include: {
                  garments: {
                    include: { images: { orderBy: { sortOrder: "asc" } } },
                  },
                },
              },
              garmentAsset: true,
            },
          },
          accessoryItems: {
            include: {
              accessory: true,
              accessoryAsset: true,
              bookingItem: true,
            },
          },
          deliveryAddress: true,
          deliveryRecords: { orderBy: { createdAt: "desc" } },
        },
      });
      if (resolvedAccessories.length > 0) {
        // Gắn mỗi phụ kiện vào booking item đầu tiên có cùng garment_size_id.
        const itemQueueBySize = new Map<string, Array<{ id: string }>>();
        for (const item of created.items as Array<{ id: string; garment_size_id: string | null }>) {
          if (!item.garment_size_id) continue;
          const queue = itemQueueBySize.get(item.garment_size_id) ?? [];
          queue.push({ id: item.id });
          itemQueueBySize.set(item.garment_size_id, queue);
        }
        for (const acc of resolvedAccessories) {
          // Nhiều dòng đơn vị có thể chung 1 booking item (không shift queue).
          const queue = itemQueueBySize.get(acc.garmentSizeId);
          const target = queue?.[0];
          if (!target) continue;
          await tx.bookingAccessoryItem.create({
            data: {
              bookingId: created.id,
              bookingItemId: target.id,
              accessoryId: acc.accessoryId,
              quantity: acc.quantity,
              unitPrice: acc.unitPrice,
              isIncluded: acc.isIncluded,
              rentalTotal: acc.lineTotal,
            },
          });
        }
      }
      if (appliedVoucher) {
        await this.vouchers!.consume(tx, appliedVoucher, customerId, created.id);
      }
      return created;
    });

    // Đơn chuyển khoản QR chỉ thật sự "đặt thành công" khi PayOS ghi nhận tiền: lúc này
    // khách mới bấm xác nhận và đang được chuyển sang PayOS (có thể bỏ dở, mất mạng...).
    // Thông báo/email cho khách và staff được gửi ở PaymentsService khi tiền về.
    // Đơn tiền mặt thì báo ngay vì staff sẽ xác nhận lại đơn.
    // Cùng công thức với lúc lưu đơn: giao tận nơi luôn là QR.
    const awaitsOnlinePayment =
      (dto.pickupMethod === "delivery" ? "qr_code" : (dto.paymentMethod ?? "cash")) === "qr_code";
    if (!awaitsOnlinePayment) {
      await this.notificationsService.sendBookingNotification({
        userId: booking.customerId,
        templateKey: "booking.created",
        bookingId: booking.id,
        garmentName: null,
        startDate: booking.rentalStartDate.toISOString().slice(0, 10),
        endDate: booking.rentalEndDate.toISOString().slice(0, 10),
      });
    }

    // Khách quen, đơn tiền mặt trong hạn mức → hệ thống xác nhận ngay thay nhân viên.
    // Tự động hoá không được làm hỏng việc tạo đơn: lỗi thì để nhân viên duyệt như cũ.
    let autoConfirmed = false;
    try {
      const decision = await this.evaluateAutoConfirm(booking);
      if (decision.eligible) {
        await this.advanceStatus(booking.id, { status: BookingStatus.confirmed }, undefined, {
          historyNote: `Hệ thống tự duyệt — khách đã hoàn tất ${decision.completedCount} đơn, chưa từng bị phạt trễ hạn/hư hỏng`,
        });
        autoConfirmed = true;
      }
    } catch (error) {
      this.logger.warn(
        `Không tự duyệt được đơn ${booking.id}, chuyển nhân viên duyệt: ${error instanceof Error ? error.message : String(error)}`,
      );
    }

    if (!autoConfirmed && !awaitsOnlinePayment) {
      await this.notificationsService.notifyStaffBooking({
        templateKey: "booking.staff.created",
        bookingId: booking.id,
        customerName: await this.resolveCustomerName(booking.customerId),
        garmentName: booking.items[0]?.garment_sizes?.garments?.name ?? null,
        startDate: booking.rentalStartDate.toISOString().slice(0, 10),
        endDate: booking.rentalEndDate.toISOString().slice(0, 10),
        roles: [AppRole.staff],
      });
    }

    await this.evaluateIncidentsQuietly(booking.id);

    return ok(this.serializeBooking(autoConfirmed ? { ...booking, status: BookingStatus.confirmed } : booking, days));
  }

  /** Đọc giá trị cài đặt hệ thống (lưu dạng `{ value: X }` hoặc giá trị thô). */
  private async settingValue(key: string): Promise<unknown> {
    if (!this.prisma?.systemSetting?.findUnique) return undefined;
    const setting = await this.prisma.systemSetting.findUnique({ where: { key } });
    if (!setting) return undefined;
    const raw = setting.value as unknown;
    return raw && typeof raw === "object" && !Array.isArray(raw) && "value" in raw
      ? (raw as { value: unknown }).value
      : raw;
  }

  private async settingNumber(key: string, fallback: number): Promise<number> {
    const value = Number(await this.settingValue(key));
    return Number.isFinite(value) && value >= 0 ? value : fallback;
  }

  private async laundryBufferDays(): Promise<number> {
    return this.settingNumber("laundry_buffer_days", 1);
  }

  /**
   * Quy tắc tự duyệt đơn (đơn QR không cần — thanh toán xong là tự sang "Đã thanh toán"):
   *  - Admin đang bật tính năng.
   *  - Đơn trả tiền mặt, tổng tiền (thuê + cọc + ship) không vượt hạn mức.
   *  - Khách đã hoàn tất đủ số đơn tối thiểu và chưa từng bị phạt trễ hạn/hư hỏng.
   */
  async evaluateAutoConfirm(booking: {
    customerId: string;
    status: BookingStatus;
    paymentMethod: string | null;
    rentalTotal: Prisma.Decimal | number;
    depositTotal: Prisma.Decimal | number;
    shippingFee: Prisma.Decimal | number | null;
  }): Promise<{ eligible: boolean; reason: string; completedCount?: number }> {
    if (booking.status !== BookingStatus.pending_confirmation) return { eligible: false, reason: "not_pending" };
    if (booking.paymentMethod !== "cash") return { eligible: false, reason: "online_payment" };
    if ((await this.settingValue("booking_auto_confirm_enabled")) === false) return { eligible: false, reason: "disabled" };

    const maxTotal = await this.settingNumber("booking_auto_confirm_max_total", DEFAULT_AUTO_CONFIRM_MAX_TOTAL);
    const total = Number(booking.rentalTotal) + Number(booking.depositTotal) + Number(booking.shippingFee ?? 0);
    if (total > maxTotal) return { eligible: false, reason: "over_limit" };

    const minCompleted = await this.settingNumber("booking_auto_confirm_min_completed", DEFAULT_AUTO_CONFIRM_MIN_COMPLETED);
    const completedCount = await this.prisma.booking.count({
      where: { customerId: booking.customerId, status: BookingStatus.completed },
    });
    if (completedCount < minCompleted) return { eligible: false, reason: "new_customer", completedCount };

    const penalisedCount = await this.prisma.booking.count({
      where: { customerId: booking.customerId, penaltyTotal: { gt: 0 } },
    });
    if (penalisedCount > 0) return { eligible: false, reason: "penalty_history", completedCount };

    return { eligible: true, reason: "trusted_customer", completedCount };
  }

  // ── Customer endpoints ─────────────────────────────────────────────────────

  async findMine(customerId: string) {
    const bookings = await this.prisma.booking.findMany({
      where: { customerId },
      orderBy: { createdAt: "desc" },
      include: {
        items: {
          include: {
            garment_sizes: {
              include: {
                garments: {
                  include: { images: { orderBy: { sortOrder: "asc" } } },
                },
              },
            },
            garmentAsset: true,
          },
        },
        accessoryItems: {
          include: {
            accessory: true,
            accessoryAsset: true,
            bookingItem: true,
          },
        },
        deliveryRecords: { orderBy: { createdAt: "desc" } },
        complaints: { orderBy: { createdAt: "desc" } },
        incidents: {
          where: { reason: { in: ["complaint_shop_fault", "complaint_exchange"] } },
          orderBy: { detectedAt: "desc" },
          take: 5,
        },
        changeRequests: {
          where: { status: "applied" },
          orderBy: { appliedAt: "desc" },
          take: 10,
          select: { id: true, selection: true, appliedAt: true },
        },
        inspections: { select: { id: true, status: true, completedAt: true, findings: { select: { id: true, penaltyAmount: true } } } },
      },
    });
    return ok(bookings.map((b) => this.serializeBooking(b)));
  }

  async findOne(customerId: string, id: string) {
    const booking = await this.prisma.booking.findUnique({
      where: { id },
      include: {
        items: {
          include: {
            garment_sizes: {
              include: {
                garments: {
                  include: { images: { orderBy: { sortOrder: "asc" } } },
                },
              },
            },
            garmentAsset: true,
          },
        },
        accessoryItems: {
          include: {
            accessory: true,
            accessoryAsset: true,
            bookingItem: true,
          },
        },
        deliveryRecords: { orderBy: { createdAt: "desc" } },
        complaints: { orderBy: { createdAt: "desc" } },
        incidents: {
          where: { reason: { in: ["complaint_shop_fault", "complaint_exchange"] } },
          orderBy: { detectedAt: "desc" },
          take: 5,
        },
        changeRequests: {
          where: { status: "applied" },
          orderBy: { appliedAt: "desc" },
          take: 10,
          select: { id: true, selection: true, appliedAt: true },
        },
        inspections: { select: { id: true, status: true, completedAt: true, findings: { select: { id: true, penaltyAmount: true } } } },
      },
    });
    if (!booking) throw new NotFoundException("Booking not found.");
    if (booking.customerId !== customerId) throw new ForbiddenException("You do not have access to this booking.");
    return ok(this.serializeBooking(booking));
  }

  /**
   * Khách tự hủy: trạng thái thường (`CANCELLABLE_STATUSES`) luôn hủy được; đơn đã
   * thanh toán/chuẩn bị/sẵn sàng nhận (`STAFF_CANCELLABLE_STATUSES`) chỉ hủy được
   * khi đơn đang có sự cố mở — đúng bề mặt xử lý sự cố của khách, kèm hoàn toàn bộ
   * tiền đã thu qua `cancelBookingTx`. Đơn paid không có sự cố vẫn không tự hủy được.
   */
  private async canCustomerCancelBooking(
    client: Pick<Prisma.TransactionClient, "bookingIncident">,
    bookingId: string,
    status: BookingStatus,
  ): Promise<boolean> {
    if (CANCELLABLE_STATUSES.includes(status)) return true;
    if (!STAFF_CANCELLABLE_STATUSES.includes(status)) return false;
    const openIncidents = await client.bookingIncident.count({
      where: { bookingId, status: { in: ["open", "awaiting_customer", "needs_manager"] } },
    });
    return openIncidents > 0;
  }

  async cancel(customerId: string, id: string) {
    const booking = await this.prisma.booking.findUnique({
      where: { id },
      include: { items: true },
    });
    if (!booking) throw new NotFoundException("Booking not found.");
    if (booking.customerId !== customerId) throw new ForbiddenException("You do not have access to this booking.");
    if (!(await this.canCustomerCancelBooking(this.prisma, id, booking.status))) {
      throw new BadRequestException("This booking can no longer be cancelled.");
    }

    const updated = await this.prisma.runSerializable(async (tx) => {
      const current = await tx.booking.findUnique({
        where: { id },
        include: { items: true },
      });
      if (!current) throw new NotFoundException("Booking not found.");
      if (!(await this.canCustomerCancelBooking(tx, id, current.status))) {
        throw new ConflictException("Booking đã được xử lý bởi một thao tác khác.");
      }

      const cancelled = await cancelBookingTx(tx, {
        bookingId: id,
        fromStatus: current.status,
        actorId: undefined,
        reason: "Khách hàng tự hủy đơn",
        vouchers: this.vouchers,
      });
      if (!cancelled) {
        throw new ConflictException("Booking đã được xử lý bởi một thao tác khác.");
      }
      return tx.booking.findUniqueOrThrow({
        where: { id },
        include: {
          items: {
            include: {
              garment_sizes: {
                include: {
                  garments: {
                    include: { images: { orderBy: { sortOrder: "asc" } } },
                  },
                },
              },
              garmentAsset: true,
            },
          },
          accessoryItems: {
            include: {
              accessory: true,
              accessoryAsset: true,
              bookingItem: true,
            },
          },
          deliveryRecords: { orderBy: { createdAt: "desc" } },
        },
      });
    });

    await this.notificationsService.sendBookingNotification({
      userId: booking.customerId,
      templateKey: "booking.cancelled",
      bookingId: updated.id,
      garmentName: updated.items[0]?.garment_sizes?.garments?.name ?? null,
      startDate: updated.rentalStartDate.toISOString().slice(0, 10),
      endDate: updated.rentalEndDate.toISOString().slice(0, 10),
      note: null,
    });

    await this.notificationsService.notifyStaffBooking({
      templateKey: "booking.staff.cancelled",
      bookingId: updated.id,
      customerName: await this.resolveCustomerName(booking.customerId),
      garmentName: updated.items[0]?.garment_sizes?.garments?.name ?? null,
      note: "Khách hàng tự hủy đơn.",
    });

    this.realtime.bookingChanged({
      id: updated.id,
      bookingId: updated.id,
      status: BookingStatus.cancelled,
    });
    this.realtime.assetChanged({ bookingId: updated.id });

    return ok(this.serializeBooking(updated));
  }

  /**
   * §8.2 Manager/Admin hủy đơn TRƯỚC bàn giao
   * (pending_confirmation → ready_for_pickup). Bắt buộc `reason`; chỉ khi đơn có
   * sự cố đang mở (open/awaiting_customer/needs_manager).
   * Dùng chung `cancelBookingTx` để void credit trước khi hoàn (§8.3).
   */
  async staffCancel(id: string, dto: ManagerCancelDto, actor: Pick<AuthenticatedUser, "id" | "role">) {
    if (actor.role !== AppRole.manager_owner && actor.role !== AppRole.admin) {
      throw new ForbiddenException("Chỉ quản lý được hủy đơn trước bàn giao.");
    }
    const reason = dto.reason?.trim();
    if (!reason) throw new BadRequestException("Cần lý do hủy đơn.");

    const prepared = await this.prisma.booking.findUnique({ where: { id }, select: { status: true, customerId: true } });
    if (!prepared) throw new NotFoundException("Booking not found.");
    if (!STAFF_CANCELLABLE_STATUSES.includes(prepared.status)) {
      throw new BadRequestException("Chỉ hủy được đơn trước khi bàn giao (chờ xác nhận → sẵn sàng nhận).");
    }
    const openIncident = await this.prisma.bookingIncident.count({
      where: { bookingId: id, status: { in: ["open", "awaiting_customer", "needs_manager"] } },
    });
    if (openIncident === 0) {
      throw new BadRequestException("Chỉ hủy đơn trước bàn giao khi đơn có sự cố đang mở.");
    }

    const updated = await this.prisma.runSerializable(async (tx) => {
      const current = await tx.booking.findUnique({ where: { id } });
      if (!current) throw new NotFoundException("Booking not found.");
      if (!STAFF_CANCELLABLE_STATUSES.includes(current.status)) {
        throw new ConflictException("Booking đã được xử lý bởi một thao tác khác.");
      }

      const cancelled = await cancelBookingTx(tx, {
        bookingId: id,
        fromStatus: current.status,
        actorId: actor.id,
        reason,
        vouchers: this.vouchers,
      });
      if (!cancelled) throw new ConflictException("Booking đã được xử lý bởi một thao tác khác.");

      await tx.auditLog.create({
        data: {
          actorId: actor.id,
          action: "booking.staff.cancelled",
          entityType: "booking",
          entityId: id,
          metadata: { reason, fromStatus: current.status } as Prisma.InputJsonValue,
        },
      });

      return tx.booking.findUniqueOrThrow({
        where: { id },
        include: {
          items: { include: { garment_sizes: { include: { garments: true } }, garmentAsset: true } },
          payments: true,
          deliveryRecords: { orderBy: { createdAt: "desc" } },
        },
      });
    });

    await this.notificationsService.sendBookingNotification({
      userId: updated.customerId,
      templateKey: "booking.cancelled",
      bookingId: updated.id,
      garmentName: updated.items[0]?.garment_sizes?.garments?.name ?? null,
      startDate: updated.rentalStartDate.toISOString().slice(0, 10),
      endDate: updated.rentalEndDate.toISOString().slice(0, 10),
      note: reason,
    });

    this.realtime.bookingChanged({ id: updated.id, bookingId: updated.id, status: BookingStatus.cancelled });
    this.realtime.assetChanged({ bookingId: updated.id });
    this.realtime.bookingChangedForCustomer(updated.customerId, { id: updated.id, bookingId: updated.id, status: BookingStatus.cancelled });

    return ok(this.serializeBooking(updated));
  }

  async findOneForStaff(id: string) {
    const booking = await this.prisma.booking.findUnique({
      where: { id },
      include: {
        items: {
          include: {
            garment_sizes: {
              include: {
                garments: { include: { images: { orderBy: { sortOrder: "asc" }, take: 1 } } },
              },
            },
            garmentAsset: true,
          },
        },
        accessoryItems: {
          include: {
            accessory: true,
            accessoryAsset: true,
            bookingItem: true,
          },
        },
        customer: { select: { profile: { select: { fullName: true, phone: true } }, email: true } },
        payments: { where: { status: PaymentStatus.paid }, take: 1 },
        deliveryAddress: true,
        deliveryRecords: { orderBy: { createdAt: "desc" } },
        complaints: { orderBy: { createdAt: "desc" } },
        incidents: {
          where: { reason: { in: ["complaint_shop_fault", "complaint_exchange"] } },
          orderBy: { detectedAt: "desc" },
          take: 5,
        },
        changeRequests: {
          where: { status: "applied" },
          orderBy: { appliedAt: "desc" },
          take: 10,
          select: { id: true, selection: true, appliedAt: true },
        },
        inspections: { select: { id: true, status: true, completedAt: true, findings: { select: { id: true, penaltyAmount: true } } } },
      },
    });
    if (!booking) throw new NotFoundException("Booking not found.");
    return ok(this.serializeStaffBooking(booking));
  }

  async getStaffOverview(opts?: { schedulePeriod?: string; scheduleFrom?: string; scheduleTo?: string }) {
    const today = vietnamToday();
    const tomorrow = new Date(today.getTime() + 86400000);

    // Tính khoảng thời gian cho lịch trình theo period
    let scheduleStart: Date = today;
    let scheduleEnd: Date = tomorrow; // exclusive upper bound for range queries

    const period = opts?.schedulePeriod ?? "today";

    if (period === "month") {
      // Từ đầu tháng đến cuối tháng (Vietnam)
      const nowVN = new Date(today.getTime()); // today is already at VN midnight UTC
      const firstDay = new Date(Date.UTC(nowVN.getUTCFullYear(), nowVN.getUTCMonth(), 1));
      const lastDay = new Date(Date.UTC(nowVN.getUTCFullYear(), nowVN.getUTCMonth() + 1, 0));
      scheduleStart = firstDay;
      scheduleEnd = new Date(lastDay.getTime() + 86400000);
    } else if (period === "year") {
      const nowVN = new Date(today.getTime());
      const firstDay = new Date(Date.UTC(nowVN.getUTCFullYear(), 0, 1));
      const lastDay = new Date(Date.UTC(nowVN.getUTCFullYear(), 11, 31));
      scheduleStart = firstDay;
      scheduleEnd = new Date(lastDay.getTime() + 86400000);
    } else if (period === "custom" && opts?.scheduleFrom && opts?.scheduleTo) {
      const from = new Date(opts.scheduleFrom);
      const to = new Date(opts.scheduleTo);
      if (Number.isFinite(from.getTime()) && Number.isFinite(to.getTime())) {
        scheduleStart = from;
        scheduleEnd = new Date(to.getTime() + 86400000);
      }
    }
    // default: "today" — scheduleStart=today, scheduleEnd=tomorrow

    const [
      bookingStatusGroups,
      deliveringTodayCount,
      returnTodayCount,
      overdueCount,
      pendingInspectionCount,
      assetGroups,
      scheduleBookings,
      unassignedBookings,
    ] = await Promise.all([
      // 1. Nhóm theo trạng thái đơn hàng (Toàn bộ vòng đời đơn thuê)
      this.prisma.booking.groupBy({
        by: ["status"],
        _count: { id: true },
      }),
      // 2. Giao / Bàn giao trong ca trực:
      // Bao gồm: Đơn hẹn hôm nay HOẶC đơn đang sẵn sàng lấy/giao HOẶC đơn tới ngày bắt đầu nhưng chưa bàn giao xong
      this.prisma.booking.count({
        where: {
          OR: [
            {
              rentalStartDate: today,
              status: {
                in: [
                  BookingStatus.confirmed,
                  BookingStatus.awaiting_payment,
                  BookingStatus.paid,
                  BookingStatus.preparing,
                  BookingStatus.ready_for_pickup,
                  BookingStatus.delivering,
                ],
              },
            },
            {
              status: {
                in: [BookingStatus.ready_for_pickup, BookingStatus.delivering],
              },
            },
            {
              rentalStartDate: { lte: today },
              status: {
                in: [BookingStatus.confirmed, BookingStatus.paid, BookingStatus.preparing],
              },
            },
          ],
        },
      }),
      // 3. Khách hẹn trả / Cần thu hồi (hôm nay hoặc đã đến hạn mà khách đang thuê chưa trả)
      this.prisma.booking.count({
        where: {
          status: BookingStatus.renting,
          rentalEndDate: { lte: today },
        },
      }),
      // 4. Quá hạn (status overdue hoặc renting nhưng ngày trả nhỏ hơn hôm nay)
      this.prisma.booking.count({
        where: {
          OR: [
            { status: BookingStatus.overdue },
            { status: BookingStatus.renting, rentalEndDate: { lt: today } },
          ],
        },
      }),
      // 5. Chờ kiểm tra hiện vật
      this.prisma.booking.count({
        where: {
          status: { in: [BookingStatus.returned, BookingStatus.inspection_pending] },
        },
      }),
      // 6. Nhóm trạng thái hiện vật (Read-only)
      this.prisma.garmentAsset.groupBy({
        by: ["status"],
        _count: { id: true },
      }),
      // 7. Lịch trình theo kỳ (schedule period: today / month / year / custom)
      this.prisma.booking.findMany({
        where: {
          status: { notIn: [BookingStatus.draft, BookingStatus.cancelled, BookingStatus.rejected] },
          OR: [
            // Lịch lấy / giao trang phục trong kỳ
            { rentalStartDate: { gte: scheduleStart, lt: scheduleEnd } },
            // Lịch trả trang phục trong kỳ
            { rentalEndDate: { gte: scheduleStart, lt: scheduleEnd } },
          ],
        },
        orderBy: [{ createdAt: "desc" }],
        take: period === "today" ? 30 : 100,
        include: {
          customer: { select: { profile: { select: { fullName: true, phone: true } }, email: true } },
          deliveryAddress: { select: { line1: true, district: true, city: true } },
          items: { select: { id: true } },
        },
      }),
      // 8. Đơn cận ngày (hôm nay hoặc ngày mai) chưa gán asset
      this.prisma.booking.findMany({
        where: {
          rentalStartDate: { in: [today, tomorrow] },
          status: { in: [BookingStatus.confirmed, BookingStatus.paid, BookingStatus.preparing] },
          OR: [
            { items: { some: { garmentAssetId: null } } },
            { accessoryItems: { some: { accessoryAssetId: null } } },
          ],
        },
        select: {
          id: true,
          rentalStartDate: true,
          items: { where: { garmentAssetId: null }, select: { id: true } },
          accessoryItems: { where: { accessoryAssetId: null }, select: { id: true } },
        },
        take: 10,
      }),
    ]);

    // Xử lý thống kê trạng thái đơn thuê (Toàn bộ các trạng thái trong hệ thống)
    const statusCounts: Record<string, number> = {
      pending_confirmation: 0,
      confirmed: 0,
      awaiting_payment: 0,
      paid: 0,
      preparing: 0,
      ready_for_pickup: 0,
      delivering: 0,
      renting: 0,
      returned: 0,
      inspection_pending: 0,
      completed: 0,
      cancelled: 0,
      rejected: 0,
      overdue: 0,
      refund_pending: 0,
      total: 0,
    };
    for (const group of bookingStatusGroups) {
      statusCounts[group.status] = group._count.id;
      statusCounts.total += group._count.id;
    }

    const pendingConfirmationCount = statusCounts.pending_confirmation;

    // Xử lý thống kê asset
    const assetCounts: Record<string, number> = {};
    let totalAssets = 0;
    for (const group of assetGroups) {
      assetCounts[group.status] = group._count.id;
      totalAssets += group._count.id;
    }

    const liveAssetStatus = {
      available: (assetCounts[AssetStatus.available] ?? 0) + (assetCounts[AssetStatus.cleaned] ?? 0),
      reserved: assetCounts[AssetStatus.reserved] ?? 0,
      rented: assetCounts[AssetStatus.rented] ?? 0,
      renting: (assetCounts[AssetStatus.rented] ?? 0) + (assetCounts[AssetStatus.reserved] ?? 0),
      laundryMaintenance: (assetCounts[AssetStatus.laundry] ?? 0) + (assetCounts[AssetStatus.maintenance] ?? 0),
      damagedPending:
        (assetCounts[AssetStatus.inspection_pending] ?? 0) +
        (assetCounts[AssetStatus.damaged] ?? 0) +
        (assetCounts[AssetStatus.lost] ?? 0),
      total: totalAssets,
    };

    // Format schedule items
    const todaySchedule = scheduleBookings.map((b) => {
      const isPickup = b.pickupMethod === "store_pickup";

      // Kiểm tra đơn đã từng bàn giao cho khách hay chưa
      const isHandedOver = (
        [
          BookingStatus.renting,
          BookingStatus.overdue,
          BookingStatus.returned,
          BookingStatus.inspection_pending,
          BookingStatus.completed,
        ] as BookingStatus[]
      ).includes(b.status);

      let type: "pickup" | "delivery" | "return";
      let timeLabel: string;

      if (isHandedOver) {
        // Đã bàn giao -> trọng tâm là theo dõi hạn trả / thu hồi đồ
        type = "return";
        if (b.status === BookingStatus.overdue) {
          const overdueDays = Math.max(1, Math.floor((today.getTime() - b.rentalEndDate.getTime()) / 86400000));
          timeLabel = `Quá hạn trả (${overdueDays} ngày)`;
        } else if (b.status === BookingStatus.completed) {
          timeLabel = "Đã hoàn tất";
        } else if (b.status === BookingStatus.returned || b.status === BookingStatus.inspection_pending) {
          timeLabel = "Đã nhận · Chờ kiểm tra";
        } else if (b.rentalEndDate.getTime() === today.getTime()) {
          timeLabel = "Hạn trả hôm nay";
        } else if (b.rentalEndDate.getTime() < today.getTime()) {
          timeLabel = "Đến hạn trả đồ";
        } else {
          const [ey, em, ed] = (b.rentalEndDate?.toISOString?.().slice(0, 10) ?? "").split("-");
          timeLabel = ed && em && ey ? `Hạn trả: ${ed}/${em}/${ey}` : "Đến hạn trả đồ";
        }
      } else {
        // Chưa bàn giao -> trọng tâm là chuẩn bị / bàn giao cho khách
        type = isPickup ? "pickup" : "delivery";
        if (b.status === BookingStatus.pending_confirmation) {
          timeLabel = "Chờ duyệt đơn";
        } else if (b.status === BookingStatus.awaiting_payment) {
          timeLabel = "Chờ thanh toán";
        } else if (b.status === BookingStatus.ready_for_pickup) {
          timeLabel = isPickup ? "Sẵn sàng lấy tại quầy" : "Sẵn sàng giao ship";
        } else if (b.status === BookingStatus.delivering) {
          timeLabel = "Đang giao trên đường";
        } else if (b.rentalStartDate.getTime() === today.getTime()) {
          timeLabel = isPickup ? "Khách lấy hôm nay" : "Giao ship hôm nay";
        } else if (b.rentalStartDate.getTime() < today.getTime()) {
          timeLabel = isPickup ? "Quá ngày hẹn lấy" : "Quá ngày hẹn giao";
        } else {
          const [sy, sm, sd] = (b.rentalStartDate?.toISOString?.().slice(0, 10) ?? "").split("-");
          timeLabel = isPickup
            ? (sd && sm && sy ? `Lấy ngày: ${sd}/${sm}/${sy}` : "Chờ giao khách")
            : (sd && sm && sy ? `Giao ngày: ${sd}/${sm}/${sy}` : "Chờ giao ship");
        }
      }

      const addressSnippet = b.deliveryAddress
        ? [b.deliveryAddress.line1, b.deliveryAddress.district, b.deliveryAddress.city].filter(Boolean).join(", ")
        : undefined;

      const bookingCode = b.id.slice(0, 8).toUpperCase();

      return {
        id: b.id,
        bookingCode,
        customerName: b.customer?.profile?.fullName || b.customer?.email || "Khách hàng",
        customerPhone: b.customer?.profile?.phone || "",
        type,
        timeLabel,
        status: b.status,
        pickupMethod: b.pickupMethod,
        addressSnippet,
        itemCount: b.items.length,
        rentalStartDate: b.rentalStartDate ? b.rentalStartDate.toISOString().slice(0, 10) : "",
        rentalEndDate: b.rentalEndDate ? b.rentalEndDate.toISOString().slice(0, 10) : "",
        createdAt: b.createdAt ? b.createdAt.toISOString() : new Date().toISOString(),
      };
    });

    // Xây dựng Task Queue có thứ tự ưu tiên P0 -> P3
    const taskQueue: Array<{
      id: string;
      bookingId?: string;
      priority: "P0" | "P1" | "P2" | "P3";
      title: string;
      description: string;
      actionLabel: string;
      targetTab: "pending" | "all" | "inspection" | "refunds";
      targetStatus?: string;
      bookingCode?: string;
    }> = [];

    // P0: Quá hạn
    if (overdueCount > 0) {
      taskQueue.push({
        id: "task-overdue",
        priority: "P0",
        title: "Xử lý đơn quá hạn",
        description: `Có ${overdueCount} đơn thuê đã quá hạn trả đồ cần liên hệ giục khách hoàn trả.`,
        actionLabel: "Xem đơn quá hạn",
        targetTab: "all",
        targetStatus: "overdue",
      });
    }

    // P1: Chờ kiểm tra
    if (pendingInspectionCount > 0) {
      taskQueue.push({
        id: "task-inspection",
        priority: "P1",
        title: "Kiểm tra hiện vật đồ trả",
        description: `Có ${pendingInspectionCount} đơn đã trả đồ đang chờ kiểm tra tình trạng và phụ kiện.`,
        actionLabel: "Kiểm tra ngay",
        targetTab: "inspection",
      });
    }

    // P2: Chờ xác nhận
    if (pendingConfirmationCount > 0) {
      taskQueue.push({
        id: "task-pending",
        priority: "P2",
        title: "Xác nhận đơn mới",
        description: `Có ${pendingConfirmationCount} đơn đặt mới đang chờ nhân viên kiểm tra và xác nhận.`,
        actionLabel: "Duyệt đơn",
        targetTab: "pending",
      });
    }

    // P3: Giao / Bàn giao hôm nay
    if (deliveringTodayCount > 0) {
      taskQueue.push({
        id: "task-delivering",
        priority: "P3",
        title: "Chuẩn bị & Bàn giao đồ hôm nay",
        description: `Có ${deliveringTodayCount} đơn cần chuẩn bị sẵn sàng hoặc giao đi trong ngày hôm nay.`,
        actionLabel: "Xem danh sách",
        targetTab: "all",
        targetStatus: "ready_for_pickup",
      });
    }

    // Alerts vận hành
    const alerts: Array<{
      id: string;
      severity: "warning" | "danger" | "info";
      message: string;
      bookingCode?: string;
    }> = [];

    if (unassignedBookings.length > 0) {
      for (const ub of unassignedBookings) {
        const code = ub.id.slice(0, 8).toUpperCase();
        const unassignedItems = ub.items.length;
        const unassignedAccs = ub.accessoryItems.length;
        const details = [
          unassignedItems > 0 ? `${unassignedItems} trang phục` : null,
          unassignedAccs > 0 ? `${unassignedAccs} phụ kiện` : null,
        ].filter(Boolean).join(" và ");

        alerts.push({
          id: `alert-unassigned-${ub.id}`,
          severity: "warning",
          message: `Đơn ${code} bắt đầu vào ${ub.rentalStartDate.toISOString().slice(0, 10)} chưa được gán ${details}.`,
          bookingCode: code,
        });
      }
    }

    return ok({
      metrics: {
        pendingConfirmation: pendingConfirmationCount,
        deliveringToday: deliveringTodayCount,
        returnToday: returnTodayCount,
        overdue: overdueCount,
        pendingInspection: pendingInspectionCount,
      },
      statusCounts,
      assetStatus: liveAssetStatus,
      todaySchedule,
      taskQueue,
      alerts,
    });
  }

  async findAllPending() {
    const bookings = await this.prisma.booking.findMany({
      where: { status: BookingStatus.pending_confirmation },
      orderBy: { createdAt: "desc" },
      include: {
        items: {
          include: {
            garment_sizes: { include: { garments: { include: { images: { orderBy: { sortOrder: "asc" } } } } } },
            garmentAsset: true,
          },
        },
        accessoryItems: {
          include: {
            accessory: true,
            accessoryAsset: true,
            bookingItem: true,
          },
        },
        customer: { select: { profile: { select: { fullName: true, phone: true } }, email: true } },
        payments: { where: { status: PaymentStatus.paid }, take: 1 },
        deliveryRecords: { orderBy: { createdAt: "desc" } },
      },
    });
    return ok(bookings.map((b) => this.serializeStaffBooking(b)));
  }

  async findReturnQueue(search?: string) {
    const bookings = await this.prisma.booking.findMany({
      where: {
        OR: [
          { status: { in: RETURN_QUEUE_STATUSES } },
          {
            status: { in: [BookingStatus.ready_for_pickup, BookingStatus.delivering] },
            complaints: { some: { status: { in: ["awaiting_return", "under_review"] } } },
          },
          {
            status: BookingStatus.renting,
            complaints: { some: { resolutionOption: "exchange", status: { in: ["awaiting_return", "under_review"] } } },
          },
          {
            status: { in: [BookingStatus.ready_for_pickup, BookingStatus.delivering, BookingStatus.renting, BookingStatus.overdue] },
            complaints: { some: { resolutionOption: "exchange", status: "resolved" } },
          },
        ],
        ...(search?.trim() ? {
          AND: [
            {
              OR: [
                { customer: { profile: { fullName: { contains: search.trim(), mode: "insensitive" as const } } } },
                { customer: { email: { contains: search.trim(), mode: "insensitive" as const } } },
              ],
            },
          ],
        } : {}),
      },
      orderBy: [{ status: "asc" }, { rentalEndDate: "asc" }],
      include: {
        items: {
          include: {
            garment_sizes: { include: { garments: { include: { images: { orderBy: { sortOrder: "asc" } } } } } },
            garmentAsset: true,
          },
        },
        accessoryItems: {
          include: {
            accessory: true,
            accessoryAsset: true,
            bookingItem: true,
          },
        },
        customer: { select: { profile: { select: { fullName: true, phone: true } }, email: true } },
        payments: { where: { status: PaymentStatus.paid }, take: 1 },
        deliveryRecords: { orderBy: { createdAt: "desc" } },
        complaints: { orderBy: { createdAt: "desc" } },
        incidents: {
          where: { reason: { in: ["complaint_shop_fault", "complaint_exchange"] } },
          orderBy: { detectedAt: "desc" },
          take: 10,
        },
        changeRequests: {
          where: { status: "applied" },
          orderBy: { appliedAt: "desc" },
          take: 10,
          select: { id: true, selection: true, appliedAt: true },
        },
      },
    });

    const oldAssetIds = [
      ...new Set(
        bookings.flatMap((b) =>
          (b.incidents ?? [])
            .filter((inc) => inc.resolution === "replaced" && inc.assetId)
            .map((inc) => inc.assetId as string),
        ),
      ),
    ];
    const oldAssets = oldAssetIds.length
      ? await this.prisma.garmentAsset.findMany({
          where: { id: { in: oldAssetIds } },
          include: {
            garment_sizes: { include: { garments: { include: { images: { orderBy: { sortOrder: "asc" }, take: 1 } } } } },
          },
        })
      : [];
    const oldAssetById = new Map(oldAssets.map((a) => [a.id, a]));

    const serialized = bookings
      .map((b) => {
        const exchangePendingAssets = (b.incidents ?? [])
          .filter((inc) => inc.resolution === "replaced" && inc.assetId)
          .map((inc) => {
            const asset = oldAssetById.get(inc.assetId as string);
            if (!asset || asset.status !== AssetStatus.inspection_pending) return null;
            const snap = (inc.snapshot ?? {}) as Record<string, unknown>;
            return {
              id: `exchange-old-${inc.id}`,
              incidentId: inc.id,
              garmentSizeId: asset.garment_size_id,
              garmentId: asset.garmentId,
              garmentName:
                asset.garment_sizes?.garments?.name ??
                (snap.garmentName as string) ??
                (snap.name as string) ??
                "Mẫu cũ thu hồi",
              imageUrl:
                asset.garment_sizes?.garments?.images?.[0]?.imageUrl ??
                (snap.imageUrl as string | null) ??
                null,
              sizeLabel: asset.garment_sizes?.size_label ?? (snap.sizeLabel as string | null) ?? null,
              dailyPrice: Number(snap.dailyPrice ?? 0),
              basePrice: Number(snap.dailyPrice ?? 0),
              discountPrice: Number(snap.dailyPrice ?? 0),
              appliedPriceRule: null,
              depositAmount: Number(snap.depositAmount ?? 0),
              garmentAssetId: asset.id,
              assetCode: asset.assetCode,
              assetStatus: asset.status,
              conditionNote: asset.conditionNote ?? null,
              purchaseCost: asset.purchaseCost ? Number(asset.purchaseCost) : null,
              isExchangeOldAsset: true,
            };
          })
          .filter((item): item is NonNullable<typeof item> => Boolean(item));

        const inNormalReturnQueue =
          RETURN_QUEUE_STATUSES.includes(b.status) ||
          (b.complaints ?? []).some(
            (c) =>
              c.status === "awaiting_return" ||
              c.status === "under_review",
          );
        if (!inNormalReturnQueue && exchangePendingAssets.length === 0) {
          return null;
        }

        return {
          ...this.serializeStaffBooking(b),
          exchangePendingAssets,
        };
      })
      .filter((row): row is NonNullable<typeof row> => Boolean(row));

    return ok(serialized);
  }

  async findAllForStaff(search?: string, status?: string, cursor?: string, limit = 200) {
    const EXCLUDED: BookingStatus[] = [BookingStatus.draft, BookingStatus.cancelled, BookingStatus.rejected];
    let statusFilter: BookingStatus[];

    if (status && status.trim()) {
      const parts = status
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean) as BookingStatus[];
      const valid = parts.filter((s) => Object.values(BookingStatus).includes(s));
      statusFilter = valid.length > 0
        ? valid
        : (Object.values(BookingStatus) as BookingStatus[]).filter((s) => !EXCLUDED.includes(s));
    } else {
      statusFilter = (Object.values(BookingStatus) as BookingStatus[]).filter((s) => !EXCLUDED.includes(s));
    }
    const bookings = await this.prisma.booking.findMany({
      where: {
        status: { in: statusFilter },
        ...(search?.trim() ? {
          OR: [
            { customer: { profile: { fullName: { contains: search.trim(), mode: "insensitive" as const } } } },
            { customer: { email: { contains: search.trim(), mode: "insensitive" as const } } },
            { customer: { profile: { phone: { contains: search.trim(), mode: "insensitive" as const } } } },
          ],
        } : {}),
      },
      orderBy: { createdAt: "desc" },
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      take: limit,
      include: {
        items: {
          include: {
            garment_sizes: { include: { garments: { include: { images: { orderBy: { sortOrder: "asc" } } } } } },
            garmentAsset: true,
          },
        },
        accessoryItems: {
          include: {
            accessory: true,
            accessoryAsset: true,
            bookingItem: true,
          },
        },
        customer: { select: { profile: { select: { fullName: true, phone: true } }, email: true } },
        payments: { where: { status: PaymentStatus.paid }, take: 1 },
        deliveryRecords: { orderBy: { createdAt: "desc" } },
        complaints: { orderBy: { createdAt: "desc" } },
        incidents: {
          where: { reason: { in: ["complaint_shop_fault", "complaint_exchange"] } },
          orderBy: { detectedAt: "desc" },
          take: 5,
        },
        changeRequests: {
          where: { status: "applied" },
          orderBy: { appliedAt: "desc" },
          take: 10,
          select: { id: true, selection: true, appliedAt: true },
        },
      },
    });
    const serialized = bookings.map((b) => this.serializeStaffBooking(b));
    return ok({
      data: serialized,
      nextCursor: bookings.length === limit ? bookings[bookings.length - 1].id : null,
    });
  }

  async findBookingsNeedingAssets() {
    const bookings = await this.prisma.booking.findMany({
      where: {
        status: { in: [BookingStatus.confirmed, BookingStatus.awaiting_payment, BookingStatus.paid, BookingStatus.preparing] },
        OR: [
          { items: { some: { garmentAssetId: null } } },
          { accessoryItems: { some: { accessoryAssetId: null } } },
        ],
      },
      orderBy: { createdAt: "asc" },
      include: {
        items: {
          include: {
            garment_sizes: { include: { garments: { include: { images: { orderBy: { sortOrder: "asc" } } } } } },
            garmentAsset: true,
          },
        },
        accessoryItems: {
          include: {
            accessory: true,
            accessoryAsset: true,
            bookingItem: true,
          },
        },
        customer: { select: { profile: { select: { fullName: true, phone: true } }, email: true } },
        payments: { where: { status: PaymentStatus.paid }, take: 1 },
        deliveryRecords: { orderBy: { createdAt: "desc" } },
      },
    });
    return ok(bookings.map((b) => this.serializeStaffBooking(b)));
  }

  async findCompletedWithPendingRefunds() {
    const bookings = await this.prisma.booking.findMany({
      where: {
        OR: [
          { status: { in: [BookingStatus.refund_pending, BookingStatus.completed] }, depositTotal: { gt: 0 } },
          { status: { in: [BookingStatus.cancelled, BookingStatus.rejected] }, refunds: { some: { status: { in: [PaymentStatus.pending, PaymentStatus.refunding] } } } },
        ],
      },
      orderBy: { updatedAt: "desc" },
      take: 100,
      include: {
        items: {
          include: {
            garment_sizes: { include: { garments: { include: { images: { orderBy: { sortOrder: "asc" } } } } } },
            garmentAsset: true,
          },
        },
        accessoryItems: {
          include: {
            accessory: true,
            accessoryAsset: true,
            bookingItem: true,
          },
        },
        customer: { select: { profile: { select: { fullName: true, phone: true } }, email: true } },
        payments: { where: { status: PaymentStatus.paid }, select: { amount: true, paymentMethod: true, status: true } },
        refunds: { orderBy: { createdAt: "desc" } },
        deliveryRecords: { orderBy: { createdAt: "desc" } },
        inspections: {
          where: { status: InspectionStatus.completed },
          select: { garmentAssetId: true },
        },
        // Credit đổi mẫu/bỏ món còn treo — cộng vào số hoàn cọc (§11) để trang
        // staff hiện đúng con số manager sẽ duyệt (`refund.amount`).
        adjustments: {
          where: { status: "accrued", direction: "credit" },
          select: { amount: true },
        },
        financialTransactions: {
          where: { transactionType: "refund_cancellation_intent", note: "booking_cancellation_exclude_shipping" },
          select: { id: true },
        },
      },
    });
    return ok(bookings.map((b) => {
      const excludedShipping =
        Array.isArray((b as any).financialTransactions) && (b as any).financialTransactions.length > 0
          ? Math.max(0, Number(b.shippingFee ?? 0))
          : 0;
      return {
        ...this.serializeStaffBooking(b),
        allAssignedAssetsInspected: this.hasCompletedInspectionForEveryAssignedAsset(b),
        accruedCreditTotal: b.adjustments.reduce((sum, row) => sum + Number(row.amount), 0),
        /**
         * Đơn đã bị huỷ/từ chối và đang có phiếu hoàn: số hoàn là TOÀN BỘ tiền đã
         * thực thu (trừ phí ship nếu hoàn do lỗi khách) trừ các phiếu hoàn đã tạo.
         * Đơn hoàn cọc thường vẫn dùng cọc + credit − phạt.
         */
        cancellationRefund: b.status === BookingStatus.cancelled || b.status === BookingStatus.rejected
          ? {
            paidTotal: Math.max(0, b.payments.reduce((sum, row) => sum + Number(row.amount), 0) - excludedShipping),
            coveringRefundsTotal: b.refunds
              .filter((r) => COVERING_REFUND_STATUSES.includes(r.status))
              .reduce((sum, row) => sum + Number(row.amount), 0),
          }
          : null,
      refunds: b.refunds.map((r) => ({
        id: r.id, amount: Number(r.amount), status: r.status,
        refundMethod: r.refund_method,
        bankName: r.bank_name,
        bankAccountNumber: r.bank_account_number,
        bankAccountHolder: r.bank_account_holder,
        bankDetailsComplete: Boolean(r.bank_name?.trim() && r.bank_account_number?.trim() && r.bank_account_holder?.trim()),
        createdAt: r.createdAt.toISOString(), updatedAt: r.updated_at.toISOString(),
      })),
      };
    }));
  }

  async markDelivered(id: string, dto: DispatchDeliveryDto, actorId: string) {
    const updated = await this.prisma.runSerializable(async (tx) => {
      const includeFull = {
        items: { include: { garment_sizes: { include: { garments: true } }, garmentAsset: true } },
        accessoryItems: { include: { accessory: true, accessoryAsset: true, bookingItem: true } },
        payments: true,
        deliveryAddress: true,
        deliveryRecords: { orderBy: { createdAt: "desc" as const } },
      };
      const booking = await tx.booking.findUnique({
        where: { id },
        include: {
          deliveryAddress: true,
          deliveryRecords: { orderBy: { createdAt: "desc" } },
          items: { include: { garmentAsset: true } },
          accessoryItems: { select: { id: true, accessoryAssetId: true } },
        },
      });
      if (!booking) throw new NotFoundException("Booking not found.");
      if (booking.pickupMethod !== "delivery") throw new BadRequestException("Đơn này không sử dụng giao hàng.");

      const existing = booking.deliveryRecords.find((record) => record.method === "delivery" && record.deliveredAt);
      if (booking.status === BookingStatus.delivering && existing && booking.handoverStatus === "PENDING") {
        return tx.booking.findUniqueOrThrow({ where: { id }, include: includeFull });
      }
      if (booking.status !== BookingStatus.ready_for_pickup) {
        throw new ConflictException("Đơn không ở trạng thái có thể xuất kho giao vận chuyển.");
      }

      if (booking.items.length === 0 || booking.items.some((item) => !item.garmentAsset)) {
        throw new BadRequestException("Tất cả trang phục trong đơn phải được gán tài sản trước khi xuất kho.");
      }
      if ((booking.accessoryItems ?? []).some((acc) => !acc.accessoryAssetId)) {
        throw new BadRequestException("Tất cả phụ kiện trong đơn phải được gán tài sản trước khi xuất kho.");
      }
      for (const item of booking.items) {
        const asset = item.garmentAsset!;
        if (asset.garmentId !== item.garmentId || asset.garment_size_id !== item.garment_size_id) {
          throw new BadRequestException("Asset được gán không khớp với booking item.");
        }
        if (asset.status !== AssetStatus.reserved) {
          throw new BadRequestException(
            `Asset '${asset.assetCode}' không ở trạng thái hợp lệ để xuất kho (current: ${asset.status}).`,
          );
        }
      }

      if (dto.correctProductConfirmed !== true) {
        throw new BadRequestException("Cần xác nhận đúng sản phẩm, đúng size và đúng mã tài sản trước khi xuất kho.");
      }
      if (dto.conditionBeforeRental === "MAJOR_DAMAGE") {
        throw new BadRequestException("Không thể xuất kho giao vận chuyển khi sản phẩm có lỗi nặng.");
      }
      if (dto.conditionBeforeRental === "GOOD" && dto.noDefectConfirmed !== true) {
        throw new BadRequestException("Cần xác nhận sản phẩm không có lỗi trước khi xuất kho.");
      }
      if (dto.conditionBeforeRental === "MINOR_DAMAGE" && !dto.note?.trim()) {
        throw new BadRequestException("Cần mô tả lỗi nhẹ trước khi xuất kho giao vận chuyển.");
      }
      if (!dto.conditionImages?.length) {
        throw new BadRequestException("Cần ít nhất 1 ảnh/video bộ đồ & phụ kiện trước khi đóng gói giao vận chuyển.");
      }

      const garmentImages = assertOwnedEvidenceUrls(dto.conditionImages, {
        purpose: "handover",
        ownerId: actorId,
      });
      const packagingImages = dto.packagingImages?.length
        ? assertOwnedEvidenceUrls(dto.packagingImages, { purpose: "handover", ownerId: actorId })
        : [];

      const now = new Date();
      const deliverySnapshot = readBookingDeliverySnapshot(booking);
      const savedEvidence =
        booking.conditionImages && !Array.isArray(booking.conditionImages) && typeof booking.conditionImages === "object"
          ? (booking.conditionImages as Record<string, unknown>)
          : {};
      const preparedBy = dto.preparedBy?.trim() || "Nhân viên kho";
      const carrierName = dto.carrierName?.trim() || null;
      const trackingCode = dto.trackingCode?.trim() || null;
      const preparedNote = dto.note?.trim() || null;

      const evidence = {
        ...(Array.isArray(savedEvidence.history) ? { history: savedEvidence.history } : {}),
        images: garmentImages,
        packagingImages,
        checklist: {
          correctProduct: true,
          noDefectBeforeRental: dto.noDefectConfirmed ?? false,
          customerAgreed: false,
        },
        preparedBy,
        preparedAt: now.toISOString(),
        carrierName,
        trackingCode,
        deliveredBy: carrierName,
        receivedBy: null,
        receiverPhone: null,
        preparedNote,
        note: preparedNote,
      };

      const nextStatus: BookingStatus = BookingStatus.delivering;
      const claimed = await tx.booking.updateMany({
        where: { id, status: booking.status },
        data: {
          status: nextStatus,
          handoverStatus: "PENDING",
          conditionBeforeRental: dto.conditionBeforeRental,
          conditionImages: evidence as Prisma.InputJsonValue,
        },
      });
      if (claimed.count !== 1) throw new ConflictException("Booking status was already changed by another request.");

      await tx.deliveryRecord.create({
        data: {
          bookingId: id,
          method: "delivery",
          addressSnapshot: deliverySnapshot ? JSON.stringify(deliverySnapshot) : null,
          deliveredAt: now,
          carrierName,
          trackingCode,
          note: preparedNote,
        },
      });
      await tx.bookingStatusHistory.create({
        data: {
          bookingId: id,
          fromStatus: booking.status,
          toStatus: nextStatus,
          changedBy: actorId,
          note: [
            "Đã lập biên bản xuất kho & bàn giao cho đơn vị vận chuyển (chờ xác nhận giao khách).",
            carrierName ? `ĐVVC: ${carrierName}` : null,
            trackingCode ? `Mã vận đơn: ${trackingCode}` : null,
            preparedNote,
          ]
            .filter(Boolean)
            .join(" "),
        },
      });
      return tx.booking.findUniqueOrThrow({ where: { id }, include: includeFull });
    });
    this.realtime.bookingChanged({ id: updated.id, bookingId: updated.id, status: updated.status });
    this.realtime.bookingChangedForCustomer(updated.customerId, {
      id: updated.id,
      bookingId: updated.id,
      status: updated.status,
    });
    return ok(this.serializeBooking(updated));
  }

  async markReturned(id: string, dto: MarkDeliveryDto, actorId: string) {
    const updated = await this.prisma.runSerializable(async (tx) => {
      const booking = await tx.booking.findUnique({
        where: { id },
        include: {
          deliveryAddress: true,
          deliveryRecords: { orderBy: { createdAt: "desc" } },
          items: { include: { garmentAsset: true } },
          complaints: {
            where: {
              status: { in: ["awaiting_return", "under_review"] },
              resolutionOption: { not: "exchange" },
            },
            select: { id: true },
          },
        },
      });
      if (!booking) throw new NotFoundException("Booking not found.");
      const isDeliveringComplaintReturn =
        booking.status === BookingStatus.delivering && booking.complaints.length > 0;
      if (
        booking.status !== BookingStatus.renting &&
        booking.status !== BookingStatus.overdue &&
        !isDeliveringComplaintReturn
      ) {
        throw new ConflictException("Đơn không ở trạng thái có thể ghi nhận trả đồ.");
      }
      const deliverySnapshot = readBookingDeliverySnapshot(booking);
      const packageReceipt = this.buildReturnPackageReceipt(booking.pickupMethod, dto, actorId);
      if (isDeliveringComplaintReturn) {
        const assetIds = booking.items
          .map((item) => item.garmentAssetId)
          .filter((assetId): assetId is string => Boolean(assetId));
        if (assetIds.length > 0) {
          await tx.garmentAsset.updateMany({
            where: { id: { in: assetIds }, status: { in: [AssetStatus.reserved, AssetStatus.rented] } },
            data: { status: AssetStatus.inspection_pending },
          });
        }
        await transitionAccessoryBookingAssets(tx, id, [AssetStatus.rented, AssetStatus.available, AssetStatus.reserved], AssetStatus.inspection_pending);
      } else {
        await transitionBookingAssets(tx, id, AssetStatus.rented, AssetStatus.inspection_pending);
        await transitionAccessoryBookingAssets(tx, id, [AssetStatus.rented, AssetStatus.available], AssetStatus.inspection_pending);
      }
      const claimed = await tx.booking.updateMany({ where: { id, status: booking.status }, data: { status: BookingStatus.returned } });
      if (claimed.count !== 1) throw new ConflictException("Booking status was already changed by another request.");
      await this.applyOverdueFeeTx(tx, id);
      const existingPendingReturn = booking.deliveryRecords.find(
        (record) => record.method === "return" && !record.receivedAt,
      );
      if (existingPendingReturn) {
        await tx.deliveryRecord.update({
          where: { id: existingPendingReturn.id },
          data: {
            receivedAt: new Date(),
            note: dto.note?.trim() || existingPendingReturn.note,
            ...(packageReceipt ?? {}),
          },
        });
      } else {
        await tx.deliveryRecord.create({
          data: {
            bookingId: id,
            method: "return",
            addressSnapshot: deliverySnapshot ? JSON.stringify(deliverySnapshot) : null,
            receivedAt: new Date(),
            note: dto.note?.trim() || null,
            ...(packageReceipt ?? {}),
          },
        });
      }
      await tx.bookingStatusHistory.create({ data: { bookingId: id, fromStatus: booking.status, toStatus: BookingStatus.returned, changedBy: actorId, note: [dto.note?.trim() || "Đã nhận lại trang phục.", packageReceipt ? `Biên bản nhận kiện: ${RETURN_PACKAGE_CONDITION_LABELS[packageReceipt.packageCondition]} (${packageReceipt.packageImages.length} ảnh).` : null].filter(Boolean).join(" ") } });
      return tx.booking.findUniqueOrThrow({ where: { id }, include: { items: true, deliveryAddress: true, deliveryRecords: { orderBy: { createdAt: "desc" } } } });
    });
    this.realtime.bookingChanged({ id: updated.id, bookingId: updated.id, status: updated.status });
    this.realtime.bookingChangedForCustomer(updated.customerId, {
      id: updated.id,
      bookingId: updated.id,
      status: updated.status,
    });
    this.realtime.assetChanged({ bookingId: updated.id });
    return ok(this.serializeBooking(updated));
  }

  /**
   * Nhân viên xác nhận đã thu hồi mẫu cũ từ yêu cầu đổi mẫu (khiếu nại giao nhận).
   * Không làm thay đổi trạng thái đơn đang giao/đang thuê mẫu mới; chỉ chốt nhận kiện mẫu cũ và đóng khiếu nại.
   */
  async confirmExchangeReturn(id: string, dto: MarkDeliveryDto, actorId: string) {
    const updated = await this.prisma.runSerializable(async (tx) => {
      const booking = await tx.booking.findUnique({
        where: { id },
        include: {
          deliveryAddress: true,
          deliveryRecords: { orderBy: { createdAt: "desc" } },
          items: { include: { garment_sizes: { include: { garments: true } }, garmentAsset: true } },
          complaints: {
            where: {
              resolutionOption: "exchange",
              status: { in: ["awaiting_return", "under_review"] },
            },
            orderBy: { createdAt: "desc" },
          },
          incidents: {
            where: { reason: { in: ["complaint_shop_fault", "complaint_exchange"] } },
            orderBy: { detectedAt: "desc" },
            take: 5,
          },
        },
      });
      if (!booking) throw new NotFoundException("Booking not found.");
      if (booking.complaints.length === 0) {
        throw new ConflictException("Đơn không có yêu cầu thu hồi mẫu cũ đang chờ xử lý.");
      }

      const deliverySnapshot = readBookingDeliverySnapshot(booking);
      const packageReceipt = this.buildReturnPackageReceipt(booking.pickupMethod, dto, actorId);
      const now = new Date();
      const existingPendingExchangeReturn =
        booking.deliveryRecords.find((record) => record.method === "exchange_return" && !record.receivedAt) ??
        booking.deliveryRecords.find((record) => record.method === "return" && !record.receivedAt);

      if (existingPendingExchangeReturn) {
        await tx.deliveryRecord.update({
          where: { id: existingPendingExchangeReturn.id },
          data: {
            receivedAt: now,
            note: dto.note?.trim() || existingPendingExchangeReturn.note,
            ...(packageReceipt ?? {}),
          },
        });
      } else {
        await tx.deliveryRecord.create({
          data: {
            bookingId: id,
            method: "exchange_return",
            addressSnapshot: deliverySnapshot ? JSON.stringify(deliverySnapshot) : null,
            receivedAt: now,
            note: dto.note?.trim() || "Đã thu hồi mẫu cũ từ yêu cầu đổi mẫu.",
            ...(packageReceipt ?? {}),
          },
        });
      }

      const complaintIds = booking.complaints.map((c) => c.id);
      await tx.bookingComplaint.updateMany({
        where: { id: { in: complaintIds } },
        data: {
          status: "resolved",
          resolvedBy: actorId,
          resolvedAt: now,
          updatedAt: now,
        },
      });

      await tx.bookingStatusHistory.create({
        data: {
          bookingId: id,
          fromStatus: booking.status,
          toStatus: booking.status,
          changedBy: actorId,
          note: [
            dto.note?.trim() || "Đã thu hồi mẫu cũ của yêu cầu đổi mẫu.",
            packageReceipt
              ? `Biên bản nhận kiện: ${RETURN_PACKAGE_CONDITION_LABELS[packageReceipt.packageCondition]} (${packageReceipt.packageImages.length} ảnh).`
              : null,
          ]
            .filter(Boolean)
            .join(" "),
        },
      });

      return tx.booking.findUniqueOrThrow({
        where: { id },
        include: {
          items: { include: { garment_sizes: { include: { garments: true } }, garmentAsset: true } },
          payments: true,
          deliveryAddress: true,
          deliveryRecords: { orderBy: { createdAt: "desc" } },
          complaints: { orderBy: { createdAt: "desc" } },
          incidents: {
            where: { reason: { in: ["complaint_shop_fault", "complaint_exchange"] } },
            orderBy: { detectedAt: "desc" },
            take: 5,
          },
        },
      });
    });

    this.realtime.bookingChanged({ id: updated.id, bookingId: updated.id, status: updated.status });
    this.realtime.bookingChangedForCustomer(updated.customerId, {
      id: updated.id,
      bookingId: updated.id,
      status: updated.status,
    });
    this.realtime.assetChanged({ bookingId: updated.id });
    return ok(this.serializeBooking(updated));
  }

  /**
   * Biên bản nhận kiện hàng trả (Lớp 2.5) — bắt buộc với đơn giao tận nơi.
   * Nhân viên chụp kiện CHƯA MỞ khi nhận từ đơn vị vận chuyển, để sau này phân định
   * hư hỏng do khách, do vận chuyển hay phát sinh tại shop. Khách mang trả trực tiếp
   * tại quầy (`in_person`) thì không cần ảnh kiện vì đồng kiểm tại chỗ.
   */
  private buildReturnPackageReceipt(pickupMethod: string | null | undefined, dto: MarkDeliveryDto, actorId: string) {
    if (pickupMethod !== "delivery") return null;
    const condition = dto.packageCondition;
    if (!condition) {
      throw new BadRequestException(
        "Đơn giao tận nơi: vui lòng lập biên bản nhận kiện (tình trạng kiện hàng khi về shop) trước khi ghi nhận trả đồ.",
      );
    }
    const packageImages = dto.packageImages?.length
      ? assertOwnedEvidenceUrls(dto.packageImages, { purpose: "return-package", ownerId: actorId })
      : [];
    if (condition !== "in_person" && packageImages.length < RETURN_PACKAGE_MIN_IMAGES) {
      throw new BadRequestException(
        `Cần ít nhất ${RETURN_PACKAGE_MIN_IMAGES} ảnh kiện hàng CHƯA MỞ (tem/nhãn vận đơn và toàn cảnh kiện) để bảo vệ quyền lợi khách và shop.`,
      );
    }
    return {
      packageCondition: condition,
      packageImages,
      packageCheckedBy: actorId,
      packageCheckedAt: new Date(),
    };
  }

  /**
   * Khách hàng gửi bằng chứng ảnh trang phục + gói hàng trước khi gửi trả qua vận chuyển (Lớp 2).
   * Tách biệt với ảnh kiểm tra tại shop (Lớp 3) để phân định lỗi khách hay lỗi vận chuyển.
   */
  async submitReturnEvidence(
    bookingId: string,
    dto: SubmitReturnDto,
    actor: Pick<AuthenticatedUser, "id" | "role">,
  ) {
    const returnImages = assertOwnedEvidenceUrls(dto.returnImages, {
      purpose: "return-evidence",
      ownerId: actor.id,
    });

    const updated = await this.prisma.runSerializable(async (tx) => {
      const booking = await tx.booking.findUnique({
        where: { id: bookingId },
        include: {
          deliveryAddress: true,
          deliveryRecords: { orderBy: { createdAt: "desc" } },
          items: { include: { garment_sizes: { include: { garments: true } }, garmentAsset: true } },
          complaints: {
            where: { status: { in: ["open", "awaiting_return", "under_review"] } },
            select: { id: true, status: true, resolutionOption: true },
          },
        },
      });
      if (!booking) throw new NotFoundException("Booking not found.");
      if (actor.role === AppRole.customer && booking.customerId !== actor.id) {
        throw new ForbiddenException("Bạn không có quyền thao tác trên đơn thuê này.");
      }

      const canSubmit =
        booking.status === BookingStatus.renting ||
        booking.status === BookingStatus.overdue ||
        ((booking.status === BookingStatus.delivering || booking.status === BookingStatus.ready_for_pickup) &&
          booking.complaints.length > 0);
      if (!canSubmit) {
        throw new BadRequestException(
          "Chỉ có thể gửi ảnh trả hàng khi đơn đang thuê, quá hạn hoặc đang chờ hoàn trả do khiếu nại.",
        );
      }

      const activeExchangeComplaint = booking.complaints.find((c) => c.resolutionOption === "exchange");
      const targetMethod = activeExchangeComplaint ? "exchange_return" : "return";
      const existingPendingReturn = booking.deliveryRecords.find(
        (record) => record.method === targetMethod && !record.receivedAt,
      );
      const deliverySnapshot = readBookingDeliverySnapshot(booking);
      const now = new Date();

      if (existingPendingReturn) {
        await tx.deliveryRecord.update({
          where: { id: existingPendingReturn.id },
          data: {
            returnImages,
            customerSubmittedAt: now,
            carrierName: dto.carrierName?.trim() || null,
            trackingCode: dto.trackingCode?.trim() || null,
            note: dto.note?.trim() || existingPendingReturn.note,
          },
        });
      } else {
        await tx.deliveryRecord.create({
          data: {
            bookingId,
            method: targetMethod,
            addressSnapshot: deliverySnapshot ? JSON.stringify(deliverySnapshot) : null,
            returnImages,
            customerSubmittedAt: now,
            carrierName: dto.carrierName?.trim() || null,
            trackingCode: dto.trackingCode?.trim() || null,
            note:
              dto.note?.trim() ||
              (activeExchangeComplaint
                ? "Khách đã gửi ảnh bằng chứng trước khi hoàn trả mẫu cũ (đổi mẫu)."
                : "Khách đã gửi ảnh bằng chứng trước khi hoàn trả."),
          },
        });
      }

      const awaitingReturnIds = booking.complaints
        .filter((c) => c.status === "awaiting_return")
        .map((c) => c.id);
      if (awaitingReturnIds.length > 0) {
        await tx.bookingComplaint.updateMany({
          where: { id: { in: awaitingReturnIds } },
          data: { status: "under_review", updatedAt: now },
        });
      }

      await tx.bookingStatusHistory.create({
        data: {
          bookingId,
          fromStatus: booking.status,
          toStatus: booking.status,
          changedBy: actor.id,
          note: `${activeExchangeComplaint ? "Khách gửi" : "Khách gửi"} ${returnImages.length} ảnh bằng chứng trả ${activeExchangeComplaint ? "mẫu cũ (đổi mẫu)" : "đồ"}${dto.trackingCode ? ` (Mã vận đơn: ${dto.trackingCode.trim()})` : ""}.`,
        },
      });

      return tx.booking.findUniqueOrThrow({
        where: { id: bookingId },
        include: {
          items: { include: { garment_sizes: { include: { garments: true } }, garmentAsset: true } },
          payments: true,
          deliveryAddress: true,
          deliveryRecords: { orderBy: { createdAt: "desc" } },
          complaints: { orderBy: { createdAt: "desc" } },
          incidents: {
            where: { reason: { in: ["complaint_shop_fault", "complaint_exchange"] } },
            orderBy: { detectedAt: "desc" },
            take: 5,
          },
        },
      });
    });

    this.realtime.bookingChanged({ id: updated.id, bookingId: updated.id, status: updated.status });
    this.realtime.bookingChangedForCustomer(updated.customerId, {
      id: updated.id,
      bookingId: updated.id,
      status: updated.status,
    });
    return ok(this.serializeBooking(updated));
  }

  async getDeliveryMap() {
    const bookings = await this.prisma.booking.findMany({
      where: {
        pickupMethod: "delivery",
        status: { in: [BookingStatus.ready_for_pickup, BookingStatus.delivering, BookingStatus.renting] },
      },
      orderBy: { rentalStartDate: "asc" },
      take: 100,
      include: {
        deliveryAddress: true,
        deliveryRecords: { orderBy: { createdAt: "desc" } },
        customer: { select: { profile: { select: { fullName: true, phone: true } } } },
        items: {
          include: { garment_sizes: { include: { garments: true } } },
        },
      },
    });

    const points = bookings
      .map((b) => ({ booking: b, snapshot: readBookingDeliverySnapshot(b) }))
      .filter(({ snapshot }) => snapshot?.latitude != null && snapshot?.longitude != null)
      .map(({ booking: b, snapshot }) => ({
        bookingId: b.id,
        customerName: b.customer?.profile?.fullName ?? snapshot?.receiverName ?? "—",
        customerPhone: b.customer?.profile?.phone ?? snapshot?.phone ?? "—",
        status: b.status,
        address: [
          snapshot?.line1,
          snapshot?.ward,
          snapshot?.district,
          snapshot?.city,
        ]
          .filter(Boolean)
          .join(", "),
        latitude: Number(snapshot!.latitude),
        longitude: Number(snapshot!.longitude),
        garmentNames: b.items.map((i) => i.garment_sizes?.garments?.name ?? "—").join(", "),
        rentalStartDate: b.rentalStartDate.toISOString().slice(0, 10),
        rentalEndDate: b.rentalEndDate.toISOString().slice(0, 10),
      }));

    return ok(points);
  }

  async getDeliveryTrack(customerId: string, id: string, role?: string) {
    const isStaffOrHigher = ["staff", "manager_owner", "admin"].includes(role ?? "");
    const booking = await this.prisma.booking.findFirst({
      where: isStaffOrHigher ? { id } : { id, customerId },
      include: { deliveryAddress: true, deliveryRecords: { orderBy: { createdAt: "desc" } } },
    });

    if (!booking) throw new NotFoundException("Booking not found.");
    if (booking.pickupMethod !== "delivery") {
      return ok(null);
    }
    const deliverySnapshot = readBookingDeliverySnapshot(booking);
    if (!deliverySnapshot?.latitude || !deliverySnapshot?.longitude) {
      return ok(null);
    }

    const storeLatSetting = await this.prisma.systemSetting.findUnique({ where: { key: "store_lat" } });
    const storeLngSetting = await this.prisma.systemSetting.findUnique({ where: { key: "store_lng" } });
    const storeLat = Number((storeLatSetting?.value as any)?.value) || 15.967945;
    const storeLng = Number((storeLngSetting?.value as any)?.value) || 108.260727;

    const customerLat = Number(deliverySnapshot.latitude);
    const customerLng = Number(deliverySnapshot.longitude);

    // Determine real delivery status from DeliveryRecord milestones
    // (no simulated GPS — real location tracking not yet implemented)
    const deliveryRecord = booking.deliveryRecords.find((r) => r.method === "delivery");
    const isHandoverConfirmed = booking.handoverStatus === "CONFIRMED";
    const hasDeliveredAt = Boolean(deliveryRecord?.deliveredAt);

    let status: "preparing" | "in_transit" | "delivered";
    if (isHandoverConfirmed) {
      status = "delivered";
    } else if (hasDeliveredAt) {
      status = "in_transit";
    } else {
      status = "preparing";
    }

    return ok({
      bookingId: booking.id,
      status,
      /** GPS tracking is not available. Positions below are store and customer
       * destination only; shipper real-time location is not tracked. */
      shipperLocationAvailable: false,
      storeLat,
      storeLng,
      customerLat,
      customerLng,
      deliveredAt: deliveryRecord?.deliveredAt?.toISOString() ?? null,
      handoverConfirmed: isHandoverConfirmed,
      customerName: deliverySnapshot.receiverName,
      customerAddress: [
        deliverySnapshot.line1,
        deliverySnapshot.ward,
        deliverySnapshot.district,
        deliverySnapshot.city,
      ]
        .filter(Boolean)
        .join(", "),
    });
  }

  async advanceStatus(
    id: string,
    dto: UpdateBookingStatusDto,
    changedBy?: string,
    options?: { historyNote?: string },
  ) {
    let notificationCustomerId: string | null = null;
    let notificationTargetStatus: BookingStatus | null = null;
    let notifyManagerConfirmed = false;

    const updated = await this.prisma.runSerializable(async (tx) => {
      const booking = await tx.booking.findUnique({
        where: { id },
        include: {
          items: true,
          payments: true,
          penalties: true,
        },
      });
      if (!booking) throw new NotFoundException("Booking not found.");

      if (
        dto.status === BookingStatus.renting &&
        booking.handoverStatus !== "CONFIRMED"
      ) {
        throw new BadRequestException(
          "Vui lòng xác nhận bàn giao trước khi chuyển đơn sang trạng thái đang thuê.",
        );
      }

      if (dto.status === BookingStatus.returned && booking.pickupMethod === "delivery") {
        throw new BadRequestException(
          "Đơn giao tận nơi phải ghi nhận trả đồ kèm biên bản nhận kiện (nút \"Ghi nhận đã trả đồ\").",
        );
      }

      const allowed = STAFF_ALLOWED_TRANSITIONS[booking.status];
      if (!allowed?.includes(dto.status)) {
        throw new BadRequestException(`Cannot transition from '${booking.status}' to '${dto.status}'.`);
      }

      if (ASSET_REQUIRED_STATUSES.includes(dto.status)) {
        const itemCount = booking.items.length;
        const assignedCount = booking.items.filter((i) => Boolean(i.garmentAssetId)).length;
        if (itemCount === 0 || assignedCount < itemCount) {
          throw new BadRequestException(
            `All booking items must have an assigned asset before transitioning to '${dto.status}'. (${assignedCount}/${itemCount})`,
          );
        }
        const accessoryItems = await tx.bookingAccessoryItem.findMany({
          where: { bookingId: id },
          select: { id: true, accessoryAssetId: true },
        });
        const unassignedAccessories = accessoryItems.filter((a) => !a.accessoryAssetId).length;
        if (unassignedAccessories > 0) {
          throw new BadRequestException(
            `All booking accessories must have an assigned asset before transitioning to '${dto.status}'. (${unassignedAccessories} chưa gán)`,
          );
        }
      }

      if (dto.status === BookingStatus.completed && booking.status === BookingStatus.inspection_pending) {
        throw new BadRequestException("Cannot directly complete a booking during inspection.");
      }

      if (dto.status === BookingStatus.paid) {
        throw new BadRequestException("Cannot manually set booking to 'paid'. Use the mark-paid endpoint.");
      }

      const alreadyPaid = booking.payments.some((p) => p.status === PaymentStatus.paid);
      const skipAwaitingPayment = dto.status === BookingStatus.awaiting_payment && alreadyPaid;
      const targetStatus = skipAwaitingPayment ? BookingStatus.paid : dto.status;
      const assetIds = booking.items
        .map((item) => item.garmentAssetId)
        .filter((assetId): assetId is string => Boolean(assetId));

      if (targetStatus === BookingStatus.preparing) await claimBookingAssets(tx, id);
      if (targetStatus === BookingStatus.renting) {
        await transitionBookingAssets(tx, id, AssetStatus.reserved, AssetStatus.rented);
        await transitionAccessoryBookingAssets(tx, id, [AssetStatus.reserved, AssetStatus.available], AssetStatus.rented);
      }
      if (targetStatus === BookingStatus.returned) {
        await transitionBookingAssets(tx, id, AssetStatus.rented, AssetStatus.inspection_pending);
        await transitionAccessoryBookingAssets(tx, id, [AssetStatus.rented, AssetStatus.available], AssetStatus.inspection_pending);
      }
      const isCancelling = targetStatus === BookingStatus.cancelled;
      // §8.2: void credit → release asset → refund → voucher → cancelled + history,
      // dùng chung với `cancel()` và Manager cancel. `cancelBookingTx` tự ghi status +
      // history; nhánh cancelled bỏ qua bước updateMany/history bên dưới.
      if (isCancelling) {
        const cancelled = await cancelBookingTx(tx, {
          bookingId: id,
          fromStatus: booking.status,
          actorId: changedBy,
          reason: dto.note ?? options?.historyNote ?? "Hủy đơn",
          vouchers: this.vouchers,
        });
        if (!cancelled) throw new ConflictException("Booking status was already changed by another request.");
      }
      if (targetStatus === BookingStatus.rejected) {
        await releaseBookingAssets(tx, id);
        await ensureCancellationRefunds(tx, id, changedBy, dto.note);
      }
      // Nhân viên đã xử lý đơn chờ xác nhận → bỏ hạn giữ chỗ tạm lúc tạo đơn, để
      // cron không huỷ ngay đơn vừa được duyệt. Đơn nhận tại cửa hàng chuyển sang chờ
      // thanh toán thì có hạn 2 giờ mới.
      if (!isCancelling) {
        // Đơn QR chưa trả tiền (vd. khách mất mạng khi chuyển sang PayOS): duyệt đơn KHÔNG
        // được xoá hạn giữ chỗ, nếu không đơn sẽ kẹt mãi ở trạng thái chưa thanh toán mà
        // nhân viên cũng không thể ghi nhận tiền. Giữ hạn cũ, hoặc cấp lại một khung giữ
        // chỗ mới nếu hạn cũ đã qua, để khách có thời gian thanh toán lại.
        const awaitingOnlinePayment =
          booking.paymentMethod === "qr_code" &&
          !alreadyPaid &&
          (targetStatus === BookingStatus.confirmed || targetStatus === BookingStatus.awaiting_payment);
        const onlineHoldUntil =
          booking.paymentDueAt && booking.paymentDueAt.getTime() > Date.now()
            ? booking.paymentDueAt
            : new Date(Date.now() + ONLINE_PAYMENT_HOLD_MS);
        const paymentDueAtUpdate =
          targetStatus === BookingStatus.awaiting_payment && booking.pickupMethod === "store_pickup"
            ? { paymentDueAt: new Date(Date.now() + STORE_PICKUP_PAYMENT_WINDOW_MS) }
            : awaitingOnlinePayment
              ? { paymentDueAt: onlineHoldUntil }
              : targetStatus === BookingStatus.paid || booking.status === BookingStatus.pending_confirmation
                ? { paymentDueAt: null }
                : {};
        const claimedBooking = await tx.booking.updateMany({
          where: { id, status: booking.status },
          data: {
            status: targetStatus,
            ...paymentDueAtUpdate,
            ...(dto.note ? { note: dto.note } : {}),
          },
        });
        if (claimedBooking.count !== 1) {
          throw new ConflictException("Booking status was already changed by another request.");
        }
      }

      if (assetIds.length > 0) {
        if (targetStatus === BookingStatus.returned) {
          await this.applyOverdueFeeTx(tx, booking.id);
        }
        if (targetStatus === BookingStatus.inspection_pending) {
          const pendingAssets = await tx.garmentAsset.count({
            where: { id: { in: assetIds }, status: AssetStatus.inspection_pending },
          });
          if (pendingAssets !== assetIds.length) {
            throw new ConflictException("Some assets are not ready for inspection.");
          }
        }
      }

      if (targetStatus === BookingStatus.rejected) {
        await this.vouchers?.releaseForBooking(tx, id);
      }

      if (!isCancelling) {
        await tx.bookingStatusHistory.create({
          data: {
            bookingId: id,
            fromStatus: booking.status,
            toStatus: targetStatus,
            changedBy: changedBy ?? null,
            note: dto.note ?? options?.historyNote ??
              (skipAwaitingPayment ? "Đã thanh toán online trước — bỏ qua bước chờ thanh toán" : null),
          },
        });
      }

      const saved = await tx.booking.findUnique({
        where: { id },
        include: {
          items: {
            include: {
              garment_sizes: { include: { garments: true } },
              garmentAsset: true,
            },
          },
          accessoryItems: {
            include: {
              accessory: true,
              accessoryAsset: true,
              bookingItem: true,
            },
          },
          payments: true,
          deliveryRecords: { orderBy: { createdAt: "desc" } },
        },
      });
      if (!saved) throw new NotFoundException("Booking not found.");

      notificationCustomerId = booking.customerId;
      notificationTargetStatus = targetStatus;
      notifyManagerConfirmed = targetStatus === BookingStatus.confirmed;
      return saved;
    });

    if (notificationCustomerId && notificationTargetStatus) {
      await this.notificationsService.sendBookingNotification({
        userId: notificationCustomerId,
        templateKey: "booking.status_changed",
        bookingId: updated.id,
        garmentName: updated.items[0]?.garment_sizes?.garments?.name ?? null,
        startDate: updated.rentalStartDate.toISOString().slice(0, 10),
        endDate: updated.rentalEndDate.toISOString().slice(0, 10),
        statusLabel: BOOKING_STATUS_LABELS[notificationTargetStatus] ?? notificationTargetStatus,
        note: dto.note ?? null,
      });
    }

    if (notifyManagerConfirmed) {
      await this.notificationsService.notifyStaffBooking({
        templateKey: "booking.staff.confirmed",
        bookingId: updated.id,
        customerName: await this.resolveCustomerName(updated.customerId),
        garmentName: updated.items[0]?.garment_sizes?.garments?.name ?? null,
        roles: [AppRole.manager_owner],
      });
    }

    this.realtime.bookingChanged({
      id: updated.id,
      bookingId: updated.id,
      status: updated.status,
    });
    this.realtime.assetChanged({ bookingId: updated.id });
    if (notificationCustomerId) {
      this.realtime.bookingChangedForCustomer(notificationCustomerId, {
        id: updated.id,
        bookingId: updated.id,
        status: updated.status,
      });
    }

    // Đơn vừa xác nhận/đổi trạng thái: kiểm tra sự cố ngay (ngoài tx).
    await this.evaluateIncidentsQuietly(updated.id);

    return ok(this.serializeBooking(updated));
  }

  async assignAsset(
    bookingId: string,
    itemId: string,
    dto: AssignAssetDto,
    staffId?: string,
    options?: { auto?: boolean },
  ) {
    const assignableStatuses: BookingStatus[] = [
      BookingStatus.confirmed,
      BookingStatus.awaiting_payment,
      BookingStatus.paid,
      BookingStatus.preparing,
    ];
    let assignedAssetCode: string | null = null;

    await this.prisma.runSerializable(async (tx) => {
      const booking = await tx.booking.findUnique({
        where: { id: bookingId },
        include: { items: true },
      });
      if (!booking) throw new NotFoundException("Booking not found.");
      if (!assignableStatuses.includes(booking.status)) {
        throw new BadRequestException(
          `Không thể gán asset khi booking đang ở trạng thái '${booking.status}'.`,
        );
      }

      const item = booking.items.find((candidate) => candidate.id === itemId);
      if (!item) throw new NotFoundException("Booking item not found.");
      if (item.garmentAssetId) throw new BadRequestException("Item already has an assigned asset.");
      if (!item.garment_size_id) {
        throw new BadRequestException("Booking item chưa có size nên không thể gán asset an toàn.");
      }

      const asset = await tx.garmentAsset.findUnique({
        where: { id: dto.garmentAssetId },
      });
      if (!asset) throw new NotFoundException("Garment asset not found.");
      this.assertAssetRentable(asset.status);

      const bufferDays = await this.laundryBufferDays();
      await assertAssetScheduleAvailable(tx, {
        assetId: asset.id, bookingId, itemId,
        startDay: booking.rentalStartDate, endDay: booking.rentalEndDate,
        garmentId: item.garmentId, garmentSizeId: item.garment_size_id,
        laundryBufferDays: bufferDays,
      });

      await tx.bookingItem.update({
        where: { id: itemId },
        data: { garmentAssetId: dto.garmentAssetId },
      });
      await tx.bookingStatusHistory.create({
        data: {
          bookingId,
          fromStatus: booking.status,
          toStatus: booking.status,
          changedBy: staffId ?? null,
          note: options?.auto ? `Hệ thống tự động gán asset ${asset.assetCode}` : `Gán asset ${asset.assetCode}`,
        },
      });
      assignedAssetCode = asset.assetCode;
    });

    const updated = await this.prisma.booking.findUnique({
      where: { id: bookingId },
      include: {
        items: {
          include: {
            garment_sizes: { include: { garments: true } },
            garmentAsset: true,
          },
        },
        accessoryItems: {
          include: {
            accessory: true,
            accessoryAsset: true,
            bookingItem: true,
          },
        },
        deliveryRecords: { orderBy: { createdAt: "desc" } },
      },
    });
    if (!updated) throw new NotFoundException("Booking not found.");

    // Tự động gán gửi một thông báo tổng hợp cho cả đơn (xem autoAssignAssets).
    if (!options?.auto) {
      await this.notificationsService.notifyStaffBooking({
        templateKey: "booking.staff.asset_assigned",
        bookingId,
        garmentName: updated.items.find((i) => i.id === itemId)?.garment_sizes?.garments?.name ?? null,
        assetCode: assignedAssetCode,
      });
    }

    return ok(this.serializeBooking(updated));
  }

  /**
   * Gán tài sản phụ kiện cụ thể cho 1 dòng phụ kiện trong booking.
   * Mirror của assignAsset nhưng cho accessory_assets (qua booking_accessory_items).
   */
  async assignAccessoryAsset(
    bookingId: string,
    accessoryItemId: string,
    dto: AssignAccessoryAssetDto,
    staffId?: string,
    options?: { auto?: boolean },
  ) {
    const assignableStatuses: BookingStatus[] = [
      BookingStatus.confirmed,
      BookingStatus.awaiting_payment,
      BookingStatus.paid,
      BookingStatus.preparing,
    ];
    let assignedAssetCode: string | null = null;

    await this.prisma.runSerializable(async (tx) => {
      const booking = await tx.booking.findUnique({
        where: { id: bookingId },
        include: { accessoryItems: true },
      });
      if (!booking) throw new NotFoundException("Booking not found.");
      if (!assignableStatuses.includes(booking.status)) {
        throw new BadRequestException(
          `Không thể gán asset khi booking đang ở trạng thái '${booking.status}'.`,
        );
      }

      const accessoryItem = booking.accessoryItems.find((candidate) => candidate.id === accessoryItemId);
      if (!accessoryItem) throw new NotFoundException("Booking accessory item not found.");
      if (accessoryItem.accessoryAssetId) throw new BadRequestException("Accessory item already has an assigned asset.");

      const asset = await tx.accessory_assets.findUnique({
        where: { id: dto.accessoryAssetId },
      });
      if (!asset) throw new NotFoundException("Accessory asset not found.");
      this.assertAssetRentable(asset.status);

      const bufferDays = await this.laundryBufferDays();
      await assertAccessoryAssetScheduleAvailable(tx, {
        assetId: asset.id, bookingId, accessoryItemId,
        startDay: booking.rentalStartDate, endDay: booking.rentalEndDate,
        accessoryId: accessoryItem.accessoryId,
        laundryBufferDays: bufferDays,
      });

      // Dòng legacy có quantity > 1 (tạo trước khi tách theo đơn vị):
      // tách phần còn lại thành dòng mới để mỗi dòng luôn là 1 đơn vị / 1 asset.
      const legacyQty = accessoryItem.quantity ?? 1;
      const perUnitTotal = Number(accessoryItem.unitPrice ?? 0)
        * parseRentalDateRange(booking.rentalStartDate, booking.rentalEndDate).days;
      await tx.bookingAccessoryItem.update({
        where: { id: accessoryItemId },
        data: { quantity: 1, accessoryAssetId: dto.accessoryAssetId, rentalTotal: perUnitTotal },
      });
      if (legacyQty > 1) {
        await tx.bookingAccessoryItem.create({
          data: {
            bookingId,
            bookingItemId: accessoryItem.bookingItemId,
            accessoryId: accessoryItem.accessoryId,
            quantity: legacyQty - 1,
            unitPrice: accessoryItem.unitPrice ?? 0,
            isIncluded: accessoryItem.isIncluded ?? true,
            rentalTotal: perUnitTotal * (legacyQty - 1),
          },
        });
      }
      await tx.bookingStatusHistory.create({
        data: {
          bookingId,
          fromStatus: booking.status,
          toStatus: booking.status,
          changedBy: staffId ?? null,
          note: options?.auto ? `Hệ thống tự động gán accessory asset ${asset.asset_code}` : `Gán accessory asset ${asset.asset_code}`,
        },
      });
      assignedAssetCode = asset.asset_code;
    });

    const updated = await this.prisma.booking.findUnique({
      where: { id: bookingId },
      include: {
        items: {
          include: {
            garment_sizes: { include: { garments: true } },
            garmentAsset: true,
          },
        },
        accessoryItems: {
          include: {
            accessory: true,
            accessoryAsset: true,
            bookingItem: true,
          },
        },
        deliveryRecords: { orderBy: { createdAt: "desc" } },
      },
    });
    if (!updated) throw new NotFoundException("Booking not found.");

    if (!options?.auto) {
      await this.notificationsService.notifyStaffBooking({
        templateKey: "booking.staff.asset_assigned",
        bookingId,
        garmentName: null,
        assetCode: assignedAssetCode,
      });
    }

    return ok(this.serializeBooking(updated));
  }

  // ── Tự động hoá vận hành: gán áo thật & chuyển sang chuẩn bị ──────────────

  /**
   * Tự gán áo/phụ kiện thật còn thiếu cho một đơn. Mỗi món thử lần lượt các
   * ứng viên đã xếp hạng (rankAssetCandidates) qua đúng luồng gán tay
   * (assignAsset/assignAccessoryAsset), nên mọi kiểm tra trùng lịch, đúng size,
   * đúng mẫu vẫn chạy trong transaction Serializable. Món nào không còn ứng viên
   * hợp lệ thì để lại cho manager xử lý.
   */
  async autoAssignAssets(bookingId: string) {
    const booking = await this.prisma.booking.findUnique({
      where: { id: bookingId },
      include: {
        items: { include: { garment_sizes: { include: { garments: true } } } },
        accessoryItems: true,
      },
    });
    if (!booking) throw new NotFoundException("Booking not found.");
    if (!AUTO_ASSIGNABLE_STATUSES.includes(booking.status)) {
      throw new BadRequestException(`Không thể tự gán khi booking đang ở trạng thái '${booking.status}'.`);
    }

    const assignedCodes: string[] = [];
    const usedGarmentAssets = new Set(
      booking.items.map((item) => item.garmentAssetId).filter((id): id is string => Boolean(id)),
    );
    let missingItems = 0;
    const bufferDays = await this.laundryBufferDays();
    const minTurnaroundDays = Math.max(2, bufferDays + 1);

    for (const item of booking.items) {
      if (item.garmentAssetId) continue;
      if (!item.garment_size_id) {
        missingItems += 1;
        continue;
      }
      const rows = await this.prisma.garmentAsset.findMany({
        where: { garmentId: item.garmentId, garment_size_id: item.garment_size_id, status: { in: RENTABLE_ASSET_STATUSES } },
        select: {
          id: true,
          assetCode: true,
          status: true,
          bookingItems: { select: { booking: { select: { status: true, rentalStartDate: true, rentalEndDate: true } } } },
        },
      });
      const ranked = rankAssetCandidates(
        rows
          .filter((row) => !usedGarmentAssets.has(row.id))
          .map((row) => ({ id: row.id, code: row.assetCode, status: row.status, bookings: row.bookingItems.map((b) => b.booking) })),
        booking.rentalStartDate,
        { minTurnaroundDays },
      );
      const chosen = await this.tryCandidates(ranked, (assetId) =>
        this.assignAsset(bookingId, item.id, { garmentAssetId: assetId }, undefined, { auto: true }),
      );
      if (chosen) {
        usedGarmentAssets.add(chosen.id);
        assignedCodes.push(chosen.code);
      } else {
        missingItems += 1;
      }
    }

    const usedAccessoryAssets = new Set(
      booking.accessoryItems.map((row) => row.accessoryAssetId).filter((id): id is string => Boolean(id)),
    );
    // Dòng phụ kiện legacy có quantity > 1 được tách khi gán → quét lại vài lượt.
    const skippedAccessoryRows = new Set<string>();
    for (let pass = 0; pass < 5; pass += 1) {
      const pending = await this.prisma.bookingAccessoryItem.findMany({
        where: { bookingId, accessoryAssetId: null },
        select: { id: true, accessoryId: true },
      });
      const todo = pending.filter((row) => !skippedAccessoryRows.has(row.id));
      if (todo.length === 0) break;
      for (const row of todo) {
        const rows = await this.prisma.accessory_assets.findMany({
          where: { accessory_id: row.accessoryId, status: { in: RENTABLE_ASSET_STATUSES } },
          select: {
            id: true,
            asset_code: true,
            status: true,
            booking_accessory_items: { select: { booking: { select: { status: true, rentalStartDate: true, rentalEndDate: true } } } },
          },
        });
        const ranked = rankAssetCandidates(
          rows
            .filter((asset) => !usedAccessoryAssets.has(asset.id))
            .map((asset) => ({ id: asset.id, code: asset.asset_code, status: asset.status, bookings: asset.booking_accessory_items.map((b) => b.booking) })),
          booking.rentalStartDate,
          { minTurnaroundDays },
        );
        const chosen = await this.tryCandidates(ranked, (assetId) =>
          this.assignAccessoryAsset(bookingId, row.id, { accessoryAssetId: assetId }, undefined, { auto: true }),
        );
        if (chosen) {
          usedAccessoryAssets.add(chosen.id);
          assignedCodes.push(chosen.code);
        } else {
          skippedAccessoryRows.add(row.id);
        }
      }
    }
    const missingAccessories = await this.prisma.bookingAccessoryItem.count({
      where: { bookingId, accessoryAssetId: null },
    });

    if (assignedCodes.length > 0) {
      await this.notificationsService.notifyStaffBooking({
        templateKey: "booking.staff.asset_assigned",
        bookingId,
        garmentName: booking.items[0]?.garment_sizes?.garments?.name ?? null,
        assetCode: `${assignedCodes.join(", ")} (tự động)`,
        roles: [AppRole.manager_owner],
      });
      this.realtime.bookingChanged({ id: bookingId, bookingId, status: booking.status });
      this.realtime.assetChanged({ bookingId });
    }

    return ok({
      bookingId,
      assigned: assignedCodes,
      missingItems,
      missingAccessories,
      complete: missingItems === 0 && missingAccessories === 0,
    });
  }

  /** Thử gán từng ứng viên theo thứ tự; bỏ qua ứng viên bị luồng gán từ chối. */
  private async tryCandidates<T extends { id: string; code: string }>(
    candidates: T[],
    assign: (assetId: string) => Promise<unknown>,
  ): Promise<T | null> {
    for (const candidate of candidates) {
      try {
        await assign(candidate.id);
        return candidate;
      } catch (error) {
        if (error instanceof ConflictException || error instanceof BadRequestException || error instanceof NotFoundException) {
          continue;
        }
        throw error;
      }
    }
    return null;
  }

  /** Cron: tự gán áo cho các đơn sắp đến ngày thuê (trong AUTO_ASSIGN_LEAD_DAYS ngày). */
  async autoAssignUpcomingBookings() {
    const horizon = new Date(new Date(this.vnTodayStr()).getTime() + AUTO_ASSIGN_LEAD_DAYS * MS_PER_DAY);
    const bookings = await this.prisma.booking.findMany({
      where: {
        status: { in: AUTO_ASSIGNABLE_STATUSES },
        rentalStartDate: { lte: horizon },
        OR: [
          { items: { some: { garmentAssetId: null } } },
          { accessoryItems: { some: { accessoryAssetId: null } } },
        ],
      },
      select: { id: true },
      orderBy: { rentalStartDate: "asc" },
    });

    let assignedAssets = 0;
    const incomplete: string[] = [];
    for (const { id } of bookings) {
      try {
        const result = await this.autoAssignAssets(id);
        assignedAssets += result.data?.assigned.length ?? 0;
        if (!result.data?.complete) incomplete.push(id);
      } catch (error) {
        // Đơn vừa đổi trạng thái/bị huỷ giữa chừng → bỏ qua, lượt sau quét lại.
        if (error instanceof BadRequestException || error instanceof NotFoundException) continue;
        throw error;
      }
    }
    return ok({ scanned: bookings.length, assignedAssets, incompleteBookings: incomplete });
  }

  /**
   * Cron: đơn đã thanh toán, đủ áo/phụ kiện và còn ≤ 1 ngày tới ngày thuê thì tự
   * chuyển sang "Đang chuẩn bị" (giữ áo trong kho + báo khách). Đơn có áo chưa về
   * kho (đang thuê/giặt) sẽ bị từ chối an toàn và được thử lại ở lượt sau.
   */
  async autoPrepareUpcomingBookings() {
    const tomorrow = new Date(new Date(this.vnTodayStr()).getTime() + MS_PER_DAY);
    const bookings = await this.prisma.booking.findMany({
      where: {
        status: BookingStatus.paid,
        rentalStartDate: { lte: tomorrow },
        items: { some: {}, every: { garmentAssetId: { not: null } } },
        accessoryItems: { every: { accessoryAssetId: { not: null } } },
      },
      select: { id: true },
      orderBy: { rentalStartDate: "asc" },
    });

    const prepared: string[] = [];
    const waiting: string[] = [];
    for (const { id } of bookings) {
      try {
        await this.advanceStatus(id, { status: BookingStatus.preparing }, undefined, {
          historyNote: "Hệ thống tự chuyển sang Đang chuẩn bị — đơn đã thanh toán, đủ đồ và sắp đến ngày thuê",
        });
        prepared.push(id);
      } catch (error) {
        if (error instanceof ConflictException || error instanceof BadRequestException || error instanceof NotFoundException) {
          waiting.push(id);
          continue;
        }
        throw error;
      }
    }
    return ok({ scanned: bookings.length, prepared, waiting });
  }

  /** Include đầy đủ để serialize booking kèm phụ kiện sau các thao tác accessory. */
  private bookingDetailsInclude() {
    return {
      items: {
        include: {
          garment_sizes: { include: { garments: true } },
          garmentAsset: true,
        },
      },
      accessoryItems: {
        include: {
          accessory: true,
          accessoryAsset: true,
          bookingItem: true,
        },
      },
      deliveryRecords: { orderBy: { createdAt: "desc" } },
    } as const;
  }

  /**
   * Ghi nhận kiểm tra 1 dòng phụ kiện khi khách trả đồ.
   * Mirror garment inspection complete nhưng nhẹ: lưu kết quả lên dòng phụ kiện
   * + chuyển trạng thái accessory asset (không có session/findings riêng).
   */
  async inspectBookingAccessory(
    bookingId: string,
    accessoryItemId: string,
    dto: InspectBookingAccessoryDto,
    staffId?: string,
  ) {
    const nextStatus = ACCESSORY_CONDITION_TO_ASSET_STATUS[dto.conditionStatus];
    if (!nextStatus) throw new BadRequestException("Tình trạng kiểm tra không hợp lệ.");

    await this.prisma.runSerializable(async (tx) => {
      const booking = await tx.booking.findUnique({
        where: { id: bookingId },
        include: { accessoryItems: true },
      });
      if (!booking) throw new NotFoundException("Booking not found.");
      if (!ACCESSORY_INSPECTABLE_STATUSES.includes(booking.status)) {
        throw new BadRequestException(
          "Chỉ kiểm tra phụ kiện khi đơn đã trả đồ (returned / inspection_pending).",
        );
      }

      const accessoryItem = booking.accessoryItems.find((candidate) => candidate.id === accessoryItemId);
      if (!accessoryItem) throw new NotFoundException("Booking accessory item not found.");
      if (!accessoryItem.accessoryAssetId) {
        throw new BadRequestException("Dòng phụ kiện chưa được gán tài sản nên không thể kiểm tra.");
      }

      const asset = await tx.accessory_assets.findUnique({
        where: { id: accessoryItem.accessoryAssetId },
      });
      if (!asset) throw new NotFoundException("Accessory asset not found.");

      // Phạt: hư hỏng → phiếu phạt staff nhập; mất → tự lấy giá vốn của tài sản
      // được gán (purchase_cost, thiếu thì 0). Phạt cộng vào penaltyTotal nên tự
      // trừ khi hoàn cọc (deposit - penalty).
      let penaltyAmount = 0;
      if (dto.conditionStatus === "lost") {
        penaltyAmount = Number(asset.purchase_cost ?? 0);
      } else if (dto.conditionStatus === "damaged") {
        penaltyAmount = Math.max(0, Math.floor(dto.penaltyAmount ?? 0));
      }

      const note = dto.note?.trim() || null;
      const imageUrls = (dto.imageUrls ?? []).map((u) => u.trim()).filter(Boolean).slice(0, 5);
      if (imageUrls.length > 0 && staffId) {
        assertOwnedEvidenceUrls(imageUrls, { purpose: "handover", ownerId: staffId });
      }
      await tx.bookingAccessoryItem.update({
        where: { id: accessoryItemId },
        data: {
          conditionStatus: dto.conditionStatus,
          conditionNote: note,
          inspectedAt: new Date(),
          inspectedBy: staffId ?? null,
          penaltyAmount: penaltyAmount,
          conditionImages: imageUrls,
        },
      });
      if (asset.status !== nextStatus) {
        await tx.accessory_assets.update({
          where: { id: asset.id },
          data: { status: nextStatus },
        });
        await tx.accessory_asset_history.create({
          data: {
            asset_id: asset.id,
            action: "inspect",
            old_status: asset.status,
            new_status: nextStatus,
            note: note ?? `Kiểm tra trả đồ: ${dto.conditionStatus}`,
            created_by: staffId ?? null,
          },
        });
      }
      await tx.bookingStatusHistory.create({
        data: {
          bookingId,
          fromStatus: booking.status,
          toStatus: booking.status,
          changedBy: staffId ?? null,
          note: `Kiểm tra phụ kiện ${asset.asset_code}: ${dto.conditionStatus}`,
        },
      });
      if (penaltyAmount > 0) {
        const createdPenalty = await tx.penalty.create({
          data: {
            bookingId,
            reason: dto.conditionStatus === "lost"
              ? `Mất phụ kiện ${asset.asset_code} — đền theo giá trị`
              : `Hư hỏng phụ kiện ${asset.asset_code}${note ? `: ${note}` : ""}`,
            amount: penaltyAmount,
            createdBy: staffId ?? null,
          },
        });
        await tx.financialTransaction.create({
          data: {
            bookingId,
            penaltyId: createdPenalty.id,
            transactionType: "penalty",
            amount: penaltyAmount,
            note: `Khấu trừ phụ kiện (${dto.conditionStatus}).`,
          },
        });
        await tx.booking.update({
          where: { id: bookingId },
          data: { penaltyTotal: { increment: penaltyAmount } },
        });
      }
      return tx.booking.findUniqueOrThrow({
        where: { id: bookingId },
        include: this.bookingDetailsInclude(),
      });
    });

    // Phụ kiện vừa xong có thể là mảnh cuối cùng → thử đóng đơn kiểm tra.
    // Chạy transaction riêng SAU khi transaction ghi nhận đã commit.
    const finalizeResult = this.inspections
      ? await this.inspections.tryFinalizeBookingInspection(bookingId, staffId ?? "")
      : null;

    const fresh = await this.prisma.booking.findUnique({
      where: { id: bookingId },
      include: this.bookingDetailsInclude(),
    });
    if (!fresh) throw new NotFoundException("Booking not found.");

    this.realtime.assetChanged({ bookingId: fresh.id });
    this.realtime.inspectionChanged({ bookingId: fresh.id });
    // Mirror garment complete để tab Giặt sấy / Hư hỏng của manager tự refresh.
    if (dto.conditionStatus === "laundry") {
      this.realtime.laundryChanged({ bookingId: fresh.id });
    }
    if (dto.conditionStatus === "maintenance") {
      this.realtime.maintenanceChanged({ bookingId: fresh.id });
    }
    return ok({ ...this.serializeBooking(fresh), inspectionFinalized: finalizeResult?.data?.finalized ?? false });
  }

  /**
   * Xác nhận handover - lưu tình trạng sản phẩm tại thời điểm bàn giao.
   * Gọi khi khách/nhân viên kiểm tra và xác nhận sản phẩm trước khi nhận.
   */
  async confirmHandover(
    bookingId: string,
    dto: ConfirmHandoverDto,
    actor: Pick<AuthenticatedUser, "id" | "role">,
  ) {
    let customerId: string | null = null;
    let statusChanged = false;

    const updated = await this.prisma.runSerializable(async (tx) => {
      const booking = await tx.booking.findUnique({
        where: { id: bookingId },
        include: {
          items: { include: { garmentAsset: true } },
          deliveryRecords: { orderBy: { createdAt: "desc" } },
        },
      });
      if (!booking) throw new NotFoundException("Booking not found.");

      if (actor.role === AppRole.customer && booking.customerId !== actor.id) {
        throw new ForbiddenException("You do not have access to this booking.");
      }
      if (actor.role !== AppRole.customer && !OPERATIONAL_ROLES.includes(actor.role)) {
        throw new ForbiddenException("You do not have permission to confirm handover.");
      }
      if (!HANDOVER_BOOKING_STATUSES.includes(booking.status)) {
        throw new BadRequestException(
          `Chỉ có thể xác nhận bàn giao khi booking ở trạng thái 'ready_for_pickup', 'delivering' hoặc 'renting' (hiện tại: '${booking.status}').`,
        );
      }
      const requestedStatus = dto.handoverStatus;
      const isConfirmed = requestedStatus === "CONFIRMED";

      if (isConfirmed && (booking.items.length === 0 || booking.items.some((item) => !item.garmentAsset))) {
        throw new BadRequestException("Tất cả booking item phải được gán asset trước khi bàn giao.");
      }

      const currentHandoverStatus = booking.handoverStatus;
      if (currentHandoverStatus === "CONFIRMED" || currentHandoverStatus === "REJECTED") {
        if (currentHandoverStatus !== requestedStatus) {
          throw new ConflictException("Biên bản bàn giao đã hoàn tất và không thể ghi đè.");
        }
        return tx.booking.findUniqueOrThrow({
          where: { id: bookingId },
          include: {
            items: { include: { garment_sizes: { include: { garments: true } }, garmentAsset: true } },
            accessoryItems: { include: { accessory: true, accessoryAsset: true, bookingItem: true } },
            payments: true,
            deliveryAddress: true,
            deliveryRecords: { orderBy: { createdAt: "desc" } },
          },
        });
      }
      if (requestedStatus === "PENDING") {
        return tx.booking.findUniqueOrThrow({
          where: { id: bookingId },
          include: {
            items: { include: { garment_sizes: { include: { garments: true } }, garmentAsset: true } },
            accessoryItems: { include: { accessory: true, accessoryAsset: true, bookingItem: true } },
            payments: true,
            deliveryAddress: true,
            deliveryRecords: { orderBy: { createdAt: "desc" } },
          },
        });
      }

      const savedEvidence =
        booking.conditionImages && !Array.isArray(booking.conditionImages) && typeof booking.conditionImages === "object"
          ? (booking.conditionImages as Record<string, unknown>)
          : {};
      const isDeliveryPhase2 =
        booking.pickupMethod === "delivery" &&
        booking.status === BookingStatus.delivering &&
        currentHandoverStatus === "PENDING";

      const now = new Date();
      let resolvedConditionBeforeRental = booking.conditionBeforeRental ?? dto.conditionBeforeRental ?? null;
      let evidence: Record<string, unknown>;

      if (isDeliveryPhase2) {
        const rawPackageImages = dto.deliveryPackageImages?.length
          ? dto.deliveryPackageImages
          : dto.conditionImages ?? [];

        if (isConfirmed) {
          if (dto.customerAgreed !== true) {
            throw new BadRequestException("Cần xác nhận người nhận đã đồng ý nhận kiện hàng.");
          }
          if (rawPackageImages.length === 0) {
            throw new BadRequestException("Cần chụp ít nhất 1 ảnh/video kiện hàng tại thời điểm giao cho khách.");
          }
          if (!dto.deliveredBy?.trim() || !dto.receivedBy?.trim()) {
            throw new BadRequestException("Cần nhập đầy đủ thông tin người giao (shipper) và người nhận.");
          }
        } else {
          if (!dto.deliveryFailureReason) {
            throw new BadRequestException("Vui lòng chọn nguyên nhân giao thất bại (lỗi vận chuyển hay khách từ chối nhận).");
          }
          if (!dto.note?.trim()) {
            throw new BadRequestException("Cần ghi rõ lý do giao thất bại / từ chối nhận.");
          }
        }

        const deliveryPackageImages = rawPackageImages.length
          ? assertOwnedEvidenceUrls(rawPackageImages, { purpose: "handover", ownerId: actor.id })
          : [];

        if (isConfirmed) {
          for (const item of booking.items) {
            const asset = item.garmentAsset!;
            if (asset.garmentId !== item.garmentId || asset.garment_size_id !== item.garment_size_id) {
              throw new BadRequestException("Asset được gán không khớp với booking item.");
            }
            if (asset.status !== AssetStatus.reserved) {
              throw new BadRequestException(
                `Asset '${asset.assetCode}' không ở trạng thái hợp lệ cho bàn giao (current: ${asset.status}).`,
              );
            }
          }
        }

        const deliveryRecord =
          booking.deliveryRecords.find((r) => r.method === "delivery" && r.deliveredAt) ??
          booking.deliveryRecords.find((r) => r.method === "delivery") ??
          null;
        // DB constraint `delivery_records_package_condition_check` chỉ cho phép
        // intact | damaged | tampered | in_person; chi tiết nguyên nhân
        // (`carrier_issue` / `customer_refused`) được lưu ở `conditionImages.deliveryFailureReason`.
        const packageCondition = isConfirmed
          ? "intact"
          : dto.deliveryFailureReason === "carrier_issue"
            ? "damaged"
            : "intact";
        if (deliveryRecord) {
          await tx.deliveryRecord.update({
            where: { id: deliveryRecord.id },
            data: {
              ...(isConfirmed ? { receivedAt: now } : {}),
              packageCondition,
              packageImages: deliveryPackageImages,
              packageCheckedBy: actor.id,
              packageCheckedAt: now,
            },
          });
        } else {
          const deliverySnapshot = readBookingDeliverySnapshot(booking);
          await tx.deliveryRecord.create({
            data: {
              bookingId,
              method: "delivery",
              addressSnapshot: deliverySnapshot ? JSON.stringify(deliverySnapshot) : null,
              deliveredAt: now,
              ...(isConfirmed ? { receivedAt: now } : {}),
              packageCondition,
              packageImages: deliveryPackageImages,
              packageCheckedBy: actor.id,
              packageCheckedAt: now,
            },
          });
        }

        const savedChecklist =
          savedEvidence.checklist && typeof savedEvidence.checklist === "object"
            ? (savedEvidence.checklist as Record<string, unknown>)
            : {};
        const preparedNote =
          typeof savedEvidence.preparedNote === "string"
            ? savedEvidence.preparedNote
            : typeof savedEvidence.note === "string"
              ? savedEvidence.note
              : null;
        const deliveryNote = dto.note?.trim() || null;
        const combinedNote = [
          preparedNote ? `[Xuất kho] ${preparedNote}` : null,
          deliveryNote ? `[Giao nhận] ${deliveryNote}` : null,
        ]
          .filter(Boolean)
          .join("\n") || null;

        resolvedConditionBeforeRental = booking.conditionBeforeRental ?? "GOOD";
        evidence = {
          ...savedEvidence,
          images: Array.isArray(savedEvidence.images) ? savedEvidence.images : [],
          packagingImages: Array.isArray(savedEvidence.packagingImages) ? savedEvidence.packagingImages : [],
          deliveryPackageImages,
          deliveryFailureReason: isConfirmed ? null : dto.deliveryFailureReason!,
          checklist: {
            correctProduct: typeof savedChecklist.correctProduct === "boolean" ? savedChecklist.correctProduct : true,
            noDefectBeforeRental:
              typeof savedChecklist.noDefectBeforeRental === "boolean" ? savedChecklist.noDefectBeforeRental : true,
            customerAgreed: isConfirmed,
          },
          deliveredBy: dto.deliveredBy?.trim() || (typeof savedEvidence.deliveredBy === "string" ? savedEvidence.deliveredBy : null),
          receivedBy: dto.receivedBy?.trim() || null,
          receiverPhone: dto.receiverPhone?.trim() || null,
          preparedNote,
          deliveryNote,
          note: combinedNote,
        };
      } else {
        if (!dto.conditionBeforeRental) {
          throw new BadRequestException("Cần chọn tình trạng sản phẩm trước khi bàn giao.");
        }
        if (isConfirmed) {
          if (dto.correctProductConfirmed !== true || dto.customerAgreed !== true) {
            throw new BadRequestException("Cần xác nhận đúng sản phẩm và người nhận đồng ý trước khi bàn giao.");
          }
          if (!dto.conditionImages?.length || !dto.deliveredBy?.trim() || !dto.receivedBy?.trim()) {
            throw new BadRequestException("Cần có ảnh bàn giao, người giao và người nhận.");
          }
          if (dto.conditionBeforeRental === "MINOR_DAMAGE" && !dto.note?.trim()) {
            throw new BadRequestException("Cần mô tả lỗi nhẹ trước khi bàn giao.");
          }
          if (dto.conditionBeforeRental === "MAJOR_DAMAGE") {
            throw new BadRequestException("Không thể xác nhận nhận hàng khi sản phẩm có lỗi nặng.");
          }
          if (dto.conditionBeforeRental === "GOOD" && dto.noDefectConfirmed !== true) {
            throw new BadRequestException("Cần xác nhận sản phẩm không có lỗi trước khi nhận.");
          }
        } else if (!dto.note?.trim()) {
          throw new BadRequestException("Cần ghi rõ lý do từ chối bàn giao.");
        }

        const evidenceImages = dto.conditionImages?.length
          ? assertOwnedEvidenceUrls(dto.conditionImages, { purpose: "handover", ownerId: actor.id })
          : [];

        if (isConfirmed) {
          const expectedAssetStatus = booking.status === BookingStatus.renting
            ? AssetStatus.rented
            : AssetStatus.reserved;
          for (const item of booking.items) {
            const asset = item.garmentAsset!;
            if (asset.garmentId !== item.garmentId || asset.garment_size_id !== item.garment_size_id) {
              throw new BadRequestException("Asset được gán không khớp với booking item.");
            }
            if (asset.status !== expectedAssetStatus) {
              throw new BadRequestException(
                `Asset '${asset.assetCode}' không ở trạng thái hợp lệ cho bàn giao (current: ${asset.status}).`,
              );
            }
          }
        }

        resolvedConditionBeforeRental = dto.conditionBeforeRental;
        evidence = {
          ...(Array.isArray(savedEvidence.history) ? { history: savedEvidence.history } : {}),
          images: evidenceImages,
          checklist: {
            correctProduct: dto.correctProductConfirmed ?? false,
            noDefectBeforeRental: dto.noDefectConfirmed ?? false,
            customerAgreed: dto.customerAgreed ?? false,
          },
          deliveredBy: dto.deliveredBy?.trim() || null,
          receivedBy: dto.receivedBy?.trim() || null,
          receiverPhone: dto.receiverPhone?.trim() || null,
          note: dto.note?.trim() || null,
        };
      }

      const nextBookingStatus = isConfirmed && booking.status !== BookingStatus.renting
        ? BookingStatus.renting
        : booking.status;
      if (isConfirmed && booking.status !== BookingStatus.renting) {
        this.validateAssetTransition(AssetStatus.reserved, AssetStatus.rented);
        await transitionBookingAssets(tx, bookingId, AssetStatus.reserved, AssetStatus.rented);
        await transitionAccessoryBookingAssets(tx, bookingId, [AssetStatus.reserved, AssetStatus.available], AssetStatus.rented);
      }

      const claimed = await tx.booking.updateMany({
        where: { id: bookingId, status: booking.status, handoverStatus: currentHandoverStatus },
        data: {
          status: nextBookingStatus,
          handoverStatus: requestedStatus,
          conditionBeforeRental: resolvedConditionBeforeRental,
          conditionImages: evidence as Prisma.InputJsonValue,
          ...(isConfirmed || requestedStatus === "REJECTED"
            ? { confirmedAt: now, confirmedBy: actor.id }
            : {}),
        },
      });
      if (claimed.count !== 1) throw new ConflictException("Bàn giao vừa được cập nhật bởi người khác.");

      if (isConfirmed && booking.status !== BookingStatus.renting) {
        statusChanged = true;
      }

      await tx.bookingStatusHistory.create({
        data: {
          bookingId,
          fromStatus: booking.status,
          toStatus: nextBookingStatus,
          changedBy: actor.id,
          note: isDeliveryPhase2
            ? isConfirmed
              ? `Shipper xác nhận giao kiện & đóng biên bản${dto.note ? `: ${dto.note}` : ""}`
              : `Giao hàng thất bại (${dto.deliveryFailureReason === "carrier_issue" ? "Lỗi vận chuyển / hư hỏng kiện" : "Khách từ chối nhận"}): ${dto.note}`
            : `Bàn giao ${requestedStatus}${dto.note ? `: ${dto.note}` : ""}`,
        },
      });

      customerId = booking.customerId;
      return tx.booking.findUniqueOrThrow({
        where: { id: bookingId },
        include: {
          items: { include: { garment_sizes: { include: { garments: true } }, garmentAsset: true } },
          accessoryItems: { include: { accessory: true, accessoryAsset: true, bookingItem: true } },
          payments: true,
          deliveryAddress: true,
          deliveryRecords: { orderBy: { createdAt: "desc" } },
        },
      });
    });

    this.realtime.bookingChanged({ id: updated.id, bookingId: updated.id, status: updated.status });
    if (statusChanged) this.realtime.assetChanged({ bookingId: updated.id });
    if (customerId) {
      this.realtime.bookingChangedForCustomer(customerId, {
        id: updated.id,
        bookingId: updated.id,
        status: updated.status,
      });
    }

    return ok(this.serializeBooking(updated));
  }

  async recoverHandover(id: string, dto: RecoverHandoverDto, actor: Pick<AuthenticatedUser, "id" | "role">) {
    if (actor.role !== AppRole.manager_owner && actor.role !== AppRole.admin) {
      throw new ForbiddenException("Chỉ quản lý được xử lý bàn giao bị từ chối.");
    }
    if (!dto.reason.trim()) throw new BadRequestException("Cần lý do xử lý.");
    const saved = await this.prisma.runSerializable(async (tx) => {
      const booking = await tx.booking.findUnique({ where: { id }, include: { items: true } });
      if (!booking) throw new NotFoundException("Booking not found.");
      if (booking.handoverStatus !== "REJECTED" ||
        ![BookingStatus.ready_for_pickup, BookingStatus.delivering, BookingStatus.renting].includes(booking.status as never) ||
        booking.confirmedAt?.getTime() !== new Date(dto.expectedDecidedAt).getTime()) {
        throw new ConflictException("Biên bản đã thay đổi, vui lòng tải lại đơn.");
      }
      const previous = booking.conditionImages && !Array.isArray(booking.conditionImages) && typeof booking.conditionImages === "object"
        ? booking.conditionImages : {};
      const history = Array.isArray(previous.history) ? previous.history : [];
      const evidence = { ...previous };
      delete evidence.history;
      const archived = [...history, {
        status: booking.handoverStatus, conditionBeforeRental: booking.conditionBeforeRental,
        decidedAt: booking.confirmedAt!.toISOString(), confirmedBy: booking.confirmedBy,
        evidence, action: "cancel", reason: dto.reason.trim(), resolvedBy: actor.id,
        resolvedAt: new Date().toISOString(),
      }];
      const assignedAssetIds = booking.items
        .map((item) => item.garmentAssetId)
        .filter((assetId): assetId is string => Boolean(assetId));

      const deliveryFailureReason =
        typeof (previous as Record<string, unknown>).deliveryFailureReason === "string"
          ? ((previous as Record<string, unknown>).deliveryFailureReason as string)
          : null;
      const needsInspectionBeforeRelease =
        booking.conditionBeforeRental === "MINOR_DAMAGE" ||
        booking.conditionBeforeRental === "MAJOR_DAMAGE" ||
        deliveryFailureReason === "carrier_issue";

      if (needsInspectionBeforeRelease) {
        if (assignedAssetIds.length > 0) {
          await tx.garmentAsset.updateMany({
            where: { id: { in: assignedAssetIds } },
            data: { status: AssetStatus.inspection_pending },
          });
        }
      } else {
        await releaseBookingAssets(tx, id);
      }

      // Hủy đơn: void credit đang treo TRƯỚC khi hoàn toàn bộ tiền đã thu
      // (`ensureCancellationRefunds` đã gồm phần credit đó), rồi hoàn tiền.
      // Thiếu bước void + hoàn toàn bộ tiền đã thu là nguyên nhân phiếu hoàn cọc
      // bị thiếu đúng phần cọc/credit của đơn đã đổi mẫu.
      await voidPendingCredits(tx, id);
      const excludeShippingFee =
        booking.pickupMethod === "delivery" &&
        (deliveryFailureReason
          ? deliveryFailureReason === "customer_refused"
          : booking.conditionBeforeRental === "GOOD");
      await ensureCancellationRefunds(tx, id, actor.id, dto.reason, { excludeShippingFee });

      const nextStatus = BookingStatus.cancelled;
      const claimed = await tx.booking.updateMany({
        where: { id, status: booking.status, handoverStatus: "REJECTED", confirmedAt: booking.confirmedAt },
        data: {
          status: nextStatus,
          conditionImages: { ...previous, history: archived } as Prisma.InputJsonValue,
        },
      });
      if (claimed.count !== 1) throw new ConflictException("Biên bản đã được người khác xử lý.");
      await tx.bookingStatusHistory.create({ data: { bookingId: id, fromStatus: booking.status, toStatus: nextStatus, changedBy: actor.id, note: dto.reason.trim() } });
      await closeOpenIncidentsTx(tx, { bookingId: id, reason: dto.reason.trim(), actorId: actor.id });
      await this.vouchers?.releaseForBooking(tx, id);
      return tx.booking.findUniqueOrThrow({
        where: { id },
        include: {
          items: { include: { garment_sizes: { include: { garments: true } }, garmentAsset: true } },
          payments: true,
          deliveryAddress: true,
          deliveryRecords: { orderBy: { createdAt: "desc" } },
        },
      });
    });
    this.realtime.bookingChanged({ id, bookingId: id, status: saved.status });
    this.realtime.bookingChangedForCustomer(saved.customerId, { id, bookingId: id, status: saved.status });
    this.realtime.assetChanged({ bookingId: id });
    this.realtime.refundChanged({ bookingId: id });
    return ok(this.serializeBooking(saved));
  }

  async markPaid(id: string, dto: MarkPaidDto, staffId?: string) {
    const result = await this.prisma.runSerializable(async (tx) => {
      const booking = await tx.booking.findUnique({ where: { id }, include: { items: true, payments: true } });
      if (!booking) throw new NotFoundException("Booking not found.");
      const include = {
        items: { include: { garment_sizes: { include: { garments: true } }, garmentAsset: true } },
        payments: true,
        deliveryAddress: true,
        deliveryRecords: { orderBy: { createdAt: "desc" } },
      } as const;
      const alreadyPaid = booking.payments.some((p) => p.status === PaymentStatus.paid);
      if (booking.status === BookingStatus.paid && alreadyPaid) {
        return { changed: false, booking, updated: await tx.booking.findUniqueOrThrow({ where: { id }, include }) };
      }
      if (booking.status !== BookingStatus.awaiting_payment && booking.status !== BookingStatus.confirmed) {
        throw new BadRequestException(`Booking must be in 'confirmed' or 'awaiting_payment' to mark as paid (current: ${booking.status}).`);
      }
      if (booking.pickupMethod === "delivery" && !alreadyPaid) {
        throw new BadRequestException("Đơn giao tận nơi phải được khách thanh toán qua QR trước khi xác nhận.");
      }
      const paymentMethod = dto.paymentMethod ?? booking.paymentMethod ?? "cash";
      const totalAmount = new Prisma.Decimal(booking.rentalTotal).plus(booking.shippingFee ?? 0);
      const depositAmount = new Prisma.Decimal(booking.depositTotal);
      const previousStatus = booking.status;
      const claimed = await tx.booking.updateMany({
        where: { id, status: previousStatus },
        data: { status: BookingStatus.paid, paymentDueAt: null },
      });
      if (claimed.count !== 1) throw new ConflictException("Booking vừa được xử lý bởi yêu cầu khác.");
      // Chỉ tạo bản ghi thu tiền khi chưa có payment thành công (tránh ghi trùng với tiền QR đã vào)
      if (!alreadyPaid) {
        const payment = await tx.payment.create({
          data: {
            bookingId: id, provider: "manual", paymentMethod,
            amount: totalAmount.plus(depositAmount), depositAmount, status: PaymentStatus.paid, paidAt: new Date(),
          },
        });
        if (totalAmount.gt(0)) {
          await tx.financialTransaction.create({
            data: {
              bookingId: id,
              paymentId: payment.id,
              transactionType: "payment",
              amount: totalAmount,
              note: "Thanh toán tiền thuê",
            },
          });
        }
        if (depositAmount.gt(0)) {
          await tx.financialTransaction.create({
            data: {
              bookingId: id,
              paymentId: payment.id,
              transactionType: "deposit",
              amount: depositAmount,
              note: "Thanh toán tiền cọc",
            },
          });
        }
      }
      await tx.bookingStatusHistory.create({
        data: { bookingId: id, fromStatus: previousStatus, toStatus: BookingStatus.paid, changedBy: staffId ?? null, note: "Đã thanh toán" },
      });
      return { changed: true, booking, updated: await tx.booking.findUniqueOrThrow({ where: { id }, include }) };
    });
    const { booking, updated } = result;
    if (!result.changed) return ok(this.serializeBooking(updated));

    await this.notificationsService.sendBookingNotification({
      userId: booking.customerId,
      templateKey: "booking.payment_received",
      bookingId: updated!.id,
      garmentName: updated!.items[0]?.garment_sizes?.garments?.name ?? null,
      startDate: updated!.rentalStartDate.toISOString().slice(0, 10),
      endDate: updated!.rentalEndDate.toISOString().slice(0, 10),
      amount: Number(booking.rentalTotal) + Number(booking.shippingFee ?? 0) + Number(booking.depositTotal),
    });

    await this.notificationsService.notifyStaffBooking({
      templateKey: "booking.staff.paid",
      bookingId: updated!.id,
      customerName: await this.resolveCustomerName(updated!.customerId),
      garmentName: updated!.items[0]?.garment_sizes?.garments?.name ?? null,
      startDate: updated!.rentalStartDate.toISOString().slice(0, 10),
      endDate: updated!.rentalEndDate.toISOString().slice(0, 10),
      amount: Number(booking.rentalTotal) + Number(booking.shippingFee ?? 0) + Number(booking.depositTotal),
    });

    this.realtime.bookingChanged({
      id: updated!.id,
      bookingId: updated!.id,
      status: BookingStatus.paid,
    });
    // Staff ghi nhận thu tiền trên đơn của khách → khách đang mở dashboard
    // phải thấy trạng thái mới mà không cần reload.
    this.realtime.bookingChangedForCustomer(updated!.customerId, {
      id: updated!.id,
      bookingId: updated!.id,
      status: BookingStatus.paid,
    });

    return ok(this.serializeBooking(updated!));
  }

  // Tự huỷ đơn chưa thanh toán đã quá paymentDueAt: đơn QR chờ xác nhận mà khách
  // bỏ dở thanh toán, và đơn chờ thanh toán quá hạn. Chạy bởi cron mỗi 5 phút.
  async cancelExpiredAwaitingPayments() {
    const now = new Date();
    const expiredBookings = await this.prisma.booking.findMany({
      where: { status: { in: PAYMENT_EXPIRABLE_STATUSES }, paymentDueAt: { lt: now } },
      include: { items: true },
    });
    const results: { bookingId: string; released: number }[] = [];
    for (const booking of expiredBookings) {
      let cancelled = false;
      try {
        cancelled = await this.prisma.runSerializable(async (tx) => {
          const current = await tx.booking.findUnique({
            where: { id: booking.id },
            include: { items: true, payments: true },
          });
          if (!current || !PAYMENT_EXPIRABLE_STATUSES.includes(current.status) ||
            !current.paymentDueAt || current.paymentDueAt >= now ||
            current.payments.some((payment) => payment.status === PaymentStatus.paid)) return false;
          await releaseBookingAssets(tx, booking.id);
          // Ghi nhận yêu cầu hoàn tiền nếu đơn đã thu tiền trước khi hủy tự động.
          await ensureCancellationRefunds(tx, booking.id, undefined, "Tự động hủy đơn — quá hạn thanh toán");
          const claimed = await tx.booking.updateMany({
            where: { id: booking.id, status: current.status, paymentDueAt: { lt: now } },
            data: { status: BookingStatus.cancelled, paymentDueAt: null },
          });
          if (claimed.count !== 1) throw new ConflictException("Booking vừa được xử lý bởi yêu cầu khác.");

          // Cron tự huỷ KHÔNG đi qua `cancelBookingTx`, nên phải đóng sự cố ở đây;
          // nếu bỏ sót, đơn đã huỷ vẫn hiện "chờ khách xác nhận" (lỗi #EFAEEBEC).
          await closeOpenIncidentsTx(tx, {
            bookingId: booking.id,
            reason: "Tự động hủy — quá hạn thanh toán",
          });

          await tx.bookingStatusHistory.create({
            data: { bookingId: booking.id, fromStatus: current.status, toStatus: BookingStatus.cancelled, note: "Tự động hủy — quá hạn thanh toán" },
          });
          await this.vouchers?.releaseForBooking(tx, booking.id);
          return true;
        });
      } catch (error) {
        // Nhân viên/khách vừa xử lý đơn này cùng lúc → bỏ qua, xử lý tiếp các đơn khác.
        if (error instanceof ConflictException) continue;
        throw error;
      }
      if (!cancelled) continue;

      await this.notificationsService.sendBookingNotification({
        userId: booking.customerId,
        templateKey: "booking.cancelled",
        bookingId: booking.id,
        garmentName: null,
        startDate: booking.rentalStartDate.toISOString().slice(0, 10),
        endDate: booking.rentalEndDate.toISOString().slice(0, 10),
        note: "Đơn thuê đã tự động hủy do quá hạn thanh toán.",
      });
      results.push({ bookingId: booking.id, released: booking.items.filter((i) => i.garmentAssetId).length });

      this.realtime.bookingChanged({
        id: booking.id,
        bookingId: booking.id,
        status: BookingStatus.cancelled,
      });
      this.realtime.bookingChangedForCustomer(booking.customerId, {
        id: booking.id,
        bookingId: booking.id,
        status: BookingStatus.cancelled,
      });
      this.realtime.assetChanged({ bookingId: booking.id });
    }
    return ok({ expiredCount: results.length, releasedAssets: results.reduce((s, r) => s + r.released, 0), bookings: results.map((r) => r.bookingId) });
  }

  // ── Overdue & phí phạt quá hạn ─────────────────────────────────────────────

  // Ghi nhận phí quá hạn 10.000đ/ngày cho một booking (idempotent — gọi lại chỉ
  // cập nhật số tiền theo số ngày quá hạn hiện tại, không tạo bản ghi trùng).
  private async applyOverdueFeeTx(tx: Prisma.TransactionClient, bookingId: string) {
    const booking = await tx.booking.findUnique({
      where: { id: bookingId },
      include: { penalties: true },
    });
    if (!booking) return null;

    const days = this.overdueDays(booking.rentalEndDate);
    const amount = days * OVERDUE_FEE_PER_DAY;
    if (amount <= 0) return null;

    const existing = booking.penalties.find((p) => p.reason === OVERDUE_PENALTY_REASON);
    const previous = existing ? Number(existing.amount) : 0;
    const delta = amount - previous;
    if (delta !== 0) {
      if (existing) {
        await tx.penalty.update({ where: { id: existing.id }, data: { amount } });
      } else {
        await tx.penalty.create({ data: { bookingId, reason: OVERDUE_PENALTY_REASON, amount } });
      }
      await tx.booking.update({
        where: { id: bookingId },
        data: { penaltyTotal: { increment: delta } },
      });
    }

    return { bookingId, days, amount };
  }

  async applyOverdueFee(bookingId: string) {
    return this.prisma.runSerializable((tx) => this.applyOverdueFeeTx(tx, bookingId));
  }

  // Chạy 09h00 mỗi ngày: nhắc khách có đơn bắt đầu thuê vào ngày mai.
  async sendPickupReminders() {
    const tomorrow = new Date(new Date(this.vnTodayStr()).getTime() + MS_PER_DAY);
    const bookings = await this.prisma.booking.findMany({
      where: { status: { in: PICKUP_REMINDER_STATUSES }, rentalStartDate: tomorrow },
      include: { items: { include: { garment_sizes: { include: { garments: true } } } } },
    });

    const storeAddress = (await this.settingValue("store_address")) as string | null | undefined;
    const storePhone = (await this.settingValue("store_phone")) as string | null | undefined;
    const hoursRaw = await this.settingValue("business_hours");
    let businessHours: string | null = null;
    if (hoursRaw && typeof hoursRaw === "object" && !Array.isArray(hoursRaw)) {
      const bh = hoursRaw as Record<string, unknown>;
      if (typeof bh.open === "string" && typeof bh.close === "string") {
        businessHours = `${bh.open} - ${bh.close}`;
      }
    } else if (typeof hoursRaw === "string") {
      businessHours = hoursRaw;
    }

    const storeConfig: PickupStoreConfig = { storeAddress, storePhone, businessHours };
    const remindedBookings: string[] = [];

    for (const booking of bookings) {
      if (!PICKUP_REMINDER_STATUSES.includes(booking.status)) {
        continue;
      }

      const claim = await this.idempotencyService.acquireClaim(booking.id, booking.rentalStartDate);
      if (!claim.claimed) {
        continue;
      }

      let sendSuccess = false;
      try {
        const unpaid = booking.status === BookingStatus.confirmed || booking.status === BookingStatus.awaiting_payment;
        const note = this.reminderBuilder.buildNote(
          {
            bookingId: booking.id,
            pickupMethod: booking.pickupMethod,
            rentalStartDate: booking.rentalStartDate,
            isUnpaid: unpaid,
            garmentName: booking.items[0]?.garment_sizes?.garments?.name ?? null,
          },
          storeConfig,
        );

        const emailRender = this.emailAdapterService.preparePickupReminderEmail({
          bookingId: booking.id,
          bookingCode: (booking as any).bookingCode ?? booking.id.slice(0, 8).toUpperCase(),
          garmentName: booking.items[0]?.garment_sizes?.garments?.name ?? null,
          pickupMethod: booking.pickupMethod,
          pickupDate: booking.rentalStartDate,
          storeAddress: storeConfig.storeAddress,
          storePhone: storeConfig.storePhone,
          businessHours: storeConfig.businessHours,
        });
        await this.notificationsService.sendBookingNotification({
          userId: booking.customerId,
          templateKey: "booking.pickup_reminder",
          bookingId: booking.id,
          garmentName: booking.items[0]?.garment_sizes?.garments?.name ?? null,
          startDate: booking.rentalStartDate.toISOString().slice(0, 10),
          endDate: booking.rentalEndDate.toISOString().slice(0, 10),
          note,
          html: emailRender.html,
        });

        sendSuccess = true;
        remindedBookings.push(booking.id);
      } finally {
        await this.idempotencyService.finalizeClaim(
          booking.id,
          booking.rentalStartDate,
          sendSuccess,
          claim.ownerToken,
        );
      }
    }

    return ok({ remindedCount: remindedBookings.length, bookings: remindedBookings });
  }

  // Chạy lúc 12h00 (daily) hoặc 17h00 (before_close) ngày cuối của kỳ thuê: nhắc khách hoàn trả đồ và cảnh báo quá hạn sau 00h00.
  async sendReturnReminders(scheduleType: "daily" | "before_close" = "daily") {
    const today = new Date(this.vnTodayStr());
    const bookings = await this.prisma.booking.findMany({
      where: { status: BookingStatus.renting, rentalEndDate: today },
      include: {
        items: { include: { garment_sizes: { include: { garments: true } } } },
        accessoryItems: true,
        extensions: {
          where: { status: "pending" },
          take: 1,
        },
      },
    });

    const storeAddress = (await this.settingValue("store_address")) as string | null | undefined;
    const storePhone = (await this.settingValue("store_phone")) as string | null | undefined;
    const hoursRaw = await this.settingValue("business_hours");
    let businessHours: string | null = null;
    if (hoursRaw && typeof hoursRaw === "object" && !Array.isArray(hoursRaw)) {
      const bh = hoursRaw as Record<string, unknown>;
      if (typeof bh.open === "string" && typeof bh.close === "string") {
        businessHours = `${bh.open} - ${bh.close}`;
      }
    } else if (typeof hoursRaw === "string") {
      businessHours = hoursRaw;
    }

    const storeConfig: ReturnStoreConfig = {
      storeAddress,
      storePhone,
      businessHours,
      overdueFeePerDay: OVERDUE_FEE_PER_DAY,
    };
    const remindedBookings: string[] = [];

    for (const booking of bookings) {
      if (booking.status !== BookingStatus.renting) {
        continue;
      }

      const claim = await this.returnIdempotencyService.acquireClaim(
        booking.id,
        booking.rentalEndDate,
        scheduleType,
      );
      if (!claim.claimed) {
        continue;
      }

      let sendSuccess = false;
      try {
        const accessoryRows = (booking as any).accessoryItems ?? (booking as any).booking_accessory_items ?? [];
        const accessoryCount = accessoryRows.length;
        const hasPendingExtension = Array.isArray((booking as any).extensions) && (booking as any).extensions.length > 0;

        const note = this.returnBuilder.buildNote(
          {
            bookingId: booking.id,
            bookingCode: (booking as any).bookingCode ?? booking.id.slice(0, 8).toUpperCase(),
            pickupMethod: booking.pickupMethod,
            rentalEndDate: booking.rentalEndDate,
            garmentName: booking.items[0]?.garment_sizes?.garments?.name ?? null,
            hasAccessories: accessoryCount > 0,
            accessoryCount,
            hasPendingExtension,
            scheduleType,
          },
          storeConfig,
        );

        const emailRender = this.emailAdapterService.prepareReturnReminderEmail({
          bookingId: booking.id,
          bookingCode: (booking as any).bookingCode ?? booking.id.slice(0, 8).toUpperCase(),
          garmentName: booking.items[0]?.garment_sizes?.garments?.name ?? null,
          pickupMethod: booking.pickupMethod,
          returnDate: booking.rentalEndDate,
          scheduleType,
          storeAddress: storeConfig.storeAddress,
          storePhone: storeConfig.storePhone,
          businessHours: storeConfig.businessHours,
          accessoryCount,
          hasPendingExtension,
          overdueFeePerDay: storeConfig.overdueFeePerDay,
        });

        await this.notificationsService.sendBookingNotification({
          userId: booking.customerId,
          templateKey: "booking.return_reminder",
          bookingId: booking.id,
          garmentName: booking.items[0]?.garment_sizes?.garments?.name ?? null,
          startDate: booking.rentalStartDate.toISOString().slice(0, 10),
          endDate: booking.rentalEndDate.toISOString().slice(0, 10),
          note,
          html: emailRender.html,
        });

        sendSuccess = true;
        remindedBookings.push(booking.id);
      } catch (err) {
        this.logger.error(`Lỗi khi gửi nhắc trả đồ cho booking ${booking.id}: ${err instanceof Error ? err.message : String(err)}`);
      } finally {
        await this.returnIdempotencyService.finalizeClaim(
          booking.id,
          booking.rentalEndDate,
          sendSuccess,
          claim.ownerToken,
          scheduleType,
        );
      }
    }

    return ok({ remindedCount: remindedBookings.length, bookings: remindedBookings, scheduleType });
  }

  // Chạy lúc 00h00 hằng ngày: đánh dấu quá hạn các đơn đang thuê đã qua ngày trả,
  // đồng thời cộng dồn phí phạt 10.000đ/ngày cho mọi đơn đang quá hạn.
  async markOverdueBookings() {
    const today = new Date(this.vnTodayStr());
    const toMark = await this.prisma.booking.findMany({
      where: { status: BookingStatus.renting, rentalEndDate: { lt: today } },
      select: { id: true },
    });

    const newlyOverdue: {
      id: string;
      customerId: string;
      rentalStartDate: Date;
      rentalEndDate: Date;
      garmentName: string | null;
    }[] = [];
    const fees = new Map<string, { days: number; amount: number }>();

    for (const candidate of toMark) {
      const result = await this.prisma.runSerializable(async (tx) => {
        const booking = await tx.booking.findUnique({
          where: { id: candidate.id },
          include: { items: { include: { garment_sizes: { include: { garments: true } } } } },
        });
        if (!booking || booking.status !== BookingStatus.renting) return null;

        const claimed = await tx.booking.updateMany({
          where: { id: booking.id, status: BookingStatus.renting },
          data: { status: BookingStatus.overdue },
        });
        if (claimed.count !== 1) return null;

        await tx.bookingStatusHistory.create({
          data: {
            bookingId: booking.id,
            fromStatus: BookingStatus.renting,
            toStatus: BookingStatus.overdue,
            note: "Tự động đánh dấu quá hạn — khách chưa trả đồ sau ngày kết thúc thuê",
          },
        });
        const fee = await this.applyOverdueFeeTx(tx, booking.id);
        return {
          booking: {
            id: booking.id,
            customerId: booking.customerId,
            rentalStartDate: booking.rentalStartDate,
            rentalEndDate: booking.rentalEndDate,
            garmentName: booking.items[0]?.garment_sizes?.garments?.name ?? null,
          },
          fee,
        };
      });
      if (!result) continue;
      newlyOverdue.push(result.booking);
      if (result.fee) fees.set(result.booking.id, { days: result.fee.days, amount: result.fee.amount });
    }

    // Cộng dồn phí phạt cho tất cả đơn đang quá hạn (kể cả đơn staff đánh dấu tay)
    const overdueBookings = await this.prisma.booking.findMany({
      where: { status: BookingStatus.overdue },
      select: { id: true, customerId: true },
    });
    for (const { id, customerId } of overdueBookings) {
      const fee = await this.applyOverdueFee(id);
      if (!fee) continue;
      fees.set(id, { days: fee.days, amount: fee.amount });
      // Đơn đã quá hạn từ hôm trước vẫn tăng phí mỗi ngày → phải báo chủ đơn
      // để ô "quá hạn N ngày" và phí phạt trên dashboard khách tự cập nhật.
      if (!newlyOverdue.some((b) => b.id === id)) {
        this.realtime.bookingChangedForCustomer(customerId, {
          id,
          bookingId: id,
          status: BookingStatus.overdue,
        });
      }
    }

    // Chỉ thông báo cho các đơn vừa bị đánh dấu quá hạn
    for (const booking of newlyOverdue) {
      const fee = fees.get(booking.id);
      await this.notificationsService.sendBookingNotification({
        userId: booking.customerId,
        templateKey: "booking.overdue",
        bookingId: booking.id,
        garmentName: booking.garmentName,
        startDate: booking.rentalStartDate.toISOString().slice(0, 10),
        endDate: booking.rentalEndDate.toISOString().slice(0, 10),
        amount: (fee?.amount ?? OVERDUE_FEE_PER_DAY).toLocaleString("vi-VN") + " đ",
        overdueDays: fee?.days ?? 1,
      });
    }

    for (const booking of newlyOverdue) {
      this.realtime.bookingChanged({
        id: booking.id,
        bookingId: booking.id,
        status: BookingStatus.overdue,
      });
      // Phí quá hạn vừa tăng → khách phải thấy ngay số ngày trễ mà không cần reload.
      this.realtime.bookingChangedForCustomer(booking.customerId, {
        id: booking.id,
        bookingId: booking.id,
        status: BookingStatus.overdue,
      });
    }

    return ok({
      markedCount: newlyOverdue.length,
      accruedCount: fees.size,
      bookings: newlyOverdue.map((b) => b.id),
    });
  }

  // ── Serialization ──────────────────────────────────────────────────────────

  private hasCompletedInspectionForEveryAssignedAsset(booking: any) {
    const assetIds = (booking.items ?? [])
      .map((item: any) => item.garmentAssetId)
      .filter((assetId: string | null | undefined): assetId is string => Boolean(assetId));
    const distinctAssetIds = new Set(assetIds);
    if (assetIds.length === 0 || assetIds.length !== (booking.items ?? []).length || distinctAssetIds.size !== assetIds.length) {
      return false;
    }
    const inspectedAssetIds = new Set((booking.inspections ?? []).map((session: any) => session.garmentAssetId));
    return [...distinctAssetIds].every((assetId) => inspectedAssetIds.has(assetId));
  }

  private serializeStaffBooking(booking: any) {
    return {
      ...this.serializeBooking(booking),
      customerName: booking.customer?.profile?.fullName ?? booking.customer?.email ?? null,
      customerPhone: booking.customer?.profile?.phone ?? null,
      customerEmail: booking.customer?.email ?? null,
    };
  }

  private serializeHandover(booking: any) {
    const raw = booking.conditionImages;
    const evidence = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
    const images = Array.isArray(evidence.images)
      ? evidence.images.filter((image: unknown): image is string => typeof image === "string")
      : Array.isArray(raw)
        ? raw.filter((image: unknown): image is string => typeof image === "string")
        : [];
    const packagingImages = Array.isArray(evidence.packagingImages)
      ? evidence.packagingImages.filter((image: unknown): image is string => typeof image === "string")
      : [];
    const deliveryRecord = Array.isArray(booking.deliveryRecords)
      ? booking.deliveryRecords.find((r: any) => r.method === "delivery" && r.deliveredAt) ??
        booking.deliveryRecords.find((r: any) => r.method === "delivery")
      : null;
    const deliveryPackageImages = Array.isArray(evidence.deliveryPackageImages)
      ? evidence.deliveryPackageImages.filter((image: unknown): image is string => typeof image === "string")
      : Array.isArray(deliveryRecord?.packageImages)
        ? deliveryRecord.packageImages.filter((image: unknown): image is string => typeof image === "string")
        : [];
    const checklist = evidence.checklist && typeof evidence.checklist === "object"
      ? evidence.checklist
      : {};
    const confirmed = booking.handoverStatus === "CONFIRMED";

    return {
      status: booking.handoverStatus ?? null,
      conditionBeforeRental: booking.conditionBeforeRental ?? null,
      images,
      packagingImages,
      deliveryPackageImages,
      note: typeof evidence.note === "string" ? evidence.note : null,
      preparedBy: typeof evidence.preparedBy === "string" ? evidence.preparedBy : null,
      preparedAt: typeof evidence.preparedAt === "string" ? evidence.preparedAt : null,
      carrierName:
        typeof evidence.carrierName === "string"
          ? evidence.carrierName
          : deliveryRecord?.carrierName ?? null,
      trackingCode:
        typeof evidence.trackingCode === "string"
          ? evidence.trackingCode
          : deliveryRecord?.trackingCode ?? null,
      deliveryFailureReason:
        typeof evidence.deliveryFailureReason === "string"
          ? evidence.deliveryFailureReason
          : null,
      receiverName: typeof evidence.receivedBy === "string" ? evidence.receivedBy : null,
      deliveryPersonName: typeof evidence.deliveredBy === "string" ? evidence.deliveredBy : null,
      receiverPhone: typeof evidence.receiverPhone === "string" ? evidence.receiverPhone : null,
      correctProduct: typeof checklist.correctProduct === "boolean" ? checklist.correctProduct : null,
      noVisibleDefect: typeof checklist.noDefectBeforeRental === "boolean" ? checklist.noDefectBeforeRental : null,
      customerAgreed: typeof checklist.customerAgreed === "boolean" ? checklist.customerAgreed : null,
      decidedAt: booking.confirmedAt?.toISOString?.() ?? null,
      receivedAt: confirmed ? booking.confirmedAt?.toISOString?.() ?? null : null,
      confirmedBy: booking.confirmedBy ?? null,
      history: Array.isArray(evidence.history) ? evidence.history : [],
    };
  }

  private serializeReturnEvidence(
    deliveryRecords: any[] | undefined | null,
    method: "return" | "exchange_return",
    options?: { hasOpenExchange?: boolean },
  ) {
    const allRecords = (deliveryRecords ?? []).filter((r: any) => r.method === method);
    const records =
      method === "exchange_return" && options?.hasOpenExchange
        ? allRecords.filter((r: any) => !r.receivedAt)
        : allRecords;
    const record =
      records.find((r: any) => Array.isArray(r.returnImages) && r.returnImages.length > 0) ??
      records[0];
    if (!record) return null;
    return {
      images: Array.isArray(record.returnImages) ? record.returnImages : [],
      customerSubmittedAt: record.customerSubmittedAt ? new Date(record.customerSubmittedAt).toISOString() : null,
      carrierName: record.carrierName ?? null,
      trackingCode: record.trackingCode ?? null,
      note: record.note ?? null,
      receivedAt: record.receivedAt ? new Date(record.receivedAt).toISOString() : null,
      packageReceipt: serializeReturnPackageReceipt(
        records.find((r: any) => Boolean(r.packageCondition)) ?? null,
      ),
    };
  }

  private serializeBooking(booking: any, days?: number) {
    const start = new Date(booking.rentalStartDate);
    const end = new Date(booking.rentalEndDate);
    const computedDays = days ?? Math.round(
      (Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate()) -
        Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate())) / MS_PER_DAY,
    ) + 1;

    // Chỉ đơn còn giữ đồ mới "quá hạn" — đã trả/đã huỷ thì ngày trễ không còn ý nghĩa.
    const overdueDays = this.overdueDays(booking.rentalEndDate);
    const isOverdue = overdueDays > 0 && OVERDUE_ELIGIBLE_STATUSES.includes(booking.status);
    const accessoryRows: any[] = booking.accessoryItems ?? booking.booking_accessory_items ?? [];

    return {
      id: booking.id,
      status: booking.status,
      rentalStartDate: start.toISOString().slice(0, 10),
      rentalEndDate: end.toISOString().slice(0, 10),
      days: computedDays,
      pickupMethod: booking.pickupMethod,
      subtotal: Number(booking.subtotal ?? booking.rentalTotal),
      discountTotal: Number(booking.discountTotal ?? 0),
      voucherCode: booking.voucherCode ?? null,
      rentalTotal: Number(booking.rentalTotal),
      depositTotal: Number(booking.depositTotal),
      shippingFee: Number(booking.shippingFee ?? 0),
      penaltyTotal: Number(booking.penaltyTotal ?? 0),
      overdueDays: isOverdue ? overdueDays : 0,
      overdueFeePerDay: OVERDUE_FEE_PER_DAY,
      overdueAmount: isOverdue ? overdueDays * OVERDUE_FEE_PER_DAY : 0,
      note: booking.note,
      deliveryAddressId: booking.deliveryAddressId ?? null,
      deliveryAddress: booking.deliveryAddress ? {
        id: booking.deliveryAddress.id,
        receiverName: booking.deliveryAddress.receiverName,
        phone: booking.deliveryAddress.phone,
        line1: booking.deliveryAddress.line1,
        ward: booking.deliveryAddress.ward,
        district: booking.deliveryAddress.district,
        city: booking.deliveryAddress.city,
      } : null,
      deliverySnapshot: readBookingDeliverySnapshot(booking),
      paymentMethod: booking.paymentMethod ?? "cash",
      paymentDueAt: booking.paymentDueAt ? new Date(booking.paymentDueAt).toISOString() : null,
      paidPaymentMethod:
        (booking.payments ?? []).find((p: any) => p.status === PaymentStatus.paid)?.paymentMethod ?? null,
      createdAt: booking.createdAt.toISOString(),
      handover: this.serializeHandover(booking),
      returnEvidence: this.serializeReturnEvidence(booking.deliveryRecords, "return"),
      exchangeReturnEvidence: this.serializeReturnEvidence(booking.deliveryRecords, "exchange_return", {
        hasOpenExchange: (booking.complaints ?? []).some(
          (c: any) =>
            c.resolutionOption === "exchange" &&
            (c.status === "open" || c.status === "awaiting_return" || c.status === "under_review"),
        ),
      }),
      exchangeOldItem: (() => {
        const exchangeComplaint = (booking.complaints ?? []).find(
          (c: any) =>
            c.resolutionOption === "exchange" &&
            (c.status === "open" || c.status === "awaiting_return" || c.status === "under_review"),
        );
        if (!exchangeComplaint) return null;
        const incidents: any[] = booking.incidents ?? [];
        const matched =
          incidents.find((inc: any) => (inc.snapshot as any)?.complaintId === exchangeComplaint.id) ??
          incidents[0];
        if (!matched) return null;
        const snap = (matched.snapshot ?? {}) as Record<string, unknown>;
        return {
          complaintId: exchangeComplaint.id,
          garmentName: (snap.garmentName as string) ?? (snap.name as string) ?? "Mẫu cũ",
          sizeLabel: (snap.sizeLabel as string | null) ?? null,
          assetCode: (snap.assetCode as string | null) ?? matched.assetCode ?? null,
          imageUrl: (snap.imageUrl as string | null) ?? null,
          swapped: matched.status === "resolved" && matched.resolution === "replaced",
        };
      })(),
      exchangeHistory: (() => {
        const incidents: any[] = booking.incidents ?? [];
        const changeRequests: any[] = booking.changeRequests ?? [];
        // complaints đã sắp mới nhất → cũ nhất (`createdAt desc`).
        const exchangeComplaints = (booking.complaints ?? []).filter(
          (c: any) => c.resolutionOption === "exchange",
        );
        const mapped = exchangeComplaints.map((c: any) => {
          const matched =
            incidents.find((inc: any) => (inc.snapshot as any)?.complaintId === c.id) ?? null;
          const snap = (matched?.snapshot ?? {}) as Record<string, unknown>;
          const matchedCr = matched?.changeRequestId
            ? changeRequests.find((cr: any) => cr.id === matched.changeRequestId) ?? null
            : null;
          const crReplacements = Array.isArray((matchedCr?.selection as any)?.replacements)
            ? ((matchedCr.selection as any).replacements as Array<Record<string, unknown>>)
            : [];
          const crReplacement =
            crReplacements.find((r) => r.incidentId === matched?.id) ?? crReplacements[0] ?? null;
          const hasSnapshotItem = Boolean(crReplacement?.name || crReplacement?.sizeLabel);
          return {
            complaintId: c.id,
            category: c.category,
            status: c.status,
            faultParty: c.faultParty,
            resolvedNote: c.resolvedNote ?? null,
            createdAt: c.createdAt ? new Date(c.createdAt).toISOString() : null,
            resolvedAt: c.resolvedAt ? new Date(c.resolvedAt).toISOString() : null,
            swapped: matched ? matched.status === "resolved" && matched.resolution === "replaced" : false,
            oldItem: matched
              ? {
                  garmentName: (snap.garmentName as string) ?? (snap.name as string) ?? "Mẫu cũ",
                  sizeLabel: (snap.sizeLabel as string | null) ?? null,
                  assetCode: (snap.assetCode as string | null) ?? matched.assetCode ?? null,
                  imageUrl: (snap.imageUrl as string | null) ?? null,
                }
              : null,
            newItem: hasSnapshotItem
              ? {
                  garmentName: (crReplacement!.name as string) ?? "Mẫu mới",
                  sizeLabel: (crReplacement!.sizeLabel as string | null) ?? null,
                }
              : null,
          };
        });
        // Với dữ liệu cũ chưa lưu name/sizeLabel trong selection.replacements:
        // lần đổi cũ hơn (index i) đã đổi sang đúng `oldItem` của lần đổi kế tiếp (index i - 1);
        // lần đổi mới nhất (index 0) đổi sang `booking.items[0]`.
        const currentItem = booking.items?.[0];
        for (let i = 0; i < mapped.length; i++) {
          if (mapped[i].newItem || !mapped[i].swapped) continue;
          const nextNewer = i > 0 ? mapped[i - 1].oldItem : null;
          if (nextNewer) {
            mapped[i].newItem = {
              garmentName: nextNewer.garmentName,
              sizeLabel: nextNewer.sizeLabel,
            };
          } else if (i === 0 && currentItem) {
            mapped[i].newItem = {
              garmentName: currentItem.garment_sizes?.garments?.name ?? "Mẫu mới",
              sizeLabel: currentItem.garment_sizes?.size_label ?? null,
            };
          }
        }
        return mapped;
      })(),
      deliveredAt: (() => {
        const record = (booking.deliveryRecords ?? []).find((r: any) => r.method === "delivery" && r.deliveredAt);
        return record?.deliveredAt ? new Date(record.deliveredAt).toISOString() : null;
      })(),
      confirmedAt: booking.confirmedAt ? new Date(booking.confirmedAt).toISOString() : null,
      complaints: (booking.complaints ?? []).map((c: any) => ({
        id: c.id,
        category: c.category,
        status: c.status,
        resolutionOption: c.resolutionOption,
        faultParty: c.faultParty,
        resolvedNote: c.resolvedNote ?? null,
        createdAt: c.createdAt ? new Date(c.createdAt).toISOString() : null,
      })),
      inspectionSummaries: (booking.inspections ?? []).map((s: any) => ({
        id: s.id,
        status: s.status,
        completedAt: s.completedAt ? new Date(s.completedAt).toISOString() : null,
        penaltyTotal: (s.findings ?? []).reduce((sum: number, f: any) => sum + Number(f.penaltyAmount ?? 0), 0),
      })),
      items: (booking.items ?? []).map((item: any) => ({
        id: item.id,
        garmentSizeId: item.garment_size_id,
        garmentId: item.garmentId,
        garmentName: item.garment_sizes?.garments?.name ?? null,
        imageUrl: item.garment_sizes?.garments?.images?.[0]?.imageUrl ?? null,
        sizeLabel: item.garment_sizes?.size_label ?? null,
        dailyPrice: Number(item.dailyPrice),
        basePrice: Number(item.basePrice ?? item.dailyPrice),
        discountPrice: Number(item.discountPrice ?? item.dailyPrice),
        appliedPriceRule: item.appliedPriceRule ?? null,
        depositAmount: Number(item.depositAmount),
        garmentAssetId: item.garmentAssetId ?? item.garmentAsset?.id ?? null,
        assetCode: item.garmentAsset?.assetCode ?? null,
        assetStatus: item.garmentAsset?.status ?? null,
        conditionNote: item.garmentAsset?.conditionNote ?? null,
        purchaseCost: item.garmentAsset?.purchaseCost ? Number(item.garmentAsset.purchaseCost) : null,
      })),
      accessories: accessoryRows.map((row: any) => ({
        id: row.id,
        bookingItemId: row.bookingItemId ?? row.booking_item_id ?? null,
        garmentSizeId: row.bookingItem?.garment_size_id ?? null,
        garmentId: row.bookingItem?.garmentId ?? null,
        accessoryId: row.accessoryId ?? row.accessory_id,
        accessoryCode: row.accessory?.code ?? null,
        accessoryName: row.accessory?.name ?? null,
        imageUrl: row.accessory?.image_url ?? null,
        quantity: row.quantity ?? 1,
        unitPrice: Number(row.unitPrice ?? row.unit_price ?? 0),
        isIncluded: row.isIncluded ?? row.is_included ?? true,
        rentalTotal: Number(row.rentalTotal ?? row.rental_total ?? 0),
        accessoryAssetId: row.accessoryAssetId ?? row.accessory_asset_id ?? null,
        assetCode: row.accessoryAsset?.asset_code ?? null,
        purchaseCost: Number(row.accessoryAsset?.purchase_cost ?? 0),
        conditionStatus: row.conditionStatus ?? row.condition_status ?? null,
        conditionNote: row.conditionNote ?? row.condition_note ?? null,
        inspectedAt: row.inspectedAt?.toISOString?.() ?? row.inspected_at?.toISOString?.() ?? null,
        penaltyAmount: Number(row.penaltyAmount ?? row.penalty_amount ?? 0),
        conditionImages: row.conditionImages ?? row.condition_images ?? [],
      })),
    };
  }

  async exportHandoverSlip(id: string, user: AuthenticatedUser) {
    const booking = await this.prisma.booking.findUnique({
      where: { id },
      include: {
        items: {
          include: {
            garment_sizes: {
              include: { garments: true },
            },
            garmentAsset: true,
          },
        },
        accessoryItems: {
          include: {
            accessory: true,
            accessoryAsset: true,
          },
        },
        customer: { select: { profile: { select: { fullName: true, phone: true } }, email: true } },
        deliveryAddress: true,
        deliveryRecords: { orderBy: { createdAt: "desc" } },
      },
    });

    if (!booking) {
      throw new NotFoundException("Đơn đặt không tồn tại.");
    }

    if (user.role === "customer" && booking.customerId !== user.id) {
      throw new ForbiddenException("Bạn không có quyền truy cập đơn đặt này.");
    }

    const { days } = parseRentalDateRange(booking.rentalStartDate, booking.rentalEndDate);
    const rentalDays = days;

    const items = booking.items.map((it) => {
      const dailyPrice = Number(it.dailyPrice ?? it.basePrice ?? 0);
      const lineRentalTotal = dailyPrice > 0 ? dailyPrice * rentalDays : Number(it.basePrice ?? 0);
      return {
        id: it.id,
        dailyPrice,
        rentalDays,
        rentalPrice: lineRentalTotal,
        depositPrice: Number(it.depositAmount ?? 0),
        garment: { name: it.garment_sizes?.garments?.name ?? "Trang phục cổ phục" },
        size: it.garment_sizes ? { sizeLabel: it.garment_sizes.size_label } : null,
        garmentAsset: it.garmentAsset ? { assetCode: it.garmentAsset.assetCode } : null,
      };
    });

    const accessories = booking.accessoryItems.map((acc) => {
      const unitPrice = Number(acc.unitPrice ?? 0);
      const accRentalTotal = Number(acc.rentalTotal ?? (unitPrice > 0 ? unitPrice * (acc.quantity ?? 1) : 0));
      return {
        id: acc.id,
        quantity: acc.quantity ?? 1,
        unitPrice,
        rentalPrice: accRentalTotal,
        depositPrice: 0,
        accessory: { name: acc.accessory?.name ?? "Phụ kiện" },
        accessoryAsset: acc.accessoryAsset ? { assetCode: acc.accessoryAsset.asset_code } : null,
      };
    });

    const calculatedSubtotal =
      items.reduce((s, it) => s + it.rentalPrice, 0) +
      accessories.reduce((s, a) => s + a.rentalPrice, 0);

    const rawSubtotal = Number(booking.subtotal ?? 0);
    const rentalTotal = Number(booking.rentalTotal ?? 0);
    const shippingFee = Number(booking.shippingFee ?? 0);
    let discountTotal = Number(booking.discountTotal ?? 0);

    // Giá gốc niêm yết ban đầu (trước mọi ưu đãi/giảm giá theo ngày hay voucher)
    // = Tổng (đơn giá ngày * số ngày thuê) của từng món
    const originalSubtotal = Math.max(calculatedSubtotal, rawSubtotal, rentalTotal);

    // Mức chiết khấu giảm giá thực tế (bao gồm voucher, giảm thành viên, hoặc chính sách ưu đãi ngày thuê)
    const implicitDiscount = Math.max(0, originalSubtotal + shippingFee - rentalTotal);
    if (implicitDiscount > discountTotal) {
      discountTotal = implicitDiscount;
    }

    const subtotal = Math.max(originalSubtotal, rentalTotal + discountTotal - shippingFee);

    // Xác định tên lý do/chính sách ưu đãi
    let discountReason: string | null = null;
    if (booking.voucherCode) {
      discountReason = `Mã voucher: ${booking.voucherCode}`;
    } else if (booking.items.some((it) => it.appliedPriceRule)) {
      discountReason = "Ưu đãi chính sách giá thuê theo ngày";
    } else if (booking.note && booking.note.includes("Ưu đãi thành viên")) {
      const match = booking.note.match(/Ưu đãi thành viên[^:\n]*/);
      discountReason = match ? match[0] : "Ưu đãi khách hàng thân thiết";
    } else if (discountTotal > 0) {
      discountReason = "Ưu đãi giảm giá ngày thuê";
    }

    const handoverData: HandoverSlipData = {
      id: booking.id,
      status: booking.status,
      pickupMethod: booking.pickupMethod,
      rentalStartDate: booking.rentalStartDate,
      rentalEndDate: booking.rentalEndDate,
      rentalDays,
      subtotal,
      discountTotal,
      shippingFee,
      rentalTotal,
      depositTotal: Number(booking.depositTotal),
      voucherCode: booking.voucherCode,
      discountReason,
      paymentMethod: booking.paymentMethod,
      customer: {
        email: booking.customer.email,
        profile: booking.customer.profile,
      },
      deliveryAddress: booking.deliveryAddress,
      handover: this.serializeHandover(booking),
      items,
      accessories,
    };

    const buffer = await this.exportService.generateHandoverSlip(handoverData);
    const prefix = booking.pickupMethod === "delivery" ? "van-don-giao-hang" : "phieu-ban-giao";
    const filename = `${prefix}-${booking.id.slice(0, 8)}.pdf`;

    return { buffer, filename };
  }
}





