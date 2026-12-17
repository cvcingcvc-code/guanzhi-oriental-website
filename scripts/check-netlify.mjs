import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { join, sep } from 'node:path';
import { JSDOM } from 'jsdom';

const dir = 'dist/netlify';
const read = (path) => readFile(join(dir, path), 'utf8');
const routes = ['', 'about/', 'capabilities/', 'into-jiangnan/', 'partners/', 'contact/'];
const files = new Set((await readdir(dir, { recursive: true })).map((file) => file.replaceAll(sep, '/')));
const origin = process.env.PUBLIC_BASE_URL || process.env.URL;
const base = origin ? new URL(origin).origin : '';
const pages = new Set();
const titles = new Set();
const email = 'mailto:hello@guanzhidongfang.com';

for (const [locale, prefix] of [['zh-CN', '/'], ['en', '/en/']]) {
  for (const route of routes) {
    const path = prefix + route;
    const dom = new JSDOM(await read(path + 'index.html'));
    const doc = dom.window.document;
    const all = (selector) => Array.from(doc.querySelectorAll(selector));
    const hrefs = (selector) => all(selector).map((a) => a.getAttribute('href'));
    assert.equal(doc.documentElement.lang, locale, path);
    assert.equal(all('main h1').length, 1, path);
    assert.ok(doc.querySelector('main h1').textContent.trim(), path);
    assert.equal(doc.querySelector('meta[property="og:title"]').content, doc.title, path);
    assert.ok(doc.querySelector('meta[name="description"]').content.trim(), path);
    assert.equal(all('form, [role="dialog"]').length, 0, path);
    assert.deepEqual(hrefs('#site-navigation a'), routes.map((item) => prefix + item), path);
    assert.deepEqual(hrefs('#site-navigation [aria-current="page"]'), [path], path);
    assert.deepEqual(hrefs('.language-switch a'), ['/' + route, '/en/' + route], path);
    assert.deepEqual(hrefs('link[rel="canonical"]'), base ? [base + path] : [], path);
    assert.deepEqual(hrefs('link[hreflang="en"]'), [base + '/en/' + route], path);
    assert.deepEqual(hrefs('link[hreflang="zh-CN"]'), [base + '/' + route], path);
    assert.ok(hrefs('footer a').includes(email), path);
    if (['', 'partners/', 'contact/'].includes(route)) {
      const mail = new URL(doc.querySelector('main .cta-btn[href^="mailto:"]').href);
      assert.equal(mail.protocol + mail.pathname, email, path);
      assert.ok(mail.searchParams.get('subject'), path);
    }
    for (const href of hrefs('a')) {
      if (href.startsWith('#')) assert.ok(doc.getElementById(href.slice(1)), href);
      else if (href.startsWith('/')) assert.ok(files.has(href.slice(1) + 'index.html'), href);
      else assert.match(href, /^(https:\/\/|mailto:)/, path);
    }
    const assets = [
      ...all('[src]').map((el) => el.getAttribute('src')),
      ...all('img[srcset]').flatMap((img) => img.srcset.split(',').map((src) => src.trim().split(' ')[0])),
      ...hrefs('link[rel="icon"], link[rel="stylesheet"], link[rel="preload"]'),
    ];
    for (const asset of assets) assert.ok(asset.startsWith('/') && files.has(asset.slice(1)), asset);
    pages.add(path);
    titles.add(doc.title);
    dom.window.close();
  }
}

assert.equal(titles.size, 12, 'Each language and page needs a distinct title');
assert.match(await read('404.html'), /noindex/);
assert.match(await read('_headers'), /frame-ancestors 'none'/);
assert.equal(files.has('sitemap.xml'), Boolean(base));
if (base) {
  const sitemap = await read('sitemap.xml');
  for (const path of pages) assert.ok(sitemap.includes(`<loc>${base}${path}</loc>`), path);
  assert.ok((await read('robots.txt')).includes(base + '/sitemap.xml'));
}
for (const path of files) {
  assert.doesNotMatch(path, /(^|\/)(\.env|admin|backend)|\.map$/i);
  if (/\.(html|js)$/.test(path)) {
    assert.doesNotMatch(await read(path), /\/api\/v1|\/admin\/homepage|NETLIFY_AUTH_TOKEN/, path);
  }
}
console.log(`Verified ${pages.size} static pages, localized links, email actions, assets and output boundaries`);
