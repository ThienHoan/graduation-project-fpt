import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  IsUrl,
  MaxLength,
  Min,
  MinLength,
} from "class-validator";

export const COMPLAINT_CATEGORIES = [
  "delivery_mismatch",
  "delivery_damage",
  "not_liked",
  "penalty_dispute",
  "refund_issue",
  "other",
] as const;
export type ComplaintCategory = (typeof COMPLAINT_CATEGORIES)[number];

export const COMPLAINT_RESOLUTION_OPTIONS = [
  "exchange",
  "return_refund",
  "penalty_review",
  "none",
] as const;
export type ComplaintResolutionOption = (typeof COMPLAINT_RESOLUTION_OPTIONS)[number];

export const COMPLAINT_FAULT_PARTIES = ["shop", "customer", "carrier", "pending"] as const;
export type ComplaintFaultParty = (typeof COMPLAINT_FAULT_PARTIES)[number];

export const COMPLAINT_RESOLVE_ACTIONS = [
  "approve_exchange",
  "confirm_exchange_return",
  "approve_return_refund",
  "mark_awaiting_return",
  "adjust_penalty",
  "resolve_note_only",
  "reject",
] as const;
export type ComplaintResolveAction = (typeof COMPLAINT_RESOLVE_ACTIONS)[number];

export class CreateComplaintDto {
  @IsIn(COMPLAINT_CATEGORIES, { message: "Loại khiếu nại không hợp lệ." })
  category!: ComplaintCategory;

  @IsOptional()
  @IsIn(COMPLAINT_RESOLUTION_OPTIONS, { message: "Phương án xử lý mong muốn không hợp lệ." })
  resolutionOption?: ComplaintResolutionOption;

  @IsOptional()
  @IsUUID("4", { message: "inspectionSessionId phải là UUID hợp lệ." })
  inspectionSessionId?: string;

  @IsString()
  @MinLength(10, { message: "Vui lòng mô tả chi tiết ít nhất 10 ký tự." })
  @MaxLength(2000)
  description!: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @MaxLength(2048, { each: true })
  @IsUrl({ protocols: ["http", "https"], require_protocol: true }, { each: true })
  evidenceImages?: string[];
}

export class ResolveComplaintDto {
  @IsIn(COMPLAINT_RESOLVE_ACTIONS, { message: "Hành động xử lý không hợp lệ." })
  action!: ComplaintResolveAction;

  @IsIn(["shop", "customer", "carrier"], { message: "Vui lòng xác định bên chịu trách nhiệm (shop / customer / carrier)." })
  faultParty!: "shop" | "customer" | "carrier";

  @IsOptional()
  @IsUUID("4", { message: "bookingItemId phải là UUID hợp lệ." })
  bookingItemId?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  adjustedPenaltyTotal?: number;

  @IsString()
  @MinLength(3, { message: "Vui lòng nhập ghi chú xử lý." })
  @MaxLength(1500)
  resolvedNote!: string;
}
