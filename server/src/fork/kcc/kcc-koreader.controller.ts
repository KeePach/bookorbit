import { Body, Controller, ForbiddenException, Get, HttpCode, Param, ParseIntPipe, ParseUUIDPipe, Post, Res, UseGuards } from '@nestjs/common';
import { createReadStream } from 'node:fs';

import { Permission, type KccDeviceJob, type KccDevicePresets } from '@bookorbit/types';
import type { FastifyReply } from 'fastify';

import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { PermissionService } from '../../common/services/permission.service';
import type { RequestUser } from '../../common/types/request-user';
import { KoreaderAuthGuard } from '../../modules/koreader/koreader-auth.guard';
import { KccDeviceConvertDto } from './dto/kcc.dto';
import { KccClientService } from './kcc-client.service';
import { KccConvertService } from './kcc-convert.service';
import { KccPresetsService } from './kcc-presets.service';

/**
 * KCC for a KOReader device (OrbitShelf's Download menu): convert a book with one of the user's
 * presets just for that device's download. Signed in like the KOReader plugin, and allowed to the
 * same users as the web Convert dialog (edit metadata). Registered by ForkModule, which provides
 * the KOReader guard.
 */
@Public()
@UseGuards(KoreaderAuthGuard)
@Controller('koreader/plugin/fork/kcc')
export class KccKoreaderController {
  constructor(
    private readonly client: KccClientService,
    private readonly presets: KccPresetsService,
    private readonly converter: KccConvertService,
    private readonly permissions: PermissionService,
  ) {}

  @Get('presets')
  async listPresets(@CurrentUser() user: RequestUser): Promise<KccDevicePresets> {
    this.allow(user);
    const [status, presets] = await Promise.all([this.client.status(), this.presets.list(user)]);
    return { available: status.reachable, presets: presets.map((preset) => ({ id: preset.id, name: preset.name })) };
  }

  @Post('books/:bookId/convert')
  @HttpCode(200)
  convert(@CurrentUser() user: RequestUser, @Param('bookId', ParseIntPipe) bookId: number, @Body() dto: KccDeviceConvertDto): Promise<KccDeviceJob> {
    this.allow(user);
    // No preset (null or left out): KCC's defaults.
    return this.converter.startForDownload(user, bookId, dto?.presetId ?? undefined);
  }

  @Get('jobs/:id')
  job(@CurrentUser() user: RequestUser, @Param('id', ParseUUIDPipe) id: string): KccDeviceJob {
    this.allow(user);
    return this.converter.getDeviceJob(user, id);
  }

  /** The converted file. Once it has all been sent it is deleted from the server. */
  @Get('jobs/:id/file')
  async file(@CurrentUser() user: RequestUser, @Param('id', ParseUUIDPipe) id: string, @Res() reply: FastifyReply): Promise<void> {
    this.allow(user);
    const ready = await this.converter.openDownload(user, id);
    reply.header('Content-Length', ready.sizeBytes);
    reply.type('application/octet-stream');
    // 'finish': the last byte was handed to the connection. A download cut short leaves the file
    // for the device to try again (it goes when the job is forgotten, hours later).
    reply.raw.once('finish', () => void this.converter.downloadSent(id));
    reply.send(createReadStream(ready.path));
  }

  private allow(user: RequestUser): void {
    if (!this.permissions.userHas(user, Permission.LibraryEditMetadata)) {
      throw new ForbiddenException({ errorCode: 'KCC_NOT_ALLOWED', message: 'Converting with KCC needs permission to edit metadata in BookOrbit' });
    }
  }
}
