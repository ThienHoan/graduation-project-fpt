import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  MaxFileSizeValidator,
  Param,
  ParseFilePipe,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { Roles } from "../auth/decorators/roles.decorator";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard";
import { RolesGuard } from "../auth/guards/roles.guard";
import { AddGarmentImageDto } from "./dto/add-image.dto";
import { CreateGarmentDto } from "./dto/create-garment.dto";
import { UpdateGarmentDto } from "./dto/update-garment.dto";
import { CreateGarmentAccessoryDto } from "./dto/create-garment-accessory.dto";
import { UpdateGarmentAccessoryDto } from "./dto/update-garment-accessory.dto";
import { GarmentsService } from "./garments.service";
import { GarmentsImportService } from "./garments-import.service";

interface RawResponse {
  setHeader(name: string, value: string): void;
  send(body: Buffer): void;
}

@Controller("garments")
export class GarmentsController {
  constructor(
    private readonly garmentsService: GarmentsService,
    private readonly garmentsImportService: GarmentsImportService,
  ) {}

  // ── Public: Catalog ────────────────────────────────────────────────────────

  @Get()
  findAll(@Query("includeDeleted") includeDeleted?: string) {
    return this.garmentsService.findAll(includeDeleted === "true");
  }

  @Get("sizes")
  findAllSizes() {
    return this.garmentsService.findAllSizes();
  }

  @Get("grouped")
  findAllGrouped(
    @Query("search") search?: string,
    @Query("category") category?: string,
  ) { return this.garmentsService.findAllGrouped(search, category); }

  @Get("categories")
  findAllCategories() {
    return this.garmentsService.findAllCategories();
  }

  @Get(":id/sizes")
  findSizesByGarment(@Param("id", ParseUUIDPipe) id: string) {
    return this.garmentsService.findSizesByGarment(id);
  }

  @Get(":id/accessories")
  findGarmentAccessories(@Param("id", ParseUUIDPipe) id: string) {
    return this.garmentsService.findGarmentAccessories(id);
  }

  @Post(":id/accessories")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles("manager_owner", "admin")
  addGarmentAccessory(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: CreateGarmentAccessoryDto,
  ) {
    return this.garmentsService.addGarmentAccessory(id, dto);
  }

  @Patch(":id/accessories/:accessoryId")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles("manager_owner", "admin")
  updateGarmentAccessory(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("accessoryId", ParseUUIDPipe) accessoryId: string,
    @Body() dto: UpdateGarmentAccessoryDto,
  ) {
    return this.garmentsService.updateGarmentAccessory(id, accessoryId, dto);
  }

  @Delete(":id/accessories/:accessoryId")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles("manager_owner", "admin")
  removeGarmentAccessory(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("accessoryId", ParseUUIDPipe) accessoryId: string,
  ) {
    return this.garmentsService.removeGarmentAccessory(id, accessoryId);
  }

  @Get("export-assets")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles("manager_owner", "admin")
  async exportAssetsExcel(
    @Req() req: { user?: { name?: string; email?: string } },
    @Res() res: RawResponse,
  ) {
    const actorName = req.user?.name ?? req.user?.email ?? "Quản lý Cổ Phục";
    const result = await this.garmentsService.exportAssetsExcel(actorName);
    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${result.filename}"`,
    );
    return res.send(result.buffer);
  }

  @Get("import-template")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles("manager_owner", "admin")
  async downloadImportTemplate(@Res() res: RawResponse) {
    const result = await this.garmentsService.generateImportTemplateExcel();
    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${result.filename}"`,
    );
    return res.send(result.buffer);
  }

  @Post("import")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles("manager_owner", "admin")
  @UseInterceptors(FileInterceptor("file", { limits: { fileSize: 5 * 1024 * 1024 } }))
  importGarments(
    @UploadedFile(
      new ParseFilePipe({
        validators: [new MaxFileSizeValidator({ maxSize: 5 * 1024 * 1024 })],
      }),
    )
    file: Express.Multer.File,
  ) {
    if (!file?.buffer) throw new BadRequestException("Thiếu file Excel (.xlsx).");
    return this.garmentsImportService.importGarments(file.buffer);
  }

  @Get(":id")
  findOne(@Param("id") id: string) { return this.garmentsService.findOne(id); }

  @Get(":id/similar")
  findSimilar(
    @Param("id", ParseUUIDPipe) id: string,
    @Query("limit") limit?: string,
  ) {
    const parsedLimit = limit ? Math.min(Math.max(Number(limit) || 6, 1), 20) : 6;
    return this.garmentsService.findSimilarGarments(id, parsedLimit);
  }

  @Get(":id/assets/available")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles("staff", "manager_owner", "admin")
  findAvailableAssets(
    @Param("id", ParseUUIDPipe) id: string,
    @Query("garmentSizeId", new ParseUUIDPipe({ optional: true })) garmentSizeId?: string,
    @Query("bookingId", new ParseUUIDPipe({ optional: true })) bookingId?: string,
  ) {
    return this.garmentsService.findAvailableAssets(id, garmentSizeId, bookingId);
  }

  // ── Manager / Owner: Garment CRUD ──────────────────────────────────────────

  @Post()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles("manager_owner", "admin")
  create(@Body() dto: CreateGarmentDto) {
    return this.garmentsService.create(dto);
  }

  @Patch(":id")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles("manager_owner", "admin")
  update(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: UpdateGarmentDto,
  ) {
    return this.garmentsService.update(id, dto);
  }

  @Delete(":id")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles("manager_owner", "admin")
  remove(@Param("id", ParseUUIDPipe) id: string) {
    return this.garmentsService.remove(id);
  }

  @Patch(":id/restore")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles("manager_owner", "admin")
  restore(@Param("id", ParseUUIDPipe) id: string) {
    return this.garmentsService.restore(id);
  }

  @Post(":id/images")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles("manager_owner", "admin")
  addImage(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: AddGarmentImageDto,
  ) {
    return this.garmentsService.addImage(id, dto);
  }

  @Delete(":garmentId/images/:imageId")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles("manager_owner", "admin")
  removeImage(
    @Param("garmentId", ParseUUIDPipe) garmentId: string,
    @Param("imageId", ParseUUIDPipe) imageId: string,
  ) {
    return this.garmentsService.removeImage(garmentId, imageId);
  }

  @Post("sizes")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles("manager_owner", "admin")
  createSize(@Body("sizeLabel") sizeLabel: string) {
    return this.garmentsService.createSize(sizeLabel);
  }

  @Post("categories")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles("manager_owner", "admin")
  createCategory(
    @Body("name") name: string,
    @Body("description") description?: string,
  ) {
    return this.garmentsService.createCategory(name, description);
  }
}
