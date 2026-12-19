import { BadRequestException, ConflictException } from "@nestjs/common";
import { AssetStatus, BookingStatus, Prisma } from "@prisma/client";
import { ensureCancellationRefunds } from "../../common/settlement/settlement.helper";
import {
  INVENTORY_RELEASED_STATUSES, InventoryItem, PHYSICAL_HOLD_STATUSES,
  RENTABLE_ASSET_STATUSES, isUnreturnedOverdue, parseRentalDateRange, vietnamToday,
  DAY_MS, DEFAULT_LAUNDRY_BUFFER_DAYS,
} from "./booking-inventory";
import { loadActiveHolds } from "./booking-change-holds";

const ASSIGNMENT_SELECT = {
  id: true,
  bookingId: true,
  garmentAssetId: true,
  booking: { select: { id: true, status: true, rentalStartDate: true, rentalEndDate: true } },
} as const;
type Assignment = InventoryItem & { id: string; bookingId: string };

async function activeAssignments(client: Prisma.TransactionClient, assetId: string): Promise<Assignment[]> {
  return client.bookingItem.findMany({
    where: { garmentAssetId: assetId, booking: { status: { notIn: INVENTORY_RELEASED_STATUSES } } },
    select: ASSIGNMENT_SELECT,
  });
}

type AccessoryAssignment = {
  id: string;
  bookingId: string;
  accessoryAssetId: string | null;
  booking: { id: string; status: BookingStatus; rentalStartDate: Date; rentalEndDate: Date };
};

async function activeAccessoryAssignments(
  client: Prisma.TransactionClient,
  assetId: string,
): Promise<AccessoryAssignment[]> {
  return client.bookingAccessoryItem.findMany({
    where: { accessoryAssetId: assetId, booking: { status: { notIn: INVENTORY_RELEASED_STATUSES } } },
    select: {
      id: true,
      bookingId: true,
      accessoryAssetId: true,
      booking: { select: { id: true, status: true, rentalStartDate: true, rentalEndDate: true } },
    },
  });
}

/** Mirror của `physicalOwners` cho accessory asset (assignment qua bookingAccessoryItem). */
function accessoryPhysicalOwners(status: AssetStatus, assignments: AccessoryAssignment[]): string[] {
  if (status !== AssetStatus.reserved && status !== AssetStatus.rented) return [];
  const physical = assignments.filter(({ booking }) => PHYSICAL_HOLD_STATUSES.includes(booking.status));
  const candidates = status === AssetStatus.rented
    ? physical.filter(({ booking }) => booking.status === BookingStatus.renting || booking.status === BookingStatus.overdue)
    : physical.length ? physical : assignments;
  return [...new Set(candidates.map((item) => item.bookingId))];
}

/** No owner column exists. Physical workflow states take precedence over future
 * schedules. A legacy reserved asset with exactly one pre-preparing booking is
 * owned by that booking; multiple possible owners must fail closed. */
function physicalOwners(status: AssetStatus, assignments: Assignment[]): string[] {
  if (status !== AssetStatus.reserved && status !== AssetStatus.rented) return [];
  const physical = assignments.filter(({ booking }) => PHYSICAL_HOLD_STATUSES.includes(booking.status));
  const candidates = status === AssetStatus.rented
    ? physical.filter(({ booking }) => booking.status === BookingStatus.renting || booking.status === BookingStatus.overdue)
    : physical.length ? physical : assignments;
  return [...new Set(candidates.map((item) => item.bookingId))];
}

export interface AssetScheduleRequest {
  assetId: string;
  bookingId: string;
  itemId?: string;
  startDay: Date;
  endDay: Date;
  garmentId?: string;
  garmentSizeId?: string;
  now?: Date;
  laundryBufferDays?: number;
  /** Yêu cầu đổi đang xét: bỏ qua hold của chính nó (§7.2). */
  excludeChangeRequestId?: string;
}

