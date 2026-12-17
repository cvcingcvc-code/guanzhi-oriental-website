import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  NavLink,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from 'react-router-dom';
import {
  FALLBACK_HOME_ZH,
  FALLBACK_SETTINGS,
  loadHomeContent,
  loadSiteSettingsOrFallback,
  switchHomeLocale,
  type ContentCta,
  type ContentLocale,
  type HomeBlock,
  type HomeContent,
} from './content/public-content';
import { UI_TEXT } from './i18n/ui';
import { ContactEmail } from './netlify/ContactEmail';
import { InquiryDialog } from './public/InquiryDialog';
import { resolveCta } from './public/cta';
import { blockMap, isRouteAvailable, publicPages } from './public/page-model';
import { Arrow, chapterVariant, GardenWindow, pageImages, PageImage } from './public/PageVisual';
import { Seal } from './public/Seal';
import { localPath, languagePath } from './public/paths';
import './index.css';

const staticSite = import.meta.env.MODE === 'netlify';

const uiCopy = {
  'zh-CN': {
    brandLine: '让人进入、理解，并记住东方文化。',
    overview: '探索观止东方',
    notFound: '此页面暂无已发布内容。',
    backHome: '返回首页',
    capabilities: '研发能力',
    studio: '产品实验室',
    partners: '合作对象',
    emailAction: '邮件咨询',
    emailSubject: '观止东方合作咨询',
    emailHint: '请在邮件应用中确认发送，或复制邮箱地址。',
  },
  en: {
    brandLine: 'Experiences that let people enter, understand and remember Chinese culture.',
    overview: 'Explore Guanzhi Oriental',
    notFound: 'No published content is available for this page.',
    backHome: 'Back to home',
    capabilities: 'Capabilities',
    studio: 'Product Studio',
    partners: 'Partners',
    emailAction: 'Email us',
    emailSubject: 'Partnership inquiry for Guanzhi Oriental',
    emailHint: 'Review and send the message in your email app. You can also copy our address.',
  },
} as const;

// ─── 工具函数 ─────────────────────────────────────────────────────────────────

function renderHeading(locale: ContentLocale, lines: string[], emphasisLine?: number) {
  return lines.map((line, index) => (
    <Fragment key={`${line}-${index}`}>
      {emphasisLine === index ? <em className="heading-emphasis">{line}</em> : line}
      {index < lines.length - 1 && (locale === 'en' ? ' ' : <br />)}
    </Fragment>
  ));
}

function PageTransition({ children, pageKey }: { children: React.ReactNode; pageKey: string }) {
  return <div className="page-transition" key={pageKey}>{children}</div>;
}

// ─── 404 页 ───────────────────────────────────────────────────────────────────
function NotFound({ locale }: { locale: ContentLocale }) {
  const text = uiCopy[locale];
  return (
    <section className="route-page empty-page">
      <p className="eyebrow">404</p>
      <h1>{text.notFound}</h1>
      <NavLink reloadDocument={staticSite} className="primary-action" to="/">
        {text.backHome}
        <span>→</span>
      </NavLink>
    </section>
  );
}

