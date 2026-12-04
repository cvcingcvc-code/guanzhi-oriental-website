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
  findByKey(key: SettingKey): Promise<SiteSettingRow | undefined>;
  upsert(key: SettingKey, input: { value: unknown; description?: string; updatedBy: string }): Promise<SiteSettingRow>;
  listAuditLogs(): Promise<AuditLogRow[]>;
  recordAudit(request: FastifyRequest, action: string, key: string, before: unknown, after: unknown): Promise<void>;
}

const defaultRepository: AdminSettingsRepository = {
  async list() {
    return db.select().from(siteSettings);
  },
  async findByKey(key) {
    const [row] = await db.select().from(siteSettings).where(eq(siteSettings.key, key)).limit(1);
    return row;
  },
  async upsert(key, input) {
    const [after] = await db
      .insert(siteSettings)
      .values({ key, ...input })
      .onConflictDoUpdate({ target: siteSettings.key, set: input })
      .returning();
    if (!after) throw new Error('Failed to save site setting');
    return after;
  },
  async listAuditLogs() {
    return db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(500);
  },
  async recordAudit(request, action, key, before, after) {
    await audit(request, action, 'setting', key, before, after);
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
      const before = await repository.findByKey(key);
      const after = await repository.upsert(key, {
        value: validatedValue,
        description: envelope.description,
        updatedBy: request.user.sub,
      });
      await repository.recordAudit(request, before ? 'UPDATE' : 'CREATE', key, before, after);
      return { ok: true, data: after };
    });

    app.get('/audit-logs', {
      preHandler: app.requireAdmin,
      schema: { tags: ['后台-设置'], summary: '操作日志', security: [{ bearerAuth: [] }] },
    }, async () => ({ ok: true, data: await repository.listAuditLogs() }));
  };
}

export default createAdminSettingsRoutes();
