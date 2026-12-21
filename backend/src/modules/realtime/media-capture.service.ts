import { randomUUID } from "node:crypto";
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import type { AppRole } from "@prisma/client";
import { assertOwnedEvidenceUrls, type EvidencePurpose } from "../../common/validation/evidence-url";
import { RealtimeService } from "./realtime.service";

const SESSION_TTL_MS = 15 * 60 * 1000;
const ALLOWED_PURPOSES = new Set<EvidencePurpose>([
  "handover",
  "complaint",
  "return-evidence",
  "return-package",
  "refund-proof",
]);

type CaptureTokenPayload = {
  kind?: string;
  sid?: string;
  sub?: string;
  role?: AppRole;
  purpose?: string;
  maxFiles?: number;
  allowVideo?: boolean;
  exp?: number;
};

type MediaSessionRecord = {
  sessionId: string;
  userId: string;
  role: AppRole;
  purpose: EvidencePurpose;
  maxFiles: number;
  allowVideo: boolean;
  urls: string[];
  expiresAt: number;
};

@Injectable()
export class MediaCaptureService {
  private readonly sessions = new Map<string, MediaSessionRecord>();
  private readonly drafts = new Map<string, { urls: string[]; expiresAt: number }>();

  constructor(
    private readonly jwtService: JwtService,
    private readonly realtime: RealtimeService,
  ) {}

  async createSession(
    user: { id: string; role: AppRole },
    input: { purpose: string; maxFiles?: number; allowVideo?: boolean },
  ) {
    this.pruneExpired();
    if (!ALLOWED_PURPOSES.has(input.purpose as EvidencePurpose)) {
      throw new BadRequestException("Mục đích tải tệp không hỗ trợ chụp từ điện thoại.");
    }
    const purpose = input.purpose as EvidencePurpose;
    const maxFiles = Math.min(20, Math.max(1, Number(input.maxFiles ?? 10)));
    const allowVideo = input.allowVideo !== false;
    const sessionId = randomUUID();
    const expiresAt = Date.now() + SESSION_TTL_MS;

    const record: MediaSessionRecord = {
      sessionId,
      userId: user.id,
      role: user.role,
      purpose,
      maxFiles,
      allowVideo,
      urls: [],
      expiresAt,
    };
    this.sessions.set(sessionId, record);

    const captureToken = await this.jwtService.signAsync(
      {
        kind: "media_capture",
        sid: sessionId,
        sub: user.id,
        role: user.role,
        purpose: input.purpose,
        maxFiles,
        allowVideo,
      },
      { expiresIn: "15m" },
    );

    return {
      sessionId,
      captureToken,
      purpose: input.purpose,
      maxFiles,
      allowVideo,
      expiresAt: new Date(expiresAt).toISOString(),
    };
  }

  getSession(user: { id: string }, sessionId: string) {
    this.pruneExpired();
    const session = this.sessions.get(sessionId);
    if (!session) {
      throw new NotFoundException("Phiên chụp ảnh đã hết hạn hoặc không tồn tại.");
    }
    if (session.userId !== user.id) {
      throw new ForbiddenException("Bạn không có quyền truy cập phiên chụp ảnh này.");
    }
    return {
      sessionId: session.sessionId,
      purpose: session.purpose,
      maxFiles: session.maxFiles,
      allowVideo: session.allowVideo,
      urls: [...session.urls],
      expiresAt: new Date(session.expiresAt).toISOString(),
    };
  }

  async resolveCaptureToken(token: string) {
    const session = await this.verifyAndLoadSession(token);
    return {
      sessionId: session.sessionId,
      userId: session.userId,
      role: session.role,
      purpose: session.purpose,
      maxFiles: session.maxFiles,
      allowVideo: session.allowVideo,
      uploadedCount: session.urls.length,
      remaining: Math.max(0, session.maxFiles - session.urls.length),
      expiresAt: new Date(session.expiresAt).toISOString(),
    };
  }

