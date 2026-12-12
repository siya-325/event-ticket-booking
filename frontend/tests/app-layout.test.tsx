import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/App';
import { AppLayout } from '@/components/layout/AppLayout';
import { AuthProvider } from '@/context/AuthContext';
import { getStoredToken, setStoredToken } from '@/lib/auth-storage';
import { AdminEventsPage } from '@/pages/AdminEventsPage';
import { DiscoverEventsPage } from '@/pages/DiscoverEventsPage';
import { LoginPage } from '@/pages/LoginPage';
import { MyBookingsPage } from '@/pages/MyBookingsPage';
import { NotFoundPage } from '@/pages/NotFoundPage';
import { AdminRoute } from '@/routes/AdminRoute';
import { GuestRoute } from '@/routes/GuestRoute';
import { ProtectedRoute } from '@/routes/ProtectedRoute';
import * as authService from '@/services/auth.service';
import type { User } from '@/types/auth';

vi.mock('@/services/auth.service', () => ({
  loginRequest: vi.fn(),
  registerRequest: vi.fn(),
  getCurrentUserRequest: vi.fn(),
}));

const mockedGetCurrentUser = vi.mocked(authService.getCurrentUserRequest);

const REGULAR_USER: User = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Demo User',
  email: 'user@example.com',
  role: 'USER',
};

const ADMIN_USER: User = {
  id: '22222222-2222-4222-8222-222222222222',
  name: 'Demo Admin',
  email: 'admin@example.com',
  role: 'ADMIN',
};

function renderShellApp(initialEntries: string[] = ['/']) {
  return render(
    <MemoryRouter initialEntries={initialEntries}>
      <AuthProvider>
        <Routes>
          <Route element={<GuestRoute />}>
            <Route path="/login" element={<LoginPage />} />
          </Route>
          <Route element={<ProtectedRoute />}>
            <Route element={<AppLayout />}>
              <Route path="/" element={<DiscoverEventsPage />} />
              <Route path="/my-bookings" element={<MyBookingsPage />} />
              <Route element={<AdminRoute />}>
                <Route path="/admin" element={<AdminEventsPage />} />
              </Route>
            </Route>
          </Route>
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </AuthProvider>
    </MemoryRouter>,
  );
}

describe('Shared Application Layout and Navigation (Cycle F)', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    vi.clearAllMocks();
  });

  afterEach(() => {
    window.history.replaceState({}, '', '/');
  });

  it('hides administrator navigation for regular USER accounts and renders Discover and My Bookings links', async () => {
    setStoredToken('user-jwt-token');
    mockedGetCurrentUser.mockResolvedValueOnce({ user: REGULAR_USER });

    renderShellApp(['/']);

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: /discover events/i }),
      ).toBeInTheDocument();
    });

    expect(
      screen.getByRole('link', { name: /^discover$/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: /^my bookings$/i }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: /manage events/i }),
    ).not.toBeInTheDocument();

    // Ensure JWT is never displayed in the UI
    expect(screen.queryByText('user-jwt-token')).not.toBeInTheDocument();
  });

  it('displays administrator navigation for ADMIN users and allows navigating to /admin', async () => {
    const user = userEvent.setup();
    setStoredToken('admin-jwt-token');
    mockedGetCurrentUser.mockResolvedValueOnce({ user: ADMIN_USER });

    renderShellApp(['/']);

    await waitFor(() => {
      expect(
        screen.getByRole('link', { name: /manage events/i }),
      ).toBeInTheDocument();
    });

    await user.click(screen.getByRole('link', { name: /manage events/i }));

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: /manage events/i }),
      ).toBeInTheDocument();
    });
  });

  it('shows user name, email, role, and Logout in the profile menu and clears session on logout', async () => {
    const user = userEvent.setup();
    setStoredToken('active-session-jwt');
    mockedGetCurrentUser.mockResolvedValueOnce({ user: REGULAR_USER });

    renderShellApp(['/']);

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: /discover events/i }),
      ).toBeInTheDocument();
    });

    const profileTrigger = screen.getByRole('button', {
      name: /account menu/i,
    });
    await user.click(profileTrigger);

    await waitFor(() => {
      expect(screen.getByText('user@example.com')).toBeInTheDocument();
      expect(screen.getByText('USER')).toBeInTheDocument();
    });

    await user.click(screen.getByRole('menuitem', { name: /log out/i }));

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: /welcome back/i }),
      ).toBeInTheDocument();
    });
    expect(getStoredToken()).toBeNull();
  });

  it('supports accessible mobile navigation drawer and closes when selecting a route', async () => {
    const user = userEvent.setup();
    setStoredToken('mobile-user-jwt');
    mockedGetCurrentUser.mockResolvedValueOnce({ user: REGULAR_USER });

    renderShellApp(['/']);

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: /discover events/i }),
      ).toBeInTheDocument();
    });

    const menuButton = screen.getByRole('button', {
      name: /open navigation menu/i,
    });
    await user.click(menuButton);

    await waitFor(() => {
      expect(screen.getByRole('dialog')).toBeInTheDocument();
    });

    const dialog = screen.getByRole('dialog');
    const mobileBookingsLink = Array.from(dialog.querySelectorAll('a')).find(
      (el) => /my bookings/i.test(el.textContent ?? ''),
    );
    expect(mobileBookingsLink).toBeDefined();

    await user.click(mobileBookingsLink!);

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: /my bookings/i }),
      ).toBeInTheDocument();
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('renders NotFoundPage for unknown routes', async () => {
    setStoredToken('user-jwt-token');
    mockedGetCurrentUser.mockResolvedValueOnce({ user: REGULAR_USER });

    renderShellApp(['/does-not-exist']);

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: /page not found/i }),
      ).toBeInTheDocument();
    });
  });

  it('renders Access denied inside the shared AppLayout with navbar and normal vertical placement for non-admin users on /admin', async () => {
    setStoredToken('user-jwt-token');
    mockedGetCurrentUser.mockResolvedValueOnce({ user: REGULAR_USER });
    window.history.replaceState({}, '', '/admin');

    const { container } = render(<App />);

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: /access denied/i }),
      ).toBeInTheDocument();
    });

    expect(
      screen.getByRole('navigation', { name: /primary navigation/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: /^discover$/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: /^my bookings$/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /account menu/i }),
    ).toBeInTheDocument();
    expect(container.querySelector('main')).toContainElement(
      screen.getByRole('heading', { name: /access denied/i }),
    );
    expect(container.querySelector('.min-h-screen')).not.toHaveClass(
      'items-center',
      'justify-center',
    );
  });
});
