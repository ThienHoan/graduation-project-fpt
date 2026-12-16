import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { MediaEvidenceUploader } from "./media-evidence-uploader";

const uploadFileMock = vi.fn();

vi.mock("@/lib/upload", () => ({
  uploadFile: (...args: unknown[]) => uploadFileMock(...args),
}));

describe("MediaEvidenceUploader", () => {
  beforeEach(() => {
    uploadFileMock.mockReset();
  });

  it("renders Webcam, mobile photo/video camera, and file upload buttons when allowVideo is true", () => {
    render(
      <MediaEvidenceUploader
        purpose="complaint"
        urls={[]}
        onChange={vi.fn()}
        allowVideo
      />,
    );

    expect(screen.getByRole("button", { name: /Webcam \(Ảnh\/Video\)/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Chụp ĐT/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Quay ĐT/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Tải ảnh \/ video/i })).toBeInTheDocument();
  });

  it("uploads selected image and video files and calls onChange with returned URLs", async () => {
    uploadFileMock
      .mockResolvedValueOnce("https://example.supabase.co/storage/v1/object/public/products/handover/u1/1.webp")
      .mockResolvedValueOnce("https://example.supabase.co/storage/v1/object/public/products/handover/u1/2.mp4");

    const onChange = vi.fn();
    const { container } = render(
      <MediaEvidenceUploader
        purpose="handover"
        urls={[]}
        onChange={onChange}
        allowVideo
      />,
    );

    const fileInputs = container.querySelectorAll('input[type="file"]');
    const generalInput = fileInputs[fileInputs.length - 1] as HTMLInputElement;

    const imgFile = new File(["img"], "photo.jpg", { type: "image/jpeg" });
    const vidFile = new File(["vid"], "clip.mp4", { type: "video/mp4" });

    fireEvent.change(generalInput, { target: { files: [imgFile, vidFile] } });

    await waitFor(() => {
      expect(uploadFileMock).toHaveBeenCalledTimes(2);
      expect(onChange).toHaveBeenCalledWith([
        "https://example.supabase.co/storage/v1/object/public/products/handover/u1/1.webp",
        "https://example.supabase.co/storage/v1/object/public/products/handover/u1/2.mp4",
      ]);
    });
  });

  it("rejects files exceeding maxFiles limit", () => {
    const onError = vi.fn();
    const { container } = render(
      <MediaEvidenceUploader
        purpose="return-evidence"
        urls={["https://example.com/1.jpg", "https://example.com/2.jpg"]}
        onChange={vi.fn()}
        onError={onError}
        maxFiles={2}
      />,
    );

    const fileInputs = container.querySelectorAll('input[type="file"]');
    const generalInput = fileInputs[fileInputs.length - 1] as HTMLInputElement;
    const extraFile = new File(["img"], "extra.jpg", { type: "image/jpeg" });

    fireEvent.change(generalInput, { target: { files: [extraFile] } });

    expect(onError).toHaveBeenCalledWith("Chỉ được tải lên tối đa 2 tệp.");
    expect(uploadFileMock).not.toHaveBeenCalled();
  });

  it("opens enlarged lightbox when clicking on an uploaded image", () => {
    render(
      <MediaEvidenceUploader
        purpose="complaint"
        urls={["https://example.com/1.jpg", "https://example.com/2.jpg"]}
        onChange={vi.fn()}
      />,
    );

    fireEvent.click(screen.getAllByTitle("Bấm để xem ảnh phóng to")[0]);
    expect(screen.getByRole("dialog", { name: "Xem ảnh phóng to" })).toBeInTheDocument();
  });
});
