import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { GarmentsController } from "./garments.controller";
import { GarmentsService } from "./garments.service";
import { GarmentsExportService } from "./garments-export.service";
import { GarmentsImportService } from "./garments-import.service";

@Module({
  imports: [AuthModule],
  controllers: [GarmentsController],
  providers: [GarmentsService, GarmentsExportService, GarmentsImportService],
  exports: [GarmentsService, GarmentsExportService, GarmentsImportService],
})
export class GarmentsModule {}
