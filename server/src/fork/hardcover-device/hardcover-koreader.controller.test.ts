import { GUARDS_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { describe, expect, it, vi } from 'vitest';

import { KoreaderAuthGuard } from '../../modules/koreader/koreader-auth.guard';
import { HardcoverKoreaderController } from './hardcover-koreader.controller';

function build(allowed = true) {
  const sync = {
    getBookSyncState: vi.fn().mockResolvedValue({
      bookId: 55,
      syncOverride: null,
      syncEnabled: true,
      canSyncNow: true,
      effectiveReason: null,
      lastSyncedAt: '2026-12-11T16:39:00.000Z',
      syncError: null,
    }),
    updateBookSyncState: vi.fn().mockResolvedValue({}),
    syncBook: vi.fn().mockResolvedValue('synced'),
  };
  const settings = {
    getSettings: vi.fn().mockResolvedValue({ tokenConfigured: true, effectiveEnabled: true, disabledReason: null, bookSyncMode: 'all_eligible' }),
  };
  const books = { verifyBookAccess: vi.fn().mockResolvedValue(undefined) };
  const permissions = { userHas: vi.fn().mockReturnValue(allowed) };
  const repo = { match: vi.fn().mockResolvedValue({ hardcoverBookId: 1234, hardcoverEditionId: 99, lastSyncedStatus: 'reading' }) };
  const controller = new HardcoverKoreaderController(sync as never, settings as never, books as never, permissions as never, repo as never);
  return { controller, sync, books, repo };
}

describe('HardcoverKoreaderController', () => {
  const user = { id: 4 } as never;

  it('is signed in like the KOReader plugin, under its fork path', () => {
    expect(Reflect.getMetadata(PATH_METADATA, HardcoverKoreaderController)).toBe('koreader/plugin/fork/hardcover');
    expect(Reflect.getMetadata(GUARDS_METADATA, HardcoverKoreaderController)).toEqual([KoreaderAuthGuard]);
  });

  it("answers with the account's Hardcover setup", async () => {
    const { controller } = build();
    await expect(controller.account(user)).resolves.toEqual({
      tokenConfigured: true,
      globalEnabled: true,
      disabledReason: null,
      bookSyncMode: 'all_eligible',
    });
  });

  it("answers with the book's sync, the account's setup and the matched Hardcover book", async () => {
    const { controller, books, repo } = build();
    await expect(controller.state(user, 55)).resolves.toMatchObject({
      syncEnabled: true,
      lastSyncedAt: '2026-12-11T16:39:00.000Z',
      tokenConfigured: true,
      globalEnabled: true,
      hardcoverBookId: 1234,
      lastResult: null,
    });
    expect(books.verifyBookAccess).toHaveBeenCalledWith(55, user);
    expect(repo.match).toHaveBeenCalledWith(4, 55);
  });

  it("switches the book's sync and syncs now through BookOrbit's own Hardcover sync", async () => {
    const { controller, sync } = build();
    await controller.setEnabled(user, 55, { syncEnabled: false });
    expect(sync.updateBookSyncState).toHaveBeenCalledWith(4, 55, { syncEnabled: false });
    await expect(controller.syncNow(user, 55)).resolves.toMatchObject({ lastResult: 'synced' });
    expect(sync.syncBook).toHaveBeenCalledWith(4, 55);
  });

  it('refuses switching without the Hardcover sync permission', async () => {
    const { controller, sync } = build(false);
    await expect(controller.setEnabled(user, 55, { syncEnabled: true })).rejects.toMatchObject({ status: 403 });
    await expect(controller.syncNow(user, 55)).rejects.toMatchObject({ status: 403 });
    expect(sync.updateBookSyncState).not.toHaveBeenCalled();
    expect(sync.syncBook).not.toHaveBeenCalled();
  });
});
