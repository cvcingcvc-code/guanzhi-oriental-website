import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { hash } from 'bcryptjs';
import { and, count, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/client.js';
import { users } from '../db/schema.js';
import { audit } from '../lib/audit.js';
import { HttpError, parse } from '../lib/http.js';

const idSchema = z.uuid();

const createUserSchema = z.object({
  email: z.email().max(254),
  password: z.string().min(12).max(200),
  displayName: z.string().trim().min(2).max(80),
  role: z.enum(['ADMIN', 'EDITOR']).default('EDITOR'),
}).strict();

const updateUserSchema = z.object({
  displayName: z.string().trim().min(2).max(80).optional(),
  role: z.enum(['ADMIN', 'EDITOR']).optional(),
  active: z.boolean().optional(),
  password: z.string().min(12).max(200).optional(),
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

export interface AdminUsersRepository {
  list(): Promise<AdminUserSummary[]>;
  findById(id: string): Promise<AdminUserSummary | undefined>;
  countActiveAdmins(): Promise<number>;
  create(input: { email: string; passwordHash: string; displayName: string; role: 'ADMIN' | 'EDITOR' }): Promise<AdminUserSummary>;
  update(id: string, patch: { displayName?: string; role?: 'ADMIN' | 'EDITOR'; active?: boolean; passwordHash?: string }): Promise<AdminUserSummary>;
  recordAudit(request: FastifyRequest, action: string, entityId: string, before: unknown, after: unknown): Promise<void>;
}

const defaultUsersRepository: AdminUsersRepository = {
  async list() {
    return db.select({
      id: users.id,
      email: users.email,
      displayName: users.displayName,
      role: users.role,
      active: users.active,
      lastLoginAt: users.lastLoginAt,
      createdAt: users.createdAt,
    }).from(users).orderBy(desc(users.createdAt));
  },
  async findById(id) {
    const [row] = await db.select({
      id: users.id,
      email: users.email,
      displayName: users.displayName,
      role: users.role,
      active: users.active,
      lastLoginAt: users.lastLoginAt,
      createdAt: users.createdAt,
    }).from(users).where(eq(users.id, id)).limit(1);
    return row;
  },
  async countActiveAdmins() {
    const [row] = await db
      .select({ value: count() })
      .from(users)
      .where(and(eq(users.role, 'ADMIN'), eq(users.active, true)));
    return row?.value ?? 0;
  },
  async create(input) {
    const [created] = await db.insert(users).values(input).returning({
      id: users.id,
      email: users.email,
      displayName: users.displayName,
      role: users.role,
      active: users.active,
    });
    if (!created) throw new Error('Failed to create user');
    return created;
  },
  async update(id, patch) {
    const [updated] = await db.update(users).set(patch).where(eq(users.id, id)).returning({
      id: users.id,
      email: users.email,
      displayName: users.displayName,
      role: users.role,
      active: users.active,
    });
    if (!updated) throw new Error('Failed to update user');
    return updated;
  },
  async recordAudit(request, action, entityId, before, after) {
    await audit(request, action, 'user', entityId, before, after);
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
      const created = await repository.create({
        email: input.email.toLowerCase(),
        passwordHash: await hash(input.password, 12),
        displayName: input.displayName,
        role: input.role,
      });
      await repository.recordAudit(request, 'CREATE', created.id, undefined, created);
      return reply.code(201).send({ ok: true, data: created });
    });

    app.patch('/:id', {
      schema: { tags: ['后台-账号'], summary: '更新后台账号状态、角色或重置密码', security: [{ bearerAuth: [] }] },
    }, async (request) => {
      const id = parse(idSchema, (request.params as { id: string }).id);
      const input = parse(updateUserSchema, request.body);
      const existing = await repository.findById(id);
      if (!existing) throw new HttpError(404, '账号不存在');

      const nextRole = input.role ?? existing.role;
      const nextActive = input.active ?? existing.active;
      const losesActiveAdmin = existing.role === 'ADMIN' && existing.active && (nextRole !== 'ADMIN' || !nextActive);
      if (losesActiveAdmin && (await repository.countActiveAdmins()) <= 1) {
        throw new HttpError(409, '系统至少需要保留一名启用状态的管理员账号');
      }

      const passwordHash = input.password ? await hash(input.password, 12) : undefined;
      const updated = await repository.update(id, {
        ...(input.displayName !== undefined ? { displayName: input.displayName } : {}),
        ...(input.role !== undefined ? { role: input.role } : {}),
        ...(input.active !== undefined ? { active: input.active } : {}),
        ...(passwordHash !== undefined ? { passwordHash } : {}),
      });
      await repository.recordAudit(
        request,
        'UPDATE',
        id,
        { displayName: existing.displayName, role: existing.role, active: existing.active },
        { displayName: updated.displayName, role: updated.role, active: updated.active, passwordReset: Boolean(input.password) },
      );
      return { ok: true, data: updated };
    });
  };
}

export default createAdminUsersRoutes();
