import { FALLBACK_HOME_ZH, parseHomeContent, type ContentLocale, type HomeContent } from '../content/public-content';
import english from './home.en.json';

export const homes: Record<ContentLocale, HomeContent> = {
  'zh-CN': FALLBACK_HOME_ZH,
  en: parseHomeContent(english, 'en'),
};
