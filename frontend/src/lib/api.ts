import { clearAuthSession, notifySessionExpired, readStoredAccessToken } from "./auth";

export const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000/api";

export type ApiResponse<T> = {
  success: boolean;
  data?: T;
  message?: string;
  error?: string;
};

export type ApiRequestOptions = RequestInit & {
  authToken?: string | null;
};

export type PickupMethod = "store_pickup" | "delivery";

export type HandoverRecoveryPayload = {
  action: "cancel";
  expectedDecidedAt: string;
  reason: string;
};

export function normalizePickupMethod(value: string | null | undefined): PickupMethod | null {
  if (value === "pickup" || value === "store_pickup") return "store_pickup";
  if (value === "delivery") return "delivery";
  return null;
}

function buildHeaders(init?: ApiRequestOptions) {
  const headers = new Headers(init?.headers);

  if (!(init?.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const accessToken = init?.authToken === undefined ? readStoredAccessToken() : init.authToken;
  if (accessToken && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${accessToken}`);
  }

  return Object.fromEntries(headers.entries());
}

export async function apiRequest<T>(path: string, init?: ApiRequestOptions): Promise<ApiResponse<T>> {
  const sentToken = init?.authToken === undefined ? readStoredAccessToken() : init.authToken;
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...init,
      headers: buildHeaders(init),
    });
  } catch {
    return {
      success: false,
      error: "NETWORK_ERROR",
      message: "Không thể kết nối đến máy chủ. Vui lòng kiểm tra backend đang chạy và thử lại.",
    };
  }

  const payload = (await response.json().catch(() => null)) as ApiResponse<T> | null;

  if (!response.ok) {
    if (response.status === 401) {
      const isPublicAuthAction =
        path.startsWith("/auth/login") ||
        path.startsWith("/auth/register") ||
        path.startsWith("/auth/google") ||
        path.startsWith("/auth/forgot-password") ||
        path.startsWith("/auth/reset-password");

      if (!isPublicAuthAction) {
        if (sentToken) {
          clearAuthSession();
          notifySessionExpired("Phiên đăng nhập đã hết hạn hoặc bị đăng xuất. Vui lòng đăng nhập lại.");
        }
        return {
          success: false,
          error: payload?.error ?? "UNAUTHORIZED",
          message:
            payload?.message ??
            (sentToken
              ? "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại."
              : "Vui lòng đăng nhập để thực hiện thao tác này."),
        };
      }
    }

    return {
      success: false,
      error: payload?.error ?? "REQUEST_FAILED",
      message: payload?.message ?? `Request failed with status ${response.status}`,
    };
  }

  return payload ?? { success: true };
}

// ---------- Auth API functions ----------

export async function forgotPassword(email: string) {
  return apiRequest<{ email: string }>("/auth/forgot-password", {
    method: "POST",
    body: JSON.stringify({ email }),
  });
}

export async function resetPassword(email: string, otp: string, password: string) {
  return apiRequest<{ email: string }>("/auth/reset-password", {
    method: "POST",
    body: JSON.stringify({ email, otp, password }),
  });
}

export async function changePassword(payload: { currentPassword: string; newPassword: string }) {
  return apiRequest<{ email: string }>("/auth/change-password", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function logoutUser() {
  return apiRequest<{ loggedOut: boolean }>("/auth/logout", {
    method: "POST",
  });
}

export type SecurityActivityItem = {
  id: string;
  action: string;
  actionLabel: string;
  ip: string;
  browser: string;
  os: string;
  deviceType: string;
  createdAt: string;
  details?: Record<string, unknown>;
};

export async function getSecurityActivity(limit = 10) {
  return apiRequest<SecurityActivityItem[]>(`/auth/me/security-activity?limit=${limit}`, {
    cache: "no-store",
  });
}

// ---------- Garment types ----------

export type GarmentSizeItem = {
  id: string;
  sizeLabel: string | null;
  dailyPrice: number;
  depositAmount: number;
  measurements: GarmentMeasurements | null;
  isActive?: boolean;
};

export type GarmentSummary = {
  id: string;
  name: string;
  categoryName: string | null;
  sizeId?: string | null;
  sizeLabel: string | null;
  color: string | null;
  dailyPrice: number;
  depositAmount: number;
  sizes?: GarmentSizeItem[];
  isActive?: boolean;
  deletedAt?: string | null;
  images?: GarmentImage[];
};

export type GarmentMeasurements = {
  shoulderCm: number | null;
  bustCm: number | null;
  waistCm: number | null;
  hipCm: number | null;
  lengthCm: number | null;
  sleeveLengthCm: number | null;
};

export type GroupedGarmentAccessory = {
  accessoryId: string;
  code: string;
  name: string;
  imageUrl: string | null;
  quantity: number;
  isIncluded: boolean;
  extraPrice: number;
};

export type GarmentGrouped = {
  name: string;
  slug: string;
  garmentId: string;
  categoryName: string | null;
  description: string | null;
  color: string | null;
  material: string[];
  occasion: string[];
  careInstructions: string[];
  usageConditions: string[];
  imageUrl: string | null;
  images: GarmentImage[];
  sizes: Array<{
    garmentSizeId: string;
    garmentId?: string;
    sizeLabel: string | null;
    dailyPrice: number;
    depositAmount: number;
    measurements: GarmentMeasurements | null;
    accessories: GroupedGarmentAccessory[];
  }>;
  accessories: GroupedGarmentAccessory[];
};

export async function getGarmentsGrouped(search?: string, category?: string) {
  const params = new URLSearchParams();
  if (search) params.append("search", search);
  if (category) params.append("category", category);
  const query = params.toString() ? `?${params.toString()}` : "";
  return apiRequest<GarmentGrouped[]>(`/garments/grouped${query}`);
}

export async function getGarments(includeDeleted = false) {
  const query = includeDeleted ? "?includeDeleted=true" : "";
  return apiRequest<GarmentSummary[]>(`/garments${query}`);
}

export async function getGarmentById(id: string) {
  return apiRequest<GarmentDetail>(`/garments/${id}`);
}

// ---------- Customer address types ----------

export type CustomerAddress = {
  id: string;
  receiverName: string;
  phone: string;
  line1: string;
  ward: string | null;
  district: string | null;
  city: string | null;
  latitude: number | null;
  longitude: number | null;
  isDefault: boolean;
  createdAt: string;
};

export async function getMyAddresses() {
  return apiRequest<CustomerAddress[]>("/users/me/addresses");
}

export type CustomerMeasurement = {
  id: string;
  heightCm: number | null;
  weightKg: number | null;
  bustCm: number | null;
  waistCm: number | null;
  hipCm: number | null;
  usualSize: string | null;
  createdAt: string;
};

export async function getMyMeasurements() {
  return apiRequest<CustomerMeasurement | null>("/users/me/measurements");
}

// ---------- Shipping / Locations ----------

export type ShippingFeeEstimate = {
  distanceKm: number;
  estimatedFee: number;
  durationMinutes: number;
  distanceText: string;
  durationText: string;
  routeType: "intra" | "adjacent" | "inter";
  routeLabel: string;
  deliveryTimeText: string;
  storeLat: number;
  storeLng: number;
  customerLat: number;
  customerLng: number;
};

export async function getShippingFee(addressId: string) {
  return apiRequest<ShippingFeeEstimate>(`/locations/shipping-fee?addressId=${encodeURIComponent(addressId)}`);
}

export type StoreInfo = {
  name: string;
  address: string;
  phone: string;
  latitude: number | null;
  longitude: number | null;
  businessHours: string;
};

export async function getStoreInfo() {
  return apiRequest<StoreInfo>("/locations/store-info");
}

// ---------- Delivery map ----------

export type DeliveryPoint = {
  bookingId: string;
  customerName: string;
  customerPhone: string;
  status: string;
  address: string;
  latitude: number;
  longitude: number;
  garmentNames: string;
  rentalStartDate: string;
  rentalEndDate: string;
};

export async function getDeliveryMap() {
  return apiRequest<DeliveryPoint[]>("/bookings/staff/delivery-map");
}

// ---------- Delivery tracking ----------

export type DeliveryTrackData = {
  bookingId: string;
  status: "preparing" | "in_transit" | "delivered";
  shipperLocationAvailable: boolean;
  storeLat: number;
  storeLng: number;
  customerLat: number;
  customerLng: number;
  deliveredAt: string | null;
  handoverConfirmed: boolean;
  customerName: string;
  customerAddress: string;
};

export async function getDeliveryTrack(bookingId: string) {
  return apiRequest<DeliveryTrackData>(`/bookings/${bookingId}/delivery-track`);
}

// ---------- Booking types ----------

export type BookingItem = {
  id: string;
  garmentId: string;
  garmentSizeId?: string;
  garmentName: string | null;
  imageUrl?: string | null;
  sizeLabel: string | null;
  dailyPrice: number;
  basePrice?: number;
  discountPrice?: number;
  appliedPriceRule?: (AppliedPriceRule & { rules?: Array<AppliedPriceRule & { days: number }> }) | null;
  depositAmount: number;
  garmentAssetId?: string | null;
  assetCode?: string | null;
  assetStatus?: string | null;
  conditionNote?: string | null;
  isExchangeOldAsset?: boolean;
  purchaseCost?: number | null;
};

export type HandoverStatus = "PENDING" | "CONFIRMED" | "REJECTED";
export type ConditionBeforeRental = "GOOD" | "MINOR_DAMAGE" | "MAJOR_DAMAGE";
export type DeliveryFailureReason = "carrier_issue" | "customer_refused";

export type BookingHandover = {
  status: HandoverStatus | null;
  conditionBeforeRental: ConditionBeforeRental | null;
  images: string[];
  packagingImages?: string[];
  deliveryPackageImages?: string[];
  note: string | null;
  preparedBy?: string | null;
  preparedAt?: string | null;
  carrierName?: string | null;
  trackingCode?: string | null;
  deliveryFailureReason?: DeliveryFailureReason | null;
  receiverName: string | null;
  deliveryPersonName: string | null;
  receiverPhone: string | null;
  correctProduct: boolean | null;
  noVisibleDefect: boolean | null;
  customerAgreed: boolean | null;
  decidedAt: string | null;
  receivedAt: string | null;
  confirmedBy: string | null;
  history: unknown[];
};

export type ConfirmHandoverPayload = {
  handoverStatus: HandoverStatus;
  conditionBeforeRental?: ConditionBeforeRental;
  conditionImages?: string[];
  deliveryPackageImages?: string[];
  deliveryFailureReason?: DeliveryFailureReason;
  note?: string;
  correctProductConfirmed?: boolean;
  noDefectConfirmed?: boolean;
  customerAgreed?: boolean;
  deliveredBy?: string;
  receivedBy?: string;
  receiverPhone?: string;
};

export type DispatchDeliveryPayload = {
  conditionBeforeRental: ConditionBeforeRental;
  conditionImages: string[];
  packagingImages?: string[];
  correctProductConfirmed: boolean;
  noDefectConfirmed?: boolean;
  preparedBy?: string;
  carrierName?: string;
  trackingCode?: string;
  note?: string;
};

export type DeliveryAddressSnapshot = {
  version: 1;
  receiverName: string;
  phone: string;
  line1: string;
  ward: string | null;
  district: string | null;
  city: string | null;
  latitude: number | null;
  longitude: number | null;
};

export type BookingAccessoryItem = {
  id: string;
  bookingItemId: string | null;
  garmentSizeId: string | null;
  garmentId: string | null;
  accessoryId: string;
  accessoryCode: string | null;
  accessoryName: string | null;
  imageUrl?: string | null;
  quantity: number;
  unitPrice: number;
  isIncluded: boolean;
  rentalTotal: number;
  accessoryAssetId?: string | null;
  assetCode?: string | null;
  purchaseCost?: number;
  conditionStatus?: string | null;
  conditionNote?: string | null;
  inspectedAt?: string | null;
  penaltyAmount?: number;
  conditionImages?: string[];
};

export type BookingAccessorySelection = {
  garmentSizeId: string;
  accessoryId: string;
};

export type BookingResponse = {
  id: string;
  status: string;
  rentalStartDate: string;
  rentalEndDate: string;
  days: number;
  pickupMethod: string;
  subtotal?: number;
  discountTotal?: number;
  voucherCode?: string | null;
  rentalTotal: number;
  depositTotal: number;
  shippingFee?: number;
  penaltyTotal?: number;
  /** Số ngày quá hạn so với rentalEndDate (0 nếu không quá hạn / đã trả đồ). */
  overdueDays?: number;
  overdueFeePerDay?: number;
  /** Phí quá hạn = overdueDays × overdueFeePerDay. */
  overdueAmount?: number;
  paymentMethod: string;
  /** Hạn giữ chỗ chờ thanh toán (ISO). Đơn QR chưa trả tiền quá hạn này sẽ tự huỷ. */
  paymentDueAt?: string | null;
  paidPaymentMethod?: string | null;
  note: string | null;
  deliveryAddressId?: string | null;
  deliveryAddress?: Omit<CustomerAddress, "isDefault" | "createdAt"> | null;
  deliverySnapshot?: DeliveryAddressSnapshot | null;
  createdAt: string;
  items: BookingItem[];
  accessories?: BookingAccessoryItem[];
  handover?: BookingHandover | null;
  returnEvidence?: {
    images: string[];
    customerSubmittedAt: string | null;
    carrierName: string | null;
    trackingCode: string | null;
    note: string | null;
    receivedAt: string | null;
    packageReceipt?: ReturnPackageReceipt | null;
  } | null;
  exchangeReturnEvidence?: {
    images: string[];
    customerSubmittedAt: string | null;
    carrierName: string | null;
    trackingCode: string | null;
    note: string | null;
    receivedAt: string | null;
    packageReceipt?: ReturnPackageReceipt | null;
  } | null;
  exchangeOldItem?: {
    complaintId: string;
    garmentName: string;
    sizeLabel: string | null;
    assetCode: string | null;
    imageUrl: string | null;
    swapped?: boolean;
  } | null;
  exchangeHistory?: Array<{
    complaintId: string;
    category: string;
    status: string;
    faultParty: string;
    resolvedNote: string | null;
    createdAt: string | null;
    resolvedAt: string | null;
    swapped: boolean;
    oldItem: {
      garmentName: string;
      sizeLabel: string | null;
      assetCode: string | null;
      imageUrl: string | null;
    } | null;
    newItem?: {
      garmentName: string;
      sizeLabel: string | null;
    } | null;
  }>;
  deliveredAt?: string | null;
  confirmedAt?: string | null;
  complaints?: Array<{
    id: string;
    category: string;
    status: string;
    resolutionOption: string;
    faultParty: string;
    resolvedNote: string | null;
    createdAt: string | null;
  }>;
  inspectionSummaries?: Array<{
    id: string;
    status: string;
    completedAt: string | null;
    penaltyTotal: number;
  }>;
};

export type AvailabilityResponse = {
  garmentSizeId: string;
  available: boolean;
  availableCount: number;
  totalAssets: number;
};

// ---------- Booking API functions ----------

export async function checkAvailability(garmentSizeId: string, startDate: string, endDate: string) {
  return apiRequest<AvailabilityResponse>("/bookings/check-availability", {
    method: "POST",
    body: JSON.stringify({ garmentSizeId, startDate, endDate }),
  });
}

export type AccessoryAvailabilityResponse = {
  accessoryId: string;
  available: boolean;
  availableCount: number;
  totalAssets: number;
};

export async function checkAccessoryAvailability(
  accessoryId: string,
  startDate: string,
  endDate: string,
  quantity = 1,
) {
  return apiRequest<AccessoryAvailabilityResponse>("/bookings/check-accessory-availability", {
    method: "POST",
    body: JSON.stringify({ accessoryId, startDate, endDate, quantity }),
  });
}

export type AvailabilityCalendarDay = {
  date: string;
  available: boolean;
  availableCount: number;
  capacity: number;
};

export async function getSizeAvailabilityCalendar(garmentSizeId: string, fromDate: string, toDate: string) {
  return apiRequest<{ garmentSizeId: string; capacity: number; days: AvailabilityCalendarDay[] }>(
    "/bookings/availability-calendar",
    {
      method: "POST",
      body: JSON.stringify({ garmentSizeId, fromDate, toDate }),
    },
  );
}

export async function createBooking(payload: {
  garmentSizeIds: string[];
  startDate: string;
  endDate: string;
  pickupMethod?: PickupMethod;
  deliveryAddressId?: string;
  shippingFee?: number;
  note?: string;
  paymentMethod?: "cash" | "qr_code";
  voucherCode?: string;
  accessories?: BookingAccessorySelection[];
}) {
  return apiRequest<BookingResponse>("/bookings", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

// ---------- Payment API functions ----------

export type PaymentLinkResponse = {
  checkoutUrl: string;
  qrCode: string;
  orderCode: number;
  amount: number;
};

export type PaymentStatusResponse = {
  status: string;
  paid: boolean;
  paidAt?: string;
  orderCode?: string;
  /** Trạng thái hiện tại của đơn (vd. "cancelled" khi hệ thống đã tự huỷ vì quá hạn). */
  bookingStatus?: string;
  /** Hạn giữ chỗ/thanh toán (ISO). Quá hạn mà chưa trả tiền thì đơn tự huỷ. */
  paymentDueAt?: string | null;
};

export async function createPaymentLink(bookingId: string) {
  return apiRequest<PaymentLinkResponse>("/payments/create-link", {
    method: "POST",
    body: JSON.stringify({ bookingId }),
  });
}

// ── Gia hạn thuê (khách tự gia hạn, trả phí qua PayOS) ─────────────────────

export type ExtensionQuoteResponse = {
  previousEndDate: string;
  newEndDate: string;
  extraDays: number;
  amount: number;
  memberDiscount: number;
  lines: Array<{ label: string; amount: number }>;
  /** true: ngày gia hạn trùng đơn đã đặt trước → chỉ gửi yêu cầu cho cửa hàng duyệt. */
  requiresReview?: boolean;
  conflicts?: Array<{ name: string; reason: string }>;
};

export type ExtensionStatus = "pending" | "applied" | "expired" | "cancelled" | "failed" | "awaiting_review" | "rejected";

export type BookingExtensionResponse = {
  id: string;
  bookingId: string;
  previousEndDate: string;
  newEndDate: string;
  extraDays: number;
  amount: number;
  status: ExtensionStatus;
  checkoutUrl: string | null;
  expiresAt: string;
  appliedAt: string | null;
  note: string | null;
  createdAt: string;
  paid?: boolean;
  reviewReason?: string | null;
  reviewNote?: string | null;
  reviewedAt?: string | null;
};

export type ExtensionLinkResponse = {
  extensionId: string;
  amount: number;
  previousEndDate: string;
  newEndDate: string;
  expiresAt: string;
  checkoutUrl: string | null;
  /** true khi phí = 0 và đã gia hạn ngay. */
  applied: boolean;
  /** true khi đã gửi yêu cầu cho Quản lý duyệt (trùng đơn đặt trước), chưa thu tiền. */
  requiresReview?: boolean;
};

export async function getExtensionQuote(bookingId: string, days: number) {
  return apiRequest<ExtensionQuoteResponse>(`/bookings/${bookingId}/extension-quote?days=${days}`, { cache: "no-store" });
}

export async function getBookingExtensions(bookingId: string) {
  return apiRequest<BookingExtensionResponse[]>(`/bookings/${bookingId}/extensions`, { cache: "no-store" });
}

export async function createExtensionPayment(bookingId: string, days: number) {
  return apiRequest<ExtensionLinkResponse>("/payments/extension-link", {
    method: "POST",
    body: JSON.stringify({ bookingId, days }),
  });
}

export async function getExtensionStatus(extensionId: string) {
  return apiRequest<BookingExtensionResponse>(`/payments/extensions/${extensionId}/status`, { cache: "no-store" });
}

// ── Quản lý duyệt gia hạn trùng đơn đặt trước ──

export type ExtensionReviewItem = BookingExtensionResponse & {
  bookingCode: string;
  bookingStatus: string;
  customerName: string | null;
  customerPhone: string | null;
  rentalStartDate: string;
  rentalEndDate: string;
  garments: Array<{ name: string; sizeLabel: string | null; assetCode: string | null }>;
  /** null khi yêu cầu đã đóng; [] = kho đã đủ để duyệt. */
  liveConflicts: Array<{ name: string; reason: string }> | null;
  canApprove: boolean;
  conflictingBookings: Array<{
    bookingId: string;
    bookingCode: string;
    status: string;
    customerName: string | null;
    rentalStartDate: string;
    rentalEndDate: string;
    createdAt: string;
    garmentName: string;
    sizeLabel: string | null;
    assetCode: string | null;
  }>;
};

export async function listExtensionReviews(status: "awaiting_review" | "reviewed" = "awaiting_review") {
  return apiRequest<ExtensionReviewItem[]>(`/bookings/staff/extension-reviews?status=${status}`, { cache: "no-store" });
}

export async function approveExtensionReview(extensionId: string, note?: string) {
  return apiRequest<{ extensionId: string; status: string; checkoutUrl: string | null; expiresAt: string }>(
    `/payments/extensions/${extensionId}/approve`,
    { method: "POST", body: JSON.stringify(note ? { note } : {}) },
  );
}

export async function rejectExtensionReview(extensionId: string, note?: string) {
  return apiRequest<{ extensionId: string; status: string }>(
    `/bookings/staff/extension-reviews/${extensionId}/reject`,
    { method: "POST", body: JSON.stringify(note ? { note } : {}) },
  );
}

export async function cancelPendingExtension(bookingId: string) {
  return apiRequest<{ extensionId: string; cancelled: boolean }>(`/bookings/${bookingId}/extensions/cancel`, { method: "PATCH" });
}

export async function getPaymentStatus(bookingId: string) {
  return apiRequest<PaymentStatusResponse>(`/payments/${bookingId}/status`);
}

export async function getMyBookings() {
  return apiRequest<BookingResponse[]>("/bookings/me");
}

export async function getBooking(id: string) {
  return apiRequest<BookingResponse>(`/bookings/${id}?_t=${Date.now()}`, { cache: "no-store" });
}

export async function cancelBooking(id: string) {
  return apiRequest<BookingResponse>(`/bookings/${id}/cancel`, { method: "PATCH" });
}

export async function confirmBookingHandover(id: string, payload: ConfirmHandoverPayload) {
  return apiRequest<BookingResponse>(`/bookings/${id}/confirm-handover`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function recoverBookingHandover(id: string, payload: HandoverRecoveryPayload) {
  return apiRequest<BookingResponse>(`/bookings/${id}/recover-handover`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function markBookingDelivered(id: string, payload: DispatchDeliveryPayload) {
  return apiRequest<BookingResponse>(`/bookings/${id}/mark-delivered`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export type ReturnPackageCondition = "intact" | "damaged" | "tampered" | "in_person";

export type ReturnPackageReceipt = {
  condition: ReturnPackageCondition;
  conditionLabel: string;
  /** true khi kiện về móp/rách hoặc có dấu hiệu bị mở — nghi lỗi vận chuyển. */
  suspicious: boolean;
  images: string[];
  checkedAt: string | null;
};

export type MarkReturnedPayload = {
  note?: string;
  /** Bắt buộc với đơn giao tận nơi: biên bản nhận kiện trả. */
  packageCondition?: ReturnPackageCondition;
  packageImages?: string[];
};

export async function markBookingReturned(id: string, payload: MarkReturnedPayload | string = {}) {
  const body = typeof payload === "string" ? { note: payload } : payload;
  return apiRequest<BookingResponse>(`/bookings/${id}/mark-returned`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}

export async function confirmBookingExchangeReturn(id: string, payload: MarkReturnedPayload | string = {}) {
  const body = typeof payload === "string" ? { note: payload } : payload;
  return apiRequest<BookingResponse>(`/bookings/${id}/confirm-exchange-return`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}

export type SubmitReturnEvidencePayload = {
  returnImages: string[];
  carrierName?: string;
  trackingCode?: string;
  note?: string;
};

export async function submitBookingReturnEvidence(id: string, payload: SubmitReturnEvidencePayload) {
  return apiRequest<BookingResponse>(`/bookings/${id}/submit-return`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export type ComplaintCategory =
  | "delivery_mismatch"
  | "delivery_damage"
  | "not_liked"
  | "penalty_dispute"
  | "refund_issue"
  | "other";

export type ComplaintResolutionOption = "exchange" | "return_refund" | "penalty_review" | "none";

export type BookingComplaintResponse = {
  id: string;
  bookingId: string;
  customerId: string;
  customerName: string | null;
  customerPhone: string | null;
  inspectionSessionId: string | null;
  category: ComplaintCategory;
  faultParty: "shop" | "customer" | "carrier" | "pending";
  resolutionOption: ComplaintResolutionOption;
  status: "open" | "awaiting_return" | "under_review" | "resolved" | "rejected";
  description: string;
  evidenceImages: string[];
  deadlineAt: string | null;
  resolvedBy: string | null;
  resolverName: string | null;
  resolvedNote: string | null;
  resolvedAt: string | null;
  createdAt: string;
  updatedAt: string;
  bookingSummary?: {
    id: string;
    status: string;
    pickupMethod: string;
    rentalTotal: number;
    depositTotal: number;
    shippingFee: number;
    penaltyTotal: number;
    totalPaid?: number;
    refundIfShopFault?: number;
    refundIfCustomerFault?: number;
    deliveredAt?: string | null;
  confirmedAt?: string | null;
    conditionBeforeRental?: string | null;
    items?: Array<{
      id: string;
      garmentName: string;
      sizeLabel: string | null;
      assetCode: string | null;
      imageUrl: string | null;
      depositAmount: number;
    }>;
    layer1HandoverImages?: string[];
    exchangeComparison?: {
      swapped: boolean;
      oldItem: {
        garmentName: string;
        sizeLabel: string | null;
        assetCode: string | null;
      };
      newItem?: {
        garmentName: string;
        sizeLabel: string | null;
        assetCode: string | null;
      } | null;
      chargeAmount: number;
      creditAmount: number;
    } | null;
    layer2ReturnEvidence?: {
      images: string[];
      customerSubmittedAt: string | null;
      carrierName: string | null;
      trackingCode: string | null;
      note: string | null;
    } | null;
    /** Lớp 2.5 — biên bản nhận kiện CHƯA MỞ do shop lập khi nhận từ vận chuyển. */
    packageReceipt?: ReturnPackageReceipt | null;
    layer3Inspections?: Array<{
      id: string;
      status: string;
      garmentName: string;
      assetCode: string | null;
      completedAt: string | null;
      photos: Array<{ id: string; imageUrl: string; photoType: string; note: string | null }>;
      findings: Array<{ id: string; findingType: string; severity: string; description: string | null; penaltyAmount: number }>;
    }>;
    refunds?: Array<{
      id: string;
      amount: number;
      status: string;
      refundMethod: string;
      bankName: string | null;
      bankAccountNumber: string | null;
      bankAccountHolder: string | null;
      proofImageUrl: string | null;
      reason: string | null;
      createdAt: string | null;
    }>;
    returnImages: string[];
  } | null;
};

export type CreateBookingComplaintPayload = {
  category: ComplaintCategory;
  resolutionOption?: ComplaintResolutionOption;
  inspectionSessionId?: string;
  description: string;
  evidenceImages?: string[];
};

export type ResolveBookingComplaintPayload = {
  action:
    | "approve_exchange"
    | "confirm_exchange_return"
    | "approve_return_refund"
    | "mark_awaiting_return"
    | "adjust_penalty"
    | "resolve_note_only"
    | "reject";
  faultParty: "shop" | "customer" | "carrier";
  bookingItemId?: string;
  adjustedPenaltyTotal?: number;
  resolvedNote: string;
};

export async function createBookingComplaint(bookingId: string, payload: CreateBookingComplaintPayload) {
  return apiRequest<BookingComplaintResponse>(`/bookings/${bookingId}/complaints`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function getBookingComplaints(bookingId: string) {
  return apiRequest<BookingComplaintResponse[]>(`/bookings/${bookingId}/complaints`);
}

export async function getStaffComplaints(params?: { status?: string; q?: string }) {
  const sp = new URLSearchParams();
  if (params?.status) sp.set("status", params.status);
  if (params?.q) sp.set("q", params.q);
  const qs = sp.toString();
  return apiRequest<BookingComplaintResponse[]>(`/bookings/staff/complaints${qs ? `?${qs}` : ""}`);
}

export async function resolveStaffComplaint(complaintId: string, payload: ResolveBookingComplaintPayload) {
  return apiRequest<BookingComplaintResponse>(`/bookings/staff/complaints/${complaintId}/resolve`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

// ---------- Staff Booking types ----------

export type StaffRefundSummary = {
  id: string;
  amount: number;
  status: string;
  refundMethod: "cash" | "bank_transfer" | string;
  bankName?: string | null;
  bankAccountNumber?: string | null;
  bankAccountHolder?: string | null;
  bankDetailsComplete?: boolean;
  createdAt: string;
  updatedAt: string;
};

export type StaffBookingResponse = BookingResponse & {
  customerName: string | null;
  customerPhone: string | null;
  customerEmail?: string | null;
  allAssignedAssetsInspected?: boolean;
  exchangePendingAssets?: BookingItem[];
  /** Σ credit đổi mẫu/bỏ món còn treo, đã gộp vào số hoàn cọc (§11). */
  accruedCreditTotal?: number;
  /**
   * Đơn đã bị huỷ/từ chối: số hoàn = toàn bộ tiền đã thực thu − các phiếu hoàn
   * đã tạo. `null` với đơn hoàn cọc thường (dùng cọc + credit − phạt).
   */
  cancellationRefund?: {
    paidTotal: number;
    coveringRefundsTotal: number;
  } | null;
  refunds?: StaffRefundSummary[];
};

// ---------- Staff Booking API functions ----------

export interface StaffOverviewResponse {
  metrics: {
    pendingConfirmation: number;
    deliveringToday: number;
    returnToday: number;
    overdue: number;
    pendingInspection: number;
  };
  statusCounts: {
    pending_confirmation: number;
    confirmed: number;
    awaiting_payment: number;
    paid: number;
    preparing: number;
    ready_for_pickup: number;
    delivering: number;
    renting: number;
    returned: number;
    inspection_pending: number;
    completed: number;
    cancelled: number;
    rejected: number;
    overdue: number;
    refund_pending: number;
    total: number;
  };
  assetStatus: {
    available: number;
    reserved?: number;
    rented?: number;
    renting: number;
    laundryMaintenance: number;
    damagedPending: number;
    total: number;
  };
  todaySchedule: Array<{
    id: string;
    bookingCode: string;
    customerName: string;
    customerPhone: string;
    type: "pickup" | "delivery" | "return";
    timeLabel: string;
    status: string;
    pickupMethod: string;
    addressSnippet?: string;
    itemCount: number;
    rentalStartDate?: string;
    rentalEndDate?: string;
    createdAt?: string;
  }>;
  taskQueue: Array<{
    id: string;
    bookingId?: string;
    priority: "P0" | "P1" | "P2" | "P3";
    title: string;
    description: string;
    actionLabel: string;
    targetTab: "pending" | "all" | "inspection" | "refunds";
    targetStatus?: string;
    bookingCode?: string;
  }>;
  alerts: Array<{
    id: string;
    severity: "warning" | "danger" | "info";
    message: string;
    bookingCode?: string;
  }>;
}

export async function getStaffDashboardOverview(params?: {
  schedulePeriod?: "today" | "month" | "year" | "custom";
  scheduleFrom?: string;
  scheduleTo?: string;
}) {
  const qs = new URLSearchParams();
  if (params?.schedulePeriod) qs.set("schedulePeriod", params.schedulePeriod);
  if (params?.scheduleFrom) qs.set("scheduleFrom", params.scheduleFrom);
  if (params?.scheduleTo) qs.set("scheduleTo", params.scheduleTo);
  const query = qs.toString();
  return apiRequest<StaffOverviewResponse>(`/bookings/staff/overview${query ? `?${query}` : ""}`);
}

export async function getStaffPendingBookings() {
  return apiRequest<StaffBookingResponse[]>("/bookings/staff/pending");
}

export async function getBookingsNeedingAssets() {
  return apiRequest<StaffBookingResponse[]>("/bookings/staff/assets-needed");
}

export async function getStaffAllBookings(params?: { search?: string; status?: string; cursor?: string; limit?: number }) {
  const qs = new URLSearchParams();
  if (params?.search) qs.set("search", params.search);
  if (params?.status) qs.set("status", params.status);
  if (params?.cursor) qs.set("cursor", params.cursor);
  if (params?.limit) qs.set("limit", String(params.limit));
  const query = qs.toString();
  const res = await apiRequest<{ data: StaffBookingResponse[]; nextCursor: string | null }>(
    `/bookings/staff/all${query ? `?${query}` : ""}`,
  );
  // Unwrap paginated response for backward compatibility with existing callers
  if (res.success && res.data) {
    return { ...res, data: res.data.data, nextCursor: res.data.nextCursor };
  }
  return { ...res, data: undefined as StaffBookingResponse[] | undefined, nextCursor: null };
}

export async function advanceBookingStatus(id: string, status: string, note?: string) {
  return apiRequest<BookingResponse>(`/bookings/${id}/status`, {
    method: "PATCH",
    body: JSON.stringify({ status, ...(note ? { note } : {}) }),
  });
}

export async function markBookingPaid(
  id: string,
  paymentMethod: string,
  note?: string,
) {
  return apiRequest<BookingResponse>(`/bookings/${id}/mark-paid`, {
    method: "PATCH",
    body: JSON.stringify({ paymentMethod, ...(note ? { note } : {}) }),
  });
}

export async function getStaffReturnBookings() {
  return apiRequest<StaffBookingResponse[]>("/bookings/staff/returns");
}

// ---------- Inspection types ----------

export type InspectionAsset = {
  id: string;
  assetCode: string;
  status: string;
  conditionNote: string | null;
  purchaseCost?: number | null;
  garment: {
    id: string;
    name: string;
    sizeLabel: string | null;
  };
};

export type InspectionBooking = {
  id: string;
  status: string;
  customerName: null;
  rentalStartDate: string;
  rentalEndDate: string;
  items: {
    id: string;
    garmentId: string;
    garmentName: string | null;
    sizeLabel: string | null;
    assetCode: string | null;
  }[];
};

export type InspectionFindingResponse = {
  id: string;
  findingType: string;
  severity: string;
  description: string | null;
  penaltyAmount: number;
  createdAt: string;
};

export type InspectionPhotoResponse = {
  id: string;
  imageUrl: string;
  photoType?: string;
  note: string | null;
  aiAnalysis?: any;
  createdAt: string;
};

export type AiInspectionFindingSuggestion = {
  findingType: string;
  severity: "low" | "medium" | "high" | "severe";
  description: string;
  suggestedPenalty: number;
};

export type AiInspectionComparisonResult = {
  overallCondition: "excellent" | "good" | "minor_damage" | "major_damage" | "severely_damaged";
  conditionScore: number;
  summary: string;
  recommendedAction: "laundry" | "maintenance" | "damaged";
  actionReason: string;
  detectedIssues: AiInspectionFindingSuggestion[];
  totalSuggestedPenalty: number;
  garmentValue?: number;
  confidence: number;
  beforePhotosAnalyzed: number;
  afterPhotosAnalyzed: number;
};

export type InspectionSessionResponse = {
  id: string;
  bookingId: string;
  garmentAssetId: string;
  status: string;
  note: string | null;
  aiComparisonResult?: AiInspectionComparisonResult | null;
  aiComparedAt?: string | null;
  handoverImages?: string[];
  customerReturnEvidence?: {
    images: string[];
    customerSubmittedAt: string | null;
    carrierName: string | null;
    trackingCode: string | null;
    note: string | null;
  } | null;
  conditionBeforeRental?: string | null;
  createdAt: string;
  completedAt: string | null;
  inspector: {
    id: string;
    fullName: string;
  } | null;
  asset: InspectionAsset;
  booking: InspectionBooking;
  findings: InspectionFindingResponse[];
  photos: InspectionPhotoResponse[];
};

// ---------- Inspection API functions ----------

export async function getBookingInspections(bookingId: string) {
  return apiRequest<InspectionSessionResponse[]>(`/inspections/booking/${bookingId}`);
}

export async function getInspectionSession(sessionId: string) {
  return apiRequest<InspectionSessionResponse>(`/inspections/${sessionId}`);
}

export async function getCustomerBookingInspections(bookingId: string) {
  return apiRequest<InspectionSessionResponse[]>(`/inspections/customer/booking/${bookingId}`);
}

export async function createInspectionSession(payload: {
  bookingId: string;
  garmentAssetId: string;
  note?: string;
}) {
  return apiRequest<InspectionSessionResponse>("/inspections", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export interface DamageFeeEntry {
  label: string;
  amount?: number | null;
  pct?: number | null;
  tiers?: number[] | null;
  severity: "low" | "medium" | "high" | "severe";
}

export async function getDamageFeeTable() {
  return apiRequest<DamageFeeEntry[]>("/inspections/damage-fee-table");
}

export async function updateDamageFeeTable(entries: DamageFeeEntry[]) {
  return apiRequest<DamageFeeEntry[]>("/inspections/damage-fee-table", {
    method: "PATCH",
    body: JSON.stringify({ entries }),
  });
}

export async function addInspectionFinding(
  sessionId: string,
  payload: {
    findingType: string;
    severity?: string;
    description?: string;
    penaltyAmount?: number;
  },
) {
  return apiRequest<InspectionFindingResponse>(`/inspections/${sessionId}/findings`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function deleteInspectionFinding(
  sessionId: string,
  findingId: string,
) {
  return apiRequest<{ message: string; findingId: string }>(
    `/inspections/${sessionId}/findings/${findingId}`,
    {
      method: "DELETE",
    },
  );
}

export async function addInspectionPhoto(
  sessionId: string,
  payload: {
    imageUrl: string;
    photoType?: string;
    note?: string;
  },
) {
  return apiRequest<InspectionPhotoResponse>(`/inspections/${sessionId}/photos`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function deleteInspectionPhoto(
  sessionId: string,
  photoId: string,
) {
  return apiRequest<{ message: string; photoId: string }>(
    `/inspections/${sessionId}/photos/${photoId}`,
    {
      method: "DELETE",
    },
  );
}

export async function compareInspectionSessionWithAi(
  sessionId: string,
  payload?: { afterImageUrls?: string[] },
) {
  return apiRequest<{
    aiComparisonResult: AiInspectionComparisonResult;
    session: InspectionSessionResponse;
  }>(`/inspections/${sessionId}/ai-compare`, {
    method: "POST",
    body: JSON.stringify(payload ?? {}),
  });
}

export async function applyAiInspectionFindings(sessionId: string) {
  return apiRequest<{
    appliedCount: number;
    session: InspectionSessionResponse;
  }>(`/inspections/${sessionId}/ai-apply-findings`, {
    method: "POST",
  });
}

export async function completeInspection(
  sessionId: string,
  payload: {
    finalAssetStatus: string;
    note?: string;
  },
) {
  return apiRequest<InspectionSessionResponse>(`/inspections/${sessionId}/complete`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export async function overrideInspectionPenalty(
  sessionId: string,
  payload: {
    findings?: { id: string; penaltyAmount: number; description?: string }[];
    totalPenaltyOverride?: number;
    reason: string;
  },
) {
  return apiRequest<InspectionSessionResponse>(`/inspections/${sessionId}/override-penalty`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

// ---------- Manager: duyệt / từ chối phạt ----------

export type PendingApprovalEntry = InspectionSessionResponse & {
  depositAmount: number;
  totalPenalty: number;
  penaltyRatio: number;
  garmentValue?: number;
  finalAssetStatus: string;
  customerName: string | null;
};

/** Lấy danh sách biên bản kiểm tra chờ manager duyệt (phạt > 30% cọc) */
export async function getInspectionsPendingApproval() {
  return apiRequest<PendingApprovalEntry[]>("/inspections/pending-approval");
}

/** Manager duyệt phạt — có thể điều chỉnh mức từng finding */
export async function managerApproveInspection(
  sessionId: string,
  payload: {
    findings?: { id: string; penaltyAmount: number; description?: string }[];
    totalPenaltyOverride?: number;
    note: string;
  },
) {
  return apiRequest<InspectionSessionResponse>(`/inspections/${sessionId}/manager-approve`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

/** Manager từ chối phạt — huỷ penalty, complete không trừ tiền */
export async function managerRejectInspection(
  sessionId: string,
  payload: { reason: string },
) {
  return apiRequest<InspectionSessionResponse>(`/inspections/${sessionId}/manager-reject`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}



export type AvailableAsset = {
  id: string;
  assetCode: string;
  status: string;
  conditionNote: string | null;
};

// ---------- Asset API functions ----------

export async function getAvailableAssets(garmentId: string, garmentSizeId?: string, bookingId?: string) {
  const params = new URLSearchParams();
  if (garmentSizeId) params.set("garmentSizeId", garmentSizeId);
  if (bookingId) params.set("bookingId", bookingId);
  const query = params.size ? `?${params.toString()}` : "";
  return apiRequest<AvailableAsset[]>(`/garments/${garmentId}/assets/available${query}`);
}

export async function assignAssetToBookingItem(
  bookingId: string,
  itemId: string,
  garmentAssetId: string,
) {
  return apiRequest<BookingResponse>(`/bookings/${bookingId}/items/${itemId}/assign-asset`, {
    method: "PATCH",
    body: JSON.stringify({ garmentAssetId }),
  });
}

export type AutoAssignResult = {
  bookingId: string;
  /** Mã tài sản hệ thống vừa gán (trang phục + phụ kiện). */
  assigned: string[];
  missingItems: number;
  missingAccessories: number;
  complete: boolean;
};

/** Hệ thống tự chọn áo/phụ kiện thật phù hợp nhất (ít hao mòn, không nối đuôi sát lịch) và gán cho đơn. */
export async function autoAssignBookingAssets(bookingId: string) {
  return apiRequest<AutoAssignResult>(`/bookings/${bookingId}/auto-assign`, { method: "POST" });
}

export async function assignAccessoryAssetToBookingItem(
  bookingId: string,
  accessoryItemId: string,
  accessoryAssetId: string,
) {
  return apiRequest<BookingResponse>(`/bookings/${bookingId}/accessories/${accessoryItemId}/assign-asset`, {
    method: "PATCH",
    body: JSON.stringify({ accessoryAssetId }),
  });
}

export async function inspectBookingAccessory(
  bookingId: string,
  accessoryItemId: string,
  payload: {
    conditionStatus: "good" | "laundry" | "maintenance" | "damaged" | "lost";
    note?: string;
    penaltyAmount?: number;
    imageUrls?: string[];
  },
) {
  return apiRequest<BookingResponse>(`/bookings/${bookingId}/accessories/${accessoryItemId}/inspect`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export type ProcessingNextBooking = {
  bookingId: string;
  bookingCode: string;
  rentalStartDate: string;
  rentalEndDate: string;
  status: string;
  customerName: string | null;
  daysUntilStart: number;
};

export type ProcessingFindingSummary = {
  id: string;
  findingType: string;
  severity: string;
  description: string | null;
  penaltyAmount: number;
};

export type ProcessingPhotoSummary = {
  id: string;
  imageUrl: string;
  photoType: string;
  note: string | null;
};

export type AccessoryProcessingItem = {
  id: string;
  accessoryId: string;
  accessoryName: string;
  category?: string | null;
  material?: string | null;
  imageUrl?: string | null;
  assetCode: string;
  status: string;
  conditionNote: string | null;
  conditionImages?: string[];
  penaltyAmount?: number;
  inspectedAt?: string | null;
  inspectorName?: string | null;
  purchaseCost: number;
  bookingId: string | null;
  bookingCode?: string | null;
  bookingStatus: string | null;
  customerName?: string | null;
  customerPhone?: string | null;
  rentalStartDate?: string | null;
  rentalEndDate?: string | null;
  nextBooking?: ProcessingNextBooking | null;
  updatedAt: string;
};

export async function getAccessoriesProcessing() {
  return apiRequest<AccessoryProcessingItem[]>("/accessories/processing/assets");
}

export async function getStaffBooking(id: string) {
  return apiRequest<StaffBookingResponse>(`/bookings/staff/${id}`);
}

export async function getStaffCompletedRefundBookings() {
  return apiRequest<StaffBookingResponse[]>("/bookings/staff/completed-refunds");
}

// ---------- Refund types ----------

export type RefundResponse = {
  id: string;
  bookingId: string;
  amount: number;
  status: string;
  refundMethod: string;
  reason: string | null;
  bankName: string | null;
  bankAccountNumber: string | null;
  bankAccountHolder: string | null;
  bankDetailsComplete: boolean;
  proofImageUrl: string | null;
  createdAt: string;
  updatedAt: string;
  booking: {
    id: string;
    depositTotal: number;
    penaltyTotal: number;
    pickupMethod: string;
    customerId: string | null;
    customerName: string | null;
    customerPhone: string | null;
    items?: Array<{
      id: string;
      garmentName: string | null;
      sizeLabel: string | null;
      imageUrl: string | null;
    }>;
  };
  processedBy: string | null;
};

export type RefundCalculationResponse = {
  bookingId: string;
  depositTotal: number;
  penaltyTotal: number;
  refundAmount: number;
};

export type CustomerRefundResponse = {
  id: string;
  bookingId: string;
  amount: number;
  status: string;
  refundMethod: string;
  reason: string | null;
  bankName: string | null;
  bankAccountNumber: string | null;
  bankAccountHolder: string | null;
  bankDetailsComplete: boolean;
  proofImageUrl: string | null;
  createdAt: string;
  updatedAt: string;
};

// ---------- Refund API functions ----------

export async function calculateRefund(bookingId: string) {
  return apiRequest<RefundCalculationResponse>(`/refunds/calculate/${bookingId}`, {
    method: "POST",
  });
}

export async function createRefund(payload: {
  bookingId: string;
  refundMethod: "cash" | "bank_transfer";
  reason?: string;
  bankName?: string;
  bankAccountNumber?: string;
  bankAccountHolder?: string;
}) {
  return apiRequest<RefundResponse>("/refunds", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function updateRefundDetails(
  refundId: string,
  payload: {
    bankName: string;
    bankAccountNumber: string;
    bankAccountHolder: string;
  },
) {
  return apiRequest<RefundResponse>(`/refunds/${refundId}/details`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export async function approveRefund(
  refundId: string,
  payload: {
    status: "refunded" | "partially_refunded";
    proofImageUrl?: string;
    note?: string;
  },
) {
  return apiRequest<RefundResponse>(`/refunds/${refundId}/approve`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

// Huỷ một yêu cầu hoàn cọc đang chờ duyệt (vd số tiền không còn khớp do phạt đổi)
export async function rejectRefund(refundId: string, reason?: string) {
  return apiRequest<{ id: string; status: string }>(`/refunds/${refundId}/reject`, {
    method: "PATCH",
    body: JSON.stringify({ reason }),
  });
}

// Đơn chờ hoàn cọc nhưng phạt >= cọc → đóng đơn về hoàn tất, không tạo refund
export async function closeBookingWithoutRefund(bookingId: string) {
  return apiRequest<{ bookingId: string; status: string }>(`/refunds/close-without-refund/${bookingId}`, {
    method: "POST",
  });
}

export async function getPendingStaffRefunds() {
  return apiRequest<RefundResponse[]>("/refunds/staff/pending");
}

export async function getPendingManagerRefunds() {
  return apiRequest<RefundResponse[]>("/refunds/manager/pending");
}

export async function getBookingRefunds(bookingId: string) {
  return apiRequest<RefundResponse[]>(`/refunds/booking/${bookingId}`);
}

export async function getRefund(id: string) {
  return apiRequest<RefundResponse>(`/refunds/${id}`);
}

export async function getCustomerRefund(bookingId: string) {
  return apiRequest<CustomerRefundResponse[]>(`/refunds/customer/booking/${bookingId}`);
}

// ---------- Financial Dashboard types ----------

export type FinancialSummaryResponse = {
  rentalRevenue: number;
  depositReceived: number;
  depositHeld: number;
  depositHeldCount: number;
  refundedDeposit: number;
  damageDeduction: number;
  forfeitedDeposit: number;
  totalTransactions: number;
  totalBookings: number;
  paidBookings: number;
  unpaidBookings: number;
};

export type RevenueByDayResponse = {
  date: string;
  rentalRevenue: number;
  depositReceived: number;
}[];

export type RevenueByPaymentMethodResponse = {
  paymentMethod: string;
  rentalRevenue: number;
  depositReceived: number;
  refundedAmount: number;
  transactionCount: number;
}[];

export type DepositListItem = {
  bookingId: string;
  customerId: string;
  customerName: string | null;
  customerPhone: string | null;
  originalDeposit: number;
  refundedAmount: number;
  damageDeduction: number;
  forfeitedAmount: number;
  remainingAmount: number;
  status: string;
  bookingStatus: string;
  createdAt: string;
  updatedAt: string;
  refunds: Array<{
    id: string;
    amount: number;
    status: string;
    reason: string | null;
    refundMethod: string;
    processedBy: string | null;
    createdAt: string;
    updatedAt: string;
  }>;
  penalties: Array<{
    id: string;
    amount: number;
    reason: string;
    createdBy: string | null;
    createdAt: string;
  }>;
};

export type DepositDetailResponse = {
  bookingId: string;
  customer: {
    id: string;
    name: string | null;
    phone: string | null;
    email: string | null;
  };
  originalDeposit: number;
  refundedAmount: number;
  damageDeduction: number;
  forfeitedAmount: number;
  remainingAmount: number;
  status: string;
  bookingStatus: string;
  items: Array<{
    id: string;
    garmentName: string | null;
    sizeLabel: string | null;
    imageUrl: string | null;
  }>;
  history: Array<{
    action: string;
    amount: number;
    reason: string | null;
    processedBy: string | null;
    processedAt: string;
  }>;
  createdAt: string;
  updatedAt: string;
};

export type FinancialTransactionItem = {
  id: string;
  bookingId: string | null;
  customerName: string | null;
  type: string;
  rawType: string;
  amount: number;
  method: string | null;
  status: string;
  note: string | null;
  createdAt: string;
  processedBy: string | null;
};

export type FinancialTransactionsResponse = {
  items: FinancialTransactionItem[];
  total: number;
  page: number;
  limit: number;
};

export type ReconciliationResponse = {
  period: { start: string; end: string };
  rentalRevenue: number;
  depositReceived: number;
  refundedDeposit: number;
  damageDeduction: number;
  transactionCount: number;
  netCashFlow: number;
};

export type FinancialQueryParams = {
  preset?: "today" | "this_month" | "this_year" | "custom" | string;
  startDate?: string;
  endDate?: string;
  paymentMethod?: string;
  transactionStatus?: string;
  method?: string;
};

// ---------- Financial Dashboard API functions ----------

function buildFinancialQueryString(params?: FinancialQueryParams): string {
  if (!params) return "";
  const searchParams = new URLSearchParams();
  if (params.preset) searchParams.set("preset", params.preset);
  if (params.startDate) searchParams.set("startDate", params.startDate);
  if (params.endDate) searchParams.set("endDate", params.endDate);
  if (params.paymentMethod) searchParams.set("paymentMethod", params.paymentMethod);
  if (params.transactionStatus) searchParams.set("transactionStatus", params.transactionStatus);
  if (params.method) searchParams.set("method", params.method);
  const qs = searchParams.toString();
  return qs ? `?${qs}` : "";
}

export async function getFinancialSummary(params?: FinancialQueryParams) {
  return apiRequest<FinancialSummaryResponse>(`/financial/summary${buildFinancialQueryString(params)}`);
}

export async function getRevenueByDay(params?: FinancialQueryParams) {
  return apiRequest<RevenueByDayResponse>(`/financial/revenue-by-day${buildFinancialQueryString(params)}`);
}

export async function getRevenueByPaymentMethod(params?: FinancialQueryParams) {
  return apiRequest<RevenueByPaymentMethodResponse>(`/financial/revenue-by-payment-method${buildFinancialQueryString(params)}`);
}

export async function getFinancialDeposits(params?: FinancialQueryParams & { bookingId?: string; customerId?: string; status?: string }) {
  const searchParams = new URLSearchParams();
  if (params?.preset) searchParams.set("preset", params.preset);
  if (params?.startDate) searchParams.set("startDate", params.startDate);
  if (params?.endDate) searchParams.set("endDate", params.endDate);
  if (params?.bookingId) searchParams.set("bookingId", params.bookingId);
  if (params?.customerId) searchParams.set("customerId", params.customerId);
  if (params?.status) searchParams.set("status", params.status);
  const qs = searchParams.toString();
  return apiRequest<DepositListItem[]>(`/financial/deposits${qs ? `?${qs}` : ""}`);
}

export async function getDepositDetail(bookingId: string) {
  return apiRequest<DepositDetailResponse>(`/financial/deposits/${bookingId}`);
}

export async function getFinancialTransactions(params?: FinancialQueryParams & { page?: number; limit?: number }) {
  const searchParams = new URLSearchParams();
  if (params?.preset) searchParams.set("preset", params.preset);
  if (params?.startDate) searchParams.set("startDate", params.startDate);
  if (params?.endDate) searchParams.set("endDate", params.endDate);
  if (params?.transactionStatus) searchParams.set("transactionStatus", params.transactionStatus);
  if (params?.method) searchParams.set("method", params.method);
  if (params?.page) searchParams.set("page", String(params.page));
  if (params?.limit) searchParams.set("limit", String(params.limit));
  const qs = searchParams.toString();
  return apiRequest<FinancialTransactionsResponse>(`/financial/transactions${qs ? `?${qs}` : ""}`);
}

export async function getReconciliation(params?: FinancialQueryParams) {
  return apiRequest<ReconciliationResponse>(`/financial/reconciliation${buildFinancialQueryString(params)}`);
}

export type FinancialExportParams = FinancialQueryParams & {
  format?: "pdf" | "xlsx";
  from?: string;
  to?: string;
};

export async function downloadFinancialReport(
  params?: FinancialExportParams,
): Promise<{ success: boolean; filename?: string; error?: string }> {
  const searchParams = new URLSearchParams();
  if (params?.format) searchParams.set("format", params.format);
  if (params?.preset) searchParams.set("preset", params.preset);
  if (params?.from) searchParams.set("from", params.from);
  if (params?.to) searchParams.set("to", params.to);
  if (params?.startDate) searchParams.set("startDate", params.startDate);
  if (params?.endDate) searchParams.set("endDate", params.endDate);

  const qs = searchParams.toString();
  const url = `${API_BASE_URL}/financial/export${qs ? `?${qs}` : ""}`;

  const token = readStoredAccessToken();
  const headers: Record<string, string> = {};
  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }

  try {
    const res = await fetch(url, { headers });
    if (!res.ok) {
      const err = await res.json().catch(() => null);
      return {
        success: false,
        error: err?.message ?? `Xuất báo cáo thất bại (${res.status})`,
      };
    }

    const disposition = res.headers.get("content-disposition");
    let filename =
      params?.format === "xlsx"
        ? "bao-cao-tai-chinh.xlsx"
        : "bao-cao-tai-chinh.pdf";
    if (disposition && disposition.includes("filename=")) {
      const match = disposition.match(/filename="?([^";]+)"?/);
      if (match?.[1]) filename = match[1];
    }

    const blob = await res.blob();
    if (typeof window !== "undefined") {
      const blobUrl = window.URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = blobUrl;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.URL.revokeObjectURL(blobUrl);
    }

    return { success: true, filename };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      success: false,
      error: message || "Không thể kết nối đến máy chủ để tải báo cáo.",
    };
  }
}

export async function downloadHandoverSlip(
  bookingId: string,
): Promise<{ success: boolean; filename?: string; error?: string }> {
  const url = `${API_BASE_URL}/bookings/${bookingId}/export-handover-slip`;
  const token = readStoredAccessToken();
  const headers: Record<string, string> = {};
  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }

  try {
    const res = await fetch(url, { headers });
    if (!res.ok) {
      const err = await res.json().catch(() => null);
      return {
        success: false,
        error: err?.message ?? `Tải phiếu bàn giao thất bại (${res.status})`,
      };
    }

    const disposition = res.headers.get("content-disposition");
    let filename = `phieu-ban-giao-${bookingId.slice(0, 8)}.pdf`;
    if (disposition && disposition.includes("filename=")) {
      const match = disposition.match(/filename="?([^";]+)"?/);
      if (match?.[1]) filename = match[1];
    }

    const blob = await res.blob();
    if (typeof window !== "undefined") {
      const blobUrl = window.URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = blobUrl;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.URL.revokeObjectURL(blobUrl);
    }

    return { success: true, filename };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      success: false,
      error: message || "Không thể kết nối đến máy chủ để tải phiếu bàn giao.",
    };
  }
}

export async function downloadInspectionSlip(
  inspectionId: string,
): Promise<{ success: boolean; filename?: string; error?: string }> {
  const url = `${API_BASE_URL}/inspections/${inspectionId}/export-slip`;
  const token = readStoredAccessToken();
  const headers: Record<string, string> = {};
  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }

  try {
    const res = await fetch(url, { headers });
    if (!res.ok) {
      const err = await res.json().catch(() => null);
      return {
        success: false,
        error: err?.message ?? `Tải biên bản kiểm tra thất bại (${res.status})`,
      };
    }

    const disposition = res.headers.get("content-disposition");
    let filename = `bien-ban-kiem-tra-${inspectionId.slice(0, 8)}.pdf`;
    if (disposition && disposition.includes("filename=")) {
      const match = disposition.match(/filename="?([^";]+)"?/);
      if (match?.[1]) filename = match[1];
    }

    const blob = await res.blob();
    if (typeof window !== "undefined") {
      const blobUrl = window.URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = blobUrl;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.URL.revokeObjectURL(blobUrl);
    }

    return { success: true, filename };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      success: false,
      error: message || "Không thể kết nối đến máy chủ để tải biên bản kiểm tra.",
    };
  }
}

export type GarmentImportError = { row: number; message: string };

export type GarmentImportResult = {
  importedGarments: number;
  importedSizes: number;
  importedAssets: number;
  categoriesCreated: number;
  garments: string[];
  errors: GarmentImportError[];
};

/** Import trang phục từ Excel (.xlsx): mỗi dòng là một size, cùng ma_san_pham gom một sản phẩm. */
export async function importGarmentsExcel(file: File) {
  const form = new FormData();
  form.append("file", file);
  return apiRequest<GarmentImportResult>("/garments/import", {
    method: "POST",
    body: form,
  });
}

export async function downloadGarmentImportTemplate(): Promise<{
  success: boolean;
  filename?: string;
  error?: string;
}> {
  const url = `${API_BASE_URL}/garments/import-template`;
  const token = readStoredAccessToken();
  const headers: Record<string, string> = {};
  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }

  try {
    const res = await fetch(url, { headers });
    if (!res.ok) {
      const err = await res.json().catch(() => null);
      return {
        success: false,
        error: err?.message ?? `Tải file mẫu thất bại (${res.status})`,
      };
    }

    const disposition = res.headers.get("content-disposition");
    let filename = "mau-import-trang-phuc.xlsx";
    if (disposition && disposition.includes("filename=")) {
      const match = disposition.match(/filename="?([^";]+)"?/);
      if (match?.[1]) filename = match[1];
    }

    const blob = await res.blob();
    if (typeof window !== "undefined") {
      const blobUrl = window.URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = blobUrl;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.URL.revokeObjectURL(blobUrl);
    }

    return { success: true, filename };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      success: false,
      error: message || "Không thể kết nối đến máy chủ để tải file mẫu.",
    };
  }
}

export async function downloadAssetsInventoryReport(): Promise<{
  success: boolean;
  filename?: string;
  error?: string;
}> {
  const url = `${API_BASE_URL}/garments/export-assets`;
  const token = readStoredAccessToken();
  const headers: Record<string, string> = {};
  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }

  try {
    const res = await fetch(url, { headers });
    if (!res.ok) {
      const err = await res.json().catch(() => null);
      return {
        success: false,
        error: err?.message ?? `Tải báo cáo kiểm kê thất bại (${res.status})`,
      };
    }

    const disposition = res.headers.get("content-disposition");
    const dateStr = new Date().toISOString().split("T")[0];
    let filename = `Kiem_Ke_Kho_Hien_Vat_${dateStr}.xlsx`;
    if (disposition && disposition.includes("filename=")) {
      const match = disposition.match(/filename="?([^";]+)"?/);
      if (match?.[1]) filename = match[1];
    }

    const blob = await res.blob();
    if (typeof window !== "undefined") {
      const blobUrl = window.URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = blobUrl;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.URL.revokeObjectURL(blobUrl);
    }

    return { success: true, filename };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      success: false,
      error: message || "Không thể kết nối đến máy chủ để tải báo cáo kiểm kê.",
    };
  }
}

// ---------- Asset maintenance API functions ----------

export type AssetNeedingProcessing = {
  id: string;
  assetCode: string;
  status: string;
  conditionNote: string | null;
  garment: {
    id: string;
    name: string;
    sizeLabel: string | null;
  };
  hasOpenTicket: boolean;
};

export async function markAssetReady(assetId: string) {
  return apiRequest<{ id: string; assetCode: string; status: string; conditionNote: string | null }>(
    `/inspections/assets/${assetId}/mark-ready`,
    { method: "PATCH" },
  );
}

export async function getAssetsNeedingProcessing() {
  return apiRequest<AssetNeedingProcessing[]>("/inspections/assets/needing-processing");
}

/**
 * Hoàn tất kiểm tra đơn thủ công — dùng khi tất cả trang phục + phụ kiện
 * đã kiểm tra xong nhưng đơn vẫn kẹt ở inspection_pending.
 */
export async function finalizeBookingInspection(bookingId: string) {
  return apiRequest<{ finalized: boolean; status: string }>(
    `/inspections/booking/${bookingId}/finalize`,
    { method: "POST" },
  );
}


// ---------- Asset management types (extended) ----------

export type AssetDetail = {
  id: string;
  garmentId: string;
  garmentSizeId?: string | null;
  garmentName: string;
  sizeLabel: string | null;
  dailyPrice: number;
  assetCode: string;
  status: string;
  conditionNote: string | null;
  purchaseCost: number | null;
  createdAt: string;
  updatedAt: string;
};

export type AssetInspectionHistory = {
  id: string;
  bookingId: string;
  status: string;
  note: string | null;
  createdAt: string;
  completedAt: string | null;
  inspectorName: string | null;
  bookingDates: { start: string; end: string };
  findings: {
    id: string;
    findingType: string;
    severity: string;
    penaltyAmount: number;
    createdAt: string;
  }[];
};

// ---------- Asset API functions (extended) ----------

export async function getAssetsByGarment(garmentId: string) {
  return apiRequest<AssetDetail[]>(`/assets/by-garment/${garmentId}`);
}

export async function getAssetById(id: string) {
  return apiRequest<AssetDetail>(`/assets/${id}`);
}

export async function getAssetInspectionHistory(assetId: string) {
  return apiRequest<AssetInspectionHistory[]>(`/assets/${assetId}/inspections`);
}

export async function updateAssetStatus(
  assetId: string,
  status: string,
  note?: string,
) {
  return apiRequest<AssetDetail>(`/assets/${assetId}/status`, {
    method: "PATCH",
    body: JSON.stringify({ status, ...(note ? { note } : {}) }),
  });
}

// ---------- Laundry types ----------

export type LaundryTicketResponse = {
  id: string;
  ticketId?: string | null;
  hasOpenTicket?: boolean;
  garmentAssetId: string;
  assetCode: string;
  garmentName: string;
  sizeLabel?: string | null;
  categoryName?: string | null;
  imageUrl?: string | null;
  assetStatus?: string;
  conditionNote?: string | null;
  purchaseCost?: number | null;
  bookingId: string | null;
  bookingCode: string | null;
  customerName?: string | null;
  customerPhone?: string | null;
  rentalStartDate?: string | null;
  rentalEndDate?: string | null;
  inspectionSessionId?: string | null;
  inspectorName?: string | null;
  inspectedAt?: string | null;
  inspectionNote?: string | null;
  findingsCount?: number;
  totalPenalty?: number;
  findings?: ProcessingFindingSummary[];
  photos?: ProcessingPhotoSummary[];
  nextBooking?: ProcessingNextBooking | null;
  status: string;
  note: string | null;
  createdAt: string;
  completedAt: string | null;
};

export async function getLaundryTickets() {
  return apiRequest<LaundryTicketResponse[]>("/inspections/laundry");
}

export async function completeLaundryTicket(
  ticketId: string,
  note?: string,
) {
  return apiRequest<LaundryTicketResponse>(`/inspections/laundry/${ticketId}/complete`, {
    method: "PATCH",
    body: JSON.stringify({ ...(note ? { note } : {}) }),
  });
}

export async function reportLaundryDamage(
  assetId: string,
  targetStatus: "maintenance" | "damaged",
  note?: string,
) {
  return apiRequest<{ assetId: string; status: string; note: string; maintenanceJobId: string | null }>(
    `/inspections/assets/${assetId}/report-damage`,
    {
      method: "PATCH",
      body: JSON.stringify({ targetStatus, ...(note ? { note } : {}) }),
    },
  );
}

// ---------- Maintenance & Damaged types ----------

export type MaintenanceJobStatus = "open" | "in_progress" | "completed" | "cannot_repair";
export type CompleteMaintenanceStatus = "in_progress" | "completed" | "cannot_repair";

export type MaintenanceJobResponse = {
  id: string;
  jobId?: string | null;
  hasOpenJob?: boolean;
  garmentAssetId: string;
  assetCode: string;
  garmentName: string;
  sizeLabel?: string | null;
  categoryName?: string | null;
  imageUrl?: string | null;
  assetStatus?: string;
  conditionNote?: string | null;
  purchaseCost?: number | null;
  status: MaintenanceJobStatus;
  note: string | null;
  createdAt: string;
  completedAt: string | null;
  bookingId?: string | null;
  bookingCode?: string | null;
  customerName?: string | null;
  customerPhone?: string | null;
  rentalStartDate?: string | null;
  rentalEndDate?: string | null;
  inspectionSessionId?: string | null;
  inspectorName?: string | null;
  inspectedAt?: string | null;
  inspectionNote?: string | null;
  findingsCount?: number;
  totalPenalty?: number;
  findings?: ProcessingFindingSummary[];
  photos?: ProcessingPhotoSummary[];
  nextBooking?: ProcessingNextBooking | null;
};

export type DamagedGarmentAssetItem = {
  id: string;
  garmentAssetId: string;
  assetCode: string;
  garmentName: string;
  sizeLabel?: string | null;
  categoryName?: string | null;
  imageUrl?: string | null;
  status: "damaged" | "lost" | string;
  conditionNote: string | null;
  purchaseCost: number | null;
  createdAt: string;
  updatedAt: string;
  bookingId?: string | null;
  bookingCode?: string | null;
  customerName?: string | null;
  customerPhone?: string | null;
  rentalStartDate?: string | null;
  rentalEndDate?: string | null;
  inspectionSessionId?: string | null;
  inspectorName?: string | null;
  inspectedAt?: string | null;
  inspectionNote?: string | null;
  findingsCount?: number;
  totalPenalty?: number;
  findings?: ProcessingFindingSummary[];
  photos?: ProcessingPhotoSummary[];
  nextBooking?: ProcessingNextBooking | null;
};

export async function getMaintenanceJobs() {
  return apiRequest<MaintenanceJobResponse[]>("/inspections/maintenance");
}

export async function getDamagedGarmentAssets() {
  return apiRequest<DamagedGarmentAssetItem[]>("/inspections/damaged-assets");
}

export async function completeMaintenanceJob(
  jobId: string,
  status: CompleteMaintenanceStatus,
  note?: string,
) {
  return apiRequest<MaintenanceJobResponse>(`/inspections/maintenance/${jobId}/complete`, {
    method: "PATCH",
    body: JSON.stringify({ status, ...(note ? { note } : {}) }),
  });
}

export async function sendDamagedAssetToMaintenance(assetId: string, note?: string) {
  return apiRequest<{ jobId: string; assetId: string; status: string; note: string }>(
    `/inspections/assets/${assetId}/send-to-maintenance`,
    {
      method: "POST",
      body: JSON.stringify({ ...(note ? { note } : {}) }),
    },
  );
}

// ---------- Inspection log types ----------

export type InspectionLogEntry = {
  id: string;
  bookingId: string;
  assetCode: string;
  garmentName: string;
  status: string;
  inspectorName: string | null;
  findingsCount: number;
  photosCount?: number;
  hasAi?: boolean;
  totalPenalty: number;
  createdAt: string;
  completedAt: string | null;
};

export async function getInspectionLog() {
  return apiRequest<InspectionLogEntry[]>("/inspections/log");
}

export type AccessoryInspectionLogEntry = {
  id: string;
  bookingId: string;
  assetCode: string | null;
  accessoryName: string;
  quantity: number;
  conditionStatus: string | null;
  conditionNote: string | null;
  penaltyAmount: number;
  inspectorName: string | null;
  inspectedAt: string | null;
  imageUrls: string[];
};

export async function getAccessoryInspectionLog() {
  return apiRequest<AccessoryInspectionLogEntry[]>("/inspections/accessory-log");
}

// ---------- Garment management (Manager) ----------

export type GarmentImage = {
  id: string;
  imageUrl: string;
  altText: string | null;
  sortOrder: number;
};

export type GarmentDetail = GarmentSummary & {
  description: string | null;
  categoryId: string | null;
  color: string | null;
  material: string[];
  occasion: string[];
  careInstructions: string[];
  usageConditions: string[];
  measurements: GarmentMeasurements | null;
  isActive: boolean;
  images: GarmentImage[];
};

export type GarmentCategory = {
  id: string;
  name: string;
  description: string | null;
  isActive: boolean;
};

export async function getGarmentCategories() {
  return apiRequest<GarmentCategory[]>("/garments/categories");
}

export async function getGarmentSizes() {
  return apiRequest<string[]>("/garments/sizes");
}

export async function createGarmentSize(sizeLabel: string) {
  return apiRequest<{ sizeLabel: string }>("/garments/sizes", {
    method: "POST",
    body: JSON.stringify({ sizeLabel }),
  });
}

export async function getCanonicalOccasions() {
  return apiRequest<string[]>("/ai/occasions");
}

export type GarmentMeasurementsInput = {
  shoulderCm?: number;
  bustCm?: number;
  waistCm?: number;
  hipCm?: number;
  lengthCm?: number;
  sleeveLengthCm?: number;
};

export type GarmentSizeInput = {
  id?: string;
  sizeLabel: string;
  dailyPrice: number;
  depositAmount: number;
  measurements?: GarmentMeasurementsInput;
  isActive?: boolean;
};

export async function createGarment(payload: {
  name: string;
  categoryId?: string;
  description?: string;
  sizeLabel?: string;
  color?: string;
  material?: string[];
  occasion?: string[];
  careInstructions?: string[];
  usageConditions?: string[];
  measurements?: GarmentMeasurementsInput;
  dailyPrice?: number;
  depositAmount?: number;
  sizes?: GarmentSizeInput[];
  isActive?: boolean;
}) {
  return apiRequest<GarmentDetail>("/garments", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function updateGarment(id: string, payload: {
  name?: string;
  categoryId?: string;
  description?: string;
  sizeLabel?: string;
  color?: string;
  material?: string[];
  occasion?: string[];
  careInstructions?: string[];
  usageConditions?: string[];
  measurements?: GarmentMeasurementsInput;
  dailyPrice?: number;
  depositAmount?: number;
  sizes?: GarmentSizeInput[];
  isActive?: boolean;
}) {
  return apiRequest<GarmentDetail>(`/garments/${id}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export async function deleteGarment(id: string) {
  return apiRequest<{ id: string; deleted: boolean }>(`/garments/${id}`, {
    method: "DELETE",
  });
}

export async function restoreGarment(id: string) {
  return apiRequest<{ id: string; restored: boolean }>(`/garments/${id}/restore`, {
    method: "PATCH",
  });
}

export async function addGarmentImage(garmentId: string, payload: {
  imageUrl: string;
  altText?: string;
  sortOrder?: string;
}) {
  return apiRequest<GarmentImage>(`/garments/${garmentId}/images`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function removeGarmentImage(garmentId: string, imageId: string) {
  return apiRequest<{ id: string; deleted: boolean }>(`/garments/${garmentId}/images/${imageId}`, {
    method: "DELETE",
  });
}

export async function createGarmentCategory(name: string, description?: string) {
  return apiRequest<GarmentCategory>("/garments/categories", {
    method: "POST",
    body: JSON.stringify({ name, description }),
  });
}

// ---------- Asset management (Manager) - extended ----------

export async function getAllAssets(status?: string) {
  const query = status ? `?status=${status}` : "";
  return apiRequest<AssetDetail[]>(`/assets${query}`);
}

export async function createAsset(payload: {
  garmentId: string;
  assetCode: string;
  garmentSizeId?: string;
  conditionNote?: string;
  purchaseCost?: number;
}) {
  return apiRequest<AssetDetail>("/assets", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export type GarmentSizeOption = {
  id: string;
  sizeLabel: string | null;
};

export async function getGarmentSizesByGarment(garmentId: string) {
  return apiRequest<GarmentSizeOption[]>(`/garments/${garmentId}/sizes`);
}

// ---------- Accessory API ----------

export type AccessoryItem = {
  id: string;
  code: string;
  name: string;
  category: string | null;
  description: string | null;
  material: string | null;
  color: string | null;
  imageUrl: string | null;
  isActive: boolean;
  assetCount: number;
  createdAt: string;
  updatedAt: string;
};

export type AccessoryDetail = Omit<AccessoryItem, "assetCount"> & {
  assets: AccessoryAsset[];
};

export type AccessoryAsset = {
  id: string;
  accessoryId: string;
  accessoryName: string | null;
  assetCode: string;
  status: string;
  conditionNote: string | null;
  purchaseCost: number;
  createdAt: string;
  updatedAt: string;
};

export type AccessoryAssetHistory = {
  id: string;
  action: string;
  oldStatus: string | null;
  newStatus: string | null;
  note: string | null;
  createdBy: { email: string; name: string | null } | null;
  createdAt: string;
};

export type AccessoryPayload = {
  code: string;
  name: string;
  category?: string;
  description?: string;
  material?: string;
  color?: string;
  imageUrl?: string | null;
  isActive?: boolean;
};

export async function getAccessories(includeInactive = false) {
  const query = includeInactive ? "?includeInactive=true" : "";
  return apiRequest<AccessoryItem[]>(`/accessories${query}`);
}

export async function getAccessoryById(id: string) {
  return apiRequest<AccessoryDetail>(`/accessories/${id}`);
}

export async function createAccessory(payload: AccessoryPayload) {
  return apiRequest<AccessoryDetail>("/accessories", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function updateAccessory(id: string, payload: Partial<AccessoryPayload>) {
  return apiRequest<AccessoryDetail>(`/accessories/${id}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export async function getAccessoryAssets(accessoryId: string) {
  return apiRequest<AccessoryAsset[]>(`/accessories/${accessoryId}/assets`);
}

export async function createAccessoryAsset(payload: {
  accessoryId: string;
  assetCode: string;
  conditionNote?: string;
  purchaseCost?: number;
}) {
  return apiRequest<AccessoryAsset>("/accessories/assets", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function updateAccessoryAsset(
  assetId: string,
  payload: { purchaseCost?: number },
) {
  return apiRequest<AccessoryAsset>(`/accessories/assets/${assetId}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export async function updateAccessoryAssetStatus(
  assetId: string,
  payload: { status: string; note?: string },
) {
  return apiRequest<AccessoryAsset>(`/accessories/assets/${assetId}/status`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export async function getAccessoryAssetHistory(assetId: string) {
  return apiRequest<AccessoryAssetHistory[]>(`/accessories/assets/${assetId}/history`);
}

export type LinkedGarment = {
  garmentId: string;
  name: string;
  isActive: boolean;
  quantity: number;
  isIncluded: boolean;
  sizes: string[];
};

export async function getAccessoryGarments(accessoryId: string) {
  return apiRequest<LinkedGarment[]>(`/accessories/${accessoryId}/garments`);
}

// ---------- Garment <-> Accessory links ----------

export type GarmentAccessoryLink = {
  id: string;
  quantity: number;
  isIncluded: boolean;
  extraPrice: number;
  note: string | null;
  accessory: {
    id: string;
    code: string;
    name: string;
    category: string | null;
    color: string | null;
    imageUrl: string | null;
  };
};

export async function getGarmentAccessories(garmentId: string) {
  return apiRequest<GarmentAccessoryLink[]>(`/garments/${garmentId}/accessories`);
}

export async function addGarmentAccessory(
  garmentId: string,
  payload: {
    accessoryId: string;
    quantity?: number;
    isIncluded?: boolean;
    extraPrice?: number;
    note?: string;
  },
) {
  return apiRequest<GarmentAccessoryLink>(`/garments/${garmentId}/accessories`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function updateGarmentAccessory(
  garmentId: string,
  accessoryId: string,
  payload: {
    quantity?: number;
    isIncluded?: boolean;
    extraPrice?: number;
    note?: string;
  },
) {
  return apiRequest<GarmentAccessoryLink>(`/garments/${garmentId}/accessories/${accessoryId}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export async function removeGarmentAccessory(garmentId: string, accessoryId: string) {
  return apiRequest<{ garmentId: string; accessoryId: string; removed: boolean }>(
    `/garments/${garmentId}/accessories/${accessoryId}`,
    { method: "DELETE" },
  );
}

// ---------- Admin API ----------

export type AdminSummaryCard = {
  key: string;
  label: string;
  value: number;
  hint: string;
  tone: "rose" | "emerald" | "amber" | "slate";
};

export type AdminQueueCard = {
  key: string;
  label: string;
  value: number;
  hint: string;
  tone: "rose" | "emerald" | "amber" | "slate";
};

export type AdminOverviewResponse = {
  summary: AdminSummaryCard[];
  queues: AdminQueueCard[];
  assetBreakdown: { status: string; label: string; count: number }[];
  bookingBreakdown: { status: string; label: string; count: number }[];
  recentActivity: AdminAuditLogEntry[];
  settingsSnapshot: AdminSettingEntry[];
};

export type AdminAuditLogEntry = {
  id: string;
  action: string;
  entityType: string;
  entityId: string | null;
  metadata: any;
  actorId: string | null;
  actorName: string | null;
  actorEmail: string | null;
  actorRole: string | null;
  createdAt: string;
  summary: string;
};

export type AdminUserEntry = {
  id: string;
  email: string;
  role: string;
  isActive: boolean;
  isEmailVerified: boolean;
  fullName: string | null;
  phone: string | null;
  createdAt: string;
  updatedAt: string;
  bookingCount: number;
};

export type AdminSettingEntry = {
  key: string;
  label: string;
  description: string;
  kind: "number" | "text" | "json";
  value: any;
  updatedAt: string | null;
  isDefault: boolean;
};

export async function getAdminOverview() {
  return apiRequest<AdminOverviewResponse>("/admin/overview");
}

export async function getAdminUsers(query?: { search?: string; role?: string; status?: string; page?: number; limit?: number }) {
  const params = new URLSearchParams();
  if (query?.search) params.append("search", query.search);
  if (query?.role) params.append("role", query.role);
  if (query?.status) params.append("status", query.status);
  if (query?.page) params.append("page", String(query.page));
  if (query?.limit) params.append("limit", String(query.limit));

  const queryStr = params.toString() ? `?${params.toString()}` : "";
  return apiRequest<{ items: AdminUserEntry[]; total: number; page: number; limit: number }>(`/admin/users${queryStr}`);
}

export async function updateAdminUser(userId: string, payload: { fullName?: string | null; phone?: string | null; role?: string; isActive?: boolean }) {
  return apiRequest<AdminUserEntry>(`/admin/users/${userId}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export type AdminAuditLogGroup = "all" | "admin" | "notification" | "other";

export async function getAdminAuditLogs(query?: { search?: string; action?: string; group?: AdminAuditLogGroup; entityType?: string; page?: number; limit?: number }) {
  const params = new URLSearchParams();
  if (query?.search) params.append("search", query.search);
  if (query?.action) params.append("action", query.action);
  if (query?.group && query.group !== "all") params.append("group", query.group);
  if (query?.entityType) params.append("entityType", query.entityType);
  if (query?.page) params.append("page", String(query.page));
  if (query?.limit) params.append("limit", String(query.limit));

  const queryStr = params.toString() ? `?${params.toString()}` : "";
  return apiRequest<{ items: AdminAuditLogEntry[]; total: number; page: number; limit: number }>(`/admin/audit-logs${queryStr}`);
}

export async function getAdminAuditLogActions() {
  return apiRequest<{ action: string; count: number }[]>("/admin/audit-logs/actions");
}

export async function getAdminSettings() {
  return apiRequest<AdminSettingEntry[]>("/admin/settings");
}

export async function updateAdminSetting(key: string, value: any) {
  return apiRequest<AdminSettingEntry>(`/admin/settings/${key}`, {
    method: "PATCH",
    body: JSON.stringify({ value }),
  });
}

export type AdminRoleAreaAccess = { area: string; label: string; read: number; write: number };

export type AdminRoleEntry = {
  role: string;
  label: string;
  userCount: number;
  activeCount: number;
  areas: AdminRoleAreaAccess[];
};

export type AdminIntegrationEntry = {
  key: string;
  label: string;
  description: string;
  configured: boolean;
  details: { label: string; value: string }[];
};

export async function getAdminRoles() {
  return apiRequest<{ roles: AdminRoleEntry[] }>("/admin/roles");
}

export async function getAdminIntegrations() {
  return apiRequest<AdminIntegrationEntry[]>("/admin/integrations");
}

export type AdminSecurityAccountType = "inactive" | "unverified" | "privileged";

export type AdminSecurityOverview = {
  stats: {
    total: number;
    inactive: number;
    unverified: number;
    staleUnverified: number;
    privilegedActive: number;
    activeAdmins: number;
  };
  staleUnverifiedHours: number;
  recentEvents: {
    id: string;
    action: string;
    label: string;
    actorName: string | null;
    targetEmail: string | null;
    createdAt: string;
  }[];
};

export type AdminSecurityAccount = {
  id: string;
  email: string;
  role: string;
  isActive: boolean;
  isEmailVerified: boolean;
  fullName: string | null;
  createdAt: string;
  updatedAt: string;
};

export async function getAdminSecurityOverview() {
  return apiRequest<AdminSecurityOverview>("/admin/security/overview");
}

export async function getAdminSecurityAccounts(query: { type: AdminSecurityAccountType; search?: string; page?: number; limit?: number }) {
  const params = new URLSearchParams({ type: query.type });
  if (query.search) params.append("search", query.search);
  if (query.page) params.append("page", String(query.page));
  if (query.limit) params.append("limit", String(query.limit));
  return apiRequest<{ items: AdminSecurityAccount[]; total: number; page: number; limit: number }>(
    `/admin/security/accounts?${params.toString()}`,
  );
}

export async function revokeAdminUserSessions(userId: string) {
  return apiRequest<{ id: string; revokedAt: string }>(`/admin/users/${userId}/revoke-sessions`, { method: "POST" });
}

export async function verifyAdminUserEmail(userId: string) {
  return apiRequest<{ id: string; isEmailVerified: boolean }>(`/admin/users/${userId}/verify-email`, { method: "POST" });
}

export type AdminExportDataset = "users" | "bookings" | "audit-logs";

export type AdminExportResult = {
  dataset: AdminExportDataset;
  filename: string;
  csv: string;
  rows: number;
  truncated: boolean;
  maxRows: number;
};

export async function exportAdminData(dataset: AdminExportDataset, range: { from?: string; to?: string }) {
  const params = new URLSearchParams();
  if (range.from) params.append("from", range.from);
  if (range.to) params.append("to", range.to);
  const queryStr = params.toString() ? `?${params.toString()}` : "";
  return apiRequest<AdminExportResult>(`/admin/exports/${dataset}${queryStr}`);
}

// ---------- Pricing (điều chỉnh giá AI) ----------

export type PriceCalendarEntry = {
  id: string;
  name: string;
  occasionType: "holiday" | "occasion" | "peak_season" | "off_season";
  fromDate: string;
  toDate: string;
  adjustmentPercent: number;
  priority: number;
  applyAll: boolean;
  targetGarmentIds: string[];
  isActive: boolean;
  note: string | null;
  createdAt: string;
};

export type PriceSuggestionEntry = {
  id: string;
  garmentSizeId: string;
  garmentId: string | null;
  garmentName: string | null;
  sizeLabel: string | null;
  calendarId: string | null;
  calendarName: string | null;
  fromDate: string;
  toDate: string;
  basePrice: number;
  purchaseCost: number;
  targetRentalDays: number;
  recommendedAdjustmentPct: number;
  suggestedPrice: number;
  minPrice: number;
  maxPrice: number;
  validPrice: number;
  demandPressure: number | null;
  bookingPressure: number | null;
  confidence: number | null;
  reason: Record<string, unknown>;
  source: "ai" | "owner";
  status: "pending" | "approved" | "rejected" | "deactivated";
  reviewedBy: string | null;
  reviewedAt: string | null;
  appliedAt: string | null;
  createdAt: string;
};

export type PricePeriodEntry = {
  id: string;
  garmentSizeId: string;
  garmentName: string | null;
  sizeLabel: string | null;
  fromDate: string;
  toDate: string;
  dailyPrice: number;
  /** Độ ưu tiên của period khi so với luật giá tự động (999999 = tuyệt đối). */
  priority?: number;
  source: "base" | "ai_suggestion" | "owner";
  sourceSuggestionId: string | null;
  occasionType: string | null;
  eventName: string | null;
  isActive: boolean;
  createdAt: string;
};

export type PriceCalendarPayload = {
  name: string;
  occasionType: string;
  fromDate: string;
  toDate: string;
  adjustmentPercent?: number;
  priority?: number;
  applyAll?: boolean;
  targetGarmentIds?: string[];
  isActive?: boolean;
  note?: string;
};

export type PricingCalendarTargetOptions = {
  categories: Array<{ id: string; name: string }>;
  occasions: string[];
  garments: Array<{
    id: string;
    name: string;
    categoryId: string | null;
    categoryName: string | null;
    occasions: string[];
    sizeCount: number;
    sizeLabels: string[];
  }>;
};

export type GenerateSuggestionsResult = {
  generated: number;
  skipped: Array<{
    sizeId?: string;
    error?: string;
    note?: string;
    garmentName?: string | null;
    sizeLabel?: string | null;
  }>;
  suggestions: string[];
  window: { from: string; to: string; calendarId: string | null };
};

export async function getPricingCalendar(query?: {
  includeInactive?: boolean;
  upcoming?: boolean;
  search?: string;
  from?: string;
  to?: string;
  page?: number;
  limit?: number;
}) {
  const params = new URLSearchParams();
  if (query?.includeInactive) params.append("includeInactive", "true");
  if (query?.upcoming) params.append("upcoming", "true");
  if (query?.search) params.append("search", query.search);
  if (query?.from) params.append("from", query.from);
  if (query?.to) params.append("to", query.to);
  if (query?.page) params.append("page", String(query.page));
  if (query?.limit) params.append("limit", String(query.limit));
  const queryStr = params.toString() ? `?${params.toString()}` : "";
  return apiRequest<{ items: PriceCalendarEntry[]; total: number; page: number; limit: number }>(`/pricing/calendar${queryStr}`);
}

export async function createPricingCalendar(payload: PriceCalendarPayload) {
  return apiRequest<PriceCalendarEntry>("/pricing/calendar", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function getPricingCalendarTargetOptions(query?: {
  search?: string;
  categoryId?: string;
  occasion?: string;
}) {
  const params = new URLSearchParams();
  if (query?.search) params.append("search", query.search);
  if (query?.categoryId) params.append("categoryId", query.categoryId);
  if (query?.occasion) params.append("occasion", query.occasion);
  const queryStr = params.toString() ? `?${params.toString()}` : "";
  return apiRequest<PricingCalendarTargetOptions>(
    `/pricing/calendar/target-options${queryStr}`,
  );
}

export async function updatePricingCalendar(id: string, payload: Partial<PriceCalendarPayload>) {
  return apiRequest<PriceCalendarEntry>(`/pricing/calendar/${id}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export async function removePricingCalendar(id: string) {
  return apiRequest<{ id: string; deactivated: boolean }>(`/pricing/calendar/${id}`, {
    method: "DELETE",
  });
}

export async function getPricingSuggestions(query?: {
  status?: string;
  calendarId?: string;
  search?: string;
  from?: string;
  to?: string;
  page?: number;
  limit?: number;
}) {
  const params = new URLSearchParams();
  if (query?.status) params.append("status", query.status);
  if (query?.calendarId) params.append("calendarId", query.calendarId);
  if (query?.search) params.append("search", query.search);
  if (query?.from) params.append("from", query.from);
  if (query?.to) params.append("to", query.to);
  if (query?.page) params.append("page", String(query.page));
  if (query?.limit) params.append("limit", String(query.limit));
  const queryStr = params.toString() ? `?${params.toString()}` : "";
  return apiRequest<{ items: PriceSuggestionEntry[]; total: number; page: number; limit: number }>(`/pricing/suggestions${queryStr}`);
}

export async function generatePricingSuggestions(payload: { calendarId?: string; from?: string; to?: string }, signal?: AbortSignal) {
  return apiRequest<GenerateSuggestionsResult>("/pricing/suggestions/generate", {
    method: "POST",
    body: JSON.stringify(payload),
    signal,
  });
}

export async function createPricingSuggestion(payload: {
  garmentSizeIds: string[];
  from: string;
  to: string;
  validPrice: number;
  calendarId?: string;
}) {
  return apiRequest<{
    created: Array<{ id: string }>;
    skipped: Array<{ sizeId: string; name: string | null; sizeLabel: string | null; error: string }>;
  }>("/pricing/suggestions", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function updatePricingSuggestionPrice(id: string, validPrice: number) {
  return apiRequest<{ id: string; suggestion: PriceSuggestionEntry }>(`/pricing/suggestions/${id}`, {
    method: "PATCH",
    body: JSON.stringify({ validPrice }),
  });
}

export async function approvePricingSuggestion(id: string, absolutePriority = false) {
  return apiRequest<{ id: string; status: string }>(`/pricing/suggestions/${id}/approve`, {
    method: "POST",
    body: JSON.stringify({ absolutePriority }),
  });
}

export async function rejectPricingSuggestion(id: string) {
  return apiRequest<{ id: string; status: string }>(`/pricing/suggestions/${id}/reject`, { method: "POST" });
}

export async function bulkPricingSuggestionAction(ids: string[], action: "approve" | "reject") {
  return apiRequest<{
    action: string;
    succeeded: string[];
    failed: Array<{ id: string; reason: string }>;
    successCount: number;
    failureCount: number;
  }>(`/pricing/suggestions/bulk`, { method: "POST", body: JSON.stringify({ ids, action }) });
}

export async function deactivatePricingSuggestion(id: string) {
  return apiRequest<{ id: string; status: string }>(`/pricing/suggestions/${id}/deactivate`, { method: "POST" });
}

export async function getPricingPeriods(query?: {
  sizeId?: string;
  activeOnly?: boolean;
  endDateGte?: string;
  search?: string;
  from?: string;
  to?: string;
  page?: number;
  limit?: number;
}) {
  const params = new URLSearchParams();
  if (query?.sizeId) params.append("sizeId", query.sizeId);
  if (query?.activeOnly) params.append("activeOnly", "true");
  if (query?.endDateGte) params.append("endDateGte", query.endDateGte);
  if (query?.search) params.append("search", query.search);
  if (query?.from) params.append("from", query.from);
  if (query?.to) params.append("to", query.to);
  if (query?.page) params.append("page", String(query.page));
  if (query?.limit) params.append("limit", String(query.limit));
  const queryStr = params.toString() ? `?${params.toString()}` : "";
  return apiRequest<{ items: PricePeriodEntry[]; total: number; page: number; limit: number }>(`/pricing/periods${queryStr}`);
}

export async function deactivatePricingPeriod(id: string) {
  return apiRequest<{ id: string; isActive: boolean }>(`/pricing/periods/${id}/deactivate`, { method: "POST" });
}

// ---------- Notifications ----------

export type NotificationItem = {
  id: string;
  userId: string | null;
  title: string;
  body: string | null;
  /** Đường dẫn tương đối do server sinh (đã kiểm tra an toàn); null khi không có. */
  linkUrl?: string | null;
  readAt: string | null;
  createdAt: string;
  isRead: boolean;
};

export type NotificationCenterResponse = {
  unreadCount: number;
  notifications: NotificationItem[];
};

export type NotificationPreferences = {
  emailEnabled: boolean;
  inAppEnabled: boolean;
  bookingUpdatesEnabled: boolean;
  paymentUpdatesEnabled: boolean;
  reminderEnabled: boolean;
  marketingEnabled: boolean;
};

export type NotificationSettings = {
  provider: "mock" | "smtp" | "resend" | "brevo";
  smtp: {
    service: string | null;
    host: string | null;
    port: number | null;
    secure: boolean;
    user: string | null;
    fromEmail: string | null;
    fromName: string | null;
    replyTo: string | null;
    passwordConfigured: boolean;
  };
  resend?: {
    fromEmail: string | null;
    fromName: string | null;
    apiKeyConfigured: boolean;
  };
  brevo?: {
    senderEmail: string | null;
    senderName: string | null;
    apiKeyConfigured: boolean;
  };
};

export type NotificationTemplate = {
  subject: string;
  title: string;
  body: string;
  channels: ("email" | "inApp")[];
  enabled: boolean;
};

export type NotificationTemplatesMap = Record<string, NotificationTemplate>;

export type NotificationLogEntry = {
  id: string;
  action: string;
  entityType: string;
  entityId: string | null;
  metadata: unknown;
  createdAt: string;
  actorId: string | null;
};

export async function getMyNotifications(limit?: number) {
  const query = typeof limit === "number" && Number.isFinite(limit) ? `?limit=${limit}` : "";
  return apiRequest<NotificationCenterResponse>(`/notifications/me${query}`);
}

export async function markMyNotificationRead(id: string) {
  return apiRequest<NotificationItem>(`/notifications/me/${id}/read`, { method: "PATCH" });
}

export async function markAllMyNotificationsRead() {
  return apiRequest<{ updatedCount: number }>("/notifications/me/read-all", { method: "PATCH" });
}

export async function getMyNotificationPreferences() {
  return apiRequest<NotificationPreferences>("/notifications/me/preferences");
}

export async function updateMyNotificationPreferences(payload: Partial<NotificationPreferences>) {
  return apiRequest<NotificationPreferences>("/notifications/me/preferences", {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export async function getNotificationSettings() {
  return apiRequest<NotificationSettings>("/notifications/admin/settings");
}

export async function updateNotificationSettings(payload: {
  provider?: "mock" | "smtp" | "resend" | "brevo";
  smtpService?: string;
  smtpHost?: string;
  smtpPort?: number;
  smtpSecure?: boolean;
  smtpUser?: string;
  smtpPassword?: string;
  fromEmail?: string;
  fromName?: string;
  replyTo?: string;
  resendApiKey?: string;
  brevoApiKey?: string;
}) {
  return apiRequest<NotificationSettings>("/notifications/admin/settings", {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export async function getNotificationTemplates() {
  return apiRequest<NotificationTemplatesMap>("/notifications/admin/templates");
}

export async function updateNotificationTemplates(payload: NotificationTemplatesMap) {
  return apiRequest<NotificationTemplatesMap>("/notifications/admin/templates", {
    method: "PUT",
    body: JSON.stringify({ templates: payload }),
  });
}

export async function getNotificationLogs(limit?: number) {
  const query = typeof limit === "number" && Number.isFinite(limit) ? `?limit=${limit}` : "";
  return apiRequest<NotificationLogEntry[]>(`/notifications/admin/logs${query}`);
}

export async function sendTestNotification(payload: {
  email: string;
  templateKey: string;
  recipientName?: string;
  data?: Record<string, unknown>;
}) {
  return apiRequest<{ status: "sent" | "skipped" | "failed"; provider: string; reason?: string }>(
    "/notifications/admin/test-email",
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
}

// ---------- Reviews ----------

export type ReviewResponse = {
  id: string;
  customerId: string;
  garmentId: string;
  bookingId: string;
  rating: number;
  comment: string | null;
  status: "public" | "hidden";
  images: string[];
  video: string | null;
  staffReply: string | null;
  staffReplyAt: string | null;
  staffRepliedBy: string | null;
  isReported: boolean;
  reportedReason: string | null;
  reportedAt: string | null;
  reportedBy: string | null;
  editCount: number;
  isLocked: boolean;
  fitFeedback?: "tight" | "true_to_size" | "loose" | null;
  createdAt: string;
  updatedAt: string;
  garment?: {
    id: string;
    name: string;
    images: { imageUrl: string }[];
  };
  customer?: {
    id: string;
    email?: string;
    profile?: { fullName: string | null } | null;
  } | null;
};

export type GarmentReviewsQuery = {
  rating?: number;
  hasMedia?: boolean;
  fit?: string;
  search?: string;
  sortBy?: "newest" | "oldest" | "highest_rating" | "lowest_rating" | "media_first";
  page?: number;
  limit?: number;
};

export type GarmentReviewStatistics = {
  total: number;
  averageRating: number;
  recommendPercentage: number;
  ratingCounts: Record<number, number>;
  ratingPercentages: Record<number, number>;
  fitCounts: Record<string, number>;
  fitPercentages: Record<string, number>;
  mediaCount: number;
  mediaPercentage: number;
};

export type GarmentReviewsData = {
  reviews: ReviewResponse[];
  averageRating: number;
  recommendPercentage?: number;
  total: number;
  filteredTotal: number;
  ratingCounts: Record<number, number>;
  ratingPercentages?: Record<number, number>;
  mediaCount: number;
  mediaPercentage?: number;
  fitCounts: Record<string, number>;
  fitPercentages?: Record<string, number>;
  page: number;
  totalPages: number;
  limit: number;
};

export async function createReview(payload: {
  garmentId: string;
  bookingId?: string;
  rating: number;
  comment?: string;
  fitFeedback?: "tight" | "true_to_size" | "loose";
  images?: string[];
  video?: string;
}) {
  return apiRequest<ReviewResponse>("/reviews", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function getGarmentReviews(garmentId: string, query?: GarmentReviewsQuery) {
  const params = new URLSearchParams();
  if (query?.rating) params.set("rating", String(query.rating));
  if (query?.hasMedia !== undefined) params.set("hasMedia", String(query.hasMedia));
  if (query?.fit) params.set("fit", query.fit);
  if (query?.search) params.set("search", query.search);
  if (query?.sortBy) params.set("sortBy", query.sortBy);
  if (query?.page) params.set("page", String(query.page));
  if (query?.limit) params.set("limit", String(query.limit));
  const q = params.toString() ? `?${params.toString()}` : "";
  return apiRequest<GarmentReviewsData>(`/reviews/garment/${garmentId}${q}`);
}

export async function getGarmentReviewStatistics(garmentId: string) {
  return apiRequest<GarmentReviewStatistics>(`/reviews/garment/${garmentId}/statistics`);
}

export async function getMyReviews() {
  return apiRequest<ReviewResponse[]>("/reviews/me");
}

export type StaffReviewResponse = Omit<ReviewResponse, "garment" | "customer"> & {
  hasMedia?: boolean;
  garment?: { id: string; name: string; images?: { imageUrl: string }[] } | null;
  customer?: { id: string; email?: string; profile?: { fullName: string | null } | null } | null;
  repliedByUser?: { id: string; profile?: { fullName: string | null } | null } | null;
  reportedByUser?: { id: string; profile?: { fullName: string | null } | null } | null;
};

export async function getStaffReviews() {
  return apiRequest<StaffReviewResponse[]>("/reviews/staff/all");
}

export async function replyToReview(reviewId: string, reply: string) {
  return apiRequest<StaffReviewResponse>(`/reviews/${reviewId}/reply`, {
    method: "POST",
    body: JSON.stringify({ reply }),
  });
}

export async function reportReview(reviewId: string, reason: string) {
  return apiRequest<StaffReviewResponse>(`/reviews/${reviewId}/report`, {
    method: "POST",
    body: JSON.stringify({ reason }),
  });
}

export async function hideReview(reviewId: string, reason?: string) {
  return apiRequest<StaffReviewResponse>(`/reviews/${reviewId}/hide`, {
    method: "PATCH",
    body: JSON.stringify({ reason }),
  });
}

export async function unhideReview(reviewId: string) {
  return apiRequest<StaffReviewResponse>(`/reviews/${reviewId}/unhide`, {
    method: "PATCH",
  });
}

export async function dismissReviewReport(reviewId: string) {
  return apiRequest<StaffReviewResponse>(`/reviews/${reviewId}/dismiss-report`, {
    method: "PATCH",
  });
}

export async function updateReview(
  id: string,
  payload: {
    rating?: number;
    comment?: string;
    fitFeedback?: "tight" | "true_to_size" | "loose";
    images?: string[];
    video?: string;
  },
) {
  return apiRequest<ReviewResponse>(`/reviews/${id}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export async function deleteReview(id: string) {
  return apiRequest<{ id: string }>(`/reviews/${id}`, {
    method: "DELETE",
  });
}

// ---------- Luật giá tự động (price_rules) ----------

export type PriceRuleType = "tet" | "holiday" | "double_sale" | "weekend" | "peak_season" | "store_program";

export type PriceRule = {
  id: string;
  name: string;
  ruleType: PriceRuleType;
  ruleTypeLabel: string;
  startDate: string | null;
  endDate: string | null;
  recurringYearly: boolean;
  daysOfWeek: number[];
  percentage: number | null;
  fixedAmount: number | null;
  priority: number;
  categoryIds: string[];
  garmentIds: string[];
  isActive: boolean;
  note: string | null;
  createdAt: string;
  updatedAt: string;
};

export type PriceRulePayload = {
  name: string;
  ruleType: PriceRuleType;
  startDate?: string | null;
  endDate?: string | null;
  recurringYearly?: boolean;
  daysOfWeek?: number[];
  percentage?: number | null;
  fixedAmount?: number | null;
  priority?: number;
  categoryIds?: string[];
  garmentIds?: string[];
  isActive?: boolean;
  note?: string | null;
};

export type AppliedPriceRule = {
  id: string;
  name: string;
  ruleType: PriceRuleType;
  percentage: number | null;
  fixedAmount: number | null;
  priority: number;
};

export type RentalQuote = {
  sizeId: string;
  basePrice: number;
  discountPrice: number;
  rentalTotal: number;
  days: number;
  appliedPriceRule: AppliedPriceRule | null;
  appliedRules: Array<AppliedPriceRule & { days: number }>;
  breakdown: Array<{ date: string; price: number; rule: AppliedPriceRule | null }>;
};

export async function getPriceRules(query?: { activeOnly?: boolean; ruleType?: string }) {
  const params = new URLSearchParams();
  if (query?.activeOnly) params.set("activeOnly", "true");
  if (query?.ruleType) params.set("ruleType", query.ruleType);
  const qs = params.toString();
  return apiRequest<PriceRule[]>(`/pricing/rules${qs ? `?${qs}` : ""}`);
}

export async function createPriceRule(payload: PriceRulePayload) {
  return apiRequest<PriceRule>("/pricing/rules", { method: "POST", body: JSON.stringify(payload) });
}

export async function updatePriceRule(id: string, payload: Partial<PriceRulePayload>) {
  return apiRequest<PriceRule>(`/pricing/rules/${id}`, { method: "PATCH", body: JSON.stringify(payload) });
}

export async function togglePriceRule(id: string, isActive: boolean) {
  return apiRequest<PriceRule>(`/pricing/rules/${id}/toggle`, { method: "PATCH", body: JSON.stringify({ isActive }) });
}

export async function deletePriceRule(id: string) {
  return apiRequest<{ id: string }>(`/pricing/rules/${id}`, { method: "DELETE" });
}

export async function getRentalQuote(garmentSizeIds: string[], startDate: string, endDate: string) {
  return apiRequest<RentalQuote[]>("/pricing/quote", {
    method: "POST",
    body: JSON.stringify({ garmentSizeIds, startDate, endDate }),
  });
}

export type EffectivePrice = {
  sizeId: string;
  basePrice: number;
  effectivePrice: number;
  hasOverride: boolean;
  source: "period" | "rule" | null;
  eventName: string | null;
  eventType: string | null;
};

export const PRICE_EVENT_TYPE_LABELS: Record<string, string> = {
  tet: "Tết",
  holiday: "Ngày lễ",
  occasion: "Dịp đặc biệt",
  peak_season: "Mùa cao điểm",
  off_season: "Mùa thấp điểm",
  store_program: "Chương trình cửa hàng",
  double_sale: "Sale đôi",
  weekend: "Cuối tuần",
};

export async function getEffectivePrices(garmentSizeIds: string[]) {
  const ids = [...new Set(garmentSizeIds.filter(Boolean))];
  if (ids.length === 0) return { success: true as const, data: [] as EffectivePrice[] };
  const out: EffectivePrice[] = [];
  for (let i = 0; i < ids.length; i += 200) {
    const chunk = ids.slice(i, i + 200);
    const res = await apiRequest<EffectivePrice[]>(
      `/pricing/quote/effective?sizeIds=${encodeURIComponent(chunk.join(","))}`,
    );
    if (res.success && res.data) out.push(...res.data);
  }
  return { success: true as const, data: out };
}

// ---------- Voucher & khuyến mãi ----------

export type VoucherDiscountType = "percentage" | "fixed";

export type VoucherPublic = {
  code: string;
  name: string;
  description: string | null;
  discountType: VoucherDiscountType;
  discountValue: number;
  maxDiscountAmount: number | null;
  minOrderValue: number;
  startAt: string;
  endAt: string;
  categoryIds: string[];
  garmentIds: string[];
};

export type Voucher = VoucherPublic & {
  id: string;
  usageLimit: number | null;
  usedCount: number;
  perUserLimit: number | null;
  isActive: boolean;
  status: "active" | "upcoming" | "expired" | "inactive" | "exhausted";
  createdAt: string;
  updatedAt: string;
};

export type VoucherPayload = {
  code: string;
  name: string;
  description?: string | null;
  discountType: VoucherDiscountType;
  discountValue: number;
  maxDiscountAmount?: number | null;
  minOrderValue?: number;
  usageLimit?: number | null;
  perUserLimit?: number | null;
  startAt: string;
  endAt: string;
  categoryIds?: string[];
  garmentIds?: string[];
  isActive?: boolean;
};

export type VoucherValidation = {
  voucher: VoucherPublic;
  orderSubtotal: number;
  eligibleSubtotal: number;
  discountAmount: number;
  totalAfterDiscount: number;
};

export async function getVouchers(query?: { search?: string; status?: string }) {
  const params = new URLSearchParams();
  if (query?.search) params.set("search", query.search);
  if (query?.status) params.set("status", query.status);
  const qs = params.toString();
  return apiRequest<Voucher[]>(`/vouchers${qs ? `?${qs}` : ""}`);
}

export async function createVoucher(payload: VoucherPayload) {
  return apiRequest<Voucher>("/vouchers", { method: "POST", body: JSON.stringify(payload) });
}

export async function updateVoucher(id: string, payload: Partial<Omit<VoucherPayload, "code">>) {
  return apiRequest<Voucher>(`/vouchers/${id}`, { method: "PATCH", body: JSON.stringify(payload) });
}

export async function deleteVoucher(id: string) {
  return apiRequest<{ id: string; deleted?: boolean; deactivated?: boolean }>(`/vouchers/${id}`, { method: "DELETE" });
}

export async function getAvailableVouchers() {
  return apiRequest<VoucherPublic[]>("/vouchers/available");
}

export async function validateVoucher(payload: { code: string; garmentSizeIds: string[]; startDate: string; endDate: string }) {
  return apiRequest<VoucherValidation>("/vouchers/validate", { method: "POST", body: JSON.stringify(payload) });
}

// ---------- Thống kê sản phẩm HOT / ít được thuê ----------

export type ProductRecommendation = {
  action: "discount" | "promote" | "discontinue_review" | "reduce_stock" | "quality_check";
  message: string;
};

export type ProductStat = {
  garmentId: string;
  name: string;
  categoryId: string | null;
  categoryName: string | null;
  imageUrl: string | null;
  isActive: boolean;
  minDailyPrice: number;
  assetCount: number;
  rentCount: number;
  revenue: number;
  occupancyRate: number;
  conversionRate: number | null;
  cancelCount: number;
  cancelRate: number;
  bookedDays: number;
  availableDays: number;
  views: number;
  tryons: number;
  avgRating: number | null;
  reviewCount: number;
  lastRentedAt: string | null;
  classification: "HOT" | "LOW_DEMAND" | "NORMAL" | "NEW";
  hotRank: number | null;
  recommendations: ProductRecommendation[];
};

export type ProductStatsResponse = {
  period: { from: string; to: string };
  summary: {
    garmentCount: number;
    totalRentals: number;
    totalRevenue: number;
    avgOccupancyRate: number;
    cancelRate: number;
    totalViews: number;
    totalTryons: number;
    hotCount: number;
    lowDemandCount: number;
  };
  note: string;
  hot: ProductStat[];
  lowDemand: ProductStat[];
  items: ProductStat[];
};

export async function getProductStats(query: {
  from?: string;
  to?: string;
  sortBy?: "revenue" | "bookings";
  hotLimit?: number;
  lowDemandMaxRentals?: number;
  minAgeDays?: number;
  categoryId?: string;
}) {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== "") params.set(k, String(v));
  const qs = params.toString();
  return apiRequest<ProductStatsResponse>(`/analytics/products${qs ? `?${qs}` : ""}`);
}

/** Ghi nhận lượt xem sản phẩm (ẩn danh, chống trùng 30 phút ở server). Không chặn UI nếu lỗi. */
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function trackGarmentView(garmentId: string) {
  if (typeof window === "undefined" || !garmentId || !UUID_REGEX.test(garmentId)) return;
  let visitorKey = "";
  try {
    visitorKey = localStorage.getItem("heritage-visitor-key") ?? "";
    if (!visitorKey) {
      visitorKey = crypto.randomUUID();
      localStorage.setItem("heritage-visitor-key", visitorKey);
    }
  } catch {
    visitorKey = `anon-${Math.random().toString(36).slice(2)}`;
  }
  void apiRequest("/analytics/views", {
    method: "POST",
    body: JSON.stringify({ garmentId, visitorKey }),
    authToken: null,
  }).catch(() => { });
}

// ---------- AI Virtual Try-On & Recommendations ----------

export type SimilarGarment = {
  garmentId: string;
  name: string;
  categoryName: string | null;
  color: string | null;
  imageUrl: string | null;
  dailyPrice: number;
  depositAmount: number;
  sizeId: string | null;
  sizeLabel: string | null;
  similarityScore: number;
  reasons: string[];
};

export async function getSimilarGarments(garmentId: string, limit = 6) {
  return apiRequest<SimilarGarment[]>(`/garments/${garmentId}/similar?limit=${limit}`);
}

export type TryonMode = "face_swap" | "full_body";
export type TryonSource = "upload" | "camera";

export type SubmitTryonPayload = {
  garmentSizeId: string;
  mode: TryonMode;
  imageBase64: string;
  source?: TryonSource;
};

export type TryonJobResponse = {
  id: string;
  status: "pending" | "processing" | "completed" | "failed";
  resultImageUrl: string | null;
  mode: TryonMode;
  garmentName: string;
  sizeLabel: string | null;
  isCached: boolean;
  queuePosition?: number;
};

export type TryonStatusResponse = {
  id: string;
  status: "pending" | "processing" | "completed" | "failed";
  mode: TryonMode;
  garmentName: string;
  resultImageUrl: string | null;
  isCached: boolean;
  errorMessage: string | null;
  queuePosition: number;
  completedAt: string | null;
};

export type TryonHistoryItem = {
  id: string;
  requestId: string;
  status: string;
  garmentName: string;
  resultImageUrl: string | null;
  createdAt: string;
};

export async function submitTryon(payload: SubmitTryonPayload) {
  return apiRequest<TryonJobResponse>("/ai/tryon", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function getTryonStatus(requestId: string) {
  return apiRequest<TryonStatusResponse>(`/ai/tryon/status/${requestId}`);
}

export async function getTryonHistory() {
  return apiRequest<TryonHistoryItem[]>("/ai/tryon/history");
}

export async function hideTryonHistoryItem(id: string) {
  return apiRequest<{ id: string; hidden: boolean }>(`/ai/tryon/results/${id}/hide`, {
    method: "PATCH",
  });
}

export type TryonQuota = {
  limit: number;
  used: number;
  remaining: number;
  resetsAt: string;
};

export async function getTryonQuota() {
  return apiRequest<TryonQuota>("/ai/tryon/quota");
}

// ---------- Wishlist API functions ----------

export type WishlistGarmentItem = {
  garmentId: string;
  name: string;
  categoryName: string | null;
  imageUrl: string | null;
  dailyPrice: number;
  depositAmount: number;
  sizes: Array<{
    sizeId: string;
    sizeLabel: string | null;
    dailyPrice: number;
    depositAmount: number;
  }>;
  addedAt: string;
};

export async function getWishlist() {
  return apiRequest<WishlistGarmentItem[]>("/wishlist", { cache: "no-store" });
}

export async function addToWishlist(garmentId: string) {
  return apiRequest<{ garmentId: string; isWishlisted: boolean }>(`/wishlist/${garmentId}`, {
    method: "POST",
  });
}

export async function removeFromWishlist(garmentId: string) {
  return apiRequest<{ garmentId: string; isWishlisted: boolean }>(`/wishlist/${garmentId}`, {
    method: "DELETE",
  });
}

export async function syncWishlist(garmentIds: string[]) {
  return apiRequest<WishlistGarmentItem[]>("/wishlist/sync", {
    method: "POST",
    body: JSON.stringify({ garmentIds }),
  });
}

// ── Loyalty / Tích điểm & Hạng thành viên ──────────────────────────────────
export type LoyaltyTier = "basic" | "plus" | "premium";

export type PendingBookingLoyalty = {
  bookingId: string;
  status: string;
  rentalStartDate: string;
  rentalEndDate: string;
  earnableSpend: number;
  points: number;
};

export type LoyaltyInfo = {
  points: number;
  lifetimePoints: number;
  pendingPoints: number;
  pendingBookings: PendingBookingLoyalty[];
  tier: LoyaltyTier;
  nextTier: {
    tier: LoyaltyTier;
    pointsNeeded: number;
    targetPoints: number;
  } | null;
  tierBenefits: string[];
  tierExpiresAt?: string | null;
  tierUpdatedAt?: string | null;
  cyclePoints?: number;
  maintainPointsNeeded?: number;
  daysRemaining?: number | null;
};

export type LoyaltyPointLog = {
  id: string;
  delta: number;
  reason: string;
  meta: Record<string, unknown>;
  balanceAfter: number;
  createdAt: string;
};

export type LoyaltyRedemptionRule = {
  id: string;
  pointsRequired: number;
  voucherName: string;
  discountType: "percentage" | "fixed";
  discountValue: number;
  maxDiscountAmount: number | null;
  minOrderValue: number;
  voucherValidityDays: number;
};

export type LoyaltyRedeemResult = {
  voucherCode: string;
  voucherName: string;
  discountType: "percentage" | "fixed";
  discountValue: number;
  expiresAt: string;
  balanceAfter: number;
};

export async function getMyLoyalty() {
  return apiRequest<LoyaltyInfo>("/loyalty/me", { cache: "no-store" });
}

export async function getMyLoyaltyHistory(cursor?: string) {
  const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : "";
  return apiRequest<LoyaltyPointLog[]>(`/loyalty/me/history${query}`, { cache: "no-store" });
}

export async function getLoyaltyRedemptionRules() {
  return apiRequest<LoyaltyRedemptionRule[]>("/loyalty/rules", { cache: "no-store" });
}

export async function redeemLoyaltyPoints(ruleId: string) {
  return apiRequest<LoyaltyRedeemResult>("/loyalty/redeem", {
    method: "POST",
    body: JSON.stringify({ ruleId }),
  });
}

// ---------- Mục 4.4 — đổi mẫu / bỏ món khi có sự cố ----------

export type IncidentItemKind = "garment" | "accessory";
export type IncidentStatus = "open" | "awaiting_customer" | "needs_manager" | "resolved" | "cancelled";
export type ChangeRequestStatus =
  | "quoted"
  | "awaiting_payment"
  | "applied"
  | "expired"
  | "cancelled"
  | "needs_manager";

/** Snapshot server chụp lúc phát hiện sự cố. `estimated` = dòng tiền phân bổ ước tính. */
export type IncidentSnapshot = {
  name: string | null;
  sizeLabel: string | null;
  imageUrl: string | null;
  dailyPrice: number;
  depositAmount: number;
  lineRental: number;
  /** Số lượng dòng bị sự cố (trang phục 1; phụ kiện theo `quantity`). */
  quantity: number;
  estimated: boolean;
};

export type BookingIncidentItem = {
  id: string;
  itemKind: IncidentItemKind;
  bookingItemId: string | null;
  bookingAccessoryItemId: string | null;
  reason: string | null;
  /** Nhãn tiếng Việt của `reason` (server dịch sẵn) — FE hiển thị thay cho mã. */
  reasonLabel?: string | null;
  status: IncidentStatus;
  dueAt: string;
  snapshot: IncidentSnapshot | null;
};

/**
 * Gợi ý thay thế — cùng nguồn `buildSuggestions` ở server cho cả trang khách và
 * trang quản lý.
 *
 * - Trang phục: mọi mẫu đang cho thuê (mọi danh mục), mọi size còn asset trống
 *   trong ngày thuê (không gồm asset gốc của đơn), kèm category để FE lọc +
 *   ảnh + danh sách phụ kiện đi kèm để dựng checklist sau khi khách chọn mẫu.
 * - Phụ kiện (đơn chỉ lỗi phụ kiện): các MẪU phụ kiện khác của cùng trang phục
 *   còn hàng và không trùng lịch thuê.
 */
export type IncidentSuggestionAccessory = {
  accessoryId: string;
  name: string;
  imageUrl: string | null;
  isIncluded: boolean;
  extraPrice: number;
  /** Số chiếc còn trống đúng khoảng ngày thuê (0 = hết). */
  available: number;
  /**
   * Số đơn vị tối đa được thuê theo mẫu trang phục đang chọn
   * (`garment_accessories.quantity` ∩ số chiếc còn trống).
   */
  maxQuantity: number;
};

export type IncidentSuggestion =
  | {
    incidentId: string;
    itemKind: "garment";
    garmentId: string;
    options: Array<{
      garmentId: string;
      sizeId: string;
      sizeLabel: string | null;
      name: string;
      imageUrl: string | null;
      /** Danh mục của mẫu để lọc gợi ý theo category; null = chưa gắn danh mục. */
      categoryId: string | null;
      categoryName: string | null;
      available: number;
      /** Giá thuê 1 ngày của size (trước giảm giá). */
      dailyPrice: number;
      /** Tiền thuê cả kỳ của size. */
      rentalTotal: number;
      /** Tiền cọc của size. */
      depositAmount: number;
      accessories: IncidentSuggestionAccessory[];
    }>;
  }
  | {
    incidentId: string;
    itemKind: "accessory";
    accessoryId: string;
    name: string;
    options: IncidentSuggestionAccessory[];
  };

export type BookingIncidentGarmentItem = {
  id: string;
  garmentId: string;
  garmentAssetId: string | null;
  sizeId: string;
  sizeLabel: string | null;
  name: string;
  imageUrl: string | null;
};

export type BookingIncidentAccessoryItem = {
  id: string;
  bookingItemId: string;
  accessoryId: string;
  accessoryAssetId: string | null;
  name: string;
  imageUrl: string | null;
  /** Số đơn vị của dòng (đơn mới luôn = 1; dữ liệu cũ có thể > 1). */
  quantity: number;
  unitPrice: number;
  isIncluded: boolean;
  rentalTotal: number;
};

export type BookingIncidentsResponse = {
  booking: {
    id: string;
    status: string;
    rentalStartDate: string;
    rentalEndDate: string;
    /** Đơn đã thu tiền? Quyết định "Xác nhận đổi mẫu" (chưa TT) / "Giữ chỗ và thanh toán" (đã TT). */
    paid?: boolean;
    /**
     * Thông tin liên hệ của khách (chỉ manager/admin hiển thị). Thiếu dữ liệu
     * thì từng trường là `null` — FE hiện “Chưa có”, không tự bịa.
     */
    customer?: {
      fullName: string | null;
      phone: string | null;
      email: string | null;
    };
    /**
     * Tiền hoàn dự kiến nếu bỏ HẾT món (huỷ đơn) = Σ payment đã thu − refund
     * đang có. 0 = đơn chưa thanh toán → không hiện khối hoàn tiền.
     */
    refundEstimate?: number;
  };
  incidents: BookingIncidentItem[];
  /** Món áo hiện tại của đơn (để map sự cố → dòng đơn + ảnh/tên). */
  items: BookingIncidentGarmentItem[];
  /** Toàn bộ phụ kiện đang có trong đơn (checklist thuê / bỏ mẫu). */
  accessoryItems: BookingIncidentAccessoryItem[];
  suggestions: IncidentSuggestion[];
  pendingRequest: { id: string; countdownSeconds: number; requiresHold: boolean } | null;
};

export type ChangeAdjustmentComponent = "rent" | "accessory_rent" | "deposit";
export type ChangeAdjustmentLine = {
  component: ChangeAdjustmentComponent;
  direction: "charge" | "credit";
  amount: number;
};

/** Một dòng món được thuê sau thay đổi (panel báo giá). */
export type RentedItemSummary = {
  id: string;
  kind: "garment" | "accessory";
  name: string;
  imageUrl: string | null;
  sizeLabel: string | null;
  quantity: number;
  lineTotal: number;
  isIncluded: boolean;
};

/** Kết quả báo giá (POST tạo yêu cầu). Mọi số tiền do server tính. */
export type ChangeQuoteResponse = {
  requestId: string;
  status: ChangeRequestStatus;
  /** "replace" | "remove" — biết panel đang xác nhận bỏ món hay đổi mẫu. */
  type?: "replace" | "remove";
  source?: "customer" | "manager";
  /** Bỏ hết trang phục → áp dụng xong đơn sẽ bị huỷ. */
  cancelled?: boolean;
  /** true khi đây là báo giá LIVE (chưa tạo yêu cầu, chưa giữ chỗ). */
  preview?: boolean;
  rentBefore: number;
  rentAfter: number;
  rentComponent?: number;
  accessoryDelta?: number;
  depositBefore: number;
  depositAfter: number;
  depositDelta?: number;
  discountBefore: number;
  discountAfter: number;
  /** Tổng thu thêm ngay hôm nay (= Σ dòng `charge`). */
  chargeNow: number;
  /** Tổng ghi nhận hoàn khi trả đồ (= Σ dòng `credit`). */
  accruedCredit: number;
  lines: ChangeAdjustmentLine[];
  /** Danh sách món được thuê SAU thay đổi (trang phục + phụ kiện kèm số lượng). */
  afterItems?: RentedItemSummary[];
  paymentRequired: boolean;
  /** Đổi mẫu/thêm phụ kiện → giữ chỗ asset có đếm ngược. Bỏ món → không giữ chỗ. */
  requiresHold: boolean;
  holdExpiresAt: string;
  countdownSeconds: number;
};

export type ChangeRequestSnapshot = {
  chargeAmount?: number;
  creditAmount?: number;
  wasPaid?: boolean;
  adjustmentLines?: ChangeAdjustmentLine[];
  allRemoved?: boolean;
};

export type ChangeRequestDetail = {
  id: string;
  bookingId: string;
  type: "replace" | "remove";
  status: ChangeRequestStatus;
  /** Ai tạo yêu cầu — `manager` = cửa hàng đề xuất. */
  source?: "customer" | "manager";
  rentBefore: number;
  rentAfter: number;
  depositBefore: number;
  depositAfter: number;
  discountBefore: number;
  discountAfter: number;
  chargeAmount: number;
  requiresHold: boolean;
  holdExpiresAt: string;
  countdownSeconds: number;
  checkoutUrl: string | null;
  selection: unknown;
  beforeSnapshot: unknown;
  afterSnapshot: ChangeRequestSnapshot | null;
};

/** `POST .../confirm` trả về 2 hình dạng tuỳ đơn đã thanh toán hay chưa. */
export type ConfirmChangeResponse = {
  requestId: string;
  status: ChangeRequestStatus;
  type?: "replace" | "remove";
  cancelled?: boolean;
  rentAfter?: number;
  depositAfter?: number;
  discountAfter?: number;
  paymentRequired?: boolean;
  chargeAmount?: number;
  checkoutUrl?: string | null;
  countdownSeconds?: number;
};

export type ChangeRequestPaymentStatus = {
  requestId: string;
  status: ChangeRequestStatus;
  paid: boolean;
  chargeAmount: number;
  checkoutUrl: string | null;
  countdownSeconds: number;
};

export type CreateChangeRequestPayload = {
  type: "replace" | "remove";
  incidents: string[];
  keepAccessoryItemIds?: string[];
  removeAccessoryItemIds?: string[];
  addAccessories?: Array<{ itemId: string; accessoryId: string; quantity: 1 }>;
  replacements?: Array<{ incidentId: string; sizeId: string }>;
  /**
   * Thay phụ kiện bị sự cố. `accessoryId` = mẫu phụ kiện KHÁC muốn đổi sang
   * (cùng trang phục); bỏ trống để giữ nguyên mẫu, chỉ đổi chiếc vật lý.
   * `accessoryAssetId` bỏ trống để server tự chọn chiếc còn trống.
   */
  accessoryReplacements?: Array<{ incidentId: string; accessoryId?: string; accessoryAssetId?: string }>;
  note?: string;
};

export async function getBookingIncidents(bookingId: string) {
  return apiRequest<BookingIncidentsResponse>(`/bookings/${bookingId}/incidents`, { cache: "no-store" });
}

// ---------- Tab "Sự cố" của khách ----------

/** Một sự cố còn mở trong tab "Sự cố" của khách. */
export type MyIncidentItem = {
  id: string;
  itemKind: IncidentItemKind;
  reason: string;
  /** Nhãn tiếng Việt server dịch sẵn (FE không hiện mã kỹ thuật). */
  reasonLabel: string;
  status: IncidentStatus;
  dueAt: string;
  name: string | null;
  sizeLabel: string | null;
  imageUrl: string | null;
};

export type MyIncidentBooking = {
  bookingId: string;
  bookingCode: string;
  bookingStatus: string;
  rentalStartDate: string;
  rentalEndDate: string;
  incidents: MyIncidentItem[];
  pendingRequest: { id: string; countdownSeconds: number; requiresHold: boolean } | null;
};

export type MyIncidentsResponse = {
  /** Số ĐƠN đang có sự cố — con số hiện cạnh tab "Sự cố". */
  count: number;
  incidentCount: number;
  bookings: MyIncidentBooking[];
};

/** Các đơn đang có sự cố còn mở của khách đang đăng nhập. */
export async function getMyIncidents() {
  return apiRequest<MyIncidentsResponse>("/bookings/me/incidents", { cache: "no-store" });
}

export async function createBookingChangeRequest(bookingId: string, payload: CreateChangeRequestPayload) {
  return apiRequest<ChangeQuoteResponse>(`/bookings/${bookingId}/incidents/change-requests`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

/** Báo giá LIVE: chỉ tính tiền + danh sách món sau thay đổi, KHÔNG tạo yêu cầu/giữ chỗ. */
export async function previewBookingChangeRequest(bookingId: string, payload: CreateChangeRequestPayload) {
  return apiRequest<ChangeQuoteResponse>(`/bookings/${bookingId}/incidents/change-requests/preview`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function getBookingChangeRequest(bookingId: string, requestId: string) {
  return apiRequest<ChangeRequestDetail>(`/bookings/${bookingId}/change-requests/${requestId}`, { cache: "no-store" });
}

export async function cancelBookingChangeRequest(bookingId: string, requestId: string) {
  return apiRequest<{ id: string; status: string }>(`/bookings/${bookingId}/change-requests/${requestId}/cancel`, {
    method: "PATCH",
  });
}

export async function confirmBookingChangeRequest(bookingId: string, requestId: string) {
  return apiRequest<ConfirmChangeResponse>(`/bookings/${bookingId}/change-requests/${requestId}/confirm`, {
    method: "POST",
  });
}

export async function declineBookingIncident(bookingId: string, incidentId: string) {
  return apiRequest<{ id: string; status: string }>(`/bookings/${bookingId}/incidents/${incidentId}/decline`, {
    method: "POST",
  });
}

export async function getChangeRequestPaymentStatus(requestId: string) {
  return apiRequest<ChangeRequestPaymentStatus>(`/payments/change-requests/${requestId}/status`, { cache: "no-store" });
}

/**
 * Cấp lại link PayOS cho yêu cầu đổi sau khi khách huỷ ở cổng thanh toán
 * (orderCode cũ không tái sử dụng được). Server dùng lại link nếu nó vẫn sống.
 */
export async function retryChangeRequestPayment(requestId: string) {
  return apiRequest<ChangeRequestPaymentStatus>(`/payments/change-requests/${requestId}/retry`, {
    method: "POST",
  });
}

// ---------- §13.2 Manager/Staff — sự cố đổi mẫu ----------

export type StaffIncidentListItem = {
  id: string;
  bookingId: string;
  bookingCode: string;
  status: IncidentStatus;
  reason: string | null;
  dueAt: string;
  detectedAt: string;
  rentalStartDate: string;
  rentalEndDate: string;
  daysRemaining: number;
  /** Số ngày đã trễ so với ngày thuê (0 nếu chưa tới). */
  daysOverdue: number;
  bookingStatus: string;
  customer: { fullName: string | null; phone: string | null; email: string | null };
  item: {
    kind: IncidentItemKind;
    bookingItemId: string | null;
    bookingAccessoryItemId: string | null;
    assetCode: string | null;
    name: string | null;
    sizeLabel: string | null;
    imageUrl: string | null;
  };
};

export type StaffIncidentDetail = {
  id: string;
  bookingId: string;
  bookingCode: string;
  itemKind: IncidentItemKind;
  reason: string | null;
  /** Nhãn tiếng Việt server dịch sẵn cho `reason` (dữ liệu cũ có thể thiếu). */
  reasonLabel?: string | null;
  status: IncidentStatus;
  dueAt: string;
  detectedAt: string;
  assetCode: string | null;
  snapshot: IncidentSnapshot | null;
  resolution: string | null;
  /** Nhãn tiếng Việt server dịch sẵn cho `resolution` (dữ liệu cũ có thể thiếu). */
  resolutionLabel?: string | null;
  resolvedAt: string | null;
  note: string | null;
  item: unknown;
  accessoryItem: unknown;
  booking: {
    id: string;
    status: string;
    rentalStartDate: string;
    rentalEndDate: string;
    rentalTotal: number;
    depositTotal: number;
    customerId: string;
    customer: unknown;
    items: unknown[];
    accessoryItems: unknown[];
  };
  relatedRequests: Array<{
    id: string;
    type: string;
    status: string;
    source: string;
    chargeAmount: number;
    createdAt: string;
    /** Lúc yêu cầu được áp dụng vào đơn (dùng cho timeline xử lý sự cố). */
    appliedAt?: string | null;
    updatedAt?: string | null;
    note?: string | null;
  }>;
  /** Gợi ý mẫu thay thế — cùng nguồn `buildSuggestions` với trang khách (§13.3). */
  suggestions: IncidentSuggestion[];
  /** Tác động tiền của sự cố (VND). */
  settlement?: {
    bookingCancelled: boolean;
    /** Tổng phần chênh phải thu thêm của yêu cầu đã áp dụng. */
    extraChargeAmount: number;
    /** Số tiền sẽ hoàn (đơn huỷ: tiền đã thu; đơn giảm: hoàn dự kiến). */
    refundAmount: number;
    /** Số dư cọc hiện tại của đơn. */
    depositAmount: number;
  };
};

export type ManagerIncidentActionPayload = {
  action: "cancel" | "remove" | "proposal" | "preview";
  reason: string;
  type?: "replace" | "remove";
  /**
   * Chỉ dùng khi `action: "preview"`: loại email muốn xem trước.
   * Bỏ trống → đề xuất đổi mẫu.
   */
  previewAction?: "proposal" | "remove" | "cancel";
  /**
   * Sự cố áp dụng. Trang `/booking/incidents/[bookingId]` gộp theo ĐƠN nên gửi
   * toàn bộ sự cố đang mở; bỏ trống → chỉ áp dụng sự cố trong URL.
   */
  incidents?: string[];
  replacements?: Array<{ incidentId: string; sizeId: string }>;
  /** Thay/đổi mẫu phụ kiện (cùng trang phục). */
  accessoryReplacements?: Array<{ incidentId: string; accessoryId?: string; accessoryAssetId?: string }>;
  /** Checklist phụ kiện sau khi đổi trang phục: dòng cần bỏ. */
  removeAccessoryItemIds?: string[];
  addAccessories?: Array<{ itemId: string; accessoryId: string; quantity: 1 }>;
  /** Tiêu đề email tuỳ chỉnh (bản xem trước / khi gửi). Bỏ trống → server dùng mặc định. */
  emailSubject?: string;
  /** Lời nhắn mở đầu tuỳ chỉnh trong email gửi khách. */
  emailMessage?: string;
};

/** Kết quả dựng bản xem trước email (server tự dựng HTML, không nhận HTML từ client). */
export type ManagerIncidentEmailPreview = {
  action: "preview";
  /** Loại email đã dựng: đề xuất đổi mẫu, bỏ món hay huỷ đơn. */
  previewAction?: "proposal" | "remove" | "cancel";
  incidentId: string;
  bookingId: string;
  emailSubject: string;
  emailHtml: string;
  emailRecipient: string | null;
  /** Bản xem trước bỏ món có huỷ cả đơn không. */
  cancelled?: boolean;
  quote: Record<string, unknown> | null;
};

/** Trang danh sách sự cố có phân trang (server sắp sự cố còn mở lên đầu). */
export type StaffIncidentPage = {
  items: StaffIncidentListItem[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
};

export async function listStaffIncidents(query?: { status?: string; q?: string; page?: number; limit?: number }) {
  const params = new URLSearchParams();
  if (query?.status) params.set("status", query.status);
  if (query?.q) params.set("q", query.q);
  if (query?.page) params.set("page", String(query.page));
  if (query?.limit) params.set("limit", String(query.limit));
  const queryStr = params.toString() ? `?${params.toString()}` : "";
  return apiRequest<StaffIncidentPage>(`/bookings/staff/incidents${queryStr}`, { cache: "no-store" });
}

export async function getStaffIncident(incidentId: string) {
  return apiRequest<StaffIncidentDetail>(`/bookings/staff/incidents/${incidentId}`, { cache: "no-store" });
}

export async function applyStaffIncidentAction(incidentId: string, payload: ManagerIncidentActionPayload) {
  return apiRequest<{ incidentId: string; bookingId?: string; action: string; status?: string; requestId?: string }>(
    `/bookings/staff/incidents/${incidentId}/actions`,
    { method: "POST", body: JSON.stringify(payload) },
  );
}

/** Dựng bản xem trước email quản lý sắp gửi (không tạo yêu cầu, không giữ chỗ). */
export async function previewStaffIncidentEmail(incidentId: string, payload: ManagerIncidentActionPayload) {
  return apiRequest<ManagerIncidentEmailPreview>(`/bookings/staff/incidents/${incidentId}/actions`, {
    method: "POST",
    body: JSON.stringify({ ...payload, action: "preview" }),
  });
}

export async function runIncidentScan() {
  return apiRequest<{ opened: number; resolved: number }>("/bookings/staff/incidents/run-scan", { method: "POST" });
}

// ---------- Mobile Media Capture Session API ----------

export type MediaCaptureSessionResponse = {
  sessionId: string;
  captureToken: string;
  purpose: string;
  maxFiles: number;
  allowVideo: boolean;
  expiresAt: string;
};

export type MediaCaptureSessionState = {
  sessionId: string;
  purpose: string;
  maxFiles: number;
  allowVideo: boolean;
  urls: string[];
  expiresAt: string;
};

export type MobileCaptureTokenMeta = {
  sessionId: string;
  userId: string;
  role: string;
  purpose: string;
  maxFiles: number;
  allowVideo: boolean;
  uploadedCount: number;
  remaining: number;
  expiresAt: string;
};

export async function createMediaCaptureSession(payload: {
  purpose: string;
  maxFiles?: number;
  allowVideo?: boolean;
}) {
  return apiRequest<MediaCaptureSessionResponse>("/realtime/media-sessions", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function getMediaCaptureSession(sessionId: string) {
  return apiRequest<MediaCaptureSessionState>(`/realtime/media-sessions/${sessionId}`, {
    cache: "no-store",
  });
}

export async function getMobileCaptureMeta(token: string) {
  return apiRequest<MobileCaptureTokenMeta>(`/realtime/media-sessions/capture/${encodeURIComponent(token)}`, {
    authToken: null,
    cache: "no-store",
  });
}

export async function appendMobileCaptureUrl(token: string, url: string) {
  return apiRequest<{
    sessionId: string;
    urls: string[];
    uploadedCount: number;
    maxFiles: number;
    remaining: number;
  }>(`/realtime/media-sessions/capture/${encodeURIComponent(token)}`, {
    method: "POST",
    authToken: null,
    body: JSON.stringify({ url }),
  });
}

export async function syncMediaDraft(payload: {
  draftKey: string;
  purpose: string;
  urls: string[];
}) {
  return apiRequest<{ draftKey: string; urls: string[] }>("/realtime/media-sessions/drafts", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function getMediaDraft(draftKey: string) {
  return apiRequest<{ draftKey: string; urls: string[] }>(
    `/realtime/media-sessions/drafts?key=${encodeURIComponent(draftKey)}`,
    { cache: "no-store" },
  );
}


