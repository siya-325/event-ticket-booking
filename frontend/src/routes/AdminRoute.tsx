import { ShieldAlert } from 'lucide-react';
import { Link, Navigate, Outlet, useLocation } from 'react-router-dom';
import { ErrorState } from '@/components/shared/ErrorState';
import { LoadingState } from '@/components/shared/LoadingState';
import { buttonVariants } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { useAuth } from '@/hooks/useAuth';

export function AdminRoute() {
  const {
    user,
    isAuthenticated,
    isInitializing,
    initError,
    retryInitialization,
  } = useAuth();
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

  if (user?.role !== 'ADMIN') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background px-4 py-12">
        <Card className="w-full max-w-md border border-border p-2 shadow-xs ring-0">
          <CardHeader>
            <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-lg bg-destructive/10 text-destructive">
              <ShieldAlert className="h-5 w-5" aria-hidden="true" />
            </div>
            <CardTitle>
              <h1 className="text-xl font-semibold text-foreground">
                Access denied
              </h1>
            </CardTitle>
            <CardDescription className="text-sm text-muted-foreground">
              Administrator privileges are required to access Manage Events.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Link to="/" className={buttonVariants({ variant: 'default' })}>
              Back to Discover Events
            </Link>
          </CardContent>
        </Card>
      </div>
    );
  }

  return <Outlet />;
}
