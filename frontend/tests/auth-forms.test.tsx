import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AxiosError, AxiosHeaders } from 'axios';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '@/context/AuthContext';
import { getStoredToken } from '@/lib/auth-storage';
import { LoginPage } from '@/pages/LoginPage';
import { RegisterPage } from '@/pages/RegisterPage';
import { GuestRoute } from '@/routes/GuestRoute';
import { ProtectedRoute } from '@/routes/ProtectedRoute';
import * as authService from '@/services/auth.service';
import type { AuthResponseData } from '@/types/auth';

vi.mock('@/services/auth.service', () => ({
  loginRequest: vi.fn(),
  registerRequest: vi.fn(),
  getCurrentUserRequest: vi.fn(),
}));

const mockedLogin = vi.mocked(authService.loginRequest);
const mockedRegister = vi.mocked(authService.registerRequest);

function createHttpError(
  status: number,
  code: string,
  message: string,
  url: string,
): AxiosError {
  const headers = new AxiosHeaders();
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

function createNetworkError(url: string): AxiosError {
  return new AxiosError('Network Error', AxiosError.ERR_NETWORK, {
    headers: new AxiosHeaders(),
    url,
  });
}

function renderAuthPages(initialRoute: '/login' | '/register') {
  return render(
    <MemoryRouter initialEntries={[initialRoute]}>
      <AuthProvider>
        <Routes>
          <Route element={<GuestRoute />}>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/register" element={<RegisterPage />} />
          </Route>
          <Route element={<ProtectedRoute />}>
            <Route path="/" element={<div>Discover Events Destination</div>} />
          </Route>
        </Routes>
      </AuthProvider>
    </MemoryRouter>,
  );
}

describe('LoginPage (Cycle E)', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    vi.clearAllMocks();
  });

  it('validates required and malformed fields before submitting', async () => {
    const user = userEvent.setup();
    renderAuthPages('/login');

    await user.click(screen.getByRole('button', { name: /sign in/i }));

    expect(
      screen.getByText(/please provide a valid email address/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/password is required/i)).toBeInTheDocument();
    expect(mockedLogin).not.toHaveBeenCalled();

    await user.type(screen.getByLabelText(/email address/i), 'bad-email');
    await user.type(screen.getByLabelText(/^password$/i), 'Secret123');
    await user.click(screen.getByRole('button', { name: /sign in/i }));

    expect(
      screen.getByText(/please provide a valid email address/i),
    ).toBeInTheDocument();
    expect(mockedLogin).not.toHaveBeenCalled();
  });

  it('toggles password visibility accessibly', async () => {
    const user = userEvent.setup();
    renderAuthPages('/login');

    const passwordInput = screen.getByLabelText(/^password$/i);
    expect(passwordInput).toHaveAttribute('type', 'password');

    const toggleButton = screen.getByRole('button', {
      name: /show password/i,
    });
    await user.click(toggleButton);
    expect(passwordInput).toHaveAttribute('type', 'text');

    await user.click(screen.getByRole('button', { name: /hide password/i }));
    expect(passwordInput).toHaveAttribute('type', 'password');
  });

  it('submits normalized email with untrimmed password, stores token, and navigates on success', async () => {
    const user = userEvent.setup();
    mockedLogin.mockResolvedValueOnce({
      user: {
        id: '11111111-1111-4111-8111-111111111111',
        name: 'Demo User',
        email: 'user@example.com',
        role: 'USER',
      },
      token: 'jwt-login-token',
    });

    renderAuthPages('/login');

    await user.type(
      screen.getByLabelText(/email address/i),
      '  USER@Example.COM  ',
    );
    await user.type(screen.getByLabelText(/^password$/i), '  User@12345  ');
    await user.click(screen.getByRole('button', { name: /sign in/i }));

    await waitFor(() => {
      expect(
        screen.getByText('Discover Events Destination'),
      ).toBeInTheDocument();
    });

    expect(mockedLogin).toHaveBeenCalledTimes(1);
    expect(mockedLogin).toHaveBeenCalledWith({
      email: 'user@example.com',
      password: '  User@12345  ',
    });
    expect(getStoredToken()).toBe('jwt-login-token');
  });

  it('displays invalid credentials and network errors clearly and prevents duplicate pending submissions', async () => {
    const user = userEvent.setup();
    let resolveLogin!: (value: AuthResponseData) => void;
    mockedLogin
      .mockRejectedValueOnce(
        createHttpError(
          401,
          'INVALID_CREDENTIALS',
          'Invalid email or password.',
          '/auth/login',
        ),
      )
      .mockRejectedValueOnce(createNetworkError('/auth/login'))
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveLogin = resolve;
          }),
      );

    renderAuthPages('/login');

    await user.type(
      screen.getByLabelText(/email address/i),
      'user@example.com',
    );
    await user.type(screen.getByLabelText(/^password$/i), 'WrongPass1');
    await user.click(screen.getByRole('button', { name: /sign in/i }));

    await waitFor(() => {
      expect(
        screen.getByText(/invalid email or password/i),
      ).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /sign in/i }));
    await waitFor(() => {
      expect(
        screen.getByText(/unable to reach the evently server/i),
      ).toBeInTheDocument();
    });

    const submitButton = screen.getByRole('button', { name: /sign in/i });
    await user.click(submitButton);
    expect(screen.getByRole('button', { name: /signing in/i })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: /signing in/i }));
    expect(mockedLogin).toHaveBeenCalledTimes(3);

    resolveLogin({
      user: {
        id: '11111111-1111-4111-8111-111111111111',
        name: 'Demo User',
        email: 'user@example.com',
        role: 'USER',
      },
      token: 'final-token',
    });

    await waitFor(() => {
      expect(
        screen.getByText('Discover Events Destination'),
      ).toBeInTheDocument();
    });
  });
});

