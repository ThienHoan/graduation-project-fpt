-- ============================================================================
-- Khiếu nại giao tận nơi, tranh chấp kiểm tra & bằng chứng ảnh gửi trả (Lớp 2).
-- Bảng/cột thuần additive, an toàn khi chạy lại (IF NOT EXISTS).
-- ============================================================================

-- 1) Bổ sung bằng chứng ảnh khách gửi trả trên delivery_records
ALTER TABLE "delivery_records" ADD COLUMN IF NOT EXISTS "return_images" JSONB;
ALTER TABLE "delivery_records" ADD COLUMN IF NOT EXISTS "customer_submitted_at" TIMESTAMPTZ(6);
ALTER TABLE "delivery_records" ADD COLUMN IF NOT EXISTS "carrier_name" TEXT;
ALTER TABLE "delivery_records" ADD COLUMN IF NOT EXISTS "tracking_code" TEXT;

-- 2) Bảng quản lý khiếu nại & tranh chấp kiểm tra
CREATE TABLE IF NOT EXISTS "booking_complaints" (
  "id"                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "booking_id"            UUID NOT NULL REFERENCES "bookings"("id") ON DELETE CASCADE,
  "customer_id"           UUID NOT NULL REFERENCES "user_accounts"("id") ON DELETE CASCADE,
  "inspection_session_id" UUID REFERENCES "inspection_sessions"("id") ON DELETE SET NULL,
  "category"              TEXT NOT NULL CHECK ("category" IN (
                            'delivery_mismatch',
                            'delivery_damage',
                            'not_liked',
                            'penalty_dispute',
                            'refund_issue',
                            'other'
                          )),
  "fault_party"           TEXT NOT NULL DEFAULT 'pending' CHECK ("fault_party" IN ('shop', 'customer', 'carrier', 'pending')),
  "resolution_option"     TEXT NOT NULL DEFAULT 'none' CHECK ("resolution_option" IN ('exchange', 'return_refund', 'penalty_review', 'none')),
  "status"                TEXT NOT NULL DEFAULT 'open' CHECK ("status" IN ('open', 'awaiting_return', 'under_review', 'resolved', 'rejected')),
  "description"           TEXT NOT NULL,
  "evidence_images"       JSONB,
  "deadline_at"           TIMESTAMPTZ(6),
  "resolved_by"           UUID REFERENCES "user_accounts"("id") ON DELETE SET NULL,
  "resolved_note"         TEXT,
  "resolved_at"           TIMESTAMPTZ(6),
  "created_at"            TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  "updated_at"            TIMESTAMPTZ(6) NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "booking_complaints_booking_id_status_idx" ON "booking_complaints"("booking_id", "status");
CREATE INDEX IF NOT EXISTS "booking_complaints_status_created_at_idx" ON "booking_complaints"("status", "created_at");
CREATE INDEX IF NOT EXISTS "booking_complaints_customer_id_created_at_idx" ON "booking_complaints"("customer_id", "created_at");
