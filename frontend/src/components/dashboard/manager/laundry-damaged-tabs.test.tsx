import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { LaundryTab } from "./laundry-tab";
import { DamagedTab } from "./damaged-tab";
import type {
  AccessoryProcessingItem,
  DamagedGarmentAssetItem,
  LaundryTicketResponse,
  MaintenanceJobResponse,
} from "@/lib/api";

function makeTicket(overrides: Partial<LaundryTicketResponse> = {}): LaundryTicketResponse {
  return {
    id: "lt-1",
    ticketId: "lt-1",
    hasOpenTicket: true,
    garmentAssetId: "asset-1",
    assetCode: "NB-01",
    garmentName: "Áo Nhật Bình Đỏ",
    sizeLabel: "M",
    categoryName: "Nhật Bình",
    imageUrl: null,
    bookingId: "book-11112222",
    bookingCode: "BOOK1111",
    customerName: "Nguyễn Lan",
    customerPhone: "0901234567",
    inspectorName: "Trần Staff",
    inspectedAt: "2026-12-01T08:00:00.000Z",
    status: "open",
    note: "Dính vết bẩn gấu áo",
    createdAt: "2026-12-01T08:00:00.000Z",
    completedAt: null,
    nextBooking: {
      bookingId: "book-next",
      bookingCode: "NEXT9999",
      rentalStartDate: "2026-12-03",
      rentalEndDate: "2026-12-05",
      status: "paid",
      customerName: "Lê Minh",
      daysUntilStart: 2,
    },
    ...overrides,
  };
}

function makeJob(overrides: Partial<MaintenanceJobResponse> = {}): MaintenanceJobResponse {
  return {
    id: "mj-1",
    jobId: "mj-1",
    hasOpenJob: true,
    garmentAssetId: "asset-1",
    assetCode: "TP-01",
    garmentName: "Áo Tấc Hoàng Bào",
    sizeLabel: "L",
    purchaseCost: 3500000,
    status: "open",
    note: "Bung đường chỉ tay áo",
    createdAt: "2026-12-01T07:00:00.000Z",
    completedAt: null,
    bookingId: "book-22223333",
    bookingCode: "BOOK2222",
    customerName: "Phạm Thu Hà",
    totalPenalty: 250000,
    findings: [
      {
        id: "f-1",
        findingType: "Rách đường chỉ",
        severity: "medium",
        description: "Bung 3cm ở cổ tay trái",
        penaltyAmount: 250000,
      },
    ],
    photos: [
      { id: "p-1", imageUrl: "https://example.com/tear.jpg", photoType: "after", note: null },
    ],
    ...overrides,
  };
}

function makeDamagedAsset(
  overrides: Partial<DamagedGarmentAssetItem> = {},
): DamagedGarmentAssetItem {
  return {
    id: "asset-dmg-1",
    garmentAssetId: "asset-dmg-1",
    assetCode: "NB-88",
    garmentName: "Áo Nhật Bình Phượng",
    sizeLabel: "S",
    status: "damaged",
    conditionNote: "Rách lớn thân trước",
    purchaseCost: 4200000,
    createdAt: "2026-11-30T10:00:00.000Z",
    updatedAt: "2026-12-01T09:00:00.000Z",
    bookingId: "book-33334444",
    bookingCode: "BOOK3333",
    customerName: "Hoàng Mai",
    totalPenalty: 1200000,
    ...overrides,
  };
}

function makeAccessory(overrides: Partial<AccessoryProcessingItem> = {}): AccessoryProcessingItem {
  return {
    id: "acc-1",
    accessoryId: "a-type-1",
    accessoryName: "Mấn vàng đính ngọc",
    category: "Mấn",
    material: "Nhung",
    assetCode: "PK-09",
    status: "damaged",
    conditionNote: "Rơi 2 hạt ngọc",
    conditionImages: ["https://example.com/acc-dmg.jpg"],
    penaltyAmount: 150000,
    inspectorName: "Nhân Viên A",
    purchaseCost: 500000,
    bookingId: "book-44445555",
    bookingCode: "BOOK4444",
    bookingStatus: "completed",
    customerName: "Trần Hoa",
    updatedAt: "2026-12-01T08:30:00.000Z",
    ...overrides,
  };
}

