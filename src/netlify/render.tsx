import { renderToString } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom';
import App from '../App';
import { publicPages, type PublicRoute } from '../public/page-model';
import { languageBase, languagePath } from '../public/paths';
import { homes } from './content';

export function renderPages() {
  return Object.values(homes).flatMap((home) => {
    const { locale } = home;
    const descriptions: Record<PublicRoute, string | undefined> = {
      '/': home.seo.description ?? home.hero?.description,
      '/about': home.about?.paragraphs[0],
      '/capabilities': home.capabilities?.intro,
      '/into-jiangnan': home.jiangnan?.description,
      '/partners': home.partners?.heading,
      '/contact': home.contact?.kicker,
    };
    return publicPages(home).map(({ path, label }) => {
      const url = languagePath(path, locale);
      return {
        url, locale,
        title: path === '/' ? home.seo.title ?? home.title : `${label} · ${home.title}`,
        description: descriptions[path] ?? home.title,
        alternatives: { 'zh-CN': languagePath(path, 'zh-CN'), en: languagePath(path, 'en') },
        html: renderToString(
          <StaticRouter basename={languageBase(locale)} location={url}>
            <App initialHome={home} />
          </StaticRouter>,
        ),
      };
    });
  });
}
