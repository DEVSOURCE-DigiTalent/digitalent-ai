import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { AccountProfilePage } from '@/features/account/pages/AccountProfilePage';
import { isRefreshBlocked } from '@/lib/realtime/blockers';

const profile = { fullName: 'Nguyễn A', phone: '0900000000', jobTitle: '', email: 'a@digitalent.ai' };

vi.mock('@/hooks/use-platform', () => ({
  useUserProfile: () => ({ data: profile, isLoading: false, isError: false, refetch: vi.fn() }),
  useUpdateUserProfile: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock('@/features/pulse-manager/lib/use-is-pulse-manager', () => ({ useIsPulseManager: () => false }));
vi.mock('@/features/account/components/AccountWorkspace', () => ({
  AccountWorkspace: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

describe('AccountProfilePage and realtime reloads', () => {
  it('holds reloads only while there are unsaved changes, so typed values are not overwritten', () => {
    const { unmount } = render(<AccountProfilePage />);
    expect(isRefreshBlocked()).toBe(false);

    fireEvent.change(screen.getByDisplayValue('Nguyễn A'), { target: { value: 'Nguyễn B' } });
    expect(isRefreshBlocked()).toBe(true);

    fireEvent.change(screen.getByDisplayValue('Nguyễn B'), { target: { value: 'Nguyễn A' } });
    expect(isRefreshBlocked()).toBe(false);
    unmount();
  });
});
