import { Loader2 } from 'lucide-react';
import { Skeleton } from '@/components/ui/skeleton';

interface LoadingStateProps {
  label?: string;
  fullScreen?: boolean;
}

export function LoadingState({
  label = 'Loading...',
  fullScreen = false,
}: LoadingStateProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={
        fullScreen
          ? 'flex min-h-screen flex-col items-center justify-center bg-background px-4 py-12'
          : 'flex flex-col items-center justify-center rounded-xl border border-border bg-card px-6 py-12'
      }
    >
      <div className="flex flex-col items-center gap-3 text-center">
        <Loader2
          className="h-6 w-6 animate-spin text-primary"
          aria-hidden="true"
        />
        <p className="text-sm font-medium text-foreground">{label}</p>
        <div className="mt-2 flex w-48 flex-col gap-2" aria-hidden="true">
          <Skeleton className="h-2.5 w-full" />
          <Skeleton className="mx-auto h-2.5 w-3/4" />
        </div>
      </div>
    </div>
  );
}
