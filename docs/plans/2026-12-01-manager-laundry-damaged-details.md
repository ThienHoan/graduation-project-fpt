# Manager Laundry & Damaged/Maintenance Details Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Bổ sung đầy đủ thông tin vận hành, ngữ cảnh kiểm tra/đơn hàng, hình ảnh, cảnh báo lịch thuê tiếp theo và các thao tác xử lý còn thiếu cho 2 màn hình **Giặt sấy** (`LaundryTab`) và **Hư hỏng & Bảo trì** (`DamagedTab`) thuộc role Manager.

**Architecture:**
- **Backend Enrichment (`inspections` + `accessories`)**:
  - Mở rộng `InspectionsService.findAllLaundry()` và `findAllMaintenance()` để batch-fetch (tránh N+1) thông tin sản phẩm (size, ảnh đại diện, danh mục, `purchaseCost`), đơn thuê & khách hàng (`bookingCode`, tên/SĐT, ngày thuê), phiên kiểm tra gần nhất (`sessionId`, `inspectorName`, `completedAt`, `findings`, `photos`), và lịch thuê kế tiếp sắp tới (`nextBooking`).
  - Gộp cả các `GarmentAsset` đang ở trạng thái `laundry` / `maintenance` chưa có ticket/job mở (khi Manager đổi trạng thái thủ công ở tab Kho), và thêm endpoint `GET /inspections/damaged-assets` cho tài sản trang phục trạng thái `damaged` & `lost`.
  - Mở rộng `completeMaintenance` để hỗ trợ chuyển trạng thái `open -> in_progress` ("Bắt đầu sửa"), bổ sung endpoint chuyển đồ đang giặt bị phát hiện hỏng (`PATCH /inspections/laundry/:ticketId/report-damage`) và chuyển tài sản `damaged` sang bảo trì (`POST /inspections/assets/:assetId/send-to-maintenance`).
  - Mở rộng `AccessoriesService.findProcessingAssets()` với `category`, `material`, `imageUrl`, `bookingCode`, `customerName`, `customerPhone`, `conditionImages`, `penaltyAmount`, `inspectedAt`, `inspectorName`, và `nextBooking`.
- **Frontend Modular Components (`frontend/src/components/dashboard/manager/`)**:
  - Tách `LaundryTab` và `DamagedTab` khỏi `frontend/src/app/dashboard/manager/page.tsx` (hiện >8000 dòng) thành `laundry-tab.tsx`, `damaged-tab.tsx` và `processing-detail-drawer.tsx`.
  - Bổ sung summary bar, thanh tìm kiếm + bộ lọc trạng thái/loại/gấp giao, card giàu thông tin (ảnh, mã + size, đơn/khách, lỗi & mức độ, nguyên giá, thời gian chờ, cảnh báo đơn sắp tới), Drawer xem chi tiết (ảnh kiểm tra + lightbox, danh sách lỗi, lịch sử), modal thao tác có nhập ghi chú, và nút mở nhanh `InspectionDetailModal`.

**Tech Stack:** NestJS, Prisma ORM, Vitest, Next.js 15, React, Tailwind CSS, Testing Library.

---

### Task 1: Backend — Enrich Laundry, Maintenance & Damaged Assets in `InspectionsService`
**Files:**
- Modify: `backend/src/modules/inspections/inspections.service.ts`
- Modify: `backend/src/modules/inspections/inspections.controller.ts`
- Modify: `backend/src/modules/inspections/dto/laundry.dto.ts`
- Create: `backend/src/modules/inspections/inspections-processing.spec.ts`

1. Viết unit tests trong `inspections-processing.spec.ts` cho:
   - `findAllLaundry()`: trả về `sizeLabel`, `imageUrl`, `bookingCode`, `customerName`, `inspectorName`, `nextBooking`, và bao gồm cả `GarmentAsset` trạng thái `laundry` chưa có `LaundryTicket`.
   - `findAllMaintenance()`: trả về `sizeLabel`, `imageUrl`, `purchaseCost`, `bookingCode`, `customerName`, `findings`, `photos`, `nextBooking`, và bao gồm `GarmentAsset` trạng thái `maintenance` chưa có `MaintenanceJob`.
   - `findDamagedAssets()`: trả về các `GarmentAsset` ở trạng thái `damaged` và `lost` kèm ngữ cảnh kiểm tra & `nextBooking`.
   - `completeMaintenance()`: hỗ trợ `in_progress` khi job đang `open` (giữ asset ở `maintenance`).
   - `reportLaundryDamage()`: đóng `LaundryTicket` đang mở và chuyển asset sang `maintenance` (tạo `MaintenanceJob`) hoặc `damaged`.
   - `sendAssetToMaintenance()`: chuyển asset `damaged` sang `maintenance` và tạo `MaintenanceJob` mới.
2. Triển khai các hàm trên trong `InspectionsService` và khai báo route trong `InspectionsController`.
3. Chạy `vitest` kiểm tra pass.

### Task 2: Backend — Enrich `AccessoriesService.findProcessingAssets`
**Files:**
- Modify: `backend/src/modules/accessories/accessories.service.ts`
- Modify: `backend/src/modules/accessories/accessories.service.spec.ts`