export interface AccessoryAssetScheduleRequest {
  assetId: string;
  bookingId: string;
  accessoryItemId?: string;
  /**
   * Các dòng phụ kiện SẼ BỊ BỎ trong cùng yêu cầu đổi: bỏ qua assignment của
   * chúng để chiếc đang gắn với dòng bị bỏ có thể tái dùng cho dòng thêm mới.
   */
  excludeAccessoryItemIds?: string[];
  accessoryId?: string;
  startDay: Date;
  endDay: Date;
  now?: Date;
  laundryBufferDays?: number;
  /** Yêu cầu đổi đang xét: bỏ qua hold của chính nó (§7.2). */
  excludeChangeRequestId?: string;
}

/** Bản sao của assertAssetScheduleAvailable cho phụ kiện (accessory_assets).
 * Kiểm tra lịch trùng ngày với các đơn khác đang giữ cùng accessory asset. */
export async function assertAccessoryAssetScheduleAvailable(
  client: Prisma.TransactionClient,
  request: AccessoryAssetScheduleRequest,
): Promise<void> {
  const { startDay, endDay } = parseRentalDateRange(request.startDay, request.endDay);
  const asset = await client.accessory_assets.findUnique({ where: { id: request.assetId } });
  if (!asset) throw new BadRequestException("Accessory asset not found.");
  if (!RENTABLE_ASSET_STATUSES.includes(asset.status)) throw new ConflictException("Asset không thể cho thuê.");
  if (request.accessoryId && asset.accessory_id !== request.accessoryId) {
    throw new ConflictException("Asset không thuộc phụ kiện của booking.");
  }
  const assignments = await client.bookingAccessoryItem.findMany({
    where: { accessoryAssetId: asset.id, booking: { status: { notIn: INVENTORY_RELEASED_STATUSES } } },
    select: {
      id: true,
      bookingId: true,
      booking: { select: { id: true, status: true, rentalStartDate: true, rentalEndDate: true } },
    },
  });

  const buffer = request.laundryBufferDays !== undefined ? request.laundryBufferDays : DEFAULT_LAUNDRY_BUFFER_DAYS;
  const today = vietnamToday(request.now);
  const requestEndWithBuffer = new Date(+endDay + buffer * DAY_MS);
  const excludedItemIds = new Set(request.excludeAccessoryItemIds ?? []);

  for (const assignment of assignments) {
    if (assignment.id === request.accessoryItemId) continue;
    if (excludedItemIds.has(assignment.id)) continue;
    if (assignment.bookingId === request.bookingId) {
      throw new ConflictException("Không được gán cùng một accessory asset cho hai món trong một booking.");
    }
    const booking = assignment.booking;
    const bookingEndWithBuffer = new Date(+booking.rentalEndDate + buffer * DAY_MS);
    if (isUnreturnedOverdue(booking, today) || (booking.rentalStartDate <= requestEndWithBuffer && bookingEndWithBuffer >= startDay)) {
      throw new ConflictException("Accessory asset đã được đơn khác giữ hoặc có lịch thuê trùng ngày (bao gồm ngày đệm giặt).");
    }
  }

  // Hold của yêu cầu đổi khác (chưa tiêu thụ, còn hạn) cũng chặn gán.
  const holds = await loadActiveHolds(client, {
    from: new Date(+startDay - buffer * DAY_MS),
    to: requestEndWithBuffer,
    now: request.now,
    excludeBookingId: request.bookingId,
    excludeChangeRequestId: request.excludeChangeRequestId,
  });
  if (holds.some((hold) => hold.accessoryAssetId === asset.id)) {
    throw new ConflictException("Accessory asset đang được một yêu cầu đổi mẫu khác giữ chỗ.");
  }
}

/** Run inside the assignment write's Serializable transaction. This validates
 * schedules only; never changes an asset's physical status. Same-day boundaries
 * overlap. A future schedule may reuse a normally held asset after its due date,
 * but cannot promise an overdue unreturned asset or one with ambiguous ownership. */
