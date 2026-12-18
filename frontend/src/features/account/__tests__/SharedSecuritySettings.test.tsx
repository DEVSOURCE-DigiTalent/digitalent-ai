import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { SecuritySettingsPage } from '../pages/SecuritySettingsPage';

const state = vi.hoisted(() => ({
  roles: ['PLATFORM_ADMIN'] as string[],
  workspace: 'platform' as string,
  sessions: [] as Array<{ id: string; timestamp: string; browser: string; ip?: string; status: string }>,
  passwordSave: vi.fn().mockResolvedValue({}),
}));

vi.mock('@/hooks/use-current-user', () => ({
  useCurrentUser: (selector: (s: { user: Record<string, unknown> }) => unknown) =>
    selector({
      user: {
        id: 'staff',
        fullName: 'Nhân sự nền tảng',
        email: 'staff@example.test',
        roles: state.roles,
        workspace: state.workspace,
      },
    }),
}));
vi.mock('@/hooks/use-platform', () => ({
  useChangePassword: () => ({ mutateAsync: state.passwordSave, isPending: false }),
  useLoginHistory: () => ({ data: state.sessions, isLoading: false, isError: false }),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  state.roles = ['PLATFORM_ADMIN'];
  state.workspace = 'platform';
  state.sessions = [];
});

const mount = (path: string) => render(
  <MemoryRouter initialEntries={[path]}>
    <SecuritySettingsPage />
  </MemoryRouter>,
);

describe('SHR-02 security page for Platform Admin and Mentor', () => {
  it('renders one change password form and no fake sign-out button', () => {
    mount('/platform/account/security');

    expect(screen.getAllByRole('heading', { name: 'Đổi mật khẩu' })).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Đổi mật khẩu' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Đăng xuất/ })).not.toBeInTheDocument();
    // the old strength meter and the old rule list are gone
    expect(screen.queryByText(/Độ mạnh mật khẩu/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Chữ hoa & chữ thường/)).not.toBeInTheDocument();
  });

  it('uses the shared rules: a password equal to the login email is refused before any request', () => {
    mount('/platform/account/security');

    fireEvent.change(screen.getByLabelText('Mật khẩu mới', { exact: true }), { target: { value: 'staff@example.test' } });
    const rules = screen.getByRole('list', { name: 'Yêu cầu mật khẩu' });

    expect(within(rules).getByText('Không trùng email đăng nhập').closest('li')).toHaveTextContent('Chưa đạt');
    expect(screen.getByRole('button', { name: 'Đổi mật khẩu' })).toBeDisabled();
    expect(state.passwordSave).not.toHaveBeenCalled();
  });

  it('sends the change and confirms it with a status message', async () => {
    mount('/platform/account/security');

    fireEvent.change(screen.getByLabelText('Mật khẩu hiện tại'), { target: { value: 'Current123!' } });
    fireEvent.change(screen.getByLabelText('Mật khẩu mới', { exact: true }), { target: { value: 'NextPassword123!' } });
    fireEvent.change(screen.getByLabelText('Nhập lại mật khẩu mới'), { target: { value: 'NextPassword123!' } });
    fireEvent.click(screen.getByRole('button', { name: 'Đổi mật khẩu' }));

    await waitFor(() => expect(state.passwordSave).toHaveBeenCalledWith({
      currentPassword: 'Current123!',
      newPassword: 'NextPassword123!',
    }));
    expect(await screen.findByRole('status')).toHaveTextContent('Đã đổi mật khẩu. Các thiết bị khác đã đăng xuất.');
  });

  it('still lists the login history rows with their result', () => {
    state.sessions = [
      { id: '1', timestamp: new Date(Date.UTC(2026, 11, 1, 3, 0)).toISOString(), browser: 'Chrome', ip: '10.0.0.8', status: 'SUCCESS' },
      { id: '2', timestamp: new Date(Date.UTC(2026, 11, 2, 3, 0)).toISOString(), browser: 'Firefox', ip: '10.0.0.9', status: 'FAILED' },
    ];
    mount('/platform/account/security');

    expect(screen.getByText('Chrome')).toBeInTheDocument();
    expect(screen.getByText('Firefox')).toBeInTheDocument();
    expect(screen.getByText(/Thành công/)).toBeInTheDocument();
    expect(screen.getByText(/Thất bại/)).toBeInTheDocument();
  });

  it('shows the empty state when no login was recorded', () => {
    mount('/platform/account/security');

    expect(screen.getByText('Chưa có phiên đăng nhập nào được ghi nhận.')).toBeInTheDocument();
  });

  it('keeps the mentor subtitle in the mentor workspace', () => {
    state.roles = ['MENTOR'];
    state.workspace = 'mentor';
    mount('/mentor/account/security');

    expect(screen.getByText(/Quản lý mật khẩu truy cập cổng Mentor/)).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { name: 'Đổi mật khẩu' })).toHaveLength(1);
  });

  it('shows the platform subtitle for the Platform Admin', () => {
    mount('/platform/account/security');

    expect(screen.getByText('Đổi mật khẩu và xem các lần đăng nhập gần đây.')).toBeInTheDocument();
    expect(screen.queryByText(/cổng Mentor/)).not.toBeInTheDocument();
  });
});
