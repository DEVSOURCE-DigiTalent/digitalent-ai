import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AxiosError } from 'axios';
import { useLanguageStore } from '@/lib/i18n';
import { ChangePasswordCard } from '../components/ChangePasswordCard';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const state = vi.hoisted(() => ({
  mutateAsync: vi.fn(),
  isPending: false,
}));

vi.mock('@/hooks/use-platform', () => ({
  useChangePassword: () => ({ mutateAsync: state.mutateAsync, isPending: state.isPending }),
}));

const EMAIL = 'nguoi@acme.vn';
const CURRENT = 'Mat-Khau-Cu-1';
const NEXT = 'Khac-Mat-Khau-9';

function serverError(code: string, field: string, message: string) {
  return new AxiosError('Request failed', 'ERR_BAD_REQUEST', undefined, undefined, {
    status: 400,
    statusText: 'Bad Request',
    headers: {},
    config: {} as never,
    data: { success: false, message, data: null, errors: [{ field, message: code }] },
  });
}

const field = (label: string) => screen.getByLabelText(label, { exact: true }) as HTMLInputElement;
const type = (label: string, value: string) => fireEvent.change(field(label), { target: { value } });
const submitButton = () => screen.getByRole('button', { name: /Đổi mật khẩu|Đang lưu/ }) as HTMLButtonElement;

function fillValid() {
  type('Mật khẩu hiện tại', CURRENT);
  type('Mật khẩu mới', NEXT);
  type('Nhập lại mật khẩu mới', NEXT);
}

beforeEach(() => {
  state.mutateAsync = vi.fn().mockResolvedValue(null);
  state.isPending = false;
});
afterEach(() => {
  cleanup();
  useLanguageStore.setState({ language: 'vi' });
});

