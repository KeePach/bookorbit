import { GUARDS_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { describe, expect, it, vi } from 'vitest';

import { KoreaderAuthGuard } from '../../modules/koreader/koreader-auth.guard';
import { MangabakaSyncKoreaderController } from './mangabaka-sync-koreader.controller';

describe('MangabakaSyncKoreaderController', () => {
  const user = { id: 4 } as never;
  const service = {
    bookSeriesStatus: vi.fn().mockResolvedValue({ seriesId: 7 }),
    setBookSeriesSelected: vi.fn().mockResolvedValue({ seriesId: 7, selected: true }),
    syncBookSeriesNow: vi.fn().mockResolvedValue({ seriesId: 7 }),
  };
  const controller = new MangabakaSyncKoreaderController(service as never);

  it('is signed in like the KOReader plugin, under its fork path', () => {
    expect(Reflect.getMetadata(PATH_METADATA, MangabakaSyncKoreaderController)).toBe('koreader/plugin/fork/mangabaka-sync');
    expect(Reflect.getMetadata(GUARDS_METADATA, MangabakaSyncKoreaderController)).toEqual([KoreaderAuthGuard]);
  });

  it("works on the signed-in user's own sync, from the book's id", async () => {
    await expect(controller.status(user, 55)).resolves.toEqual({ seriesId: 7 });
    expect(service.bookSeriesStatus).toHaveBeenCalledWith(4, 55);
    await controller.setSelected(user, 55, { selected: true });
    expect(service.setBookSeriesSelected).toHaveBeenCalledWith(4, 55, true);
    await controller.syncNow(user, 55);
    expect(service.syncBookSeriesNow).toHaveBeenCalledWith(4, 55);
  });
});
