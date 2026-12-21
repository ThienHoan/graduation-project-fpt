import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { StaffReviewsClient } from "./staff-reviews-client";
import type { StaffReviewResponse } from "@/lib/api";

const mockGetStaffReviews = vi.fn();
const mockReplyToReview = vi.fn();
const mockReportReview = vi.fn();
const mockHideReview = vi.fn();
const mockUnhideReview = vi.fn();
const mockDismissReviewReport = vi.fn();
let mockUserRole: string = "staff";

vi.mock("@/lib/api", () => ({
  getStaffReviews: (...args: unknown[]) => mockGetStaffReviews(...args),
  replyToReview: (...args: unknown[]) => mockReplyToReview(...args),
  reportReview: (...args: unknown[]) => mockReportReview(...args),
  hideReview: (...args: unknown[]) => mockHideReview(...args),
  unhideReview: (...args: unknown[]) => mockUnhideReview(...args),
  dismissReviewReport: (...args: unknown[]) => mockDismissReviewReport(...args),
}));

vi.mock("@/components/auth/auth-provider", () => ({
  useAuth: () => ({
    user: { id: "staff-1", role: mockUserRole },
  }),
}));

const sampleReviews: StaffReviewResponse[] = [
  {
    id: "rev-1",
    customerId: "cust-1",
    garmentId: "garment-1",
    bookingId: "booking-1",
    rating: 5,
    comment: "[FIT:true_to_size] Chất liệu gấm rất dày dặn và đẹp.",
    status: "public",
    images: ["https://cdn.example.com/rev1-a.jpg", "https://cdn.example.com/rev1-b.jpg"],
    video: "https://cdn.example.com/rev1.mp4",
    staffReply: null,
    staffReplyAt: null,
    staffRepliedBy: null,
    isReported: false,
    reportedReason: null,
    reportedAt: null,
    reportedBy: null,
    editCount: 0,
    isLocked: false,
    createdAt: "2026-12-01T10:00:00Z",
    updatedAt: "2026-12-01T10:00:00Z",
    customer: {
      id: "cust-1",
      email: "minh@example.com",
      profile: { fullName: "Trần Minh" },
    },
    garment: {
      id: "garment-1",
      name: "Áo Tấc Ngũ Thân",
      images: [{ imageUrl: "https://cdn.example.com/garment-1.jpg" }],
    },
  },
  {
    id: "rev-2",
    customerId: "cust-2",
    garmentId: "garment-2",
    bookingId: "booking-2",
    rating: 4,
    comment: "Màu sắc chuẩn ảnh",
    fitFeedback: "tight",
    status: "public",
    images: [],
    video: null,
    staffReply: "Cảm ơn bạn đã góp ý!",
    staffReplyAt: "2026-12-02T09:00:00Z",
    staffRepliedBy: "staff-1",
    isReported: true,
    reportedReason: "Nghi vấn spam",
    reportedAt: "2026-12-02T10:00:00Z",
    reportedBy: "staff-1",
    editCount: 0,
    isLocked: false,
    createdAt: "2026-12-02T08:00:00Z",
    updatedAt: "2026-12-02T08:00:00Z",
    customer: {
      id: "cust-2",
      email: "lan@example.com",
      profile: { fullName: "Nguyễn Lan" },
    },
    garment: {
      id: "garment-2",
      name: "Nhật Bình Phượng Bào",
    },
  },
];

