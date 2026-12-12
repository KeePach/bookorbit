import { Module } from '@nestjs/common';

import { CommonModule } from '../common/common.module';
import { BookModule } from '../modules/book/book.module';
import { KoreaderAuthFailureLimiter } from '../modules/koreader/koreader-auth-failure-limiter';
import { KoreaderAuthGuard } from '../modules/koreader/koreader-auth.guard';
import { HardcoverModule } from '../modules/hardcover/hardcover.module';
import { KoreaderModule } from '../modules/koreader/koreader.module';
import { UserBookStatusModule } from '../modules/user-book-status/user-book-status.module';
import { SeriesReleaseModule } from '../modules/series-release/series-release.module';
import { UserModule } from '../modules/user/user.module';
import { CalibreColumnsModule } from './calibre-columns/calibre-columns.module';
import { CalibreRefsIndexerService } from './calibre-refs/calibre-refs-indexer.service';
import { CalibreRefsRepository } from './calibre-refs/calibre-refs.repository';
import { CalibreRefsService } from './calibre-refs/calibre-refs.service';
import { FileUpdatesRepository } from './file-updates/file-updates.repository';
import { FileUpdatesService } from './file-updates/file-updates.service';
import { forkSchemaProvider } from './fork-schema';
import { HardcoverDeviceRepository } from './hardcover-device/hardcover-device.repository';
import { HardcoverKoreaderController } from './hardcover-device/hardcover-koreader.controller';
import { KccKoreaderController } from './kcc/kcc-koreader.controller';
import { KccModule } from './kcc/kcc.module';
import { MangabakaSyncKoreaderController } from './mangabaka-sync/mangabaka-sync-koreader.controller';
import { MangabakaSyncModule } from './mangabaka-sync/mangabaka-sync.module';
import { KoreaderForkController } from './koreader-fork.controller';

/**
 * Everything specific to this fork. It lives outside upstream's modules so upstream merges never
 * touch it; app.module.ts only registers it. Fork feature modules are imported here, not in app.module.ts.
 */
@Module({
  imports: [
    CommonModule,
    UserModule,
    KoreaderModule,
    BookModule,
    UserBookStatusModule,
    KccModule,
    MangabakaSyncModule,
    HardcoverModule,
    CalibreColumnsModule,
    SeriesReleaseModule,
  ],
  controllers: [KoreaderForkController, KccKoreaderController, MangabakaSyncKoreaderController, HardcoverKoreaderController],
  providers: [
    forkSchemaProvider,
    KoreaderAuthFailureLimiter,
    KoreaderAuthGuard,
    CalibreRefsRepository,
    CalibreRefsIndexerService,
    CalibreRefsService,
    FileUpdatesRepository,
    FileUpdatesService,
    HardcoverDeviceRepository,
  ],
})
export class ForkModule {}
