import { EventEmitter } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Permission } from '@bookorbit/types';

import { PermissionService } from '../../common/services/permission.service';
import type { RequestUser } from '../../common/types/request-user';
import { KccKoreaderController } from './kcc-koreader.controller';

describe('KccKoreaderController', () => {
  let dir: string;
  const client = { status: vi.fn() };
  const presets = { list: vi.fn() };
  const converter = { startForDownload: vi.fn(), getDeviceJob: vi.fn(), openDownload: vi.fn(), downloadSent: vi.fn() };
  const editor = { id: 5, isSuperuser: false, permissions: [Permission.LibraryEditMetadata] } as unknown as RequestUser;
  const reader = { id: 6, isSuperuser: false, permissions: [] } as unknown as RequestUser;
  let controller: KccKoreaderController;

  beforeEach(async () => {
    vi.clearAllMocks();
    dir = await mkdtemp(join(tmpdir(), 'kcc-device-'));
    controller = new KccKoreaderController(client as never, presets as never, converter as never, new PermissionService());
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('lists the presets by name, and says whether KCC answers', async () => {
    client.status.mockResolvedValue({ configured: true, reachable: true, version: '13.0.4', error: null });
    presets.list.mockResolvedValue([{ id: 2, name: 'manga', options: { profile: 'KoLC' }, createdAt: '', updatedAt: '' }]);

    await expect(controller.listPresets(editor)).resolves.toEqual({ available: true, presets: [{ id: 2, name: 'manga' }] });
  });

  it('only lets users who may edit metadata convert, as on the web', async () => {
    await expect(controller.listPresets(reader)).rejects.toMatchObject({ response: { errorCode: 'KCC_NOT_ALLOWED' } });
    expect(() => controller.convert(reader, 9, {})).toThrow();
    expect(() => controller.job(reader, 'x')).toThrow();
    expect(converter.startForDownload).not.toHaveBeenCalled();

    converter.startForDownload.mockResolvedValue({ id: 'j1' });
    await expect(controller.convert(editor, 9, { presetId: 2 })).resolves.toEqual({ id: 'j1' });
    expect(converter.startForDownload).toHaveBeenCalledWith(editor, 9, 2);
    await controller.convert(editor, 9, { presetId: null } as never);
    expect(converter.startForDownload).toHaveBeenLastCalledWith(editor, 9, undefined);
  });

  it('sends the file and deletes it from the server only once it was all sent', async () => {
    const path = join(dir, 'j1.cbz');
    await writeFile(path, 'cbz');
    converter.openDownload.mockResolvedValue({ path, fileName: 'Saga #01.cbz', sizeBytes: 3 });
    const raw = new EventEmitter();
    const reply = { header: vi.fn(), type: vi.fn(), send: vi.fn(), raw };

    await controller.file(editor, 'j1', reply as never);

    expect(reply.header).toHaveBeenCalledWith('Content-Length', 3);
    expect(reply.send).toHaveBeenCalledTimes(1);
    expect(converter.downloadSent).not.toHaveBeenCalled();
    raw.emit('finish');
    expect(converter.downloadSent).toHaveBeenCalledWith('j1');
    (reply.send.mock.calls[0][0] as { destroy: () => void }).destroy();
  });
});
