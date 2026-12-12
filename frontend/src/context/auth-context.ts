import { createContext } from 'react';
import type { NormalizedApiError } from '@/lib/api-error';
import type { LoginInput, RegisterInput, User } from '@/types/auth';

export interface AuthContextValue {
  user: User | null;
  isAuthenticated: boolean;
  isInitializing: boolean;
  initError: NormalizedApiError | null;
  login: (input: LoginInput) => Promise<User>;
  register: (input: RegisterInput) => Promise<User>;
  logout: () => void;
  retryInitialization: () => Promise<void>;
}

export const AuthContext = createContext<AuthContextValue | null>(null);