  async appendCapturedUrl(token: string, rawUrl: string) {
    const session = await this.verifyAndLoadSession(token);
    const [validatedUrl] = assertOwnedEvidenceUrls([rawUrl], {
      purpose: session.purpose,
      ownerId: session.userId,
    });

    if (!session.urls.includes(validatedUrl)) {
      if (session.urls.length >= session.maxFiles) {
        throw new BadRequestException(`Phiên này chỉ cho phép tối đa ${session.maxFiles} tệp.`);
      }
      session.urls.push(validatedUrl);
    }

    this.realtime.emitMediaSessionUpdated(session.userId, {
      sessionId: session.sessionId,
      urls: [...session.urls],
      latestUrl: validatedUrl,
    });

    return {
      sessionId: session.sessionId,
      urls: [...session.urls],
      uploadedCount: session.urls.length,
      maxFiles: session.maxFiles,
      remaining: Math.max(0, session.maxFiles - session.urls.length),
    };
  }

  private async verifyAndLoadSession(token: string): Promise<MediaSessionRecord> {
    this.pruneExpired();
    let payload: CaptureTokenPayload;
    try {
      payload = await this.jwtService.verifyAsync<CaptureTokenPayload>(token);
    } catch {
      throw new UnauthorizedException("Mã QR chụp ảnh không hợp lệ hoặc đã hết hạn.");
    }
    if (
      payload.kind !== "media_capture" ||
      !payload.sid ||
      !payload.sub ||
      !payload.role ||
      !payload.purpose ||
      !ALLOWED_PURPOSES.has(payload.purpose as EvidencePurpose)
    ) {
      throw new UnauthorizedException("Mã QR chụp ảnh không hợp lệ.");
    }
    const purpose = payload.purpose as EvidencePurpose;

    const existing = this.sessions.get(payload.sid);
    if (existing) return existing;

    const expiresAt = payload.exp ? payload.exp * 1000 : Date.now() + SESSION_TTL_MS;
    if (expiresAt <= Date.now()) {
      throw new UnauthorizedException("Mã QR chụp ảnh đã hết hạn.");
    }

    const restored: MediaSessionRecord = {
      sessionId: payload.sid,
      userId: payload.sub,
      role: payload.role,
      purpose,
      maxFiles: Math.min(20, Math.max(1, Number(payload.maxFiles ?? 10))),
      allowVideo: payload.allowVideo !== false,
      urls: [],
      expiresAt,
    };
    this.sessions.set(payload.sid, restored);
    return restored;
  }

  setDraft(user: { id: string }, draftKey: string, purpose: string, rawUrls: string[]) {
    this.pruneExpired();
    if (!ALLOWED_PURPOSES.has(purpose as EvidencePurpose)) {
      throw new BadRequestException("Mục đích tải tệp không hợp lệ.");
    }
    const validated = rawUrls.length
      ? assertOwnedEvidenceUrls(rawUrls, {
          purpose: purpose as EvidencePurpose,
          ownerId: user.id,
        })
      : [];
    const key = `${user.id}:${draftKey}`;
    this.drafts.set(key, {
      urls: validated,
      expiresAt: Date.now() + SESSION_TTL_MS,
    });
    this.realtime.emitMediaDraftUpdated(user.id, {
      draftKey,
      urls: validated,
    });
    return { draftKey, urls: validated };
  }

  getDraft(user: { id: string }, draftKey: string) {
    this.pruneExpired();
    const record = this.drafts.get(`${user.id}:${draftKey}`);
    return { draftKey, urls: record ? [...record.urls] : [] };
  }

  private pruneExpired() {
    const now = Date.now();
    for (const [id, record] of this.sessions.entries()) {
      if (record.expiresAt <= now) {
        this.sessions.delete(id);
      }
    }
    for (const [key, record] of this.drafts.entries()) {
      if (record.expiresAt <= now) {
        this.drafts.delete(key);
      }
    }
  }
}
