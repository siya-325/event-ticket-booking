import axios, { AxiosError, AxiosHeaders } from 'axios';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { normalizeApiError } from '@/lib/api-error';
import {
  ACCESS_TOKEN_STORAGE_KEY,
  clearStoredToken,
  getStoredToken,
  setStoredToken,
} from '@/lib/auth-storage';
import { apiClient, setUnauthorizedSessionHandler } from '@/services/api';

function createAxiosHttpError(
  status: number,
  data: unknown,
  url = '/auth/me',
  authorizationHeader?: string,
): AxiosError {
  const headers = new AxiosHeaders();
  if (authorizationHeader) {
    headers.set('Authorization', authorizationHeader);
  }

  return new AxiosError(
    `Request failed with status code ${status}`,
    AxiosError.ERR_BAD_REQUEST,
    { headers, url },
    {},
    {
      status,
      statusText: 'Error',
      headers: {},
      config: { headers, url },
      data,
    },
  );
}

describe('auth-storage (sessionStorage)', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    window.localStorage.clear();
  });

  it('stores, reads, and clears the access token in sessionStorage only', () => {
    expect(getStoredToken()).toBeNull();

    setStoredToken('jwt-token-123');
    expect(getStoredToken()).toBe('jwt-token-123');
    expect(window.sessionStorage.getItem(ACCESS_TOKEN_STORAGE_KEY)).toBe(
      'jwt-token-123',
    );
    expect(window.localStorage.getItem(ACCESS_TOKEN_STORAGE_KEY)).toBeNull();

    clearStoredToken();
    expect(getStoredToken()).toBeNull();
  });

  it('ignores blank tokens on setStoredToken and returns null safely if sessionStorage throws', () => {
    setStoredToken('   ');
    expect(getStoredToken()).toBeNull();

    const getItemSpy = vi
      .spyOn(Storage.prototype, 'getItem')
      .mockImplementation(() => {
        throw new Error('Storage disabled');
      });

    expect(getStoredToken()).toBeNull();
    getItemSpy.mockRestore();
  });
});

describe('normalizeApiError', () => {
  it('normalizes backend validation errors with details array and fieldErrors map', () => {
    const axiosErr = createAxiosHttpError(400, {
      success: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Request validation failed.',
        details: [
          { field: 'email', message: 'Please provide a valid email address.' },
          {
            field: 'password',
            message: 'Password must be at least 8 characters long.',
          },
        ],
      },
    });

    const normalized = normalizeApiError(axiosErr);
    expect(normalized).toEqual({
      kind: 'validation',
      status: 400,
      code: 'VALIDATION_ERROR',
      message: 'Request validation failed.',
      details: [
        { field: 'email', message: 'Please provide a valid email address.' },
        {
          field: 'password',
          message: 'Password must be at least 8 characters long.',
        },
      ],
      fieldErrors: {
        email: 'Please provide a valid email address.',
        password: 'Password must be at least 8 characters long.',
      },
      isRetryable: false,
    });
  });

  it('distinguishes unauthorized, forbidden, conflict, server, network, and cancelled errors', () => {
    expect(
      normalizeApiError(
        createAxiosHttpError(401, {
          success: false,
          error: {
            code: 'INVALID_CREDENTIALS',
            message: 'Invalid email or password.',
          },
        }),
      ),
    ).toMatchObject({
      kind: 'unauthorized',
      status: 401,
      code: 'INVALID_CREDENTIALS',
      message: 'Invalid email or password.',
      isRetryable: false,
    });

    expect(
      normalizeApiError(
        createAxiosHttpError(403, {
          success: false,
          error: {
            code: 'FORBIDDEN',
            message: 'Administrator privileges are required.',
          },
        }),
      ),
    ).toMatchObject({
      kind: 'forbidden',
      status: 403,
      code: 'FORBIDDEN',
      isRetryable: false,
    });

    expect(
      normalizeApiError(
        createAxiosHttpError(409, {
          success: false,
          error: {
            code: 'EMAIL_ALREADY_EXISTS',
            message: 'An account with this email already exists.',
          },
        }),
      ),
    ).toMatchObject({
      kind: 'conflict',
      status: 409,
      code: 'EMAIL_ALREADY_EXISTS',
      isRetryable: false,
    });

    expect(
      normalizeApiError(
        createAxiosHttpError(500, {
          success: false,
          error: {
            code: 'INTERNAL_SERVER_ERROR',
            message: 'An unexpected error occurred.',
          },
        }),
      ),
    ).toMatchObject({
      kind: 'server',
      status: 500,
      code: 'INTERNAL_SERVER_ERROR',
      isRetryable: true,
    });

    const networkErr = new AxiosError('Network Error', AxiosError.ERR_NETWORK, {
      headers: new AxiosHeaders(),
      url: '/auth/me',
    });
    expect(normalizeApiError(networkErr)).toMatchObject({
      kind: 'network',
      status: null,
      code: 'NETWORK_ERROR',
      isRetryable: true,
    });

    const cancelledErr = new axios.CanceledError('Request aborted');
    expect(normalizeApiError(cancelledErr)).toMatchObject({
      kind: 'cancelled',
      status: null,
      code: 'REQUEST_CANCELLED',
      isRetryable: false,
    });
  });

  it('never leaks raw Error stacks or unknown internal messages', () => {
    const unknownErr = new Error('SELECT * FROM users WHERE secret=123');
    const normalized = normalizeApiError(unknownErr);

    expect(normalized.kind).toBe('unknown');
    expect(normalized.message).not.toContain('SELECT * FROM users');
  });
});

