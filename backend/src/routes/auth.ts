import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { compare, hash } from 'bcryptjs';
import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/client.js';
import { users } from '../db/schema.js';
import { config } from '../config.js';
import { newPasswordSchema } from '../lib/password.js';
import { audit } from '../lib/audit.js';
import { HttpError, parse } from '../lib/http.js';

const loginSchema = z.object({
  email: z.email().max(254),
  password: z.string().min(8).max(200),
});

const passwordChangeSchema = z.object({
  currentPassword: z.string().min(8).max(200),
  newPassword: newPasswordSchema,
}).strict().refine((data) => data.currentPassword !== data.newPassword, {
  path: ['newPassword'],
  message: '新密码不能与当前密码相同',
});

export type AuthUserRecord = {
  id: string;
  email: string;
  passwordHash: string;
  sessionVersion: number;
  displayName: string;
  role: 'ADMIN' | 'EDITOR';
  active: boolean;
};

export interface AuthRepository {
  findByEmail(email: string): Promise<AuthUserRecord | undefined>;
  findById(id: string): Promise<AuthUserRecord | undefined>;
  touchLastLogin(id: string): Promise<void>;
  changePassword(request: FastifyRequest, user: AuthUserRecord, passwordHash: string): Promise<void>;
}

const defaultAuthRepository: AuthRepository = {
  async findByEmail(email) {
    const [user] = await db.select().from(users).where(sql`lower(${users.email}) = lower(${email})`).limit(1);
    return user;
  },
  async findById(id) {
    const [user] = await db.select().from(users).where(eq(users.id, id)).limit(1);
    return user;
  },
  async touchLastLogin(id) {
    await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, id));
  },
  async changePassword(request, user, passwordHash) {
    await db.transaction(async (tx) => {
      const [updated] = await tx.update(users).set({
        passwordHash,
        sessionVersion: sql`${users.sessionVersion} + 1`,
      }).where(and(
        eq(users.id, user.id), eq(users.active, true), eq(users.sessionVersion, user.sessionVersion),
      )).returning({ id: users.id });
      if (!updated) throw new HttpError(409, '账号状态已变化，请重新登录');
      await audit(request, 'PASSWORD_CHANGE', 'user', user.id, undefined, undefined, tx);
    });
  },
};

export function createAuthRoutes(repository: AuthRepository = defaultAuthRepository): FastifyPluginAsync {
  return async (app) => {
    app.post('/login', {
      config: { rateLimit: { max: 10, timeWindow: '15 minutes' } },
      schema: {
        tags: ['认证'],
        summary: '管理员登录',
        body: {
          type: 'object',
          required: ['email', 'password'],
          properties: { email: { type: 'string', format: 'email' }, password: { type: 'string', minLength: 8 } },
        },
      },
    }, async (request, reply) => {
      const input = parse(loginSchema, request.body);
      const user = await repository.findByEmail(input.email);
      if (!user || !user.active || !(await compare(input.password, user.passwordHash))) {
        return reply.code(401).send({ ok: false, error: { code: 'INVALID_CREDENTIALS', message: '邮箱或密码错误' } });
      }
      await repository.touchLastLogin(user.id);
      const token = app.jwt.sign(
        { sub: user.id, email: user.email, role: user.role, name: user.displayName, sessionVersion: user.sessionVersion },
        { expiresIn: config.JWT_EXPIRES_IN },
      );
      return {
        ok: true,
        data: {
          token,
          expiresIn: config.JWT_EXPIRES_IN,
          user: { id: user.id, email: user.email, displayName: user.displayName, role: user.role },
        },
      };
    });

    app.get('/me', {
      preHandler: app.authenticate,
      schema: { tags: ['认证'], summary: '当前登录账号', security: [{ bearerAuth: [] }] },
    }, async (request) => ({ ok: true, data: request.user }));

    app.patch('/password', {
      preHandler: app.authenticate,
      config: { rateLimit: { max: 10, timeWindow: '15 minutes' } },
      schema: {
        tags: ['认证'],
        summary: '修改当前登录账号密码',
        security: [{ bearerAuth: [] }],
        body: {
          type: 'object',
          required: ['currentPassword', 'newPassword'],
          properties: {
            currentPassword: { type: 'string', minLength: 8 },
            newPassword: { type: 'string', minLength: 12 },
          },
        },
      },
    }, async (request, reply) => {
      const input = parse(passwordChangeSchema, request.body);
      const user = await repository.findById(request.user.sub);
      if (!user || !user.active) {
        return reply.code(401).send({ ok: false, error: { code: 'UNAUTHORIZED', message: '请先登录' } });
      }
      if (!(await compare(input.currentPassword, user.passwordHash))) {
        throw new HttpError(401, '当前密码不正确');
      }
      const nextHash = await hash(input.newPassword, 12);
      await repository.changePassword(request, user, nextHash);
      return { ok: true, data: { updated: true } };
    });
  };
}

export default createAuthRoutes();
