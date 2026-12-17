import type { FastifyPluginAsync } from 'fastify';
import { desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/client.js';
import { pages, pageRevisions, pageTranslations } from '../db/schema.js';
import { audit } from '../lib/audit.js';
import { HttpError, parse } from '../lib/http.js';
import { contentDocumentSchema, localeSchema } from '../content/contract.js';
import { mediaAssetIds } from '../content/public-dto.js';
import { activeAssetsQuery } from '../media/repository.js';

const translationSchema = z.object({
  locale: localeSchema,
  title: z.string().trim().min(1).max(200),
  seoTitle: z.string().trim().max(200).nullable().optional(),
  seoDescription: z.string().trim().max(500).nullable().optional(),
  blocks: contentDocumentSchema,
});
const pageSchema = z.object({
  slug: z.string().trim().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(120),
  translations: z.array(translationSchema).min(1).max(2).refine(
    (items) => new Set(items.map((item) => item.locale)).size === items.length, '语言版本不能重复',
  ),
});
const editSchema = pageSchema.extend({ baseRevision: z.number().int().nonnegative().optional() });
const publishSchema = z.object({ revision: z.number().int().nonnegative().optional() }).strict();
const idSchema = z.uuid();
const requestedSlugSchema = z.object({ slug: z.string().trim() });

function checkRequestedSlug(body: unknown) {
  const result = requestedSlugSchema.safeParse(body);
  if (result.success) preventGenericHomepageWrite(undefined, result.data.slug);
}
type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
type PageInput = z.infer<typeof pageSchema>;

export function preventGenericHomepageWrite(currentSlug: string | undefined, requestedSlug?: string) {
  if (currentSlug === 'home' || requestedSlug === 'home') {
    throw new HttpError(409, '首页只能通过 /api/v1/admin/homepage 专用接口编辑和发布');
  }
}

// All reads of the editable state and subsequent writes share the same page lock.
// Legacy snapshots have no kind. Their current translations are already in the table.
async function readPage(tx: Transaction, id: string, lock: 'share' | 'update') {
  const [page] = await tx.select().from(pages).where(eq(pages.id, id)).for(lock);
  if (!page) throw new HttpError(404, '页面不存在');
  if (lock === 'update') preventGenericHomepageWrite(page.slug);
  const [latest] = await tx.select({ revision: pageRevisions.revision, snapshot: pageRevisions.snapshot })
    .from(pageRevisions).where(eq(pageRevisions.pageId, id)).orderBy(desc(pageRevisions.revision)).limit(1);
  const snapshot = latest?.snapshot;
  const pending = snapshot && typeof snapshot === 'object' && 'kind' in snapshot && snapshot.kind === 'page-draft'
    ? pageSchema.parse(snapshot) : undefined;
  const translations = pending?.translations ??
    await tx.select().from(pageTranslations).where(eq(pageTranslations.pageId, id));
  return {
    ...page, slug: pending?.slug ?? page.slug, translations, revision: latest?.revision ?? 0,
    source: pending || page.status === 'DRAFT' ? 'draft' : 'published',
    pending: Boolean(pending),
  };
}

async function saveRevision(tx: Transaction, pageId: string, revision: number, actor: string, kind: 'page-draft' | 'page-published', input: PageInput) {
  await tx.insert(pageRevisions).values({
    pageId, revision, createdBy: actor, snapshot: { kind, slug: input.slug, translations: input.translations },
  });
}

function checkRevision(expected: number | undefined, current: number) {
  if (expected !== current) throw new HttpError(409, '请先读取并确认最新页面版本', { currentRevision: current });
}

async function publishTranslations(tx: Transaction, id: string, translations: PageInput['translations']) {
  if (translations.length !== 2) throw new HttpError(422, '发布前必须同时提供中文和英文内容');
  const ids = [...new Set(translations.flatMap(({ blocks }) => mediaAssetIds(blocks)))];
  if (ids.length) {
    const active = await activeAssetsQuery(tx, ids);
    if (active.length !== ids.length) throw new HttpError(422, '页面引用了不存在或已删除的媒体');
  }
  for (const translation of translations) {
    const { locale, ...fields } = translation;
    await tx.insert(pageTranslations).values({ ...translation, pageId: id }).onConflictDoUpdate({
      target: [pageTranslations.pageId, pageTranslations.locale], set: fields,
    });
  }
}

const routes: FastifyPluginAsync = async (app) => {
  app.get('/', { preHandler: app.authenticate, schema: { tags: ['后台-页面'], summary: '页面列表', security: [{ bearerAuth: [] }] } }, async () => ({ ok: true, data: await db.select().from(pages).orderBy(desc(pages.updatedAt)) }));

  app.get('/:id', { preHandler: app.authenticate, schema: { tags: ['后台-页面'], summary: '页面详情', security: [{ bearerAuth: [] }] } }, async (request) => {
    const id = parse(idSchema, (request.params as { id: string }).id);
    return { ok: true, data: await db.transaction((tx) => readPage(tx, id, 'share')) };
  });

  app.post('/', { preHandler: app.authenticate, schema: { tags: ['后台-页面'], summary: '新建双语页面', security: [{ bearerAuth: [] }] } }, async (request, reply) => {
    checkRequestedSlug(request.body);
    const input = parse(pageSchema, request.body);
    const actor = request.user.sub;
    const data = await db.transaction(async (tx) => {
      const [page] = await tx.insert(pages).values({ slug: input.slug, createdBy: actor, updatedBy: actor }).returning();
      if (!page) throw new Error('Failed to create page');
      await saveRevision(tx, page.id, 1, actor, 'page-draft', input);
      await audit(request, 'CREATE', 'page', page.id, undefined, { revision: 1 }, tx);
      return readPage(tx, page.id, 'share');
    });
    return reply.code(201).send({ ok: true, data });
  });

  app.put('/:id', { preHandler: app.authenticate, schema: { tags: ['后台-页面'], summary: '保存页面草稿', security: [{ bearerAuth: [] }] } }, async (request) => {
    const id = parse(idSchema, (request.params as { id: string }).id);
    checkRequestedSlug(request.body);
    const input = parse(editSchema, request.body);
    const actor = request.user.sub;
    const data = await db.transaction(async (tx) => {
      const before = await readPage(tx, id, 'update');
      if (before.revision > 0 || input.baseRevision !== undefined) checkRevision(input.baseRevision, before.revision);
      const translations = new Map(z.array(translationSchema).parse(before.translations).map((row) => [row.locale, row]));
      for (const change of input.translations) {
        translations.set(change.locale, { ...translations.get(change.locale), ...change });
      }
      const revision = before.revision + 1;
      await tx.update(pages).set({ updatedBy: actor }).where(eq(pages.id, id));
      await saveRevision(tx, id, revision, actor, 'page-draft', { slug: input.slug, translations: [...translations.values()] });
      await audit(request, 'SAVE_DRAFT', 'page', id, { revision: before.revision }, { revision }, tx);
      return readPage(tx, id, 'share');
    });
    return { ok: true, data };
  });

  app.post('/:id/publish', { schema: { tags: ['后台-页面'], summary: '发布页面', security: [{ bearerAuth: [] }] }, preHandler: app.requireAdmin }, async (request) => {
    const id = parse(idSchema, (request.params as { id: string }).id);
    const { revision } = parse(publishSchema, request.body ?? {});
    const actor = request.user.sub;
    const data = await db.transaction(async (tx) => {
      const before = await readPage(tx, id, 'update');
      if (before.pending || revision !== undefined) checkRevision(revision, before.revision);
      const input = parse(pageSchema, before);
      preventGenericHomepageWrite(undefined, input.slug);
      await publishTranslations(tx, id, input.translations);
      await tx.update(pages).set({ slug: input.slug, status: 'PUBLISHED', publishedAt: new Date(), updatedBy: actor }).where(eq(pages.id, id));
      await saveRevision(tx, id, before.revision + 1, actor, 'page-published', input);
      await audit(request, 'PUBLISH', 'page', id, { revision: before.revision }, { revision: before.revision + 1 }, tx);
      return readPage(tx, id, 'share');
    });
    return { ok: true, data };
  });

  app.post('/:id/unpublish', { schema: { tags: ['后台-页面'], summary: '撤回为草稿', security: [{ bearerAuth: [] }] }, preHandler: app.requireAdmin }, async (request) => {
    const id = parse(idSchema, (request.params as { id: string }).id);
    const data = await db.transaction(async (tx) => {
      const before = await readPage(tx, id, 'update');
      await tx.update(pages).set({ status: 'DRAFT', publishedAt: null, updatedBy: request.user.sub }).where(eq(pages.id, id));
      await audit(request, 'UNPUBLISH', 'page', id, { revision: before.revision }, undefined, tx);
      return readPage(tx, id, 'share');
    });
    return { ok: true, data };
  });

  app.get('/:id/revisions', { preHandler: app.authenticate, schema: { tags: ['后台-页面'], summary: '页面版本历史', security: [{ bearerAuth: [] }] } }, async (request) => {
    const id = parse(idSchema, (request.params as { id: string }).id);
    return { ok: true, data: await db.select().from(pageRevisions).where(eq(pageRevisions.pageId, id)).orderBy(desc(pageRevisions.revision)) };
  });
};

export default routes;
