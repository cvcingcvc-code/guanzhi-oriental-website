import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { InquiryDialog } from './InquiryDialog';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function Harness() {
  const [open, setOpen] = useState(false);
  const [trigger, setTrigger] = useState<HTMLElement | null>(null);
  return <><button onClick={(event) => { setTrigger(event.currentTarget); setOpen(true); }}>Open</button><InquiryDialog locale="en" email="hello@example.com" open={open} onClose={() => setOpen(false)} returnFocus={trigger} /></>;
}

describe('InquiryDialog accessibility', () => {
  it('moves focus in, traps it, closes with Escape and restores focus', async () => {
    const user = userEvent.setup(); render(<Harness />);
    const trigger = screen.getByRole('button', { name: 'Open' }); await user.click(trigger);
    const close = screen.getAllByRole('button', { name: 'Close partnership inquiry' })[1]!;
    await new Promise((resolve) => requestAnimationFrame(resolve));
    expect(close).toHaveFocus();
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(screen.getByRole('button', { name: /Send inquiry/ })).toHaveFocus();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(trigger).toHaveFocus();
  });
});

describe('InquiryDialog validation', () => {
  it('validates fields on blur and on submit', async () => {
    const user = userEvent.setup();
    render(<InquiryDialog locale="zh-CN" email="hello@example.com" open={true} onClose={() => {}} returnFocus={null} />);

    // 1. 测试单字段 blur 验证
    const nameInput = screen.getByPlaceholderText('姓名');
    await user.type(nameInput, 'A');
    await user.tab(); // 触发 blur
    expect(screen.getByText('姓名至少 2 个字符，不超过 80 个。')).toBeInTheDocument();

    // 2. 测试输入合规后错误清除
    await user.type(nameInput, 'BC');
    expect(screen.queryByText('姓名至少 2 个字符，不超过 80 个。')).not.toBeInTheDocument();

    // 3. 测试空表单直接点击提交触发全部必填项校验
    const submitBtn = screen.getByRole('button', { name: /提交合作意向/ });
    await user.click(submitBtn);

    expect(screen.getByText('机构名称至少 2 个字符，不超过 160 个。')).toBeInTheDocument();
    expect(screen.getByText('请输入有效的邮箱地址。')).toBeInTheDocument();
    expect(screen.getByText('请至少用 6 个字符说明合作需求。')).toBeInTheDocument();
  });
});

function fillInquiry() {
  fireEvent.change(screen.getByPlaceholderText('Name'), { target: { value: 'Test Visitor' } });
  fireEvent.change(screen.getByPlaceholderText('Company / organisation'), { target: { value: 'Test Studio' } });
  fireEvent.change(screen.getByPlaceholderText('name@example.com'), { target: { value: 'visitor@example.com' } });
  fireEvent.change(screen.getByPlaceholderText(/Destination/), { target: { value: 'Test project notes' } });
}

describe('Inquiry privacy and retry', () => {
  it('focuses the first invalid field and associates the error with its input', () => {
    render(<Harness />);
    fireEvent.click(screen.getByText('Open'));
    fireEvent.click(screen.getByRole('button', { name: 'Send inquiry' }));
    const first = screen.getByPlaceholderText('Name');
    expect(first).toHaveFocus();
    expect(first).toHaveAttribute('aria-invalid', 'true');
    expect(first).toHaveAccessibleDescription('Name must be between 2 and 80 characters.');
    fireEvent.change(first, { target: { value: 'Valid name' } });
    expect(first).not.toHaveAttribute('aria-describedby');
  });

  it('allows retries after errors and drops private fields when closed', async () => {
    const request = vi.fn()
      .mockResolvedValueOnce(Response.json({ ok: false }, { status: 429 }))
      .mockResolvedValueOnce(Response.json({ ok: true }, { status: 201 }));
    vi.stubGlobal('fetch', request);
    render(<Harness />);
    fireEvent.click(screen.getByText('Open'));
    fillInquiry();
    fireEvent.click(screen.getByRole('button', { name: 'Send inquiry' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/Too many submissions/);
    expect(screen.getByPlaceholderText('Name')).toHaveValue('Test Visitor');
    fireEvent.click(screen.getByRole('button', { name: 'Send inquiry' }));
    expect(await screen.findByText('Your inquiry has been received.')).toBeInTheDocument();
    expect(request).toHaveBeenCalledTimes(2);
    const payload = JSON.parse(request.mock.calls[1]![1].body);
    expect(payload).toMatchObject({ locale: 'en', message: 'Test project notes', intent: 'custom-rd', website: '' });
    expect(payload.sourceUrl).toEqual(location.origin + location.pathname);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('prevents duplicate sends, aborts in-flight requests and resets the form when reopened', () => {
    const request = vi.fn().mockImplementation((_url, options) => new Promise((_resolve, reject) => {
      options.signal.addEventListener('abort', () => reject(options.signal.reason));
    }));
    vi.stubGlobal('fetch', request);
    render(<Harness />);
    const trigger = screen.getByText('Open');
    fireEvent.click(trigger);
    fillInquiry();
    const form = screen.getByRole('button', { name: 'Send inquiry' }).closest('form')!;
    fireEvent.submit(form);
    fireEvent.submit(form);
    expect(request).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(request.mock.calls[0]![1].signal.aborted).toBe(true);
    fireEvent.click(trigger);
    expect(screen.getByPlaceholderText('Name')).toHaveValue('');
    expect(screen.getByPlaceholderText(/Destination/)).toHaveValue('');
    expect(screen.getByText('0 / 2000')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send inquiry' })).toBeEnabled();
  });
});