// ─── 主应用 ───────────────────────────────────────────────────────────────────
export default function App({ initialHome }: { initialHome?: HomeContent } = {}) {
  const [home, setHome] = useState<HomeContent>(initialHome ?? FALLBACK_HOME_ZH);
  const [settings, setSettings] = useState(FALLBACK_SETTINGS);
  const [menuOpen, setMenuOpen] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [dialogTrigger, setDialogTrigger] = useState<HTMLElement | null>(null);
  const [switchingTo, setSwitchingTo] = useState<ContentLocale | null>(null);
  const [localeError, setLocaleError] = useState(false);
  // 导航栏滚动感知
  const [scrolled, setScrolled] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const navigation = useRef<HTMLElement>(null);
  const localeController = useRef<AbortController | null>(null);
  const singleLocaleSelected = useRef(false);
  const navigate = useNavigate();
  const location = useLocation();
  const path = location.pathname.replace(/\/+$/, '').toLowerCase() || '/';
  const latestPath = useRef(path);
  const main = useRef<HTMLElement>(null);
  const locale = home.locale;
  const ui = UI_TEXT[locale];
  const text = uiCopy[locale];
  const blocks = useMemo(() => blockMap(home), [home]);
  const pages = useMemo(() => publicPages(home), [home]);
  const brandZh = settings.brand.name?.['zh-CN'] ?? FALLBACK_SETTINGS.brand.name!['zh-CN'];
  const brandEn = settings.brand.name?.en ?? FALLBACK_SETTINGS.brand.name!.en!;
  const legalName =
    locale === 'en'
      ? settings.company.legalName?.en ?? FALLBACK_SETTINGS.company.legalName!.en!
      : settings.company.legalName?.['zh-CN'] ?? FALLBACK_SETTINGS.company.legalName!['zh-CN'];
  const email = settings.contact.email ?? FALLBACK_SETTINGS.contact.email!;

  // ── 初始数据加载 ────────────────────────────────────────────────────────────
  useEffect(() => {
    if (staticSite || initialHome) return () => localeController.current?.abort();
    const controller = new AbortController();
    const content = new AbortController();
    localeController.current = content;
    void loadHomeContent('zh-CN', content.signal).then((value) => {
      if (!content.signal.aborted) setHome(value);
    }).catch(() => undefined);
    void loadSiteSettingsOrFallback(controller.signal).then((value) => {
      if (!controller.signal.aborted) setSettings(value);
    });
    return () => { controller.abort(); localeController.current?.abort(); };
  }, [initialHome]);

  const pageLabel = pages.find((page) => page.path === path)?.label;
  useEffect(() => {
    if (staticSite) return;
    document.documentElement.lang = locale;
    const title = path === '/' ? (home.seo.title ?? home.title)
      : `${pageLabel ?? '404'} · ${locale === 'en' ? brandEn : brandZh}`;
    document.title = title;
    document.querySelector('meta[property="og:title"]')?.setAttribute('content', title);
    document.querySelector('meta[property="og:locale"]')?.setAttribute('content', locale === 'en' ? 'en_US' : 'zh_CN');
    document.querySelector('meta[property="og:locale:alternate"]')?.setAttribute('content', locale === 'en' ? 'zh_CN' : 'en_US');
    const description = home.seo.description ?? home.hero?.description ?? home.title;
    document.querySelector('meta[name="description"]')?.setAttribute('content', description);
    document.querySelector('meta[property="og:description"]')?.setAttribute('content', description);
  }, [home, locale, path, pageLabel, brandZh, brandEn]);

  // ── 路由切换时关菜单 + 回顶 ────────────────────────────────────────────────
  useEffect(() => {
    if (staticSite) return;
    if (latestPath.current !== path) main.current?.focus({ preventScroll: true });
    latestPath.current = path;
    setMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [path]);

  useEffect(() => {
    if (!localeError) return;
    const timer = window.setTimeout(() => setLocaleError(false), 6000);
    return () => window.clearTimeout(timer);
  }, [localeError]);

  useEffect(() => {
    if (!menuOpen) return;
    const menu = navigation.current;
    const toggle = menuButton.current;
    const desktop = window.matchMedia('(min-width: 1025px)');
    const close = () => setMenuOpen(false);
    const keydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        close();
        toggle?.focus();
      }
      if (event.key !== 'Tab') return;
      const links = menu?.querySelectorAll<HTMLElement>('a,button:not(:disabled)');
      const first = links?.[0];
      if (!first) return;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        toggle?.focus();
      } else if (!event.shiftKey && document.activeElement === toggle) {
        event.preventDefault();
        first.focus();
      }
    };
    menu?.querySelector('a')?.focus();
    document.body.classList.add('menu-open');
    desktop.addEventListener?.('change', close);
    document.addEventListener('keydown', keydown);
    return () => {
      desktop.removeEventListener?.('change', close);
      document.removeEventListener('keydown', keydown);
      document.body.classList.remove('menu-open');
    };
  }, [menuOpen]);

  // ── 滚动感知 header ─────────────────────────────────────────────────────────
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 20);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // ── 语言切换 ────────────────────────────────────────────────────────────────
  const changeLocale = useCallback(async (target: ContentLocale) => {
    if (staticSite || target === locale || switchingTo) return;
    localeController.current?.abort();
    const controller = new AbortController();
    localeController.current = controller;
    setSwitchingTo(target);
    setLocaleError(false);
    const result = await switchHomeLocale(home, target, controller.signal);
    if (!controller.signal.aborted) {
      if (result.failed) setLocaleError(true);
      else {
        setHome(result.content);
        setMenuOpen(false);
        if (!isRouteAvailable(result.content, latestPath.current)) navigate('/', { replace: true });
      }
      setSwitchingTo(null);
    }
  }, [locale, switchingTo, home, navigate]);

  useEffect(() => {
    if (staticSite || settings.locales.length !== 1 || switchingTo || singleLocaleSelected.current) return;
    singleLocaleSelected.current = true;
    void changeLocale(settings.locales[0]!);
  }, [settings.locales, switchingTo, changeLocale]);

  // ── 询盘弹窗控制 ────────────────────────────────────────────────────────────
  const openInquiry = useCallback((trigger: HTMLElement) => {
    setDialogTrigger(trigger);
    setDialogOpen(true);
  }, []);
  const closeInquiry = useCallback(() => setDialogOpen(false), []);

  // ── CTA 分发 ─────────────────────────────────────────────────────────────────
  const runCta = useCallback(
    (cta: ContentCta, trigger: HTMLElement) => {
      const resolution = resolveCta(cta, home, path);
      if (resolution.kind === 'inquiry') openInquiry(trigger);
      else if (resolution.kind === 'route') navigate(resolution.path);
      else if (resolution.kind === 'anchor')
        document
          .getElementById(resolution.id)
          ?.scrollIntoView({
            behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches
              ? 'auto'
              : 'smooth',
          });
      else if (resolution.kind === 'external') window.location.assign(resolution.url);
    },
    [home, path, navigate, openInquiry],
  );

  // ── 解构区块 ─────────────────────────────────────────────────────────────────
  const hero = blocks.get('hero') as Extract<HomeBlock, { type: 'hero' }> | undefined;
  const about = blocks.get('about') as Extract<HomeBlock, { type: 'about' }> | undefined;
  const capabilities = blocks.get('capabilities') as Extract<HomeBlock, { type: 'capabilities' }> | undefined;
  const motifs = blocks.get('motifs') as Extract<HomeBlock, { type: 'motifs' }> | undefined;
  const jiangnan = blocks.get('jiangnan') as Extract<HomeBlock, { type: 'jiangnan' }> | undefined;
  const partners = blocks.get('partners') as Extract<HomeBlock, { type: 'partners' }> | undefined;
  const contact = blocks.get('contact') as Extract<HomeBlock, { type: 'contact' }> | undefined;

  const summaries: Partial<Record<keyof typeof pageImages, string>> = {
    '/about': about?.paragraphs[0],
    '/capabilities': capabilities?.intro ?? motifs?.intro,
    '/into-jiangnan': jiangnan?.description,
    '/partners': partners?.heading,
    '/contact': contact?.description ?? contact?.headingLines.join(' '),
  };
  const homeSummaries = pages.filter((page) => page.path !== '/');
  const showDescription = hero?.description.trim() !== hero?.headingLines.join(' ').trim();
  const hasAnchor = (id: string) => id === 'main-content' || (id === 'explore' && path === '/' && homeSummaries.length > 0);
  function renderCta(cta?: ContentCta, variant = 'primary-action') {
    if (!cta) return null;
    const resolution = resolveCta(cta, home, path, hasAnchor);
    if (resolution.kind === 'unavailable') return null;
    const className = `${variant} cta-btn`;
    if (staticSite) {
      const inquiry = resolution.kind === 'inquiry';
      const href = inquiry ? `mailto:${email}?subject=${encodeURIComponent(text.emailSubject)}`
        : resolution.kind === 'route' ? languagePath(resolution.path, locale)
        : resolution.kind === 'external' ? resolution.url : `#${resolution.id}`;
      return (
        <a className={className} href={href} title={inquiry ? text.emailHint : undefined}>
          {inquiry ? text.emailAction : cta.label}<Arrow />
        </a>
      );
    }
    return (
      <button type="button" className={className} onClick={(event) => runCta(cta, event.currentTarget)}>
        {cta.label}<Arrow />
      </button>
    );
  }

  return (
    <div className="site-shell">
      {/* 无障碍跳转 */}
      <a className="skip-link" href="#main-content">
        {locale === 'en' ? 'Skip to content' : '跳至正文'}
      </a>

      {/* 全站导航 */}
      <header className={`site-header route-header${scrolled ? ' is-scrolled' : ''}`}>
        <NavLink reloadDocument={staticSite} className="brand-lockup" to="/" onClick={() => setMenuOpen(false)} aria-label={ui.homeLabel}>
          <Seal />
          <span className="brand-name">
            <span className="brand-mark" lang="zh-CN">{brandZh}</span>
            <span className="brand-en" lang="en">{brandEn}</span>
          </span>
        </NavLink>

        <nav id="site-navigation" ref={navigation} className={`top-nav${menuOpen ? ' is-open' : ''}`} aria-label={ui.navigationLabel}>
          {pages.map((page, index) => (
            <NavLink
              reloadDocument={staticSite}
              key={page.path}
              to={staticSite ? localPath(page.path) : page.path}
              onClick={() => setMenuOpen(false)}
              data-index={String(index + 1).padStart(2, '0')}
              end={page.path === '/'}
              className={({ isActive }) => (isActive ? 'is-active' : undefined)}
            >
              {page.label}
            </NavLink>
          ))}
        </nav>

        <div className="header-actions">
          {(settings.locales.length > 1 || !settings.locales.includes(locale)) && (
            <div className="language-switch" role="group" aria-label={ui.languageLabel}>
              {settings.locales.map((target, index) => (
                <Fragment key={target}>
                  {index > 0 && <span aria-hidden="true">/</span>}
                  {staticSite ? (
                    <a lang={target} hrefLang={target} aria-current={locale === target ? 'page' : undefined}
                      href={languagePath(pageLabel ? path : '/', target)}>
                      {target === 'zh-CN' ? '中文' : 'EN'}
                    </a>
                  ) : (
                    <button
                      type="button"
                      aria-pressed={locale === target}
                      disabled={Boolean(switchingTo)}
                      lang={target}
                      onClick={() => void changeLocale(target)}
                    >
                      {target === 'zh-CN' ? '中文' : 'EN'}
                    </button>
                  )}
                </Fragment>
              ))}
            </div>
          )}

          {/* 移动端汉堡菜单 */}
          <button
            ref={menuButton}
            aria-controls="site-navigation"
            className={`menu-toggle${menuOpen ? ' is-open' : ''}`}
            aria-label={menuOpen ? ui.menuClose : ui.menuOpen}
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((v) => !v)}
          >
            <i />
            <i />
          </button>
        </div>
      </header>

      {/* 语言切换状态提示 */}
      {(switchingTo || localeError) && (
        <div className={`locale-status${localeError ? ' is-error' : ''}`} role="status">
          {switchingTo ? ui.switching : ui.switchFailed}
        </div>
      )}

      {/* ── 路由内容（带页面过渡） ───────────────────────────────────────────── */}
      <main id="main-content" ref={main} tabIndex={-1}>
        <Routes>
          {/* 首页 */}
          <Route
            path="/"
            element={
              <PageTransition pageKey="home">
                <section className="route-page home-page">
                  <div className="hero-layout">
                    <div className="route-content hero-route-content">
                      <p className="eyebrow">{hero?.eyebrow}</p>
                      <h1>{renderHeading(locale, hero?.headingLines ?? [locale === 'en' ? brandEn : brandZh], hero?.emphasisLine)}</h1>
                      {showDescription && <p className="lead">{hero?.description ?? text.brandLine}</p>}
                      <div className="action-row">
                        {renderCta(hero?.primaryCta)}
                        {renderCta(hero?.secondaryCta, 'text-action')}
                      </div>
                    </div>
                    <GardenWindow media={hero?.media} locale={locale} />
                  </div>
                  {homeSummaries.length > 0 && (
                    <section id="explore" className="explore" aria-labelledby="explore-title">
                      <header>
                        <h2 id="explore-title">{text.overview}</h2>
                        <span className="fine-rule" />
                        {hero?.meta && <span className="hero-meta">{hero.meta.brandCode} · {hero.meta.locationAndYear}</span>}
                      </header>
                      <nav className="home-overview" aria-label={text.overview}>
                        {homeSummaries.map(({ path, label }, index) => (
                          <NavLink reloadDocument={staticSite} key={path} to={staticSite ? localPath(path) : path} className="overview-item">
                            <div className="overview-photo">
                              <img src={chapterVariant(path, 640)} alt="" loading="lazy" decoding="async" />
                              <span aria-hidden="true">{String(index + 1).padStart(2, '0')}</span>
                            </div>
                            <div className="overview-copy">
                              <strong>{label}<Arrow /></strong>
                              <small>{summaries[path]}</small>
                            </div>
                          </NavLink>
                        ))}
                      </nav>
                    </section>
                  )}
                </section>
              </PageTransition>
            }
          />

          {/* 关于 */}
          <Route
            path="/about"
            element={
              about ? (
                <PageTransition pageKey="about">
                  <section className="route-page light-page">
                    <PageImage path="/about" locale={locale} />
                    <article className="route-content">
                      <p className="eyebrow">ABOUT · {about.lead}</p>
                      <h1>{renderHeading(locale, about.headingLines)}</h1>
                      {about.paragraphs.map((paragraph) => (
                        <p className="body-copy" key={paragraph}>{paragraph}</p>
                      ))}
                      {about.statement && (
                        <blockquote>
                          <strong>{about.statement.value}</strong>
                          {about.statement.text}
                        </blockquote>
                      )}
                    </article>
                  </section>
                </PageTransition>
              ) : (
                <NotFound locale={locale} />
              )
            }
          />

          {/* 能力 */}
          <Route
            path="/capabilities"
            element={
              capabilities || motifs ? (
                <PageTransition pageKey="capabilities">
                  <section className="route-page capabilities-page">
                    <PageImage path="/capabilities" locale={locale} />
                    <article className="route-content">
                      {capabilities && <p className="eyebrow">{text.capabilities}</p>}
                      {capabilities && (
                        <>
                          <h1>{renderHeading(locale, capabilities.headingLines)}</h1>
                          <p className="lead">{capabilities.intro}</p>
                          <div className="content-grid">
                            {capabilities.items.map((item) => (
                              <section key={item.id}>
                                <small>{item.number}</small>
                                <h2>{item.title}</h2>
                                <p>{item.description}</p>
                              </section>
                            ))}
                          </div>
                        </>
                      )}
                      {motifs && (
                        <div className="motif-section">
                          <p className="eyebrow">{text.studio}</p>
                          {capabilities ? <h2>{renderHeading(locale, motifs.headingLines)}</h2> : <h1>{renderHeading(locale, motifs.headingLines)}</h1>}
                          <p>{motifs.intro}</p>
                          <div className="motif-grid">
                            {motifs.items.map((item) => (
                              <article key={item.id} className="motif-card">
                                <div className="motif-img-wrap">
                                  <img
                                    src={item.media.url}
                                    alt={item.media.alt}
                                    loading="lazy"
                                    decoding="async"
                                  />
                                </div>
                                <h3>{item.title}</h3>
                                <small>{locale === 'zh-CN' && <>{item.titleEn} · </>}{item.status}</small>
                                <p>{item.description}</p>
                              </article>
                            ))}
                          </div>
                        </div>
                      )}
                    </article>
                  </section>
                </PageTransition>
              ) : (
                <NotFound locale={locale} />
              )
            }
          />

          {/* 入江南 */}
          <Route
            path="/into-jiangnan"
            element={
              jiangnan ? (
                <PageTransition pageKey="jiangnan">
                  <section className="route-page dark-page">
                    <PageImage path="/into-jiangnan" media={jiangnan.media} locale={locale} />
                    <div className="route-overlay" />
                    <article className="route-content">
                      <p className="eyebrow">INTO JIANGNAN</p>
                      <h1>{renderHeading(locale, jiangnan.headingLines)}</h1>
                      <p className="lead">{jiangnan.description}</p>
                      {renderCta(jiangnan.cta)}
                    </article>
                  </section>
                </PageTransition>
              ) : (
                <NotFound locale={locale} />
              )
            }
          />

          {/* 伙伴 */}
          <Route
            path="/partners"
            element={
              partners ? (
                <PageTransition pageKey="partners">
                  <section className="route-page partners-page">
                    <PageImage path="/partners" locale={locale} />
                    <article className="route-content">
                      <p className="eyebrow">{text.partners}</p>
                      <h1>{partners.heading}</h1>
                      <div className="partner-grid">
                        {partners.items.map((item) => (
                          <article key={item.id}>
                            <div className="partner-img-wrap">
                              <img
                                src={item.media.url}
                                alt={item.media.alt}
                                loading="lazy"
                                decoding="async"
                              />
                            </div>
                            <h2>{item.title}</h2>
                            {item.description && <p>{item.description}</p>}
                          </article>
                        ))}
                      </div>
                      {renderCta(contact?.cta)}
                    </article>
                  </section>
                </PageTransition>
              ) : (
                <NotFound locale={locale} />
              )
            }
          />

          {/* 联系 */}
          <Route
            path="/contact"
            element={
              contact ? (
                <PageTransition pageKey="contact">
                  <section className="route-page dark-page contact-page">
                    <PageImage path="/contact" locale={locale} />
                    <div className="route-overlay" />
                    <article className="route-content">
                      <p className="eyebrow">{contact.kicker}</p>
                      <h1>{renderHeading(locale, contact.headingLines)}</h1>
                      {contact.description && <p className="lead">{contact.description}</p>}
                      {renderCta(contact.cta)}
                      {staticSite ? (
                        <>
                          <p className="email-hint">{text.emailHint}</p>
                          <ContactEmail email={email} locale={locale} />
                        </>
                      ) : (
                        <a className="contact-email" href={`mailto:${email}`}>{email}</a>
                      )}
                    </article>
                  </section>
                </PageTransition>
              ) : (
                <NotFound locale={locale} />
              )
            }
          />

          <Route path="*" element={<NotFound locale={locale} />} />
        </Routes>
      </main>

      {/* 页脚 */}
      <footer className="route-footer">
        <NavLink reloadDocument={staticSite} to="/" className="footer-brand"><Seal />{locale === 'en' ? brandEn : brandZh}</NavLink>
        <a href={`mailto:${email}`}>{email}</a>
        <span>{legalName}</span>
      </footer>

      {/* 询盘弹窗 */}
      {!staticSite && (
        <InquiryDialog
          locale={locale}
          email={email}
          open={dialogOpen}
          onClose={closeInquiry}
          returnFocus={dialogTrigger}
        />
      )}
    </div>
  );
}
