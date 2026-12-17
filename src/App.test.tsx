import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import { FALLBACK_HOME_ZH, FALLBACK_SETTINGS, type HomeContent } from './content/public-content';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Public App media binding and strict CSP compatibility', () => {
  it('renders default design imagery when no CMS assetId is bound and emits zero inline style attributes', () => {
    const { container } = render(
      <MemoryRouter initialEntries={['/']}>
        <App initialHome={FALLBACK_HOME_ZH} />
      </MemoryRouter>,
    );

    const bgImg = container.querySelector('.page-visual img') as HTMLImageElement | null;
    expect(bgImg).not.toBeNull();
    expect(bgImg?.getAttribute('src')).toBe('/images/client-design/chapter-1.webp');
    expect(container.querySelectorAll('[style]').length).toBe(0);
    expect(container.querySelector('.heading-emphasis')?.textContent).toBe('旅行体验。');
    expect(container.querySelector('.hero-meta')?.textContent).toContain('2026');
  });

  it('renders uploaded CMS video/image assets when assetId is present', () => {
    const customHome: HomeContent = {
      ...FALLBACK_HOME_ZH,
      blocks: FALLBACK_HOME_ZH.blocks.map((block) => {
        if (block.type === 'hero') {
          return {
            ...block,
            media: {
              assetId: '00000000-0000-4000-8000-000000000010',
              url: '/uploads/2026-12/custom-hero.mp4',
              alt: '自定义首屏视频',
              mimeType: 'video/mp4',
              poster: {
                assetId: '00000000-0000-4000-8000-000000000011',
                url: '/uploads/2026-12/custom-poster.webp',
                alt: '自定义封面',
                mimeType: 'image/webp',
              },
            },
          };
        }
        if (block.type === 'jiangnan') {
          return {
            ...block,
            media: {
              assetId: '00000000-0000-4000-8000-000000000012',
              url: '/uploads/2026-12/custom-jiangnan.webp',
              alt: '自定义江南图',
              mimeType: 'image/webp',
            },
          };
        }
        return block;
      }),
    };

    const { container, unmount } = render(
      <MemoryRouter initialEntries={['/']}>
        <App initialHome={customHome} />
      </MemoryRouter>,
    );

    const video = container.querySelector('.page-visual video') as HTMLVideoElement | null;
    expect(video).not.toBeNull();
    expect(video?.getAttribute('src')).toBe('/uploads/2026-12/custom-hero.mp4');
    expect(video?.getAttribute('poster')).toBe('/uploads/2026-12/custom-poster.webp');
    unmount();

    const { container: jnContainer } = render(
      <MemoryRouter initialEntries={['/into-jiangnan']}>
        <App initialHome={customHome} />
      </MemoryRouter>,
    );
    const jnImg = jnContainer.querySelector('.page-visual img') as HTMLImageElement | null;
    expect(jnImg?.getAttribute('src')).toBe('/uploads/2026-12/custom-jiangnan.webp');
  });
});

function renderSite(path = '/', home = FALLBACK_HOME_ZH) {
  return render(<MemoryRouter initialEntries={[path]}><App initialHome={home} /></MemoryRouter>);
}

