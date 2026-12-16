import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { PasswordInput } from '../components/PasswordInput';
import { PasswordRequirements } from '../components/PasswordRequirements';

afterEach(cleanup);

function Harness({ error, onBlur }: { error?: string; onBlur?: () => void }) {
  const [value, setValue] = useState('');
  return (
    <PasswordInput
      id="new-pw"
      label="Mật khẩu mới"
      value={value}
      onChange={setValue}
      onBlur={onBlur}
      autoComplete="new-password"
      error={error}
      describedBy="new-pw-hint"
    />
  );
}

describe('PasswordInput', () => {
  it('has a visible label bound to the field and the right autocomplete', () => {
    render(<Harness />);
    const input = screen.getByLabelText('Mật khẩu mới');
    expect(input).toHaveAttribute('type', 'password');
    expect(input).toHaveAttribute('autocomplete', 'new-password');
    expect(input).toHaveAttribute('id', 'new-pw');
  });

  it('toggles the visibility with a pressed button named for its next action', () => {
    render(<Harness />);
    const input = screen.getByLabelText('Mật khẩu mới');
    const show = screen.getByRole('button', { name: 'Hiện mật khẩu' });
    expect(show).toHaveAttribute('aria-pressed', 'false');
    expect(show).toHaveAttribute('type', 'button');

    fireEvent.click(show);

    expect(input).toHaveAttribute('type', 'text');
    const hide = screen.getByRole('button', { name: 'Ẩn mật khẩu' });
    expect(hide).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(hide);
    expect(input).toHaveAttribute('type', 'password');
  });

  it('reports typing and blur to the parent without altering the text (paste friendly)', () => {
    const onBlur = vi.fn();
    render(<Harness onBlur={onBlur} />);
    const input = screen.getByLabelText('Mật khẩu mới') as HTMLInputElement;

    fireEvent.change(input, { target: { value: '  Giữ nguyên khoảng trắng  ' } });
    fireEvent.blur(input);

    expect(input.value).toBe('  Giữ nguyên khoảng trắng  ');
    expect(onBlur).toHaveBeenCalledTimes(1);
  });

  it('shows no error state without an error', () => {
    render(<Harness />);
    const input = screen.getByLabelText('Mật khẩu mới');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(input).not.toHaveAttribute('aria-invalid', 'true');
    expect(input.getAttribute('aria-describedby')).toBe('new-pw-hint');
  });

  it('renders the error as an alert, marks the field invalid and links the message to it', () => {
    render(<Harness error="Mật khẩu quá phổ biến, hãy chọn mật khẩu khác." />);
    const input = screen.getByLabelText('Mật khẩu mới');
    const alert = screen.getByRole('alert');

    expect(alert).toHaveTextContent('Mật khẩu quá phổ biến, hãy chọn mật khẩu khác.');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    const describedBy = (input.getAttribute('aria-describedby') ?? '').split(' ');
    expect(describedBy).toContain('new-pw-hint');
    expect(describedBy).toContain(alert.id);
    expect(alert.id).not.toBe('');
  });

  it('forwards the input ref so a parent can focus the field', () => {
    let node: HTMLInputElement | null = null;
    render(
      <PasswordInput
        id="cur"
        label="Mật khẩu hiện tại"
        value=""
        onChange={() => {}}
        autoComplete="current-password"
        inputRef={(el) => {
          node = el;
        }}
      />,
    );
    expect(node).toBe(screen.getByLabelText('Mật khẩu hiện tại'));
  });
});

describe('PasswordRequirements', () => {
  const items = () => within(screen.getByRole('list')).getAllByRole('listitem');

  it('lists the four rules', () => {
    render(<PasswordRequirements password="" />);
    expect(items()).toHaveLength(4);
  });

  it('marks the length rule unmet for a short password and the others met', () => {
    render(<PasswordRequirements password="abc" />);
    const [length, common, email, current] = items();
    expect(length).toHaveAttribute('data-met', 'false');
    expect(length).toHaveTextContent('Chưa đạt');
    for (const item of [common, email, current]) {
      expect(item).toHaveAttribute('data-met', 'true');
      expect(item).toHaveTextContent('Đạt');
    }
  });

  it('marks all four met for a valid password', () => {
    render(<PasswordRequirements password="Khac-Mat-Khau-9" email="nguoi@acme.vn" current="Mat-Khau-Cu-1" />);
    for (const item of items()) expect(item).toHaveAttribute('data-met', 'true');
  });

  it('marks the rules that depend on the account unmet when they break', () => {
    render(<PasswordRequirements password="12345678" email="12345678" current="12345678" />);
    const [length, common, email, current] = items();
    expect(length).toHaveAttribute('data-met', 'true');
    expect(common).toHaveAttribute('data-met', 'false');
    expect(email).toHaveAttribute('data-met', 'false');
    expect(current).toHaveAttribute('data-met', 'false');
  });

  it('shows nothing as met before anything is typed', () => {
    render(<PasswordRequirements password="" />);
    for (const item of items()) expect(item).toHaveAttribute('data-met', 'false');
  });

  it('says met or not met in text for screen readers, and is not a live region', () => {
    render(<PasswordRequirements password="abc" />);
    const list = screen.getByRole('list');
    expect(list.closest('[aria-live]')).toBeNull();
    expect(list).not.toHaveAttribute('aria-live');
    for (const item of items()) expect(item.textContent).toMatch(/(Chưa đạt|Đạt)/);
  });
});