export async function assertAssetScheduleAvailable(
  client: Prisma.TransactionClient,
  request: AssetScheduleRequest,
): Promise<void> {
  const { startDay, endDay } = parseRentalDateRange(request.startDay, request.endDay);
  const asset = await client.garmentAsset.findUnique({ where: { id: request.assetId } });
  if (!asset) throw new BadRequestException("Garment asset not found.");
  if (!RENTABLE_ASSET_STATUSES.includes(asset.status)) throw new ConflictException("Asset không thể cho thuê.");
  if (request.garmentId && asset.garmentId !== request.garmentId) {
    throw new ConflictException("Asset không thuộc mẫu trang phục của booking.");
  }
  if (request.garmentSizeId && asset.garment_size_id !== request.garmentSizeId) {
    throw new ConflictException("Asset không thuộc size của booking.");
  }
  const assignments = await activeAssignments(client, asset.id);

  const buffer = request.laundryBufferDays !== undefined ? request.laundryBufferDays : DEFAULT_LAUNDRY_BUFFER_DAYS;
  const today = vietnamToday(request.now);
  const requestEndWithBuffer = new Date(+endDay + buffer * DAY_MS);

  for (const assignment of assignments) {
    if (assignment.id === request.itemId) continue;
    if (assignment.bookingId === request.bookingId) {
      throw new ConflictException("Không được gán cùng một asset cho hai item trong một booking.");
    }
    const booking = assignment.booking;
    const physicalStart = PHYSICAL_HOLD_STATUSES.includes(booking.status) && asset.status !== AssetStatus.available
      ? new Date(Math.min(+today, +booking.rentalStartDate)) : booking.rentalStartDate;
    const bookingEndWithBuffer = new Date(+booking.rentalEndDate + buffer * DAY_MS);
    if (isUnreturnedOverdue(booking, today) || (physicalStart <= requestEndWithBuffer && bookingEndWithBuffer >= startDay)) {
      throw new ConflictException("Asset đã được đơn khác giữ hoặc có lịch thuê trùng ngày (bao gồm ngày đệm giặt).");
    }
  }

  // Hold của yêu cầu đổi khác (chưa tiêu thụ, còn hạn) cũng chặn gán.
  const holds = await loadActiveHolds(client, {
    from: new Date(+startDay - buffer * DAY_MS),
    to: requestEndWithBuffer,
    now: request.now,
    excludeBookingId: request.bookingId,
    excludeChangeRequestId: request.excludeChangeRequestId,
  });
  if (holds.some((hold) => hold.garmentAssetId === asset.id)) {
    throw new ConflictException("Asset đang được một yêu cầu đổi mẫu khác giữ chỗ.");
  }
}

/** Complete assignment is required before any physical operation. */
async function assignedBooking(client: Prisma.TransactionClient, bookingId: string) {
  const booking = await client.booking.findUnique({ where: { id: bookingId }, include: { items: true } });
  if (!booking) throw new BadRequestException("Booking not found.");
  const ids = booking.items.map((item) => item.garmentAssetId);
  if (!ids.length || ids.some((id) => !id) || new Set(ids).size !== ids.length) {
    throw new ConflictException("Booking cần được gán đủ asset riêng biệt trước khi vận hành.");
  }
  return { booking, assetIds: ids as string[] };
}

/** Call BEFORE booking status changes, inside runSerializable. A schedule-only
 * future booking never claims another booking's physical hold. */
