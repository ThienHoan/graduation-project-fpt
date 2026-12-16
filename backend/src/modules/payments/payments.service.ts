import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  forwardRef,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { BookingStatus, PaymentStatus, Prisma } from "@prisma/client";
import { PayOS } from "@payos/node";
import { ok } from "../../common/api-response";
import { primaryFrontendUrl } from "../../common/frontend-url";
import { ensureCancellationRefunds } from "../../common/settlement/settlement.helper";
import { PrismaService } from "../../prisma/prisma.service";
import type { AuthenticatedUser } from "../auth/auth-user";
import { BookingChangeRequestsService } from "../bookings/booking-change-requests.service";
import { BookingExtensionsService } from "../bookings/booking-extensions.service";
import { NotificationsService } from "../notifications/notifications.service";
import { BookingIncidentsService } from "../bookings/booking-incidents.service";

const PAYMENTABLE_STATUSES: BookingStatus[] = [
  BookingStatus.pending_confirmation,
  BookingStatus.awaiting_payment,
  BookingStatus.confirmed,
];

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);
  private readonly payos: PayOS;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    @Optional() private readonly extensions?: BookingExtensionsService,
    @Optional() private readonly notifications?: NotificationsService,
    @Optional() private readonly incidents?: BookingIncidentsService,
    @Optional()
    @Inject(forwardRef(() => BookingChangeRequestsService))
    private readonly changeRequests?: BookingChangeRequestsService,
  ) {
    this.payos = new PayOS({
      clientId: this.config.get<string>("PAYOS_CLIENT_ID") ?? "",
      apiKey: this.config.get<string>("PAYOS_API_KEY") ?? "",
      checksumKey: this.config.get<string>("PAYOS_CHECKSUM_KEY") ?? "",
    });
  }

  /** Creates/reuses a durable intent before making any provider request. */
  async createPaymentLink(bookingId: string, customerId: string) {
    await this.releaseClosedPayosIntents(bookingId);
    const intent = await this.prisma.runSerializable(async (tx) => {
      // Serialize intents per booking at the database level; this survives
      // multiple app processes and does not rely on an in-memory mutex.
      if (typeof (tx as any).$queryRawUnsafe === "function") {
        await (tx as any).$queryRawUnsafe("SELECT id FROM bookings WHERE id = $1::uuid FOR UPDATE", bookingId);
        // Order codes are global in PayOS. A transaction-scoped advisory lock
        // closes the check-then-insert gap between different bookings without
        // requiring a schema migration or an in-memory process lock.
        if (typeof (tx as any).$executeRawUnsafe === "function") {
          await (tx as any).$executeRawUnsafe("SELECT pg_advisory_xact_lock(hashtext('payments:payos-order-code'))");
        }
      }
      const booking = await tx.booking.findUnique({
        where: { id: bookingId },
        include: {
          items: { include: { garment_sizes: { include: { garments: true } } } },
          accessoryItems: { select: { bookingItemId: true, rentalTotal: true } },
          payments: true,
        },
      });
      if (!booking) throw new NotFoundException("Booking not found.");
      if (booking.customerId !== customerId) throw new ForbiddenException("Booking does not belong to you.");
      if (!PAYMENTABLE_STATUSES.includes(booking.status)) {
        throw new BadRequestException("Booking is not awaiting payment.");
      }

      const amount = new Prisma.Decimal(booking.rentalTotal)
        .plus(booking.depositTotal)
        .plus(booking.shippingFee);
      if (amount.lte(0)) throw new BadRequestException("Booking has no payable amount.");

      const existing = booking.payments
        .filter((payment) => payment.provider === "payos" && payment.status === PaymentStatus.pending && payment.providerTransactionId)
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
      if (existing && new Prisma.Decimal(existing.amount).equals(amount)) {
        return {
          bookingId,
          paymentId: existing.id,
          orderCode: Number(existing.providerTransactionId),
          amount: Math.round(amount.toNumber()),
          items: this.buildItems(booking, amount),
        };
      }

      // The deterministic value is stable for every process/retry and is
      // checked against existing rows before insert. No provider call occurs
      // in this transaction callback.
      let orderCode = this.allocateOrderCode(bookingId, booking.payments.map((p) => p.providerTransactionId));
      while (await tx.payment.findFirst({ where: { provider: "payos", providerTransactionId: String(orderCode) }, select: { id: true } })) {
        orderCode += 1;
      }
      const payment = await tx.payment.create({
        data: {
          bookingId,
          provider: "payos",
          providerTransactionId: String(orderCode),
          paymentMethod: "qr_code",
          amount,
          depositAmount: booking.depositTotal,
          status: PaymentStatus.pending,
        },
      });
      return {
        bookingId,
        paymentId: payment.id,
        orderCode,
        amount: Math.round(amount.toNumber()),
        items: this.buildItems(booking, amount),
      };
    });

    const frontendUrl = primaryFrontendUrl(this.config.get<string>("FRONTEND_URL"));
    try {
      const paymentLinkRes = await this.payos.paymentRequests.create({
        orderCode: intent.orderCode,
        amount: intent.amount,
        description: `Thue trang phuc ${intent.bookingId.slice(0, 8)}`,
        cancelUrl: `${frontendUrl}/booking/payment?bookingId=${intent.bookingId}&cancelled=1`,
        returnUrl: `${frontendUrl}/booking/payment?bookingId=${intent.bookingId}`,
        items: intent.items,
      });
      return ok({
        checkoutUrl: paymentLinkRes.checkoutUrl,
        qrCode: paymentLinkRes.qrCode,
        orderCode: intent.orderCode,
        amount: intent.amount,
      });
    } catch (error) {
      // A timeout does not mean PayOS did not create the order. Probe the same
      // stable order code; callers can retry without creating another intent.
      try {
        const existing = await this.payos.paymentRequests.get(intent.orderCode);
        if (existing?.status === "PENDING") {
          throw new BadRequestException("Liên kết thanh toán đang được PayOS xử lý. Vui lòng thử lại sau.");
        }
      } catch (probeError) {
        this.logger.warn(`PayOS intent ${intent.orderCode} is unresolved: ${this.errorMessage(probeError)}`);
      }
      this.logger.warn(`PayOS create failed for intent ${intent.paymentId}: ${this.errorMessage(error)}`);
      throw new BadRequestException("Không thể tạo liên kết thanh toán. Vui lòng thử lại.");
    }
  }

  async handleWebhook(body: any) {
    let webhookData: any;
    try {
      webhookData = await this.payos.webhooks.verify(body);
    } catch {
      this.logger.warn("Invalid PayOS webhook signature");
      return ok({ message: "Invalid signature, ignored." });
    }
    if (body?.code !== "00") return ok({ message: "Non-success webhook, ignored." });

    const orderCode = String(webhookData.orderCode);
    const currency = String(webhookData.currency ?? body?.data?.currency ?? "VND").toUpperCase();
    if (currency !== "VND") return ok({ message: "Payment currency mismatch." });
    const matches = await this.prisma.payment.findMany({
      where: { provider: "payos", providerTransactionId: orderCode },
      include: { booking: true },
    });
    if (matches.length !== 1) return ok({ message: matches.length ? "Ambiguous payment intent." : "No matching payment." });
    const payment = matches[0];
    const providerAmount = Number(webhookData.amount ?? body?.data?.amount);
    if (!Number.isFinite(providerAmount) || Math.round(providerAmount) !== Math.round(Number(payment.amount))) {
      return ok({ message: "Payment amount mismatch." });
    }
    // Tiền về sau khi PayOS đã bị đóng/hủy (payment cancelled/failed): KHÔNG đổi
    // trạng thái đơn, KHÔNG tự hoàn. Chỉ ghi nhận khoản tiền không khớp và báo
    // manager để xử lý hoàn tiền thủ công. Không nới `markAsPaidTx`.
    if (payment.status === PaymentStatus.cancelled || payment.status === PaymentStatus.failed) {
      await this.recordUnmatchedPayment(payment.id, payment.bookingId, orderCode, payment.amount);
      return ok({ message: "Late payment recorded for manual handling." });
    }
    await this.markAsPaid(payment.id, payment.bookingId, "Thanh toán qua PayOS thành công");
    return ok({ message: "Payment processed successfully." });
  }

  /**
   * Khoản tiền về sau khi payment đã `cancelled/failed`: ghi 1 `financialTransaction`
   * (`payment_unmatched`) và báo manager. Idempotent theo `paymentId` để webhook gửi
   * lại không tạo dòng thứ hai; `note` giữ `orderCode` để đối chiếu thủ công.
   */
  private async recordUnmatchedPayment(
    paymentId: string,
    bookingId: string,
    orderCode: string,
    amount: Prisma.Decimal | number,
  ) {
    const recorded = await this.prisma.runSerializable(async (tx) => {
      const existing = await tx.financialTransaction.findFirst({
        where: { paymentId, transactionType: "payment_unmatched" },
        select: { id: true },
      });
      if (existing) return false;
      await tx.financialTransaction.create({
        data: {
          bookingId,
          paymentId,
          transactionType: "payment_unmatched",
          amount: new Prisma.Decimal(amount),
          note: orderCode,
        },
      });
      return true;
    });
    if (!recorded || !this.notifications) return;
    try {
      await this.notifications.notifyRoles({
        roles: ["manager_owner"],
        templateKey: "booking.staff.payment_unmatched",
        data: { bookingCode: bookingId.slice(0, 8).toUpperCase(), amount: String(amount), orderCode },
      });
    } catch (error) {
      this.logger.warn(`Không gửi được thông báo thanh toán muộn cho payment ${paymentId}: ${this.errorMessage(error)}`);
    }
  }

  // ── Gia hạn thuê ───────────────────────────────────────────────────────────

  /**
   * Khách gia hạn N ngày: giữ lịch (dời ngày trả) rồi tạo link PayOS cho phí gia hạn.
   * Link hết hạn cùng lúc với thời gian giữ lịch để khách không trả tiền muộn.
   */
  async createExtensionPaymentLink(bookingId: string, customerId: string, days: number) {
    if (!this.extensions) throw new BadRequestException("Tính năng gia hạn chưa sẵn sàng.");
    const extension = await this.extensions.requestExtension(customerId, bookingId, days);
    const summary = {
      extensionId: extension.id,
      amount: Math.round(Number(extension.amount)),
      previousEndDate: extension.previousEndDate.toISOString().slice(0, 10),
      newEndDate: extension.newEndDate.toISOString().slice(0, 10),
      expiresAt: extension.expiresAt.toISOString(),
    };

    // Ngày gia hạn trùng đơn đặt trước → chỉ gửi yêu cầu cho Quản lý duyệt, chưa thu tiền.
    if (extension.status === "awaiting_review") {
      return ok({ ...summary, checkoutUrl: null, applied: false, requiresReview: true });
    }

    const result = await this.createExtensionCheckout(extension, bookingId);
    if (!result.ok) {
      await this.extensions.abortPending(extension.id, "Không tạo được link thanh toán gia hạn");
      throw new BadRequestException("Không thể tạo liên kết thanh toán gia hạn. Vui lòng thử lại.");
    }
    return ok({ ...summary, checkoutUrl: result.checkoutUrl, applied: result.applied, requiresReview: false });
  }

  /**
   * Quản lý duyệt yêu cầu gia hạn trùng đơn đặt trước sau khi kiểm tra kho.
   * Kho vẫn chưa đủ thì `approveReview` từ chối (đơn đặt trước luôn ưu tiên).
   * Duyệt xong: giữ lịch, tạo link PayOS và báo khách thanh toán.
   */
  async approveExtension(extensionId: string, managerId: string, note?: string | null) {
    if (!this.extensions) throw new BadRequestException("Tính năng gia hạn chưa sẵn sàng.");
    const extension = await this.extensions.approveReview(extensionId, managerId, note);
    const result = await this.createExtensionCheckout(extension, extension.bookingId);
    if (!result.ok) {
      await this.extensions.revertApproval(extension.id, "Duyệt xong nhưng không tạo được link thanh toán — vui lòng duyệt lại");
      throw new BadRequestException("Không tạo được liên kết thanh toán cho khách. Yêu cầu đã được đưa lại hàng chờ duyệt, vui lòng thử lại.");
    }
    if (!result.applied) {
      await this.extensions.notifyApproved(extension, extension.customerId, extension.bookingStatus, result.checkoutUrl);
    }
    return ok({
      extensionId: extension.id,
      status: result.applied ? "applied" : "pending",
      checkoutUrl: result.checkoutUrl,
      expiresAt: extension.expiresAt.toISOString(),
    });
  }

  /** Tạo link PayOS cho yêu cầu đang giữ lịch (phí 0đ thì áp dụng luôn). */
  private async createExtensionCheckout(
    extension: { id: string; amount: unknown; extraDays: number; expiresAt: Date },
    bookingId: string,
  ): Promise<{ ok: true; checkoutUrl: string | null; applied: boolean } | { ok: false }> {
    if (!this.extensions) throw new BadRequestException("Tính năng gia hạn chưa sẵn sàng.");
    const amount = Math.round(Number(extension.amount));

    // Phí bằng 0 (vd. toàn món miễn phí ngày thêm) → áp dụng ngay, không cần thanh toán.
    if (amount <= 0) {
      await this.extensions.applyPendingExtension(extension.id);
      return { ok: true, checkoutUrl: null, applied: true };
    }

    const intent = await this.prisma.runSerializable(async (tx) => {
      if (typeof (tx as any).$executeRawUnsafe === "function") {
        await (tx as any).$executeRawUnsafe("SELECT pg_advisory_xact_lock(hashtext('payments:payos-order-code'))");
      }
      const existing = await tx.payment.findMany({ where: { bookingId }, select: { providerTransactionId: true } });
      let orderCode = this.allocateOrderCode(bookingId, existing.map((p) => p.providerTransactionId));
      while (await tx.payment.findFirst({ where: { provider: "payos", providerTransactionId: String(orderCode) }, select: { id: true } })) {
        orderCode += 1;
      }
      const payment = await tx.payment.create({
        data: {
          bookingId,
          provider: "payos",
          providerTransactionId: String(orderCode),
          paymentMethod: "qr_code",
          amount,
          depositAmount: 0,
          status: PaymentStatus.pending,
        },
      });
      return { paymentId: payment.id, orderCode };
    });

    const frontendUrl = primaryFrontendUrl(this.config.get<string>("FRONTEND_URL"));
    try {
      const link = await this.payos.paymentRequests.create({
        orderCode: intent.orderCode,
        amount,
        description: `Gia han ${bookingId.slice(0, 8)}`,
        items: [{ name: `Gia hạn thuê ${extension.extraDays} ngày`, quantity: 1, price: amount }],
        cancelUrl: `${frontendUrl}/booking/extension?extensionId=${extension.id}&cancelled=1`,
        returnUrl: `${frontendUrl}/booking/extension?extensionId=${extension.id}`,
        expiredAt: Math.floor(extension.expiresAt.getTime() / 1000),
      });
      await this.extensions.attachPayment(extension.id, intent.paymentId, link.checkoutUrl);
      return { ok: true, checkoutUrl: link.checkoutUrl, applied: false };
    } catch (error) {
      this.logger.warn(`PayOS create failed for extension ${extension.id}: ${this.errorMessage(error)}`);
      await this.prisma.payment.updateMany({
        where: { id: intent.paymentId, status: PaymentStatus.pending },
        data: { status: PaymentStatus.cancelled },
      });
      return { ok: false };
    }
  }

  /**
   * §7.3 / §12 — Tạo PayOS link cho PHẦN CHÊNH của yêu cầu đổi mẫu/bỏ món.
   * Payment intent được ghi trước (bền vững) rồi mới gọi PayOS; lỗi PayOS thì
   * đóng intent `cancelled`. Caller liên kết `paymentId` + `checkoutUrl` vào
   * `BookingChangeRequest` và chuyển request sang `awaiting_payment`.
   */
  async createChangeRequestPaymentLink(input: {
    bookingId: string;
    requestId: string;
    amount: number;
    depositAmount: number;
    expiresAt: Date;
  }) {
    const amount = Math.round(input.amount);
    if (amount <= 0) throw new BadRequestException("Không có phần chênh cần thanh toán.");

    const intent = await this.prisma.runSerializable(async (tx) => {
      if (typeof (tx as any).$executeRawUnsafe === "function") {
        await (tx as any).$executeRawUnsafe("SELECT pg_advisory_xact_lock(hashtext('payments:payos-order-code'))");
      }
      const existing = await tx.payment.findMany({
        where: { bookingId: input.bookingId },
        select: { providerTransactionId: true },
      });
      let orderCode = this.allocateOrderCode(input.bookingId, existing.map((p) => p.providerTransactionId));
      while (
        await tx.payment.findFirst({
          where: { provider: "payos", providerTransactionId: String(orderCode) },
          select: { id: true },
        })
      ) {
        orderCode += 1;
      }
      const payment = await tx.payment.create({
        data: {
          bookingId: input.bookingId,
          provider: "payos",
          providerTransactionId: String(orderCode),
          paymentMethod: "qr_code",
          amount,
          // `depositAmount` = phần cọc thu thêm để `markAsPaidTx` tách doanh thu thuê/cọc.
          depositAmount: Math.max(0, Math.round(input.depositAmount)),
          status: PaymentStatus.pending,
        },
      });
      return { paymentId: payment.id, orderCode };
    });

    const frontendUrl = primaryFrontendUrl(this.config.get<string>("FRONTEND_URL"));
    // Kèm `bookingId` để trang kết quả quay lại đúng trang sự cố của đơn.
    const returnUrl = `${frontendUrl}/booking/change-payment?requestId=${input.requestId}&bookingId=${input.bookingId}`;
    try {
      const link = await this.payos.paymentRequests.create({
        orderCode: intent.orderCode,
        amount,
        description: `Doi mau ${input.bookingId.slice(0, 8)}`,
        items: [{ name: "Phần chênh đổi mẫu/bỏ món", quantity: 1, price: amount }],
        cancelUrl: `${returnUrl}&cancelled=1`,
        returnUrl,
        expiredAt: Math.floor(input.expiresAt.getTime() / 1000),
      });
      return { paymentId: intent.paymentId, checkoutUrl: link.checkoutUrl as string };
    } catch (error) {
      this.logger.warn(`PayOS create failed for change request ${input.requestId}: ${this.errorMessage(error)}`);
      await this.prisma.payment.updateMany({
        where: { id: intent.paymentId, status: PaymentStatus.pending },
        data: { status: PaymentStatus.cancelled },
      });
      throw new BadRequestException("Không thể tạo liên kết thanh toán phần chênh. Vui lòng thử lại.");
    }
  }

  /** §13.2 — Poll trạng thái thanh toán phần chênh của yêu cầu đổi mẫu/bỏ món. */
  async getChangeRequestStatus(requestId: string, user: AuthenticatedUser) {
    const load = () =>
      this.prisma.bookingChangeRequest.findUnique({
        where: { id: requestId },
        include: { booking: { select: { customerId: true } }, payment: true },
      });
    let request = await load();
    if (!request) throw new NotFoundException("Không tìm thấy yêu cầu đổi.");
    const isStaff = ["staff", "manager_owner", "admin"].includes(user.role);
    if (request.booking.customerId !== user.id && !isStaff) {
      throw new ForbiddenException("You cannot view this payment.");
    }
    // Webhook có thể chưa về: đối soát trực tiếp với PayOS rồi đọc lại request
    // (markAsPaid → afterPaymentPaid → handlePaymentPaid có thể đã áp dụng).
    if (request.payment?.status === PaymentStatus.pending && request.payment.providerTransactionId) {
      await this.reconcileWithPayos(request.payment);
      request = (await load()) ?? request;
    }
    const holdExpiresAt = new Date(request.holdExpiresAt);
    return ok({
      requestId: request.id,
      status: request.status,
      paid: request.payment?.status === PaymentStatus.paid,
      chargeAmount: Number(request.chargeAmount),
      checkoutUrl: request.checkoutUrl,
      countdownSeconds: Math.max(0, Math.round((holdExpiresAt.getTime() - Date.now()) / 1000)),
    });
  }

  /**
   * Khách bấm "Thanh toán lại" sau khi huỷ trên cổng PayOS. Link cũ đã chết
   * (PayOS không cho tái sử dụng orderCode) nên phải cấp một link MỚI cho cùng
   * yêu cầu đổi, vẫn trong hạn giữ chỗ ban đầu.
   *
   * - Payment cũ còn PENDING thật ở PayOS → trả lại đúng link đó (không mở 2 link).
   * - PayOS đã PAID (webhook lỡ mất) → đối soát + áp dụng ngay.
   * - PayOS CANCELLED/EXPIRED/không tồn tại → đóng intent cũ rồi tạo orderCode mới.
   */
  async retryChangeRequestPayment(requestId: string, user: AuthenticatedUser) {
    const request = await this.prisma.bookingChangeRequest.findUnique({
      where: { id: requestId },
      include: { booking: { select: { customerId: true } }, payment: true },
    });
    if (!request) throw new NotFoundException("Không tìm thấy yêu cầu đổi.");
    const isStaff = ["staff", "manager_owner", "admin"].includes(user.role);
    if (request.booking.customerId !== user.id && !isStaff) {
      throw new ForbiddenException("You cannot pay this request.");
    }
    // Đã xử lý xong (kể cả chuyển manager) → chỉ trả trạng thái hiện tại.
    if (request.status === "applied" || request.status === "needs_manager") {
      return this.getChangeRequestStatus(requestId, user);
    }
    if (request.status !== "awaiting_payment" && request.status !== "quoted") {
      throw new ConflictException("Yêu cầu này không còn ở bước thanh toán.");
    }
    if (request.holdExpiresAt.getTime() <= Date.now()) {
      throw new ConflictException("Giữ chỗ đã hết hạn, vui lòng chọn lại mẫu khác.");
    }

    const frozen = (request.afterSnapshot ?? {}) as Record<string, unknown>;
    const chargeAmount = Math.round(Number(request.chargeAmount ?? frozen.chargeAmount ?? 0));
    if (chargeAmount <= 0) {
      throw new BadRequestException("Không có phần chênh cần thanh toán.");
    }

    // Còn intent pending: hỏi thẳng PayOS trước khi cấp link mới.
    const current = request.payment;
    if (current?.status === PaymentStatus.pending && current.providerTransactionId) {
      let info: { status?: string } | null = null;
      try {
        info = await this.payos.paymentRequests.get(Number(current.providerTransactionId));
      } catch (error) {
        // Không đọc được trạng thái → KHÔNG mở link thứ hai (tiền có thể đang chuyển).
        this.logger.warn(
          `Không đọc được PayOS order ${current.providerTransactionId}: ${this.errorMessage(error)}`,
        );
        throw new BadRequestException(
          "Không đọc được trạng thái thanh toán từ PayOS. Vui lòng thử lại sau.",
        );
      }
      if (info?.status === "PAID") {
        await this.markAsPaid(
          current.id,
          current.bookingId,
          "Thanh toán qua PayOS thành công (đối soát khi thanh toán lại)",
        );
        return this.getChangeRequestStatus(requestId, user);
      }
      if (info?.status === "PROCESSING" || info?.status === "UNDERPAID") {
        throw new BadRequestException(
          "Đơn hàng đang được PayOS ghi nhận thanh toán. Vui lòng chờ trong giây lát rồi tải lại trang.",
        );
      }
      if (info?.status === "PENDING" && request.checkoutUrl) {
        // Link cũ vẫn sống → dùng lại, tránh hai QR cho cùng một khoản thu.
        return ok({
          requestId: request.id,
          status: request.status,
          paid: false,
          chargeAmount,
          checkoutUrl: request.checkoutUrl,
          countdownSeconds: this.countdownSeconds(request.holdExpiresAt),
        });
      }
    }

    // Link cũ đã chết: đóng intent (nếu còn pending local) rồi tạo link mới.
    await this.releaseClosedPayosIntents(request.bookingId);
    const link = await this.createChangeRequestPaymentLink({
      bookingId: request.bookingId,
      requestId: request.id,
      amount: chargeAmount,
      depositAmount: Math.max(0, Math.round(Number(frozen.depositDelta ?? 0))),
      expiresAt: request.holdExpiresAt,
    });
    await this.prisma.bookingChangeRequest.update({
      where: { id: request.id },
      data: { status: "awaiting_payment", paymentId: link.paymentId, checkoutUrl: link.checkoutUrl },
    });
    return ok({
      requestId: request.id,
      status: "awaiting_payment" as const,
      paid: false,
      chargeAmount,
      checkoutUrl: link.checkoutUrl,
      countdownSeconds: this.countdownSeconds(request.holdExpiresAt),
    });
  }

  /** Trạng thái yêu cầu gia hạn; đối soát trực tiếp với PayOS nếu webhook chưa về. */
  async getExtensionStatus(extensionId: string, user: AuthenticatedUser) {
    if (!this.extensions) throw new BadRequestException("Tính năng gia hạn chưa sẵn sàng.");
    let extension = await this.extensions.findForCustomer(user.id, extensionId);
    if (extension.payment?.status === PaymentStatus.pending && extension.payment.providerTransactionId) {
      await this.reconcileWithPayos(extension.payment);
      extension = await this.extensions.findForCustomer(user.id, extensionId);
    }
    return ok({
      ...this.extensions.serialize(extension),
      paid: extension.payment?.status === PaymentStatus.paid,
    });
  }

  async getPaymentStatus(bookingId: string, user: AuthenticatedUser) {
    const booking = await this.prisma.booking.findUnique({
      where: { id: bookingId },
      select: { customerId: true, status: true, paymentDueAt: true },
    });
    if (!booking) throw new NotFoundException("Booking not found.");
    if (booking.customerId !== user.id && !["staff", "manager_owner", "admin"].includes(user.role)) {
      throw new ForbiddenException("You cannot view this payment.");
    }
    // Hạn giữ chỗ giúp trang thanh toán hiển thị đếm ngược trước khi cron tự huỷ đơn.
    const hold = { bookingStatus: booking.status, paymentDueAt: booking.paymentDueAt };
    let payment = await this.prisma.payment.findFirst({
      where: { bookingId, provider: "payos" },
      orderBy: { createdAt: "desc" },
      include: { booking: true },
    });
    if (!payment) return ok({ status: "none", paid: false, ...hold });
    if (payment.status === PaymentStatus.pending && payment.providerTransactionId) {
      payment = await this.reconcileWithPayos(payment);
    }
    if (!payment) return ok({ status: "none", paid: false, ...hold });
    return ok({
      status: payment.status,
      paid: payment.status === PaymentStatus.paid,
      paidAt: payment.paidAt,
      orderCode: payment.providerTransactionId,
      ...hold,
    });
  }

  private async reconcileWithPayos(payment: any): Promise<any> {
    if (!payment.providerTransactionId) return payment;
    try {
      const info = await this.payos.paymentRequests.get(Number(payment.providerTransactionId));
      if (info.status === "PAID") {
        if (Number(info.amount ?? payment.amount) !== Number(payment.amount)) return payment;
        await this.markAsPaid(payment.id, payment.bookingId, "Thanh toán qua PayOS thành công (đối soát trực tiếp)");
        return { ...payment, status: PaymentStatus.paid, paidAt: new Date() };
      }
      if (info.status === "CANCELLED" || info.status === "EXPIRED") {
        const status = info.status === "CANCELLED" ? PaymentStatus.cancelled : PaymentStatus.failed;
        await this.prisma.payment.updateMany({ where: { id: payment.id, status: PaymentStatus.pending }, data: { status } });
        return { ...payment, status };
      }
    } catch (error) {
      this.logger.warn(`Could not reconcile payment ${payment.id}: ${this.errorMessage(error)}`);
    }
    return payment;
  }

  private async markAsPaid(paymentId: string, bookingId: string, note: string) {
    const { payment, paidBooking } = await this.markAsPaidTx(paymentId, bookingId, note);
    if (payment?.status === PaymentStatus.paid) await this.afterPaymentPaid(paymentId);
    // Chỉ báo khi chính lần ghi nhận này chuyển đơn sang "Đã thanh toán" — webhook gửi
    // lại / đối soát lặp hoặc tiền gia hạn, đổi mẫu không tạo thông báo trùng.
    if (paidBooking) await this.notifyBookingPaid(bookingId, paidBooking);
    return payment;
  }

  /**
   * Đơn QR không gửi thông báo lúc tạo (khách có thể chưa trả tiền). Khi PayOS ghi
   * nhận tiền mới báo khách (in-app + email) và báo staff. Lỗi gửi chỉ log, không làm
   * hỏng webhook vì tiền đã được ghi nhận.
   */
  private async notifyBookingPaid(
    bookingId: string,
    paid: { customerId: string; rentalStartDate: Date; rentalEndDate: Date; amount: number },
  ) {
    if (!this.notifications) return;
    try {
      const [detail, customer] = await Promise.all([
        this.prisma.booking.findUnique({
          where: { id: bookingId },
          select: { items: { take: 1, select: { garment_sizes: { select: { garments: { select: { name: true } } } } } } },
        }),
        this.prisma.userAccount.findUnique({
          where: { id: paid.customerId },
          select: { email: true, profile: { select: { fullName: true } } },
        }),
      ]);
      const garmentName = detail?.items?.[0]?.garment_sizes?.garments?.name ?? null;
      const customerName = customer?.profile?.fullName ?? customer?.email ?? null;
      const startDate = paid.rentalStartDate.toISOString().slice(0, 10);
      const endDate = paid.rentalEndDate.toISOString().slice(0, 10);

      await this.notifications.sendBookingNotification({
        userId: paid.customerId,
        templateKey: "booking.payment_received",
        bookingId,
        garmentName,
        startDate,
        endDate,
        amount: paid.amount,
      });
      await this.notifications.notifyStaffBooking({
        templateKey: "booking.staff.paid",
        bookingId,
        customerName,
        garmentName,
        startDate,
        endDate,
        amount: paid.amount,
      });
    } catch (error) {
      this.logger.warn(`Không gửi được thông báo thanh toán cho đơn ${bookingId}: ${this.errorMessage(error)}`);
    }
  }

  /**
   * Sau khi tiền về: nếu là phí gia hạn thì áp dụng gia hạn. Lỗi ở đây không được
   * làm hỏng webhook — cron gia hạn sẽ áp dụng lại cho yêu cầu đã trả tiền.
   */
  private async afterPaymentPaid(paymentId: string) {
    if (this.extensions) {
      try {
        await this.extensions.handlePaymentPaid(paymentId);
      } catch (error) {
        this.logger.error(`Không áp dụng được gia hạn cho payment ${paymentId}: ${this.errorMessage(error)}`);
      }
    }
    // §7.3 — tiền về cho phần chênh đổi mẫu/bỏ món: áp dụng yêu cầu (hoặc
    // needs_manager nếu hết hàng). Lỗi ở đây không được làm hỏng webhook; cron
    // `expireChangeRequests` sẽ thử lại cho payment đã `paid`.
    if (this.changeRequests) {
      try {
        await this.changeRequests.handlePaymentPaid(paymentId);
      } catch (error) {
        this.logger.error(`Không áp dụng được yêu cầu đổi cho payment ${paymentId}: ${this.errorMessage(error)}`);
      }
    }
    // Tiền về ⇒ đơn chuyển sang đã thanh toán: quét lại sự cố (ngoài tx, lỗi chỉ log).
    if (this.incidents) {
      try {
        const payment = await this.prisma.payment.findUnique({
          where: { id: paymentId },
          select: { bookingId: true },
        });
        if (payment?.bookingId) await this.incidents.evaluateBooking(payment.bookingId);
      } catch (error) {
        this.logger.warn(`Không quét được sự cố sau thanh toán ${paymentId}: ${this.errorMessage(error)}`);
      }
    }
  }

  private async markAsPaidTx(
    paymentId: string,
    bookingId: string,
    note: string,
  ): Promise<{
    payment: any;
    paidBooking: { customerId: string; rentalStartDate: Date; rentalEndDate: Date; amount: number } | null;
  }> {
    return this.prisma.runSerializable(async (tx) => {
      const unchanged = (payment: any) => ({ payment, paidBooking: null });
      // Lock the booking before reading its status. A callback racing a
      // cancellation must observe the final state and never reopen the order.
      if (typeof (tx as any).$queryRawUnsafe === "function") {
        await (tx as any).$queryRawUnsafe("SELECT id FROM bookings WHERE id = $1::uuid FOR UPDATE", bookingId);
      }
      const current = await tx.payment.findUnique({ where: { id: paymentId }, include: { booking: true } });
      if (!current) throw new NotFoundException("Payment not found.");
      if (current.status === PaymentStatus.paid || current.status === PaymentStatus.refunding) return unchanged(current);
      const claimed = await tx.payment.updateMany({
        where: { id: paymentId, status: PaymentStatus.pending },
        data: { status: PaymentStatus.paid, paidAt: new Date() },
      });
      if (claimed.count !== 1) return unchanged(await tx.payment.findUniqueOrThrow({ where: { id: paymentId } }));

      // Record every successful collection, including a late collection after
      // cancellation. The cancellation settlement then creates a separate
      // refund intent for this payment; it is never silently discarded.
      const rentalAmount = new Prisma.Decimal(current.amount).minus(current.depositAmount);
      const depositAmount = new Prisma.Decimal(current.depositAmount);
      if (rentalAmount.gt(0)) {
        await tx.financialTransaction.create({ data: { bookingId, paymentId, transactionType: "payment", amount: rentalAmount, note: "Thanh toán qua PayOS thành công (tiền thuê)" } });
      }
      if (depositAmount.gt(0)) {
        await tx.financialTransaction.create({ data: { bookingId, paymentId, transactionType: "deposit", amount: depositAmount, note: "Thanh toán qua PayOS thành công (tiền cọc)" } });
      }
      if (current.booking.status === BookingStatus.cancelled || current.booking.status === BookingStatus.rejected) {
        await ensureCancellationRefunds(tx, bookingId, undefined, "Thanh toán đến trễ sau khi đơn đã hủy.");
        return unchanged(await tx.payment.findUniqueOrThrow({ where: { id: paymentId } }));
      }
      const nextStatus = current.booking.status === BookingStatus.confirmed ||
        current.booking.status === BookingStatus.awaiting_payment ||
        current.booking.status === BookingStatus.pending_confirmation
        ? BookingStatus.paid
        : current.booking.status;
      let paidBooking: { customerId: string; rentalStartDate: Date; rentalEndDate: Date; amount: number } | null = null;
      if (nextStatus !== current.booking.status) {
        const moved = await tx.booking.updateMany({
          where: { id: bookingId, status: current.booking.status },
          data: { status: nextStatus, paymentDueAt: null },
        });
        await tx.bookingStatusHistory.create({ data: { bookingId, fromStatus: current.booking.status, toStatus: nextStatus, note } });
        if (moved?.count !== 0) {
          paidBooking = {
            customerId: current.booking.customerId,
            rentalStartDate: new Date(current.booking.rentalStartDate),
            rentalEndDate: new Date(current.booking.rentalEndDate),
            amount: Math.round(Number(current.amount)),
          };
        }
      }
      return { payment: await tx.payment.findUniqueOrThrow({ where: { id: paymentId } }), paidBooking };
    });
  }

  /**
   * Dựng danh sách dòng gửi PayOS từ TỔNG TIỀN CHUẨN của đơn (rentalTotal đã gồm
   * luật giá tự động + phụ kiện − voucher, depositTotal, shippingFee) thay vì tính
   * lại từ dailyPrice × số ngày (dailyPrice là giá bình quân đã làm tròn, không gồm
   * phụ kiện và voucher → lệch tổng). Tiền thuê/cọc được phân bổ theo tỷ trọng từng
   * món nên tổng các dòng luôn bằng đúng số tiền thanh toán.
   */
  private buildItems(booking: any, amount: Prisma.Decimal) {
    const expected = Math.round(amount.toNumber());
    const rentalTarget = Math.round(Number(booking.rentalTotal ?? 0));
    const depositTarget = Math.round(Number(booking.depositTotal ?? 0));
    const shipping = Math.round(Number(booking.shippingFee ?? 0));
    if (rentalTarget < 0 || depositTarget < 0 || shipping < 0) {
      throw new BadRequestException("Chi tiết thanh toán không khớp tổng tiền đơn hàng.");
    }

    const days = Math.max(
      1,
      Math.round((new Date(booking.rentalEndDate).getTime() - new Date(booking.rentalStartDate).getTime()) / 86400000) + 1,
    );
    const accessoryRows: Array<{ bookingItemId: string; rentalTotal: unknown }> = booking.accessoryItems ?? [];
    const lines = (booking.items ?? []).map((item: any) => {
      const accessories = accessoryRows.filter((a) => a.bookingItemId === item.id);
      const accessoryRental = accessories.reduce((sum, a) => sum + Number(a.rentalTotal ?? 0), 0);
      const baseName: string = item.garment_sizes?.garments?.name ?? "Trang phục";
      return {
        name: accessories.length > 0 ? `${baseName} + phụ kiện` : baseName,
        rentalWeight: Math.max(0, Number(item.dailyPrice ?? 0) * days + accessoryRental),
        depositWeight: Math.max(0, Number(item.depositAmount ?? 0)),
      };
    });

    let items: Array<{ name: string; quantity: number; price: number }>;
    if (lines.length === 0) {
      items = rentalTarget + depositTarget > 0
        ? [{ name: "Đơn thuê trang phục", quantity: 1, price: rentalTarget + depositTarget }]
        : [];
    } else {
      const rentals = this.allocate(rentalTarget, lines.map((l: { rentalWeight: number }) => l.rentalWeight));
      const deposits = this.allocate(depositTarget, lines.map((l: { depositWeight: number }) => l.depositWeight));
      items = lines.map((l: { name: string }, i: number) => ({ name: l.name, quantity: 1, price: rentals[i] + deposits[i] }));
      // PayOS không cần dòng 0đ (vd. voucher giảm toàn bộ tiền thuê một món không cọc).
      const nonZero = items.filter((item) => item.price > 0);
      if (nonZero.length > 0) items = nonZero;
    }
    if (shipping > 0) items.push({ name: "Phí giao hàng", quantity: 1, price: shipping });

    const itemTotal = items.reduce((sum, item) => sum + item.price * item.quantity, 0);
    if (itemTotal !== expected) {
      throw new BadRequestException("Chi tiết thanh toán không khớp tổng tiền đơn hàng.");
    }
    return items;
  }

  /** Chia `total` (số nguyên) theo tỷ trọng `weights`, phần dư dồn cho phần lẻ lớn nhất. */
  private allocate(total: number, weights: number[]): number[] {
    if (weights.length === 0) return [];
    if (total === 0) return weights.map(() => 0);
    const weightSum = weights.reduce((sum, w) => sum + w, 0);
    const shares = weightSum > 0
      ? weights.map((w) => (total * w) / weightSum)
      : weights.map(() => total / weights.length);
    const result = shares.map((share) => Math.floor(share));
    let remainder = total - result.reduce((sum, v) => sum + v, 0);
    const order = shares
      .map((share, index) => ({ index, frac: share - Math.floor(share) }))
      .sort((a, b) => b.frac - a.frac || a.index - b.index);
    for (let k = 0; remainder > 0; k = (k + 1) % order.length, remainder -= 1) {
      result[order[k].index] += 1;
    }
    return result;
  }

  /**
   * A PayOS order code cannot be reused once its link was cancelled, expired or
   * is still open. Before reusing a local pending intent, ask PayOS about it:
   * - CANCELLED / EXPIRED / FAILED: close the local intent so a new code is used.
   * - PENDING: cancel the old link (customer asked for a new QR) and close it.
   * - PAID / PROCESSING / UNDERPAID: money may be moving, so never open a second link.
   * - Unknown to PayOS (create never reached it): keep it and reuse the same code.
   */
  /**
   * Đóng các intent PayOS đã chết trước khi áp dụng đổi mẫu (§7.3 bước 1).
   * - CANCELLED/EXPIRED/FAILED hoặc không đọc được → đóng local (dùng code mới).
   * - PENDING → hủy link cũ rồi đóng local.
   * - PAID/PROCESSING/UNDERPAID → ném lỗi (tiền có thể đang chuyển, không mở link thứ hai).
   */
  async releaseClosedPayosIntents(bookingId: string, options: { strict?: boolean } = {}) {
    const pending = await this.prisma.payment.findMany({
      where: { bookingId, provider: "payos", status: PaymentStatus.pending, providerTransactionId: { not: null } },
      select: { id: true, providerTransactionId: true },
    });
    for (const payment of pending) {
      const orderCode = Number(payment.providerTransactionId);
      let link: { status?: string } | undefined;
      try {
        link = await this.payos.paymentRequests.get(orderCode);
      } catch (error) {
        if (options.strict) {
          // Hủy yêu cầu / hết hạn giữ chỗ: không đọc được trạng thái PayOS thì
          // KHÔNG được đóng intent (tiền có thể đang chuyển).
          throw new BadRequestException(
            "Không đọc được trạng thái thanh toán từ PayOS. Vui lòng thử lại sau.",
          );
        }
        this.logger.warn(`PayOS order ${orderCode} not found, keeping intent for reuse: ${this.errorMessage(error)}`);
        continue;
      }
      const status = link?.status;
      if (status === "PAID" || status === "PROCESSING" || status === "UNDERPAID") {
        throw new BadRequestException("Đơn hàng đang được PayOS ghi nhận thanh toán. Vui lòng chờ trong giây lát rồi tải lại trang.");
      }
      if (status === "PENDING") {
        try {
          await this.payos.paymentRequests.cancel(orderCode, "Khách hàng tạo lại liên kết thanh toán");
        } catch (error) {
          this.logger.warn(`Cannot cancel PayOS order ${orderCode}: ${this.errorMessage(error)}`);
          throw new BadRequestException("Không thể tạo liên kết thanh toán. Vui lòng thử lại.");
        }
      }
      if (status === "PENDING" || status === "CANCELLED" || status === "EXPIRED" || status === "FAILED") {
        await this.prisma.payment.updateMany({
          where: { id: payment.id, status: PaymentStatus.pending },
          data: { status: status === "FAILED" ? PaymentStatus.failed : PaymentStatus.cancelled },
        });
      }
    }
  }

  private allocateOrderCode(bookingId: string, existingCodes: Array<string | null>) {
    let code = Number.parseInt(bookingId.replace(/-/g, "").slice(0, 12), 16) % 900000000000 + 100000000000;
    const used = new Set(existingCodes.filter(Boolean));
    while (used.has(String(code))) code += 1;
    return code;
  }

  private countdownSeconds(deadline: Date): number {
    return Math.max(0, Math.round((deadline.getTime() - Date.now()) / 1000));
  }

  private errorMessage(error: unknown) {
    return error instanceof Error ? error.message : String(error);
  }
}
