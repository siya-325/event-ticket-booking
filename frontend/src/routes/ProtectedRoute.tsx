import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { ErrorState } from '@/components/shared/ErrorState';
import { LoadingState } from '@/components/shared/LoadingState';
import { useAuth } from '@/hooks/useAuth';

export function ProtectedRoute() {
  const { isAuthenticated, isInitializing, initError, retryInitialization } =
    useAuth();
  const location = useLocation();

  if (isInitializing) {
    return <LoadingState fullScreen label="Restoring your session..." />;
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

  if (!isAuthenticated) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  return <Outlet />;
}
