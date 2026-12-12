import axios from 'axios';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AuthContext, type AuthContextValue } from '@/context/auth-context';
import { normalizeApiError, type NormalizedApiError } from '@/lib/api-error';
import {
  clearStoredToken,
  getStoredToken,
  setStoredToken,
} from '@/lib/auth-storage';
import { setUnauthorizedSessionHandler } from '@/services/api';
import {
  getCurrentUserRequest,
  loginRequest,
  registerRequest,
} from '@/services/auth.service';
import type { LoginInput, RegisterInput, User } from '@/types/auth';

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [isInitializing, setIsInitializing] = useState<boolean>(true);
  const [initError, setInitError] = useState<NormalizedApiError | null>(null);

  const sessionGenerationRef = useRef<number>(0);
  const activeTokenRef = useRef<string | null>(getStoredToken());

  const restoreSession = useCallback(async (signal?: AbortSignal) => {
    const token = getStoredToken();
    if (!token) {
      activeTokenRef.current = null;
      setUser(null);
      setInitError(null);
      setIsInitializing(false);
      return;
    }

    const generation = sessionGenerationRef.current;
    activeTokenRef.current = token;
    setInitError(null);
    setIsInitializing(true);

    try {
      const data = await getCurrentUserRequest(signal);
      if (
        signal?.aborted ||
        sessionGenerationRef.current !== generation ||
        getStoredToken() !== token
      ) {
        return;
      }

      setUser(data.user);
      setInitError(null);
      setIsInitializing(false);
    } catch (error) {
      if (axios.isCancel(error) || signal?.aborted) {
        return;
      }
      if (sessionGenerationRef.current !== generation) {
        return;
      }

      const normalized = normalizeApiError(error);
      if (normalized.kind === 'unauthorized') {
        clearStoredToken();
        activeTokenRef.current = null;
        setUser(null);
        setInitError(null);
        setIsInitializing(false);
        return;
      }

      setUser(null);
      setInitError(normalized);
      setIsInitializing(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void restoreSession(controller.signal);

    return () => {
      controller.abort();
    };
  }, [restoreSession]);

  useEffect(() => {
    const unregister = setUnauthorizedSessionHandler((failedToken) => {
      if (
        !failedToken ||
        failedToken !== activeTokenRef.current ||
        failedToken !== getStoredToken()
      ) {
        return;
      }

      sessionGenerationRef.current += 1;
      activeTokenRef.current = null;
      clearStoredToken();
      setUser(null);
      setInitError(null);
      setIsInitializing(false);
    });

    return unregister;
  }, []);

  const login = useCallback(async (input: LoginInput): Promise<User> => {
    const data = await loginRequest(input);
    sessionGenerationRef.current += 1;
    setStoredToken(data.token);
    activeTokenRef.current = data.token;
    setUser(data.user);
    setInitError(null);
    setIsInitializing(false);
    return data.user;
  }, []);

  const register = useCallback(async (input: RegisterInput): Promise<User> => {
    const data = await registerRequest(input);
    sessionGenerationRef.current += 1;
    setStoredToken(data.token);
    activeTokenRef.current = data.token;
    setUser(data.user);
    setInitError(null);
    setIsInitializing(false);
    return data.user;
  }, []);

  const logout = useCallback(() => {
    sessionGenerationRef.current += 1;
    activeTokenRef.current = null;
    clearStoredToken();
    setUser(null);
    setInitError(null);
    setIsInitializing(false);
  }, []);

  const retryInitialization = useCallback(async () => {
    await restoreSession();
  }, [restoreSession]);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      isAuthenticated: user !== null,
      isInitializing,
      initError,
      login,
      register,
      logout,
      retryInitialization,
    }),
    [
      user,
      isInitializing,
      initError,
      login,
      register,
      logout,
      retryInitialization,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
