import {
  IsArray,
  ArrayMaxSize,
  IsBoolean,
  IsEnum,
  IsIn,
  IsOptional,
  IsString,
  IsUrl,
  MaxLength,
} from "class-validator";

export enum HandoverStatus {
  PENDING = "PENDING",
  CONFIRMED = "CONFIRMED",
  REJECTED = "REJECTED",
}

export enum ConditionBeforeRental {
  GOOD = "GOOD",
  MINOR_DAMAGE = "MINOR_DAMAGE",
  MAJOR_DAMAGE = "MAJOR_DAMAGE",
}

export const DELIVERY_FAILURE_REASONS = ["carrier_issue", "customer_refused"] as const;
export type DeliveryFailureReason = (typeof DELIVERY_FAILURE_REASONS)[number];

export class ConfirmHandoverDto {
  @IsEnum(HandoverStatus)
  handoverStatus!: HandoverStatus;

  @IsOptional()
  @IsEnum(ConditionBeforeRental)
  conditionBeforeRental?: ConditionBeforeRental;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @MaxLength(2048, { each: true })
  @IsUrl({ protocols: ["http", "https"], require_protocol: true }, { each: true })
  conditionImages?: string[];

  /** Ảnh kiện hàng do shipper chụp khi giao / từ chối ở Pha 2 (đơn delivery). */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @MaxLength(2048, { each: true })
  @IsUrl({ protocols: ["http", "https"], require_protocol: true }, { each: true })
  deliveryPackageImages?: string[];

  /** Nguyên nhân giao thất bại (đơn delivery Pha 2): lỗi vận chuyển vs khách từ chối nhận. */
  @IsOptional()
  @IsIn(DELIVERY_FAILURE_REASONS, { message: "Nguyên nhân giao thất bại không hợp lệ." })
  deliveryFailureReason?: DeliveryFailureReason;

  @IsOptional()
  @IsBoolean()
  correctProductConfirmed?: boolean;

  @IsOptional()
  @IsBoolean()
  noDefectConfirmed?: boolean;

  @IsOptional()
  @IsBoolean()
  customerAgreed?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  deliveredBy?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  receivedBy?: string;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  receiverPhone?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string;
}