"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  dismissReviewReport,
  getStaffReviews,
  hideReview,
  replyToReview,
  reportReview,
  StaffReviewResponse,
  unhideReview,
} from "@/lib/api";
import { useAuth } from "@/components/auth/auth-provider";
import {
  FIT_LABELS,
  parseReviewFitFeedback,
  RatingStars,
} from "@/components/reviews";
import { Pagination } from "@/components/common/pagination";
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  Flag,
  Lock,
  MessageSquare,
  Play,
  RotateCcw,
  Search,
  Shirt,
  Star,
  X,
  ZoomIn,
} from "lucide-react";

type StatusFilter = "all" | "unreplied" | "reported" | "public" | "hidden";
type MediaPreviewItem = { type: "image" | "video"; url: string };

const PAGE_SIZE = 8;

function formatDateTime(value?: string | null) {
  if (!value) return "";
  return new Date(value).toLocaleString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function StaffReviewsClient({ mode = "staff" }: { mode?: "staff" | "manager" }) {
  const { user } = useAuth();
  const [reviews, setReviews] = useState<StaffReviewResponse[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [ratingFilter, setRatingFilter] = useState<number | "all">("all");
  const [onlyMedia, setOnlyMedia] = useState(false);

  // Action state
  const [replyText, setReplyText] = useState("");
  const [reportReason, setReportReason] = useState("");
  const [hideReason, setHideReason] = useState("Vi phạm tiêu chuẩn cộng đồng");
  const [activeReviewId, setActiveReviewId] = useState<string | null>(null);
  const [actionType, setActionType] = useState<"reply" | "report" | "hide" | null>(null);
  const [actionSubmitting, setActionSubmitting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  // Media Lightbox state
  const [lightboxItems, setLightboxItems] = useState<MediaPreviewItem[]>([]);
  const [lightboxIndex, setLightboxIndex] = useState(0);

  const [page, setPage] = useState(1);

  const fetchReviews = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await getStaffReviews();
      if (res.success && res.data) {
        setReviews(res.data);
      } else {
        setError(res.message || "Không thể tải danh sách đánh giá");
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Không thể tải danh sách đánh giá");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchReviews();
  }, [fetchReviews]);

  // Lightbox keyboard navigation
  useEffect(() => {
    if (lightboxItems.length === 0) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setLightboxItems([]);
      } else if (e.key === "ArrowRight") {
        setLightboxIndex((prev) => (prev + 1) % lightboxItems.length);
      } else if (e.key === "ArrowLeft") {
        setLightboxIndex((prev) => (prev - 1 + lightboxItems.length) % lightboxItems.length);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [lightboxItems.length]);

  const closeActionPanel = () => {
    setActiveReviewId(null);
    setActionType(null);
    setActionError(null);
    setReplyText("");
    setReportReason("");
    setHideReason("Vi phạm tiêu chuẩn cộng đồng");
  };

  const openActionPanel = (reviewId: string, type: "reply" | "report" | "hide") => {
    if (activeReviewId === reviewId && actionType === type) {
      closeActionPanel();
      return;
    }
    setActiveReviewId(reviewId);
    setActionType(type);
    setActionError(null);
  };

  const handleReply = async (id: string) => {
    if (!replyText.trim()) {
      setActionError("Vui lòng nhập nội dung phản hồi.");
      return;
    }
    try {
      setActionSubmitting(true);
      setActionError(null);
      const res = await replyToReview(id, replyText.trim());
      if (res.success) {
        closeActionPanel();
        await fetchReviews();
      } else {
        setActionError(res.message || "Lỗi khi gửi phản hồi.");
      }
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : "Lỗi hệ thống khi gửi phản hồi.");
    } finally {
      setActionSubmitting(false);
    }
  };

  const handleReport = async (id: string) => {
    if (!reportReason.trim()) {
      setActionError("Vui lòng nhập lý do báo cáo vi phạm.");
      return;
    }
    try {
      setActionSubmitting(true);
      setActionError(null);
      const res = await reportReview(id, reportReason.trim());
      if (res.success) {
        closeActionPanel();
        await fetchReviews();
      } else {
        setActionError(res.message || "Lỗi khi báo cáo đánh giá.");
      }
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : "Lỗi hệ thống khi báo cáo.");
    } finally {
      setActionSubmitting(false);
    }
  };

  const handleHide = async (id: string) => {
    if (!hideReason.trim()) {
      setActionError("Vui lòng nhập lý do ẩn đánh giá.");
      return;
    }
    try {
      setActionSubmitting(true);
      setActionError(null);
      const res = await hideReview(id, hideReason.trim());
      if (res.success) {
        closeActionPanel();
        await fetchReviews();
      } else {
        setActionError(res.message || "Lỗi khi ẩn đánh giá.");
      }
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : "Lỗi hệ thống khi ẩn đánh giá.");
    } finally {
      setActionSubmitting(false);
    }
  };

  const handleUnhide = async (id: string) => {
    try {
      setActionSubmitting(true);
      const res = await unhideReview(id);
      if (res.success) {
        closeActionPanel();
        await fetchReviews();
      } else {
        setError(res.message || "Lỗi khi khôi phục đánh giá.");
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Lỗi hệ thống khi khôi phục đánh giá.");
    } finally {
      setActionSubmitting(false);
    }
  };

  const handleDismissReport = async (id: string) => {
    try {
      setActionSubmitting(true);
      const res = await dismissReviewReport(id);
      if (res.success) {
        closeActionPanel();
        await fetchReviews();
      } else {
        setError(res.message || "Lỗi khi gỡ báo cáo đánh giá.");
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Lỗi hệ thống khi gỡ báo cáo.");
    } finally {
      setActionSubmitting(false);
    }
  };

  const openLightbox = (review: StaffReviewResponse, startIndex: number) => {
    const items: MediaPreviewItem[] = [
      ...(review.images || []).map((url) => ({ type: "image" as const, url })),
      ...(review.video ? [{ type: "video" as const, url: review.video }] : []),
    ];
    if (items.length === 0) return;
    setLightboxItems(items);
    setLightboxIndex(Math.min(startIndex, items.length - 1));
  };

  // Summary statistics
  const stats = useMemo(() => {
    const total = reviews.length;
    const avg =
      total > 0
        ? (reviews.reduce((sum, r) => sum + r.rating, 0) / total).toFixed(1)
        : "0.0";
    const unreplied = reviews.filter((r) => !r.staffReply && r.status === "public").length;
    const reported = reviews.filter((r) => r.isReported && r.status === "public").length;
    const withMedia = reviews.filter(
      (r) => (r.images && r.images.length > 0) || Boolean(r.video),
    ).length;
    return { total, avg, unreplied, reported, withMedia };
  }, [reviews]);

  // Filtered reviews
  const filteredReviews = useMemo(() => {
    const q = search.trim().toLowerCase();

    return reviews.filter((review) => {
      if (statusFilter === "unreplied" && (review.staffReply || review.status !== "public")) {
        return false;
      }
      if (statusFilter === "reported" && (!review.isReported || review.status !== "public")) {
        return false;
      }
      if (statusFilter === "public" && review.status !== "public") {
        return false;
      }
      if (statusFilter === "hidden" && review.status !== "hidden") {
        return false;
      }
      if (ratingFilter !== "all" && review.rating !== ratingFilter) {
        return false;
      }
      const hasMedia = (review.images && review.images.length > 0) || Boolean(review.video);
      if (onlyMedia && !hasMedia) {
        return false;
      }
      if (q) {
        const { cleanComment } = parseReviewFitFeedback(review.comment, review.fitFeedback);
        const customerName = (
          review.customer?.profile?.fullName ||
          review.customer?.email ||
          ""
        ).toLowerCase();
        const garmentName = (review.garment?.name || "").toLowerCase();
        const commentText = (cleanComment || "").toLowerCase();
        if (
          !customerName.includes(q) &&
          !garmentName.includes(q) &&
          !commentText.includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [reviews, search, statusFilter, ratingFilter, onlyMedia]);

  // Reset page when filters change
  useEffect(() => {
    setPage(1);
  }, [search, statusFilter, ratingFilter, onlyMedia]);

  const hasActiveFilters =
    search.trim().length > 0 ||
    statusFilter !== "all" ||
    ratingFilter !== "all" ||
    onlyMedia;

  const resetFilters = () => {
    setSearch("");
    setStatusFilter("all");
    setRatingFilter("all");
    setOnlyMedia(false);
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-24 rounded-2xl border border-sand bg-white animate-pulse" />
          ))}
        </div>
        <div className="h-64 rounded-2xl border border-sand bg-white animate-pulse" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-center space-y-3">
        <AlertTriangle className="h-8 w-8 text-red-500 mx-auto" />
        <p className="text-sm font-medium text-red-700">{error}</p>
        <button
          type="button"
          onClick={fetchReviews}
          className="inline-flex items-center gap-2 rounded-xl bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 transition"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          Thử lại
        </button>
      </div>
    );
  }

  const paginatedReviews = filteredReviews.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const canHideReview =
    mode === "manager" || user?.role === "manager_owner" || user?.role === "admin";
  const activeLightboxItem = lightboxItems[lightboxIndex] ?? null;

  return (
    <div className="space-y-6">
      {/* Summary KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => {
            setStatusFilter("all");
            setOnlyMedia(false);
          }}
          className={`text-left rounded-2xl border p-4 transition-all bg-white shadow-xs hover:border-antique/60 ${
            statusFilter === "all" && !onlyMedia
              ? "border-lotus/40 ring-1 ring-lotus/15"
              : "border-sand"
          }`}
        >
          <div className="flex items-center justify-between text-xs font-medium text-stone-500">
            <span>Tổng đánh giá</span>
            <Star className="h-4 w-4 text-amber-500 fill-amber-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-ink">{stats.total}</span>
            {stats.total > 0 && (
              <span className="text-xs font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-full">
                {stats.avg} ★
              </span>
            )}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter(statusFilter === "unreplied" ? "all" : "unreplied")}
          className={`text-left rounded-2xl border p-4 transition-all bg-white shadow-xs hover:border-antique/60 ${
            statusFilter === "unreplied"
              ? "border-lotus ring-1 ring-lotus/20"
              : "border-sand"
          }`}
        >
          <div className="flex items-center justify-between text-xs font-medium text-stone-500">
            <span>Chờ phản hồi</span>
            <MessageSquare className="h-4 w-4 text-lotus" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-ink">{stats.unreplied}</span>
            <span className="text-xs text-stone-400">đánh giá công khai</span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter(statusFilter === "reported" ? "all" : "reported")}
          className={`text-left rounded-2xl border p-4 transition-all bg-white shadow-xs hover:border-antique/60 ${
            statusFilter === "reported"
              ? "border-red-400 ring-1 ring-red-200"
              : "border-sand"
          }`}
        >
          <div className="flex items-center justify-between text-xs font-medium text-stone-500">
            <span>Bị báo cáo</span>
            <Flag className="h-4 w-4 text-red-500" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className={`text-2xl font-bold ${stats.reported > 0 ? "text-red-600" : "text-ink"}`}>
              {stats.reported}
            </span>
            <span className="text-xs text-stone-400">cần xem xét</span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setOnlyMedia((prev) => !prev)}
          className={`text-left rounded-2xl border p-4 transition-all bg-white shadow-xs hover:border-antique/60 ${
            onlyMedia ? "border-jade ring-1 ring-jade/20" : "border-sand"
          }`}
        >
          <div className="flex items-center justify-between text-xs font-medium text-stone-500">
            <span>Có ảnh / video</span>
            <Camera className="h-4 w-4 text-jade" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-ink">{stats.withMedia}</span>
            <span className="text-xs text-stone-400">đánh giá thực tế</span>
          </div>
        </button>
      </div>

      {/* Search & Filter Bar */}
      <div className="rounded-2xl border border-sand bg-white p-4 shadow-xs space-y-3">
        <div className="flex flex-col md:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="h-4 w-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm theo tên khách hàng, tên trang phục, nội dung nhận xét..."
              className="w-full rounded-xl border border-sand bg-mist pl-10 pr-9 py-2 text-sm text-ink placeholder:text-stone-400 outline-none focus:border-lotus focus:bg-white transition"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch("")}
                aria-label="Xóa tìm kiếm"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-stone-400 hover:text-ink rounded-full"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Lọc theo số sao"
              value={ratingFilter}
              onChange={(e) =>
                setRatingFilter(e.target.value === "all" ? "all" : Number(e.target.value))
              }
              className="rounded-xl border border-sand bg-mist px-3 py-2 text-xs font-medium text-ink outline-none focus:border-lotus focus:bg-white"
            >
              <option value="all">Tất cả số sao</option>
              {[5, 4, 3, 2, 1].map((s) => (
                <option key={s} value={s}>
                  {s} sao
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => setOnlyMedia((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                onlyMedia
                  ? "border-jade bg-jade/10 text-jade"
                  : "border-sand bg-mist text-stone-600 hover:bg-parchment/60"
              }`}
            >
              <Camera className="h-3.5 w-3.5" />
              <span>Có ảnh / video</span>
            </button>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="inline-flex items-center gap-1 rounded-xl border border-sand px-3 py-2 text-xs font-medium text-stone-600 hover:bg-stone-100 transition"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Đặt lại</span>
              </button>
            )}
          </div>
        </div>

        {/* Status Filter Pills */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { key: "all", label: "Tất cả" },
                { key: "unreplied", label: "Chờ phản hồi" },
                { key: "reported", label: "Bị báo cáo" },
                { key: "public", label: "Công khai" },
                { key: "hidden", label: "Đã ẩn" },
              ] as { key: StatusFilter; label: string }[]
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setStatusFilter(tab.key)}
                className={`px-3 py-1.5 rounded-full text-xs font-semibold transition ${
                  statusFilter === tab.key
                    ? "bg-lotus text-white shadow-xs"
                    : "bg-parchment/70 text-stone-600 hover:bg-parchment hover:text-ink"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <span className="text-xs text-stone-500">
            Tìm thấy <strong className="text-ink">{filteredReviews.length}</strong> đánh giá
          </span>
        </div>
      </div>

      {/* Reviews List */}
      <div className="space-y-4">
        {paginatedReviews.map((review) => {
          const customerName =
            review.customer?.profile?.fullName ||
            review.customer?.email ||
            "Khách hàng";
          const customerInitial = customerName.charAt(0).toUpperCase();
          const { cleanComment, fitFeedback } = parseReviewFitFeedback(
            review.comment,
            review.fitFeedback,
          );
          const fitInfo = fitFeedback ? FIT_LABELS[fitFeedback] : null;
          const images = review.images || [];
          const hasMedia = images.length > 0 || Boolean(review.video);
          const garmentThumb = review.garment?.images?.[0]?.imageUrl;
          const isActionOpen = activeReviewId === review.id;

          return (
            <article
              key={review.id}
              data-testid={`staff-review-card-${review.id}`}
              className={`rounded-2xl border bg-white p-5 shadow-xs transition-all space-y-4 ${
                review.isReported && review.status === "public"
                  ? "border-red-200 hover:border-red-300"
                  : review.status === "hidden"
                    ? "border-stone-200 bg-stone-50/50"
                    : "border-sand hover:border-antique/70"
              }`}
            >
              {/* Card Header: Customer, Date, Product & Status Badges */}
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className="h-10 w-10 rounded-full bg-gradient-to-br from-lotus to-oxblood text-white font-bold flex items-center justify-center shrink-0 shadow-xs text-sm">
                    {customerInitial}
                  </div>
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-sm text-ink">{customerName}</span>
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${
                          review.status === "public"
                            ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                            : "bg-rose-50 text-rose-700 border-rose-200"
                        }`}
                      >
                        {review.status === "public" ? "Công khai" : "Đã ẩn"}
                      </span>
                      {review.isLocked && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-stone-800 text-white">
                          <Lock className="h-3 w-3" />
                          Đã khóa
                        </span>
                      )}
                      {review.isReported && review.status === "public" && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-red-50 text-red-700 border border-red-200">
                          <AlertTriangle className="h-3 w-3" />
                          Đã báo cáo
                        </span>
                      )}
                      {review.staffReply && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-jade/10 text-jade border border-jade/20">
                          Đã phản hồi
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-xs text-stone-500">
                      <span>{formatDateTime(review.createdAt)}</span>
                      {review.editCount > 0 && (
                        <>
                          <span>•</span>
                          <span className="italic text-stone-400">
                            Đã chỉnh sửa {review.editCount} lần
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                {/* Product Badge */}
                <div className="inline-flex items-center gap-2.5 self-start rounded-xl border border-sand bg-parchment/60 px-3 py-1.5 max-w-full sm:max-w-xs">
                  {garmentThumb ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={garmentThumb}
                      alt={review.garment?.name || "Trang phục"}
                      className="h-7 w-7 rounded-lg object-cover border border-sand shrink-0"
                    />
                  ) : (
                    <div className="h-7 w-7 rounded-lg bg-white border border-sand flex items-center justify-center shrink-0">
                      <Shirt className="h-3.5 w-3.5 text-bronze" />
                    </div>
                  )}
                  <span className="text-xs font-semibold text-ink truncate">
                    {review.garment?.name || review.garmentId}
                  </span>
                </div>
              </div>

              {/* Rating Stars & Fit Feedback */}
              <div className="flex flex-wrap items-center gap-3">
                <RatingStars value={review.rating} size="sm" showScore />
                {fitInfo && (
                  <div className="inline-flex items-center gap-1.5">
                    <span className="text-xs text-stone-500">Độ vừa vặn:</span>
                    <span
                      className={`text-xs font-semibold px-2.5 py-0.5 rounded-full border ${fitInfo.badgeClass}`}
                    >
                      {fitInfo.label}
                    </span>
                  </div>
                )}
              </div>

              {/* Comment Content */}
              {cleanComment ? (
                <p className="text-sm text-ink leading-relaxed whitespace-pre-wrap">
                  {cleanComment}
                </p>
              ) : (
                <p className="text-xs italic text-stone-400">
                  Khách hàng không để lại nhận xét chi tiết.
                </p>
              )}

              {/* Media Attachments (Images & Video) */}
              {hasMedia && (
                <div className="space-y-2 pt-1">
                  <div className="flex items-center gap-2 text-xs font-medium text-stone-500">
                    <Camera className="h-3.5 w-3.5 text-bronze" />
                    <span>
                      Tư liệu khách hàng gửi (
                      {[
                        images.length > 0 ? `${images.length} ảnh` : null,
                        review.video ? "1 video" : null,
                      ]
                        .filter(Boolean)
                        .join(" • ")}
                      )
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    {images.map((url, idx) => (
                      <button
                        key={`${review.id}-img-${idx}`}
                        type="button"
                        onClick={() => openLightbox(review, idx)}
                        aria-label={`Xem ảnh đánh giá ${idx + 1}`}
                        className="group relative h-20 w-20 sm:h-24 sm:w-24 rounded-xl overflow-hidden border border-sand bg-mist focus:outline-none focus:ring-2 focus:ring-lotus/40"
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={url}
                          alt={`Ảnh đánh giá ${idx + 1}`}
                          className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
                        />
                        <div className="absolute inset-0 bg-black/0 group-hover:bg-black/25 transition-colors flex items-center justify-center">
                          <ZoomIn className="h-5 w-5 text-white opacity-0 group-hover:opacity-100 transition-opacity drop-shadow" />
                        </div>
                      </button>
                    ))}

                    {review.video && (
                      <button
                        type="button"
                        onClick={() => openLightbox(review, images.length)}
                        aria-label="Xem video đánh giá"
                        className="group relative h-20 w-20 sm:h-24 sm:w-24 rounded-xl overflow-hidden border border-sand bg-stone-900 focus:outline-none focus:ring-2 focus:ring-lotus/40"
                      >
                        <video
                          src={review.video}
                          muted
                          playsInline
                          preload="metadata"
                          className="h-full w-full object-cover opacity-80 group-hover:opacity-100 transition-opacity"
                        />
                        <div className="absolute inset-0 flex items-center justify-center bg-black/25 group-hover:bg-black/35 transition-colors">
                          <div className="h-9 w-9 rounded-full bg-white/25 backdrop-blur-xs flex items-center justify-center text-white group-hover:scale-110 transition-transform">
                            <Play className="h-4 w-4 fill-white ml-0.5" />
                          </div>
                        </div>
                        <span className="absolute bottom-1.5 left-1.5 rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-semibold text-white tracking-wide">
                          VIDEO
                        </span>
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Staff Reply Callout */}
              {review.staffReply && (
                <div className="rounded-xl border border-sand bg-parchment/55 p-3.5 space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-lotus inline-flex items-center gap-1.5">
                      <MessageSquare className="h-3.5 w-3.5" />
                      Phản hồi từ xưởng
                      {review.repliedByUser?.profile?.fullName
                        ? ` (${review.repliedByUser.profile.fullName})`
                        : ""}
                    </span>
                    {review.staffReplyAt && (
                      <span className="text-[11px] text-stone-400">
                        {formatDateTime(review.staffReplyAt)}
                      </span>
                    )}
                  </div>
                  <p className="text-xs sm:text-sm text-stone-700 leading-relaxed whitespace-pre-wrap">
                    {review.staffReply}
                  </p>
                </div>
              )}

              {/* Reported Warning Callout */}
              {review.isReported && (
                <div className="rounded-xl border border-red-200 bg-red-50/80 p-3.5 flex gap-2.5 items-start">
                  <AlertTriangle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
                  <div className="flex-1 space-y-1 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-red-700">
                        {review.reportedByUser?.profile?.fullName
                          ? `Nhân viên ${review.reportedByUser.profile.fullName} đã báo cáo vi phạm`
                          : "Đánh giá bị gắn cờ / báo cáo vi phạm"}
                      </span>
                      {review.reportedAt && (
                        <span className="text-[11px] text-red-500">
                          {formatDateTime(review.reportedAt)}
                        </span>
                      )}
                    </div>
                    <p className="text-red-700 italic">{review.reportedReason}</p>
                  </div>
                </div>
              )}

              {/* Card Action Footer */}
              <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-sand/60">
                {!review.staffReply && (
                  <button
                    type="button"
                    onClick={() => openActionPanel(review.id, "reply")}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-semibold transition border ${
                      isActionOpen && actionType === "reply"
                        ? "bg-lotus text-white border-lotus"
                        : "bg-parchment/70 hover:bg-parchment text-ink border-sand"
                    }`}
                  >
                    <MessageSquare className="h-3.5 w-3.5" />
                    Phản hồi
                  </button>
                )}

                {!review.isReported && (
                  <button
                    type="button"
                    onClick={() => openActionPanel(review.id, "report")}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-semibold transition border ${
                      isActionOpen && actionType === "report"
                        ? "bg-amber-600 text-white border-amber-600"
                        : "bg-amber-50 hover:bg-amber-100 text-amber-800 border-amber-200"
                    }`}
                  >
                    <Flag className="h-3.5 w-3.5" />
                    Báo cáo
                  </button>
                )}

                {canHideReview && review.isReported && review.status === "public" && (
                  <button
                    type="button"
                    disabled={actionSubmitting}
                    onClick={() => handleDismissReport(review.id)}
                    className="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-semibold transition border bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border-emerald-200 disabled:opacity-60"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Gỡ báo cáo
                  </button>
                )}

                {canHideReview && review.status === "public" && (
                  <button
                    type="button"
                    onClick={() => openActionPanel(review.id, "hide")}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-semibold transition border ${
                      isActionOpen && actionType === "hide"
                        ? "bg-red-600 text-white border-red-600"
                        : "bg-red-50 hover:bg-red-100 text-red-700 border-red-200"
                    }`}
                  >
                    <EyeOff className="h-3.5 w-3.5" />
                    Ẩn đánh giá
                  </button>
                )}

                {canHideReview && review.status === "hidden" && (
                  <button
                    type="button"
                    disabled={actionSubmitting}
                    onClick={() => handleUnhide(review.id)}
                    className="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-semibold transition border bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border-emerald-200 disabled:opacity-60"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    Hiện lại đánh giá
                  </button>
                )}
              </div>

              {/* Inline Action Panel */}
              {isActionOpen && actionType === "reply" && (
                <div className="rounded-xl border border-sand bg-mist p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-ink">
                      Phản hồi đánh giá của {customerName}
                    </span>
                  </div>
                  <textarea
                    className="w-full rounded-xl border border-sand bg-white p-3 text-sm text-ink outline-none focus:border-lotus"
                    rows={3}
                    placeholder="Nhập nội dung phản hồi lịch sự, chuyên nghiệp..."
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    disabled={actionSubmitting}
                  />
                  {actionError && <p className="text-xs text-red-600">{actionError}</p>}
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={closeActionPanel}
                      disabled={actionSubmitting}
                      className="rounded-xl px-3.5 py-1.5 text-xs font-medium text-stone-600 hover:bg-stone-200/70 transition"
                    >
                      Hủy
                    </button>
                    <button
                      type="button"
                      onClick={() => handleReply(review.id)}
                      disabled={actionSubmitting}
                      className="rounded-xl bg-lotus px-4 py-1.5 text-xs font-semibold text-white hover:bg-oxblood transition disabled:opacity-60"
                    >
                      {actionSubmitting ? "Đang gửi..." : "Gửi phản hồi"}
                    </button>
                  </div>
                </div>
              )}

              {isActionOpen && actionType === "report" && (
                <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-4 space-y-3">
                  <span className="block text-xs font-semibold text-amber-900">
                    Báo cáo đánh giá vi phạm lên quản lý
                  </span>
                  <textarea
                    className="w-full rounded-xl border border-amber-200 bg-white p-3 text-sm text-ink outline-none focus:border-amber-500"
                    rows={3}
                    placeholder="Nhập lý do báo cáo (spam, ngôn từ không phù hợp, hình ảnh sai lệch...)..."
                    value={reportReason}
                    onChange={(e) => setReportReason(e.target.value)}
                    disabled={actionSubmitting}
                  />
                  {actionError && <p className="text-xs text-red-600">{actionError}</p>}
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={closeActionPanel}
                      disabled={actionSubmitting}
                      className="rounded-xl px-3.5 py-1.5 text-xs font-medium text-stone-600 hover:bg-amber-100 transition"
                    >
                      Hủy
                    </button>
                    <button
                      type="button"
                      onClick={() => handleReport(review.id)}
                      disabled={actionSubmitting}
                      className="rounded-xl bg-amber-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-amber-700 transition disabled:opacity-60"
                    >
                      {actionSubmitting ? "Đang gửi..." : "Xác nhận báo cáo"}
                    </button>
                  </div>
                </div>
              )}

              {isActionOpen && actionType === "hide" && (
                <div className="rounded-xl border border-red-200 bg-red-50/70 p-4 space-y-3">
                  <p className="text-xs font-semibold text-red-800">
                    Lý do ẩn đánh giá (Sẽ gửi thông báo cho khách hàng):
                  </p>
                  <textarea
                    className="w-full rounded-xl border border-red-200 bg-white p-3 text-sm text-ink outline-none focus:border-red-500"
                    rows={3}
                    placeholder="Lý do ẩn..."
                    value={hideReason}
                    onChange={(e) => setHideReason(e.target.value)}
                    disabled={actionSubmitting}
                  />
                  {actionError && <p className="text-xs text-red-600">{actionError}</p>}
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={closeActionPanel}
                      disabled={actionSubmitting}
                      className="rounded-xl px-3.5 py-1.5 text-xs font-medium text-red-700 hover:bg-red-100 transition"
                    >
                      Hủy
                    </button>
                    <button
                      type="button"
                      onClick={() => handleHide(review.id)}
                      disabled={actionSubmitting}
                      className="rounded-xl bg-red-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-red-700 transition disabled:opacity-60"
                    >
                      {actionSubmitting ? "Đang xử lý..." : "Xác nhận ẩn"}
                    </button>
                  </div>
                </div>
              )}
            </article>
          );
        })}

        {filteredReviews.length === 0 && (
          <div className="rounded-2xl border border-sand bg-white px-6 py-12 text-center space-y-2">
            <MessageSquare className="h-8 w-8 text-stone-300 mx-auto" />
            <p className="text-sm font-medium text-stone-600">
              {hasActiveFilters
                ? "Không tìm thấy đánh giá nào phù hợp với bộ lọc hiện tại."
                : "Chưa có đánh giá nào từ khách hàng."}
            </p>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-lotus hover:underline mt-1"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Xóa bộ lọc
              </button>
            )}
          </div>
        )}
      </div>

      {/* Pagination */}
      {filteredReviews.length > 0 && (
        <div className="rounded-2xl border border-sand bg-white overflow-hidden shadow-xs">
          <Pagination
            currentPage={page}
            totalItems={filteredReviews.length}
            pageSize={PAGE_SIZE}
            onPageChange={setPage}
            itemLabel="đánh giá"
          />
        </div>
      )}

      {/* Media Lightbox Modal */}
      {activeLightboxItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 backdrop-blur-xs"
          onClick={() => setLightboxItems([])}
          role="dialog"
          aria-modal="true"
          aria-label="Xem trước ảnh và video đánh giá"
        >
          <div
            className="relative max-w-4xl w-full flex flex-col items-center justify-center"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setLightboxItems([])}
              aria-label="Đóng xem trước"
              className="absolute -top-11 right-0 p-2 rounded-full bg-white/15 text-white hover:bg-white/25 transition"
            >
              <X className="h-5 w-5" />
            </button>

            <div className="relative flex items-center justify-center w-full">
              {lightboxItems.length > 1 && (
                <button
                  type="button"
                  onClick={() =>
                    setLightboxIndex(
                      (prev) => (prev - 1 + lightboxItems.length) % lightboxItems.length,
                    )
                  }
                  aria-label="Tư liệu trước"
                  className="absolute left-2 z-10 p-2 rounded-full bg-black/50 text-white hover:bg-black/75 transition"
                >
                  <ChevronLeft className="h-5 w-5" />
                </button>
              )}

              {activeLightboxItem.type === "video" ? (
                <video
                  key={activeLightboxItem.url}
                  src={activeLightboxItem.url}
                  controls
                  autoPlay
                  className="max-h-[80vh] max-w-full rounded-2xl bg-black shadow-2xl"
                />
              ) : (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={activeLightboxItem.url}
                  alt={`Xem trước tư liệu ${lightboxIndex + 1}`}
                  className="max-h-[80vh] max-w-full rounded-2xl object-contain bg-stone-950 shadow-2xl"
                />
              )}

              {lightboxItems.length > 1 && (
                <button
                  type="button"
                  onClick={() =>
                    setLightboxIndex((prev) => (prev + 1) % lightboxItems.length)
                  }
                  aria-label="Tư liệu tiếp theo"
                  className="absolute right-2 z-10 p-2 rounded-full bg-black/50 text-white hover:bg-black/75 transition"
                >
                  <ChevronRight className="h-5 w-5" />
                </button>
              )}
            </div>

            {lightboxItems.length > 1 && (
              <div className="mt-3 rounded-full bg-white/15 px-3 py-1 text-xs font-medium text-white">
                {lightboxIndex + 1} / {lightboxItems.length}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
