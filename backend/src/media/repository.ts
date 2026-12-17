import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { db } from '../db/client.js';
import { mediaAssets, pageRevisions, pageTranslations } from '../db/schema.js';
import type { NewMediaAsset } from './service.js';

export type MediaAsset = typeof mediaAssets.$inferSelect;

// Fetch only IDs, once per list or deletion. A superseded draft must not pin its files forever.
async function referencedIds(executor: Pick<typeof db, 'execute'>) {
  const result = await executor.execute<{ id: string }>(sql`
    with latest as (
      select distinct on (page_id) snapshot
      from ${pageRevisions} order by page_id, revision desc
    ), documents as (
      select blocks as doc from ${pageTranslations}
      union all
      select snapshot->'translations' from latest
      where snapshot->>'kind' in ('homepage-draft', 'page-draft')
    )
    select distinct lower(asset.id #>> '{}') as id
    from documents cross join lateral jsonb_path_query(doc, '$.**.assetId') as asset(id)
  `);
  return new Set(result.rows.map(({ id }) => id));
}

export interface MediaRepository {
  listActive(): Promise<MediaAsset[]>;
  findActive(id: string): Promise<MediaAsset | undefined>;
  findActiveByStorageKey(storageKey: string): Promise<MediaAsset | undefined>;
  create(input: NewMediaAsset): Promise<MediaAsset>;
  referencedIds(): Promise<ReadonlySet<string>>;
  softDeleteIfUnreferenced(id: string): Promise<
    { status: 'deleted'; row: MediaAsset } | { status: 'not-found' } | { status: 'referenced' }
  >;
}

export function activeAssetsQuery(executor: Pick<typeof db, 'select'>, assetIds: string[]) {
  return executor.select({ id: mediaAssets.id }).from(mediaAssets).where(and(
    inArray(mediaAssets.id, assetIds),
    isNull(mediaAssets.deletedAt),
  )).for('share');
}

export function activeMediaForUpdateQuery(executor: Pick<typeof db, 'select'>, id: string) {
  return executor.select().from(mediaAssets)
    .where(and(eq(mediaAssets.id, id), isNull(mediaAssets.deletedAt)))
    .limit(1)
    .for('update');
}

export const mediaRepository: MediaRepository = {
  listActive() {
    return db.select().from(mediaAssets).where(isNull(mediaAssets.deletedAt)).orderBy(desc(mediaAssets.createdAt));
  },
  async findActive(id) {
    const [row] = await db.select().from(mediaAssets).where(and(eq(mediaAssets.id, id), isNull(mediaAssets.deletedAt))).limit(1);
    return row;
  },
  async findActiveByStorageKey(storageKey) {
    const [row] = await db.select().from(mediaAssets).where(and(eq(mediaAssets.storageKey, storageKey), isNull(mediaAssets.deletedAt))).limit(1);
    return row;
  },
  async create(input) {
    const [row] = await db.insert(mediaAssets).values(input).returning();
    if (!row) throw new Error('Failed to save media');
    return row;
  },
  referencedIds() {
    return referencedIds(db);
  },
  async softDeleteIfUnreferenced(id) {
    return db.transaction(async (tx) => {
      const [row] = await activeMediaForUpdateQuery(tx, id);
      if (!row) return { status: 'not-found' };
      if ((await referencedIds(tx)).has(row.id)) return { status: 'referenced' };
      await tx.update(mediaAssets).set({ deletedAt: new Date() }).where(and(eq(mediaAssets.id, id), isNull(mediaAssets.deletedAt)));
      return { status: 'deleted', row };
    });
  },
};