describe('ChangePasswordCard', () => {
  it('has the title, the sentence about other devices and the three fields in order', () => {
    render(<ChangePasswordCard email={EMAIL} />);
    expect(screen.getByRole('heading', { name: 'Đổi mật khẩu' })).toBeInTheDocument();
    expect(screen.getByText('Các thiết bị khác sẽ bị đăng xuất. Thiết bị này giữ phiên.')).toBeInTheDocument();
    const inputs = screen.getAllByLabelText(/^(Mật khẩu hiện tại|Mật khẩu mới|Nhập lại mật khẩu mới)$/);
    expect(inputs.map((input) => input.getAttribute('autocomplete'))).toEqual(['current-password', 'new-password', 'new-password']);
    expect(inputs.map((input) => (input as HTMLInputElement).labels?.[0]?.textContent)).toEqual([
      'Mật khẩu hiện tại',
      'Mật khẩu mới',
      'Nhập lại mật khẩu mới',
    ]);
  });

  it('submit_disabled_until_all_fields_valid', () => {
    render(<ChangePasswordCard email={EMAIL} />);
    expect(submitButton()).toBeDisabled();
    type('Mật khẩu hiện tại', CURRENT);
    expect(submitButton()).toBeDisabled();
    type('Mật khẩu mới', NEXT);
    expect(submitButton()).toBeDisabled();
    type('Nhập lại mật khẩu mới', 'Khac-Mat-Khau-8');
    expect(submitButton()).toBeDisabled();
    type('Nhập lại mật khẩu mới', NEXT);
    expect(submitButton()).toBeEnabled();
  });

  it('keeps the button disabled when the new password breaks a rule', () => {
    render(<ChangePasswordCard email={EMAIL} />);
    type('Mật khẩu hiện tại', CURRENT);
    type('Mật khẩu mới', 'abc');
    type('Nhập lại mật khẩu mới', 'abc');
    expect(submitButton()).toBeDisabled();
  });

  it('shows the rule error under the new field after it loses focus, not while typing', () => {
    render(<ChangePasswordCard email={EMAIL} />);
    type('Mật khẩu mới', 'abc');
    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.blur(field('Mật khẩu mới'));
    expect(screen.getByRole('alert')).toHaveTextContent('Mật khẩu phải từ 8 ký tự và không quá 72 byte');
    expect(field('Mật khẩu mới')).toHaveAttribute('aria-invalid', 'true');
  });

  it('rejects a new password equal to the email or the current password', () => {
    render(<ChangePasswordCard email={EMAIL} />);
    type('Mật khẩu hiện tại', CURRENT);
    type('Mật khẩu mới', EMAIL);
    fireEvent.blur(field('Mật khẩu mới'));
    expect(screen.getByRole('alert')).toHaveTextContent('Mật khẩu không được trùng email đăng nhập.');
    type('Mật khẩu mới', CURRENT);
    expect(screen.getByRole('alert')).toHaveTextContent('Mật khẩu mới phải khác mật khẩu hiện tại.');
  });

  it('mismatch_shows_error_under_confirm_field', () => {
    render(<ChangePasswordCard email={EMAIL} />);
    type('Mật khẩu mới', NEXT);
    type('Nhập lại mật khẩu mới', 'Khac-Mat-Khau-8');
    fireEvent.blur(field('Nhập lại mật khẩu mới'));
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Mật khẩu xác nhận không khớp.');
    expect(field('Nhập lại mật khẩu mới').getAttribute('aria-describedby')).toContain(alert.id);
  });

  it('valid_submit_calls_mutate_once_with_current_and_new', async () => {
    render(<ChangePasswordCard email={EMAIL} />);
    fillValid();
    fireEvent.click(submitButton());
    await waitFor(() => expect(state.mutateAsync).toHaveBeenCalledTimes(1));
    expect(state.mutateAsync).toHaveBeenCalledWith({ currentPassword: CURRENT, newPassword: NEXT });
  });

  it('double_click_sends_one_request', async () => {
    state.mutateAsync = vi.fn(() => new Promise(() => {}));
    render(<ChangePasswordCard email={EMAIL} />);
    fillValid();
    const form = submitButton().closest('form')!;
    fireEvent.submit(form);
    fireEvent.submit(form);
    expect(state.mutateAsync).toHaveBeenCalledTimes(1);
  });

  it('shows a saving state and locks the button while the request is pending', () => {
    state.isPending = true;
    render(<ChangePasswordCard email={EMAIL} />);
    fillValid();
    expect(submitButton()).toBeDisabled();
    expect(submitButton()).toHaveTextContent('Đang lưu…');
    expect(submitButton()).toHaveAttribute('aria-busy', 'true');
  });

  it('does not submit an invalid form even when the submit event is forced', () => {
    render(<ChangePasswordCard email={EMAIL} />);
    type('Mật khẩu hiện tại', CURRENT);
    type('Mật khẩu mới', 'abc');
    type('Nhập lại mật khẩu mới', 'abc');
    fireEvent.submit(submitButton().closest('form')!);
    expect(state.mutateAsync).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('Mật khẩu phải từ 8 ký tự');
  });

  it('wrong_current_password_error_goes_under_first_field_and_focuses_it', async () => {
    state.mutateAsync = vi.fn().mockRejectedValue(
      serverError('WRONG_CURRENT_PASSWORD', 'currentPassword', 'Mật khẩu hiện tại không đúng.'),
    );
    render(<ChangePasswordCard email={EMAIL} />);
    fillValid();
    fireEvent.click(submitButton());

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Mật khẩu hiện tại không đúng.');
    expect(field('Mật khẩu hiện tại').getAttribute('aria-describedby')).toContain(alert.id);
    expect(document.activeElement).toBe(field('Mật khẩu hiện tại'));
    // typed values stay
    expect(field('Mật khẩu mới').value).toBe(NEXT);
  });

  it('clears the server error on the first field when the user edits it', async () => {
    state.mutateAsync = vi.fn().mockRejectedValue(
      serverError('WRONG_CURRENT_PASSWORD', 'currentPassword', 'Mật khẩu hiện tại không đúng.'),
    );
    render(<ChangePasswordCard email={EMAIL} />);
    fillValid();
    fireEvent.click(submitButton());
    await screen.findByRole('alert');

    type('Mật khẩu hiện tại', 'Mat-Khau-Cu-2');

    expect(screen.queryByRole('alert')).toBeNull();
  });

  it.each([
    ['PASSWORD_TOO_COMMON', 'Mật khẩu quá phổ biến, hãy chọn mật khẩu khác.'],
    ['PASSWORD_TOO_SHORT', 'Mật khẩu phải từ 8 ký tự và không quá 72 byte'],
    ['PASSWORD_TOO_LONG', 'Mật khẩu phải từ 8 ký tự và không quá 72 byte'],
    ['PASSWORD_SAME_AS_EMAIL', 'Mật khẩu không được trùng email đăng nhập.'],
    ['PASSWORD_REUSED', 'Mật khẩu mới phải khác mật khẩu hiện tại.'],
  ])('%s goes under the new field', async (code, text) => {
    state.mutateAsync = vi.fn().mockRejectedValue(serverError(code, 'newPassword', 'thông báo của máy chủ'));
    render(<ChangePasswordCard email={EMAIL} />);
    fillValid();
    fireEvent.click(submitButton());

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(text);
    expect(field('Mật khẩu mới').getAttribute('aria-describedby')).toContain(alert.id);
    expect(document.activeElement).toBe(field('Mật khẩu mới'));
  });

  it('unknown_error_shows_banner_keeps_values', async () => {
    state.mutateAsync = vi.fn().mockRejectedValue(serverError('SOMETHING_NEW', 'x', 'Hệ thống đang bận, thử lại sau.'));
    render(<ChangePasswordCard email={EMAIL} />);
    fillValid();
    fireEvent.click(submitButton());

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Hệ thống đang bận, thử lại sau.');
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(field('Mật khẩu hiện tại').value).toBe(CURRENT);
    expect(field('Mật khẩu mới').value).toBe(NEXT);
    expect(field('Nhập lại mật khẩu mới').value).toBe(NEXT);
    expect(field('Mật khẩu hiện tại')).not.toHaveAttribute('aria-invalid', 'true');
  });

  it('shows a generic banner for a network failure without a server answer', async () => {
    state.mutateAsync = vi.fn().mockRejectedValue(new Error('offline'));
    render(<ChangePasswordCard email={EMAIL} />);
    fillValid();
    fireEvent.click(submitButton());
    expect(await screen.findByRole('alert')).toHaveTextContent('Không thể đổi mật khẩu.');
  });

  it('success_clears_fields_shows_status_and_focuses_title', async () => {
    const onChanged = vi.fn();
    render(<ChangePasswordCard email={EMAIL} onChanged={onChanged} />);
    fillValid();
    fireEvent.click(submitButton());

    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent('Đã đổi mật khẩu. Các thiết bị khác đã đăng xuất.'),
    );
    for (const label of ['Mật khẩu hiện tại', 'Mật khẩu mới', 'Nhập lại mật khẩu mới']) expect(field(label).value).toBe('');
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Đổi mật khẩu' }));
    expect(onChanged).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(submitButton()).toBeDisabled();
  });

  it('shows no field error after a success, even when the fields were focused before it', async () => {
    render(<ChangePasswordCard email={EMAIL} />);
    fillValid();
    field('Mật khẩu hiện tại').focus();
    fireEvent.click(submitButton());
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Đã đổi mật khẩu'));
    expect(screen.queryByRole('alert')).toBeNull();
    for (const label of ['Mật khẩu hiện tại', 'Mật khẩu mới', 'Nhập lại mật khẩu mới']) {
      expect(field(label)).not.toHaveAttribute('aria-invalid', 'true');
    }
  });

  it('hides the success message once the user starts a new change', async () => {
    render(<ChangePasswordCard email={EMAIL} />);
    fillValid();
    fireEvent.click(submitButton());
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Đã đổi mật khẩu'));

    type('Mật khẩu hiện tại', 'x');

    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  it('uses no dash characters in its copy', () => {
    const { container } = render(<ChangePasswordCard email={EMAIL} />);
    expect(container.textContent ?? '').not.toMatch(/[–—]/);
  });

  it('follows the interface language: English copy, no leftover Vietnamese', () => {
    useLanguageStore.setState({ language: 'en' });
    const { container } = render(<ChangePasswordCard email={EMAIL} />);
    expect(screen.getByRole('heading', { name: 'Change password' })).toBeInTheDocument();
    expect(screen.getByLabelText('Current password')).toBeInTheDocument();
    expect(screen.getByLabelText('New password', { exact: true })).toBeInTheDocument();
    expect(screen.getByLabelText('Re-enter new password')).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Password requirements' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Change password' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('New password', { exact: true }), { target: { value: 'abc' } });
    fireEvent.blur(screen.getByLabelText('New password', { exact: true }));
    expect(screen.getByRole('alert')).toHaveTextContent('at least 8 characters and no more than 72 bytes');
    expect(container.textContent ?? '').not.toMatch(/[ăâđêôơưĂÂĐÊÔƠƯạảãấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/);
  });
});

// The test config does not load CSS imports, so the stylesheet is read from disk.
const cardCss = readFileSync(resolve(process.cwd(), 'src/features/account/components/change-password.css'), 'utf-8');

describe('ChangePasswordCard keyboard and touch details', () => {
  it('stays quiet when a keyboard user tabs past fields they never typed in', () => {
    render(<ChangePasswordCard email={EMAIL} />);
    fireEvent.blur(field('Mật khẩu hiện tại'));
    fireEvent.blur(field('Mật khẩu mới'));
    fireEvent.blur(field('Nhập lại mật khẩu mới'));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(field('Mật khẩu hiện tại')).not.toHaveAttribute('aria-invalid');
  });

  it('still asks for a field that was filled and then cleared', () => {
    render(<ChangePasswordCard email={EMAIL} />);
    type('Mật khẩu hiện tại', CURRENT);
    type('Mật khẩu hiện tại', '');
    fireEvent.blur(field('Mật khẩu hiện tại'));
    expect(screen.getByRole('alert')).toHaveTextContent('Nhập mật khẩu hiện tại.');
  });

  it('still lists every missing field when the form is submitted empty', () => {
    render(<ChangePasswordCard email={EMAIL} />);
    // The button is disabled, so a submit can only come from the Enter key inside a field.
    fireEvent.submit(field('Mật khẩu hiện tại').closest('form')!);
    expect(screen.getAllByRole('alert').length).toBeGreaterThanOrEqual(2);
    expect(document.activeElement).toBe(field('Mật khẩu hiện tại'));
  });

  // jsdom does not compute the cascade, so these read the stylesheet itself. The host account stylesheet
  // draws a 3px, 50% transparent ring on every button of the page (specificity 0,2,1); the card's own ring
  // has to outrank it or keyboard users see almost nothing.
  it('draws the focus ring of the eye and submit buttons with a selector that outranks the host page', () => {
    expect(cardCss).toMatch(/\.cpw-card \.cpw-eye:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--cpw-accent\)/);
    expect(cardCss).toMatch(/\.cpw-card \.cpw-submit:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--cpw-accent\)/);
  });

  it('uses 16px text in the fields on phones so iOS does not zoom the page on focus', () => {
    expect(cardCss).toMatch(/@media \(max-width: 640px\)\s*\{[^@]*\.cpw-input\s*\{[^}]*font-size:\s*16px/);
  });
});
