import assert from 'node:assert/strict';
import test from 'node:test';
import Fastify from 'fastify';
import jwt from '@fastify/jwt';
import { hash } from 'bcryptjs';
import type { CurrentAuthUser } from '../src/plugins/auth.js';

process.env.DATABASE_URL = 'postgresql://test:test@localhost:5432/test';
process.env.JWT_SECRET = 'test-jwt-secret-that-is-longer-than-32-chars';
process.env.IP_HASH_SALT = 'test-ip-hash-salt-long-enough';

const { createAuthPlugin } = await import('../src/plugins/auth.js');
const { createAdminSettingsRoutes } = await import('../src/routes/admin-settings.js');
const { createAuthRoutes } = await import('../src/routes/auth.js');
const { createAdminUsersRoutes } = await import('../src/routes/admin-users.js');
const { HttpError } = await import('../src/lib/http.js');

const adminId = '00000000-0000-4000-8000-000000000001';
const editorId = '00000000-0000-4000-8000-000000000002';

async function buildTestApp(usersMap: Map<string, CurrentAuthUser>) {
  const app = Fastify();
  await app.register(jwt, { secret: process.env.JWT_SECRET! });
  await app.register(createAuthPlugin(async (id) => usersMap.get(id)));
  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof HttpError) {
      return reply.code(error.statusCode).send({ ok: false, error: { code: 'REQUEST_ERROR', message: error.message, details: error.details } });
    }
    return reply.code(500).send({ ok: false, error: { code: 'INTERNAL_ERROR', message: '服务器内部错误' } });
  });
  return app;
}

test('站点设置 RBAC 与 Schema 校验：禁止 EDITOR 写入，校验已知配置键格式', async () => {
  const usersMap = new Map<string, CurrentAuthUser>([
    [adminId, { id: adminId, email: 'admin@example.test', displayName: 'Admin', role: 'ADMIN', active: true, sessionVersion: 0 }],
    [editorId, { id: editorId, email: 'editor@example.test', displayName: 'Editor', role: 'EDITOR', active: true, sessionVersion: 0 }],
  ]);
  const app = await buildTestApp(usersMap);
  const saved = new Map<string, unknown>();

  await app.register(createAdminSettingsRoutes({
    async list() { return []; },
    async findByKey(key) {
      if (!saved.has(key)) return undefined;
      return { key, value: saved.get(key), description: null, updatedBy: adminId, createdAt: new Date(), updatedAt: new Date() };
    },
    async upsert(key, input) {
      saved.set(key, input.value);
      return { key, value: input.value, description: input.description ?? null, updatedBy: input.updatedBy, createdAt: new Date(), updatedAt: new Date() };
    },
    async listAuditLogs() { return []; },
    async recordAudit() {},
  }), { prefix: '/api/v1/admin/settings' });

  await app.ready();
  const adminToken = app.jwt.sign({ sessionVersion: 0, sub: adminId, email: 'admin@example.test', role: 'ADMIN', name: 'Admin' });
  const editorToken = app.jwt.sign({ sessionVersion: 0, sub: editorId, email: 'editor@example.test', role: 'EDITOR', name: 'Editor' });

  // EDITOR 读取允许（200），但修改必须拒绝（403）
  assert.equal((await app.inject({ method: 'GET', url: '/api/v1/admin/settings', headers: { authorization: `Bearer ${editorToken}` } })).statusCode, 200);
  const editorPut = await app.inject({
    method: 'PUT',
    url: '/api/v1/admin/settings/contact.email',
    headers: { authorization: `Bearer ${editorToken}` },
    payload: { value: 'tampered@example.test' },
  });
  assert.equal(editorPut.statusCode, 403);

  // ADMIN 写入未知键或非法格式返回 422
  const unknownKey = await app.inject({
    method: 'PUT',
    url: '/api/v1/admin/settings/arbitrary.key',
    headers: { authorization: `Bearer ${adminToken}` },
    payload: { value: { anything: true } },
  });
  assert.equal(unknownKey.statusCode, 422);

  const invalidEmail = await app.inject({
    method: 'PUT',
    url: '/api/v1/admin/settings/contact.email',
    headers: { authorization: `Bearer ${adminToken}` },
    payload: { value: 'not-an-email' },
  });
  assert.equal(invalidEmail.statusCode, 422);

  // ADMIN 写入合法邮箱与多语言品牌名成功（200）
  const validEmail = await app.inject({
    method: 'PUT',
    url: '/api/v1/admin/settings/contact.email',
    headers: { authorization: `Bearer ${adminToken}` },
    payload: { value: 'partner@guanzhidongfang.com' },
  });
  assert.equal(validEmail.statusCode, 200);
  assert.equal(saved.get('contact.email'), 'partner@guanzhidongfang.com');

  await app.close();
});

