"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Camera, CheckCircle2, FolderOpen, Loader2, Smartphone, Video, XCircle } from "lucide-react";
import { appendMobileCaptureUrl, getMobileCaptureMeta, type MobileCaptureTokenMeta } from "@/lib/api";
import { ACCEPTED_IMAGE_MIME, ACCEPTED_MEDIA_MIME, validateMediaFileBeforeUpload } from "@/lib/media";
import { uploadFile, type UploadPurpose } from "@/lib/upload";
import { MediaThumbnailButton } from "@/components/common/media-thumbnail";

const PURPOSE_LABELS: Record<string, string> = {
  handover: "Ảnh / Video bàn giao & xuất kho",
  complaint: "Bằng chứng khiếu nại",
  "return-evidence": "Bằng chứng gửi trả trang phục",
  "return-package": "Biên bản nhận kiện hàng",
  "refund-proof": "Chứng từ hoàn tiền",
};

function MobileCaptureContent() {
  const searchParams = useSearchParams();
  const token = searchParams.get("token")?.trim() ?? "";

  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);

  const [meta, setMeta] = useState<MobileCaptureTokenMeta | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadedUrls, setUploadedUrls] = useState<string[]>([]);

  const loadMeta = useCallback(async () => {
    if (!token) {
      setLoadError("Thiếu mã phiên chụp ảnh từ QR.");
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);
    const res = await getMobileCaptureMeta(token);
    if (!res.success || !res.data) {
      setLoadError(res.message ?? "Mã QR không hợp lệ hoặc đã hết hạn.");
      setLoading(false);
      return;
    }
    setMeta(res.data);
    setLoading(false);
  }, [token]);

  useEffect(() => {
    void loadMeta();
  }, [loadMeta]);

  async function handleFiles(files: File[]) {
    if (!meta || files.length === 0) return;
    setUploadError(null);

    const remaining = Math.max(0, meta.remaining);
    if (files.length > remaining) {
      setUploadError(`Phiên này chỉ còn nhận tối đa ${remaining} tệp nữa.`);
      return;
    }

    for (const file of files) {
      const err = validateMediaFileBeforeUpload(file, meta.allowVideo);
      if (err) {
        setUploadError(err);
        return;
      }
    }

    setUploading(true);
    try {
      for (const file of files) {
        const url = await uploadFile(file, meta.purpose as UploadPurpose, token);
        const appended = await appendMobileCaptureUrl(token, url);
        if (!appended.success || !appended.data) {
          throw new Error(appended.message ?? "Không thể đồng bộ ảnh sang máy tính.");
        }
        setUploadedUrls(appended.data.urls);
        setMeta((prev) =>
          prev
            ? {
                ...prev,
                uploadedCount: appended.data!.uploadedCount,
                remaining: appended.data!.remaining,
              }
            : prev,
        );
      }
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "Tải tệp thất bại.");
    } finally {
      setUploading(false);
    }
  }

  function onInputChange(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    void handleFiles(files);
  }

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-mist p-6">
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-sand bg-white p-8 shadow-sm">
          <Loader2 className="h-8 w-8 animate-spin text-lotus" />
          <p className="text-sm text-stone-600">Đang xác thực mã QR...</p>
        </div>
      </div>
    );
  }

  if (loadError || !meta) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-mist p-6">
        <div className="w-full max-w-md rounded-2xl border border-red-200 bg-white p-6 text-center shadow-sm">
          <XCircle className="mx-auto h-10 w-10 text-red-500" />
          <h1 className="mt-3 font-display text-lg font-bold text-ink">Không thể mở phiên chụp ảnh</h1>
          <p className="mt-1.5 text-sm text-stone-600">{loadError ?? "Mã QR đã hết hạn."}</p>
          <p className="mt-3 text-xs text-stone-500">
            Vui lòng bấm tạo lại mã QR mới trên màn hình máy tính.
          </p>
        </div>
      </div>
    );
  }

  const remaining = Math.max(0, meta.remaining);

  return (
    <div className="min-h-screen bg-mist px-4 py-6 text-ink">
      <div className="mx-auto max-w-md space-y-4 rounded-2xl border border-sand bg-white p-5 shadow-sm">
        <div className="flex items-center gap-3 border-b border-sand pb-3.5">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-lotus/10 text-lotus">
            <Smartphone className="h-5 w-5" />
          </div>
          <div>
            <h1 className="font-display text-base font-bold text-ink">Chụp &amp; Gửi Ảnh Sang Máy Tính</h1>
            <p className="text-xs text-stone-500">{PURPOSE_LABELS[meta.purpose] ?? meta.purpose}</p>
          </div>
        </div>

        <div className="flex items-center justify-between rounded-xl bg-parchment/60 px-3.5 py-2.5 text-xs">
          <span className="text-stone-600">Đã đồng bộ sang máy tính</span>
          <span className="font-bold text-lotus">
            {meta.uploadedCount}/{meta.maxFiles} tệp
          </span>
        </div>

        {uploadError && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
            {uploadError}
          </div>
        )}

        {uploadedUrls.length > 0 && !uploading && (
          <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-900">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
            <span>
              Đã gửi <strong>{uploadedUrls.length}</strong> tệp lên màn hình máy tính! Bạn có thể chụp thêm hoặc quay lại máy tính để xác nhận.
            </span>
          </div>
        )}

        <input
          ref={photoInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          disabled={uploading || remaining <= 0}
          onChange={onInputChange}
          className="hidden"
        />
        {meta.allowVideo && (
          <input
            ref={videoInputRef}
            type="file"
            accept="video/*"
            capture="environment"
            disabled={uploading || remaining <= 0}
            onChange={onInputChange}
            className="hidden"
          />
        )}
        <input
          ref={galleryInputRef}
          type="file"
          accept={meta.allowVideo ? ACCEPTED_MEDIA_MIME : ACCEPTED_IMAGE_MIME}
          multiple
          disabled={uploading || remaining <= 0}
          onChange={onInputChange}
          className="hidden"
        />

        <div className="grid grid-cols-1 gap-2.5">
          <button
            type="button"
            disabled={uploading || remaining <= 0}
            onClick={() => photoInputRef.current?.click()}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-lotus px-4 py-3.5 text-sm font-semibold text-white shadow-xs transition hover:bg-oxblood disabled:opacity-50"
          >
            {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Camera className="h-4 w-4" />}
            <span>{uploading ? "Đang gửi lên máy tính..." : "Chụp ảnh ngay"}</span>
          </button>

          {meta.allowVideo && (
            <button
              type="button"
              disabled={uploading || remaining <= 0}
              onClick={() => videoInputRef.current?.click()}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-sand bg-white px-4 py-3 text-sm font-semibold text-ink transition hover:bg-parchment/50 disabled:opacity-50"
            >
              <Video className="h-4 w-4 text-rose-600" />
              <span>Quay video ngay</span>
            </button>
          )}

          <button
            type="button"
            disabled={uploading || remaining <= 0}
            onClick={() => galleryInputRef.current?.click()}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-lotus/30 bg-lotus/5 px-4 py-3 text-sm font-semibold text-lotus transition hover:bg-lotus/10 disabled:opacity-50"
          >
            <FolderOpen className="h-4 w-4" />
            <span>Chọn từ thư viện ảnh</span>
          </button>
        </div>

        {uploadedUrls.length > 0 && (
          <div className="space-y-2 border-t border-sand pt-3">
            <p className="text-xs font-semibold text-stone-600">Tệp đã gửi ({uploadedUrls.length})</p>
            <div className="flex flex-wrap gap-2">
              {uploadedUrls.map((url, idx) => (
                <MediaThumbnailButton
                  key={`${url}-${idx}`}
                  url={url}
                  alt={`Tệp ${idx + 1}`}
                  onClick={() => window.open(url, "_blank", "noopener,noreferrer")}
                  className="h-16 w-16 rounded-lg border border-sand bg-mist"
                />
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default function MobileCapturePage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-mist p-6">
          <Loader2 className="h-8 w-8 animate-spin text-lotus" />
        </div>
      }
    >
      <MobileCaptureContent />
    </Suspense>
  );
}
