"use client";

import { normalizePickupMethod, type PickupMethod } from "./api";

const BOOKING_DRAFT_STORAGE_KEY = "co_phuc_booking_draft";
export const BOOKING_DRAFT_UPDATED_EVENT = "booking-draft:updated";

export type BookingDraftStep = "schedule" | "logistics" | "review";

export type BookingDraft = {
  startDate?: string;
  endDate?: string;
  pickupMethod?: PickupMethod;
  deliveryAddressId?: string;
  shippingFee?: number;
  paymentMethod?: "cash" | "qr_code";
  voucherCode?: string;
  lastStep?: BookingDraftStep;
};

function todayVnIso(): string {
  const vnNow = new Date(Date.now() + 7 * 60 * 60 * 1000);
  return vnNow.toISOString().slice(0, 10);
}

function isIsoDate(val: unknown): val is string {
  return typeof val === "string" && /^\d{4}-\d{2}-\d{2}$/.test(val);
}

export function isValidDraftDateRange(startDate?: string, endDate?: string): boolean {
  if (!isIsoDate(startDate) || !isIsoDate(endDate)) return false;
  if (endDate < startDate) return false;
  return startDate >= todayVnIso();
}

export function getBookingDraft(): BookingDraft {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(BOOKING_DRAFT_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object") return {};

    const pickupMethod = parsed.pickupMethod
      ? normalizePickupMethod(String(parsed.pickupMethod)) ?? undefined
      : undefined;

    return {
      startDate: isIsoDate(parsed.startDate) ? parsed.startDate : undefined,
      endDate: isIsoDate(parsed.endDate) ? parsed.endDate : undefined,
      pickupMethod,
      deliveryAddressId: typeof parsed.deliveryAddressId === "string" && parsed.deliveryAddressId ? parsed.deliveryAddressId : undefined,
      shippingFee: typeof parsed.shippingFee === "number" && Number.isFinite(parsed.shippingFee) && parsed.shippingFee >= 0 ? parsed.shippingFee : undefined,
      paymentMethod: parsed.paymentMethod === "cash" || parsed.paymentMethod === "qr_code" ? parsed.paymentMethod : undefined,
      voucherCode: typeof parsed.voucherCode === "string" && parsed.voucherCode.trim() ? parsed.voucherCode.trim().toUpperCase() : undefined,
      lastStep:
        parsed.lastStep === "schedule" || parsed.lastStep === "logistics" || parsed.lastStep === "review"
          ? parsed.lastStep
          : undefined,
    };
  } catch {
    return {};
  }
}

export function saveBookingDraft(patch: Partial<BookingDraft>): BookingDraft {
  const current = getBookingDraft();
  const next: BookingDraft = { ...current, ...patch };
  if (next.pickupMethod === "store_pickup") {
    delete next.deliveryAddressId;
    delete next.shippingFee;
  }
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(BOOKING_DRAFT_STORAGE_KEY, JSON.stringify(next));
      window.dispatchEvent(new CustomEvent(BOOKING_DRAFT_UPDATED_EVENT));
    } catch {
      // Ignore storage quota / private mode errors
    }
  }
  return next;
}

export function clearBookingDraft(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(BOOKING_DRAFT_STORAGE_KEY);
    window.dispatchEvent(new CustomEvent(BOOKING_DRAFT_UPDATED_EVENT));
  } catch {
    // Ignore
  }
}

export function buildBookingStepHref(step: BookingDraftStep, draftInput?: BookingDraft): string {
  const draft = draftInput ?? getBookingDraft();
  const params = new URLSearchParams();
  const validDates = isValidDraftDateRange(draft.startDate, draft.endDate);

  if (validDates && draft.startDate && draft.endDate) {
    params.set("startDate", draft.startDate);
    params.set("endDate", draft.endDate);
  }

  if (step === "schedule") {
    const qs = params.toString();
    return qs ? `/booking/date-selection?${qs}` : "/booking/date-selection";
  }

  if (draft.pickupMethod) {
    params.set("pickupMethod", draft.pickupMethod);
    if (draft.pickupMethod === "delivery" && draft.deliveryAddressId) {
      params.set("deliveryAddressId", draft.deliveryAddressId);
      if (typeof draft.shippingFee === "number" && draft.shippingFee > 0) {
        params.set("shippingFee", String(draft.shippingFee));
      }
    }
  }

  const qs = params.toString();
  if (step === "logistics") {
    return qs ? `/booking/logistics?${qs}` : "/booking/logistics";
  }
  return qs ? `/booking/review?${qs}` : "/booking/review";
}

export function resolveBookingResumeHref(draftInput?: BookingDraft): string {
  const draft = draftInput ?? getBookingDraft();
  if (!isValidDraftDateRange(draft.startDate, draft.endDate)) {
    return "/booking/date-selection";
  }

  if (
    draft.lastStep === "review" &&
    draft.pickupMethod &&
    (draft.pickupMethod !== "delivery" || Boolean(draft.deliveryAddressId))
  ) {
    return buildBookingStepHref("review", draft);
  }

  if (draft.lastStep === "logistics" || draft.lastStep === "review") {
    return buildBookingStepHref("logistics", draft);
  }

  return buildBookingStepHref("schedule", draft);
}

