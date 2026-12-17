import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { hash } from 'bcryptjs';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';

// Always use an isolated cluster. Never reset, migrate or seed a caller's DATABASE_URL.
const secret = () => randomBytes(24).toString('hex');
const databasePassword = secret();
const docker = (...args: string[]) => execFileSync('docker', args, {
  encoding: 'utf8', env: { ...process.env, POSTGRES_PASSWORD: databasePassword },
}).trim();
let container: string;
let app: FastifyInstance;
let pool: Pool;
const password = secret();
const adminId = randomUUID();
const editorId = randomUUID();
let admin: string;
let editor: string;

before(async () => {
  container = docker('run', '--detach', '--rm', '--env', 'POSTGRES_PASSWORD', '--publish', '127.0.0.1::5432',
    '--tmpfs', '/var/lib/postgresql/data', 'postgres:17-alpine');
  const port = docker('port', container, '5432/tcp').split(':').at(-1);
  docker('exec', container, 'sh', '-ec',
    'for i in $(seq 1 60); do pg_isready -q -h 127.0.0.1 -U postgres && exit 0; sleep 0.25; done; exit 1');
  Object.assign(process.env, {
    DATABASE_URL: `postgresql://postgres:${databasePassword}@127.0.0.1:${port}/postgres`,
    NODE_ENV: 'test', LOG_LEVEL: 'silent', SWAGGER_ENABLED: 'false', UPLOAD_DIR: './.codex-tmp/postgres-tests',
    JWT_SECRET: secret(), IP_HASH_SALT: secret(), RESEND_API_KEY: '',
  });
  const client = await import('../src/db/client.js');
  pool = client.pool;
  await migrate(client.db, { migrationsFolder: './drizzle' });
  await pool.query(`insert into users(id,email,display_name,password_hash,role) values
    ($1,'admin@example.test','Admin',$3,'ADMIN'), ($2,'editor@example.test','Editor',$3,'EDITOR')`,
  [adminId, editorId, await hash(password, 4)]);
  app = await (await import('../src/app.js')).buildApp();
  admin = await login('admin@example.test', password);
  editor = await login('editor@example.test', password);
});

after(async () => {
  try {
    await app?.close();
    await pool?.end();
  } finally {
    if (container) docker('stop', '--time', '2', container);
  }
});

async function call(token: string, method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE', path: string, status: number, payload?: object) {
  const result = await app.inject({
    method, url: '/api/v1/' + path, payload,
    headers: token ? { authorization: 'Bearer ' + token } : {},
  });
  assert.equal(result.statusCode, status, `${method} ${path} returned ${result.statusCode}, expected ${status}`);
  return result.json().data;
}

async function login(email: string, password: string) {
  const data = await call('', 'POST', 'admin/auth/login', 200, { email, password });
  assert.equal(typeof data.token, 'string');
  return data.token;
}

test('password change, admin reset, and disable/re-enable revoke previously signed sessions', async () => {
  const email = 'account@example.test';
  const user = await call(admin, 'POST', 'admin/users', 201, { email, password, displayName: 'Account' });
  assert.equal('passwordHash' in user, false);
  await call(admin, 'POST', 'admin/users', 409, { email, password, displayName: 'Duplicate' });
  const original = await login(email, password);
  const newPassword = secret();
  await call(original, 'PATCH', 'admin/auth/password', 200, { currentPassword: password, newPassword });
  await call(original, 'GET', 'admin/auth/me', 401);
  const changed = await login(email, newPassword);
  await call(admin, 'PATCH', 'admin/users/' + user.id, 200, { password });
  await call(changed, 'GET', 'admin/auth/me', 401);
  const reset = await login(email, password);
  await call(admin, 'PATCH', 'admin/users/' + user.id, 200, { active: false });
  await call(admin, 'PATCH', 'admin/users/' + user.id, 200, { active: true });
  await call(reset, 'GET', 'admin/auth/me', 401);
  const logs = await pool.query('select action, before, after from audit_logs where entity_id = $1', [user.id]);
  assert.equal(logs.rowCount, 5);
  assert.doesNotMatch(JSON.stringify(logs.rows), /passwordHash|password_hash/);
});

test('concurrent administrator deactivation always leaves one active administrator', async () => {
  const other = await call(admin, 'POST', 'admin/users', 201, {
    email: 'second@example.test', password, displayName: 'Second', role: 'ADMIN',
  });
  const second = await login(other.email, password);
  const deactivate = (id: string, token: string) => app.inject({
    method: 'PATCH', url: '/api/v1/admin/users/' + id, payload: { active: false },
    headers: { authorization: 'Bearer ' + token },
  });
  const results = await Promise.all([deactivate(adminId, admin), deactivate(other.id, second)]);
  assert.deepEqual(results.map((r) => r.statusCode).sort(), [200, 409]);
  const remaining = await pool.query("select id from users where role = 'ADMIN' and active");
  assert.equal(remaining.rowCount, 1);
  if (remaining.rows[0].id !== adminId) {
    await call(second, 'PATCH', 'admin/users/' + adminId, 200, { active: true });
    admin = await login('admin@example.test', password);
  }
});
