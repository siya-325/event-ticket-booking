import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { ErrorState } from '@/components/shared/ErrorState';
import { LoadingState } from '@/components/shared/LoadingState';
import { useAuth } from '@/hooks/useAuth';

interface LocationState {
  from?: {
    pathname?: string;
    search?: string;
  };
}

function getSafeRedirectPath(state: unknown): string {
  const from = (state as LocationState | null)?.from;
  if (!from?.pathname) {
    return '/';
  }

  const candidate = `${from.pathname}${from.search ?? ''}`;
  if (
    !candidate.startsWith('/') ||
    candidate.startsWith('//') ||
    from.pathname === '/login' ||
    from.pathname === '/register'
  ) {
    return '/';
  }

  return candidate;
}

export function GuestRoute() {
  const { isAuthenticated, isInitializing, initError, retryInitialization } =
    useAuth();
  const location = useLocation();

  if (isInitializing) {
    return <LoadingState fullScreen label="Loading Evently..." />;
  }

  if (initError) {
    return (
      <ErrorState
        fullScreen
        title="Unable to verify your session"
        message={initError.message}
        onRetry={() => void retryInitialization()}
      />
    );
  }

  if (isAuthenticated) {
    return <Navigate to={getSafeRedirectPath(location.state)} replace />;
  }

  return <Outlet />;
}
