import { NextResponse } from "next/server";

export async function POST() {
  return NextResponse.json(
    {
      error: "MAINTENANCE",
      message:
        "Tính năng Gương Soi Thử Đồ Live hiện đang tạm bảo trì. Quý khách vui lòng sử dụng tính năng thử đồ bằng ảnh tĩnh.",
    },
    { status: 503 },
  );
}
