import { Body, Controller, Get, Param, ParseIntPipe, ParseUUIDPipe, Patch, Post, Query, Res, UseGuards } from "@nestjs/common";
import { ok } from "../../common/api-response";
import { CurrentUser } from "../auth/decorators/current-user.decorator";
import { Roles } from "../auth/decorators/roles.decorator";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard";
import { RolesGuard } from "../auth/guards/roles.guard";
import type { AuthenticatedUser } from "../auth/auth-user";
import { BookingAutomationService } from "./booking-automation.service";
import { BookingExtensionsService } from "./booking-extensions.service";
import { BookingsService } from "./bookings.service";
import { AssignAssetDto } from "./dto/assign-asset.dto";
import { CustomerExtensionHistoryQueryDto } from "./customer-care/customer-care.dto";
import { AssignAccessoryAssetDto } from "./dto/assign-accessory-asset.dto";
import { CheckAccessoryAvailabilityDto } from "./dto/check-accessory-availability.dto";
import { InspectBookingAccessoryDto } from "./dto/inspect-booking-accessory.dto";
import { CheckAvailabilityDto } from "./dto/check-availability.dto";
import { ConfirmHandoverDto } from "./dto/confirm-handover.dto";
import { DispatchDeliveryDto } from "./dto/dispatch-delivery.dto";
import { SizeAvailabilityCalendarDto } from "./dto/size-availability-calendar.dto";
import { CreateBookingDto } from "./dto/create-booking.dto";
import { MarkPaidDto } from "./dto/mark-paid.dto";
import { ManagerCancelDto } from "./dto/manager-cancel.dto";
import { MarkDeliveryDto } from "./dto/mark-delivery.dto";
import { RecoverHandoverDto } from "./dto/recover-handover.dto";
import { SubmitReturnDto } from "./dto/submit-return.dto";
import { UpdateBookingStatusDto } from "./dto/update-booking-status.dto";
import { BookingIncidentsService } from "./booking-incidents.service";
import { BookingChangeRequestsService } from "./booking-change-requests.service";
import { BookingComplaintsService } from "./booking-complaints.service";
import { CreateChangeRequestDto } from "./dto/change-request.dto";
import { CreateComplaintDto, ResolveComplaintDto } from "./dto/complaint.dto";
import { ManagerIncidentActionDto } from "./dto/manager-incident-action.dto";
import { ExtensionReviewDto } from "./dto/extension-review.dto";

interface RawResponse {
  setHeader(name: string, value: string): void;
  send(body: Buffer): void;
}

@Controller("bookings")
export class BookingsController {
  constructor(
    private readonly bookingsService: BookingsService,
    private readonly automation: BookingAutomationService,
    private readonly extensions: BookingExtensionsService,
    private readonly incidents: BookingIncidentsService,
    private readonly changeRequests: BookingChangeRequestsService,
    private readonly complaints: BookingComplaintsService,
  ) {}

  @Post("check-availability")
  checkAvailability(@Body() body: CheckAvailabilityDto) {
    return this.bookingsService.checkAvailability(body);
  }

  @Post("check-accessory-availability")
  checkAccessoryAvailability(@Body() body: CheckAccessoryAvailabilityDto) {
    return this.bookingsService.checkAccessoryAvailability(body);
  }

  @Post("availability-calendar")
  getSizeAvailabilityCalendar(@Body() body: SizeAvailabilityCalendarDto) {
    return this.bookingsService.getSizeAvailabilityCalendar(body);
  }

  @Post()
  @UseGuards(JwtAuthGuard)
  create(@CurrentUser() user: AuthenticatedUser, @Body() body: CreateBookingDto) {
    return this.bookingsService.create(user.id, body);
  }

  @Get("me")
  @UseGuards(JwtAuthGuard)
  findMine(@CurrentUser() user: AuthenticatedUser) {
    return this.bookingsService.findMine(user.id);
  }

  /**
   * Tab "Sự cố" của khách: các đơn đang có sự cố + số đếm cho badge sidebar.
   * Đặt TRƯỚC `:id` để không bị route tham số nuốt.
   */
  @Get("me/incidents")
  @UseGuards(JwtAuthGuard)
  findMyIncidents(@CurrentUser() user: AuthenticatedUser) {
    return this.changeRequests.listMyIncidents(user);
  }