export async function claimBookingAssets(client: Prisma.TransactionClient, bookingId: string): Promise<void> {
  const { booking, assetIds } = await assignedBooking(client, bookingId);
  if (![BookingStatus.paid, BookingStatus.preparing, BookingStatus.ready_for_pickup, BookingStatus.delivering].includes(booking.status as never)) {
    throw new ConflictException("Booking chưa ở bước được phép giữ asset.");
  }
  // Compute once for all assets in this booking.
  const today = vietnamToday();
  const { startDay, endDay } = parseRentalDateRange(booking.rentalStartDate, booking.rentalEndDate);
  for (const assetId of assetIds) {
    const asset = await client.garmentAsset.findUnique({ where: { id: assetId } });
    if (!asset) throw new ConflictException("Asset không còn tồn tại.");
    const assignments = await activeAssignments(client, assetId);
    const buffer = DEFAULT_LAUNDRY_BUFFER_DAYS;
    const requestEndWithBuffer = new Date(+endDay + buffer * DAY_MS);

    // Block only if another booking is physically holding this asset AND their rental
    // period overlaps with ours (or they are unreturned-overdue). Admin may legitimately
    // assign the same physical asset to back-to-back bookings on non-overlapping dates,
    // and claimBookingAssets must honour that decision.
    const conflictingHolder = assignments.find((item) => {
      if (item.bookingId === bookingId) return false;
      if (!PHYSICAL_HOLD_STATUSES.includes(item.booking.status)) return false;
      if (isUnreturnedOverdue(item.booking, today)) return true;
      // Physically held assets extend their start date to today if already reserved/rented.
      const physicalStart = asset.status !== AssetStatus.available
        ? new Date(Math.min(+today, +item.booking.rentalStartDate)) : item.booking.rentalStartDate;
      const bookingEndWithBuffer = new Date(+item.booking.rentalEndDate + buffer * DAY_MS);
      return physicalStart <= requestEndWithBuffer && bookingEndWithBuffer >= startDay;
    });
    if (conflictingHolder) {
      throw new ConflictException("Asset đang được đơn khác giữ và có lịch thuê trùng ngày.");
    }
    // No conflicting physical holder: if the asset is already reserved and this booking
    // has an active assignment to it, the booking already owns the hold — skip claiming.
    if (asset.status === AssetStatus.reserved && assignments.some((a) => a.bookingId === bookingId)) continue;
    if (asset.status !== AssetStatus.available) throw new ConflictException("Asset không còn khả dụng để giữ.");
    const item = booking.items.find((row) => row.garmentAssetId === assetId)!;
    await assertAssetScheduleAvailable(client, {
      assetId, bookingId, itemId: item.id,
      garmentId: item.garmentId, garmentSizeId: item.garment_size_id ?? undefined,
      startDay: booking.rentalStartDate, endDay: booking.rentalEndDate,
    });
    const claimed = await client.garmentAsset.updateMany({
      where: { id: assetId, status: AssetStatus.available }, data: { status: AssetStatus.reserved },
    });
    if (claimed.count !== 1) throw new ConflictException("Asset đã được đơn khác giữ.");
  }
  await claimAccessoryBookingAssets(client, bookingId);
}

/**
 * Giữ chỗ accessory asset đã gán của đơn (mirror claim garment ở trên): ở bước
 * preparing, accessory asset chuyển `available → reserved` và kiểm lịch trùng
 * như garment. Trước đây accessory asset không bao giờ rời `available` trong
 * suốt vòng thuê nên kho không phân biệt được đang giữ/đang thuê/chờ kiểm.
 */
export async function claimAccessoryBookingAssets(
  client: Prisma.TransactionClient,
  bookingId: string,
): Promise<void> {
  const rows = (await client.bookingAccessoryItem?.findMany({
    where: { bookingId, accessoryAssetId: { not: null } },
    select: { id: true, accessoryAssetId: true, accessoryId: true },
  })) ?? [];
  if (rows.length === 0) return;

  const booking = await client.booking.findUnique({
    where: { id: bookingId },
    select: { rentalStartDate: true, rentalEndDate: true },
  });
  if (!booking) throw new ConflictException("Booking không còn tồn tại.");

  const seen = new Set<string>();
  for (const row of rows) {
    const assetId = row.accessoryAssetId;
    if (!assetId || seen.has(assetId)) continue;
    seen.add(assetId);
    const asset = await client.accessory_assets.findUnique({ where: { id: assetId } });
    if (!asset) throw new ConflictException("Accessory asset không còn tồn tại.");
    if (asset.status === AssetStatus.reserved) {
      const assignments = await activeAccessoryAssignments(client, assetId);
      if (accessoryPhysicalOwners(asset.status, assignments).includes(bookingId)) continue;
    }
    if (asset.status !== AssetStatus.available) {
      throw new ConflictException("Accessory asset không còn khả dụng để giữ.");
    }
    await assertAccessoryAssetScheduleAvailable(client, {
      assetId,
      bookingId,
      accessoryItemId: row.id,
      accessoryId: row.accessoryId,
      startDay: booking.rentalStartDate,
      endDay: booking.rentalEndDate,
    });
    const claimed = await client.accessory_assets.updateMany({
      where: { id: assetId, status: AssetStatus.available },
      data: { status: AssetStatus.reserved },
    });
    if (claimed.count !== 1) throw new ConflictException("Accessory asset đã được đơn khác giữ.");
  }
}

