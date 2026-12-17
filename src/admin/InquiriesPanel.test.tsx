import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { InquiriesPanel } from './InquiriesPanel';

const row = (id: string) => ({
  id, name: id, email: id + '@example.test', organization: '测试机构', intent: 'other', status: 'NEW',
  locale: 'zh-CN', createdAt: '2026-01-01T00:00:00Z', notes: [],
});
const reply = (data: unknown, page = 1) => Response.json({ ok: true, data, meta: { page, pageSize: 2, total: 3 } });
const list = () => reply([row('Alice'), row('Bob')]);
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it('按线索保留未提交的备注，翻页后可以访问更多联系人', async () => {
  const user = userEvent.setup();
  const fetch = vi.fn()
    .mockResolvedValueOnce(list())
    .mockResolvedValueOnce(reply(row('Alice')))
    .mockResolvedValueOnce(reply(row('Bob')))
    .mockResolvedValueOnce(reply(row('Alice')))
    .mockResolvedValueOnce(reply([row('Chen')], 2));
  vi.stubGlobal('fetch', fetch);
  render(<InquiriesPanel token="test" onUnauthorized={vi.fn()} />);
  await user.click(await screen.findByRole('button', { name: /Alice/ }));
  await user.type(await screen.findByLabelText('内部跟进备注'), '仅属于 Alice');
  await user.click(screen.getByRole('button', { name: /Bob/ }));
  expect(await screen.findByLabelText('内部跟进备注')).toHaveValue('');
  await user.click(screen.getByRole('button', { name: /Alice/ }));
  expect(await screen.findByLabelText('内部跟进备注')).toHaveValue('仅属于 Alice');
  await user.click(screen.getByRole('button', { name: '下一页' }));
  expect(await screen.findByRole('button', { name: /Chen/ })).toBeVisible();
  expect(screen.queryByLabelText('内部跟进备注')).toBeNull();
  expect(fetch.mock.calls[fetch.mock.calls.length - 1]?.[0]).toContain('page=2');
  expect(screen.getByRole('button', { name: '下一页' })).toBeDisabled();
});

it('忽略晚到的旧详情，不会把跟进对象切回上一位联系人', async () => {
  const user = userEvent.setup();
  let resolve!: (response: Response) => void;
  const slow = new Promise<Response>((done) => { resolve = done; });
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(list()).mockReturnValueOnce(slow).mockResolvedValueOnce(reply(row('Bob'))));
  render(<InquiriesPanel token="test" onUnauthorized={vi.fn()} />);
  await user.click(await screen.findByRole('button', { name: /Alice/ }));
  await user.click(screen.getByRole('button', { name: /Bob/ }));
  expect(await screen.findByRole('heading', { name: /Bob/ })).toBeVisible();
  await act(async () => { resolve(reply(row('Alice'))); });
  expect(screen.getByRole('heading', { name: /Bob/ })).toBeVisible();
});