  /** Khách xem toàn bộ lịch sử gia hạn các đơn thuê của mình. */
  @Get("my-extensions")
  @UseGuards(JwtAuthGuard)
  findMyExtensions(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: CustomerExtensionHistoryQueryDto,
  ) {
    return this.extensions.listAllForCustomer(user.id, query);
  }

  @Get(":id")
  @UseGuards(JwtAuthGuard)
  findOne(@CurrentUser() user: AuthenticatedUser, @Param("id", ParseUUIDPipe) id: string) {
    return this.bookingsService.findOne(user.id, id);
  }

  @Get(":id/export-handover-slip")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles("staff", "manager_owner", "admin", "customer")
  async exportHandoverSlip(
    @Param("id", ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Res() res: RawResponse,
  ) {
    const result = await this.bookingsService.exportHandoverSlip(id, user);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${result.filename}"`,
    );
    return res.send(result.buffer);
  }

  @Get(":id/delivery-track")
  @UseGuards(JwtAuthGuard)
  getDeliveryTrack(@CurrentUser() user: AuthenticatedUser, @Param("id", ParseUUIDPipe) id: string) {
    return this.bookingsService.getDeliveryTrack(user.id, id, user.role);
  }

  @Patch(":id/cancel")
  @UseGuards(JwtAuthGuard)
  cancel(@CurrentUser() user: AuthenticatedUser, @Param("id", ParseUUIDPipe) id: string) {
    return this.bookingsService.cancel(user.id, id);
  }

  /** Khách xem báo giá gia hạn N ngày (không giữ lịch). Tạo yêu cầu + thanh toán: POST /payments/extension-link. */
  @Get(":id/extension-quote")
  @UseGuards(JwtAuthGuard)
  quoteExtension(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Query("days", ParseIntPipe) days: number,
  ) {
    return this.extensions.quote(user.id, id, days);
  }

  @Get(":id/extensions")
  @UseGuards(JwtAuthGuard)
  listExtensions(@CurrentUser() user: AuthenticatedUser, @Param("id", ParseUUIDPipe) id: string) {
    return this.extensions.listForCustomer(user.id, id);
  }

  @Patch(":id/extensions/cancel")
  @UseGuards(JwtAuthGuard)
  cancelPendingExtension(@CurrentUser() user: AuthenticatedUser, @Param("id", ParseUUIDPipe) id: string) {
    return this.extensions.cancelPending(user.id, id);
  }

  @Get("staff/overview")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles("staff", "manager_owner", "admin")
  getStaffOverview(
    @Query("schedulePeriod") schedulePeriod?: string,
    @Query("scheduleFrom") scheduleFrom?: string,
    @Query("scheduleTo") scheduleTo?: string,
  ) {
    return this.bookingsService.getStaffOverview({ schedulePeriod, scheduleFrom, scheduleTo });
  }

  @Get("staff/pending")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles("staff", "manager_owner", "admin")
  findAllPending() { return this.bookingsService.findAllPending(); }

  @Get("staff/all")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles("staff", "manager_owner", "admin")
  findAllForStaff(
    @Query("search") search?: string,
    @Query("status") status?: string,
    @Query("cursor") cursor?: string,
    @Query("limit") limit?: string,
  ) {
    return this.bookingsService.findAllForStaff(search, status, cursor, limit ? Number(limit) : 200);
  }

  @Get("staff/returns")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles("staff", "manager_owner", "admin")
  findReturnQueue(@Query("search") search?: string) { return this.bookingsService.findReturnQueue(search); }

  @Get("staff/completed-refunds")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles("staff", "manager_owner", "admin")
  findCompletedWithPendingRefunds() { return this.bookingsService.findCompletedWithPendingRefunds(); }

  @Get("staff/delivery-map")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles("staff", "manager_owner", "admin")
  getDeliveryMap() { return this.bookingsService.getDeliveryMap(); }

