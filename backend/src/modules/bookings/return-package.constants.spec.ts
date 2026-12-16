import { describe, expect, it } from "vitest";
import { customerProtectionReviewReason, serializeReturnPackageReceipt } from "./return-package.constants";

describe("customerProtectionReviewReason", () => {
  it("không áp dụng cho đơn nhận tại shop (đã đồng kiểm 1-1 tại quầy)", () => {
    expect(
      customerProtectionReviewReason({
        pickupMethod: "store_pickup",
        penalty: 200_000,
        returnRecords: [{ packageCondition: "damaged", customerSubmittedAt: new Date() }],
      }),
    ).toBeNull();
  });

  it("không áp dụng khi không có phạt", () => {
    expect(
      customerProtectionReviewReason({ pickupMethod: "delivery", penalty: 0, returnRecords: [{ packageCondition: "damaged" }] }),
    ).toBeNull();
  });

  it("bắt buộc Quản lý duyệt khi kiện về shop bị móp/rách hoặc có dấu hiệu bị mở", () => {
    expect(
      customerProtectionReviewReason({ pickupMethod: "delivery", penalty: 50_000, returnRecords: [{ packageCondition: "damaged" }] }),
    ).toMatch(/vận chuyển/);
    expect(
      customerProtectionReviewReason({ pickupMethod: "delivery", penalty: 50_000, returnRecords: [{ packageCondition: "tampered" }] }),
    ).toMatch(/bị mở/);
  });

  it("bắt buộc Quản lý duyệt khi khách đã gửi ảnh bằng chứng trước khi gửi trả", () => {
    expect(
      customerProtectionReviewReason({
        pickupMethod: "delivery",
        penalty: 50_000,
        returnRecords: [{ packageCondition: "intact", customerSubmittedAt: "2026-12-10T08:00:00.000Z" }],
      }),
    ).toMatch(/Khách đã gửi ảnh bằng chứng/);
  });

  it("vẫn cho tự hoàn tất khi kiện nguyên vẹn và khách không gửi bằng chứng", () => {
    expect(
      customerProtectionReviewReason({ pickupMethod: "delivery", penalty: 50_000, returnRecords: [{ packageCondition: "intact" }] }),
    ).toBeNull();
  });
});

describe("serializeReturnPackageReceipt", () => {
  it("trả null khi chưa có biên bản", () => {
    expect(serializeReturnPackageReceipt({ packageCondition: null })).toBeNull();
  });

  it("chuẩn hoá nhãn, cờ bất thường và lọc ảnh không hợp lệ", () => {
    const result = serializeReturnPackageReceipt({
      packageCondition: "tampered",
      packageImages: ["https://a/1.jpg", 42, "https://a/2.jpg"],
      packageCheckedAt: new Date("2026-12-12T03:00:00.000Z"),
    });
    expect(result).toEqual({
      condition: "tampered",
      conditionLabel: "Kiện có dấu hiệu đã bị mở/niêm phong lạ",
      suspicious: true,
      images: ["https://a/1.jpg", "https://a/2.jpg"],
      checkedAt: "2026-12-12T03:00:00.000Z",
    });
  });
});