/** Release one of this booking's reserved physical holds, BEFORE removing/replacing
 * its assignment (cancel, đổi mẫu, bỏ món). No-op when the asset is not reserved or
 * its physical ownership is ambiguous. */
export async function releaseBookingAsset(
  client: Prisma.TransactionClient,
  bookingId: string,
  assetId: string,
): Promise<void> {
  const asset = await client.garmentAsset.findUnique({ where: { id: assetId } });
  if (!asset || asset.status !== AssetStatus.reserved) return;
  const assignments = await activeAssignments(client, assetId);
  const owners = physicalOwners(asset.status, assignments);
  if (!owners.includes(bookingId)) return;
  const otherPhysical = assignments.filter(({ booking }) =>
    booking.id !== bookingId && PHYSICAL_HOLD_STATUSES.includes(booking.status)
  );
  if (otherPhysical.length > 0) return;
  const released = await client.garmentAsset.updateMany({
    where: { id: assetId, status: AssetStatus.reserved }, data: { status: AssetStatus.available },
  });
  if (released.count !== 1) throw new ConflictException("Asset đã thay đổi; không thể giải phóng giữ đồ.");
}

/** Release only this booking's reserved physical holds, BEFORE cancelling it.
 * Future assignments to somebody else's held asset are simply left untouched.
 * Clear this booking's assignment rows separately in the same transaction if needed.
 */
export async function releaseBookingAssets(client: Prisma.TransactionClient, bookingId: string): Promise<void> {
  const items = await client.bookingItem.findMany({ where: { bookingId }, select: { garmentAssetId: true } });
  const ids = new Set(items.map((item) => item.garmentAssetId).filter((id): id is string => Boolean(id)));
  for (const assetId of ids) {
    await releaseBookingAsset(client, bookingId, assetId);
  }
  const accessoryRows = (await client.bookingAccessoryItem?.findMany({
    where: { bookingId, accessoryAssetId: { not: null } },
    select: { accessoryAssetId: true },
  })) ?? [];
  const accessoryIds = new Set(
    accessoryRows.map((row) => row.accessoryAssetId).filter((id): id is string => Boolean(id)),
  );
  for (const assetId of accessoryIds) {
    await releaseAccessoryBookingAsset(client, bookingId, assetId);
  }
}

/** Mirror của `releaseBookingAsset` cho accessory asset: nhả `reserved → available`
 * khi hủy/đổi mẫu/bỏ món, chỉ khi đơn này là chủ giữ đồ vật lý. */
export async function releaseAccessoryBookingAsset(
  client: Prisma.TransactionClient,
  bookingId: string,
  assetId: string,
): Promise<void> {
  const asset = await client.accessory_assets.findUnique({ where: { id: assetId } });
  if (!asset || asset.status !== AssetStatus.reserved) return;
  const assignments = await activeAccessoryAssignments(client, assetId);
  if (!accessoryPhysicalOwners(asset.status, assignments).includes(bookingId)) return;
  const otherPhysical = assignments.filter(({ booking }) =>
    booking.id !== bookingId && PHYSICAL_HOLD_STATUSES.includes(booking.status)
  );
  if (otherPhysical.length > 0) return;
  const released = await client.accessory_assets.updateMany({
    where: { id: assetId, status: AssetStatus.reserved }, data: { status: AssetStatus.available },
  });
  if (released.count !== 1) throw new ConflictException("Accessory asset đã thay đổi; không thể giải phóng giữ đồ.");
}

/**
 * Chuyển trạng thái accessory asset của đơn ở mốc bàn giao/trả đồ (mirror
 * `transitionBookingAssets` cho garment):
 * - Bàn giao: `reserved|available → rented` (available là dữ liệu cũ trước khi
 *   accessory được claim ở bước preparing).
 * - Trả đồ: `rented|available → inspection_pending` để kho hiện "Chờ kiểm tra".
 * Chỉ áp dụng khi đơn này là chủ giữ đồ vật lý của asset.
 */
