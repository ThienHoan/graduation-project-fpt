"use client";

import { Play } from "lucide-react";
import { isVideoUrl } from "@/lib/media";

type Props = {
  url: string;
  alt: string;
  onClick: () => void;
  className?: string;
};

/** Thumbnail hiển thị cả ảnh và video, bấm vào để mở MediaLightbox phóng to/phát video. */
export function MediaThumbnailButton({
  url,
  alt,
  onClick,
  className = "h-14 w-14 rounded-lg border border-sand bg-white",
}: Props) {
  const isVideo = isVideoUrl(url);

  return (
    <button
      type="button"
      onClick={onClick}
      className={`group relative overflow-hidden ${isVideo ? "cursor-pointer bg-black" : "cursor-zoom-in"} ${className}`}
      title={isVideo ? "Bấm để xem video" : "Bấm để xem ảnh phóng to"}
    >
      {isVideo ? (
        <>
          <video
            src={url}
            muted
            playsInline
            preload="metadata"
            className="h-full w-full object-cover opacity-85 transition group-hover:opacity-100"
          />
          <span className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-black/65 text-white shadow">
              <Play className="ml-0.5 h-3.5 w-3.5 fill-current" />
            </span>
          </span>
        </>
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={url}
          alt={alt}
          className="h-full w-full object-cover transition duration-200 group-hover:scale-105"
        />
      )}
    </button>
  );
}