1. Thêm test cho `findProcessingAssets()` trong `accessories.service.spec.ts` xác nhận trả về `imageUrl`, `category`, `material`, `bookingCode`, `customerName`, `conditionImages`, `penaltyAmount`, `inspectorName`, `nextBooking`.
2. Cập nhật `findProcessingAssets()` batch-fetch inspector và next upcoming booking từ `booking_accessory_items`.
3. Chạy `vitest` kiểm tra pass.

### Task 3: Frontend API Types & Functions
**Files:**
- Modify: `frontend/src/lib/api.ts`

1. Mở rộng `LaundryTicketResponse`, `MaintenanceJobResponse`, `AccessoryProcessingItem` với các trường chi tiết mới (tất cả trường mới optional/nullable an toàn).
2. Thêm `DamagedGarmentAssetItem`, `getDamagedGarmentAssets()`, `startMaintenanceJob()`, `reportLaundryDamage()`, `sendDamagedAssetToMaintenance()`.

### Task 4: Frontend Components (`LaundryTab`, `DamagedTab`, `ProcessingDetailDrawer`) + Manager Integration
**Files:**
- Create: `frontend/src/components/dashboard/manager/processing-detail-drawer.tsx`
- Create: `frontend/src/components/dashboard/manager/laundry-tab.tsx`
- Create: `frontend/src/components/dashboard/manager/damaged-tab.tsx`
- Modify: `frontend/src/app/dashboard/manager/page.tsx`
- Create: `frontend/src/components/dashboard/manager/laundry-damaged-tabs.test.tsx`

1. Tạo `ProcessingDetailDrawer`: hiển thị ảnh sản phẩm, ảnh hiện trường kiểm tra (bấm phóng to lightbox), danh sách lỗi + mức độ + tiền phạt, nguyên giá `purchaseCost`, thông tin đơn thuê & khách hàng, cảnh báo `nextBooking`, thời gian chờ, và nút mở `InspectionDetailModal` / trang chi tiết đơn.
2. Tạo `LaundryTab`:
   - Summary chips (Tổng chờ giặt, Trang phục, Phụ kiện, Gấp sắp có đơn).
   - Bộ lọc tìm kiếm (mã TS, tên đồ, mã đơn, khách) + lọc loại + lọc ưu tiên.
   - Card hiển thị ảnh thumbnail, mã + size, danh mục, trạng thái, ghi chú gốc (nếu có), mã đơn + khách hàng, người kiểm tra, thời gian đã chờ, badge cảnh báo `nextBooking`.
   - Thao tác: Xem chi tiết (Drawer), Xem biên bản (`InspectionDetailModal`), Hoàn tất giặt (có modal nhập ghi chú tùy chọn; gọi `completeLaundryTicket` nếu có ticket hoặc `markAssetReady` nếu asset trực tiếp), Báo phát hiện hỏng/cần sửa (chuyển sang bảo trì/hỏng).
3. Tạo `DamagedTab`:
   - Summary chips (Tổng tài sản, Chờ/Đang bảo trì, Hư hỏng nặng, Thất lạc, Sắp có đơn bị ảnh hưởng).
   - Bộ lọc tìm kiếm + lọc loại (Trang phục / Phụ kiện) + lọc trạng thái (`open`, `in_progress`, `damaged`, `lost`).
   - Card hiển thị ảnh, mã + size, nguyên giá `purchaseCost`, tóm tắt lỗi & mức độ (`severity`), số tiền phạt đã ghi nhận, mã đơn + khách, số ngày tồn đọng, cảnh báo `nextBooking`.
   - Thao tác đầy đủ:
     - Maintenance job `open`: **Bắt đầu sửa** (`in_progress`), **Hoàn tất** (kèm ghi chú), **Không sửa được** (kèm lý do).
     - Maintenance job `in_progress`: **Hoàn tất**, **Không sửa được**.
     - `GarmentAsset` `damaged` chưa có job: **Chuyển bảo trì** (`sendDamagedAssetToMaintenance`), **Ngừng sử dụng** (`retired`), **Xem chi tiết / Biên bản**.
     - `GarmentAsset` `lost`: hiển thị nguyên giá đền bù + đơn/khách + xem chi tiết.
     - Phụ kiện (`accDamaged`): hiển thị ảnh, ghi chú, tiền phạt/đền bù, ảnh kiểm tra; nút **Hoàn tất**, **Chuyển bảo trì**, **Ngừng sử dụng** (`retired`).
4. Kết nối `LaundryTab` & `DamagedTab` vào `frontend/src/app/dashboard/manager/page.tsx`, xóa code inline cũ và bổ sung state `damagedGarmentAssets` + realtime invalidation.
5. Viết test trong `laundry-damaged-tabs.test.tsx`.

### Task 5: Verification
1. Chạy backend unit tests (`inspections` + `accessories` + `assets`).
2. Chạy frontend tests (`laundry-damaged-tabs.test.tsx`).
3. Chạy `tsc --noEmit` cho cả `backend` và `frontend`.
