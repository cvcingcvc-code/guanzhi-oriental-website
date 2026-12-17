import { useEffect, useState } from 'react';
import type { ContentLocale } from '../content/public-content';

const labels = {
  'zh-CN': { copy: '复制邮箱', copied: '已复制邮箱', failed: '请手动复制邮箱地址' },
  en: { copy: 'Copy email address', copied: 'Email address copied', failed: 'Please copy the address manually' },
};

export function ContactEmail({ email, locale }: { email: string; locale: ContentLocale }) {
  const [result, setResult] = useState<'copied' | 'failed'>();
  const text = labels[locale];

  useEffect(() => {
    if (!result) return;
    const timer = window.setTimeout(() => setResult(undefined), 4000);
    return () => window.clearTimeout(timer);
  }, [result]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(email);
      setResult('copied');
    } catch {
      setResult('failed');
    }
  }

  return (
    <div className="email-address">
      <a className="contact-email" href={`mailto:${email}`}>{email}</a>
      <button type="button" aria-label={text.copy} title={text.copy} onClick={copy}>
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
          <rect x="8" y="8" width="12" height="13" rx="2" />
          <path d="M15 5V4a1 1 0 0 0-1-1H5a2 2 0 0 0-2 2v10a1 1 0 0 0 1 1h1" />
        </svg>
      </button>
      <span role="status">{result && text[result]}</span>
    </div>
  );
}
