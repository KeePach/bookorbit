import { Body, Controller, ForbiddenException, Get, HttpCode, Param, ParseIntPipe, Patch, Post, UseGuards } from '@nestjs/common';

import { Permission, type HardcoverDeviceAccount, type HardcoverDeviceBookState } from '@bookorbit/types';

import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { PermissionService } from '../../common/services/permission.service';
import type { RequestUser } from '../../common/types/request-user';
import { BookService } from '../../modules/book/book.service';
import { UpdateHardcoverBookSyncDto } from '../../modules/hardcover/dto';
import { HardcoverSettingsService } from '../../modules/hardcover/hardcover-settings.service';
import { HardcoverSyncService } from '../../modules/hardcover/hardcover-sync.service';
import { KoreaderAuthGuard } from '../../modules/koreader/koreader-auth.guard';
import { HardcoverDeviceRepository } from './hardcover-device.repository';

/**
 * BookOrbit's Hardcover sync of one book, for a KOReader device (OrbitShelf's Book Page): the
 * "Hardcover sync" switch of the web's book page, its last sync and its error, and Sync now. Signed
 * in like the KOReader plugin; the sync itself stays on BookOrbit (upstream's HardcoverSyncService),
 * the device only reads and switches. Registered by ForkModule, which provides the KOReader guard.
 */
@Public()
@UseGuards(KoreaderAuthGuard)
@Controller('koreader/plugin/fork/hardcover')
export class HardcoverKoreaderController {
  constructor(
    private readonly sync: HardcoverSyncService,
    private readonly settings: HardcoverSettingsService,
    private readonly books: BookService,
    private readonly permissions: PermissionService,
    private readonly repo: HardcoverDeviceRepository,
  ) {}

  /** The account's Hardcover setup: whether BookOrbit syncs to Hardcover for this user at all. */
  @Get()
  async account(@CurrentUser() user: RequestUser): Promise<HardcoverDeviceAccount> {
    const settings = await this.settings.getSettings(user.id);
    return {
      tokenConfigured: settings.tokenConfigured,
      globalEnabled: settings.effectiveEnabled,
      disabledReason: settings.disabledReason,
      bookSyncMode: settings.bookSyncMode,
    };
  }

  @Get('books/:bookId')
  async state(@CurrentUser() user: RequestUser, @Param('bookId', ParseIntPipe) bookId: number): Promise<HardcoverDeviceBookState> {
    await this.books.verifyBookAccess(bookId, user);
    return this.describe(user, bookId);
  }

  @Patch('books/:bookId')
  async setEnabled(
    @CurrentUser() user: RequestUser,
    @Param('bookId', ParseIntPipe) bookId: number,
    @Body() dto: UpdateHardcoverBookSyncDto,
  ): Promise<HardcoverDeviceBookState> {
    this.requirePermission(user);
    await this.books.verifyBookAccess(bookId, user);
    await this.sync.updateBookSyncState(user.id, bookId, dto);
    return this.describe(user, bookId);
  }

  @Post('books/:bookId/sync')
  @HttpCode(200)
  async syncNow(@CurrentUser() user: RequestUser, @Param('bookId', ParseIntPipe) bookId: number): Promise<HardcoverDeviceBookState> {
    this.requirePermission(user);
    await this.books.verifyBookAccess(bookId, user);
    const result = await this.sync.syncBook(user.id, bookId);
    return { ...(await this.describe(user, bookId)), lastResult: result };
  }

  private requirePermission(user: RequestUser): void {
    if (!this.permissions.userHas(user, Permission.HardcoverSync)) {
      throw new ForbiddenException({ errorCode: 'HARDCOVER_NOT_ALLOWED', message: "Your BookOrbit account isn't allowed to sync with Hardcover." });
    }
  }

  private async describe(user: RequestUser, bookId: number): Promise<HardcoverDeviceBookState> {
    const [state, settings, match] = await Promise.all([
      this.sync.getBookSyncState(user.id, bookId),
      this.settings.getSettings(user.id),
      this.repo.match(user.id, bookId),
    ]);
    return {
      ...state,
      tokenConfigured: settings.tokenConfigured,
      globalEnabled: settings.effectiveEnabled,
      disabledReason: settings.disabledReason,
      bookSyncMode: settings.bookSyncMode,
      ...match,
      lastResult: null,
    };
  }
}