describe('Public navigation and chapter views', () => {
  it('changes scenes using buttons, arrow keys, and horizontal swipes without intercepting vertical scroll', () => {
    const { container } = renderSite();
    const previous = screen.getByRole('button', { name: '上一景' });
    const rim = container.querySelector('.window-rim')!;
    expect(screen.getByAltText('园林回廊').getAttribute('srcset')).toContain('chapter-1-1280.webp 1280w');
    expect(container.querySelectorAll('.overview-photo img[src$="-640.webp"]')).toHaveLength(5);
    fireEvent.click(previous);
    expect(screen.getByAltText('水岸暮色')).toBeInTheDocument();
    fireEvent.keyDown(previous, { key: 'ArrowRight' });
    expect(screen.getByAltText('园林回廊')).toBeInTheDocument();
    fireEvent.touchStart(rim, { touches: [{ clientX: 180, clientY: 5 }] });
    fireEvent.touchEnd(rim, { changedTouches: [{ clientX: 85, clientY: 135 }] });
    expect(screen.getByAltText('园林回廊')).toBeInTheDocument();
    fireEvent.touchStart(rim, { touches: [{ clientX: 180, clientY: 5 }] });
    fireEvent.touchEnd(rim, { changedTouches: [{ clientX: 85, clientY: 15 }] });
    expect(screen.getByAltText('书册装帧')).toBeInTheDocument();
  });

  it('honors custom media, with a local fallback if the image cannot be loaded', () => {
    renderSite('/', {
      ...FALLBACK_HOME_ZH,
      blocks: [{ ...FALLBACK_HOME_ZH.hero!, media: { assetId: 'custom', url: '/uploads/photo.webp', alt: '客户图' } }],
    });
    const photo = screen.getByAltText('客户图');
    expect(photo).not.toHaveAttribute('srcset');
    expect(screen.queryByRole('button', { name: '下一景' })).not.toBeInTheDocument();
    fireEvent.error(photo);
    expect(screen.getByAltText('园林回廊')).toHaveAttribute('src', '/images/client-design/chapter-1.webp');
  });

  it('uses the published poster when no custom video is attached', () => {
    const hero = FALLBACK_HOME_ZH.hero!;
    renderSite('/', {
      ...FALLBACK_HOME_ZH,
      blocks: [{ ...hero, media: {
        ...hero.media,
        poster: { assetId: 'cover', url: '/uploads/cover.webp', alt: '园林封面', mimeType: 'image/webp' },
      } }],
    });
    expect(screen.getByAltText('园林封面')).toHaveAttribute('src', '/uploads/cover.webp');
    expect(screen.queryByRole('button', { name: '下一景' })).not.toBeInTheDocument();
  });

  it('activates the only locale enabled in settings and hides the language switch', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => Response.json({
      ok: true,
      data: url.endsWith('settings') ? { ...FALLBACK_SETTINGS, locales: ['en'] }
        : { ...FALLBACK_HOME_ZH, locale: url.endsWith('=en') ? 'en' : 'zh-CN' },
    })));
    render(<MemoryRouter><App /></MemoryRouter>);
    await screen.findByRole('button', { name: 'Next scene' });
    expect(document.documentElement.lang).toBe('en');
    expect(screen.queryByRole('group', { name: 'Website language' })).not.toBeInTheDocument();
  });

  it('hides navigation, cards, and scroll actions with no published destination', () => {
    const home = { ...FALLBACK_HOME_ZH, blocks: [FALLBACK_HOME_ZH.hero!] };
    const { unmount } = renderSite('/', home);
    expect(screen.queryByText('了解核心能力')).not.toBeInTheDocument();
    expect(screen.queryByText('探索观止东方')).not.toBeInTheDocument();
    expect(screen.queryByText('关于观止')).not.toBeInTheDocument();
    expect(screen.getByText('发起合作咨询')).toBeEnabled();
    unmount();
    renderSite('/about', home);
    expect(screen.getByText('404')).toBeInTheDocument();
    fireEvent.click(screen.getByText('返回首页'));
    expect(screen.getByRole('main')).toHaveFocus();
    expect(screen.getByText('发起合作咨询')).toBeEnabled();
  });

  it('supports keyboard focus in the mobile menu and restores focus on Escape', () => {
    renderSite('/about/');
    expect(document.title).toContain('关于观止');
    const toggle = screen.getByRole('button', { name: '打开菜单' });
    fireEvent.click(toggle);
    const first = screen.getByRole('link', { name: '首页' });
    expect(first).toHaveFocus();
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(toggle).toHaveFocus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(first).toHaveFocus();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(toggle).toHaveFocus();
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(document.body).not.toHaveClass('menu-open');
  });

  it('keeps the current language when a translation fails and uses the latest route when a retry resolves', async () => {
    const english = { ...FALLBACK_HOME_ZH, locale: 'en', blocks: [FALLBACK_HOME_ZH.hero!] };
    let respond!: (response: Response) => void;
    const pending = new Promise<Response>((resolve) => { respond = resolve; });
    vi.stubGlobal('fetch', vi.fn().mockRejectedValueOnce(new Error('offline')).mockReturnValueOnce(pending));
    renderSite('/about');
    const toggle = screen.getByRole('button', { name: 'EN' });
    fireEvent.click(toggle);
    expect(await screen.findByText(/语言内容暂时无法加载/)).toBeInTheDocument();
    expect(document.documentElement.lang).toBe('zh-CN');
    fireEvent.click(screen.getByText('首页'));
    fireEvent.click(toggle);
    fireEvent.click(screen.getByRole('link', { name: '产品与能力' }));
    respond(Response.json({ ok: true, data: english }));
    await waitFor(() => expect(document.documentElement.lang).toBe('en'));
    expect(screen.getByRole('button', { name: 'Next scene' })).toBeInTheDocument();
    expect(screen.queryByText('404')).not.toBeInTheDocument();
  });
});
