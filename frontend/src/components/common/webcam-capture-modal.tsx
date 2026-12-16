"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  Camera,
  Check,
  Loader2,
  RefreshCw,
  RotateCcw,
  Square,
  Video,
  X,
} from "lucide-react";

type Props = {
  isOpen: boolean;
  onClose: () => void;
  onCaptureFile: (file: File) => Promise<void>;
  allowVideo?: boolean;
  maxRemaining?: number;
  title?: string;
  subtitle?: string;
};

const MAX_RECORD_SECONDS = 20;

function pickRecorderMimeType(): string {
  if (typeof MediaRecorder === "undefined") return "";
  const candidates = [
    "video/webm;codecs=vp8,opus",
    "video/webm;codecs=vp8",
    "video/webm",
    "video/mp4",
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return "";
}

function getCameraErrorMessage(error: unknown): string {
  if (
    typeof window !== "undefined" &&
    !window.isSecureContext &&
    !["localhost", "127.0.0.1", "::1"].includes(window.location.hostname)
  ) {
    return "Trình duyệt chỉ cho mở camera trên HTTPS hoặc localhost. Vui lòng dùng nút Camera ĐT hoặc Tải file.";
  }
  if (!(error instanceof DOMException)) {
    return "Không thể mở camera. Vui lòng kiểm tra quyền truy cập hoặc dùng nút tải file.";
  }
  switch (error.name) {
    case "NotAllowedError":
    case "PermissionDeniedError":
      return "Bạn chưa cấp quyền camera/micro. Hãy bấm biểu tượng ổ khóa trên thanh địa chỉ và cho phép Camera.";
    case "NotFoundError":
    case "DevicesNotFoundError":
      return "Không tìm thấy camera trên thiết bị. Vui lòng kiểm tra webcam hoặc dùng nút tải file.";
    case "NotReadableError":
    case "TrackStartError":
      return "Camera đang được ứng dụng khác (Zoom/Meet...) sử dụng. Hãy tắt ứng dụng đó rồi thử lại.";
    default:
      return "Không thể kết nối camera. Vui lòng thử lại hoặc dùng nút tải file.";
  }
}

export function WebcamCaptureModal({
  isOpen,
  onClose,
  onCaptureFile,
  allowVideo = true,
  maxRemaining = 10,
  title = "Chụp ảnh / Quay video trực tiếp",
  subtitle = "Sử dụng webcam máy tính hoặc camera thiết bị",
}: Props) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const timerRef = useRef<number | null>(null);

  const [mode, setMode] = useState<"photo" | "video">("photo");
  const [facingMode, setFacingMode] = useState<"environment" | "user">("environment");
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [recordedPreviewUrl, setRecordedPreviewUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [capturedCount, setCapturedCount] = useState(0);

  const stopStream = useCallback(() => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      try {
        recorderRef.current.stop();
      } catch {
        // Ignore stop errors on teardown
      }
    }
    recorderRef.current = null;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const clearRecordedPreview = useCallback(() => {
    setRecordedBlob(null);
    setRecordedPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
  }, []);

  const startCamera = useCallback(
    async (facing: "environment" | "user", withAudio: boolean) => {
      setCameraError(null);
      stopStream();
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError("Trình duyệt không hỗ trợ mở camera trực tiếp. Vui lòng dùng nút tải file.");
        return;
      }
      try {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 } },
            audio: withAudio,
          });
        } catch (err) {
          if (withAudio && err instanceof DOMException && err.name === "NotFoundError") {
            stream = await navigator.mediaDevices.getUserMedia({
              video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 } },
              audio: false,
            });
          } else if (err instanceof DOMException && err.name === "OverconstrainedError") {
            stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
          } else {
            throw err;
          }
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => undefined);
        }
      } catch (err) {
        setCameraError(getCameraErrorMessage(err));
      }
    },
    [stopStream],
  );

  useEffect(() => {
    if (!isOpen) {
      stopStream();
      clearRecordedPreview();
      setRecording(false);
      setRecordSeconds(0);
      setCapturedCount(0);
      return;
    }
    if (!allowVideo && mode === "video") {
      setMode("photo");
    }
    if (!recordedPreviewUrl) {
      void startCamera(facingMode, mode === "video");
    }
    return () => {
      stopStream();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, facingMode, mode, allowVideo]);

  useEffect(() => {
    return () => {
      stopStream();
      clearRecordedPreview();
    };
  }, [stopStream, clearRecordedPreview]);

  if (!isOpen || typeof document === "undefined") return null;

  const reachedLimit = maxRemaining <= 0;

  async function handleTakePhoto() {
    if (busy || reachedLimit || !videoRef.current) return;
    const video = videoRef.current;
    if (!video.videoWidth || !video.videoHeight) {
      setCameraError("Camera chưa sẵn sàng. Vui lòng đợi 1 giây rồi chụp lại.");
      return;
    }
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    setBusy(true);
    setCameraError(null);
    try {
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", 0.9),
      );
      if (!blob) throw new Error("Không thể tạo ảnh từ camera.");
      const file = new File([blob], `webcam-photo-${Date.now()}.jpg`, {
        type: "image/jpeg",
      });
      await onCaptureFile(file);
      setCapturedCount((c) => c + 1);
    } catch (err) {
      setCameraError(err instanceof Error ? err.message : "Tải ảnh chụp thất bại.");
    } finally {
      setBusy(false);
    }
  }

  function handleStartRecording() {
    if (busy || reachedLimit || !streamRef.current || recording) return;
    if (typeof MediaRecorder === "undefined") {
      setCameraError("Trình duyệt không hỗ trợ quay video trực tiếp. Vui lòng dùng Camera ĐT hoặc Tải file.");
      return;
    }
    clearRecordedPreview();
    chunksRef.current = [];
    const mimeType = pickRecorderMimeType();
    try {
      const recorder = mimeType
        ? new MediaRecorder(streamRef.current, { mimeType, videoBitsPerSecond: 1_500_000 })
        : new MediaRecorder(streamRef.current);

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          chunksRef.current.push(event.data);
        }
      };

      recorder.onstop = () => {
        if (timerRef.current) {
          window.clearInterval(timerRef.current);
          timerRef.current = null;
        }
        setRecording(false);
        const rawMime = (recorder.mimeType || mimeType || "video/webm").split(";")[0];
        const blob = new Blob(chunksRef.current, { type: rawMime });
        if (blob.size > 0) {
          setRecordedBlob(blob);
          setRecordedPreviewUrl(URL.createObjectURL(blob));
          stopStream();
        }
      };

      recorderRef.current = recorder;
      recorder.start(500);
      setRecording(true);
      setRecordSeconds(0);

      timerRef.current = window.setInterval(() => {
        setRecordSeconds((prev) => {
          const next = prev + 1;
          if (next >= MAX_RECORD_SECONDS && recorderRef.current?.state === "recording") {
            recorderRef.current.stop();
          }
          return next;
        });
      }, 1000);
    } catch {
      setCameraError("Không thể bắt đầu quay video trên trình duyệt này.");
    }
  }

  function handleStopRecording() {
    if (recorderRef.current && recorderRef.current.state === "recording") {
      recorderRef.current.stop();
    }
  }

  async function handleConfirmVideo() {
    if (!recordedBlob || busy || reachedLimit) return;
    setBusy(true);
    setCameraError(null);
    try {
      const cleanType = (recordedBlob.type || "video/webm").split(";")[0].toLowerCase();
      const ext = cleanType === "video/mp4" ? "mp4" : "webm";
      const file = new File([recordedBlob], `webcam-video-${Date.now()}.${ext}`, {
        type: cleanType,
      });
      await onCaptureFile(file);
      setCapturedCount((c) => c + 1);
      clearRecordedPreview();
      void startCamera(facingMode, mode === "video");
    } catch (err) {
      setCameraError(err instanceof Error ? err.message : "Tải video thất bại.");
    } finally {
      setBusy(false);
    }
  }

  function handleRetakeVideo() {
    clearRecordedPreview();
    void startCamera(facingMode, true);
  }

  function handleClose() {
    stopStream();
    clearRecordedPreview();
    onClose();
  }

  return createPortal(
    <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="w-full max-w-2xl overflow-hidden rounded-2xl border border-stone-700 bg-stone-950 text-white shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-3.5">
          <div>
            <h3 className="text-sm font-bold">{title}</h3>
            <p className="text-[11px] text-white/60">{subtitle}</p>
          </div>
          <div className="flex items-center gap-2">
            {!recordedPreviewUrl && !recording && (
              <button
                type="button"
                onClick={() => setFacingMode((m) => (m === "environment" ? "user" : "environment"))}
                className="inline-flex items-center gap-1 rounded-lg border border-white/20 bg-white/10 px-2.5 py-1.5 text-[11px] font-medium hover:bg-white/20"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Đổi camera</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleClose}
              disabled={busy}
              className="rounded-lg p-1.5 text-white/70 hover:bg-white/10 hover:text-white disabled:opacity-40"
              aria-label="Đóng camera"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Mode switch */}
        {allowVideo && !recordedPreviewUrl && (
          <div className="flex items-center justify-center gap-2 border-b border-white/10 bg-stone-900/70 px-4 py-2">
            <button
              type="button"
              disabled={recording || busy}
              onClick={() => setMode("photo")}
              className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                mode === "photo"
                  ? "bg-emerald-600 text-white"
                  : "bg-white/10 text-white/70 hover:bg-white/20"
              }`}
            >
              <Camera className="h-3.5 w-3.5" />
              <span>Chụp ảnh</span>
            </button>
            <button
              type="button"
              disabled={recording || busy}
              onClick={() => setMode("video")}
              className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                mode === "video"
                  ? "bg-rose-600 text-white"
                  : "bg-white/10 text-white/70 hover:bg-white/20"
              }`}
            >
              <Video className="h-3.5 w-3.5" />
              <span>Quay video (tối đa {MAX_RECORD_SECONDS}s)</span>
            </button>
          </div>
        )}

        {/* Viewport */}
        <div className="relative aspect-video w-full bg-black">
          {recordedPreviewUrl ? (
            <video
              src={recordedPreviewUrl}
              controls
              autoPlay
              playsInline
              className="h-full w-full object-contain"
            />
          ) : (
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className="h-full w-full object-cover"
            />
          )}

          {recording && (
            <div className="absolute left-4 top-4 flex items-center gap-2 rounded-full bg-rose-600/90 px-3 py-1 text-xs font-bold text-white shadow">
              <span className="h-2 w-2 animate-ping rounded-full bg-white" />
              <span>
                Đang quay {String(recordSeconds).padStart(2, "0")}s / {MAX_RECORD_SECONDS}s
              </span>
            </div>
          )}

          {cameraError && (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-stone-900/95 p-6 text-center">
              <AlertTriangle className="mb-2 h-9 w-9 text-amber-400" />
              <p className="text-sm font-semibold">Không thể sử dụng camera</p>
              <p className="mt-1 max-w-md text-xs text-white/70">{cameraError}</p>
              <button
                type="button"
                onClick={() => void startCamera(facingMode, mode === "video")}
                className="mt-4 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
              >
                Thử lại
              </button>
            </div>
          )}
        </div>

        {/* Footer Controls */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 bg-stone-950 px-5 py-3.5">
          <span className="text-xs text-white/60">
            {reachedLimit
              ? "Đã đạt số lượng tệp tối đa."
              : mode === "photo"
                ? "Có thể chụp nhiều ảnh liên tiếp rồi bấm Xong."
                : "Quay video ngắn rõ nét (tối đa 20 giây / 10MB)."}
          </span>

          <div className="flex items-center gap-2.5">
            {recordedPreviewUrl ? (
              <>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleRetakeVideo}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-4 py-2 text-xs font-semibold hover:bg-white/20 disabled:opacity-50"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Quay lại</span>
                </button>
                <button
                  type="button"
                  disabled={busy || reachedLimit}
                  onClick={() => void handleConfirmVideo()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-50"
                >
                  {busy ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>Đang tải video...</span>
                    </>
                  ) : (
                    <>
                      <Check className="h-3.5 w-3.5" />
                      <span>Dùng video này</span>
                    </>
                  )}
                </button>
              </>
            ) : mode === "photo" ? (
              <button
                type="button"
                disabled={busy || !!cameraError || reachedLimit}
                onClick={() => void handleTakePhoto()}
                className="inline-flex items-center gap-2 rounded-full bg-emerald-600 px-5 py-2 text-xs font-bold text-white shadow hover:bg-emerald-500 disabled:opacity-50"
              >
                {busy ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Đang lưu...</span>
                  </>
                ) : (
                  <>
                    <Camera className="h-4 w-4" />
                    <span>Chụp ảnh</span>
                  </>
                )}
              </button>
            ) : recording ? (
              <button
                type="button"
                onClick={handleStopRecording}
                className="inline-flex items-center gap-2 rounded-full bg-rose-600 px-5 py-2 text-xs font-bold text-white shadow hover:bg-rose-500"
              >
                <Square className="h-3.5 w-3.5 fill-current" />
                <span>Dừng quay ({recordSeconds}s)</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={busy || !!cameraError || reachedLimit}
                onClick={handleStartRecording}
                className="inline-flex items-center gap-2 rounded-full bg-rose-600 px-5 py-2 text-xs font-bold text-white shadow hover:bg-rose-500 disabled:opacity-50"
              >
                <Video className="h-4 w-4" />
                <span>Bắt đầu quay</span>
              </button>
            )}

            <button
              type="button"
              disabled={busy || recording}
              onClick={handleClose}
              className="rounded-xl border border-white/20 bg-white/10 px-4 py-2 text-xs font-semibold hover:bg-white/20 disabled:opacity-40"
            >
              Xong ({capturedCount})
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
