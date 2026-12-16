export const ACCEPTED_IMAGE_MIME = "image/jpeg,image/png,image/webp";
export const ACCEPTED_MEDIA_MIME =
  "image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime";

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 10 * 1024 * 1024;

export function isVideoUrl(url: string): boolean {
  return /\.(mp4|webm|mov)(\?.*)?$/i.test(url.trim());
}

export function validateMediaFileBeforeUpload(
  file: File,
  allowVideo: boolean,
): string | null {
  const mime = file.type.split(";")[0].trim().toLowerCase();
  const isImage =
    mime === "image/jpeg" ||
    mime === "image/jpg" ||
    mime === "image/png" ||
    mime === "image/webp";
  const isVideo =
    mime === "video/mp4" ||
    mime === "video/webm" ||
    mime === "video/quicktime";

  if (!isImage && (!isVideo || !allowVideo)) {
    return allowVideo
      ? "Chỉ hỗ trợ ảnh (JPG, PNG, WEBP) hoặc video (MP4, WEBM, MOV)."
      : "Chỉ hỗ trợ ảnh JPG, PNG hoặc WEBP.";
  }

  if (file.size <= 0) {
    return "Tệp rỗng, không thể tải lên.";
  }
  if (isImage && file.size > MAX_IMAGE_BYTES) {
    return `Ảnh "${file.name}" vượt quá giới hạn 5MB.`;
  }
  if (isVideo && file.size > MAX_VIDEO_BYTES) {
    return `Video "${file.name}" vượt quá giới hạn 10MB. Vui lòng quay ngắn hơn.`;
  }

  return null;
}
