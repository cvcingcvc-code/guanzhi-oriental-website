import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { BlockEditor } from './BlockEditor';
import { MediaField } from './EditorFields';
import type { AdminMediaAsset, HeroBlock } from './types';

beforeAll(() => {
  // jsdom has the dialog element but does not implement its browser methods.
  HTMLDialogElement.prototype.showModal ??= function () { this.open = true; };
  HTMLDialogElement.prototype.close ??= function () { this.open = false; };
});
afterEach(cleanup);

const video: AdminMediaAsset = {
  id: 'video', name: 'canal.mp4', url: '/uploads/canal.mp4', mimeType: 'video/mp4',
  width: null, height: null, category: 'video', size: 1440, createdAt: '2026-01-01',
  alt: { 'zh-CN': '水巷' }, usage: { referenced: false, deletable: true },
};
const media = {
  fallbackUrl: '/intro.mp4', alt: { 'zh-CN': '旧视频' },
  poster: { fallbackUrl: '/cover.webp', alt: { 'zh-CN': '已有封面' } },
};

it('删除标题行后原有强调位置跟随文字移动，移除强调行后取消强调', () => {
  const block: HeroBlock = {
    type: 'hero', contentStatus: 'approved', enabled: true, order: 10, eyebrow: '品牌',
    headingLines: ['第一行', '第二行', '第三行'], emphasisLine: 2,
    description: '说明', primaryCta: { label: '合作', action: 'inquiry', target: 'inquiry' }, media,
  };
  const onChange = vi.fn();
  render(<BlockEditor block={block} locale="zh-CN" assets={[]} mediaError="" onChange={onChange} onUpload={vi.fn()} />);
  expect(screen.getByRole('textbox', { name: '主标题行 第 1 项' })).toHaveValue('第一行');
  fireEvent.click(screen.getByRole('button', { name: '删除第 1 项' }));
  expect(onChange).toHaveBeenLastCalledWith({ ...block, headingLines: ['第二行', '第三行'], emphasisLine: 1 });
  fireEvent.click(screen.getByRole('button', { name: '删除第 3 项' }));
  expect(onChange).toHaveBeenLastCalledWith({ ...block, headingLines: ['第一行', '第二行'], emphasisLine: undefined });
});

it('从媒体库替换视频时保留原来配置的封面', async () => {
  const user = userEvent.setup();
  const onChange = vi.fn();
  render(<MediaField label="视频" kind="video" value={media} assets={[video]} mediaError="" onChange={onChange} onUpload={vi.fn()} />);
  await user.click(screen.getByText('从媒体库选择'));
  expect(screen.getByRole('dialog', { name: '选择视频' })).toBeVisible();
  await user.click(screen.getByRole('button', { name: /canal.mp4/ }));
  expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ assetId: video.id, poster: media.poster }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

it('关闭媒体库后晚到的上传响应不会更改草稿', async () => {
  const user = userEvent.setup();
  let finish!: (asset: AdminMediaAsset) => void;
  const pending = new Promise<AdminMediaAsset>((resolve) => { finish = resolve; });
  const onChange = vi.fn();
  const onUpload = vi.fn(() => pending);
  render(<MediaField label="视频" kind="video" value={media} assets={[]} mediaError="" onChange={onChange} onUpload={onUpload} />);
  await user.click(screen.getByText('从媒体库选择'));
  await user.upload(screen.getByLabelText('选择视频文件'), new File(['file'], 'canal.mp4', { type: 'video/mp4' }));
  await user.type(screen.getByRole('dialog').querySelector('input[type=text]')!, '水巷');
  await user.click(screen.getByRole('button', { name: '上传并选择' }));
  expect(onUpload).toHaveBeenCalledTimes(1);
  await user.click(screen.getByRole('button', { name: '关闭媒体选择器' }));
  await act(async () => { finish(video); });
  expect(onChange).not.toHaveBeenCalled();
});
