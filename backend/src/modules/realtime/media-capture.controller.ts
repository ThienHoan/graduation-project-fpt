import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, UseGuards } from "@nestjs/common";
import { IsArray, IsBoolean, IsInt, IsOptional, IsString, Max, MaxLength, Min } from "class-validator";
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

class SyncMediaDraftDto {
  @IsString()
  @MaxLength(128)
  draftKey!: string;

  @IsString()
  @MaxLength(64)
  purpose!: string;

  @IsArray()
  @IsString({ each: true })
  @MaxLength(2048, { each: true })
  urls!: string[];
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

  @Post("drafts")
  @UseGuards(JwtAuthGuard)
  syncDraft(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: SyncMediaDraftDto,
  ) {
    return ok(this.mediaCapture.setDraft(user, dto.draftKey, dto.purpose, dto.urls));
  }

  @Get("drafts")
  @UseGuards(JwtAuthGuard)
  getDraft(
    @CurrentUser() user: AuthenticatedUser,
    @Query("key") draftKey = "",
  ) {
    return ok(this.mediaCapture.getDraft(user, draftKey));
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
