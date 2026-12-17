import assert from 'node:assert/strict';
import test from 'node:test';

process.env.NODE_ENV = 'test';
process.env.LOG_LEVEL = 'silent';
process.env.DATABASE_URL = 'postgresql://test:test@localhost:5432/test';
process.env.JWT_SECRET = 'test-jwt-secret-that-is-longer-than-32-chars';
process.env.IP_HASH_SALT = 'test-ip-hash-salt-long-enough';
process.env.CORS_ORIGINS = 'https://allowed.example.test';
process.env.SWAGGER_ENABLED = 'false';
process.env.UPLOAD_DIR = './.codex-tmp/test-uploads';

const { buildApp } = await import('../src/app.js');

test('不在白名单的 Origin 返回 403，生产式配置不注册 Swagger', async () => {
  const app = await buildApp();
  const rejected = await app.inject({ method: 'OPTIONS', url: '/api/v1/health', headers: { origin: 'https://evil.example.test', 'access-control-request-method': 'GET' } });
  assert.equal(rejected.statusCode, 403);
  assert.equal(rejected.json().error.message, '请求来源不在 CORS 白名单中');
  assert.equal((await app.inject('/docs')).statusCode, 404);
  await app.close();
});

test('实际注册的 API 路由统一处理驱动异常，响应不包含查询或参数', async (t) => {
  const { pool } = await import('../src/db/client.js');
  const app = await buildApp();
  t.after(() => app.close());
  let code = 'XX000';
  t.mock.method(pool, 'query', async () => {
    throw Object.assign(new Error('private driver detail'), { code });
  });
  for (const [driverCode, status, category] of [
    ['XX000', 500, 'INTERNAL_ERROR'],
    ['23505', 409, 'CONFLICT'],
    ['ECONNREFUSED', 503, 'SERVICE_UNAVAILABLE'],
  ] as const) {
    code = driverCode;
    const response = await app.inject('/api/v1/health');
    assert.equal(response.statusCode, status);
    assert.doesNotMatch(response.body, /select 1|private driver detail|params:/i);
    assert.equal(response.json().error.code, category);
    assert.equal(response.json().ok, false);
  }
});

test('管理接口的未登录响应不可缓存，校验错误保持 API 格式', async (t) => {
  const app = await buildApp();
  t.after(() => app.close());
  const session = await app.inject('/api/v1/admin/auth/me');
  assert.equal(session.statusCode, 401);
  assert.equal(session.headers['cache-control'], 'no-store');
  const invalid = await app.inject('/api/v1/content/pages/home?locale=invalid');
  assert.equal(invalid.statusCode, 400);
  assert.equal(invalid.json().error.code, 'REQUEST_ERROR');
});

test('会话查询失败不会误报登录过期或泄漏账号数据', async (t) => {
  const { pool } = await import('../src/db/client.js');
  const app = await buildApp();
  t.after(() => app.close());
  t.mock.method(pool, 'query', async () => { throw new Error('private fixture'); });
  const token = app.jwt.sign({
    sub: '00000000-0000-4000-8000-000000000001', name: 'Fixture', role: 'ADMIN', email: 'fixture@example.test', sessionVersion: 0,
  });
  const response = await app.inject({ url: '/api/v1/admin/auth/me', headers: { authorization: 'Bearer ' + token } });
  assert.equal(response.statusCode, 500);
  assert.equal(response.json().error.code, 'INTERNAL_ERROR');
  assert.doesNotMatch(response.body, /private fixture|select|users/i);
});
