-- ============================================================================
-- Biên bản nhận kiện hàng trả (Lớp 2.5) — bảo vệ quyền lợi khách giao tận nơi.
-- Nhân viên chụp kiện hàng CHƯA MỞ ngay khi nhận từ đơn vị vận chuyển và ghi
-- tình trạng kiện. Nằm giữa ảnh khách gửi (Lớp 2) và ảnh kiểm tra tại shop
-- (Lớp 3) để phân định lỗi khách / vận chuyển / shop.
-- Thuần additive, chạy lại an toàn (IF NOT EXISTS).
-- ============================================================================

ALTER TABLE "delivery_records" ADD COLUMN IF NOT EXISTS "package_condition" TEXT;
ALTER TABLE "delivery_records" ADD COLUMN IF NOT EXISTS "package_images" JSONB;
ALTER TABLE "delivery_records" ADD COLUMN IF NOT EXISTS "package_checked_by" UUID;
ALTER TABLE "delivery_records" ADD COLUMN IF NOT EXISTS "package_checked_at" TIMESTAMPTZ(6);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'delivery_records_package_condition_check'
  ) THEN
    ALTER TABLE "delivery_records"
      ADD CONSTRAINT "delivery_records_package_condition_check"
      CHECK ("package_condition" IS NULL OR "package_condition" IN ('intact', 'damaged', 'tampered', 'in_person'));
  END IF;
END $$;
