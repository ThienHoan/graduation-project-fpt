import { describe, expect, it, vi } from "vitest";
import { NotificationsService } from "./notifications.service";

vi.mock("nodemailer", () => ({
  createTransport: vi.fn(() => ({
    sendMail: vi.fn().mockResolvedValue(undefined),
  })),
}));

const realtimeMock = {
  notificationCreated: vi.fn(),
} as never;

describe("NotificationsService", () => {
  it("sends SMTP emails when a provider is configured", async () => {
    const prisma = {
      systemSetting: {
        findUnique: vi.fn().mockImplementation(async ({ where }: { where: { key: string } }) => {
          if (where.key === "notification:settings") {
            return {
              value: {
                provider: "smtp",
                smtp: {
                  service: "gmail",
                  host: null,
                  port: null,
                  secure: false,
                  user: "mailer@example.com",
                  password: "mailer-password",
                  fromEmail: "mailer@example.com",
                  fromName: "C? Ph?c ERP",
                  replyTo: null,
                },
              },
            };
          }
          return null;
        }),
        upsert: vi.fn(),
      },
      auditLog: {
        create: vi.fn(),
        findMany: vi.fn().mockResolvedValue([]),
      },
      notification: {
        findMany: vi.fn().mockResolvedValue([]),
        count: vi.fn().mockResolvedValue(0),
        findFirst: vi.fn(),
        update: vi.fn(),
        updateMany: vi.fn(),
        create: vi.fn(),
      },
      userAccount: {
        findUnique: vi.fn(),
      },
    };
    const configService = {
      get: vi.fn((key: string) => {
        if (key === "SMTP_EMAIL") return "mailer@example.com";
        if (key === "SMTP_PASSWORD") return "mailer-password";
        return undefined;
      }),
    };

    const service = new NotificationsService(prisma as never, configService as never, realtimeMock);
    const result = await service.sendAuthVerificationEmail({
      email: "customer@example.com",
      code: "123456",
      expiresIn: 10,
    });

    expect(result.status).toBe("sent");
    expect(prisma.auditLog.create).not.toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ action: "notification.failed" }) }),
    );
  });

  it("sends emails via Resend when configured", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ id: "resend-123" }),
    } as Response);

    const prisma = {
      systemSetting: {
        findUnique: vi.fn().mockResolvedValue(null),
        upsert: vi.fn(),
      },
      auditLog: {
        create: vi.fn(),
        findMany: vi.fn().mockResolvedValue([]),
      },
      notification: {
        create: vi.fn(),
      },
    };
    const configService = {
      get: vi.fn((key: string) => {
        if (key === "RESEND_API_KEY") return "re_test_123456";
        if (key === "RESEND_FROM_EMAIL") return "onboarding@resend.dev";
        return undefined;
      }),
    };

    const service = new NotificationsService(prisma as never, configService as never, realtimeMock);
    const result = await service.sendPasswordResetEmail({
      email: "user@example.com",
      code: "654321",
      expiresIn: 10,
    });

    expect(result.status).toBe("sent");
    expect(result.provider).toBe("resend");
    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.resend.com/emails",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({
          Authorization: "Bearer re_test_123456",
        }),
      }),
    );
    fetchMock.mockRestore();
  });

  it("sends emails via Brevo when configured", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce({
      ok: true,
      status: 201,
      json: async () => ({ messageId: "<brevo-123>" }),
    } as Response);

    const prisma = {
      systemSetting: {
        findUnique: vi.fn().mockResolvedValue(null),
        upsert: vi.fn(),
      },
      auditLog: {
        create: vi.fn(),
        findMany: vi.fn().mockResolvedValue([]),
      },
      notification: {
        create: vi.fn(),
      },
    };
    const configService = {
      get: vi.fn((key: string) => {
        if (key === "BREVO_API_KEY") return "xkeysib-test-123";
        if (key === "BREVO_SENDER_EMAIL") return "sender@example.com";
        return undefined;
      }),
    };

    const service = new NotificationsService(prisma as never, configService as never, realtimeMock);
    const result = await service.sendPasswordResetEmail({
      email: "user@example.com",
      code: "654321",
      expiresIn: 10,
    });

    expect(result.status).toBe("sent");
    expect(result.provider).toBe("brevo");
    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.brevo.com/v3/smtp/email",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({
          "api-key": "xkeysib-test-123",
        }),
      }),
    );
    fetchMock.mockRestore();
  });

  it("creates an in-app notification and log entry for a user", async () => {
    const prisma = {
      systemSetting: {
        findUnique: vi.fn().mockResolvedValue(null),
        upsert: vi.fn(),
      },
      auditLog: {
        create: vi.fn().mockResolvedValue(undefined),
        findMany: vi.fn().mockResolvedValue([]),
      },
      notification: {
        findMany: vi.fn().mockResolvedValue([]),
        count: vi.fn().mockResolvedValue(0),
        findFirst: vi.fn(),
        update: vi.fn(),
        updateMany: vi.fn(),
        create: vi.fn().mockResolvedValue({
          id: "notification-1",
          userId: "user-1",
          title: "�on thu� m?i",
          body: "�on thu� BK-1 d� du?c t?o.",
          readAt: null,
          createdAt: new Date("2026-06-20T00:00:00.000Z"),
        }),
      },
      userAccount: {
        findUnique: vi.fn().mockResolvedValue({
          id: "user-1",
          email: "customer@example.com",
          profile: { fullName: "Customer Name" },
        }),
      },
    };
    const configService = { get: vi.fn(() => undefined) };
    const service = new NotificationsService(prisma as never, configService as never, realtimeMock);

    const result = await service.notifyUser({
      userId: "user-1",
      templateKey: "booking.created",
      data: { bookingId: "BK-1", garmentName: "Ao Dai" },
    });

    expect(prisma.notification.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ userId: "user-1" }),
      }),
    );
    expect(prisma.auditLog.create).toHaveBeenCalled();
    expect(result.data?.notificationId).toBe("notification-1");
  });

  it("stores notification preferences in system settings", async () => {
    const prisma = {
      systemSetting: {
        findUnique: vi.fn().mockResolvedValue(null),
        upsert: vi.fn().mockResolvedValue(undefined),
      },
      auditLog: {
        create: vi.fn(),
        findMany: vi.fn().mockResolvedValue([]),
      },
      notification: {
        findMany: vi.fn().mockResolvedValue([]),
        count: vi.fn().mockResolvedValue(0),
        findFirst: vi.fn(),
        update: vi.fn(),
        updateMany: vi.fn(),
        create: vi.fn(),
      },
      userAccount: {
        findUnique: vi.fn(),
      },
    };
    const configService = { get: vi.fn(() => undefined) };
    const service = new NotificationsService(prisma as never, configService as never, realtimeMock);

    const result = await service.updatePreferences("user-1", {
      emailEnabled: false,
      inAppEnabled: true,
    });

    expect(prisma.systemSetting.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { key: "notification:preferences:user-1" },
      }),
    );
    expect(result.data?.emailEnabled).toBe(false);
    expect(result.data?.inAppEnabled).toBe(true);
  });

  it("ưu tiên sử dụng HTML custom chuyên nghiệp khi truyền qua sendBookingNotification (SMTP)", async () => {
    const sendMailMock = vi.fn().mockResolvedValue(undefined);
    const nodemailer = await import("nodemailer");
    vi.mocked(nodemailer.createTransport).mockReturnValueOnce({
      sendMail: sendMailMock,
    } as any);

    const prisma = {
      systemSetting: {
        findUnique: vi.fn().mockImplementation(async ({ where }: { where: { key: string } }) => {
          if (where.key === "notification:settings") {
            return {
              value: {
                provider: "smtp",
                smtp: {
                  service: "gmail",
                  host: null,
                  port: null,
                  secure: false,
                  user: "mailer@example.com",
                  password: "mailer-password",
                  fromEmail: "mailer@example.com",
                  fromName: "Cổ Phục ERP",
                },
              },
            };
          }
          return null;
        }),
        upsert: vi.fn(),
      },
      auditLog: { create: vi.fn(), findMany: vi.fn().mockResolvedValue([]) },
      notification: {
        create: vi.fn().mockResolvedValue({ id: "notif-1" }),
        findMany: vi.fn().mockResolvedValue([]),
        count: vi.fn().mockResolvedValue(0),
      },
      userAccount: {
        findUnique: vi.fn().mockResolvedValue({
          id: "user-1",
          email: "customer@example.com",
          profile: { fullName: "Nguyễn Văn A" },
        }),
      },
    };
    const configService = {
      get: vi.fn((key: string) => {
        if (key === "SMTP_EMAIL") return "mailer@example.com";
        if (key === "SMTP_PASSWORD") return "mailer-password";
        return undefined;
      }),
    };
    const service = new NotificationsService(prisma as never, configService as never, realtimeMock);

    const customRoyalHtml = "<!DOCTYPE html><html><body><h1>Royal Layout</h1></body></html>";
    await service.sendBookingNotification({
      userId: "user-1",
      templateKey: "booking.pickup_reminder",
      bookingId: "00000000-0000-4000-8000-000000000001",
      garmentName: "Nhật Bình",
      startDate: "2026-11-08",
      note: "Hướng dẫn nhận đồ",
      html: customRoyalHtml,
    });

    expect(sendMailMock).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "customer@example.com",
        html: customRoyalHtml,
      }),
    );
  });

  it("ưu tiên sử dụng HTML custom chuyên nghiệp khi truyền qua Resend", async () => {
    const fetchMock = vi.spyOn(global, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({ id: "msg_resend_123" }),
    } as Response);

    const prisma = {
      systemSetting: {
        findUnique: vi.fn().mockImplementation(async ({ where }: { where: { key: string } }) => {
          if (where.key === "notification:settings") {
            return {
              value: {
                provider: "resend",
                resend: {
                  apiKey: "re_test_123",
                  fromEmail: "resend@example.com",
                  fromName: "Cổ Phục ERP",
                },
              },
            };
          }
          return null;
        }),
      },
      auditLog: { create: vi.fn() },
      notification: {
        create: vi.fn().mockResolvedValue({ id: "notif-resend" }),
        findMany: vi.fn().mockResolvedValue([]),
        count: vi.fn().mockResolvedValue(0),
      },
      userAccount: {
        findUnique: vi.fn().mockResolvedValue({
          id: "user-resend",
          email: "customer-resend@example.com",
          profile: { fullName: "Lê Thị B" },
        }),
      },
    };
    const configService = { get: vi.fn(() => undefined) };
    const service = new NotificationsService(prisma as never, configService as never, realtimeMock);

    const customHtml = "<div>Custom Resend Royal Template</div>";
    await service.sendBookingNotification({
      userId: "user-resend",
      templateKey: "booking.pickup_reminder",
      bookingId: "00000000-0000-4000-8000-000000000002",
      garmentName: "Áo Dài Ngũ Thân",
      html: customHtml,
    });

    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.resend.com/emails",
      expect.objectContaining({
        method: "POST",
        body: expect.stringContaining(customHtml),
      }),
    );
    fetchMock.mockRestore();
  });

  it("sử dụng wrapEmailHtml làm fallback an toàn khi html không được truyền", async () => {
    const sendMailMock = vi.fn().mockResolvedValue(undefined);
    const nodemailer = await import("nodemailer");
    vi.mocked(nodemailer.createTransport).mockReturnValueOnce({
      sendMail: sendMailMock,
    } as any);

    const prisma = {
      systemSetting: {
        findUnique: vi.fn().mockImplementation(async ({ where }: { where: { key: string } }) => {
          if (where.key === "notification:settings") {
            return {
              value: {
                provider: "smtp",
                smtp: {
                  user: "mailer@example.com",
                  password: "mailer-password",
                  fromEmail: "mailer@example.com",
                  fromName: "Cổ Phục ERP",
                },
              },
            };
          }
          return null;
        }),
      },
      auditLog: { create: vi.fn() },
      notification: {
        create: vi.fn().mockResolvedValue({ id: "notif-fallback" }),
        findMany: vi.fn().mockResolvedValue([]),
        count: vi.fn().mockResolvedValue(0),
      },
      userAccount: {
        findUnique: vi.fn().mockResolvedValue({
          id: "user-fb",
          email: "fb@example.com",
          profile: { fullName: "User Fallback" },
        }),
      },
    };
    const configService = {
      get: vi.fn((key: string) => {
        if (key === "SMTP_EMAIL") return "mailer@example.com";
        if (key === "SMTP_PASSWORD") return "mailer-password";
        return undefined;
      }),
    };
    const service = new NotificationsService(prisma as never, configService as never, realtimeMock);

    await service.sendBookingNotification({
      userId: "user-fb",
      templateKey: "booking.pickup_reminder",
      bookingId: "00000000-0000-4000-8000-000000000003",
      garmentName: "Áo Tấc",
      // Không truyền html
    });

    expect(sendMailMock).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "fb@example.com",
        html: expect.stringContaining("Cổ Phục ERP"),
      }),
    );
  });

  it("fallback email dựng CTA tuyệt đối theo FRONTEND_URL (không phải localhost) khi có linkUrl", async () => {
    const sendMailMock = vi.fn().mockResolvedValue(undefined);
    const nodemailer = await import("nodemailer");
    vi.mocked(nodemailer.createTransport).mockReturnValueOnce({
      sendMail: sendMailMock,
    } as any);

    const prisma = {
      systemSetting: {
        findUnique: vi.fn().mockImplementation(async ({ where }: { where: { key: string } }) => {
          if (where.key === "notification:settings") {
            return {
              value: {
                provider: "smtp",
                smtp: {
                  user: "mailer@example.com",
                  password: "mailer-password",
                  fromEmail: "mailer@example.com",
                  fromName: "Cổ Phục ERP",
                },
              },
            };
          }
          return null;
        }),
      },
      auditLog: { create: vi.fn() },
      notification: {
        create: vi.fn().mockResolvedValue({ id: "notif-cta" }),
        findMany: vi.fn().mockResolvedValue([]),
        count: vi.fn().mockResolvedValue(0),
      },
      userAccount: {
        findUnique: vi.fn().mockResolvedValue({
          id: "user-cta",
          email: "cta@example.com",
          profile: { fullName: "User CTA" },
        }),
      },
    };
    const configService = {
      get: vi.fn((key: string) => {
        if (key === "SMTP_EMAIL") return "mailer@example.com";
        if (key === "SMTP_PASSWORD") return "mailer-password";
        if (key === "FRONTEND_URL") return "https://cophuctruyenthong.tech";
        return undefined;
      }),
    };
    const service = new NotificationsService(prisma as never, configService as never, realtimeMock);

    await service.sendBookingNotification({
      userId: "user-cta",
      templateKey: "booking.pickup_reminder",
      bookingId: "00000000-0000-4000-8000-000000000003",
      garmentName: "Áo Tấc",
      linkUrl: "/booking/incidents/00000000-0000-4000-8000-000000000003",
      // Không truyền html → dùng wrapEmailHtml fallback.
    });

    const html = sendMailMock.mock.calls[0][0].html as string;
    expect(html).toContain('href="https://cophuctruyenthong.tech/booking/incidents/00000000-0000-4000-8000-000000000003"');
    expect(html).not.toContain("localhost:3000");
  });

  it("fallback email không dựng CTA khi linkUrl là URL tuyệt đối/scheme nguy hiểm", async () => {
    const sendMailMock = vi.fn().mockResolvedValue(undefined);
    const nodemailer = await import("nodemailer");
    vi.mocked(nodemailer.createTransport).mockReturnValueOnce({
      sendMail: sendMailMock,
    } as any);

    const prisma = {
      systemSetting: {
        findUnique: vi.fn().mockImplementation(async ({ where }: { where: { key: string } }) => {
          if (where.key === "notification:settings") {
            return {
              value: {
                provider: "smtp",
                smtp: {
                  user: "mailer@example.com",
                  password: "mailer-password",
                  fromEmail: "mailer@example.com",
                  fromName: "Cổ Phục ERP",
                },
              },
            };
          }
          return null;
        }),
      },
      auditLog: { create: vi.fn() },
      notification: {
        create: vi.fn().mockResolvedValue({ id: "notif-bad" }),
        findMany: vi.fn().mockResolvedValue([]),
        count: vi.fn().mockResolvedValue(0),
      },
      userAccount: {
        findUnique: vi.fn().mockResolvedValue({
          id: "user-bad",
          email: "bad@example.com",
          profile: { fullName: "User Bad" },
        }),
      },
    };
    const configService = {
      get: vi.fn((key: string) => {
        if (key === "SMTP_EMAIL") return "mailer@example.com";
        if (key === "SMTP_PASSWORD") return "mailer-password";
        return undefined;
      }),
    };
    const service = new NotificationsService(prisma as never, configService as never, realtimeMock);

    await service.sendBookingNotification({
      userId: "user-bad",
      templateKey: "booking.pickup_reminder",
      bookingId: "00000000-0000-4000-8000-000000000003",
      garmentName: "Áo Tấc",
      linkUrl: "javascript:alert(1)",
    });

    const html = sendMailMock.mock.calls[0][0].html as string;
    // Không nhận scheme lạ → không chèn CTA nào.
    expect(html).not.toContain("javascript:");
    expect(html).not.toContain("Xem chi tiết đơn thuê");
  });

  it("ưu tiên provider trong database (smtp) thay vì bị EMAIL_PROVIDER trong env ghi đè", async () => {
    const sendMailMock = vi.fn().mockResolvedValue(undefined);
    const nodemailer = await import("nodemailer");
    vi.mocked(nodemailer.createTransport).mockReturnValueOnce({
      sendMail: sendMailMock,
    } as any);

    const prisma = {
      systemSetting: {
        findUnique: vi.fn().mockImplementation(async ({ where }: { where: { key: string } }) => {
          if (where.key === "notification:settings") {
            return {
              value: {
                provider: "smtp",
                smtp: {
                  service: "gmail",
                  user: "cophuctruyenthong@gmail.com",
                  password: "app-password-16ch",
                  fromEmail: "cophuctruyenthong@gmail.com",
                  fromName: "Cổ Phục ERP",
                },
              },
            };
          }
          return null;
        }),
      },
      auditLog: { create: vi.fn(), findMany: vi.fn().mockResolvedValue([]) },
      notification: { create: vi.fn() },
    };
    const configService = {
      get: vi.fn((key: string) => {
        if (key === "EMAIL_PROVIDER") return "resend";
        if (key === "RESEND_API_KEY") return "re_sandbox_key";
        return undefined;
      }),
    };

    const service = new NotificationsService(prisma as never, configService as never, realtimeMock);
    const result = await service.sendAuthVerificationEmail({
      email: "customer@gmail.com",
      code: "123456",
      expiresIn: 10,
    });

    expect(result.status).toBe("sent");
    expect(result.provider).toBe("smtp");
    expect(sendMailMock).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "customer@gmail.com",
      }),
    );
  });

  it("tự động fallback sang Gmail SMTP khi Resend bị từ chối gửi ra ngoài (403)", async () => {
    const sendMailMock = vi.fn().mockResolvedValue(undefined);
    const nodemailer = await import("nodemailer");
    vi.mocked(nodemailer.createTransport).mockReturnValueOnce({
      sendMail: sendMailMock,
    } as any);

    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce({
      ok: false,
      status: 403,
      statusText: "Forbidden",
      json: async () => ({
        message: "You can only send testing emails to your own email address.",
      }),
    } as Response);

    const prisma = {
      systemSetting: {
        findUnique: vi.fn().mockResolvedValue(null),
      },
      auditLog: { create: vi.fn(), findMany: vi.fn().mockResolvedValue([]) },
      notification: { create: vi.fn() },
    };
    const configService = {
      get: vi.fn((key: string) => {
        if (key === "EMAIL_PROVIDER") return "resend";
        if (key === "RESEND_API_KEY") return "re_sandbox_key";
        if (key === "SMTP_SERVICE") return "gmail";
        if (key === "SMTP_EMAIL") return "cophuctruyenthong@gmail.com";
        if (key === "SMTP_PASSWORD") return "app-password-16ch";
        return undefined;
      }),
    };

    const service = new NotificationsService(prisma as never, configService as never, realtimeMock);
    const result = await service.sendAuthVerificationEmail({
      email: "other@gmail.com",
      code: "654321",
      expiresIn: 10,
    });

    expect(result.status).toBe("sent");
    expect(result.provider).toBe("smtp");
    expect(sendMailMock).toHaveBeenCalledTimes(1);
    expect(prisma.auditLog.create).not.toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ action: "notification.failed" }) }),
    );
    fetchMock.mockRestore();
  });

  it("tự động thử cổng Gmail 587 STARTTLS khi kết nối cổng mặc định bị timeout", async () => {
    const timeoutErr = Object.assign(new Error("Connection timeout"), { code: "ETIMEDOUT" });
    const firstSendMail = vi.fn().mockRejectedValueOnce(timeoutErr);
    const fallbackSendMail = vi.fn().mockResolvedValueOnce(undefined);
    const nodemailer = await import("nodemailer");
    vi.mocked(nodemailer.createTransport)
      .mockReturnValueOnce({ sendMail: firstSendMail } as any)
      .mockReturnValueOnce({ sendMail: fallbackSendMail } as any);

    const prisma = {
      systemSetting: { findUnique: vi.fn().mockResolvedValue(null) },
      auditLog: { create: vi.fn(), findMany: vi.fn().mockResolvedValue([]) },
      notification: { create: vi.fn() },
    };
    const configService = {
      get: vi.fn((key: string) => {
        if (key === "SMTP_SERVICE") return "gmail";
        if (key === "SMTP_EMAIL") return "cophuctruyenthong@gmail.com";
        if (key === "SMTP_PASSWORD") return "app-password-16ch";
        return undefined;
      }),
    };

    const service = new NotificationsService(prisma as never, configService as never, realtimeMock);
    const result = await service.sendAuthVerificationEmail({
      email: "customer@gmail.com",
      code: "999888",
      expiresIn: 10,
    });

    expect(result.status).toBe("sent");
    expect(result.provider).toBe("smtp");
    expect(firstSendMail).toHaveBeenCalledTimes(1);
    expect(fallbackSendMail).toHaveBeenCalledTimes(1);
  });

  it("gửi email booking.complaint.created với tiêu đề, nội dung tiếng Việt và ctaLabel riêng", async () => {
    const sendMailMock = vi.fn().mockResolvedValue(undefined);
    const nodemailer = await import("nodemailer");
    vi.mocked(nodemailer.createTransport).mockReturnValueOnce({ sendMail: sendMailMock } as any);

    const prisma = {
      systemSetting: { findUnique: vi.fn().mockResolvedValue(null) },
      auditLog: { create: vi.fn(), findMany: vi.fn().mockResolvedValue([]) },
      notification: { create: vi.fn().mockResolvedValue({ id: "notif-1", title: "", body: "", createdAt: new Date() }) },
      userAccount: {
        findUnique: vi.fn().mockResolvedValue({
          id: "manager-1",
          email: "manager@example.com",
          profile: { fullName: "Quản lý" },
        }),
      },
    };
    const configService = {
      get: vi.fn((key: string) => {
        if (key === "SMTP_EMAIL") return "mailer@example.com";
        if (key === "SMTP_PASSWORD") return "mailer-password";
        if (key === "FRONTEND_URL") return "https://cophuc.vn";
        return undefined;
      }),
    };

    const service = new NotificationsService(prisma as never, configService as never, realtimeMock);
    await service.notifyUser({
      userId: "manager-1",
      templateKey: "booking.complaint.created",
      linkUrl: "/dashboard/manager#complaints",
      data: {
        bookingCode: "ABCD1234",
        customerName: "Nguyễn Văn A",
        categoryLabel: "Giao sai mẫu / size / thiếu phụ kiện",
        resolutionLabel: "Đổi sang mẫu / size khác",
        description: "Áo bị <script>alert(1)</script> chật vai",
        ctaLabel: "Mở trang xử lý khiếu nại",
      },
    });

    await new Promise((r) => setTimeout(r, 10));

    expect(sendMailMock).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "manager@example.com",
        subject: "[Khiếu nại mới] Đơn ABCD1234 — Giao sai mẫu / size / thiếu phụ kiện",
      }),
    );
    const html = sendMailMock.mock.calls[0][0].html as string;
    expect(html).toContain("Có khiếu nại mới cho đơn ABCD1234");
    expect(html).toContain("Nguyễn Văn A");
    expect(html).toContain("Mở trang xử lý khiếu nại");
    expect(html).toContain("https://cophuc.vn/dashboard/manager#complaints");
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("booking.complaint.created");
  });

  it("gửi email booking.complaint.resolved cho khách với brand HTML khi truyền data.html", async () => {
    const sendMailMock = vi.fn().mockResolvedValue(undefined);
    const nodemailer = await import("nodemailer");
    vi.mocked(nodemailer.createTransport).mockReturnValueOnce({ sendMail: sendMailMock } as any);

    const prisma = {
      systemSetting: { findUnique: vi.fn().mockResolvedValue(null) },
      auditLog: { create: vi.fn(), findMany: vi.fn().mockResolvedValue([]) },
      notification: { create: vi.fn().mockResolvedValue({ id: "notif-2", title: "", body: "", createdAt: new Date() }) },
      userAccount: {
        findUnique: vi.fn().mockResolvedValue({
          id: "cust-1",
          email: "customer@example.com",
          profile: { fullName: "Trần Thị B" },
        }),
      },
    };
    const configService = {
      get: vi.fn((key: string) => {
        if (key === "SMTP_EMAIL") return "mailer@example.com";
        if (key === "SMTP_PASSWORD") return "mailer-password";
        return undefined;
      }),
    };

    const service = new NotificationsService(prisma as never, configService as never, realtimeMock);
    await service.notifyUser({
      userId: "cust-1",
      templateKey: "booking.complaint.resolved",
      linkUrl: "/dashboard/customer",
      data: {
        bookingCode: "ABCD1234",
        categoryLabel: "Không ưng ý / đổi ý",
        statusLabel: "Chờ gửi trả hàng",
        actionLabel: "Chấp thuận trả hàng",
        resolvedNote: "Vui lòng gửi trả trong 24h",
        html: "<div>Brand Complaint Resolved HTML</div>",
      },
    });

    await new Promise((r) => setTimeout(r, 10));

    expect(sendMailMock).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "customer@example.com",
        subject: "Cập nhật khiếu nại đơn ABCD1234 — Chờ gửi trả hàng",
        html: "<div>Brand Complaint Resolved HTML</div>",
      }),
    );
  });
});
