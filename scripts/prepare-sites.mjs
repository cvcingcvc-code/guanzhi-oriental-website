import { mkdir, readdir, readFile, rename, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const dist = resolve(process.cwd(), 'dist');
const client = resolve(dist, 'client');

await mkdir(client, { recursive: true });

for (const entry of await readdir(dist, { withFileTypes: true })) {
  if (entry.name === 'client' || entry.name === '.openai') continue;
  await rename(resolve(dist, entry.name), resolve(client, entry.name));
}

// 若环境变量提供了合法的 PUBLIC_BASE_URL，自动替换 robots.txt 与 sitemap.xml 中的默认占位域名
const rawBaseUrl = process.env.PUBLIC_BASE_URL?.trim().replace(/\/+$/, '');
if (rawBaseUrl && /^https?:\/\/[^/\s]+$/i.test(rawBaseUrl)) {
  for (const filename of ['robots.txt', 'sitemap.xml']) {
    const target = resolve(client, filename);
    try {
      const content = await readFile(target, 'utf8');
      const updated = content.replaceAll('https://guanzhi-dongfang.com', rawBaseUrl);
      if (updated !== content) await writeFile(target, updated, 'utf8');
    } catch {
      // 文件不存在时静默跳过
    }
  }
}
