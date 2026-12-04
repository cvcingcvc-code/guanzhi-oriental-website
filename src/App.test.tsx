import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import App from './App';
import { FALLBACK_HOME_ZH, type HomeContent } from './content/public-content';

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