describe('RegisterPage (Cycle E)', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    vi.clearAllMocks();
  });

  it('validates required fields, name length, password minimum length, UTF-8 byte limit, and password confirmation', async () => {
    const user = userEvent.setup();
    renderAuthPages('/register');

    await user.click(screen.getByRole('button', { name: /create account/i }));
    expect(
      screen.getByText(/name must be between 2 and 100 characters/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/please provide a valid email address/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/password must be at least 8 characters long/i),
    ).toBeInTheDocument();
    expect(mockedRegister).not.toHaveBeenCalled();

    await user.type(screen.getByLabelText(/full name/i), '  A  ');
    await user.type(
      screen.getByLabelText(/email address/i),
      'alice@example.com',
    );
    await user.type(screen.getByLabelText(/^password$/i), 'short');
    await user.type(screen.getByLabelText(/^confirm password$/i), 'mismatch');
    await user.click(screen.getByRole('button', { name: /create account/i }));

    expect(
      screen.getByText(/name must be between 2 and 100 characters/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/password must be at least 8 characters long/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/passwords do not match/i)).toBeInTheDocument();
    expect(mockedRegister).not.toHaveBeenCalled();

    // Multi-byte UTF-8 test: 19 four-byte emojis = 76 bytes (> 72 UTF-8 bytes)
    const passwordInput = screen.getByLabelText(/^password$/i);
    const confirmInput = screen.getByLabelText(/^confirm password$/i);
    await user.clear(screen.getByLabelText(/full name/i));
    await user.type(screen.getByLabelText(/full name/i), 'Alice Example');
    await user.clear(passwordInput);
    await user.type(passwordInput, '🔒'.repeat(19));
    await user.clear(confirmInput);
    await user.type(confirmInput, '🔒'.repeat(19));
    await user.click(screen.getByRole('button', { name: /create account/i }));

    expect(
      screen.getByText(/password must not exceed 72 utf-8 bytes/i),
    ).toBeInTheDocument();
    expect(mockedRegister).not.toHaveBeenCalled();
  });

  it('sends only { name, email, password } without confirmPassword or role, displays duplicate-email conflicts, and prevents duplicate submits', async () => {
    const user = userEvent.setup();
    let resolveRegister!: (value: AuthResponseData) => void;
    mockedRegister
      .mockRejectedValueOnce(
        createHttpError(
          409,
          'EMAIL_ALREADY_EXISTS',
          'An account with this email already exists.',
          '/auth/register',
        ),
      )
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveRegister = resolve;
          }),
      );

    renderAuthPages('/register');

    await user.type(screen.getByLabelText(/full name/i), '  Alice Example  ');
    await user.type(
      screen.getByLabelText(/email address/i),
      '  ALICE@Example.COM  ',
    );
    await user.type(screen.getByLabelText(/^password$/i), '  Password@123  ');
    await user.type(
      screen.getByLabelText(/^confirm password$/i),
      '  Password@123  ',
    );
    await user.click(screen.getByRole('button', { name: /create account/i }));

    await waitFor(() => {
      expect(
        screen.getAllByText(/an account with this email already exists/i)
          .length,
      ).toBeGreaterThanOrEqual(1);
    });
    expect(screen.getByLabelText(/email address/i)).toHaveAttribute(
      'aria-invalid',
      'true',
    );

    expect(mockedRegister).toHaveBeenCalledTimes(1);
    const firstPayload = mockedRegister.mock.calls[0][0];
    expect(firstPayload).toEqual({
      name: 'Alice Example',
      email: 'alice@example.com',
      password: '  Password@123  ',
    });
    expect('confirmPassword' in firstPayload).toBe(false);
    expect('role' in firstPayload).toBe(false);

    await user.click(screen.getByRole('button', { name: /create account/i }));
    const pendingButton = screen.getByRole('button', {
      name: /creating account/i,
    });
    expect(pendingButton).toBeDisabled();
    await user.click(pendingButton);
    expect(mockedRegister).toHaveBeenCalledTimes(2);

    resolveRegister({
      user: {
        id: '33333333-3333-4333-8333-333333333333',
        name: 'Alice Example',
        email: 'alice@example.com',
        role: 'USER',
      },
      token: 'register-success-token',
    });

    await waitFor(() => {
      expect(
        screen.getByText('Discover Events Destination'),
      ).toBeInTheDocument();
    });
    expect(getStoredToken()).toBe('register-success-token');
  });
});
