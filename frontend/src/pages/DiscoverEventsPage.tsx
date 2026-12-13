import { CalendarDays, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { EventGrid, EventGridSkeleton } from '@/components/events/EventGrid';
import { EmptyState } from '@/components/shared/EmptyState';
import { ErrorState } from '@/components/shared/ErrorState';
import { PageHeader } from '@/components/shared/PageHeader';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/hooks/useAuth';
import { normalizeApiError } from '@/lib/api-error';
import { listUpcomingEvents } from '@/services/events.service';
import type { EventItem } from '@/types/events';

export function DiscoverEventsPage() {
  const { user } = useAuth();
  const [events, setEvents] = useState<EventItem[]>([]);
  const [isInitialLoading, setIsInitialLoading] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const requestIdRef = useRef<number>(0);
  const abortControllerRef = useRef<AbortController | null>(null);
  const hasLoadedOnceRef = useRef<boolean>(false);
  const activeUserIdRef = useRef<string | null>(user?.id ?? null);
  activeUserIdRef.current = user?.id ?? null;

  const fetchEvents = useCallback(async (isInitial: boolean) => {
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    const requestId = requestIdRef.current + 1;
    requestIdRef.current = requestId;
    const expectedUserId = activeUserIdRef.current;

    if (isInitial) {
      setIsInitialLoading(true);
    } else {
      setIsRefreshing(true);
    }
    setErrorMessage(null);

    try {
      const result = await listUpcomingEvents(controller.signal);

      if (
        controller.signal.aborted ||
        requestIdRef.current !== requestId ||
        activeUserIdRef.current !== expectedUserId
      ) {
        return;
      }

      hasLoadedOnceRef.current = true;
      setEvents(result.events);
      setIsInitialLoading(false);
      setIsRefreshing(false);
    } catch (error) {
      const normalized = normalizeApiError(error);
      if (normalized.kind === 'cancelled' || controller.signal.aborted) {
        return;
      }

      if (
        requestIdRef.current !== requestId ||
        activeUserIdRef.current !== expectedUserId
      ) {
        return;
      }

      setErrorMessage(normalized.message);
      setIsInitialLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void fetchEvents(!hasLoadedOnceRef.current);

    return () => {
      abortControllerRef.current?.abort();
    };
  }, [fetchEvents, user?.id]);

  const countLabel =
    events.length === 1
      ? '1 upcoming event'
      : `${events.length} upcoming events`;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Discover events"
        description="Find your next experience and book your tickets."
        actions={
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void fetchEvents(false)}
            disabled={isInitialLoading || isRefreshing}
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            Refresh
          </Button>
        }
      />

      {isInitialLoading ? (
        <EventGridSkeleton />
      ) : errorMessage ? (
        <ErrorState
          title="Unable to load events"
          message={errorMessage}
          onRetry={() => void fetchEvents(true)}
        />
      ) : events.length === 0 ? (
        <EmptyState
          icon={CalendarDays}
          title="No upcoming events available"
          description="Check back soon for newly scheduled concerts, conferences, workshops, and live experiences."
          action={
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void fetchEvents(false)}
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Refresh
            </Button>
          }
        />
      ) : (
        <div className="space-y-4">
          <div className="flex items-center justify-between text-sm text-muted-foreground">
            <span>{countLabel}</span>
            {isRefreshing ? (
              <span role="status" aria-live="polite">
                Updating results...
              </span>
            ) : null}
          </div>
          <EventGrid events={events} />
        </div>
      )}
    </div>
  );
}
