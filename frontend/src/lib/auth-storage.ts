export const ACCESS_TOKEN_STORAGE_KEY = 'evently_access_token';

/**
 * Reads the persisted JWT access token from sessionStorage.
 * Note: sessionStorage is JavaScript-accessible and relies on XSS hygiene.
 */
export function getStoredToken(): string | null {
  try {
    const token = window.sessionStorage.getItem(ACCESS_TOKEN_STORAGE_KEY);
    if (!token || token.trim().length === 0) {
      return null;
    }
    return token;
  } catch {
    return null;
  }
}

/**
 * Persists a non-empty JWT access token in sessionStorage (never localStorage).
 */
export function setStoredToken(token: string): void {
  if (!token || token.trim().length === 0) {
    return;
  }

  try {
    window.sessionStorage.setItem(ACCESS_TOKEN_STORAGE_KEY, token);
  } catch {
    // Ignore storage quota/availability errors safely.
  }
}

/**
 * Removes the JWT access token from sessionStorage.
 */
export function clearStoredToken(): void {
  try {
    window.sessionStorage.removeItem(ACCESS_TOKEN_STORAGE_KEY);
  } catch {
    // Ignore storage availability errors safely.
  }
}
