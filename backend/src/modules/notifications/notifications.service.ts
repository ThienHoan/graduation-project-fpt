import { Injectable, Logger, NotFoundException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { AppRole, Notification as NotificationRow, Prisma } from "@prisma/client";
import * as nodemailer from "nodemailer";
import { ok } from "../../common/api-response";
import { PrismaService } from "../../prisma/prisma.service";
import { RealtimeService } from "../realtime/realtime.service";
import type { UpdateNotificationPreferencesDto } from "./dto/update-notification-preferences.dto";
import type { UpdateNotificationSettingsDto } from "./dto/update-notification-settings.dto";

export type NotificationChannel = "email" | "inApp";

export type NotificationTemplate = {
  subject: string;
  title: string;
  body: string;
  channels: NotificationChannel[];
  enabled: boolean;
};

export type NotificationTemplateMap = Record<string, NotificationTemplate>;

export type NotificationSettings = {
  provider: "mock" | "smtp" | "resend" | "brevo";
  smtp: {
    service: string | null;
    host: string | null;
    port: number | null;
    secure: boolean;
    user: string | null;
    password: string | null;
    fromEmail: string | null;
    fromName: string | null;
    replyTo: string | null;
  };
  resend?: {
    apiKey: string | null;
    fromEmail: string | null;
    fromName: string | null;
  };
  brevo?: {
    apiKey: string | null;
    senderEmail: string | null;
    senderName: string | null;
  };
};

export type NotificationPreferences = {
  emailEnabled: boolean;
  inAppEnabled: boolean;
  bookingUpdatesEnabled: boolean;
  paymentUpdatesEnabled: boolean;
  reminderEnabled: boolean;
  marketingEnabled: boolean;
};

export type NotificationSendStatus = {
  status: "sent" | "skipped" | "failed";
  provider: "smtp" | "mock" | "resend" | "brevo";
  reason?: string;
};

const SETTINGS_KEY = "notification:settings";
const TEMPLATES_KEY = "notification:templates";
const DEFAULT_CHANNELS: NotificationChannel[] = ["inApp", "email"];

const DEFAULT_TEMPLATES: NotificationTemplateMap = {
  "auth.verification_code": {
    subject: "Mã xác nhận tài khoản Cổ Phục ERP",
    title: "Xác thực tài khoản",
    body: "Xin chào {{recipientName}},\nMã OTP của bạn là {{code}}. Mã này hết hạn sau {{expiresIn}} phút.",
    channels: ["email"],
    enabled: true,
  },
  "auth.password_reset": {
    subject: "Đặt lại mật khẩu Cổ Phục ERP",
    title: "Đặt lại mật khẩu",
    body: "Xin chào {{recipientName}},\nMã OTP đặt lại mật khẩu của bạn là {{code}}. Mã này hết hạn sau {{expiresIn}} phút.",
    channels: ["email"],
    enabled: true,
  },
  "booking.created": {
    subject: "Đơn thuê mới đã được tạo",
    title: "Đơn thuê mới",
    body: "Đơn {{bookingCode}} — {{garmentName}} từ {{startDate}} đến {{endDate}}.",
    channels: ["inApp", "email"],
    enabled: true,
  },
  "booking.status_changed": {
    subject: "Trạng thái đơn thuê đã thay đổi",
    title: "Cập nhật đơn thuê",
    body: "Đơn {{bookingCode}} đã chuyển sang trạng thái {{statusLabel}}.",
    channels: ["inApp"],
    enabled: true,
  },
  "booking.payment_received": {
    subject: "Đã ghi nhận thanh toán",
    title: "Thanh toán thành công",
    body: "Đơn {{bookingCode}} — thanh toán {{amount}}.",
    channels: ["inApp", "email"],
    enabled: true,
  },
  "booking.cancelled": {
    subject: "Đơn thuê đã bị hủy",
    title: "Đơn thuê bị hủy",
    body: "Đơn {{bookingCode}} đã bị hủy.",
    channels: ["inApp", "email"],
    enabled: true,
  },
  "booking.pickup_reminder": {
    subject: "Ngày mai là ngày nhận trang phục",
    title: "Nhắc lịch nhận đồ",
    body: "Đơn {{bookingCode}} ({{garmentName}}) bắt đầu thuê vào ngày mai {{startDate}}. {{note}}",
    channels: ["inApp", "email"],
    enabled: true,
  },
  "booking.return_reminder": {
    subject: "Hôm nay là hạn trả trang phục",
    title: "Nhắc trả đồ",
    body: "Đơn {{bookingCode}} ({{garmentName}}) hết hạn thuê hôm nay {{endDate}}. Vui lòng trả đồ trước 00h00 để tránh phí quá hạn 10.000đ/ngày.",
    channels: ["inApp", "email"],
    enabled: true,
  },
  "booking.review_invite": {
    subject: "Bạn thấy bộ trang phục thế nào?",
    title: "Mời đánh giá đơn thuê",
    body: "Cảm ơn bạn đã thuê {{garmentName}} (đơn {{bookingCode}}). Dành 1 phút đánh giá để cửa hàng phục vụ bạn tốt hơn nhé!",
    channels: ["inApp", "email"],
    enabled: true,
  },
  "booking.staff.asset_unavailable": {
    subject: "Cần đổi trang phục cho đơn thuê",
    title: "Không còn áo thay thế",
    body: "Đơn {{bookingCode}} ({{garmentName}}) ngày {{startDate}}: {{assetCode}} không cho thuê được và không còn chiếc cùng size thay thế. Vui lòng liên hệ khách để đổi mẫu. {{note}}",
    channels: ["inApp"],
    enabled: true,
  },
  "booking.staff.payment_unmatched": {
    subject: "Có khoản tiền về muộn cần xử lý",
    title: "Tiền về sau khi giao dịch đã đóng",
    body: "Đơn {{bookingCode}} có khoản {{amount}} (mã giao dịch {{orderCode}}) về sau khi liên kết thanh toán đã hủy/hết hạn. Vui lòng kiểm tra và hoàn tiền thủ công.",
    channels: ["inApp"],
    enabled: true,
  },
  "booking.asset_issue": {
    subject: "Trang phục trong đơn thuê của bạn gặp sự cố",
    title: "Cần đổi trang phục",
    body: "Rất tiếc, {{garmentName}} trong đơn {{bookingCode}} (nhận ngày {{startDate}}) vừa gặp sự cố và không còn chiếc cùng size thay thế. Cửa hàng sẽ liên hệ để đổi sang mẫu khác hoặc hoàn tiền cho bạn. {{note}}",
    channels: ["inApp", "email"],
    enabled: true,
  },
  "booking.extension_applied": {
    subject: "Gia hạn thuê thành công",
    title: "Đã gia hạn đơn thuê",
    body: "Đơn {{bookingCode}} đã được gia hạn, ngày trả mới là {{endDate}}. Phí gia hạn {{amount}}đ đã được thanh toán.",
    channels: ["inApp", "email"],
    enabled: true,
  },
  "booking.extension_expired": {
    subject: "Yêu cầu gia hạn đã hết hạn",
    title: "Gia hạn chưa thành công",
    body: "Yêu cầu gia hạn đơn {{bookingCode}} đã hết thời gian giữ lịch vì chưa thanh toán. Ngày trả vẫn là {{endDate}}.",
    channels: ["inApp"],
    enabled: true,
  },
  "booking.extension_review_pending": {
    subject: "Yêu cầu gia hạn đang chờ cửa hàng kiểm tra",
    title: "Gia hạn chờ duyệt",
    body: "Ngày bạn muốn gia hạn đơn {{bookingCode}} (đến {{endDate}}) đã có khách khác đặt trước. Cửa hàng sẽ kiểm tra kho và phản hồi sớm; bạn chưa cần thanh toán. Hạn trả hiện tại vẫn giữ nguyên.",
    channels: ["inApp", "email"],
    enabled: true,
  },
  "booking.extension_approved": {
    subject: "Cửa hàng đã duyệt yêu cầu gia hạn",
    title: "Gia hạn đã được duyệt",
    body: "Cửa hàng đã duyệt gia hạn đơn {{bookingCode}} đến {{endDate}}. Vui lòng thanh toán phí {{amount}}đ trước {{note}} để hoàn tất; quá hạn lịch sẽ được trả lại.",
    channels: ["inApp", "email"],
    enabled: true,
  },
  "booking.extension_rejected": {
    subject: "Yêu cầu gia hạn chưa thể đáp ứng",
    title: "Gia hạn không được duyệt",
    body: "Rất tiếc, cửa hàng chưa thể gia hạn đơn {{bookingCode}} vì những ngày này đã có khách đặt trước. Hạn trả vẫn là {{endDate}}. {{note}}",
    channels: ["inApp", "email"],
    enabled: true,
  },
  "booking.staff.extension_review": {
    subject: "Có yêu cầu gia hạn cần duyệt",
    title: "Gia hạn trùng đơn đặt trước",
    body: "Đơn {{bookingCode}} xin gia hạn đến {{endDate}} nhưng trùng lịch đơn đã đặt trước ({{note}}). Vui lòng kiểm tra kho và duyệt hoặc từ chối.",
    channels: ["inApp"],
    enabled: true,
  },
  "booking.staff.extension_refund": {
    subject: "Cần hoàn phí gia hạn thủ công",
    title: "Hoàn phí gia hạn",
    body: "Đơn {{bookingCode}}: khách đã trả {{amount}}đ phí gia hạn nhưng không gia hạn được ({{note}}). Vui lòng liên hệ khách và hoàn tiền thủ công.",
    channels: ["inApp"],
    enabled: true,
  },
  "staff.daily_digest": {
    subject: "Bản tin vận hành {{date}}",
    title: "Việc cần xử lý hôm nay",
    body: "{{missingAssets}} đơn sắp thuê chưa đủ áo · {{notReady}} đơn nhận hôm nay chưa sẵn sàng · {{pendingConfirm}} đơn tiền mặt chờ duyệt · {{overdue}} đơn quá hạn chưa trả.",
    channels: ["inApp"],
    enabled: true,
  },
  "booking.overdue": {
    subject: "Đơn thuê đã quá hạn",
    title: "Đơn thuê quá hạn {{overdueDays}} ngày",
    body: "Đơn {{bookingCode}} ({{garmentName}}) đã quá hạn {{overdueDays}} ngày so với ngày trả dự kiến {{endDate}}. Phí quá hạn hiện tại: {{amount}}. Vui lòng trả đồ sớm để tránh phí phát sinh thêm.",
    channels: ["inApp", "email"],
    enabled: true,
  },
  "booking.staff.created": {
    subject: "Đơn thuê mới cần xử lý",
    title: "Đơn thuê mới",
    body: "Khách {{customerName}} vừa tạo đơn {{bookingCode}} ({{garmentName}}) từ {{startDate}} đến {{endDate}}. Vui lòng xác nhận.",
    channels: ["inApp"],
    enabled: true,
  },
  "booking.staff.cancelled": {
    subject: "Khách đã hủy đơn thuê",
    title: "Đơn thuê bị hủy",
    body: "Khách {{customerName}} đã hủy đơn {{bookingCode}} ({{garmentName}}).",
    channels: ["inApp"],
    enabled: true,
  },
  "booking.staff.paid": {
    subject: "Đơn thuê đã được thanh toán",
    title: "Thanh toán mới",
    body: "Đơn {{bookingCode}} của khách {{customerName}} — thanh toán {{amount}}. Sẵn sàng chuẩn bị.",
    channels: ["inApp"],
    enabled: true,
  },
  "booking.staff.confirmed": {
    subject: "Đơn thuê đã được xác nhận",
    title: "Đã xác nhận đơn",
    body: "Đã xác nhận đơn {{bookingCode}} ({{garmentName}}). Vui lòng gắn tài sản.",
    channels: ["inApp"],
    enabled: true,
  },
  "booking.staff.asset_assigned": {
    subject: "Tài sản đã được gán",
    title: "Gán tài sản thành công",
    body: "Đã gán {{assetCode}} vào đơn {{bookingCode}} ({{garmentName}}).",
    channels: ["inApp"],
    enabled: true,
  },
  "booking.complaint.created": {
    subject: "[Khiếu nại mới] Đơn {{bookingCode}} — {{categoryLabel}}",
    title: "Có khiếu nại mới cho đơn {{bookingCode}}",
    body: "Khách hàng {{customerName}} vừa gửi khiếu nại cho đơn {{bookingCode}}.\nLoại vấn đề: {{categoryLabel}}\nPhương án đề xuất: {{resolutionLabel}}\nNội dung: {{description}}",
    channels: ["inApp", "email"],
    enabled: true,
  },
  "booking.complaint.resolved": {
    subject: "Cập nhật khiếu nại đơn {{bookingCode}} — {{statusLabel}}",
    title: "Kết quả xử lý khiếu nại · Đơn {{bookingCode}}",
    body: "Khiếu nại ({{categoryLabel}}) của bạn cho đơn {{bookingCode}} đã được cập nhật trạng thái: {{statusLabel}}.\nHướng xử lý: {{actionLabel}}\nGhi chú từ cửa hàng: {{resolvedNote}}",
    channels: ["inApp", "email"],
    enabled: true,
  },
  "booking.incident_action_required": {
    subject: "Trang phục trong đơn thuê của bạn cần thay",
    title: "Cần xử lý trang phục trong đơn",
    body: "Rất tiếc, {{garmentName}} trong đơn {{bookingCode}} (nhận ngày {{startDate}}) vừa gặp sự cố. Bấm vào thông báo để chọn đổi mẫu, bỏ món hoặc hủy đơn. {{note}}",
    channels: ["inApp", "email"],
    enabled: true,
  },
  "booking.staff.incident_open": {
    subject: "Có sự cố trang phục cần xử lý",
    title: "Sự cố trang phục mới",
    body: "Đơn {{bookingCode}} ({{garmentName}}, nhận ngày {{startDate}}) có món không chuẩn bị được ({{reason}}). Mở trang sự cố để xử lý.",
    channels: ["inApp"],
    enabled: true,
  },
  "booking.incident_resolved": {
    subject: "Sự cố trang phục đã được xử lý",
    title: "Đã xử lý sự cố trang phục",
    body: "Sự cố với {{garmentName}} trong đơn {{bookingCode}} đã được xử lý xong.",
    channels: ["inApp"],
    enabled: true,
  },
  // Email HTML do server dựng (preview + gửi) — subject lấy từ dữ liệu đã kiểm
  // soát, body không dùng vì `data.html` được ưu tiên trong `sendEmail`.
  "booking.incident_proposal_email": {
    subject: "{{emailSubject}}",
    title: "Đề xuất đổi mẫu",
    body: "Đề xuất đổi mẫu cho đơn {{bookingCode}}.",
    channels: ["email"],
    enabled: true,
  },
  "booking.incident_removed_email": {
    subject: "{{emailSubject}}",
    title: "Cập nhật đơn sau khi bỏ món",
    body: "Đơn {{bookingCode}} đã được cập nhật sau khi bỏ món.",
    channels: ["email"],
    enabled: true,
  },
  "booking.incident_cancelled_email": {
    subject: "{{emailSubject}}",
    title: "Đơn thuê đã bị huỷ",
    body: "Đơn {{bookingCode}} đã bị huỷ.",
    channels: ["email"],
    enabled: true,
  },
  "loyalty.tier_expiration_warning": {
    subject: "Hạng thành viên của bạn sắp hết hạn",
    title: "Nhắc hạn thành viên {{tierName}}",
    body: "Hạng {{tierName}} của bạn sẽ hết hạn vào ngày {{expiresAt}} (còn {{daysRemaining}} ngày). Bạn cần tích lũy thêm {{pointsNeeded}} điểm chu kỳ để duy trì quyền lợi hạng.",
    channels: ["inApp", "email"],
    enabled: true,
  },
  "loyalty.tier_renewed": {
    subject: "Chúc mừng gia hạn thành công hạng thành viên",
    title: "Gia hạn thành công {{tierName}}",
    body: "Chúc mừng bạn đã tích đủ điểm duy trì và được gia hạn thêm 12 tháng hạng {{tierName}} đến ngày {{expiresAt}}.",
    channels: ["inApp", "email"],
    enabled: true,
  },
  "loyalty.tier_downgraded": {
    subject: "Thông báo điều chỉnh hạng thành viên",
    title: "Thay đổi hạng thành viên",
    body: "Chu kỳ 12 tháng của hạng {{oldTierName}} đã kết thúc. Hạng thành viên hiện tại của bạn đã được chuyển sang {{newTierName}}.",
    channels: ["inApp", "email"],
    enabled: true,
  },
  "refund.approved": {
    subject: "Đã hoàn cọc",
    title: "Hoàn cọc thành công",
    body: "Đơn {{bookingCode}} — bạn đã được hoàn cọc {{amount}} qua {{refundMethodLabel}}.",
    channels: ["inApp", "email"],
    enabled: true,
  },
  "refund.closed_no_refund": {
    subject: "Đơn thuê đã hoàn tất",
    title: "Đơn thuê đã hoàn tất",
    body: "Đơn {{bookingCode}} đã hoàn tất. Do khoản phạt bằng hoặc vượt tiền cọc nên không có khoản hoàn cọc nào.",
    channels: ["inApp"],
    enabled: true,
  },
  "notification.test": {
    subject: "Kiểm tra Notification Service",
    title: "Thông báo kiểm tra",
    body: "Đây là bản gửi thử từ Notification Service tại {{sentAt}}.",
    channels: ["email"],
    enabled: true,
  },
};

const DEFAULT_PREFERENCES: NotificationPreferences = {
  emailEnabled: true,
  inAppEnabled: true,
  bookingUpdatesEnabled: true,
  paymentUpdatesEnabled: true,
  reminderEnabled: true,
  marketingEnabled: false,
};

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
    private readonly realtime: RealtimeService,
  ) {}

  async getMyNotifications(userId: string, limit = 50) {
    const [items, unreadCount] = await Promise.all([
      this.prisma.notification.findMany({
        where: { OR: [{ userId }, { userId: null }] },
        orderBy: { createdAt: "desc" },
        take: limit,
      }),
      this.prisma.notification.count({ where: { userId, readAt: null } }),
    ]);

    return ok({
      unreadCount,
      notifications: items.map((item) => this.serializeNotification(item)),
    });
  }

  async markRead(userId: string, notificationId: string) {
    const notification = await this.prisma.notification.findFirst({
      where: { id: notificationId, userId },
    });

    if (!notification) {
      throw new NotFoundException("Notification not found.");
    }

    const updated = await this.prisma.notification.update({
      where: { id: notificationId },
      data: { readAt: notification.readAt ?? new Date() },
    });

    return ok(this.serializeNotification(updated));
  }

  async markAllRead(userId: string) {
    const result = await this.prisma.notification.updateMany({
      where: { userId, readAt: null },
      data: { readAt: new Date() },
    });

    return ok({ updatedCount: result.count });
  }

  async getPreferences(userId: string) {
    return ok(await this.loadPreferences(userId));
  }

  async updatePreferences(userId: string, dto: UpdateNotificationPreferencesDto) {
    const current = await this.loadPreferences(userId);
    const next: NotificationPreferences = {
      emailEnabled: dto.emailEnabled ?? current.emailEnabled,
      inAppEnabled: dto.inAppEnabled ?? current.inAppEnabled,
      bookingUpdatesEnabled: dto.bookingUpdatesEnabled ?? current.bookingUpdatesEnabled,
      paymentUpdatesEnabled: dto.paymentUpdatesEnabled ?? current.paymentUpdatesEnabled,
      reminderEnabled: dto.reminderEnabled ?? current.reminderEnabled,
      marketingEnabled: dto.marketingEnabled ?? current.marketingEnabled,
    };

    await this.saveSetting(this.preferenceKey(userId), next);
    return ok(next, "Notification preferences updated.");
  }

  async getSettings() {
    return ok(this.sanitizeSettings(await this.loadSettings()));
  }

  async updateSettings(dto: UpdateNotificationSettingsDto) {
    const current = await this.loadSettings();
    const next: NotificationSettings = {
      provider: dto.provider ?? current.provider,
      smtp: {
        service: dto.smtpService !== undefined ? (dto.smtpService.trim() || null) : current.smtp.service,
        host: dto.smtpHost !== undefined ? (dto.smtpHost.trim() || null) : current.smtp.host,
        port: dto.smtpPort !== undefined ? dto.smtpPort : current.smtp.port,
        secure: dto.smtpSecure ?? current.smtp.secure,
        user: dto.smtpUser !== undefined ? (dto.smtpUser.trim() || null) : current.smtp.user,
        password: dto.smtpPassword !== undefined ? (dto.smtpPassword.trim() || null) : current.smtp.password,
        fromEmail: dto.fromEmail !== undefined ? (dto.fromEmail.trim() || null) : current.smtp.fromEmail,
        fromName: dto.fromName !== undefined ? (dto.fromName.trim() || null) : current.smtp.fromName,
        replyTo: dto.replyTo !== undefined ? (dto.replyTo.trim() || null) : current.smtp.replyTo,
      },
      resend: {
        apiKey: dto.resendApiKey !== undefined ? (dto.resendApiKey.trim() || null) : current.resend?.apiKey ?? null,
        fromEmail: dto.fromEmail !== undefined ? (dto.fromEmail.trim() || null) : current.resend?.fromEmail ?? null,
        fromName: dto.fromName !== undefined ? (dto.fromName.trim() || null) : current.resend?.fromName ?? null,
      },
      brevo: {
        apiKey: dto.brevoApiKey !== undefined ? (dto.brevoApiKey.trim() || null) : current.brevo?.apiKey ?? null,
        senderEmail: dto.fromEmail !== undefined ? (dto.fromEmail.trim() || null) : current.brevo?.senderEmail ?? null,
        senderName: dto.fromName !== undefined ? (dto.fromName.trim() || null) : current.brevo?.senderName ?? null,
      },
    };

    await this.saveSetting(SETTINGS_KEY, next);
    await this.recordLog("notification.settings.updated", "system_setting", null, {
      provider: next.provider,
    });

    return ok(this.sanitizeSettings(next), "Notification settings updated.");
  }

  async getTemplates() {
    return ok(await this.loadTemplates());
  }

  async updateTemplates(templates: Record<string, unknown>) {
    const current = await this.loadTemplates();
    const next: NotificationTemplateMap = { ...current };

    for (const [key, value] of Object.entries(templates)) {
      next[key] = this.normalizeTemplate(key, value, current[key]);
    }

    await this.saveSetting(TEMPLATES_KEY, next);
    await this.recordLog("notification.templates.updated", "system_setting", null, {
      templateCount: Object.keys(next).length,
    });

    return ok(next, "Notification templates updated.");
  }

  async getLogs(limit = 50) {
    const logs = await this.prisma.auditLog.findMany({
      where: { action: { startsWith: "notification." } },
      orderBy: { createdAt: "desc" },
      take: limit,
    });

    return ok(
      logs.map((item) => ({
        id: item.id,
        action: item.action,
        entityType: item.entityType,
        entityId: item.entityId,
        metadata: item.metadata,
        createdAt: item.createdAt.toISOString(),
        actorId: item.actorId,
      })),
    );
  }

  async sendTemplateEmail(input: {
    email: string;
    templateKey: string;
    data?: Record<string, unknown>;
  }): Promise<NotificationSendStatus> {
    const templates = await this.loadTemplates();
    const template = templates[input.templateKey] ?? this.fallbackTemplate(input.templateKey);
    return this.sendEmail(template, input.email, {
      ...(input.data ?? {}),
      recipientEmail: input.email,
      sentAt: new Date().toISOString(),
    }, input.templateKey);
  }

  async notifyUser(input: {
    userId?: string;
    email?: string;
    templateKey: string;
    data?: Record<string, unknown>;
    persistInApp?: boolean;
    channels?: NotificationChannel[];
    linkUrl?: string | null;
  }) {
    const templates = await this.loadTemplates();
    const template = templates[input.templateKey] ?? this.fallbackTemplate(input.templateKey);
    const user = input.userId
      ? await this.prisma.userAccount.findUnique({
          where: { id: input.userId },
          select: { id: true, email: true, profile: { select: { fullName: true } } },
        })
      : null;
    // Chỉ nhận đường dẫn tương đối do server sinh (chặn open-redirect/XSS). Không nhận
    // URL tuyệt đối, protocol-relative "//host" hay "javascript:".
    const linkUrl = this.safeLinkUrl(input.linkUrl);
    const data = this.composeTemplateData(user, input.templateKey, { ...(input.data ?? {}), linkUrl });
    const preferences = input.userId ? await this.loadPreferences(input.userId) : DEFAULT_PREFERENCES;
    const requestedChannels = input.channels ?? template.channels ?? DEFAULT_CHANNELS;
    const activeChannels = requestedChannels.filter((channel) => {
      if (channel === "email") return preferences.emailEnabled;
      if (channel === "inApp") return preferences.inAppEnabled && input.persistInApp !== false;
      return true;
    });
    const email = input.email ?? user?.email ?? null;

    let notificationRow: NotificationRow | null = null;
    if (activeChannels.includes("inApp") && input.userId) {
      notificationRow = await this.prisma.notification.create({
        data: {
          userId: input.userId,
          title: this.render(template.title, data),
          body: this.render(template.body, data),
          linkUrl,
        },
      });
      // Emit sau khi row đã ghi xong: frontend chỉ dùng event làm tín hiệu refetch.
      this.realtime.notificationCreated(input.userId, {
        id: notificationRow.id,
        bookingId: typeof input.data?.bookingId === "string" ? input.data.bookingId : undefined,
      });
    }

    // Gửi email ở nền: SMTP chậm/bị chặn (vd. VPS chặn cổng 587) không được làm treo
    // request API của khách (Vercel proxy sẽ trả 502). sendEmail tự ghi log khi thất bại.
    let emailStatus: NotificationSendStatus | null = null;
    if (activeChannels.includes("email") && email) {
      const currentSettings = await this.loadSettings();
      emailStatus = { status: "skipped", provider: currentSettings.provider, reason: "queued-background" };
      void this.sendEmail(template, email, data, input.templateKey).catch((error) => {
        this.logger.warn(`Background email failed (${input.templateKey}): ${error instanceof Error ? error.message : String(error)}`);
      });
    }

    await this.recordLog(
      emailStatus?.status === "failed" ? "notification.failed" : "notification.sent",
      "notification",
      notificationRow?.id ?? null,
      {
        templateKey: input.templateKey,
        userId: input.userId ?? null,
        email,
        channels: activeChannels,
        emailStatus,
      },
    );

    return ok({
      templateKey: input.templateKey,
      channels: activeChannels,
      notificationId: notificationRow?.id ?? null,
      emailStatus,
    });
  }

  async sendBookingNotification(input: {
    userId: string;
    templateKey: "booking.created" | "booking.status_changed" | "booking.payment_received" | "booking.cancelled" | "booking.pickup_reminder" | "booking.return_reminder" | "booking.review_invite" | "booking.asset_issue" | "booking.extension_applied" | "booking.extension_expired" | "booking.extension_review_pending" | "booking.extension_approved" | "booking.extension_rejected" | "booking.overdue" | "booking.incident_action_required" | "booking.incident_resolved" | "booking.incident_proposal_email" | "booking.incident_removed_email" | "booking.incident_cancelled_email";
    bookingId: string;
    garmentName?: string | null;
    startDate?: string;
    endDate?: string;
    statusLabel?: string;
    note?: string | null;
    amount?: string | number;
    overdueDays?: number;
    html?: string | null;
    linkUrl?: string | null;
  }) {
    const bookingCode = input.bookingId.slice(0, 8).toUpperCase();
    return this.notifyUser({
      userId: input.userId,
      templateKey: input.templateKey,
      linkUrl: input.linkUrl ?? null,
      data: {
        bookingId: input.bookingId,
        bookingCode,
        garmentName: input.garmentName ?? "trang phục",
        startDate: input.startDate ?? null,
        endDate: input.endDate ?? null,
        statusLabel: input.statusLabel ?? null,
        note: input.note ?? null,
        amount: input.amount ?? null,
        overdueDays: input.overdueDays ?? null,
        html: input.html ?? null,
      },
    });
  }

  async notifyRoles(input: {
    roles: AppRole[];
    templateKey: string;
    data?: Record<string, unknown>;
    channels?: NotificationChannel[];
    linkUrl?: string | null;
  }) {
    const recipients = await this.prisma.userAccount.findMany({
      where: { role: { in: input.roles }, isActive: true },
      select: { id: true },
    });

    await Promise.all(
      recipients.map((recipient) =>
        this.notifyUser({
          userId: recipient.id,
          templateKey: input.templateKey,
          data: input.data,
          channels: input.channels,
          linkUrl: input.linkUrl,
        }),
      ),
    );

    return ok({ notified: recipients.length });
  }

  async notifyStaffBooking(input: {
    templateKey: "booking.staff.created" | "booking.staff.cancelled" | "booking.staff.paid" | "booking.staff.confirmed" | "booking.staff.asset_assigned" | "booking.staff.asset_unavailable" | "booking.staff.extension_refund" | "booking.staff.extension_review" | "booking.staff.incident_open" | "booking.staff.payment_unmatched";
    bookingId: string;
    customerName?: string | null;
    garmentName?: string | null;
    startDate?: string;
    endDate?: string;
    note?: string | null;
    amount?: string | number;
    assetCode?: string | null;
    roles?: AppRole[];
    linkUrl?: string | null;
    extra?: Record<string, unknown>;
  }) {
    const bookingCode = input.bookingId.slice(0, 8).toUpperCase();
    return this.notifyRoles({
      roles: input.roles ?? [AppRole.staff, AppRole.manager_owner],
      templateKey: input.templateKey,
      linkUrl: input.linkUrl ?? null,
      data: {
        bookingId: input.bookingId,
        bookingCode,
        customerName: input.customerName ?? "khách hàng",
        garmentName: input.garmentName ?? "trang phục",
        startDate: input.startDate ?? null,
        endDate: input.endDate ?? null,
        note: input.note ?? null,
        amount: input.amount ?? null,
        assetCode: input.assetCode ?? null,
        ...(input.extra ?? {}),
      },
    });
  }

  async sendAuthVerificationEmail(input: { email: string; recipientName?: string | null; code: string; expiresIn: number; }) {
    return this.sendTemplateEmail({
      email: input.email,
      templateKey: "auth.verification_code",
      data: {
        recipientName: input.recipientName ?? input.email,
        code: input.code,
        expiresIn: input.expiresIn,
      },
    });
  }

  async sendPasswordResetEmail(input: { email: string; recipientName?: string | null; code: string; expiresIn: number; }) {
    return this.sendTemplateEmail({
      email: input.email,
      templateKey: "auth.password_reset",
      data: {
        recipientName: input.recipientName ?? input.email,
        code: input.code,
        expiresIn: input.expiresIn,
      },
    });
  }

  async sendTestEmail(input: { email: string; templateKey: string; data?: Record<string, unknown> }) {
    return this.sendTemplateEmail(input);
  }

  private async sendViaResend(
    template: NotificationTemplate,
    email: string,
    data: Record<string, unknown>,
    templateKey: string,
    settings: NotificationSettings,
  ): Promise<NotificationSendStatus> {
    const apiKey =
      settings.resend?.apiKey ||
      this.configService.get<string>("RESEND_API_KEY")?.trim() ||
      "";

    if (!apiKey) {
      return { status: "skipped", provider: "resend", reason: "resend-api-key-missing" };
    }

    const fromEmail =
      settings.resend?.fromEmail ||
      this.configService.get<string>("RESEND_FROM_EMAIL")?.trim() ||
      settings.smtp.fromEmail ||
      "onboarding@resend.dev";

    const fromName =
      settings.resend?.fromName ||
      this.configService.get<string>("RESEND_FROM_NAME")?.trim() ||
      settings.smtp.fromName ||
      "Cổ Phục ERP";

    const fromHeader = `"${fromName}" <${fromEmail}>`;
    const subject = this.render(template.subject, data);
    const title = this.render(template.title, data);
    const html =
      typeof data.html === "string" && data.html.trim().length > 0
        ? data.html
        : this.wrapEmailHtml(
            title,
            this.escapeHtml(this.render(template.body, data)).replace(/\n/g, "<br />"),
            typeof data.linkUrl === "string" ? data.linkUrl : null,
            typeof data.ctaLabel === "string" ? data.ctaLabel : null,
          );
    const replyTo = settings.smtp.replyTo || undefined;

    try {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: fromHeader,
          to: [email],
          subject,
          html,
          ...(replyTo ? { reply_to: replyTo } : {}),
        }),
        signal: AbortSignal.timeout(15000),
      });

      const responseBody = (await response.json().catch(() => ({}))) as Record<string, unknown>;

      if (!response.ok) {
        const errorMsg =
          (typeof responseBody.message === "string" ? responseBody.message : null) ||
          `Resend HTTP error ${response.status}: ${response.statusText}`;
        throw new Error(errorMsg);
      }

      this.logger.log(`Email đã gửi thành công qua Resend đến: ${email} (template: ${templateKey})`);
      return { status: "sent", provider: "resend" };
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : String(error);
      this.logger.error(`Resend gửi email thất bại (${templateKey} đến ${email}): ${errorMsg}`);

      return {
        status: "failed",
        provider: "resend",
        reason: errorMsg,
      };
    }
  }

  private async sendViaBrevo(
    template: NotificationTemplate,
    email: string,
    data: Record<string, unknown>,
    templateKey: string,
    settings: NotificationSettings,
  ): Promise<NotificationSendStatus> {
    const apiKey =
      settings.brevo?.apiKey ||
      this.configService.get<string>("BREVO_API_KEY")?.trim() ||
      "";

    if (!apiKey) {
      return { status: "skipped", provider: "brevo", reason: "brevo-api-key-missing" };
    }

    const senderEmail =
      settings.brevo?.senderEmail ||
      this.configService.get<string>("BREVO_SENDER_EMAIL")?.trim() ||
      settings.smtp.fromEmail ||
      settings.smtp.user ||
      "cophuctruyenthong@gmail.com";

    const senderName =
      settings.brevo?.senderName ||
      this.configService.get<string>("BREVO_SENDER_NAME")?.trim() ||
      settings.smtp.fromName ||
      "Cổ Phục ERP";

    const subject = this.render(template.subject, data);
    const title = this.render(template.title, data);
    const htmlContent =
      typeof data.html === "string" && data.html.trim().length > 0
        ? data.html
        : this.wrapEmailHtml(
            title,
            this.escapeHtml(this.render(template.body, data)).replace(/\n/g, "<br />"),
            typeof data.linkUrl === "string" ? data.linkUrl : null,
            typeof data.ctaLabel === "string" ? data.ctaLabel : null,
          );
    const replyTo = settings.smtp.replyTo ? { email: settings.smtp.replyTo } : undefined;

    try {
      const response = await fetch("https://api.brevo.com/v3/smtp/email", {
        method: "POST",
        headers: {
          "api-key": apiKey,
          "Content-Type": "application/json",
          accept: "application/json",
        },
        body: JSON.stringify({
          sender: { name: senderName, email: senderEmail },
          to: [{ email }],
          subject,
          htmlContent,
          ...(replyTo ? { replyTo } : {}),
        }),
        signal: AbortSignal.timeout(15000),
      });

      const responseBody = (await response.json().catch(() => ({}))) as Record<string, unknown>;

      if (!response.ok) {
        const errorMsg =
          (typeof responseBody.message === "string" ? responseBody.message : null) ||
          `Brevo HTTP error ${response.status}: ${response.statusText}`;
        throw new Error(errorMsg);
      }

      this.logger.log(`Email đã gửi thành công qua Brevo đến: ${email} (template: ${templateKey})`);
      return { status: "sent", provider: "brevo" };
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : String(error);
      this.logger.error(`Brevo gửi email thất bại (${templateKey} đến ${email}): ${errorMsg}`);

      return {
        status: "failed",
        provider: "brevo",
        reason: errorMsg,
      };
    }
  }

  private isSmtpConnectionError(error: unknown): boolean {
    const err = error as { code?: string; message?: string } | null;
    const code = typeof err?.code === "string" ? err.code.toUpperCase() : "";
    if (["ETIMEDOUT", "ECONNREFUSED", "ECONNRESET", "ESOCKET", "ENETUNREACH", "EHOSTUNREACH"].includes(code)) {
      return true;
    }
    const message = error instanceof Error ? error.message : String(error);
    return /timeout|greeting never received|socket close|connection/i.test(message);
  }

  private async sendViaSmtp(
    template: NotificationTemplate,
    email: string,
    data: Record<string, unknown>,
    templateKey: string,
    settings: NotificationSettings,
  ): Promise<NotificationSendStatus> {
    const rawUsername = settings.smtp.user ?? this.configService.get<string>("SMTP_EMAIL") ?? "";
    const rawPassword = settings.smtp.password ?? this.configService.get<string>("SMTP_PASSWORD") ?? "";
    const username = rawUsername.trim();
    const password = rawPassword.trim().replace(/\s+/g, "");

    if (!username || !password) {
      return { status: "skipped", provider: "smtp", reason: "smtp-not-configured" };
    }

    const isGmail =
      settings.smtp.service === "gmail" ||
      (!settings.smtp.service &&
        (!settings.smtp.host ||
          settings.smtp.host.toLowerCase().includes("gmail.com") ||
          username.toLowerCase().endsWith("@gmail.com")));

    const primaryTransportConfig =
      settings.smtp.service && !settings.smtp.host && !settings.smtp.port
        ? {
            service: settings.smtp.service,
            auth: { user: username, pass: password },
            connectionTimeout: 15000,
            greetingTimeout: 15000,
            socketTimeout: 20000,
          }
        : isGmail && !settings.smtp.host && !settings.smtp.port
        ? {
            service: "gmail",
            auth: { user: username, pass: password },
            connectionTimeout: 15000,
            greetingTimeout: 15000,
            socketTimeout: 20000,
          }
        : {
            host: settings.smtp.host ?? "smtp.gmail.com",
            port: settings.smtp.port ?? (settings.smtp.secure ? 465 : 587),
            secure: settings.smtp.secure ?? false,
            ...(settings.smtp.port === 587 && !settings.smtp.secure ? { requireTLS: true } : {}),
            auth: { user: username, pass: password },
            connectionTimeout: 15000,
            greetingTimeout: 15000,
            socketTimeout: 20000,
          };

    const mailPayload = {
      from: {
        name: settings.smtp.fromName ?? "Cổ Phục ERP",
        address: settings.smtp.fromEmail ?? username,
      },
      to: email,
      subject: this.render(template.subject, data),
      html:
        typeof data.html === "string" && data.html.trim().length > 0
          ? data.html
          : this.wrapEmailHtml(
              this.render(template.title, data),
              this.escapeHtml(this.render(template.body, data)).replace(/\n/g, "<br />"),
              typeof data.linkUrl === "string" ? data.linkUrl : null,
              typeof data.ctaLabel === "string" ? data.ctaLabel : null,
            ),
      replyTo: settings.smtp.replyTo ?? undefined,
    };

    try {
      const transporter = nodemailer.createTransport(primaryTransportConfig);
      await transporter.sendMail(mailPayload);
      this.logger.log(`Email đã gửi thành công qua SMTP đến: ${email} (template: ${templateKey})`);
      return { status: "sent", provider: "smtp" };
    } catch (primaryError) {
      if (isGmail && this.isSmtpConnectionError(primaryError)) {
        const usedPort587 = settings.smtp.port === 587 && !settings.smtp.secure;
        const fallbackTransportConfig = usedPort587
          ? {
              host: "smtp.gmail.com",
              port: 465,
              secure: true,
              auth: { user: username, pass: password },
              connectionTimeout: 15000,
              greetingTimeout: 15000,
              socketTimeout: 20000,
            }
          : {
              host: "smtp.gmail.com",
              port: 587,
              secure: false,
              requireTLS: true,
              auth: { user: username, pass: password },
              connectionTimeout: 15000,
              greetingTimeout: 15000,
              socketTimeout: 20000,
            };

        try {
          const fallbackTransporter = nodemailer.createTransport(fallbackTransportConfig);
          await fallbackTransporter.sendMail(mailPayload);
          this.logger.log(`Email đã gửi thành công qua Gmail SMTP fallback (port ${fallbackTransportConfig.port}) đến: ${email} (template: ${templateKey})`);
          return { status: "sent", provider: "smtp" };
        } catch (fallbackError) {
          const fallbackMsg = fallbackError instanceof Error ? fallbackError.message : String(fallbackError);
          this.logger.error(`SMTP gửi email thất bại (${templateKey} đến ${email}): ${fallbackMsg}`);
          return {
            status: "failed",
            provider: "smtp",
            reason: fallbackMsg,
          };
        }
      }

      const errorMsg = primaryError instanceof Error ? primaryError.message : String(primaryError);
      this.logger.error(`SMTP gửi email thất bại (${templateKey} đến ${email}): ${errorMsg}`);
      return {
        status: "failed",
        provider: "smtp",
        reason: errorMsg,
      };
    }
  }

  private hasConfiguredProvider(provider: "smtp" | "resend" | "brevo", settings: NotificationSettings): boolean {
    if (provider === "smtp") {
      const user = (settings.smtp.user ?? this.configService.get<string>("SMTP_EMAIL") ?? "").trim();
      const pass = (settings.smtp.password ?? this.configService.get<string>("SMTP_PASSWORD") ?? "").trim();
      return Boolean(user && pass);
    }
    if (provider === "resend") {
      return Boolean(settings.resend?.apiKey || this.configService.get<string>("RESEND_API_KEY")?.trim());
    }
    return Boolean(settings.brevo?.apiKey || this.configService.get<string>("BREVO_API_KEY")?.trim());
  }

  private async dispatchWithProvider(
    provider: "smtp" | "resend" | "brevo",
    template: NotificationTemplate,
    email: string,
    data: Record<string, unknown>,
    templateKey: string,
    settings: NotificationSettings,
  ): Promise<NotificationSendStatus> {
    if (provider === "resend") {
      return this.sendViaResend(template, email, data, templateKey, settings);
    }
    if (provider === "brevo") {
      return this.sendViaBrevo(template, email, data, templateKey, settings);
    }
    return this.sendViaSmtp(template, email, data, templateKey, settings);
  }

  private async sendEmail(
    template: NotificationTemplate,
    email: string,
    data: Record<string, unknown>,
    templateKey: string,
  ): Promise<NotificationSendStatus> {
    const settings = await this.loadSettings();

    if (settings.provider === "mock") {
      return { status: "skipped", provider: "mock", reason: "provider-mock" };
    }

    const candidates: Array<"smtp" | "resend" | "brevo"> = [
      settings.provider,
      ...(["smtp", "brevo", "resend"] as const).filter(
        (candidate) => candidate !== settings.provider && this.hasConfiguredProvider(candidate, settings),
      ),
    ];

    let lastResult: NotificationSendStatus | null = null;
    for (const provider of candidates) {
      const result = await this.dispatchWithProvider(provider, template, email, data, templateKey, settings);
      if (result.status === "sent") {
        if (provider !== settings.provider) {
          this.logger.warn(`Fallback email succeeded via ${provider} after ${settings.provider} failed (${templateKey} -> ${email}).`);
        }
        return result;
      }
      if (!lastResult || result.status === "failed") {
        lastResult = result;
      }
    }

    if (lastResult?.status === "failed") {
      await this.recordLog("notification.failed", "notification", null, {
        templateKey,
        email,
        provider: lastResult.provider,
        error: lastResult.reason ?? "unknown error",
      });
    }

    return lastResult ?? { status: "skipped", provider: settings.provider, reason: "provider-not-configured" };
  }

  private async loadSettings(): Promise<NotificationSettings> {
    const stored = await this.loadSetting<Partial<NotificationSettings>>(SETTINGS_KEY);
    const envUser = this.configService.get<string>("SMTP_EMAIL")?.trim() || null;
    const envPassword = this.configService.get<string>("SMTP_PASSWORD")?.trim() || null;
    const envService = this.configService.get<string>("SMTP_SERVICE")?.trim() || null;
    const envHost = this.configService.get<string>("SMTP_HOST")?.trim() || null;
    const envPortRaw = this.configService.get<string>("SMTP_PORT")?.trim();
    const envPort = envPortRaw ? parseInt(envPortRaw, 10) : null;
    const envSecureRaw = this.configService.get<string>("SMTP_SECURE")?.trim();
    const envSecure = envSecureRaw ? envSecureRaw === "true" || envSecureRaw === "1" : null;
    const envFromName = this.configService.get<string>("SMTP_FROM_NAME")?.trim() || null;
    const envFromEmail = this.configService.get<string>("SMTP_FROM_EMAIL")?.trim() || null;
    const envReplyTo = this.configService.get<string>("SMTP_REPLY_TO")?.trim() || null;

    const envProvider = this.configService.get<string>("EMAIL_PROVIDER")?.trim().toLowerCase();
    const resendApiKey = stored?.resend?.apiKey || this.configService.get<string>("RESEND_API_KEY")?.trim() || null;
    const brevoApiKey = stored?.brevo?.apiKey || this.configService.get<string>("BREVO_API_KEY")?.trim() || null;

    const user = stored?.smtp?.user || envUser;
    const isGmail =
      stored?.smtp?.service === "gmail" ||
      (!stored?.smtp?.service &&
        (user?.toLowerCase().endsWith("@gmail.com") ||
          (stored?.smtp?.host ?? envHost)?.toLowerCase().includes("gmail.com")));

    const service = stored?.smtp?.service ?? (envService || (isGmail ? "gmail" : null));
    const port = stored?.smtp?.port ?? (service ? null : (envPort ?? (isGmail ? 465 : 587)));
    const secure = Boolean(stored?.smtp?.secure ?? (service ? true : (envSecure ?? (port === 465 || isGmail))));

    let activeProvider: "mock" | "smtp" | "resend" | "brevo" = "mock";
    if (
      stored?.provider === "resend" ||
      stored?.provider === "brevo" ||
      stored?.provider === "smtp" ||
      stored?.provider === "mock"
    ) {
      activeProvider = stored.provider;
    } else if (envProvider === "resend" || envProvider === "brevo" || envProvider === "smtp" || envProvider === "mock") {
      activeProvider = envProvider;
    } else if (this.hasSmtpEnv() || Boolean(stored?.smtp?.user && stored?.smtp?.password)) {
      activeProvider = "smtp";
    } else if (brevoApiKey) {
      activeProvider = "brevo";
    } else if (resendApiKey) {
      activeProvider = "resend";
    }

    return {
      provider: activeProvider,
      smtp: {
        service,
        host: stored?.smtp?.host ?? (service ? null : (envHost ?? (isGmail ? null : "smtp.gmail.com"))),
        port,
        secure,
        user,
        password: stored?.smtp?.password || envPassword,
        fromEmail: stored?.smtp?.fromEmail || envFromEmail || user,
        fromName: stored?.smtp?.fromName || envFromName || "Cổ Phục ERP",
        replyTo: stored?.smtp?.replyTo || envReplyTo,
      },
      resend: {
        apiKey: resendApiKey,
        fromEmail: stored?.resend?.fromEmail || this.configService.get<string>("RESEND_FROM_EMAIL")?.trim() || null,
        fromName: stored?.resend?.fromName || this.configService.get<string>("RESEND_FROM_NAME")?.trim() || null,
      },
      brevo: {
        apiKey: brevoApiKey,
        senderEmail: stored?.brevo?.senderEmail || this.configService.get<string>("BREVO_SENDER_EMAIL")?.trim() || null,
        senderName: stored?.brevo?.senderName || this.configService.get<string>("BREVO_SENDER_NAME")?.trim() || null,
      },
    };
  }

  private sanitizeSettings(settings: NotificationSettings) {
    return {
      provider: settings.provider,
      smtp: {
        service: settings.smtp.service,
        host: settings.smtp.host,
        port: settings.smtp.port,
        secure: settings.smtp.secure,
        user: settings.smtp.user,
        fromEmail: settings.smtp.fromEmail,
        fromName: settings.smtp.fromName,
        replyTo: settings.smtp.replyTo,
        passwordConfigured: Boolean(settings.smtp.password),
      },
      resend: {
        fromEmail: settings.resend?.fromEmail ?? null,
        fromName: settings.resend?.fromName ?? null,
        apiKeyConfigured: Boolean(settings.resend?.apiKey || this.configService.get<string>("RESEND_API_KEY")),
      },
      brevo: {
        senderEmail: settings.brevo?.senderEmail ?? null,
        senderName: settings.brevo?.senderName ?? null,
        apiKeyConfigured: Boolean(settings.brevo?.apiKey || this.configService.get<string>("BREVO_API_KEY")),
      },
    };
  }

  private async loadTemplates(): Promise<NotificationTemplateMap> {
    const stored = await this.loadSetting<Record<string, NotificationTemplate>>(TEMPLATES_KEY);
    return { ...DEFAULT_TEMPLATES, ...(stored ?? {}) };
  }

  private async loadPreferences(userId: string): Promise<NotificationPreferences> {
    const stored = await this.loadSetting<Partial<NotificationPreferences>>(this.preferenceKey(userId));
    return {
      emailEnabled: stored?.emailEnabled ?? DEFAULT_PREFERENCES.emailEnabled,
      inAppEnabled: stored?.inAppEnabled ?? DEFAULT_PREFERENCES.inAppEnabled,
      bookingUpdatesEnabled: stored?.bookingUpdatesEnabled ?? DEFAULT_PREFERENCES.bookingUpdatesEnabled,
      paymentUpdatesEnabled: stored?.paymentUpdatesEnabled ?? DEFAULT_PREFERENCES.paymentUpdatesEnabled,
      reminderEnabled: stored?.reminderEnabled ?? DEFAULT_PREFERENCES.reminderEnabled,
      marketingEnabled: stored?.marketingEnabled ?? DEFAULT_PREFERENCES.marketingEnabled,
    };
  }

  private async loadSetting<T>(key: string): Promise<T | null> {
    const record = await this.prisma.systemSetting.findUnique({ where: { key } });
    return (record?.value as T | null) ?? null;
  }

  private async saveSetting(key: string, value: unknown) {
    await this.prisma.systemSetting.upsert({
      where: { key },
      create: { key, value: value as Prisma.InputJsonValue, updatedAt: new Date() },
      update: { value: value as Prisma.InputJsonValue, updatedAt: new Date() },
    });
  }

  private async recordLog(action: string, entityType: string, entityId: string | null, metadata: Prisma.InputJsonValue) {
    await this.prisma.auditLog.create({
      data: {
        action,
        entityType,
        entityId,
        metadata,
      },
    });
  }

  private serializeNotification(notification: NotificationRow) {
    return {
      id: notification.id,
      userId: notification.userId,
      title: notification.title,
      body: notification.body,
      linkUrl: notification.linkUrl ?? null,
      readAt: notification.readAt?.toISOString() ?? null,
      createdAt: notification.createdAt.toISOString(),
      isRead: Boolean(notification.readAt),
    };
  }

  /** Chỉ giữ đường dẫn tương đối nội bộ ("/..."), chặn URL tuyệt đối, "//host" và scheme lạ. */
  private safeLinkUrl(value: string | null | undefined): string | null {
    if (typeof value !== "string") return null;
    const trimmed = value.trim();
    if (!trimmed.startsWith("/") || trimmed.startsWith("//")) return null;
    if (/[\r\n]/.test(trimmed)) return null;
    return trimmed;
  }

  private normalizeTemplate(
    key: string,
    value: unknown,
    current?: NotificationTemplate,
  ): NotificationTemplate {
    const source = typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
    const channels = Array.isArray(source.channels)
      ? source.channels.filter((item): item is NotificationChannel => item === "email" || item === "inApp")
      : current?.channels ?? DEFAULT_CHANNELS;

    return {
      subject: typeof source.subject === "string" ? source.subject : current?.subject ?? key,
      title: typeof source.title === "string" ? source.title : current?.title ?? key,
      body: typeof source.body === "string" ? source.body : current?.body ?? "",
      channels,
      enabled: typeof source.enabled === "boolean" ? source.enabled : current?.enabled ?? true,
    };
  }

  private fallbackTemplate(key: string): NotificationTemplate {
    return {
      subject: key,
      title: key,
      body: "{{message}}",
      channels: DEFAULT_CHANNELS,
      enabled: true,
    };
  }

  private composeTemplateData(
    user: { id: string; email: string; profile: { fullName: string | null } | null } | null,
    templateKey: string,
    data: Record<string, unknown>,
  ) {
    return {
      ...data,
      templateKey,
      recipientName: data.recipientName ?? user?.profile?.fullName ?? user?.email ?? data.recipientEmail ?? "bạn",
      recipientEmail: data.recipientEmail ?? user?.email ?? null,
    };
  }

  private render(input: string, data: Record<string, unknown>) {
    return input.replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (_, rawKey: string) => {
      const value = rawKey.split(".").reduce<unknown>((current, part) => {
        if (current && typeof current === "object") {
          return (current as Record<string, unknown>)[part];
        }
        return undefined;
      }, data);

      return value === undefined || value === null ? "" : String(value);
    });
  }

  /**
   * Gốc URL công khai của web app để dựng liên kết tuyệt đối trong email. Lấy từ
   * `FRONTEND_URL` (server deploy cấu hình domain thật) — KHÔNG hardcode localhost
   * để link trong email mở đúng máy chủ đã triển khai.
   */
  private appBaseUrl() {
    return (this.configService.get<string>("FRONTEND_URL") ?? "http://localhost:3000").split(",")[0]!.trim().replace(/\/+$/, "");
  }

  private wrapEmailHtml(title: string, body: string, linkUrl?: string | null, ctaLabel?: string | null) {
    const safeLink = this.safeLinkUrl(linkUrl);
    const href = safeLink ? this.escapeHtml(`${this.appBaseUrl()}${safeLink}`) : "";
    const safeCtaText = this.escapeHtml(
      ctaLabel && ctaLabel.trim().length > 0 ? ctaLabel.trim() : "Xem chi tiết đơn thuê",
    );
    const safeTitle = this.escapeHtml(title);
    const cta = safeLink
      ? `<tr><td style="background: #ffffff; padding: 0 40px 8px; text-align: center;">
              <a href="${href}" style="display:inline-block; background:#8B0000; color:#ffffff; text-decoration:none; font-size:15px; font-weight:700; padding:14px 28px; border-radius:12px;">${safeCtaText}</a>
            </td></tr>`
      : "";
    return `
<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${safeTitle} — Cổ Phục ERP</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f5f0eb; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; -webkit-font-smoothing: antialiased;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color: #f5f0eb; padding: 32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width: 600px; width: 100%;">

          <!-- HEADER WITH GRADIENT -->
          <tr>
            <td style="background: linear-gradient(135deg, #8B0000 0%, #a31515 50%, #c0392b 100%); border-radius: 16px 16px 0 0; padding: 36px 40px 28px; text-align: center;">
              <!-- Logo / Brand Mark -->
              <div style="margin-bottom: 16px;">
                <table role="presentation" cellpadding="0" cellspacing="0" style="margin: 0 auto;">
                  <tr>
                    <td style="width: 48px; height: 48px; background: rgba(255,255,255,0.15); border-radius: 12px; text-align: center; vertical-align: middle;">
                      <span style="font-size: 24px; color: #FFD700;">&#9734;</span>
                    </td>
                  </tr>
                </table>
              </div>
              <div style="font-size: 11px; letter-spacing: 0.25em; text-transform: uppercase; color: rgba(255,215,0,0.9); font-weight: 700; margin-bottom: 8px;">Cổ Phục ERP</div>
              <div style="font-size: 13px; color: rgba(255,255,255,0.7); font-weight: 400;">Hệ thống quản lý cho thuê trang phục cổ phục</div>
            </td>
          </tr>

          <!-- DECORATIVE DIVIDER -->
          <tr>
            <td style="background: #ffffff; padding: 0 40px;">
              <div style="height: 4px; background: linear-gradient(90deg, #8B0000, #D4A017, #8B0000); border-radius: 2px;"></div>
            </td>
          </tr>

          <!-- MAIN CONTENT -->
          <tr>
            <td style="background: #ffffff; padding: 32px 40px 24px;">
              <h1 style="font-size: 22px; font-weight: 700; color: #1a1a2e; margin: 0 0 8px; line-height: 1.3;">${safeTitle}</h1>
              <div style="width: 40px; height: 3px; background: #D4A017; border-radius: 2px; margin-bottom: 20px;"></div>
              <div style="font-size: 15px; line-height: 1.8; color: #4a4a5a;">${body}</div>
            </td>
          </tr>

          <!-- CTA / INFO BOX -->
          ${cta}
          <tr>
            <td style="background: #ffffff; padding: 0 40px 32px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                <tr>
                  <td style="background: #faf6f1; border: 1px solid #e8e0d5; border-radius: 12px; padding: 20px 24px;">
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                      <tr>
                        <td style="width: 36px; vertical-align: top;">
                          <div style="width: 32px; height: 32px; background: linear-gradient(135deg, #8B0000, #D4A017); border-radius: 8px; text-align: center; line-height: 32px;">
                            <span style="color: #fff; font-size: 16px;">&#9993;</span>
                          </div>
                        </td>
                        <td style="padding-left: 12px; vertical-align: top;">
                          <div style="font-size: 13px; font-weight: 600; color: #8B0000; margin-bottom: 4px;">Cần hỗ trợ?</div>
                          <div style="font-size: 13px; color: #6b6b7b; line-height: 1.6;">Nếu bạn có thắc mắc, vui lòng liên hệ đội ngũ chăm sóc khách hàng qua email hoặc hotline bên dưới.</div>
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- FOOTER -->
          <tr>
            <td style="background: #1a1a2e; border-radius: 0 0 16px 16px; padding: 28px 40px; text-align: center;">
              <div style="font-size: 12px; font-weight: 600; letter-spacing: 0.15em; text-transform: uppercase; color: #D4A017; margin-bottom: 12px;">Cổ Phục ERP</div>
              <div style="font-size: 12px; color: rgba(255,255,255,0.5); line-height: 1.8;">
                Email: cophuctruyenthong@gmail.com &nbsp;|&nbsp; Hotline: 1900 xxxx<br>
                Đà Nẵng, Việt Nam
              </div>
              <div style="margin-top: 16px; padding-top: 16px; border-top: 1px solid rgba(255,255,255,0.1);">
                <div style="font-size: 11px; color: rgba(255,255,255,0.35); line-height: 1.6;">
                  &copy; 2026 Cổ Phục ERP. Bạn nhận email này vì đã đăng ký tài khoản trên hệ thống.<br>
                  Đây là email tự động, vui lòng không trả lời trực tiếp.
                </div>
              </div>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>
    `;
  }

  private escapeHtml(value: string) {
    return value
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  private hasSmtpEnv() {
    return Boolean(this.configService.get<string>("SMTP_EMAIL") && this.configService.get<string>("SMTP_PASSWORD"));
  }

  private preferenceKey(userId: string) {
    return `notification:preferences:${userId}`;
  }
}