export async function transitionAccessoryBookingAssets(
  client: Prisma.TransactionClient,
  bookingId: string,
  fromStatuses: AssetStatus[],
  to: AssetStatus,
): Promise<void> {
  const toRented = to === AssetStatus.rented;
  if (!toRented && to !== AssetStatus.inspection_pending) {
    throw new BadRequestException("Invalid accessory asset transition.");
  }
  if (!client.booking?.findUnique) return;
  const booking = await client.booking.findUnique({
    where: { id: bookingId },
    include: { accessoryItems: true },
  });
  if (!booking) throw new BadRequestException("Booking not found.");
  const rows = (booking.accessoryItems ?? []).filter((row) => Boolean(row.accessoryAssetId));
  if (rows.length === 0) return;

  const allowed: BookingStatus[] = toRented
    ? [BookingStatus.ready_for_pickup, BookingStatus.delivering]
    : [BookingStatus.renting, BookingStatus.overdue, BookingStatus.delivering];
  if (!allowed.includes(booking.status)) {
    throw new ConflictException("Booking không ở bước bàn giao/trả đồ hợp lệ.");
  }

  const seen = new Set<string>();
  for (const row of rows) {
    const assetId = row.accessoryAssetId as string;
    if (seen.has(assetId)) continue;
    seen.add(assetId);
    const asset = await client.accessory_assets.findUnique({ where: { id: assetId } });
    if (!asset) throw new ConflictException("Accessory asset không còn tồn tại.");
    if (!fromStatuses.includes(asset.status)) {
      throw new ConflictException("Booking không sở hữu physical hold của accessory asset này.");
    }
    const assignments = await activeAccessoryAssignments(client, assetId);
    const owned = asset.status === AssetStatus.available
      ? assignments.some((a) => a.bookingId === bookingId)
      : accessoryPhysicalOwners(asset.status, assignments).includes(bookingId);
    if (!owned) {
      throw new ConflictException("Booking không sở hữu physical hold của accessory asset này.");
    }
    const changed = await client.accessory_assets.updateMany({
      where: { id: assetId, status: { in: fromStatuses } },
      data: { status: to },
    });
    if (changed.count !== 1) throw new ConflictException("Accessory asset đã được thay đổi bởi thao tác khác.");
  }
}

/** Handover/return only: check the current physical owner, not merely the presence
 * of a future BookingItem assignment. Call BEFORE changing booking status. */
export async function transitionBookingAssets(
  client: Prisma.TransactionClient,
  bookingId: string,
  from: AssetStatus,
  to: AssetStatus,
): Promise<void> {
  const quarantineRejected = from === AssetStatus.reserved && to === AssetStatus.damaged;
  if (!((from === AssetStatus.reserved && to === AssetStatus.rented) ||
    (from === AssetStatus.rented && to === AssetStatus.inspection_pending) || quarantineRejected)) {
    throw new BadRequestException("Invalid booking asset transition.");
  }
  const { booking, assetIds } = await assignedBooking(client, bookingId);
  const allowed: BookingStatus[] = quarantineRejected
    ? [BookingStatus.ready_for_pickup, BookingStatus.delivering]
    : from === AssetStatus.reserved
      ? [BookingStatus.ready_for_pickup, BookingStatus.delivering]
      : [BookingStatus.renting, BookingStatus.overdue];
  if (quarantineRejected && booking.handoverStatus !== "REJECTED") {
    throw new ConflictException("Chỉ được cách ly asset khi bàn giao bị từ chối.");
  }
  if (!allowed.includes(booking.status)) throw new ConflictException("Booking không ở bước bàn giao/trả đồ hợp lệ.");
  for (const assetId of assetIds) {
    const asset = await client.garmentAsset.findUnique({ where: { id: assetId } });
    const assignments = await activeAssignments(client, assetId);
    if (!asset || asset.status !== from || !physicalOwners(asset.status, assignments).includes(bookingId)) {
      throw new ConflictException("Booking không sở hữu physical hold của asset này.");
    }
    const changed = await client.garmentAsset.updateMany({ where: { id: assetId, status: from }, data: { status: to } });
    if (changed.count !== 1) throw new ConflictException("Asset đã được thay đổi bởi thao tác khác.");
  }
}

