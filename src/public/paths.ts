import type { ContentLocale } from '../content/public-content';

// Netlify serves a real index.html at each directory, including the English root.
export function localPath(path: string) {
  return path.endsWith('/') ? path : `${path}/`;
}

export function languageBase(locale: ContentLocale) {
  return locale === 'en' ? '/en/' : '/';
}

export function languagePath(path: string, locale: ContentLocale) {
  return languageBase(locale) + localPath(path).slice(1);
}
