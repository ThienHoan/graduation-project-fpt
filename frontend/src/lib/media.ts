export const ACCEPTED_IMAGE_MIME = "image/jpeg,image/png,image/webp";
export const ACCEPTED_MEDIA_MIME =
  "image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime";

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 25 * 1024 * 1024;

function inferMimeFromFileName(name: string): string {
  const lower = name.toLowerCase();
  if (lower.endsWith(".mp4") || lower.endsWith(".m4v")) return "video/mp4";
  if (lower.endsWith(".webm")) return "video/webm";
  if (lower.endsWith(".mov")) return "video/quicktime";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".webp")) return "image/webp";
  return "";
}

export function isVideoUrl(url: string): boolean {
  return /\.(mp4|webm|mov)(\?.*)?$/i.test(url.trim());
}

export function validateMediaFileBeforeUpload(
  file: File,
  allowVideo: boolean,
): string | null {
  const rawMime = file.type.split(";")[0].trim().toLowerCase();
  const mime = rawMime || inferMimeFromFileName(file.name);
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
    return `Video "${file.name}" vượt quá giới hạn 25MB. Vui lòng quay ngắn hơn.`;
  }

  return null;
}
