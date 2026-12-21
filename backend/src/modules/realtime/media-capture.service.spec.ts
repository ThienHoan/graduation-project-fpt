import { BadRequestException, ForbiddenException, UnauthorizedException } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { AppRole } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MediaCaptureService } from "./media-capture.service";

const USER_ID = "00000000-0000-4000-8000-000000000011";
const OTHER_USER_ID = "00000000-0000-4000-8000-000000000099";

describe("MediaCaptureService", () => {
  let service: MediaCaptureService;
  let emitMediaSessionUpdated: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    process.env.SUPABASE_URL = "https://example.supabase.co";
    emitMediaSessionUpdated = vi.fn();
    const jwtService = new JwtService({ secret: "test-secret" });
    service = new MediaCaptureService(jwtService, {
      emitMediaSessionUpdated,
      emitMediaDraftUpdated: vi.fn(),
    } as never);
  });

  it("creates a capture session, appends owned URL, and emits realtime event", async () => {
    const created = await service.createSession(
      { id: USER_ID, role: AppRole.staff },
      { purpose: "handover", maxFiles: 5, allowVideo: true },
    );

    const url = `https://example.supabase.co/storage/v1/object/public/products/handover/${USER_ID}/00000001-0000-4000-8000-000000000001.jpg`;
    const appended = await service.appendCapturedUrl(created.captureToken, url);

    expect(appended.urls).toEqual([url]);
    expect(appended.uploadedCount).toBe(1);
    expect(emitMediaSessionUpdated).toHaveBeenCalledWith(USER_ID, {
      sessionId: created.sessionId,
      urls: [url],
      latestUrl: url,
    });
    expect(service.getSession({ id: USER_ID }, created.sessionId).urls).toEqual([url]);
  });

  it("rejects URL belonging to another user or wrong purpose", async () => {
    const created = await service.createSession(
      { id: USER_ID, role: AppRole.customer },
      { purpose: "return-evidence", maxFiles: 5 },
    );

    const foreignUrl = `https://example.supabase.co/storage/v1/object/public/products/return-evidence/${OTHER_USER_ID}/00000001-0000-4000-8000-000000000001.jpg`;
    await expect(service.appendCapturedUrl(created.captureToken, foreignUrl)).rejects.toThrow(
      BadRequestException,
    );
  });

  it("blocks another user from reading session URLs", async () => {
    const created = await service.createSession(
      { id: USER_ID, role: AppRole.staff },
      { purpose: "handover" },
    );

    expect(() => service.getSession({ id: OTHER_USER_ID }, created.sessionId)).toThrow(
      ForbiddenException,
    );
  });

  it("rejects invalid capture tokens", async () => {
    await expect(service.resolveCaptureToken("invalid-token")).rejects.toThrow(UnauthorizedException);
  });

  it("syncs draft URLs for the same user across devices", () => {
    const url = `https://example.supabase.co/storage/v1/object/public/products/handover/${USER_ID}/00000001-0000-4000-8000-000000000001.jpg`;
    const res = service.setDraft({ id: USER_ID }, "handover", "handover", [url]);
    expect(res.urls).toEqual([url]);
    expect(service.getDraft({ id: USER_ID }, "handover").urls).toEqual([url]);
  });
});
