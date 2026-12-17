import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readdir, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';

test('backup publishes only private, complete dumps and retains earlier copies on failure', {
  skip: process.platform === 'win32',
}, async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'guanzhi-backup-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const script = join(dir, 'deploy', 'backup-db.sh');
  const backups = join(dir, 'backups');
  await mkdir(join(dir, 'deploy'));
  await mkdir(backups);
  await copyFile('deploy/backup-db.sh', script);
  await writeFile(join(dir, '.env'), 'POSTGRES_USER=test\nPOSTGRES_DB=test\n');
  await writeFile(join(dir, 'docker'), '#!/bin/sh\necho "SELECT 1;"\nexit "$DUMP_STATUS"\n', { mode: 0o700 });
  const run = (status) => spawnSync('bash', [script], {
    env: { PATH: dir + ':' + process.env.PATH, BACKUP_DIR: backups, DUMP_STATUS: String(status) },
    encoding: 'utf8',
  });
  const oldName = 'guanzhi-db-2020-01-01-0000.sql.gz';
  const old = join(backups, oldName);
  await writeFile(old, 'previous copy');
  await utimes(old, new Date(0), new Date(0));
  assert.notEqual(run(1).status, 0);
  assert.deepEqual(await readdir(backups), [oldName]);
  for (let i = 0; i < 2; i++) {
    const result = run(0);
    assert.equal(result.status, 0, result.stderr);
  }
  const files = await readdir(backups);
  assert.equal(files.length, 2);
  for (const file of files) {
    assert.match(file, /^guanzhi-db-.*\.sql\.gz$/);
    const path = join(backups, file);
    assert.equal((await stat(path)).mode & 0o777, 0o600);
    assert.equal(gunzipSync(await readFile(path)).toString(), 'SELECT 1;\n');
  }
  assert.notEqual(run(1).status, 0);
  assert.deepEqual(await readdir(backups), files);
});
