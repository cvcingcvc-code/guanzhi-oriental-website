import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { JSDOM } from 'jsdom';
import { build } from 'vite';

const output = 'dist/netlify';
// Netlify supplies URL. A portable manual upload has no fixed origin yet.
const configured = process.env.PUBLIC_BASE_URL || process.env.URL;
const base = configured ? new URL(configured) : null;
if (base && (base.protocol !== 'https:' || base.href !== base.origin + '/')) {
  throw new Error('Use the HTTPS site origin without a path or credentials for PUBLIC_BASE_URL');
}
const origin = base?.origin ?? '';

await build({
  mode: 'netlify',
  plugins: [{
    name: 'public-site-entry',
    transformIndexHtml: {
      order: 'pre',
      handler: (html) => html.replace('/src/main.tsx', '/src/netlify/client.tsx'),
    },
  }],
  build: { outDir: output, copyPublicDir: false },
});
await build({
  mode: 'netlify',
  build: { ssr: 'src/netlify/render.tsx', outDir: 'dist/netlify-render', copyPublicDir: false },
});
const { renderPages } = await import('../dist/netlify-render/render.js');
const pages = renderPages();
const template = await readFile(join(output, 'index.html'), 'utf8');

for (const asset of ['assets', 'fonts', 'images', 'og.jpg']) {
  await cp(join('public', asset), join(output, asset), {
    recursive: true,
    filter: (file) => !file.endsWith('.gitkeep'),
  });
}
await cp('deploy/netlify-headers', join(output, '_headers'));

function pageShell(locale, title, description) {
  const dom = new JSDOM(template);
  const { document } = dom.window;
  const english = locale === 'en';
  document.documentElement.lang = locale;
  document.title = title;
  document.querySelector('meta[name="keywords"]')?.remove();
  const meta = (key, content) => {
    document.querySelector(`meta[name="${key}"],meta[property="${key}"]`).content = content;
  };
  meta('description', description);
  meta('og:title', title);
  meta('og:description', description);
  meta('og:locale', english ? 'en_US' : 'zh_CN');
  meta('og:locale:alternate', english ? 'zh_CN' : 'en_US');
  meta('og:image', origin + '/og.jpg');
  meta('twitter:image', origin + '/og.jpg');
  return dom;
}

for (const page of pages) {
  const dom = pageShell(page.locale, page.title, page.description);
  const { document } = dom.window;
  document.getElementById('root').innerHTML = page.html;
  for (const [lang, url] of Object.entries({ ...page.alternatives, 'x-default': page.alternatives['zh-CN'] })) {
    document.head.append(Object.assign(document.createElement('link'), {
      rel: 'alternate', hreflang: lang, href: origin + url,
    }));
  }
  if (origin) {
    document.head.append(Object.assign(document.createElement('link'), { rel: 'canonical', href: origin + page.url }));
    const ogUrl = document.createElement('meta');
    ogUrl.setAttribute('property', 'og:url');
    ogUrl.content = origin + page.url;
    document.head.append(ogUrl);
  }
  const dir = join(output, page.url);
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, 'index.html'), dom.serialize());
  dom.window.close();
}

// Never turn a missing file or an API request into a successful home page.
const missing = pageShell('zh-CN', '404 · 观止东方', '找不到这个页面。Page not found.');
const doc = missing.window.document;
doc.querySelectorAll('script').forEach((script) => script.remove());
doc.head.append(Object.assign(doc.createElement('meta'), { name: 'robots', content: 'noindex' }));
doc.getElementById('root').innerHTML = `
  <main class="route-page empty-page">
    <p class="eyebrow">404 · 观止东方</p>
    <h1>找不到这个页面<br><span lang="en">Page not found</span></h1>
    <div class="action-row">
      <a class="primary-action" href="/">返回首页</a>
      <a class="text-action cta-btn" href="/en/" lang="en">English home</a>
    </div>
  </main>`;
await writeFile(join(output, '404.html'), missing.serialize());
missing.window.close();

const sitemap = origin ? `Sitemap: ${origin}/sitemap.xml\n` : '';
await writeFile(join(output, 'robots.txt'), `User-agent: *\nAllow: /\n${sitemap}`);
if (origin) {
  const entries = pages.map(({ url }) => `  <url><loc>${origin}${url}</loc></url>`).join('\n');
  await writeFile(join(output, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${entries}
</urlset>
`);
}

console.log(`Rendered ${pages.length} pages and a bilingual 404 in ${output}`);
