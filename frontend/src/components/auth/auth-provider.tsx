"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { apiRequest } from "@/lib/api";
import {
  AUTH_SESSION_EXPIRED_EVENT,
  clearAuthSession,
  clearSessionExpiredNotice,
  notifySessionExpired,
  readStoredSession,
  storeAuthSession,
  toAuthenticatedUser,
  type AuthenticatedUser,
  type AuthSession,
} from "@/lib/auth";

type AuthStatus = "loading" | "authenticated" | "unauthenticated";

type AuthContextValue = {
  status: AuthStatus;
  session: AuthSession | null;
  user: AuthenticatedUser | null;
  signIn: (session: AuthSession) => void;
  signOut: () => void;
  replaceUser: (user: AuthenticatedUser) => void;
  refreshUser: () => Promise<AuthenticatedUser | null>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

function getInitialSession() {
  return typeof window === "undefined" ? null : readStoredSession();
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const initialSession = getInitialSession();
  const [session, setSession] = useState<AuthSession | null>(initialSession);
  const [status, setStatus] = useState<AuthStatus>(initialSession ? "loading" : "unauthenticated");
  const [expiredNotice, setExpiredNotice] = useState<string | null>(null);

  const signOut = useCallback(() => {
    clearAuthSession();
    setSession(null);
    setStatus("unauthenticated");
  }, []);

  const signIn = useCallback((nextSession: AuthSession) => {
    const normalizedSession = {
      accessToken: nextSession.accessToken,
      user: toAuthenticatedUser(nextSession.user),
      persist: nextSession.persist ?? true,
    };
    storeAuthSession(normalizedSession);
    setSession(normalizedSession);
    setStatus("authenticated");
    setExpiredNotice(null);
  }, []);

  const replaceUser = useCallback((user: AuthenticatedUser) => {
    setSession((currentSession) => {
      if (!currentSession) {
        return currentSession;
      }

      const nextSession = {
        ...currentSession,
        user: toAuthenticatedUser(user),
        persist: currentSession.persist ?? true,
      };
      storeAuthSession(nextSession);
      return nextSession;
    });
    setStatus("authenticated");
  }, []);

  const refreshUser = useCallback(async () => {
    const currentSession = readStoredSession();
    if (!currentSession?.accessToken) {
      signOut();
      return null;
    }

    const result = await apiRequest<AuthenticatedUser>("/auth/me", {
      authToken: currentSession.accessToken,
      cache: "no-store",
    });

    if (!result.success || !result.data) {
      const isAuthError =
        result.error === "UNAUTHORIZED" ||
        result.message?.includes("401") ||
        result.message?.includes("token") ||
        result.message?.includes("Invalid") ||
        result.message?.includes("expired") ||
        result.message?.includes("invalidated") ||
        result.message?.includes("Unauthorized") ||
        result.message?.includes("inactive");

      if (isAuthError) {
        notifySessionExpired("Phiên đăng nhập của bạn đã hết hạn hoặc không còn hiệu lực. Vui lòng đăng nhập lại.");
        signOut();
        return null;
      }

      // If it's a transient network issue or server restart, preserve current session
      setStatus("authenticated");
      return currentSession.user;
    }

    const nextSession = {
      accessToken: currentSession.accessToken,
      user: toAuthenticatedUser(result.data),
      persist: currentSession.persist ?? true,
    };
    signIn(nextSession);
    return nextSession.user;
  }, [signIn, signOut]);

  useEffect(() => {
    if (!session?.accessToken) {
      setStatus("unauthenticated");
      return;
    }

    setStatus("loading");
    void refreshUser();
  }, [refreshUser, session?.accessToken]);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const isAuthRoute = (pathname: string) =>
      ["/login", "/register", "/forgot-password", "/verify-email", "/change-password"].some((prefix) =>
        pathname.startsWith(prefix),
      );

    const handleSessionExpired = (event: Event) => {
      const custom = event as CustomEvent<{ message?: string }>;
      setSession(null);
      setStatus("unauthenticated");
      if (!isAuthRoute(window.location.pathname)) {
        setExpiredNotice(
          custom.detail?.message ??
            "Phiên đăng nhập của bạn đã hết hạn. Vui lòng đăng nhập lại để tiếp tục.",
        );
      }
    };

    const handleStorage = (event: StorageEvent) => {
      if (event.key !== "co_phuc_auth_session" && event.key !== null) return;
      const latest = readStoredSession();
      setSession(latest);
      setStatus(latest ? "authenticated" : "unauthenticated");
    };

    window.addEventListener(AUTH_SESSION_EXPIRED_EVENT, handleSessionExpired);
    window.addEventListener("storage", handleStorage);
    return () => {
      window.removeEventListener(AUTH_SESSION_EXPIRED_EVENT, handleSessionExpired);
      window.removeEventListener("storage", handleStorage);
    };
  }, []);

  const currentReturnUrl =
    typeof window !== "undefined"
      ? `${window.location.pathname}${window.location.search}`
      : "/";
  const loginAgainHref = `/login?expired=1&next=${encodeURIComponent(currentReturnUrl || "/")}`;

  const value = useMemo(() => ({ status, session, user: session?.user ?? null, signIn, signOut, replaceUser, refreshUser }), [refreshUser, replaceUser, session, signIn, signOut, status]);
  return (
    <AuthContext.Provider value={value}>
      {children}
      {expiredNotice ? (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="session-expired-title"
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 px-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-md rounded-2xl border border-amber-200 bg-white p-6 shadow-2xl">
            <h2 id="session-expired-title" className="font-display text-2xl font-bold text-ink">
              Phiên đăng nhập đã hết hạn
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-stone-600">
              {expiredNotice}
            </p>
            <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
              Dữ liệu giỏ hàng và lịch thuê bạn đang chọn vẫn được giữ nguyên.
            </p>
            <div className="mt-5 flex flex-wrap justify-end gap-3">
              <button
                type="button"
                onClick={() => {
                  clearSessionExpiredNotice();
                  setExpiredNotice(null);
                }}
                className="rounded-lg border border-stone-300 px-4 py-2 text-xs font-semibold text-stone-600 transition hover:bg-stone-50"
              >
                Để sau
              </button>
              <a
                href={loginAgainHref}
                className="rounded-lg bg-lotus px-5 py-2 text-xs font-semibold uppercase tracking-wider text-white transition hover:bg-oxblood"
              >
                Đăng nhập lại
              </a>
            </div>
          </div>
        </div>
      ) : null}
    </AuthContext.Provider>
  );
}

export function useOptionalAuth() {
  return useContext(AuthContext);
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within AuthProvider.");
  }

  return context;
}