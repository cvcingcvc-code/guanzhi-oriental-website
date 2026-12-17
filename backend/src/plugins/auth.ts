import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import fp from 'fastify-plugin';
import { eq } from 'drizzle-orm';
import { db } from '../db/client.js';
import { users } from '../db/schema.js';

export type CurrentAuthUser = {
  id: string;
  email: string;
  displayName: string;
  role: 'ADMIN' | 'EDITOR';
  active: boolean;
  sessionVersion: number;
};

export type CurrentUserLoader = (id: string) => Promise<CurrentAuthUser | undefined>;

async function loadCurrentUser(id: string) {
  const [user] = await db.select({
    id: users.id,
    email: users.email,
    displayName: users.displayName,
    role: users.role,
    active: users.active,
    sessionVersion: users.sessionVersion,
  }).from(users).where(eq(users.id, id)).limit(1);
  return user;
}

export function createAuthPlugin(findCurrentUser: CurrentUserLoader = loadCurrentUser) {
  const plugin: FastifyPluginAsync = async (app) => {
    async function verifyCurrentUser(request: FastifyRequest) {
      let claims: { sub: string; sessionVersion: number };
      try {
        claims = await request.jwtVerify<typeof claims>();
      } catch {
        return false;
      }
      if (!Number.isSafeInteger(claims.sessionVersion)) return false;
      // Let database failures reach the API handler. They are not login failures.
      const user = await findCurrentUser(claims.sub);
      if (!user?.active || claims.sessionVersion !== user.sessionVersion) return false;
      request.user = { sub: user.id, email: user.email, role: user.role, name: user.displayName };
      return true;
    }

    const unauthorized = { ok: false, error: { code: 'UNAUTHORIZED', message: '请先登录' } };
    app.decorate('authenticate', async function authenticate(request, reply) {
      if (!await verifyCurrentUser(request)) return reply.code(401).send(unauthorized);
    });

    app.decorate('requireAdmin', async function requireAdmin(request, reply) {
      if (!await verifyCurrentUser(request)) return reply.code(401).send(unauthorized);
      if (request.user.role !== 'ADMIN') {
        return reply.code(403).send({ ok: false, error: { code: 'FORBIDDEN', message: '需要管理员权限' } });
      }
    });
  };

  return fp(plugin, { name: 'auth' });
}

export default createAuthPlugin();
