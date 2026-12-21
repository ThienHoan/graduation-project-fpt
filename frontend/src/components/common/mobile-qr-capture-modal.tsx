"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Loader2, QrCode, X } from "lucide-react";
import {
  createMediaCaptureSession,
  getMediaCaptureSession,
  type MediaCaptureSessionResponse,
} from "@/lib/api";
import { readStoredAccessToken } from "@/lib/auth";
import { subscribeRealtimeSocket } from "@/lib/realtime";
import { type UploadPurpose } from "@/lib/upload";
import { QrCodeSvg } from "./qr-code-svg";

type Props = {
  isOpen: boolean;
  onClose: () => void;
  purpose: UploadPurpose;
  maxFiles?: number;
  allowVideo?: boolean;
  onUrlsSynced: (newUrls: string[]) => void | Promise<void>;
  onError?: (message: string) => void;
};

export function MobileQrCaptureModal({
  isOpen,
  onClose,
  purpose,
  maxFiles = 10,
  allowVideo = true,
  onUrlsSynced,
  onError,
}: Props) {
  const [loading, setLoading] = useState(false);
  const [session, setSession] = useState<MediaCaptureSessionResponse | null>(null);
  const [syncedCount, setSyncedCount] = useState(0);

  const seenUrlsRef = useRef<Set<string>>(new Set());
  const onUrlsSyncedRef = useRef(onUrlsSynced);
  onUrlsSyncedRef.current = onUrlsSynced;
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!isOpen) {
      setSession(null);
      setSyncedCount(0);
      seenUrlsRef.current = new Set();
      return;
    }

    let cancelled = false;
    setLoading(true);
    setSession(null);
    setSyncedCount(0);
    seenUrlsRef.current = new Set();

    void createMediaCaptureSession({ purpose, maxFiles, allowVideo }).then((res) => {
      if (cancelled) return;
      setLoading(false);
      if (!res.success || !res.data) {
        onCloseRef.current();
        onErrorRef.current?.(res.message ?? "Không thể tạo mã QR chụp ảnh.");
        return;
      }
      setSession(res.data);
    });

    return () => {
      cancelled = true;
    };
  }, [isOpen, purpose, maxFiles, allowVideo]);

  useEffect(() => {
    if (!isOpen || !session) return;
    const sessionId = session.sessionId;
    const token = readStoredAccessToken();

    const handleIncoming = (incoming: string[]) => {
      if (!Array.isArray(incoming) || incoming.length === 0) return;
      const fresh = incoming.filter((u) => !seenUrlsRef.current.has(u));
      if (fresh.length === 0) return;
      for (const u of fresh) seenUrlsRef.current.add(u);
      setSyncedCount((prev) => prev + fresh.length);
      void onUrlsSyncedRef.current(fresh);
    };

    let attachedSocket: { off: (ev: string, fn: (...args: any[]) => void) => void } | null = null;
    let attachedHandler: ((payload: { sessionId?: string; urls?: string[] }) => void) | null = null;

    const unsub = token
      ? subscribeRealtimeSocket(token, (socket) => {
          const handler = (payload: { sessionId?: string; urls?: string[] }) => {
            if (payload?.sessionId !== sessionId || !Array.isArray(payload.urls)) return;
            handleIncoming(payload.urls);
          };
          attachedSocket = socket;
          attachedHandler = handler;
          socket.on("media-session.updated", handler);
        })
      : undefined;

    const timer = setInterval(() => {
      void getMediaCaptureSession(sessionId).then((res) => {
        if (res.success && res.data?.urls) {
          handleIncoming(res.data.urls);
        }
      });
    }, 2500);

    return () => {
      if (attachedSocket && attachedHandler) {
        attachedSocket.off("media-session.updated", attachedHandler);
      }
      unsub?.();
      clearInterval(timer);
    };
  }, [isOpen, session]);

  if (!isOpen || typeof document === "undefined") return null;

  const qrCaptureUrl =
    session && typeof window !== "undefined"
      ? `${window.location.origin}/mobile-capture?token=${encodeURIComponent(session.captureToken)}`
      : "";

  return createPortal(
    <div className="fixed inset-0 z-[9995] flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
      <div className="w-full max-w-sm rounded-2xl border border-sand bg-white p-5 shadow-xl">
        <div className="flex items-center justify-between border-b border-sand pb-3">
          <div className="flex items-center gap-2">
            <QrCode className="h-5 w-5 text-indigo-700" />
            <div>
              <h4 className="font-display text-base font-bold text-ink">Quét QR bằng điện thoại</h4>
              <p className="text-[11px] text-stone-500">Ảnh chụp sẽ hiện ngay tại đây, không cần tải lại trang</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-stone-500 hover:bg-parchment hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 flex flex-col items-center justify-center space-y-3 text-center">
          {loading || !qrCaptureUrl ? (
            <div className="flex h-48 w-48 items-center justify-center rounded-xl border border-sand bg-mist">
              <Loader2 className="h-8 w-8 animate-spin text-lotus" />
            </div>
          ) : (
            <div className="rounded-xl border border-sand bg-white p-3 shadow-2xs">
              <QrCodeSvg value={qrCaptureUrl} size={196} />
            </div>
          )}

          <div className="w-full rounded-xl bg-parchment/70 px-3 py-2 text-xs text-stone-700">
            {syncedCount > 0 ? (
              <span className="font-semibold text-emerald-700">
                ✔ Đã nhận {syncedCount} tệp từ điện thoại!
              </span>
            ) : (
              <span>Mở camera điện thoại quét mã QR trên để chụp ảnh/video.</span>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-full rounded-xl bg-lotus px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-oxblood"
          >
            {syncedCount > 0 ? `Xong (${syncedCount} tệp đã nhận)` : "Đóng"}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
