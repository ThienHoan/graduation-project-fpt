/**
 * @blast-radius: logic
 * Unit tests for booking-draft persistence and resume URL resolution.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildBookingStepHref,
  clearBookingDraft,
  getBookingDraft,
  isValidDraftDateRange,
  resolveBookingResumeHref,
  saveBookingDraft,
} from "./booking-draft";

function futureIso(daysFromNow: number): string {
  const d = new Date(Date.now() + daysFromNow * 24 * 60 * 60 * 1000);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

describe("booking-draft", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("validates date ranges against today and ordering", () => {
    const start = futureIso(2);
    const end = futureIso(4);
    expect(isValidDraftDateRange(start, end)).toBe(true);
    expect(isValidDraftDateRange(end, start)).toBe(false);
    expect(isValidDraftDateRange("2020-01-01", "2020-01-03")).toBe(false);
    expect(isValidDraftDateRange(undefined, end)).toBe(false);
  });

  it("saves, merges, and clears booking draft in localStorage", () => {
    const start = futureIso(3);
    const end = futureIso(5);
    const eventSpy = vi.fn();
    window.addEventListener("booking-draft:updated", eventSpy);

    const saved1 = saveBookingDraft({ startDate: start, endDate: end, lastStep: "logistics" });
    expect(saved1.startDate).toBe(start);
    expect(saved1.endDate).toBe(end);
    expect(saved1.lastStep).toBe("logistics");

    const saved2 = saveBookingDraft({
      pickupMethod: "delivery",
      deliveryAddressId: "addr-1",
      shippingFee: 35000,
      lastStep: "review",
    });
    expect(saved2).toMatchObject({
      startDate: start,
      endDate: end,
      pickupMethod: "delivery",
      deliveryAddressId: "addr-1",
      shippingFee: 35000,
      lastStep: "review",
    });
    expect(getBookingDraft()).toEqual(saved2);
    expect(eventSpy).toHaveBeenCalledTimes(2);

    clearBookingDraft();
    expect(getBookingDraft()).toEqual({});
    window.removeEventListener("booking-draft:updated", eventSpy);
  });

  it("resolves resume href to date-selection, logistics, or review depending on saved draft", () => {
    expect(resolveBookingResumeHref()).toBe("/booking/date-selection");

    const start = futureIso(2);
    const end = futureIso(4);

    expect(
      resolveBookingResumeHref({ startDate: start, endDate: end, lastStep: "schedule" }),
    ).toBe(`/booking/date-selection?startDate=${start}&endDate=${end}`);

    expect(
      resolveBookingResumeHref({ startDate: start, endDate: end, lastStep: "logistics" }),
    ).toBe(`/booking/logistics?startDate=${start}&endDate=${end}`);

    expect(
      resolveBookingResumeHref({
        startDate: start,
        endDate: end,
        pickupMethod: "delivery",
        deliveryAddressId: "addr-9",
        shippingFee: 25000,
        lastStep: "review",
      }),
    ).toBe(
      `/booking/review?startDate=${start}&endDate=${end}&pickupMethod=delivery&deliveryAddressId=addr-9&shippingFee=25000`,
    );
  });

  it("builds step hrefs carrying forward saved parameters", () => {
    const start = futureIso(1);
    const end = futureIso(3);
    const href = buildBookingStepHref("schedule", {
      startDate: start,
      endDate: end,
      pickupMethod: "store_pickup",
      lastStep: "review",
    });
    expect(href).toBe(`/booking/date-selection?startDate=${start}&endDate=${end}`);
  });
});