describe("LaundryTab", () => {
  it("renders enriched garment & accessory laundry info, next booking alert, and completes with note", async () => {
    const onComplete = vi.fn().mockResolvedValue(undefined);
    const onReportGarmentDamage = vi.fn().mockResolvedValue(undefined);
    const onViewInspection = vi.fn();

    render(
      <LaundryTab
        tickets={[makeTicket()]}
        loading={false}
        actioningId={null}
        accLaundry={[makeAccessory({ status: "laundry", conditionNote: "Cần giặt tay" })]}
        onComplete={onComplete}
        onCompleteDirectAsset={vi.fn().mockResolvedValue(undefined)}
        onReportGarmentDamage={onReportGarmentDamage}
        onCompleteAccessory={vi.fn().mockResolvedValue(undefined)}
        onAccessoryReportDamage={vi.fn().mockResolvedValue(undefined)}
        onViewInspection={onViewInspection}
      />,
    );

    expect(screen.getByText("NB-01")).toBeInTheDocument();
    expect(screen.getByText("Size M")).toBeInTheDocument();
    expect(screen.getByText(/Đơn BOOK1111/)).toBeInTheDocument();
    expect(screen.getByText("Nguyễn Lan")).toBeInTheDocument();
    expect(screen.getByText(/Kiểm tra: Trần Staff/)).toBeInTheDocument();
    expect(screen.getByText(/Đơn sắp tới NEXT9999/)).toBeInTheDocument();

    // Mở drawer chi tiết
    fireEvent.click(screen.getByLabelText("Chi tiết giặt sấy NB-01"));
    expect(screen.getByRole("dialog", { name: "Chi tiết tài sản NB-01" })).toBeInTheDocument();
    expect(screen.getByText("0901234567")).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("Đóng chi tiết"));

    // Mở biên bản kiểm tra
    fireEvent.click(screen.getByLabelText("Xem biên bản NB-01"));
    expect(onViewInspection).toHaveBeenCalledWith("book-11112222", undefined);

    // Hoàn tất giặt kèm ghi chú
    const completeBtns = screen.getAllByRole("button", { name: /Hoàn tất giặt/i });
    fireEvent.click(completeBtns[0]);
    const textarea = screen.getByPlaceholderText(/Ví dụ: Đã xử lý vết bẩn/i);
    fireEvent.change(textarea, { target: { value: "Đã tẩy sạch và là hơi" } });
    fireEvent.click(screen.getByRole("button", { name: "Xác nhận sẵn sàng" }));

    await waitFor(() => {
      expect(onComplete).toHaveBeenCalledWith("lt-1", "Đã tẩy sạch và là hơi");
    });
  });

  it("allows filtering and reporting damage discovered during laundry", async () => {
    const onReportGarmentDamage = vi.fn().mockResolvedValue(undefined);

    render(
      <LaundryTab
        tickets={[makeTicket()]}
        loading={false}
        actioningId={null}
        accLaundry={[makeAccessory({ status: "laundry" })]}
        onComplete={vi.fn().mockResolvedValue(undefined)}
        onCompleteDirectAsset={vi.fn().mockResolvedValue(undefined)}
        onReportGarmentDamage={onReportGarmentDamage}
        onCompleteAccessory={vi.fn().mockResolvedValue(undefined)}
        onAccessoryReportDamage={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    fireEvent.change(screen.getByLabelText("Tìm đồ giặt sấy"), {
      target: { value: "PK-09" },
    });
    expect(screen.queryByText("NB-01")).not.toBeInTheDocument();
    expect(screen.getByText("PK-09")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Tìm đồ giặt sấy"), {
      target: { value: "" },
    });
    fireEvent.click(screen.getAllByRole("button", { name: /Phát hiện lỗi/i })[0]);
    fireEvent.change(screen.getByPlaceholderText(/Bung đường chỉ/i), {
      target: { value: "Rách thêm ở gấu" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Xác nhận chuyển" }));

    await waitFor(() => {
      expect(onReportGarmentDamage).toHaveBeenCalledWith(
        "asset-1",
        "maintenance",
        "Rách thêm ở gấu",
      );
    });
  });
});

describe("DamagedTab", () => {
  it("renders findings, purchase cost, photos count, lost garments, and supports start/send-to-maintenance/retire", async () => {
    const onComplete = vi.fn().mockResolvedValue(undefined);
    const onSendToMaintenance = vi.fn().mockResolvedValue(undefined);
    const onRetireGarmentAsset = vi.fn().mockResolvedValue(undefined);

    render(
      <DamagedTab
        jobs={[makeJob()]}
        damagedAssets={[
          makeDamagedAsset(),
          makeDamagedAsset({
            id: "asset-lost-1",
            garmentAssetId: "asset-lost-1",
            assetCode: "TD-05",
            garmentName: "Áo Tấc Thất Lạc",
            status: "lost",
            purchaseCost: 2900000,
          }),
        ]}
        loading={false}
        actioningId={null}
        onComplete={onComplete}
        onCompleteDirectMaintenanceAsset={vi.fn().mockResolvedValue(undefined)}
        onDirectMaintenanceCannotRepair={vi.fn().mockResolvedValue(undefined)}
        onSendToMaintenance={onSendToMaintenance}
        onRetireGarmentAsset={onRetireGarmentAsset}
        accDamaged={[makeAccessory()]}
        onAccCompleteMaintenance={vi.fn().mockResolvedValue(undefined)}
        onAccToMaintenance={vi.fn().mockResolvedValue(undefined)}
        onAccRetire={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    // Hiển thị đủ thông tin job bảo trì, đồ hỏng, đồ mất, phụ kiện
    expect(screen.getByText("TP-01")).toBeInTheDocument();
    expect(screen.getByText("Rách đường chỉ")).toBeInTheDocument();
    expect(screen.getByText(/Nguyên giá: 3\.500\.000đ/)).toBeInTheDocument();
    expect(screen.getByText("NB-88")).toBeInTheDocument();
    expect(screen.getByText("TD-05")).toBeInTheDocument();
    expect(screen.getAllByText("Thất lạc").length).toBeGreaterThanOrEqual(3);
    expect(screen.getByText(/Giá trị đền: 2\.900\.000đ/)).toBeInTheDocument();
    expect(screen.getByText("PK-09")).toBeInTheDocument();

    // Bắt đầu sửa job đang open
    fireEvent.click(screen.getByRole("button", { name: /Bắt đầu sửa/i }));
    await waitFor(() => {
      expect(onComplete).toHaveBeenCalledWith("mj-1", "in_progress");
    });

    // Chuyển đồ hỏng NB-88 sang bảo trì kèm ghi chú
    fireEvent.click(screen.getAllByRole("button", { name: /Chuyển bảo trì/i })[0]);
    const maintDialog = screen.getByRole("dialog", { name: "Chuyển bảo trì" });
    fireEvent.click(within(maintDialog).getByRole("button", { name: "Chuyển bảo trì" }));
    await waitFor(() => {
      expect(onSendToMaintenance).toHaveBeenCalledWith(
        "asset-dmg-1",
        "Rách lớn thân trước",
      );
    });

    // Ngừng dùng NB-88
    fireEvent.click(screen.getAllByRole("button", { name: /Ngừng dùng/i })[0]);
    const retireDialog = screen.getByRole("dialog", { name: "Ngừng sử dụng tài sản" });
    fireEvent.click(within(retireDialog).getByRole("button", { name: "Ngừng sử dụng" }));
    await waitFor(() => {
      expect(onRetireGarmentAsset).toHaveBeenCalledWith(
        "asset-dmg-1",
        "Rách lớn thân trước",
      );
    });
  });
});
