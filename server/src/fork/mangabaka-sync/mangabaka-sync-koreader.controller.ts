import { Body, Controller, Get, HttpCode, Param, ParseIntPipe, Post, Put, UseGuards } from '@nestjs/common';

import type { MangabakaSyncDeviceStatus } from '@bookorbit/types';

import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import type { RequestUser } from '../../common/types/request-user';
import { KoreaderAuthGuard } from '../../modules/koreader/koreader-auth.guard';
import { MangabakaSyncSeriesDto } from './dto/mangabaka-sync.dto';
import { MangabakaSyncService } from './mangabaka-sync.service';

/**
 * MangaBaka reading sync for a KOReader device (OrbitShelf's Book Page and book popup): the series
 * switch of the web's series page, found from a book the device has. Signed in like the KOReader
 * plugin; each user's own MangaBaka library, as on the web. Registered by ForkModule, which provides
 * the KOReader guard. The token is still set up on the web.
 */
@Public()
@UseGuards(KoreaderAuthGuard)
@Controller('koreader/plugin/fork/mangabaka-sync')
export class MangabakaSyncKoreaderController {
  constructor(private readonly service: MangabakaSyncService) {}

  @Get('books/:bookId')
  status(@CurrentUser() user: RequestUser, @Param('bookId', ParseIntPipe) bookId: number): Promise<MangabakaSyncDeviceStatus> {
    return this.service.bookSeriesStatus(user.id, bookId);
  }

  @Put('books/:bookId')
  setSelected(
    @CurrentUser() user: RequestUser,
    @Param('bookId', ParseIntPipe) bookId: number,
    @Body() dto: MangabakaSyncSeriesDto,
  ): Promise<MangabakaSyncDeviceStatus> {
    return this.service.setBookSeriesSelected(user.id, bookId, dto.selected);
  }

  @Post('books/:bookId/sync')
  @HttpCode(200)
  syncNow(@CurrentUser() user: RequestUser, @Param('bookId', ParseIntPipe) bookId: number): Promise<MangabakaSyncDeviceStatus> {
    return this.service.syncBookSeriesNow(user.id, bookId);
  }
}
