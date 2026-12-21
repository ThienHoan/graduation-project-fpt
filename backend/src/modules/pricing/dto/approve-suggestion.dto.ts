import { IsBoolean, IsOptional } from "class-validator";

export class ApproveSuggestionDto {
  /** Duyệt với độ ưu tiên tuyệt đối: period được tạo mang priority cao nhất (999999). */
  @IsOptional()
  @IsBoolean()
  absolutePriority?: boolean;
}
