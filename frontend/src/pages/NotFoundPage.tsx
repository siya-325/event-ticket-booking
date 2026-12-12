import { FileQuestion } from 'lucide-react';
import { Link } from 'react-router-dom';
import { buttonVariants } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { useAuth } from '@/hooks/useAuth';

export function NotFoundPage() {
  const { isAuthenticated } = useAuth();

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4 py-12">
      <Card className="w-full max-w-md border border-border p-2 shadow-xs ring-0">
        <CardHeader>
          <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-lg bg-accent text-accent-foreground">
            <FileQuestion className="h-5 w-5" aria-hidden="true" />
          </div>
          <CardTitle>
            <h1 className="text-2xl font-semibold text-foreground">
              Page not found
            </h1>
          </CardTitle>
          <CardDescription className="text-sm text-muted-foreground">
            The page you requested does not exist or may have been moved.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Link
            to={isAuthenticated ? '/' : '/login'}
            className={buttonVariants({ variant: 'default' })}
          >
            {isAuthenticated ? 'Back to Discover Events' : 'Go to Sign In'}
          </Link>
        </CardContent>
      </Card>
    </div>
  );
}