  @Patch(":id/status")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles("staff", "manager_owner", "admin")
  advanceStatus(@CurrentUser() user: AuthenticatedUser, @Param("id", ParseUUIDPipe) id: string, @Body() dto: UpdateBookingStatusDto) {
    return this.bookingsService.advanceStatus(id, dto, user.id);
  }

  @Patch(":bookingId/items/:itemId/assign-asset")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles("manager_owner", "admin")
  assignAsset(@CurrentUser() user: AuthenticatedUser, @Param("bookingId", ParseUUIDPipe) bookingId: string, @Param("itemId", ParseUUIDPipe) itemId: string, @Body() dto: AssignAssetDto) {
    return this.bookingsService.assignAsset(bookingId, itemId, dto, user.id);
  }

  /** Hệ thống tự chọn và gán áo/phụ kiện thật còn thiếu cho đơn này. */
  @Post(":id/auto-assign")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles("manager_owner", "admin")
  autoAssignAssets(@Param("id", ParseUUIDPipe) id: string) {
    return this.bookingsService.autoAssignAssets(id);
  }

  /**
   * Gán tài sản phụ kiện cụ thể cho 1 dòng phụ kiện trong booking.
   * PATCH /bookings/:bookingId/accessories/:accessoryItemId/assign-asset
   */
  @Patch(":bookingId/accessories/:accessoryItemId/assign-asset")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles("manager_owner", "admin")
  assignAccessoryAsset(@CurrentUser() user: AuthenticatedUser, @Param("bookingId", ParseUUIDPipe) bookingId: string, @Param("accessoryItemId", ParseUUIDPipe) accessoryItemId: string, @Body() dto: AssignAccessoryAssetDto) {
    return this.bookingsService.assignAccessoryAsset(bookingId, accessoryItemId, dto, user.id);
  }

  /**
   * Ghi nhận kiểm tra 1 dòng phụ kiện khi khách trả đồ.
   * PATCH /bookings/:bookingId/accessories/:accessoryItemId/inspect
   */
  @Patch(":bookingId/accessories/:accessoryItemId/inspect")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles("staff", "manager_owner", "admin")
  inspectBookingAccessory(@CurrentUser() user: AuthenticatedUser, @Param("bookingId", ParseUUIDPipe) bookingId: string, @Param("accessoryItemId", ParseUUIDPipe) accessoryItemId: string, @Body() dto: InspectBookingAccessoryDto) {
    return this.bookingsService.inspectBookingAccessory(bookingId, accessoryItemId, dto, user.id);
  }

  /**
   * Xác nhận handover - lưu tình trạng sản phẩm tại thời điểm bàn giao.
   * POST /bookings/:id/confirm-handover
   */
  @Post(":id/confirm-handover")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles("customer", "staff", "manager_owner", "admin")
  confirmHandover(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: ConfirmHandoverDto,
  ) {
    return this.bookingsService.confirmHandover(id, dto, user);
  }

  @Post(":id/recover-handover")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles("manager_owner", "admin")
  recoverHandover(@CurrentUser() user: AuthenticatedUser, @Param("id", ParseUUIDPipe) id: string, @Body() dto: RecoverHandoverDto) {
    return this.bookingsService.recoverHandover(id, dto, user);
  }

  @Patch(":id/mark-paid")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles("staff", "manager_owner", "admin")
  markPaid(@CurrentUser() user: AuthenticatedUser, @Param("id", ParseUUIDPipe) id: string, @Body() dto: MarkPaidDto) {
    return this.bookingsService.markPaid(id, dto, user.id);
  }

  @Patch(":id/mark-delivered")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles("staff", "manager_owner", "admin")
  markDelivered(@CurrentUser() user: AuthenticatedUser, @Param("id", ParseUUIDPipe) id: string, @Body() dto: DispatchDeliveryDto) {
    return this.bookingsService.markDelivered(id, dto, user.id);
  }

  @Patch(":id/mark-returned")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles("staff", "manager_owner", "admin")
  markReturned(@CurrentUser() user: AuthenticatedUser, @Param("id", ParseUUIDPipe) id: string, @Body() dto: MarkDeliveryDto) {
    return this.bookingsService.markReturned(id, dto, user.id);
  }

