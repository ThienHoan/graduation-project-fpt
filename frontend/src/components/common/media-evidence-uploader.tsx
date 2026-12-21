"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Camera,
  FolderOpen,
  Loader2,
  QrCode,
  Smartphone,
  Trash2,
  Video,
  X,
} from "lucide-react";
import {
  createMediaCaptureSession,
  getMediaCaptureSession,
  type MediaCaptureSessionResponse,
} from "@/lib/api";
import { readStoredAccessToken } from "@/lib/auth";
import { subscribeRealtimeSocket } from "@/lib/realtime";
import { uploadFile, type UploadPurpose } from "@/lib/upload";
import {
  ACCEPTED_IMAGE_MIME,
  ACCEPTED_MEDIA_MIME,
  validateMediaFileBeforeUpload,
} from "@/lib/media";
import { MediaLightbox } from "./media-lightbox";
import { MediaThumbnailButton } from "./media-thumbnail";
import { QrCodeSvg } from "./qr-code-svg";
import { WebcamCaptureModal } from "./webcam-capture-modal";

type Props = {
  purpose: UploadPurpose;
  urls: string[];
  onChange: (nextUrls: string[]) => void;
  maxFiles?: number;
  allowVideo?: boolean;
  disabled?: boolean;
  onUploadingChange?: (uploading: boolean) => void;
  onError?: (message: string) => void;
  label?: string;
  emptyText?: string;
  webcamTitle?: string;
  webcamSubtitle?: string;
};

