import { IsOptional, IsString, MaxLength } from "class-validator";

/** Quản lý duyệt / từ chối yêu cầu gia hạn trùng đơn đặt trước. */
export class ExtensionReviewDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}
