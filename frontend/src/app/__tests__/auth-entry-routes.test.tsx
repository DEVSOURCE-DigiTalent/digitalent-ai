import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation, useRoutes } from 'react-router-dom';
import { publicRoutes } from '../routes/public.routes';
import { LOGIN_COPY } from '@/features/auth/login-copy';
import apiClient from '@/services/api-client';
import { platformService } from '@/services/platform.service';

function Where() {
  const location = useLocation();
  return <p data-testid="where">{location.pathname}</p>;
}

function Routes({ path }: { path: string }) {
  const route = publicRoutes.find((item) => item.path === path)!;
  return useRoutes([{ path, element: route.element }, { path: '*', element: <Where /> }]);
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
});

describe('sign-up entry points with the real API', () => {
  it('sends the paid sign-up (mock-only) to the enterprise trial', async () => {
    render(
      <MemoryRouter initialEntries={['/business/register?plan=ENT_STARTER&seats=10&cycle=month']}>
        <Routes path="/business/register" />
      </MemoryRouter>,
    );

    expect(await screen.findByTestId('where')).toHaveTextContent('/business/try');
  });

  it('points the "Đăng ký" link of the sign-in and password pages at the trial', () => {
    expect(LOGIN_COPY.enterprise.registerPath).toBe('/business/try');
    expect(LOGIN_COPY.individual.registerPath).toBe('/business/try');
    expect(LOGIN_COPY.individual.pricingPath).toBe('/business/pricing');
  });
});

describe('change password', () => {
  it('sends this browser refresh token so the server keeps the current session', async () => {
    localStorage.setItem('refreshToken', 'this-browser');
    const post = vi.spyOn(apiClient, 'post').mockResolvedValue({ data: { success: true, data: null } });

    await platformService.changePassword({ currentPassword: 'BanDau@2026', newPassword: 'MoiMoi@2026' });

    expect(post).toHaveBeenCalledWith('/account/change-password', {
      currentPassword: 'BanDau@2026',
      newPassword: 'MoiMoi@2026',
      refreshToken: 'this-browser',
    });
  });
});
