import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/client.js';
import { auditLogs, siteSettings } from '../db/schema.js';
import { localeSchema, localizedTextSchema } from '../content/contract.js';
import { audit } from '../lib/audit.js';
import { HttpError, parse } from '../lib/http.js';

const settingValueSchemas = {
  'brand.name': localizedTextSchema,
  'company.legalName': localizedTextSchema,
  'company.location': localizedTextSchema,
  'flagship.name': localizedTextSchema,
  'contact.email': z.email().max(254),
  'site.locales': z.array(localeSchema).min(1).max(2),
} as const;

export type SettingKey = keyof typeof settingValueSchemas;

const keySchema = z.enum([
  'brand.name',
  'company.legalName',
  'company.location',
  'flagship.name',
  'contact.email',
  'site.locales',
]);

const settingEnvelopeSchema = z.object({
  value: z.unknown(),
  description: z.string().trim().max(300).optional(),
}).strict();

export type SiteSettingRow = typeof siteSettings.$inferSelect;
export type AuditLogRow = typeof auditLogs.$inferSelect;

export interface AdminSettingsRepository {
  list(): Promise<SiteSettingRow[]>;
  upsert(request: FastifyRequest, key: SettingKey, input: { value: unknown; description?: string; updatedBy: string }): Promise<SiteSettingRow>;
  listAuditLogs(): Promise<AuditLogRow[]>;
}

const defaultRepository: AdminSettingsRepository = {
  async list() {
    return db.select().from(siteSettings);
  },
  async upsert(request, key, input) {
    return db.transaction(async (tx) => {
      const [created] = await tx.insert(siteSettings).values({ key, ...input }).onConflictDoNothing().returning();
      if (created) {
        await audit(request, 'CREATE', 'setting', key, undefined, created, tx);
        return created;
      }
      const [before] = await tx.select().from(siteSettings).where(eq(siteSettings.key, key)).for('update');
      const [after] = await tx.update(siteSettings).set(input).where(eq(siteSettings.key, key)).returning();
      if (!after) throw new Error('Failed to save site setting');
      await audit(request, 'UPDATE', 'setting', key, before, after, tx);
      return after;
    });
  },
  async listAuditLogs() {
    return db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(500);
  },
};

export function createAdminSettingsRoutes(repository: AdminSettingsRepository = defaultRepository): FastifyPluginAsync {
  return async (app) => {
    app.get('/', {
      preHandler: app.authenticate,
      schema: { tags: ['后台-设置'], summary: '全部站点设置', security: [{ bearerAuth: [] }] },
    }, async () => ({ ok: true, data: await repository.list() }));

    app.put('/:key', {
      preHandler: app.requireAdmin,
      schema: { tags: ['后台-设置'], summary: '写入站点设置（仅管理员）', security: [{ bearerAuth: [] }] },
    }, async (request) => {
      const rawKey = (request.params as { key: string }).key;
      const keyResult = keySchema.safeParse(rawKey);
      if (!keyResult.success) {
        throw new HttpError(422, '不支持的站点设置项', keyResult.error.issues);
      }
      const key = keyResult.data;
      const envelope = parse(settingEnvelopeSchema, request.body);
      const validatedValue = parse<unknown>(settingValueSchemas[key] as z.ZodType<unknown>, envelope.value);
      const after = await repository.upsert(request, key, {
        value: validatedValue,
        description: envelope.description,
        updatedBy: request.user.sub,
      });
      return { ok: true, data: after };
    });

    app.get('/audit-logs', {
      preHandler: app.requireAdmin,
      schema: { tags: ['后台-设置'], summary: '操作日志', security: [{ bearerAuth: [] }] },
    }, async () => ({ ok: true, data: await repository.listAuditLogs() }));
  };
}

export default createAdminSettingsRoutes();