describe('apiClient configuration and interceptors', () => {
  it('attaches Bearer token for protected relative requests and omits it for public login/register and external URLs', async () => {
    setStoredToken('active-jwt-token');

    const adapterSpy = vi.fn(async (config) => ({
      data: { success: true },
      status: 200,
      statusText: 'OK',
      headers: {},
      config,
    }));

    const originalAdapter = apiClient.defaults.adapter;
    apiClient.defaults.adapter = adapterSpy;

    try {
      await apiClient.get('/auth/me');
      expect(adapterSpy.mock.calls[0][0].headers.Authorization).toBe(
        'Bearer active-jwt-token',
      );

      await apiClient.post('/auth/login', {
        email: 'user@example.com',
        password: 'User@12345',
      });
      expect(adapterSpy.mock.calls[1][0].headers.Authorization).toBeUndefined();

      await apiClient.post('/auth/register', {
        name: 'Alice',
        email: 'alice@example.com',
        password: 'Password@123',
      });
      expect(adapterSpy.mock.calls[2][0].headers.Authorization).toBeUndefined();

      await apiClient.get('https://external.example.com/public.json');
      expect(adapterSpy.mock.calls[3][0].headers.Authorization).toBeUndefined();
    } finally {
      apiClient.defaults.adapter = originalAdapter;
    }
  });

  it('triggers unauthorized handler for protected 401 responses with failed token, but not for /auth/login 401s', async () => {
    setStoredToken('token-a');
    const onUnauthorized = vi.fn();
    const unregister = setUnauthorizedSessionHandler(onUnauthorized);

    const originalAdapter = apiClient.defaults.adapter;
    apiClient.defaults.adapter = async (config) => {
      throw createAxiosHttpError(
        401,
        {
          success: false,
          error: { code: 'UNAUTHORIZED', message: 'Invalid token' },
        },
        config.url,
        config.headers?.Authorization as string | undefined,
      );
    };

    try {
      await expect(apiClient.post('/auth/login', {})).rejects.toBeDefined();
      expect(onUnauthorized).not.toHaveBeenCalled();

      await expect(apiClient.get('/events')).rejects.toBeDefined();
      expect(onUnauthorized).toHaveBeenCalledTimes(1);
      expect(onUnauthorized).toHaveBeenCalledWith('token-a');
    } finally {
      apiClient.defaults.adapter = originalAdapter;
      unregister();
    }
  });
});
