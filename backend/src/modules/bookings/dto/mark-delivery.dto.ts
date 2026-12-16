import { ArrayMaxSize, IsArray, IsIn, IsOptional, IsString, IsUrl, MaxLength } from "class-validator";
import { RETURN_PACKAGE_CONDITIONS, type ReturnPackageCondition } from "../return-package.constants";

export class MarkDeliveryDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;

  /** Chỉ dùng khi ghi nhận trả đồ (đơn giao tận nơi): tình trạng kiện khi về shop. */
  @IsOptional()
  @IsIn(RETURN_PACKAGE_CONDITIONS, { message: "Tình trạng kiện hàng không hợp lệ." })
  packageCondition?: ReturnPackageCondition;

  /** Ảnh kiện hàng CHƯA MỞ do nhân viên chụp khi nhận từ đơn vị vận chuyển. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10, { message: "Chỉ được tải lên tối đa 10 ảnh kiện hàng." })
  @MaxLength(2048, { each: true })
  @IsUrl({ protocols: ["http", "https"], require_protocol: true }, { each: true })
  packageImages?: string[];
}
