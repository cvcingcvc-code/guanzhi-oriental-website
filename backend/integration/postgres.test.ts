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

function translation(locale: string, title: string) {
  return { locale, title, blocks: { version: 1, blocks: [{ type: 'lead', order: 10, text: title }] } };
}

test('editing a published bilingual page keeps the live version until the reviewed revision is published', async () => {
  const translations = [translation('zh-CN', '原文'), translation('en', 'Original')];
  const input = { slug: 'test-page', translations };
  const created = await call(editor, 'POST', 'admin/pages', 201, input);
  const page = 'admin/pages/' + created.id;
  const publicPage = 'content/pages/test-page';
  await call('', 'GET', publicPage, 404);
  const live = await call(admin, 'POST', page + '/publish', 200, { revision: created.revision });

  const edits = { slug: input.slug, translations: [translation('zh-CN', '修订稿')] };
  await call(editor, 'PUT', page, 409, edits);
  const draft = await call(editor, 'PUT', page, 200, { ...edits, baseRevision: live.revision });
  assert.equal((await call('', 'GET', publicPage, 200)).title, '原文');
  assert.equal((await call(editor, 'GET', page, 200)).source, 'draft');
  assert.equal(draft.translations.length, 2);
  assert.equal(draft.translations.find((row: { locale: string }) => row.locale === 'en').title, 'Original');
  const renamed = await call(editor, 'PUT', page, 200, { ...edits, slug: 'revised', baseRevision: draft.revision });
  await call(editor, 'PUT', page, 409, { ...edits, baseRevision: draft.revision });
  await call(editor, 'POST', page + '/publish', 403, { revision: renamed.revision });
  await call(admin, 'POST', page + '/publish', 409, { revision: draft.revision });
  await call(admin, 'POST', page + '/publish', 409);
  assert.equal((await call('', 'GET', publicPage, 200)).title, '原文');
  await call('', 'GET', 'content/pages/revised', 404);
  await call(admin, 'POST', page + '/publish', 200, { revision: renamed.revision });
  await call('', 'GET', publicPage, 404);
  assert.equal((await call('', 'GET', 'content/pages/revised', 200)).title, '修订稿');
  assert.equal((await call('', 'GET', 'content/pages/revised?locale=en', 200)).title, 'Original');
  await call(admin, 'POST', page + '/unpublish', 200);
  await call('', 'GET', 'content/pages/revised', 404);
});

test('duplicate languages and missing media cannot be published', async () => {
  const zh = translation('zh-CN', '素材');
  await call(editor, 'POST', 'admin/pages', 422, { slug: 'duplicate', translations: [zh, zh] });
  const hero = {
    type: 'hero', order: 10, eyebrow: 'Intro', headingLines: ['Hello'], description: 'Demo',
    primaryCta: { action: 'inquiry', target: 'contact', label: 'Contact' },
    media: { assetId: randomUUID(), alt: { 'zh-CN': '图片' } },
  };
  const page = await call(editor, 'POST', 'admin/pages', 201, {
    slug: 'media-test', translations: [{ ...zh, blocks: { version: 1, blocks: [hero] } }, translation('en', 'English')],
  });
  await call(admin, 'POST', 'admin/pages/' + page.id + '/publish', 422, { revision: page.revision });
  await call('', 'GET', 'content/pages/media-test', 404);
});

test('a failed audit insert rolls back the accompanying page write', async () => {
  await pool.query("alter table audit_logs add constraint test_audit_failure check(entity_type <> 'page') not valid");
  try {
    await call(admin, 'POST', 'admin/pages', 500, { slug: 'rolled-back', translations: [translation('en', 'Test')] });
    assert.equal((await pool.query("select id from pages where slug = 'rolled-back'")).rowCount, 0);
  } finally {
    await pool.query('alter table audit_logs drop constraint test_audit_failure');
  }
});

test('media deletion respects the current draft but ignores superseded snapshots', async () => {
  const assetId = randomUUID();
  await pool.query(`insert into media_assets(id,storage_key,original_name,mime_type,size_bytes)
    values ($1,'test/example.jpg','example.jpg','image/jpeg',100)`, [assetId]);
  const block = {
    type: 'jiangnan', order: 10, headingLines: ['Jiangnan'], description: 'Demo',
    media: { assetId, alt: { 'zh-CN': '图片' } },
  };
  const page = await call(editor, 'POST', 'admin/pages', 201, {
    slug: 'draft-asset', translations: [{ ...translation('en', 'Photo'), blocks: { version: 1, blocks: [block] } }],
  });
  const [item] = await call(editor, 'GET', 'admin/media', 200);
  assert.deepEqual(item.usage, { referenced: true, deletable: false });
  await call(editor, 'DELETE', 'admin/media/' + assetId, 409);
  await call(editor, 'PUT', 'admin/pages/' + page.id, 200, {
    slug: page.slug, baseRevision: page.revision, translations: [translation('en', 'No photo')],
  });
  await call(editor, 'DELETE', 'admin/media/' + assetId, 200);
  await call(editor, 'DELETE', 'admin/media/' + assetId, 404);
});

test('inquiry history stays attached to the correct record, with rollback on audit failure', async () => {
  const { id } = await call('', 'POST', 'inquiries', 201, {
    name: '测试', organization: '机构', email: 'visitor@example.test', intent: 'other',
    sourceUrl: 'https://example.test/contact?campaign=example#section',
  });
  const path = 'admin/inquiries/' + id;
  await call(editor, 'POST', 'admin/inquiries/' + randomUUID() + '/notes', 404, { body: 'missing' });
  await call(editor, 'POST', path + '/notes', 201, { body: 'First' });
  await call(editor, 'PATCH', path + '/status', 200, { status: 'CONTACTED' });
  await pool.query("alter table audit_logs add constraint fail_write check(entity_type not in ('inquiry', 'setting')) not valid");
  try {
    await call(editor, 'POST', path + '/notes', 500, { body: 'rollback' });
    await call(editor, 'PATCH', path + '/status', 500, { status: 'CLOSED' });
    await call(admin, 'PUT', 'admin/settings/contact.email', 500, { value: 'new@example.test' });
  } finally {
    await pool.query('alter table audit_logs drop constraint fail_write');
  }
  const detail = await call(editor, 'GET', path, 200);
  assert.equal(detail.status, 'CONTACTED');
  assert.equal('ipHash' in detail, false);
  assert.equal(detail.sourceUrl, 'https://example.test/contact');
  assert.deepEqual(detail.notes.map((note: { body: string }) => note.body), ['First']);
  assert.equal((await call(admin, 'GET', 'admin/settings', 200)).length, 0);
});
