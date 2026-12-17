import { hydrateRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from '../App';
import { languageBase, localPath } from '../public/paths';
import { homes } from './content';
import './site.css';

const locale = document.documentElement.lang === 'en' ? 'en' : 'zh-CN';

// Static hosts can serve both /en/contact/ and /en/contact/index.html.
// Match the server-rendered route before React attaches handlers.
const url = new URL(window.location.href);
const canonical = localPath(url.pathname.replace(/\/index\.html$/, '/'));
if (canonical !== url.pathname) {
  url.pathname = canonical;
  window.history.replaceState(window.history.state, '', url);
}

hydrateRoot(
  document.getElementById('root')!,
  <BrowserRouter basename={languageBase(locale)}>
    <App initialHome={homes[locale]} />
  </BrowserRouter>,
);