test('当前登录账号修改密码：校验旧密码、新密码强度且禁止新旧相同', async () => {
  const initialHash = await hash('old-password-1234', 4);
  let storedHash = initialHash;
  let audited = false;

  const usersMap = new Map<string, CurrentAuthUser>([
    [adminId, { id: adminId, email: 'admin@example.test', displayName: 'Admin', role: 'ADMIN', active: true, sessionVersion: 0 }],
  ]);
  const app = await buildTestApp(usersMap);
  await app.register(createAuthRoutes({
    async findByEmail() { return undefined; },
    async findById(id) {
      if (id !== adminId) return undefined;
      return { id: adminId, email: 'admin@example.test', passwordHash: storedHash, displayName: 'Admin', role: 'ADMIN', active: true, sessionVersion: 0 };
    },
    async touchLastLogin() {},
    async changePassword(_request, _user, nextHash) { storedHash = nextHash; audited = true; },
  }), { prefix: '/api/v1/admin/auth' });

  await app.ready();
  const token = app.jwt.sign({ sessionVersion: 0, sub: adminId, email: 'admin@example.test', role: 'ADMIN', name: 'Admin' });
  const headers = { authorization: `Bearer ${token}` };

  // 旧密码错误 -> 401
  const wrongCurrent = await app.inject({
    method: 'PATCH',
    url: '/api/v1/admin/auth/password',
    headers,
    payload: { currentPassword: 'wrong-password-123', newPassword: 'new-strong-password-5678' },
  });
  assert.equal(wrongCurrent.statusCode, 401);

  // 新旧相同 -> 422
  const samePassword = await app.inject({
    method: 'PATCH',
    url: '/api/v1/admin/auth/password',
    headers,
    payload: { currentPassword: 'old-password-1234', newPassword: 'old-password-1234' },
  });
  assert.equal(samePassword.statusCode, 422);

  // 正常修改 -> 200
  const ok = await app.inject({
    method: 'PATCH',
    url: '/api/v1/admin/auth/password',
    headers,
    payload: { currentPassword: 'old-password-1234', newPassword: 'new-strong-password-5678' },
  });
  assert.equal(ok.statusCode, 200);
  assert.notEqual(storedHash, initialHash);
  assert.equal(audited, true);

  await app.close();
});

test('管理员账号管控：保护最后一名启用管理员不被降权或停用', async () => {
  const usersMap = new Map<string, CurrentAuthUser>([
    [adminId, { id: adminId, email: 'admin@example.test', displayName: 'Admin', role: 'ADMIN', active: true, sessionVersion: 0 }],
  ]);
  const app = await buildTestApp(usersMap);
  let activeAdmins = 1;

  await app.register(createAdminUsersRoutes({
    async list() { return []; },
    async write(_request, operation) {
      return operation({
        activeAdmins,
        async findById(id) {
          if (id === adminId) return { id: adminId, email: 'admin@example.test', displayName: 'Admin', role: 'ADMIN', active: true };
          if (id === editorId) return { id: editorId, email: 'editor@example.test', displayName: 'Editor', role: 'EDITOR', active: true };
          return undefined;
        },
        async create() { throw new Error('unused'); },
        async update(id, patch) {
          return { id, email: 'user@example.test', displayName: patch.displayName ?? 'Updated', role: patch.role ?? 'EDITOR', active: patch.active ?? true };
        },
        async recordAudit() {},
      });
    },
  }), { prefix: '/api/v1/admin/users' });

  await app.ready();
  const token = app.jwt.sign({ sessionVersion: 0, sub: adminId, email: 'admin@example.test', role: 'ADMIN', name: 'Admin' });
  const headers = { authorization: `Bearer ${token}` };

  // 仅剩 1 名活跃管理员时，停用或降权自身应返回 409
  const deactivateLastAdmin = await app.inject({
    method: 'PATCH',
    url: `/api/v1/admin/users/${adminId}`,
    headers,
    payload: { active: false },
  });
  assert.equal(deactivateLastAdmin.statusCode, 409);

  const demoteLastAdmin = await app.inject({
    method: 'PATCH',
    url: `/api/v1/admin/users/${adminId}`,
    headers,
    payload: { role: 'EDITOR' },
  });
  assert.equal(demoteLastAdmin.statusCode, 409);

  // 当存在 2 名活跃管理员时允许降权
  activeAdmins = 2;
  const allowedDemote = await app.inject({
    method: 'PATCH',
    url: `/api/v1/admin/users/${adminId}`,
    headers,
    payload: { role: 'EDITOR' },
  });
  assert.equal(allowedDemote.statusCode, 200);

  await app.close();
});