  /** Nhân viên xác nhận đã thu hồi mẫu cũ của yêu cầu đổi mẫu (không đổi trạng thái đơn). */
  @Patch(":id/confirm-exchange-return")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles("staff", "manager_owner", "admin")
  confirmExchangeReturn(@CurrentUser() user: AuthenticatedUser, @Param("id", ParseUUIDPipe) id: string, @Body() dto: MarkDeliveryDto) {
    return this.bookingsService.confirmExchangeReturn(id, dto, user.id);
  }

  /** Khách gửi ảnh bằng chứng tình trạng đồ + gói hàng trước khi hoàn trả qua vận chuyển. */
  @Post(":id/submit-return")
  @UseGuards(JwtAuthGuard)
  submitReturnEvidence(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: SubmitReturnDto,
  ) {
    return this.bookingsService.submitReturnEvidence(id, dto, user);
  }

  /** Hàng đợi gia hạn trùng đơn đặt trước, kèm tình trạng kho hiện tại (đặt TRƯỚC `staff/:id`). */
  @Get("staff/extension-reviews")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles("manager_owner", "admin")
  listExtensionReviews(@Query("status") status?: string) {
    return this.extensions.listForReview({ status });
  }

  /** Quản lý từ chối gia hạn: ngày trả giữ nguyên, ưu tiên đơn đặt trước. Duyệt: POST /payments/extensions/:id/approve. */
  @Post("staff/extension-reviews/:extensionId/reject")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles("manager_owner", "admin")
  rejectExtensionReview(
    @CurrentUser() user: AuthenticatedUser,
    @Param("extensionId", ParseUUIDPipe) extensionId: string,
    @Body() dto: ExtensionReviewDto,
  ) {
    return this.extensions.rejectReview(extensionId, user.id, dto?.note);
  }

  // §13.2 Manager/Staff xem + xử lý sự cố (đặt TRƯỚC `staff/:id`).
  @Get("staff/incidents")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles("staff", "manager_owner", "admin")
  listStaffIncidents(
    @Query("status") status?: string,
    @Query("q") q?: string,
    @Query("page") page?: string,
    @Query("limit") limit?: string,
  ) {
    return this.changeRequests.listStaffIncidents({
      status,
      q,
      page: page ? Number(page) : undefined,
      limit: limit ? Number(limit) : undefined,
    });
  }

  @Get("staff/incidents/:id")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles("staff", "manager_owner", "admin")
  getStaffIncident(@Param("id", ParseUUIDPipe) id: string) {
    return this.changeRequests.getStaffIncident(id);
  }

  @Post("staff/incidents/:id/actions")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles("manager_owner", "admin")
  applyStaffIncidentAction(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: ManagerIncidentActionDto,
  ) {
    return this.changeRequests.applyStaffIncidentAction(user, id, dto);
  }

  @Get("staff/assets-needed")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles("manager_owner", "admin")
  findBookingsNeedingAssets() { return this.bookingsService.findBookingsNeedingAssets(); }

  @Get("staff/complaints")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles("staff", "manager_owner", "admin")
  listStaffComplaints(@Query("status") status?: string, @Query("q") q?: string) {
    return this.complaints.listForStaff({ status, q });
  }

  @Patch("staff/complaints/:complaintId/resolve")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles("manager_owner", "admin")
  resolveStaffComplaint(
    @CurrentUser() user: AuthenticatedUser,
    @Param("complaintId", ParseUUIDPipe) complaintId: string,
    @Body() dto: ResolveComplaintDto,
  ) {
    return this.complaints.resolveComplaint(user, complaintId, dto);
  }

  @Get("staff/:id")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles("staff", "manager_owner", "admin")
  findOneForStaff(@Param("id", ParseUUIDPipe) id: string) {
    return this.bookingsService.findOneForStaff(id);
  }

  // §8.2 Manager/Admin hủy đơn đã thanh toán — bắt buộc lý do, chỉ khi có sự cố mở.
  @Post("staff/:id/cancel")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles("manager_owner", "admin")
  staffCancel(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: ManagerCancelDto,
  ) {
    return this.bookingsService.staffCancel(id, dto, user);
  }

