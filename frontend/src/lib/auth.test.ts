/**
 * @blast-radius: auth
 * Unit tests for JWT expiry detection and session expiration notification.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AUTH_SESSION_EXPIRED_EVENT,
  clearAuthSession,
  clearSessionExpiredNotice,
  isJwtExpired,
  readSessionExpiredNotice,
  readStoredSession,
  storeAuthSession,
} from "./auth";

function makeJwtWithExp(expSeconds: number): string {
  const header = btoa(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const payload = btoa(JSON.stringify({ sub: "u-1", exp: expSeconds }));
  return `${header}.${payload}.sig`;
}

describe("auth session expiry", () => {
  afterEach(() => {
    clearAuthSession();
    clearSessionExpiredNotice();
    vi.restoreAllMocks();
  });

  it("treats non-JWT strings and future JWTs as non-expired", () => {
    expect(isJwtExpired("jwt-token")).toBe(false);
    const futureExp = Math.floor(Date.now() / 1000) + 3600;
    expect(isJwtExpired(makeJwtWithExp(futureExp))).toBe(false);
  });

  it("clears expired JWT session and emits session-expired notification on read", () => {
    const expiredExp = Math.floor(Date.now() / 1000) - 60;
    storeAuthSession({
      accessToken: makeJwtWithExp(expiredExp),
      user: {
        id: "u-1",
        email: "customer@example.com",
        role: "customer",
        isActive: true,
        fullName: "Nguyễn Văn A",
        phone: null,
      },
    });

    const listener = vi.fn();
    window.addEventListener(AUTH_SESSION_EXPIRED_EVENT, listener);

    const session = readStoredSession();
    expect(session).toBeNull();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(readSessionExpiredNotice()).toMatch(/Phiên đăng nhập/i);

    window.removeEventListener(AUTH_SESSION_EXPIRED_EVENT, listener);
  });
});
