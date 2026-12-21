import { IsOptional, IsString, MaxLength } from 'class-validator';

export class HideReviewDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

