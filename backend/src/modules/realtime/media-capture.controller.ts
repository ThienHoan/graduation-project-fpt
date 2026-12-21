import { Body, Controller, Get, Param, ParseUUIDPipe, Post, UseGuards } from "@nestjs/common";
import { IsBoolean, IsInt, IsOptional, IsString, Max, MaxLength, Min } from "class-validator";
import { ok } from "../../common/api-response";
import type { AuthenticatedUser } from "../auth/auth-user";
import { CurrentUser } from "../auth/decorators/current-user.decorator";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard";
import { MediaCaptureService } from "./media-capture.service";

class CreateMediaSessionDto {
  @IsString()
  @MaxLength(64)
  purpose!: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(20)
  maxFiles?: number;

  @IsOptional()
  @IsBoolean()
  allowVideo?: boolean;
}

class AppendCapturedMediaDto {
  @IsString()
  @MaxLength(2048)
  url!: string;
}

@Controller("realtime/media-sessions")
export class MediaCaptureController {
  constructor(private readonly mediaCapture: MediaCaptureService) {}

  @Post()
  @UseGuards(JwtAuthGuard)
  async createSession(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateMediaSessionDto,
  ) {
    return ok(await this.mediaCapture.createSession(user, dto));
  }

  @Get("capture/:token")
  async getCaptureMetadata(@Param("token") token: string) {
    return ok(await this.mediaCapture.resolveCaptureToken(token));
  }

  @Post("capture/:token")
  async appendCapturedUrl(
    @Param("token") token: string,
    @Body() dto: AppendCapturedMediaDto,
  ) {
    return ok(await this.mediaCapture.appendCapturedUrl(token, dto.url));
  }

  @Get(":id")
  @UseGuards(JwtAuthGuard)
  getSession(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id", new ParseUUIDPipe({ version: "4" })) id: string,
  ) {
    return ok(this.mediaCapture.getSession(user, id));
  }
}
