import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsOptional,
  IsString,
  IsUrl,
  MaxLength,
} from "class-validator";
import { ConditionBeforeRental } from "./confirm-handover.dto";

/**
 * Pha 1 bàn giao đơn giao tận nơi: nhân viên kho kiểm đồ, chụp ảnh trang phục
 * (bắt buộc) và ảnh đóng gói (tùy chọn) trước khi giao cho đơn vị vận chuyển.
 */
export class DispatchDeliveryDto {
  @IsEnum(ConditionBeforeRental)
  conditionBeforeRental!: ConditionBeforeRental;

  @IsArray()
  @ArrayMinSize(1, { message: "Cần ít nhất 1 ảnh/video bộ đồ & phụ kiện trước khi đóng gói." })
  @ArrayMaxSize(20)
  @MaxLength(2048, { each: true })
  @IsUrl({ protocols: ["http", "https"], require_protocol: true }, { each: true })
  conditionImages!: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @MaxLength(2048, { each: true })
  @IsUrl({ protocols: ["http", "https"], require_protocol: true }, { each: true })
  packagingImages?: string[];

  @IsBoolean()
  correctProductConfirmed!: boolean;

  @IsOptional()
  @IsBoolean()
  noDefectConfirmed?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  preparedBy?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  carrierName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  trackingCode?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string;
}

