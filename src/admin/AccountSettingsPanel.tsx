import { FormEvent, useEffect, useState } from 'react';
import {
  AdminApiError,
  changePassword,
  createAdminUser,
  loadAdminSettings,
  loadAdminUsers,
  saveAdminSetting,
  updateAdminUser,
  type AdminUserItem,
} from './api';
import type { AdminUser } from './types';

export function AccountSettingsPanel({
  token,
  user,
  onUnauthorized,
  onPasswordChanged,
}: {
  token: string;
  user: AdminUser;
  onUnauthorized: () => void;
  onPasswordChanged: () => void;
}) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [pwSaving, setPwSaving] = useState(false);
  const [pwError, setPwError] = useState('');

  const [contactEmail, setContactEmail] = useState('');
  const [brandZh, setBrandZh] = useState('');
  const [brandEn, setBrandEn] = useState('');
  const [legalZh, setLegalZh] = useState('');
  const [legalEn, setLegalEn] = useState('');
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [settingsNotice, setSettingsNotice] = useState('');
  const [settingsError, setSettingsError] = useState('');

  const [usersList, setUsersList] = useState<AdminUserItem[]>([]);
  const [newEmail, setNewEmail] = useState('');
  const [newName, setNewName] = useState('');
  const [newUserPassword, setNewUserPassword] = useState('');
  const [newRole, setNewRole] = useState<'ADMIN' | 'EDITOR'>('EDITOR');
  const [userNotice, setUserNotice] = useState('');
  const [userError, setUserError] = useState('');
  const [userSubmitting, setUserSubmitting] = useState(false);

  const isAdmin = user.role === 'ADMIN';

  useEffect(() => {
    let active = true;
    loadAdminSettings(token)
      .then((rows) => {
        if (!active) return;
        const map = new Map(rows.map((r) => [r.key, r.value]));
        const emailVal = map.get('contact.email');
        if (typeof emailVal === 'string') setContactEmail(emailVal);
        const brandVal = map.get('brand.name') as Record<string, string> | undefined;
        if (brandVal && typeof brandVal === 'object') {
          setBrandZh(brandVal['zh-CN'] ?? '');
          setBrandEn(brandVal.en ?? '');
        }
        const legalVal = map.get('company.legalName') as Record<string, string> | undefined;
        if (legalVal && typeof legalVal === 'object') {
          setLegalZh(legalVal['zh-CN'] ?? '');
          setLegalEn(legalVal.en ?? '');
        }
      })
      .catch((caught) => {
        if (caught instanceof AdminApiError && caught.status === 401) onUnauthorized();
      });

    if (isAdmin) {
      loadAdminUsers(token)
        .then((items) => { if (active) setUsersList(items); })
        .catch((caught) => {
          if (caught instanceof AdminApiError && caught.status === 401) onUnauthorized();
        });
    }
    return () => { active = false; };
  }, [token, isAdmin]);

  const submitPassword = async (event: FormEvent) => {
    event.preventDefault();
    if (new TextEncoder().encode(newPassword).length > 72) {
      setPwError('新密码按 UTF-8 编码不能超过 72 字节。');
      return;
    }
    setPwSaving(true);
    setPwError('');
    try {
      await changePassword(token, currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      onPasswordChanged();
    } catch (caught) {
      if (caught instanceof AdminApiError && caught.status === 401 && caught.message === '请先登录') {
        onUnauthorized();
        return;
      }
      setPwError(caught instanceof Error ? caught.message : '修改密码失败');
    } finally {
      setPwSaving(false);
    }
  };

  const submitSettings = async (event: FormEvent) => {
    event.preventDefault();
    if (!isAdmin) return;
    setSettingsSaving(true);
    setSettingsNotice('');
    setSettingsError('');
    try {
      if (contactEmail.trim()) {
        await saveAdminSetting(token, 'contact.email', contactEmail.trim());
      }
      if (brandZh.trim()) {
        await saveAdminSetting(token, 'brand.name', {
          'zh-CN': brandZh.trim(),
          ...(brandEn.trim() ? { en: brandEn.trim() } : {}),
        });
      }
      if (legalZh.trim()) {
        await saveAdminSetting(token, 'company.legalName', {
          'zh-CN': legalZh.trim(),
          ...(legalEn.trim() ? { en: legalEn.trim() } : {}),
        });
      }
      setSettingsNotice('站点基础设置已保存并立即生效。');
    } catch (caught) {
      if (caught instanceof AdminApiError && caught.status === 401) {
        onUnauthorized();
        return;
      }
      setSettingsError(caught instanceof Error ? caught.message : '保存站点设置失败');
    } finally {
      setSettingsSaving(false);
    }
  };

  const submitCreateUser = async (event: FormEvent) => {
    event.preventDefault();
    if (!isAdmin) return;
    if (new TextEncoder().encode(newUserPassword).length > 72) {
      setUserError('初始密码按 UTF-8 编码不能超过 72 字节。');
      return;
    }
    setUserSubmitting(true);
    setUserNotice('');
    setUserError('');
    try {
      const created = await createAdminUser(token, {
        email: newEmail.trim(),
        displayName: newName.trim(),
        password: newUserPassword,
        role: newRole,
      });
      setUsersList((prev) => [created, ...prev]);
      setNewEmail('');
      setNewName('');
      setNewUserPassword('');
      setUserNotice(`已创建后台账号：${created.email}`);
    } catch (caught) {
      if (caught instanceof AdminApiError && caught.status === 401) {
        onUnauthorized();
        return;
      }
      setUserError(caught instanceof Error ? caught.message : '创建账号失败');
    } finally {
      setUserSubmitting(false);
    }
  };

  const toggleUserActive = async (item: AdminUserItem) => {
    setUserNotice('');
    setUserError('');
    try {
      const updated = await updateAdminUser(token, item.id, { active: !item.active });
      if (item.id === user.id && !updated.active) {
        onUnauthorized();
        return;
      }
      setUsersList((prev) => prev.map((u) => (u.id === updated.id ? { ...u, active: updated.active } : u)));
      setUserNotice(`账号 ${updated.email} 已${updated.active ? '启用' : '停用'}。`);
    } catch (caught) {
      if (caught instanceof AdminApiError && caught.status === 401) return onUnauthorized();
      setUserError(caught instanceof Error ? caught.message : '更新账号状态失败');
    }
  };

  return (
    <main className="cms-subpage">
      {/* 1. 当前账号修改密码 */}
      <section className="cms-editor-panel">
        <header className="cms-section-head">
          <div>
            <p>SECURITY / PASSWORD</p>
            <h2>修改当前账号密码</h2>
          </div>
          <span className="cms-status-badge">{user.email} · {user.role}</span>
        </header>
        {pwError && <div className="cms-alert is-error" role="alert">{pwError}</div>}
        <form className="cms-block-form" onSubmit={(event) => void submitPassword(event)}>
          <div className="cms-field-grid">
            <label className="cms-field">
              <span>当前密码 <b>*</b></span>
              <input
                type="password"
                autoComplete="current-password"
                required
                minLength={8}
                maxLength={200}
                value={currentPassword}
                onChange={(event) => setCurrentPassword(event.target.value)}
              />
            </label>
            <label className="cms-field">
              <span>新密码（至少 12 位，最多 72 字节） <b>*</b></span>
              <input
                type="password"
                autoComplete="new-password"
                required
                minLength={12}
                maxLength={200}
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
              />
            </label>
          </div>
          <div>
            <button
              type="submit"
              className="cms-primary-button"
              disabled={pwSaving || currentPassword.length < 8 || newPassword.length < 12}
            >
              {pwSaving ? '正在更新…' : '更新密码'}
            </button>
          </div>
        </form>
      </section>

      {/* 2. 站点公开设置（仅管理员可修改） */}
      {isAdmin && (
        <section className="cms-editor-panel">
          <header className="cms-section-head">
            <div>
              <p>SITE / SETTINGS</p>
              <h2>站点全局设置</h2>
            </div>
            <span className="cms-status-badge published">仅管理员可编辑</span>
          </header>
          {settingsNotice && <div className="cms-alert is-success" role="status">{settingsNotice}</div>}
          {settingsError && <div className="cms-alert is-error" role="alert">{settingsError}</div>}
          <form className="cms-block-form" onSubmit={(event) => void submitSettings(event)}>
            <label className="cms-field">
              <span>对外联系邮箱</span>
              <input
                type="email"
                maxLength={254}
                value={contactEmail}
                onChange={(event) => setContactEmail(event.target.value)}
              />
            </label>
            <div className="cms-field-grid">
              <label className="cms-field">
                <span>品牌名称（中文）</span>
                <input maxLength={200} value={brandZh} onChange={(event) => setBrandZh(event.target.value)} />
              </label>
              <label className="cms-field">
                <span>品牌名称（英文）</span>
                <input maxLength={200} value={brandEn} onChange={(event) => setBrandEn(event.target.value)} />
              </label>
            </div>
            <div className="cms-field-grid">
              <label className="cms-field">
                <span>运营主体名称（中文）</span>
                <input maxLength={200} value={legalZh} onChange={(event) => setLegalZh(event.target.value)} />
              </label>
              <label className="cms-field">
                <span>运营主体名称（英文）</span>
                <input maxLength={200} value={legalEn} onChange={(event) => setLegalEn(event.target.value)} />
              </label>
            </div>
            <div>
              <button type="submit" className="cms-primary-button" disabled={settingsSaving}>
                {settingsSaving ? '正在保存…' : '保存站点设置'}
              </button>
            </div>
          </form>
        </section>
      )}

      {/* 3. 后台账号管理（仅管理员可见） */}
      {isAdmin && (
        <section className="cms-editor-panel">
          <header className="cms-section-head">
            <div>
              <p>ADMIN / ACCOUNTS</p>
              <h2>后台账号管理</h2>
            </div>
          </header>
          {userNotice && <div className="cms-alert is-success" role="status">{userNotice}</div>}
          {userError && <div className="cms-alert is-error" role="alert">{userError}</div>}

          <div className="cms-user-table">
            {usersList.map((item) => (
              <div key={item.id} className="cms-user-row">
                <div>
                  <strong>{item.displayName}</strong>
                  <small>{item.email} · {item.role} · {item.active ? '启用中' : '已停用'}</small>
                </div>
                <button
                  type="button"
                  className="cms-secondary-button"
                  onClick={() => void toggleUserActive(item)}
                >
                  {item.active ? '停用' : '启用'}
                </button>
              </div>
            ))}
          </div>

          <form className="cms-block-form cms-create-user-form" onSubmit={(event) => void submitCreateUser(event)}>
            <h3>新增后台账号</h3>
            <div className="cms-field-grid">
              <label className="cms-field">
                <span>登录邮箱 <b>*</b></span>
                <input type="email" required maxLength={254} value={newEmail} onChange={(e) => setNewEmail(e.target.value)} />
              </label>
              <label className="cms-field">
                <span>显示名称 <b>*</b></span>
                <input required minLength={2} maxLength={80} value={newName} onChange={(e) => setNewName(e.target.value)} />
              </label>
              <label className="cms-field">
                <span>初始密码（至少 12 位，最多 72 字节） <b>*</b></span>
                <input type="password" required minLength={12} maxLength={200} value={newUserPassword} onChange={(e) => setNewUserPassword(e.target.value)} />
              </label>
              <label className="cms-field">
                <span>角色权限</span>
                <select value={newRole} onChange={(e) => setNewRole(e.target.value as 'ADMIN' | 'EDITOR')}>
                  <option value="EDITOR">EDITOR（编辑草稿与查看线索）</option>
                  <option value="ADMIN">ADMIN（发布上线与全局管控）</option>
                </select>
              </label>
            </div>
            <div>
              <button type="submit" className="cms-primary-button" disabled={userSubmitting}>
                {userSubmitting ? '正在创建…' : '创建账号'}
              </button>
            </div>
          </form>
        </section>
      )}
    </main>
  );
}
