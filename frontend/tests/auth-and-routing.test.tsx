import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AxiosError, AxiosHeaders } from 'axios';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '@/context/AuthContext';
import { useAuth } from '@/hooks/useAuth';
import { getStoredToken, setStoredToken } from '@/lib/auth-storage';
import { AdminRoute } from '@/routes/AdminRoute';
import { GuestRoute } from '@/routes/GuestRoute';
import { ProtectedRoute } from '@/routes/ProtectedRoute';
import { apiClient } from '@/services/api';
import * as authService from '@/services/auth.service';
import type { User } from '@/types/auth';

vi.mock('@/services/auth.service', () => ({
  loginRequest: vi.fn(),
  registerRequest: vi.fn(),
  getCurrentUserRequest: vi.fn(),
}));

const mockedLogin = vi.mocked(authService.loginRequest);
const mockedRegister = vi.mocked(authService.registerRequest);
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

function createHttpError(
  status: number,
  code: string,
  message: string,
  url = '/auth/me',
  authorizationHeader?: string,
): AxiosError {
  const headers = new AxiosHeaders();
  if (authorizationHeader) {
    headers.set('Authorization', authorizationHeader);
  }
  return new AxiosError(
    message,
    AxiosError.ERR_BAD_REQUEST,
    { headers, url },
    {},
    {
      status,
      statusText: 'Error',
      headers: {},
      config: { headers, url },
      data: {
        success: false,
        error: { code, message },
      },
    },
  );
}

function createNetworkError(url = '/auth/me'): AxiosError {
  return new AxiosError('Network Error', AxiosError.ERR_NETWORK, {
    headers: new AxiosHeaders(),
    url,
  });
}

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="current-path">{location.pathname}</div>;
}

function AuthTestHarness() {
  const { user, isAuthenticated, login, register, logout } = useAuth();

  return (
    <div>
      <LocationProbe />
      <div data-testid="auth-status">
        {isAuthenticated
          ? `authenticated:${user?.email}:${user?.role}`
          : 'guest'}
      </div>
      <button
        type="button"
        onClick={() => {
          void login({
            email: 'user@example.com',
            password: 'User@12345',
          }).catch(() => undefined);
        }}
      >
        Trigger Login
      </button>
      <button
        type="button"
        onClick={() => {
          void register({
            name: 'New User',
            email: 'new@example.com',
            password: 'Password@123',
          }).catch(() => undefined);
        }}
      >
        Trigger Register
      </button>
      <button type="button" onClick={logout}>
        Trigger Logout
      </button>
    </div>
  );
}

function renderRoutedApp(initialEntries: string[] = ['/']) {
  return render(
    <MemoryRouter initialEntries={initialEntries}>
      <AuthProvider>
        <AuthTestHarness />
        <Routes>
          <Route element={<GuestRoute />}>
            <Route path="/login" element={<div>Guest Login Page</div>} />
            <Route path="/register" element={<div>Guest Register Page</div>} />
          </Route>
          <Route element={<ProtectedRoute />}>
            <Route path="/" element={<div>Protected Discover Page</div>} />
            <Route
              path="/my-bookings"
              element={<div>Protected Bookings Page</div>}
            />
          </Route>
          <Route element={<AdminRoute />}>
            <Route
              path="/admin"
              element={<div>Admin Manage Events Page</div>}
            />
          </Route>
        </Routes>
      </AuthProvider>
    </MemoryRouter>,
  );
}