export function MediaEvidenceUploader({
  purpose,
  urls,
  onChange,
  maxFiles = 10,
  allowVideo = true,
  disabled = false,
  onUploadingChange,
  onError,
  label,
  emptyText = "Chưa có tệp nào. Bạn có thể chụp trực tiếp bằng Webcam, Camera điện thoại hoặc tải file ảnh/video từ máy.",
  webcamTitle,
  webcamSubtitle,
}: Props) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const mobilePhotoInputRef = useRef<HTMLInputElement | null>(null);
  const mobileVideoInputRef = useRef<HTMLInputElement | null>(null);

  const [uploading, setUploading] = useState(false);
  const [webcamOpen, setWebcamOpen] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const [qrLoading, setQrLoading] = useState(false);
  const [qrSession, setQrSession] = useState<MediaCaptureSessionResponse | null>(null);
  const [qrSyncedCount, setQrSyncedCount] = useState(0);
  const [dragOver, setDragOver] = useState(false);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  const urlsRef = useRef(urls);
  urlsRef.current = urls;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const mergeIncomingUrls = useCallback((incoming: string[]) => {
    if (!Array.isArray(incoming) || incoming.length === 0) return;
    const current = urlsRef.current;
    const fresh = incoming.filter((u) => !current.includes(u));
    if (fresh.length === 0) return;
    const allowed = Math.max(0, maxFiles - current.length);
    if (allowed <= 0) return;
    const next = [...current, ...fresh.slice(0, allowed)];
    urlsRef.current = next;
    setQrSyncedCount((prev) => prev + fresh.slice(0, allowed).length);
    onChangeRef.current(next);
  }, [maxFiles]);

  async function openQrCapture() {
    if (isBusy || remaining <= 0) return;
    setQrOpen(true);
    setQrLoading(true);
    setQrSession(null);
    setQrSyncedCount(0);
    const res = await createMediaCaptureSession({
      purpose,
      maxFiles: remaining,
      allowVideo,
    });
    setQrLoading(false);
    if (!res.success || !res.data) {
      setQrOpen(false);
      onError?.(res.message ?? "Không thể tạo mã QR chụp ảnh.");
      return;
    }
    setQrSession(res.data);
  }

  useEffect(() => {
    if (!qrOpen || !qrSession) return;
    const sessionId = qrSession.sessionId;
    const token = readStoredAccessToken();

    let attachedSocket: { off: (ev: string, fn: (...args: any[]) => void) => void } | null = null;
    let attachedHandler: ((payload: { sessionId?: string; urls?: string[] }) => void) | null = null;

    const unsub = token
      ? subscribeRealtimeSocket(token, (socket) => {
          const handler = (payload: { sessionId?: string; urls?: string[] }) => {
            if (payload?.sessionId !== sessionId || !Array.isArray(payload.urls)) return;
            mergeIncomingUrls(payload.urls);
          };
          attachedSocket = socket;
          attachedHandler = handler;
          socket.on("media-session.updated", handler);
        })
      : undefined;

    const timer = setInterval(() => {
      void getMediaCaptureSession(sessionId).then((res) => {
        if (res.success && res.data?.urls) {
          mergeIncomingUrls(res.data.urls);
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
  }, [qrOpen, qrSession, mergeIncomingUrls]);

  const qrCaptureUrl =
    qrSession && typeof window !== "undefined"
      ? `${window.location.origin}/mobile-capture?token=${encodeURIComponent(qrSession.captureToken)}`
      : "";

  const remaining = Math.max(0, maxFiles - urls.length);
  const isBusy = disabled || uploading;

  function setBusy(next: boolean) {
    setUploading(next);
    onUploadingChange?.(next);
  }

  async function uploadAndAppendFiles(files: File[]) {
    if (files.length === 0) return;
    if (urls.length + files.length > maxFiles) {
      onError?.(`Chỉ được tải lên tối đa ${maxFiles} tệp.`);
      return;
    }

    for (const file of files) {
      const validationError = validateMediaFileBeforeUpload(file, allowVideo);
      if (validationError) {
        onError?.(validationError);
        return;
      }
    }

    setBusy(true);
    try {
      const uploaded: string[] = [];
      for (const file of files) {
        uploaded.push(await uploadFile(file, purpose));
      }
      onChange([...urls, ...uploaded]);
    } catch (err) {
      onError?.(err instanceof Error ? err.message : "Tải tệp thất bại.");
    } finally {
      setBusy(false);
    }
  }

  async function handleWebcamCaptureFile(file: File) {
    if (urls.length >= maxFiles) {
      throw new Error(`Chỉ được tải lên tối đa ${maxFiles} tệp.`);
    }
    const validationError = validateMediaFileBeforeUpload(file, allowVideo);
    if (validationError) {
      throw new Error(validationError);
    }
    setBusy(true);
    try {
      const uploadedUrl = await uploadFile(file, purpose);
      onChange([...urls, uploadedUrl]);
    } finally {
      setBusy(false);
    }
  }

  function handleInputChange(event: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    void uploadAndAppendFiles(files);
  }

  function handleDrop(event: React.DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragOver(false);
    if (isBusy || remaining <= 0) return;
    const files = Array.from(event.dataTransfer.files ?? []);
    void uploadAndAppendFiles(files);
  }

  return (
    <div className="space-y-2.5">
      {label && (
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-ink">{label}</span>
          <span className="text-[11px] text-stone-500">
            {urls.length}/{maxFiles} tệp
          </span>
        </div>
      )}

      {/* Hidden inputs */}
      <input
        ref={mobilePhotoInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        disabled={isBusy || remaining <= 0}
        onChange={handleInputChange}
        className="hidden"
      />
      {allowVideo && (
        <input
          ref={mobileVideoInputRef}
          type="file"
          accept="video/*"
          capture="environment"
          disabled={isBusy || remaining <= 0}
          onChange={handleInputChange}
          className="hidden"
        />
      )}
      <input
        ref={fileInputRef}
        type="file"
        accept={allowVideo ? ACCEPTED_MEDIA_MIME : ACCEPTED_IMAGE_MIME}
        multiple
        disabled={isBusy || remaining <= 0}
        onChange={handleInputChange}
        className="hidden"
      />

      {/* Action buttons */}
      {!disabled && (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={isBusy || remaining <= 0}
            onClick={() => setWebcamOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-jade to-emerald-700 px-3 py-2 text-xs font-semibold text-white shadow-2xs transition hover:brightness-105 disabled:opacity-50"
          >
            <Camera className="h-3.5 w-3.5" />
            <span>{allowVideo ? "Webcam (Ảnh/Video)" : "Chụp Webcam"}</span>
          </button>

          <button
            type="button"
            disabled={isBusy || remaining <= 0}
            onClick={() => mobilePhotoInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-sand bg-white px-3 py-2 text-xs font-semibold text-ink transition hover:border-lotus/50 hover:bg-parchment/50 disabled:opacity-50"
            title="Mở camera điện thoại để chụp ảnh"
          >
            <Smartphone className="h-3.5 w-3.5 text-lotus" />
            <span>Chụp ĐT</span>
          </button>

          {allowVideo && (
            <button
              type="button"
              disabled={isBusy || remaining <= 0}
              onClick={() => mobileVideoInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-sand bg-white px-3 py-2 text-xs font-semibold text-ink transition hover:border-lotus/50 hover:bg-parchment/50 disabled:opacity-50"
              title="Mở camera điện thoại để quay video"
            >
              <Video className="h-3.5 w-3.5 text-rose-600" />
              <span>Quay ĐT</span>
            </button>
          )}

          <button
            type="button"
            disabled={isBusy || remaining <= 0}
            onClick={() => void openQrCapture()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-800 transition hover:bg-indigo-100 disabled:opacity-50"
            title="Quét mã QR bằng điện thoại để chụp ảnh và đẩy thẳng lên màn hình máy tính"
          >
            <QrCode className="h-3.5 w-3.5 text-indigo-700" />
            <span>Chụp từ ĐT (QR)</span>
          </button>

          <button
            type="button"
            disabled={isBusy || remaining <= 0}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-lotus/40 bg-lotus/5 px-3 py-2 text-xs font-semibold text-lotus transition hover:bg-lotus/10 disabled:opacity-50"
          >
            <FolderOpen className="h-3.5 w-3.5" />
            <span>{allowVideo ? "Tải ảnh / video" : "Tải file ảnh"}</span>
          </button>
        </div>
      )}

      {uploading && (
        <div className="flex items-center gap-2 rounded-xl border border-lotus/20 bg-lotus/10 px-3 py-2 text-xs font-medium text-lotus">
          <Loader2 className="h-4 w-4 animate-spin shrink-0" />
          <span>Đang tải tệp lên kho bằng chứng...</span>
        </div>
      )}

      {/* Preview / Dropzone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          if (!isBusy && remaining > 0) setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={handleDrop}
        className={`rounded-xl border transition ${
          dragOver
            ? "border-lotus bg-lotus/5"
            : urls.length === 0
              ? "border-dashed border-sand bg-parchment/40"
              : "border-transparent"
        }`}
      >
        {urls.length === 0 ? (
          <div className="p-5 text-center text-xs text-stone-500">
            <p>{emptyText}</p>
            <p className="mt-1 text-[11px] text-stone-400">
              {allowVideo
                ? "Hỗ trợ JPG, PNG, WEBP (tối đa 5MB) và MP4, WEBM, MOV (tối đa 10MB)."
                : "Hỗ trợ JPG, PNG, WEBP (tối đa 5MB)."}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4">
            {urls.map((url, idx) => (
              <div
                key={`${url}-${idx}`}
                className="group relative aspect-square overflow-hidden rounded-lg border border-sand bg-parchment"
              >
                <MediaThumbnailButton
                  url={url}
                  alt={`Bằng chứng ${idx + 1}`}
                  onClick={() => setLightboxIndex(idx)}
                  className="h-full w-full"
                />
                {!disabled && (
                  <button
                    type="button"
                    onClick={() => onChange(urls.filter((_, i) => i !== idx))}
                    className="absolute right-1 top-1 z-10 rounded-full bg-black/65 p-1 text-white opacity-90 transition hover:bg-black sm:opacity-0 sm:group-hover:opacity-100"
                    title="Xóa tệp"
                    aria-label={`Xóa tệp ${idx + 1}`}
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      <WebcamCaptureModal
        isOpen={webcamOpen}
        onClose={() => setWebcamOpen(false)}
        onCaptureFile={handleWebcamCaptureFile}
        allowVideo={allowVideo}
        maxRemaining={remaining}
        title={webcamTitle}
        subtitle={webcamSubtitle}
      />

      <MediaLightbox
        urls={urls}
        activeIndex={lightboxIndex}
        onClose={() => setLightboxIndex(null)}
        onChangeIndex={setLightboxIndex}
      />

      {qrOpen && typeof document !== "undefined" && createPortal(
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
                onClick={() => setQrOpen(false)}
                className="rounded-lg p-1 text-stone-500 hover:bg-parchment hover:text-ink"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 flex flex-col items-center justify-center space-y-3 text-center">
              {qrLoading || !qrCaptureUrl ? (
                <div className="flex h-48 w-48 items-center justify-center rounded-xl border border-sand bg-mist">
                  <Loader2 className="h-8 w-8 animate-spin text-lotus" />
                </div>
              ) : (
                <div className="rounded-xl border border-sand bg-white p-3 shadow-2xs">
                  <QrCodeSvg value={qrCaptureUrl} size={196} />
                </div>
              )}

              <div className="w-full rounded-xl bg-parchment/70 px-3 py-2 text-xs text-stone-700">
                {qrSyncedCount > 0 ? (
                  <span className="font-semibold text-emerald-700">
                    ✔ Đã nhận {qrSyncedCount} tệp từ điện thoại!
                  </span>
                ) : (
                  <span>Mở camera điện thoại quét mã QR trên để chụp ảnh/video.</span>
                )}
              </div>

              <button
                type="button"
                onClick={() => setQrOpen(false)}
                className="w-full rounded-xl bg-lotus px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-oxblood"
              >
                {qrSyncedCount > 0 ? `Xong (${qrSyncedCount} tệp đã nhận)` : "Đóng"}
              </button>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}