  @Post("cancel-expired-payments")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles("manager_owner", "admin")
  cancelExpiredAwaitingPayments() { return this.bookingsService.cancelExpiredAwaitingPayments(); }

  @Post("run-fulfillment-automation")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles("manager_owner", "admin")
  async runFulfillmentAutomation() {
    const reassign = await this.automation.reassignUnavailableAssets();
    const assign = await this.bookingsService.autoAssignUpcomingBookings();
    const prepare = await this.bookingsService.autoPrepareUpcomingBookings();
    return ok({ reassign: reassign.data, assign: assign.data, prepare: prepare.data });
  }

  @Post("run-staff-digest")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles("manager_owner", "admin")
  runStaffDigest() { return this.automation.sendStaffDailyDigest(); }

  @Post("run-review-invitations")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles("manager_owner", "admin")
  runReviewInvitations() { return this.automation.sendReviewInvitations(); }

  @Post("run-pickup-reminders")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles("staff", "manager_owner", "admin")
  runPickupReminders() { return this.bookingsService.sendPickupReminders(); }

  @Post("run-return-reminders")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles("staff", "manager_owner", "admin")
  runReturnReminders() { return this.bookingsService.sendReturnReminders(); }

  @Post("run-overdue-scan")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles("staff", "manager_owner", "admin")
  runOverdueScan() { return this.bookingsService.markOverdueBookings(); }

  // Demo/kiểm thử thủ công: chạy ngay một vòng quét sự cố (mục 4.4).
  @Post("staff/incidents/run-scan")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles("staff", "manager_owner", "admin")
  runIncidentScan() { return this.incidents.runScan(); }

  // ── Mục 4.4 — đổi mẫu / bỏ món (§7.1, §7.2, §7.4) ────────────────────────

  @Get(":id/incidents")
  @UseGuards(JwtAuthGuard)
  listIncidents(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    return this.changeRequests.listIncidents(user, id);
  }

  @Post(":id/incidents/change-requests")
  @UseGuards(JwtAuthGuard)
  createChangeRequest(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: CreateChangeRequestDto,
  ) {
    return this.changeRequests.createChangeRequest(user, id, body);
  }

  /**
   * Báo giá LIVE (không tạo yêu cầu, không giữ chỗ): trang khách gọi lại mỗi khi
   * đổi mẫu / số lượng phụ kiện để giá và danh sách món cập nhật ngay.
   */
  @Post(":id/incidents/change-requests/preview")
  @UseGuards(JwtAuthGuard)
  previewChangeRequest(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: CreateChangeRequestDto,
  ) {
    return this.changeRequests.createChangeRequest(user, id, body, { preview: true });
  }

  @Get(":id/change-requests/:requestId")
  @UseGuards(JwtAuthGuard)
  getChangeRequest(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("requestId", ParseUUIDPipe) requestId: string,
  ) {
    return this.changeRequests.getChangeRequest(user, id, requestId);
  }

  @Patch(":id/change-requests/:requestId/cancel")
  @UseGuards(JwtAuthGuard)
  cancelChangeRequest(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("requestId", ParseUUIDPipe) requestId: string,
  ) {
    return this.changeRequests.cancelChangeRequest(user, id, requestId);
  }

  @Post(":id/change-requests/:requestId/confirm")
  @UseGuards(JwtAuthGuard)
  confirmChangeRequest(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("requestId", ParseUUIDPipe) requestId: string,
  ) {
    return this.changeRequests.confirmChangeRequest(user, id, requestId);
  }

  @Post(":id/incidents/:incidentId/decline")
  @UseGuards(JwtAuthGuard)
  declineIncident(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("incidentId", ParseUUIDPipe) incidentId: string,
  ) {
    return this.changeRequests.declineIncident(user, id, incidentId);
  }

  @Post(":id/complaints")
  @UseGuards(JwtAuthGuard)
  createComplaint(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: CreateComplaintDto,
  ) {
    return this.complaints.createComplaint(user, id, dto);
  }

  @Get(":id/complaints")
  @UseGuards(JwtAuthGuard)
  listComplaints(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    return this.complaints.listForBooking(user, id);
  }
}
