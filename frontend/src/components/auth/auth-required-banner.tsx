"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { AlertTriangle, LogIn } from "lucide-react";
import {
  AUTH_SESSION_CHANGED_EVENT,
  AUTH_SESSION_EXPIRED_EVENT,
  readSessionExpiredNotice,
  readStoredSession,
} from "@/lib/auth";

export function useStoredAuthState() {
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(true);
  const [expiredNotice, setExpiredNotice] = useState<string | null>(null);

  useEffect(() => {
    const sync = () => {
      const session = readStoredSession();
      setIsAuthenticated(Boolean(session?.accessToken));
      setExpiredNotice(session ? null : readSessionExpiredNotice());
    };
    sync();
    window.addEventListener(AUTH_SESSION_CHANGED_EVENT, sync);
    window.addEventListener(AUTH_SESSION_EXPIRED_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(AUTH_SESSION_CHANGED_EVENT, sync);
      window.removeEventListener(AUTH_SESSION_EXPIRED_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  return { isAuthenticated, expiredNotice };
}

type AuthRequiredBannerProps = {
  title: string;
  description: string;
  nextHref: string;
  expired?: boolean;
  compact?: boolean;
};

export function AuthRequiredBanner({
  title,
  description,
  nextHref,
  expired = false,
  compact = false,
}: AuthRequiredBannerProps) {
  const params = new URLSearchParams();
  if (expired) params.set("expired", "1");
  params.set("next", nextHref || "/");
  const loginHref = `/login?${params.toString()}`;
  const registerHref = `/register?next=${encodeURIComponent(nextHref || "/")}`;

  return (
    <div
      role="alert"
      className={`rounded-xl border border-amber-300 bg-amber-50 text-amber-950 ${
        compact ? "p-4" : "p-5 shadow-sm"
      }`}
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
          <div>
            <p className="text-sm font-semibold text-amber-950">{title}</p>
            <p className="mt-1 text-xs leading-relaxed text-amber-900/90">{description}</p>
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <Link
            href={loginHref}
            className="inline-flex items-center gap-1.5 rounded-lg bg-lotus px-4 py-2 text-xs font-semibold uppercase tracking-wider text-white shadow-sm transition hover:bg-oxblood"
          >
            <LogIn className="h-3.5 w-3.5" />
            {expired ? "Đăng nhập lại" : "Đăng nhập ngay"}
          </Link>
          <Link
            href={registerHref}
            className="inline-flex items-center rounded-lg border border-amber-300 bg-white px-3 py-2 text-xs font-semibold text-amber-900 transition hover:bg-amber-100/60"
          >
            Đăng ký
          </Link>
        </div>
      </div>
    </div>
  );
}

