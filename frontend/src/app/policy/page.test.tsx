/**
 * @blast-radius: ui
 * Unit tests for /policy (Hợp đồng & Chính sách thuê cổ phục).
 */
import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api", () => ({
  getStoreInfo: vi.fn(),
}));

vi.mock("@/components/customer/navbar", () => ({
  CustomerNavbar: () => <nav>Mock Navbar</nav>,
}));

vi.mock("@/components/customer/footer", () => ({
  CustomerFooter: () => <footer>Mock Footer</footer>,
}));

import { getStoreInfo } from "@/lib/api";
import RentalPolicyPage from "./page";

const mockedGetStoreInfo = vi.mocked(getStoreInfo);

describe("RentalPolicyPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockedGetStoreInfo.mockResolvedValue({
      success: true,
      data: {
        name: "Cổ Phục Hoàng Thành",
        address: "Khu đô thị FPT City, Đà Nẵng",
        phone: "0236 730 0999",
        latitude: 15.967945,
        longitude: 108.260727,
        businessHours: "08:00 - 20:00",
      },
    });
  });

  it("renders all 10 contract clauses, damage fee table, and store info", async () => {
    render(<RentalPolicyPage />);

    expect(
      screen.getByRole("heading", { name: /Hợp Đồng Cho Thuê & Chính Sách Thuê Cổ Phục/i }),
    ).toBeInTheDocument();

    for (let i = 1; i <= 10; i++) {
      expect(screen.getAllByText(new RegExp(`Điều ${i}`, "i")).length).toBeGreaterThanOrEqual(1);
    }

    expect(
      screen.getByRole("heading", { name: /Bảng Định Mức Bồi Thường Hư Hỏng \/ Mất Đồ/i }),
    ).toBeInTheDocument();
    expect(screen.getByText("Mất khuy / tuột chỉ")).toBeInTheDocument();
    expect(screen.getByText("30.000đ")).toBeInTheDocument();
    expect(screen.getByText("Hư hỏng không phục hồi / mất đồ")).toBeInTheDocument();
    expect(screen.getByText("100% giá trị sản phẩm")).toBeInTheDocument();
    expect(screen.getByText(/Trường hợp lỗi từ cửa hàng/i)).toBeInTheDocument();
    expect(screen.getByText(/không ưng ý \/ đổi ý ngay lúc kiểm tra nhận hàng/i)).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText("Khu đô thị FPT City, Đà Nẵng")).toBeInTheDocument();
      expect(screen.getByText("0236 730 0999")).toBeInTheDocument();
    });
  });
});

