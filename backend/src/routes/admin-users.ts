import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { hash } from 'bcryptjs';
import { and, desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/client.js';
import { users } from '../db/schema.js';
import { newPasswordSchema } from '../lib/password.js';
import { audit } from '../lib/audit.js';
import { HttpError, parse } from '../lib/http.js';

const idSchema = z.uuid();

const createUserSchema = z.object({
  email: z.email().max(254),
  password: newPasswordSchema,
  displayName: z.string().trim().min(2).max(80),
  role: z.enum(['ADMIN', 'EDITOR']).default('EDITOR'),
}).strict();

const updateUserSchema = z.object({
  displayName: z.string().trim().min(2).max(80).optional(),
  role: z.enum(['ADMIN', 'EDITOR']).optional(),
  active: z.boolean().optional(),
  password: newPasswordSchema.optional(),
}).strict().refine((value) => Object.values(value).some((item) => item !== undefined), {
  message: '至少需要提供一个待修改字段',
});

export type AdminUserSummary = {
  id: string;
  email: string;
  displayName: string;
  role: 'ADMIN' | 'EDITOR';
  active: boolean;
  lastLoginAt?: Date | null;
  createdAt?: Date;
};

interface AccountWrite {
  activeAdmins: number;
  findById(id: string): Promise<AdminUserSummary | undefined>;
  create(input: { email: string; passwordHash: string; displayName: string; role: 'ADMIN' | 'EDITOR' }): Promise<AdminUserSummary>;
  update(id: string, patch: { displayName?: string; role?: 'ADMIN' | 'EDITOR'; active?: boolean; passwordHash?: string }): Promise<AdminUserSummary>;
  recordAudit(action: string, entityId: string, before: unknown, after: unknown): Promise<void>;
}

export interface AdminUsersRepository {
  list(): Promise<AdminUserSummary[]>;
  write<T>(request: FastifyRequest, operation: (accounts: AccountWrite) => Promise<T>): Promise<T>;
}

const summary = {
  id: users.id, email: users.email, displayName: users.displayName, role: users.role, active: users.active,
};

const defaultUsersRepository: AdminUsersRepository = {
  async list() {
    return db.select({ ...summary, lastLoginAt: users.lastLoginAt, createdAt: users.createdAt })
      .from(users).orderBy(desc(users.createdAt));
  },
  async write(request, operation) {
    return db.transaction(async (tx) => {
      // Serialize concurrent demotions in a consistent lock order, then re-check the actor.
      const admins = await tx.select({ id: users.id }).from(users)
        .where(and(eq(users.role, 'ADMIN'), eq(users.active, true)))
        .orderBy(users.id).for('update');
      if (!admins.some(({ id }) => id === request.user.sub)) throw new HttpError(403, '需要管理员权限');
      return operation({
        activeAdmins: admins.length,
        async findById(id) {
          const [row] = await tx.select(summary).from(users).where(eq(users.id, id)).for('update');
          return row;
        },
        async create(input) {
          const [created] = await tx.insert(users).values(input).returning(summary);
          if (!created) throw new Error('Failed to create user');
          return created;
        },
        async update(id, patch) {
          const revoke = patch.passwordHash !== undefined || patch.active === false;
          const [updated] = await tx.update(users).set({
            ...patch,
            ...(revoke ? { sessionVersion: sql`${users.sessionVersion} + 1` } : {}),
          }).where(eq(users.id, id)).returning(summary);
          if (!updated) throw new Error('Failed to update user');
          return updated;
        },
        async recordAudit(action, entityId, before, after) {
          await audit(request, action, 'user', entityId, before, after, tx);
        },
      });
    });
  },
};

export function createAdminUsersRoutes(repository: AdminUsersRepository = defaultUsersRepository): FastifyPluginAsync {
  return async (app) => {
    app.addHook('preHandler', app.requireAdmin);

    app.get('/', {
      schema: { tags: ['后台-账号'], summary: '管理员账号列表', security: [{ bearerAuth: [] }] },
    }, async () => ({ ok: true, data: await repository.list() }));

    app.post('/', {
      schema: { tags: ['后台-账号'], summary: '创建后台账号', security: [{ bearerAuth: [] }] },
    }, async (request, reply) => {
      const input = parse(createUserSchema, request.body);
      const passwordHash = await hash(input.password, 12);
      const created = await repository.write(request, async (accounts) => {
        const account = await accounts.create({
          email: input.email.toLowerCase(), passwordHash, displayName: input.displayName, role: input.role,
        });
        await accounts.recordAudit('CREATE', account.id, undefined, account);
        return account;
      });
      return reply.code(201).send({ ok: true, data: created });
    });

    app.patch('/:id', {
      schema: { tags: ['后台-账号'], summary: '更新后台账号状态、角色或重置密码', security: [{ bearerAuth: [] }] },
    }, async (request) => {
      const id = parse(idSchema, (request.params as { id: string }).id);
      const input = parse(updateUserSchema, request.body);
      const { password, ...patch } = input;
      const passwordHash = password ? await hash(password, 12) : undefined;
      const updated = await repository.write(request, async (accounts) => {
        const existing = await accounts.findById(id);
        if (!existing) throw new HttpError(404, '账号不存在');

        const losesActiveAdmin = existing.role === 'ADMIN' && existing.active &&
          (patch.role === 'EDITOR' || patch.active === false);
        if (losesActiveAdmin && accounts.activeAdmins <= 1) {
          throw new HttpError(409, '系统至少需要保留一名启用状态的管理员账号');
        }

        const account = await accounts.update(id, { ...patch, passwordHash });
        await accounts.recordAudit(
          'UPDATE', id,
          { displayName: existing.displayName, role: existing.role, active: existing.active },
          { displayName: account.displayName, role: account.role, active: account.active, passwordReset: Boolean(password) },
        );
        return account;
      });
      return { ok: true, data: updated };
    });
  };
}

export default createAdminUsersRoutes();
