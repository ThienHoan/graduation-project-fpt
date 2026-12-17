import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NotificationConfigPanel } from "./notification-config-panel";

const getNotificationSettings = vi.fn();
const getNotificationTemplates = vi.fn();
const getNotificationLogs = vi.fn();
const updateNotificationSettings = vi.fn();
const updateNotificationTemplates = vi.fn();
const sendTestNotification = vi.fn();

vi.mock("@/lib/api", () => ({
  getNotificationSettings: (...args: unknown[]) => getNotificationSettings(...args),
  getNotificationTemplates: (...args: unknown[]) => getNotificationTemplates(...args),
  getNotificationLogs: (...args: unknown[]) => getNotificationLogs(...args),
  updateNotificationSettings: (...args: unknown[]) => updateNotificationSettings(...args),
  updateNotificationTemplates: (...args: unknown[]) => updateNotificationTemplates(...args),
  sendTestNotification: (...args: unknown[]) => sendTestNotification(...args),
}));

describe("NotificationConfigPanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getNotificationSettings.mockResolvedValue({
      success: true,
      data: {
        provider: "smtp",
        smtp: {
          service: "gmail",
          host: "smtp.gmail.com",
          port: 465,
          secure: true,
          user: "shop@gmail.com",
          fromEmail: "shop@gmail.com",
          fromName: "Cổ Phục",
          replyTo: "support@cophuc.vn",
          passwordConfigured: true,
        },
      },
    });
    getNotificationTemplates.mockResolvedValue({
      success: true,
      data: {
        "auth.password_reset": {
          subject: "Đặt lại mật khẩu",
          title: "Đặt lại mật khẩu",
          body: "Xin chào {{recipientName}}, mã OTP là {{code}}",
          channels: ["email"],
          enabled: true,
        },
        "booking.status_changed": {
          subject: "Trạng thái đơn thuê đã thay đổi",
          title: "Cập nhật đơn thuê",
          body: "Đơn {{bookingCode}} đã chuyển sang {{statusLabel}}",
          channels: ["inApp"],
          enabled: true,
        },
      },
    });
    getNotificationLogs.mockResolvedValue({
      success: true,
      data: [
        {
          id: "log-1",
          action: "notification.sent",
          entityType: "notification",
          entityId: "d5b261ef-ec70-40de-a0a6-72966e83cc57",
          metadata: {
            email: "sonhuynh.0811@gmail.com",
            userId: "0d08aa24-97cf-4fef-82b9-3efd43f4454f",
            channels: ["inApp"],
            emailStatus: null,
            templateKey: "booking.status_changed",
          },
          createdAt: "2026-12-17T07:33:30.000Z",
          actorId: null,
        },
        {
          id: "log-2",
          action: "notification.failed",
          entityType: "notification",
          entityId: null,
          metadata: {
            email: "khach@example.com",
            provider: "smtp",
            error: "535 Authentication failed",
            templateKey: "auth.password_reset",
          },
          createdAt: "2026-12-17T07:35:00.000Z",
          actorId: null,
        },
      ],
    });
  });

  it("renders human-friendly template names, variables, and readable logs while keeping technical details collapsible", async () => {
    render(<NotificationConfigPanel />);

    expect(await screen.findByText("Mã đặt lại mật khẩu")).toBeInTheDocument();
    expect(screen.getByText("auth.password_reset")).toBeInTheDocument();
    expect(screen.getByText("{{recipientName}}")).toBeInTheDocument();
    expect(screen.getByText("{{code}}")).toBeInTheDocument();

    // Recent logs should show clear business text instead of raw JSON upfront
    expect(screen.getByText("Đã gửi thông báo: Cập nhật trạng thái đơn thuê")).toBeInTheDocument();
    expect(screen.getByText("Người nhận: sonhuynh.0811@gmail.com")).toBeInTheDocument();
    expect(screen.getByText("Không gửi email (chỉ thông báo trong ứng dụng)")).toBeInTheDocument();

    expect(screen.getByText("Gửi email thất bại: Mã đặt lại mật khẩu")).toBeInTheDocument();
    expect(screen.getByText("535 Authentication failed")).toBeInTheDocument();
    expect(screen.getAllByText("Chi tiết kỹ thuật (Dev)")).toHaveLength(2);
  });

  it("filters templates by search and logs by category", async () => {
    render(<NotificationConfigPanel />);

    await waitFor(() => {
      expect(screen.getByText("Mã đặt lại mật khẩu")).toBeInTheDocument();
    });

    fireEvent.change(screen.getByPlaceholderText(/Tìm theo tên hoặc mã mẫu/i), {
      target: { value: "OTP" },
    });
    expect(screen.getByText("Mã đặt lại mật khẩu")).toBeInTheDocument();
    expect(screen.queryByText("Cập nhật trạng thái đơn thuê")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Gửi lỗi \(1\)/i }));
    expect(screen.getByText("Gửi email thất bại: Mã đặt lại mật khẩu")).toBeInTheDocument();
    expect(screen.queryByText("Đã gửi thông báo: Cập nhật trạng thái đơn thuê")).not.toBeInTheDocument();
  });
});

