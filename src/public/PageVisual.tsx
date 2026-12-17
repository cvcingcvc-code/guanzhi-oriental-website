import { useEffect, useRef, useState } from 'react';
import type { ContentLocale, PublicMediaReference } from '../content/public-content';
import type { PublicRoute } from './page-model';

export const pageImages = {
  '/': '/images/client-design/chapter-1.webp',
  '/about': '/images/client-design/chapter-2.webp',
  '/capabilities': '/images/client-design/chapter-3.webp',
  '/into-jiangnan': '/images/client-design/chapter-5.webp',
  '/partners': '/images/client-design/chapter-7.webp',
  '/contact': '/images/client-design/chapter-8.webp',
} as const satisfies Record<PublicRoute, string>;

export function chapterVariant(path: PublicRoute, width: number) {
  return pageImages[path].replace('/chapter-', '/responsive/chapter-').replace('.webp', `-${width}.webp`);
}

// Sizes include the horizontal area cropped by object-fit: cover.
function chapterSources(path: PublicRoute, framed: boolean) {
  const widths = [640, 1280];
  if (path === '/' || path === '/into-jiangnan' || path === '/contact') widths.push(1920);
  const sources = widths.map((width) => `${chapterVariant(path, width)} ${width}w`);
  if (!framed) sources.push(`${pageImages[path]} 3840w`);
  const sizes = framed ? '(max-width: 760px) min(138vw, 730px), min(72vw, 121vh)'
    : path === '/into-jiangnan' || path === '/contact' ? 'max(100vw, 148vh)'
    : path === '/about' ? '(max-width: 760px) 100vw, min(83vw, 1370px)'
    : '(max-width: 760px) 100vw, min(40vw, 660px)';
  return { srcSet: sources.join(', '), sizes };
}

const views = [
  { path: '/', 'zh-CN': '园林回廊', en: 'Garden corridor' },
  { path: '/capabilities', 'zh-CN': '书册装帧', en: 'Bookbinding' },
  { path: '/into-jiangnan', 'zh-CN': '水岸暮色', en: 'Waterside at dusk' },
] as const;

export function Arrow({ back = false }: { back?: boolean }) {
  return <svg aria-hidden="true" className={back ? 'arrow back' : 'arrow'} viewBox="0 0 28 14" width="28" height="14" fill="none">
    <path d="M1 7h25m-6-6 6 6-6 6" stroke="currentColor" strokeWidth="1.3" />
  </svg>;
}

export function PageImage({ path, media, locale, alt = '', framed = false }: {
  framed?: boolean;
  path: PublicRoute;
  media?: PublicMediaReference;
  locale: ContentLocale;
  alt?: string;
}) {
  const [failed, setFailed] = useState<string>();
  const [playing, setPlaying] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const asset = media?.assetId && failed !== media.url ? media : undefined;
  const isVideo = asset && (asset.mimeType?.startsWith('video/') || /\.mp4($|[?#])/i.test(asset.url));
  const reduced = typeof window === 'undefined' || window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  useEffect(() => {
    if (!isVideo) return;
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
    const stopMotion = () => { if (preference.matches) video.current?.pause(); };
    preference.addEventListener?.('change', stopMotion);
    return () => preference.removeEventListener?.('change', stopMotion);
  }, [isVideo]);

  const playLabel = locale === 'en' ? (playing ? 'Pause video' : 'Play video') : (playing ? '暂停视频' : '播放视频');
  return (
    <div className="page-visual">
      {isVideo && asset ? (
        <>
          <video
            key={asset.url}
            ref={video}
            className="page-visual-media"
            src={asset.url}
            poster={asset.poster?.url ?? chapterVariant(path, 1280)}
            aria-label={asset.alt}
            autoPlay={!reduced} muted loop playsInline
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onError={() => setFailed(asset.url)}
          />
          <button type="button" className="video-toggle" aria-label={playLabel}
            onClick={() => {
              if (video.current?.paused) void video.current.play().catch(() => setPlaying(false));
              else video.current?.pause();
            }}>
            {playing ? 'Ⅱ' : '▷'}
          </button>
        </>
      ) : (
        <img key={asset?.url ?? path} className="page-visual-media"
          {...(!asset && chapterSources(path, framed))}
          src={asset?.url ?? pageImages[path]} alt={asset?.alt ?? alt}
          decoding="async" onError={() => { if (asset) setFailed(asset.url); }} />
      )}
    </div>
  );
}

export function GardenWindow({ media, locale }: { media?: PublicMediaReference; locale: ContentLocale }) {
  const [index, setIndex] = useState(0);
  const touch = useRef<{ x: number; y: number } | null>(null);
  // A separately uploaded poster can be used before a custom video is ready.
  const selectedMedia = media?.assetId ? media : media?.poster;
  const custom = Boolean(selectedMedia?.assetId);
  const current = views[custom ? 0 : index]!;
  const change = (step: number) => setIndex((value) => (value + step + views.length) % views.length);
  const title = locale === 'en' ? 'Scenes of Jiangnan' : '江南取景';
  return (
    <figure className="garden-window" aria-label={title}
      onKeyDown={(event) => {
        if (custom) return;
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
        event.preventDefault();
        change(event.key === 'ArrowLeft' ? -1 : 1);
      }}>
      <div className="window-rim"
        onTouchStart={({ touches }) => {
          touch.current = !custom && touches.length === 1 ? { x: touches[0]!.clientX, y: touches[0]!.clientY } : null;
        }}
        onTouchCancel={() => { touch.current = null; }}
        onTouchEnd={({ changedTouches }) => {
          if (!touch.current || custom) return;
          const dx = changedTouches[0]!.clientX - touch.current.x;
          const dy = changedTouches[0]!.clientY - touch.current.y;
          if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy)) change(dx < 0 ? 1 : -1);
          touch.current = null;
        }}>
        <PageImage framed path={current.path} alt={current[locale]} media={selectedMedia} locale={locale} />
      </div>
      {!custom && <figcaption>
        <button type="button" aria-label={locale === 'en' ? 'Previous scene' : '上一景'} onClick={() => change(-1)}><Arrow back /></button>
        <span aria-live="polite" aria-atomic="true">
          <b>0{index + 1}<span className="scene-total"> / 0{views.length}</span></b> {current[locale]}
        </span>
        <button type="button" aria-label={locale === 'en' ? 'Next scene' : '下一景'} onClick={() => change(1)}><Arrow /></button>
      </figcaption>}
    </figure>
  );
}
