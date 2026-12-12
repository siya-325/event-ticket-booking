import { AlertCircle, RefreshCw } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';

interface ErrorStateProps {
  title?: string;
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
  fullScreen?: boolean;
}

export function ErrorState({
  title = 'Something went wrong',
  message,
  onRetry,
  retryLabel = 'Try again',
  fullScreen = false,
}: ErrorStateProps) {
  const content = (
    <div className="w-full max-w-md">
      <Alert variant="destructive" className="rounded-xl p-5 shadow-xs">
        <AlertCircle className="h-4 w-4" aria-hidden="true" />
        <AlertTitle className="text-sm font-semibold">{title}</AlertTitle>
        <AlertDescription className="mt-1 text-sm text-foreground/80">
          {message}
        </AlertDescription>
        {onRetry ? (
          <div className="mt-4 col-start-2">
            <Button type="button" variant="outline" size="sm" onClick={onRetry}>
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              {retryLabel}
            </Button>
          </div>
        ) : null}
      </Alert>
    </div>
  );

  if (fullScreen) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background px-4 py-12">
        {content}
      </div>
    );
  }

  return <div className="flex justify-center py-6">{content}</div>;
}