describe("StaffReviewsClient", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUserRole = "staff";
    mockGetStaffReviews.mockResolvedValue({
      success: true,
      data: sampleReviews,
    });
  });

  it("strips [FIT:true_to_size] raw tag and renders friendly Vietnamese fit badge", async () => {
    render(<StaffReviewsClient />);

    await waitFor(() => {
      expect(screen.getByText("Trần Minh")).toBeInTheDocument();
    });

    expect(screen.queryByText(/\[FIT:true_to_size\]/)).not.toBeInTheDocument();
    expect(screen.getByText("Chất liệu gấm rất dày dặn và đẹp.")).toBeInTheDocument();
    expect(screen.getByText("Vừa vặn chuẩn size")).toBeInTheDocument();
    expect(screen.getByText("Hơi chật")).toBeInTheDocument();
  });

  it("renders review images and video thumbnails and opens lightbox modal on click", async () => {
    render(<StaffReviewsClient />);

    await waitFor(() => {
      expect(screen.getByAltText("Ảnh đánh giá 1")).toBeInTheDocument();
    });

    expect(screen.getByAltText("Ảnh đánh giá 2")).toBeInTheDocument();
    expect(screen.getByLabelText("Xem video đánh giá")).toBeInTheDocument();

    // Open image lightbox
    fireEvent.click(screen.getByLabelText("Xem ảnh đánh giá 1"));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByText("1 / 3")).toBeInTheDocument();

    // Navigate to video (3rd item)
    fireEvent.click(screen.getByLabelText("Tư liệu tiếp theo"));
    fireEvent.click(screen.getByLabelText("Tư liệu tiếp theo"));
    expect(screen.getByText("3 / 3")).toBeInTheDocument();

    // Close lightbox
    fireEvent.click(screen.getByLabelText("Đóng xem trước"));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("allows staff to submit a reply and hides hide-button for staff role", async () => {
    mockReplyToReview.mockResolvedValue({ success: true, data: sampleReviews[0] });
    render(<StaffReviewsClient />);

    await waitFor(() => {
      expect(screen.getByText("Trần Minh")).toBeInTheDocument();
    });

    expect(screen.queryByText("Ẩn đánh giá")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Phản hồi" }));
    fireEvent.change(screen.getByPlaceholderText(/Nhập nội dung phản hồi/i), {
      target: { value: "Cảm ơn bạn rất nhiều!" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Gửi phản hồi" }));

    await waitFor(() => {
      expect(mockReplyToReview).toHaveBeenCalledWith("rev-1", "Cảm ơn bạn rất nhiều!");
    });
  });

  it("allows manager_owner to hide a public review and filters by search/media", async () => {
    mockUserRole = "manager_owner";
    mockHideReview.mockResolvedValue({ success: true, data: sampleReviews[0] });
    render(<StaffReviewsClient />);

    await waitFor(() => {
      expect(screen.getByText("Trần Minh")).toBeInTheDocument();
    });

    expect(screen.getAllByText("Ẩn đánh giá").length).toBeGreaterThan(0);

    // Filter by media using exact filter button
    fireEvent.click(screen.getByRole("button", { name: "Có ảnh / video" }));
    expect(screen.getByText("Trần Minh")).toBeInTheDocument();
    expect(screen.queryByText("Nguyễn Lan")).not.toBeInTheDocument();

    // Hide a review as manager_owner
    fireEvent.click(screen.getAllByRole("button", { name: "Ẩn đánh giá" })[0]);
    fireEvent.click(screen.getByRole("button", { name: "Xác nhận ẩn" }));

    await waitFor(() => {
      expect(mockHideReview).toHaveBeenCalledWith("rev-1", "Vi phạm tiêu chuẩn cộng đồng");
    });
  });

  it("allows manager mode to unhide hidden reviews and dismiss reports", async () => {
    mockUserRole = "manager_owner";
    mockUnhideReview.mockResolvedValue({ success: true, data: sampleReviews[0] });
    mockDismissReviewReport.mockResolvedValue({ success: true, data: sampleReviews[1] });
    mockGetStaffReviews.mockResolvedValue({
      success: true,
      data: [
        { ...sampleReviews[0], status: "hidden" },
        sampleReviews[1],
      ],
    });

    render(<StaffReviewsClient mode="manager" />);

    await waitFor(() => {
      expect(screen.getByText("Trần Minh")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "Hiện lại đánh giá" }));
    await waitFor(() => {
      expect(mockUnhideReview).toHaveBeenCalledWith("rev-1");
    });

    fireEvent.click(screen.getByRole("button", { name: "Gỡ báo cáo" }));
    await waitFor(() => {
      expect(mockDismissReviewReport).toHaveBeenCalledWith("rev-2");
    });
  });
});

