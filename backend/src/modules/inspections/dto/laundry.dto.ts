import { IsIn, IsNotEmpty, IsOptional, IsString } from "class-validator";

export class CompleteLaundryDto {
  @IsOptional()
  @IsString()
  note?: string;
}

export class ReportLaundryDamageDto {
  @IsNotEmpty()
  @IsString()
  @IsIn(["maintenance", "damaged"])
  targetStatus!: "maintenance" | "damaged";

  @IsOptional()
  @IsString()
  note?: string;
}
