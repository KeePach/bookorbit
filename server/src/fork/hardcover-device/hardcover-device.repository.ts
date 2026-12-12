import { Inject, Injectable } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

import { DB } from '../../db';
import * as schema from '../../db/schema';
import { hardcoverBookState } from '../../db/schema';

export interface HardcoverDeviceMatch {
  hardcoverBookId: number | null;
  hardcoverEditionId: number | null;
  lastSyncedStatus: string | null;
}

/** Fork-only, read only: which Hardcover book a user's BookOrbit book is matched to. */
@Injectable()
export class HardcoverDeviceRepository {
  constructor(@Inject(DB) private readonly db: NodePgDatabase<typeof schema>) {}

  async match(userId: number, bookId: number): Promise<HardcoverDeviceMatch> {
    const [row] = await this.db
      .select({
        hardcoverBookId: hardcoverBookState.hardcoverBookId,
        hardcoverEditionId: hardcoverBookState.hardcoverEditionId,
        lastSyncedStatus: hardcoverBookState.lastSyncedStatus,
      })
      .from(hardcoverBookState)
      .where(and(eq(hardcoverBookState.userId, userId), eq(hardcoverBookState.bookId, bookId)))
      .limit(1);
    return row ?? { hardcoverBookId: null, hardcoverEditionId: null, lastSyncedStatus: null };
  }
}
