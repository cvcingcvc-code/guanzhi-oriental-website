import { useEffect, useState } from 'react';
import { AdminApiError, getMe } from './api';
import { AccountSettingsPanel } from './AccountSettingsPanel';
import { AdminLogin } from './Login';
import { HomepageEditor } from './HomepageEditor';
import { InquiriesPanel } from './InquiriesPanel';
import type { AdminUser } from './types';
import './admin.css';

const TOKEN_KEY = 'guanzhi.cms.token';
type AdminModule = 'homepage' | 'inquiries' | 'account';

export default function AdminApp() {
  const [token, setToken] = useState(() => sessionStorage.getItem(TOKEN_KEY) ?? '');
  // A refreshed tab must obtain the role and identity again from the signed
  // token before rendering the editor.
  const [user, setUser] = useState<AdminUser | null>(null);
  const [validating, setValidating] = useState(Boolean(token));
  const [loginNotice, setLoginNotice] = useState('');
  const [validationError, setValidationError] = useState('');
  const [activeModule, setActiveModule] = useState<AdminModule>('homepage');
  const [homepageDirty, setHomepageDirty] = useState(false);

  const signIn = (nextToken: string, nextUser: AdminUser) => {
    setLoginNotice('');
    sessionStorage.setItem(TOKEN_KEY, nextToken);
    setToken(nextToken);
    setUser(nextUser);
    setActiveModule('homepage');
    setHomepageDirty(false);
    setValidating(false);
    setValidationError('');
  };

  const signOut = () => {
    sessionStorage.removeItem(TOKEN_KEY);
    setToken('');
    setUser(null);
    setHomepageDirty(false);
    setValidating(false);
    setValidationError('');
  };

  const switchModule = (target: AdminModule) => {
    if (target === activeModule) return;
    if (activeModule === 'homepage' && homepageDirty && !window.confirm('仍有未保存的首页修改。确定切换页面并放弃这些修改吗？')) {
      return;
    }
    setActiveModule(target);
  };

  const validateSession = async (candidateToken: string) => {
    setValidating(true);
    setValidationError('');
    try {
      const verifiedUser = await getMe(candidateToken);
      setUser(verifiedUser);
    } catch (caught) {
      if (caught instanceof AdminApiError && (caught.status === 0 || caught.status >= 500)) {
        setValidationError(caught.message);
      } else {
        sessionStorage.removeItem(TOKEN_KEY);
        setToken('');
        setUser(null);
      }
    } finally {
      setValidating(false);
    }
  };

  useEffect(() => {
    if (token) void validateSession(token);
  }, []);

  if (token && validating) return <main className="cms-loading"><span className="cms-spinner" />正在验证管理会话…</main>;

  if (token && validationError) return <main className="cms-fatal">
    <p className="cms-kicker">HOMEPAGE CMS</p>
    <h1>暂时无法验证会话</h1>
    <div className="cms-alert is-error" role="alert">{validationError}</div>
    <button className="cms-primary-button" type="button" onClick={() => void validateSession(token)}>重试</button>
    <button className="cms-subtle-button" type="button" onClick={signOut}>返回登录</button>
  </main>;

  if (!token || !user) {
    return <AdminLogin onSuccess={signIn} notice={loginNotice} />;
  }

  const moduleNav = (
    <nav className="cms-module-tabs" aria-label="后台功能切换">
      <button type="button" aria-pressed={activeModule === 'homepage'} onClick={() => switchModule('homepage')}>首页内容</button>
      <button type="button" aria-pressed={activeModule === 'inquiries'} onClick={() => switchModule('inquiries')}>合作线索</button>
      <button type="button" aria-pressed={activeModule === 'account'} onClick={() => switchModule('account')}>账号与设置</button>
    </nav>
  );

  if (activeModule === 'homepage') {
    return (
      <HomepageEditor
        token={token}
        user={user}
        onLogout={signOut}
        moduleNav={moduleNav}
        onDirtyChange={setHomepageDirty}
      />
    );
  }

  return (
    <div className="cms-shell is-single-column">
      <header className="cms-topbar">
        <div><span>观止东方</span><small>ADMIN CONSOLE</small></div>
        {moduleNav}
        <div className="cms-top-actions">
          <a className="cms-secondary-button" href="/" target="_blank" rel="noreferrer">查看官网 ↗</a>
          <span className="cms-user">{user.displayName}<small>{user.role}</small></span>
          <button type="button" className="cms-text-button" onClick={signOut}>退出</button>
        </div>
      </header>
      {activeModule === 'inquiries' ? (
        <InquiriesPanel token={token} onUnauthorized={signOut} />
      ) : (
        <AccountSettingsPanel token={token} user={user} onUnauthorized={signOut} onPasswordChanged={() => {
          signOut();
          setLoginNotice('密码已更新，所有会话均已失效。请使用新密码登录。');
        }} />
      )}
    </div>
  );
}
