import { useState, type FormEvent } from 'react';
import { AdminApiError, login } from './api';
import type { AdminUser } from './types';

export function AdminLogin({ onSuccess, notice }: { notice?: string; onSuccess: (token: string, user: AdminUser) => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    setError('');
    try {
      const result = await login(email, password);
      onSuccess(result.token, result.user);
    } catch (caught) {
      setError(caught instanceof AdminApiError ? caught.message : '登录失败，请稍后重试。');
    } finally {
      setSubmitting(false);
    }
  };

  return <main className="cms-login-page">
    <section className="cms-login-card">
      <p className="cms-kicker">GUANZHI ORIENTAL · CMS</p>
      <h1>观止东方管理后台</h1>
      <p>管理双语内容、媒体与合作线索。</p>
      {notice && !error && <div className="cms-alert is-success" role="status">{notice}</div>}
      {error && <div className="cms-alert is-error" role="alert">{error}</div>}
      <form onSubmit={submit}>
        <label className="cms-field">
          <span>登录邮箱</span>
          <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="username" required maxLength={254} />
        </label>
        <label className="cms-field">
          <span>密码</span>
          <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="current-password" required minLength={8} maxLength={200} />
        </label>
        <button className="cms-primary-button" type="submit" disabled={submitting}>{submitting ? '正在登录…' : '登录并进入编辑器'}</button>
      </form>
    </section>
  </main>;
}