/** Trạng thái mà một đơn có thể bị hủy bởi staff/manager (đã thanh toán, đang vận hành). */
export const STAFF_CANCELLABLE_STATUSES: BookingStatus[] = [
  BookingStatus.pending_confirmation,
  BookingStatus.confirmed,
  BookingStatus.awaiting_payment,
  BookingStatus.paid,
  BookingStatus.preparing,
  BookingStatus.ready_for_pickup,
];

/**
 * Void mọi credit còn treo của đơn trước khi hoàn tiền (§8.3).
 * `ensureCancellationRefunds` hoàn toàn bộ tiền đã thu (đã gồm phần credit đang treo),
 * nên để nguyên credit thì khách bị hoàn hai lần.
 */
export async function voidPendingCredits(client: Prisma.TransactionClient, bookingId: string): Promise<void> {
  await client.bookingAdjustment.updateMany({
    where: { bookingId, status: { in: ["accrued", "pending_payment"] } },
    data: { status: "void", note: "void do hủy đơn" },
  });
}

/**
 * Đóng mọi sự cố đổi mẫu còn mở của một đơn đã bị huỷ. Tách riêng để mọi đường
 * chuyển đơn sang `cancelled` (kể cả cron tự huỷ quá hạn thanh toán — đường này
 * không đi qua `cancelBookingTx`) đều dọn sạch, không để `awaiting_customer`
 * mồ côi khiến khách vẫn thấy "chờ xác nhận" trên một đơn đã huỷ.
 */
export async function closeOpenIncidentsTx(
  tx: Prisma.TransactionClient,
  input: { bookingId: string; reason: string; actorId?: string | null },
): Promise<number> {
  const result = await tx.bookingIncident.updateMany({
    where: {
      bookingId: input.bookingId,
      status: { in: ["open", "awaiting_customer", "needs_manager"] },
    },
    data: {
      status: "resolved",
      resolution: "booking_cancelled",
      resolvedAt: new Date(),
      resolvedBy: input.actorId ?? null,
      note: input.reason,
    },
  });
  return result.count;
}

/**
 * Hủy đơn trong MỘT transaction dùng chung cho mọi đường hủy (§8.2):
 * void credit → giải phóng asset → `ensureCancellationRefunds` → trả lượt voucher
 * → `cancelled` + history. Caller tự bọc `runSerializable` (hoặc dùng trong tx sẵn có).
 *
 * Trả về `false` nếu đơn không còn ở `expectedStatus` (bị thao tác khác đổi) — để
 * nơi gọi quyết định ném `ConflictException` hay bỏ qua.
 */
export async function cancelBookingTx(
  tx: Prisma.TransactionClient,
  input: {
    bookingId: string;
    fromStatus: BookingStatus;
    actorId?: string;
    reason: string;
    vouchers?: { releaseForBooking(tx: Prisma.TransactionClient, bookingId: string): Promise<void> };
  },
): Promise<boolean> {
  await voidPendingCredits(tx, input.bookingId);
  await releaseBookingAssets(tx, input.bookingId);
  await ensureCancellationRefunds(tx, input.bookingId, input.actorId, input.reason);
  const claimed = await tx.booking.updateMany({
    where: { id: input.bookingId, status: input.fromStatus },
    data: { status: BookingStatus.cancelled },
  });
  await tx.bookingStatusHistory.create({
    data: {
      bookingId: input.bookingId,
      fromStatus: input.fromStatus,
      toStatus: BookingStatus.cancelled,
      changedBy: input.actorId ?? null,
      note: input.reason,
    },
  });
  // Đơn đã hủy thì mọi sự cố đổi mẫu đang mở hết hiệu lực — đóng lại ở ĐÂY để
  // mọi đường hủy (khách tự hủy, staff/manager hủy, bỏ hết món) đều dọn sự cố,
  // không sót `awaiting_customer`/`open` mồ côi. Chỉ chạy khi thực sự claim được
  // đơn (nếu `count === 0` thì thao tác khác đã đổi trạng thái, để nơi gọi xử lý).
  if (claimed.count === 1) {
    await closeOpenIncidentsTx(tx, {
      bookingId: input.bookingId,
      reason: input.reason,
      actorId: input.actorId,
    });
  }
  await input.vouchers?.releaseForBooking(tx, input.bookingId);
  return claimed.count === 1;
}
