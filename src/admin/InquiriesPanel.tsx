import { FormEvent, useEffect, useRef, useState } from 'react';
import {
  AdminApiError,
  addInquiryNote,
  downloadInquiriesCsv,
  loadInquiries,
  loadInquiryDetail,
  updateInquiryStatus,
  type AdminInquiryDetail,
  type AdminInquiryRow,
  type InquiryStatus,
} from './api';

const STATUS_LABELS: Record<InquiryStatus, string> = {
  NEW: '新线索',
  CONTACTED: '已联系',
  NEGOTIATING: '洽谈中',
  WON: '已签约',
  CLOSED: '已关闭',
};

const INTENT_LABELS: Record<string, string> = {
  'custom-rd': '委托研发',
  'co-production': '联合出品',
  licensing: '内容授权',
  'white-label': '白标产品',
  'per-group': '按团或按人结算',
  training: '培训与交付支持',
  other: '其他合作需求',
};

export function InquiriesPanel({ token, onUnauthorized }: { token: string; onUnauthorized: () => void }) {
  const [rows, setRows] = useState<AdminInquiryRow[]>([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [selected, setSelected] = useState<AdminInquiryDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const noteBody = selected ? noteDrafts[selected.id] ?? '' : '';
  const [pagination, setPagination] = useState({ page: 1, pageSize: 50, total: 0 });
  const [appliedSearch, setAppliedSearch] = useState('');
  const [changingStatus, setChangingStatus] = useState(false);
  const detailPanel = useRef<HTMLDivElement>(null);
  const activeRow = useRef<HTMLButtonElement | null>(null);
  const listRequest = useRef(0);
  const detailRequest = useRef(0);
  const [savingNote, setSavingNote] = useState(false);
  const [exporting, setExporting] = useState(false);

  const busy = changingStatus || savingNote;
  const lastPage = Math.max(1, Math.ceil(pagination.total / pagination.pageSize));

  const handleError = (caught: unknown) => {
    if (caught instanceof AdminApiError && caught.status === 401) {
      onUnauthorized();
      return;
    }
    setError(caught instanceof Error ? caught.message : '操作失败');
  };

  const fetchList = async (nextStatus = statusFilter, nextSearch = appliedSearch, page = 1) => {
    const requestId = ++listRequest.current;
    detailRequest.current++;
    setSelected(null);
    setDetailLoading(false);
    setLoading(true);
    setError('');
    setAppliedSearch(nextSearch);
    try {
      const list = await loadInquiries(token, { status: nextStatus || undefined, q: nextSearch || undefined, page });
      if (requestId !== listRequest.current) return;
      setRows(list.data);
      setPagination(list.meta);
    } catch (caught) {
      if (requestId !== listRequest.current) return;
      setRows([]);
      handleError(caught);
    } finally {
      if (requestId === listRequest.current) setLoading(false);
    }
  };

  useEffect(() => {
    void fetchList();
    return () => { listRequest.current++; detailRequest.current++; };
  }, [token]);

  useEffect(() => {
    if (!selected?.id || !window.matchMedia('(max-width: 900px)').matches) return;
    detailPanel.current?.focus({ preventScroll: true });
    detailPanel.current?.scrollIntoView({ block: 'start' });
  }, [selected?.id]);

  const openDetail = async (id: string) => {
    const requestId = ++detailRequest.current;
    setSelected(null);
    setDetailLoading(true);
    setError('');
    setNotice('');
    try {
      const detail = await loadInquiryDetail(token, id);
      if (requestId === detailRequest.current) setSelected(detail);
    } catch (caught) {
      if (requestId === detailRequest.current) handleError(caught);
    } finally {
      if (requestId === detailRequest.current) setDetailLoading(false);
    }
  };

  const handleStatusChange = async (nextStatus: InquiryStatus) => {
    if (!selected || busy) return;
    setChangingStatus(true);
    setError('');
    setNotice('');
    try {
      const updated = await updateInquiryStatus(token, selected.id, nextStatus);
      if (statusFilter && statusFilter !== updated.status) {
        const page = rows.length === 1 ? Math.max(1, pagination.page - 1) : pagination.page;
        await fetchList(statusFilter, appliedSearch, page);
      } else {
        setSelected({ ...selected, status: updated.status });
      }
      setRows((current) => current.map((item) => (item.id === updated.id ? { ...item, status: updated.status } : item)));
      setNotice(`线索状态已更新为「${STATUS_LABELS[nextStatus]}」。`);
    } catch (caught) {
      handleError(caught);
    } finally {
      setChangingStatus(false);
    }
  };

  const submitNote = async (event: FormEvent) => {
    event.preventDefault();
    if (!selected || busy || !noteBody.trim()) return;
    setSavingNote(true);
    setError('');
    setNotice('');
    try {
      const created = await addInquiryNote(token, selected.id, noteBody.trim());
      setSelected({ ...selected, notes: [created, ...selected.notes] });
      setNoteDrafts((current) => ({ ...current, [selected.id]: '' }));
      setNotice('已添加跟进备注。');
    } catch (caught) {
      handleError(caught);
    } finally {
      setSavingNote(false);
    }
  };

  const handleExport = async () => {
    setExporting(true);
    setError('');
    try {
      await downloadInquiriesCsv(token);
    } catch (caught) {
      handleError(caught);
    } finally {
      setExporting(false);
    }
  };

  return (
    <main className="cms-subpage">
      <section className="cms-editor-panel">
        <header className="cms-section-head">
          <div>
            <p>LEADS / INQUIRIES</p>
            <h2>合作线索管理</h2>
          </div>
          <button type="button" className="cms-secondary-button" disabled={exporting} onClick={() => void handleExport()}>
            {exporting ? '正在导出…' : '导出 CSV 报表'}
          </button>
        </header>

        <form
          className="cms-filter-bar"
          onSubmit={(event) => {
            event.preventDefault();
            if (!busy) void fetchList(statusFilter, search);
          }}
        >
          <select
            aria-label="按状态筛选"
            disabled={busy}
            value={statusFilter}
            onChange={(event) => {
              const next = event.target.value;
              setStatusFilter(next);
              void fetchList(next, search);
            }}
          >
            <option value="">全部状态</option>
            {(Object.keys(STATUS_LABELS) as InquiryStatus[]).map((key) => (
              <option key={key} value={key}>{STATUS_LABELS[key]}</option>
            ))}
          </select>
          <input
            aria-label="搜索姓名、机构或邮箱"
            placeholder="搜索姓名、机构或邮箱…"
            maxLength={100}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <button type="submit" disabled={busy} className="cms-primary-button">筛选</button>
        </form>

        {notice && <div className="cms-alert is-success" role="status">{notice}</div>}
        {error && <div className="cms-alert is-error" role="alert">{error}</div>}

        {loading ? (
          <div className="cms-empty-state">正在加载合作线索…</div>
        ) : rows.length === 0 ? (
          <div className="cms-empty-state">
            <strong>暂无符合条件的合作线索</strong>
            <p>官网访客提交合作咨询后将自动出现在此处。</p>
          </div>
        ) : (
          <div className="cms-inquiry-layout">
            <div className="cms-inquiry-browser">
              <nav className="cms-pagination" aria-label="线索分页">
                <button type="button" disabled={busy || pagination.page === 1}
                  onClick={() => void fetchList(statusFilter, appliedSearch, pagination.page - 1)}>上一页</button>
                <span aria-live="polite">{pagination.page} / {lastPage} · 共 {pagination.total} 条</span>
                <button type="button" disabled={busy || pagination.page >= lastPage}
                  onClick={() => void fetchList(statusFilter, appliedSearch, pagination.page + 1)}>下一页</button>
              </nav>
              <div className="cms-inquiry-list">
                {rows.map((row) => (
                  <button
                    type="button"
                    key={row.id}
                    disabled={busy}
                    aria-pressed={selected?.id === row.id}
                    className={`cms-inquiry-row${selected?.id === row.id ? ' is-selected' : ''}`}
                    onClick={(event) => {
                      activeRow.current = event.currentTarget;
                      void openDetail(row.id);
                    }}
                  >
                    <div className="cms-inquiry-row-top">
                      <strong>{row.name} · {row.organization}</strong>
                      <span className="cms-status-badge">{STATUS_LABELS[row.status] ?? row.status}</span>
                    </div>
                    <small>{INTENT_LABELS[row.intent] ?? row.intent} · {row.email} · {new Date(row.createdAt).toLocaleString('zh-CN')}</small>
                  </button>
                ))}
              </div>
            </div>

            <div className="cms-inquiry-detail" ref={detailPanel} tabIndex={-1} role="region" aria-label="线索详情">
              {detailLoading ? (
                <div className="cms-empty-state">正在读取详情…</div>
              ) : !selected ? (
                <div className="cms-empty-state">点击左侧线索查看完整留言与跟进记录</div>
              ) : (
                <div className="cms-block-form">
                  <button type="button" className="cms-text-button cms-back-to-inbox" disabled={busy}
                    onClick={() => {
                      activeRow.current?.focus({ preventScroll: true });
                      activeRow.current?.scrollIntoView({ block: 'center' });
                    }}>
                    ← 返回线索列表
                  </button>
                  <div className="cms-section-head">
                    <div>
                      <p>{INTENT_LABELS[selected.intent] ?? selected.intent}</p>
                      <h3>{selected.name}（{selected.organization}）</h3>
                    </div>
                    <select
                      aria-label="更新线索状态"
                      className="cms-inline-select"
                      disabled={busy}
                      value={selected.status}
                      onChange={(event) => void handleStatusChange(event.target.value as InquiryStatus)}
                    >
                      {(Object.keys(STATUS_LABELS) as InquiryStatus[]).map((key) => (
                        <option key={key} value={key}>{STATUS_LABELS[key]}</option>
                      ))}
                    </select>
                  </div>

                  <div className="cms-meta-kv">
                    <div><span>联系邮箱</span><strong>{selected.email}</strong></div>
                    <div><span>微信 / 电话</span><strong>{selected.contact || '—'}</strong></div>
                    <div><span>提交语言</span><strong>{selected.locale}</strong></div>
                    <div><span>提交时间</span><strong>{new Date(selected.createdAt).toLocaleString('zh-CN')}</strong></div>
                  </div>

                  <div className="cms-field">
                    <span>项目背景与需求留言</span>
                    <div className="cms-readonly-box">{selected.message || '（未填写留言）'}</div>
                  </div>

                  <form className="cms-note-form" onSubmit={(event) => void submitNote(event)}>
                    <label className="cms-field">
                      <span>内部跟进备注</span>
                      <textarea
                        rows={3}
                        maxLength={5000}
                        placeholder="记录沟通进展、需求要点或下次跟进安排…"
                        value={noteBody}
                        disabled={busy}
                        onChange={(event) => {
                          const value = event.target.value;
                          setNoteDrafts((current) => ({ ...current, [selected.id]: value }));
                        }}
                      />
                    </label>
                    <button type="submit" className="cms-primary-button" disabled={busy || !noteBody.trim()}>
                      {savingNote ? '正在保存…' : '添加备注'}
                    </button>
                  </form>

                  {selected.notes.length > 0 && (
                    <div className="cms-notes-list">
                      {selected.notes.map((note) => (
                        <article key={note.id} className="cms-note-card">
                          <small>{new Date(note.createdAt).toLocaleString('zh-CN')}</small>
                          <p>{note.body}</p>
                        </article>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </section>
    </main>
  );
}