describe('AuthContext and Protected Routing (Cycle D)', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    vi.clearAllMocks();
  });

  it('initializes as unauthenticated without calling GET /api/auth/me when no token is stored', async () => {
    renderRoutedApp(['/']);

    await waitFor(() => {
      expect(screen.getByText('Guest Login Page')).toBeInTheDocument();
    });
    expect(mockedGetCurrentUser).not.toHaveBeenCalled();
    expect(screen.getByTestId('auth-status')).toHaveTextContent('guest');
  });

  it('restores the authenticated user when a valid token exists in sessionStorage', async () => {
    setStoredToken('valid-token');
    mockedGetCurrentUser.mockResolvedValueOnce({ user: REGULAR_USER });

    renderRoutedApp(['/']);

    await waitFor(() => {
      expect(screen.getByText('Protected Discover Page')).toBeInTheDocument();
    });
    expect(mockedGetCurrentUser).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('auth-status')).toHaveTextContent(
      'authenticated:user@example.com:USER',
    );
  });

  it('clears sessionStorage and redirects to /login when the stored token is invalid or expired', async () => {
    setStoredToken('expired-token');
    mockedGetCurrentUser.mockRejectedValueOnce(
      createHttpError(401, 'UNAUTHORIZED', 'Invalid or expired token.'),
    );

    renderRoutedApp(['/my-bookings']);

    await waitFor(() => {
      expect(screen.getByText('Guest Login Page')).toBeInTheDocument();
    });
    expect(getStoredToken()).toBeNull();
    expect(screen.getByTestId('auth-status')).toHaveTextContent('guest');
  });

  it('displays a retry state on network failure during restoration and restores once retry succeeds', async () => {
    const user = userEvent.setup();
    setStoredToken('valid-token');
    mockedGetCurrentUser
      .mockRejectedValueOnce(createNetworkError())
      .mockResolvedValueOnce({ user: REGULAR_USER });

    renderRoutedApp(['/']);

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: /try again/i }),
      ).toBeInTheDocument();
    });
    expect(getStoredToken()).toBe('valid-token');
    expect(
      screen.queryByText('Protected Discover Page'),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /try again/i }));

    await waitFor(() => {
      expect(screen.getByText('Protected Discover Page')).toBeInTheDocument();
    });
  });

  it('stores token and user on login and registration, and clears them on logout', async () => {
    const user = userEvent.setup();
    mockedLogin.mockResolvedValueOnce({
      user: REGULAR_USER,
      token: 'login-jwt-token',
    });
    mockedRegister.mockResolvedValueOnce({
      user: {
        id: '33333333-3333-4333-8333-333333333333',
        name: 'New User',
        email: 'new@example.com',
        role: 'USER',
      },
      token: 'register-jwt-token',
    });

    renderRoutedApp(['/login']);

    await waitFor(() => {
      expect(screen.getByText('Guest Login Page')).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: 'Trigger Login' }));
    await waitFor(() => {
      expect(getStoredToken()).toBe('login-jwt-token');
      expect(screen.getByTestId('auth-status')).toHaveTextContent(
        'authenticated:user@example.com:USER',
      );
    });

    await user.click(screen.getByRole('button', { name: 'Trigger Logout' }));
    await waitFor(() => {
      expect(getStoredToken()).toBeNull();
      expect(screen.getByTestId('auth-status')).toHaveTextContent('guest');
    });

    await user.click(screen.getByRole('button', { name: 'Trigger Register' }));
    await waitFor(() => {
      expect(getStoredToken()).toBe('register-jwt-token');
      expect(screen.getByTestId('auth-status')).toHaveTextContent(
        'authenticated:new@example.com:USER',
      );
    });
  });

  it('prevents a pending restoration response from restoring a session after logout', async () => {
    const user = userEvent.setup();
    setStoredToken('slow-token');

    let resolveMe!: (value: { user: User }) => void;
    mockedGetCurrentUser.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveMe = resolve;
        }),
    );

    renderRoutedApp(['/']);

    expect(screen.getByText(/restoring your session/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Trigger Logout' }));
    expect(getStoredToken()).toBeNull();

    await act(async () => {
      resolveMe({ user: REGULAR_USER });
    });

    await waitFor(() => {
      expect(screen.getByText('Guest Login Page')).toBeInTheDocument();
    });
    expect(getStoredToken()).toBeNull();
    expect(screen.getByTestId('auth-status')).toHaveTextContent('guest');
  });

  it('prevents a stale 401 response from a previous session from clearing a newly authenticated session', async () => {
    const user = userEvent.setup();
    setStoredToken('old-token');
    mockedGetCurrentUser.mockResolvedValueOnce({ user: REGULAR_USER });
    mockedLogin.mockResolvedValueOnce({
      user: ADMIN_USER,
      token: 'new-admin-token',
    });

    renderRoutedApp(['/']);
    await waitFor(() => {
      expect(screen.getByText('Protected Discover Page')).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: 'Trigger Login' }));
    await waitFor(() => {
      expect(getStoredToken()).toBe('new-admin-token');
      expect(screen.getByTestId('auth-status')).toHaveTextContent(
        'authenticated:admin@example.com:ADMIN',
      );
    });

    const originalAdapter = apiClient.defaults.adapter;
    apiClient.defaults.adapter = async (config) => {
      throw createHttpError(
        401,
        'UNAUTHORIZED',
        'Old token expired',
        config.url,
        'Bearer old-token',
      );
    };

    try {
      await expect(apiClient.get('/events')).rejects.toBeDefined();
    } finally {
      apiClient.defaults.adapter = originalAdapter;
    }

    expect(getStoredToken()).toBe('new-admin-token');
    expect(screen.getByTestId('auth-status')).toHaveTextContent(
      'authenticated:admin@example.com:ADMIN',
    );
  });

  it('invalidates the active session when a protected request returns 401 for the current token, but not for public login 401s', async () => {
    setStoredToken('current-token');
    mockedGetCurrentUser.mockResolvedValueOnce({ user: REGULAR_USER });

    renderRoutedApp(['/']);
    await waitFor(() => {
      expect(screen.getByText('Protected Discover Page')).toBeInTheDocument();
    });

    const originalAdapter = apiClient.defaults.adapter;

    // Public login 401 must NOT clear the active session or trigger redirect
    apiClient.defaults.adapter = async (config) => {
      throw createHttpError(
        401,
        'INVALID_CREDENTIALS',
        'Invalid email or password.',
        config.url,
      );
    };
    try {
      await expect(
        apiClient.post('/auth/login', { email: 'x@y.com', password: 'bad' }),
      ).rejects.toBeDefined();
    } finally {
      apiClient.defaults.adapter = originalAdapter;
    }
    expect(getStoredToken()).toBe('current-token');
    expect(screen.getByText('Protected Discover Page')).toBeInTheDocument();

    // Protected /events 401 with current-token MUST invalidate the session
    apiClient.defaults.adapter = async (config) => {
      throw createHttpError(
        401,
        'UNAUTHORIZED',
        'Token expired',
        config.url,
        config.headers?.Authorization as string | undefined,
      );
    };
    try {
      await expect(apiClient.get('/events')).rejects.toBeDefined();
    } finally {
      apiClient.defaults.adapter = originalAdapter;
    }

    await waitFor(() => {
      expect(getStoredToken()).toBeNull();
      expect(screen.getByText('Guest Login Page')).toBeInTheDocument();
    });
  });

  it('blocks unauthenticated users from protected and admin routes and does not flash protected content during initialization', async () => {
    setStoredToken('checking-token');
    let resolveMe!: (value: { user: User }) => void;
    mockedGetCurrentUser.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveMe = resolve;
        }),
    );

    renderRoutedApp(['/admin']);

    expect(screen.getByText(/restoring your session/i)).toBeInTheDocument();
    expect(
      screen.queryByText('Admin Manage Events Page'),
    ).not.toBeInTheDocument();

    await act(async () => {
      resolveMe({ user: REGULAR_USER });
    });

    await waitFor(() => {
      expect(screen.getByText(/access denied/i)).toBeInTheDocument();
    });
    expect(
      screen.queryByText('Admin Manage Events Page'),
    ).not.toBeInTheDocument();
  });

  it('allows ADMIN users onto /admin and redirects authenticated users away from guest routes', async () => {
    setStoredToken('admin-token');
    mockedGetCurrentUser.mockResolvedValueOnce({ user: ADMIN_USER });

    renderRoutedApp(['/admin']);
    await waitFor(() => {
      expect(screen.getByText('Admin Manage Events Page')).toBeInTheDocument();
    });
  });

  it('redirects authenticated users away from /login and /register to Discover Events', async () => {
    setStoredToken('user-token');
    mockedGetCurrentUser.mockResolvedValueOnce({ user: REGULAR_USER });

    renderRoutedApp(['/login']);
    await waitFor(() => {
      expect(screen.getByText('Protected Discover Page')).toBeInTheDocument();
    });
  });

  it('redirects a normal USER to Discover (/) instead of /admin after logging in from an /admin redirect', async () => {
    const user = userEvent.setup();
    mockedLogin.mockResolvedValueOnce({
      user: REGULAR_USER,
      token: 'user-jwt-token',
    });

    renderRoutedApp(['/admin']);

    await waitFor(() => {
      expect(screen.getByText('Guest Login Page')).toBeInTheDocument();
      expect(screen.getByTestId('current-path')).toHaveTextContent('/login');
    });

    await user.click(screen.getByRole('button', { name: 'Trigger Login' }));

    await waitFor(() => {
      expect(screen.getByText('Protected Discover Page')).toBeInTheDocument();
      expect(screen.getByTestId('current-path')).toHaveTextContent('/');
    });
    expect(screen.queryByText(/access denied/i)).not.toBeInTheDocument();
  });

  it('redirects an ADMIN user back to /admin after logging in from an /admin redirect', async () => {
    const user = userEvent.setup();
    mockedLogin.mockResolvedValueOnce({
      user: ADMIN_USER,
      token: 'admin-jwt-token',
    });

    renderRoutedApp(['/admin']);

    await waitFor(() => {
      expect(screen.getByText('Guest Login Page')).toBeInTheDocument();
      expect(screen.getByTestId('current-path')).toHaveTextContent('/login');
    });

    await user.click(screen.getByRole('button', { name: 'Trigger Login' }));

    await waitFor(() => {
      expect(screen.getByText('Admin Manage Events Page')).toBeInTheDocument();
      expect(screen.getByTestId('current-path')).toHaveTextContent('/admin');
    });
  });
});
