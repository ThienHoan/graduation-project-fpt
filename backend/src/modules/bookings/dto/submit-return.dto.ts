import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsOptional,
  IsString,
  IsUrl,
  MaxLength,
} from "class-validator";

export class SubmitReturnDto {
  @IsArray()
  @ArrayMinSize(2, { message: "Vui lòng tải lên ít nhất 2 ảnh (hiện trạng trang phục + gói hàng niêm phong)." })
  @ArrayMaxSize(10, { message: "Chỉ được tải lên tối đa 10 ảnh gửi trả." })
  @MaxLength(2048, { each: true })
  @IsUrl({ protocols: ["http", "https"], require_protocol: true }, { each: true })
  returnImages!: string[];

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
