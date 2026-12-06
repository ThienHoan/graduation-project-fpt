import { StrictMode } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CameraCapture } from "./camera-capture";

describe("CameraCapture", () => {
  const stopTrack = vi.fn();
  const mockStream = {
    getTracks: () => [{ stop: stopTrack, readyState: "live" }],
    getVideoTracks: () => [{ stop: stopTrack, readyState: "live" }],
  } as unknown as MediaStream;

  beforeEach(() => {
    vi.useFakeTimers();

    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        getUserMedia: vi.fn().mockResolvedValue(mockStream),
      },
    });

    vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      return window.setTimeout(() => cb(performance.now()), 0);
    });

    vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(function (
      this: HTMLMediaElement,
    ) {
      Object.defineProperty(this, "paused", { configurable: true, value: false });
      Object.defineProperty(this, "readyState", { configurable: true, value: 4 });
      Object.defineProperty(this, "videoWidth", { configurable: true, value: 720 });
      Object.defineProperty(this, "videoHeight", { configurable: true, value: 960 });
      return Promise.resolve();
    });

    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      drawImage: vi.fn(),
      getImageData: vi.fn().mockReturnValue({
        data: new Uint8ClampedArray(64 * 64 * 4).fill(180),
      }),
    } as unknown as CanvasRenderingContext2D);

    vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue(
      "data:image/jpeg;base64,ZmFrZS1jYW1lcmE=",
    );
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    stopTrack.mockReset();
  });

  it("captures once in StrictMode without showing stale video dimension errors", async () => {
    const onCapture = vi.fn();

    render(
      <StrictMode>
        <CameraCapture onCapture={onCapture} />
      </StrictMode>,
    );

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /mở camera/i }));
      await vi.runAllTimersAsync();
    });

    const captureBtn = screen.getByRole("button", { name: /chụp ảnh/i });
    expect(captureBtn).toBeInTheDocument();

    await act(async () => {
      fireEvent.click(captureBtn);
      await vi.advanceTimersByTimeAsync(3500);
    });

    expect(onCapture).toHaveBeenCalledTimes(1);
    expect(onCapture).toHaveBeenCalledWith("ZmFrZS1jYW1lcmE=");
    expect(screen.queryByText(/kích thước ảnh/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/camera chưa sẵn sàng/i)).not.toBeInTheDocument();
    expect(screen.getByAltText("Ảnh vừa chụp")).toBeInTheDocument();
  });
});
