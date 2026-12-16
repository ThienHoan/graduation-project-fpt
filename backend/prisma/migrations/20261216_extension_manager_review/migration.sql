-- ============================================================================
-- Gia hạn đụng lịch đơn đặt trước → Quản lý duyệt (đơn đặt trước luôn ưu tiên).
--
-- awaiting_review: ngày gia hạn trùng đơn đã đặt trước / hết tồn kho size →
--                  KHÔNG giữ lịch, KHÔNG thu tiền; chờ Quản lý kiểm tra kho.
-- rejected:        Quản lý từ chối, ngày trả giữ nguyên.
-- Duyệt: hệ thống kiểm tra lại kho; còn đụng đơn đặt trước thì không cho duyệt.
-- Duyệt thành công → 'pending' (giữ lịch + link PayOS) như luồng thường.
-- Thuần additive, chạy lại an toàn.
-- ============================================================================

ALTER TABLE "booking_extensions" ADD COLUMN IF NOT EXISTS "review_reason" TEXT;
ALTER TABLE "booking_extensions" ADD COLUMN IF NOT EXISTS "reviewed_by" UUID;
ALTER TABLE "booking_extensions" ADD COLUMN IF NOT EXISTS "reviewed_at" TIMESTAMPTZ(6);
ALTER TABLE "booking_extensions" ADD COLUMN IF NOT EXISTS "review_note" TEXT;

ALTER TABLE "booking_extensions" DROP CONSTRAINT IF EXISTS "booking_extensions_status_check";
ALTER TABLE "booking_extensions"
  ADD CONSTRAINT "booking_extensions_status_check"
  CHECK ("status" IN ('pending', 'applied', 'expired', 'cancelled', 'failed', 'awaiting_review', 'rejected'));

-- Mỗi đơn chỉ có tối đa 1 yêu cầu gia hạn đang mở (chờ duyệt hoặc đang giữ lịch).
DROP INDEX IF EXISTS "booking_extensions_one_pending_per_booking";
CREATE UNIQUE INDEX IF NOT EXISTS "booking_extensions_one_open_per_booking"
  ON "booking_extensions" ("booking_id")
  WHERE "status" IN ('pending', 'awaiting_review');
