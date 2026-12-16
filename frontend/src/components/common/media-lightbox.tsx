"use client";

import { useEffect } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, ExternalLink, X } from "lucide-react";
import { isVideoUrl } from "@/lib/media";

type Props = {
  urls: string[];
  activeIndex: number | null;
  onClose: () => void;
  onChangeIndex?: (nextIndex: number) => void;
};

export function MediaLightbox({
  urls,
  activeIndex,
  onClose,
  onChangeIndex,
}: Props) {
  const isOpen =
    activeIndex !== null && activeIndex >= 0 && activeIndex < urls.length;
  const currentUrl = isOpen ? urls[activeIndex] : null;
  const canNavigate = Boolean(onChangeIndex && urls.length > 1);

  useEffect(() => {
    if (!isOpen) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        onClose();
      } else if (e.key === "ArrowLeft" && canNavigate && activeIndex !== null) {
        onChangeIndex?.((activeIndex - 1 + urls.length) % urls.length);
      } else if (e.key === "ArrowRight" && canNavigate && activeIndex !== null) {
        onChangeIndex?.((activeIndex + 1) % urls.length);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, activeIndex, urls.length, canNavigate, onClose, onChangeIndex]);

  if (!isOpen || !currentUrl || typeof document === "undefined") return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[10010] flex items-center justify-center bg-black/85 p-4 backdrop-blur-xs"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Xem ảnh phóng to"
    >
      <div
        className="absolute right-4 top-4 z-10 flex items-center gap-2"
        onClick={(e) => e.stopPropagation()}
      >
        <a
          href={currentUrl}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 rounded-full bg-white/15 px-3 py-2 text-xs font-medium text-white transition hover:bg-white/25"
          title="Mở ảnh gốc trong tab mới"
        >
          <ExternalLink className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Mở tab mới</span>
        </a>
        <button
          type="button"
          onClick={onClose}
          className="flex h-9 w-9 items-center justify-center rounded-full bg-white/15 text-white transition hover:bg-white/25"
          aria-label="Đóng ảnh phóng to"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {canNavigate && activeIndex !== null && (
        <>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onChangeIndex?.((activeIndex - 1 + urls.length) % urls.length);
            }}
            className="absolute left-3 top-1/2 z-10 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-white/15 text-white transition hover:bg-white/25"
            aria-label="Ảnh trước"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onChangeIndex?.((activeIndex + 1) % urls.length);
            }}
            className="absolute right-3 top-1/2 z-10 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-white/15 text-white transition hover:bg-white/25"
            aria-label="Ảnh tiếp theo"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        </>
      )}

      <div
        className="relative flex max-h-[88vh] max-w-[92vw] flex-col items-center justify-center"
        onClick={(e) => e.stopPropagation()}
      >
        {isVideoUrl(currentUrl) ? (
          <video
            src={currentUrl}
            controls
            autoPlay
            playsInline
            className="max-h-[84vh] max-w-[90vw] rounded-xl bg-black shadow-2xl"
          />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={currentUrl}
            alt={`Xem phóng to ${(activeIndex ?? 0) + 1}`}
            className="max-h-[84vh] max-w-[90vw] rounded-xl object-contain shadow-2xl"
          />
        )}
        {urls.length > 1 && activeIndex !== null && (
          <p className="mt-2 rounded-full bg-black/60 px-3 py-1 text-xs font-medium text-white/85">
            {activeIndex + 1} / {urls.length}
          </p>
        )}
      </div>
    </div>,
    document.body,
  );
}
