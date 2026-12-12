import axios, { AxiosHeaders, type InternalAxiosRequestConfig } from 'axios';
import { getStoredToken } from '@/lib/auth-storage';

const DEFAULT_API_BASE_URL = 'http://localhost:4000/api';

function resolveApiBaseUrl(): string {
  const configured = import.meta.env.VITE_API_BASE_URL;
  if (typeof configured === 'string' && configured.trim().length > 0) {
    return configured.trim().replace(/\/+$/, '');
  }
  return DEFAULT_API_BASE_URL;
}

export const API_BASE_URL = resolveApiBaseUrl();

const PUBLIC_AUTH_PATHS = new Set(['/auth/login', '/auth/register']);

type UnauthorizedSessionHandler = (failedToken: string | null) => void;

let unauthorizedSessionHandler: UnauthorizedSessionHandler | null = null;

/**
 * Registers the active session invalidation callback without adding duplicate Axios interceptors.
 */
export function setUnauthorizedSessionHandler(
  handler: UnauthorizedSessionHandler | null,
): () => void {
  unauthorizedSessionHandler = handler;
  return () => {
    if (unauthorizedSessionHandler === handler) {
      unauthorizedSessionHandler = null;
    }
  };
}

function isAbsoluteUrl(url: string): boolean {
  return /^(?:[a-z][a-z\d+.-]*:)?\/\//i.test(url);
}

function isApiRequestTarget(url: string | undefined): boolean {
  if (!url) {
    return true;
  }

  if (!isAbsoluteUrl(url)) {
    return true;
  }

  return url === API_BASE_URL || url.startsWith(`${API_BASE_URL}/`);
}

function normalizeEndpointPath(url: string | undefined): string {
  if (!url) {
    return '';
  }

  const stripped = url.startsWith(API_BASE_URL)
    ? url.slice(API_BASE_URL.length)
    : url;

  const withoutQuery = stripped.split('?')[0] ?? '';
  return withoutQuery.startsWith('/') ? withoutQuery : `/${withoutQuery}`;
}

function extractBearerTokenFromConfig(
  config: InternalAxiosRequestConfig | undefined,
): string | null {
  if (!config?.headers) {
    return null;
  }

  const rawHeader =
    typeof config.headers.get === 'function'
      ? config.headers.get('Authorization')
      : (config.headers as Record<string, unknown>).Authorization;

  if (typeof rawHeader !== 'string') {
    return null;
  }

  const match = /^Bearer\s+(.+)$/i.exec(rawHeader.trim());
  return match ? match[1] : null;
}

export const apiClient = axios.create({
  baseURL: API_BASE_URL,
  timeout: 10000,
  withCredentials: false,
  headers: {
    'Content-Type': 'application/json',
  },
});

apiClient.interceptors.request.use((config) => {
  const headers = AxiosHeaders.from(config.headers);
  const endpointPath = normalizeEndpointPath(config.url);

  if (!isApiRequestTarget(config.url) || PUBLIC_AUTH_PATHS.has(endpointPath)) {
    headers.delete('Authorization');
    config.headers = headers;
    return config;
  }

  const token = getStoredToken();
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  } else {
    headers.delete('Authorization');
  }

  config.headers = headers;
  return config;
});

apiClient.interceptors.response.use(
  (response) => response,
  (error) => {
    if (axios.isAxiosError(error) && error.response?.status === 401) {
      const endpointPath = normalizeEndpointPath(error.config?.url);
      if (!PUBLIC_AUTH_PATHS.has(endpointPath)) {
        const failedToken = extractBearerTokenFromConfig(error.config);
        unauthorizedSessionHandler?.(failedToken);
      }
    }

    return Promise.reject(error);
  },
);
