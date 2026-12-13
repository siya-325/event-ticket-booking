import { CalendarDays, RefreshCw, Ticket } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BookingCard } from '@/components/bookings/BookingCard';
import { BookingHistoryFilters } from '@/components/bookings/BookingHistoryFilters';
import { BookingSummary } from '@/components/bookings/BookingSummary';
import { EmptyState } from '@/components/shared/EmptyState';
import { ErrorState } from '@/components/shared/ErrorState';
import { PageHeader } from '@/components/shared/PageHeader';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/hooks/useAuth';
import { normalizeApiError } from '@/lib/api-error';
import {
  computeBookingSummary,
  filterBookings,
  type BookingHistoryFilter,
} from '@/lib/bookings';
import { getMyBookings } from '@/services/bookings.service';
import type { BookingHistoryItem } from '@/types/bookings';

function BookingHistorySkeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading bookings">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {[0, 1, 2].map((item) => (
          <div
            key={item}
            className="rounded-xl border border-border bg-card px-4 py-3.5"
          >
            <Skeleton className="h-3.5 w-24" />
            <Skeleton className="mt-2 h-7 w-12" />
          </div>
        ))}
      </div>
      <div className="space-y-4">
        {[0, 1, 2].map((item) => (
          <div
            key={item}
            className="space-y-4 rounded-xl border border-border bg-card p-5"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex gap-2">
                <Skeleton className="h-5 w-20 rounded-full" />
                <Skeleton className="h-5 w-20 rounded-full" />
              </div>
              <Skeleton className="h-4 w-32" />
            </div>
            <Skeleton className="h-5 w-2/3" />
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <Skeleton className="h-4 w-44" />
              <Skeleton className="h-4 w-40" />
            </div>
            <div className="flex items-center justify-between pt-2">
              <Skeleton className="h-8 w-48" />
              <Skeleton className="h-8 w-28" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function getEmptyFilterMessage(filter: BookingHistoryFilter): {
  title: string;
  description: string;
} {
  switch (filter) {
    case 'upcoming':
      return {
        title: 'No upcoming bookings',
        description:
          'You do not have any confirmed upcoming event bookings right now.',
      };
    case 'past':
      return {
        title: 'No past bookings',
        description:
          'Confirmed bookings for events that have already started will appear here.',
      };
    case 'cancelled':
      return {
        title: 'No cancelled bookings',
        description: 'Bookings you cancel will remain listed here for reference.',
      };
    default:
      return {
        title: 'No matching bookings',
        description: 'No bookings match this filter.',
      };
  }
}

export function MyBookingsPage() {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [bookings, setBookings] = useState<BookingHistoryItem[]>([]);
  const [selectedFilter, setSelectedFilter] =
    useState<BookingHistoryFilter>('all');
  const [isInitialLoading, setIsInitialLoading] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const requestIdRef = useRef<number>(0);
  const abortControllerRef = useRef<AbortController | null>(null);
  const hasLoadedForUserRef = useRef<string | null>(null);
  const activeUserIdRef = useRef<string | null>(user?.id ?? null);
  activeUserIdRef.current = user?.id ?? null;

  const fetchBookings = useCallback(
    async (options: { isInitial: boolean }): Promise<BookingHistoryItem[] | null> => {
      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      const requestId = requestIdRef.current + 1;
      requestIdRef.current = requestId;
      const expectedUserId = activeUserIdRef.current;

      if (options.isInitial) {
        setIsInitialLoading(true);
      } else {
        setIsRefreshing(true);
      }
      setErrorMessage(null);

      try {
        const result = await getMyBookings(controller.signal);

        if (
          controller.signal.aborted ||
          requestIdRef.current !== requestId ||
          activeUserIdRef.current !== expectedUserId
        ) {
          return null;
        }

        hasLoadedForUserRef.current = expectedUserId;
        setBookings(result.bookings);
        setIsInitialLoading(false);
        setIsRefreshing(false);
        return result.bookings;
      } catch (error) {
        const normalized = normalizeApiError(error);
        if (normalized.kind === 'cancelled' || controller.signal.aborted) {
          return null;
        }

        if (
          requestIdRef.current !== requestId ||
          activeUserIdRef.current !== expectedUserId
        ) {
          return null;
        }

        setErrorMessage(normalized.message);
        setIsInitialLoading(false);
        setIsRefreshing(false);
        return null;
      }
    },
    [],
  );

  useEffect(() => {
    const currentUserId = user?.id ?? null;
    if (hasLoadedForUserRef.current !== currentUserId) {
      setBookings([]);
      setSelectedFilter('all');
      setErrorMessage(null);
    }

    void fetchBookings({
      isInitial: hasLoadedForUserRef.current !== currentUserId,
    });

    return () => {
      abortControllerRef.current?.abort();
    };
  }, [fetchBookings, user?.id]);

  const summary = useMemo(() => computeBookingSummary(bookings), [bookings]);

  const filteredBookings = useMemo(
    () => filterBookings(bookings, selectedFilter),
    [bookings, selectedFilter],
  );

  const emptyFilterCopy = getEmptyFilterMessage(selectedFilter);

  return (
    <div className="space-y-6">
      <PageHeader
        title="My bookings"
        description="View and manage your event bookings."
        actions={
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void fetchBookings({ isInitial: false })}
            disabled={isInitialLoading}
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
        <BookingHistorySkeleton />
      ) : errorMessage && bookings.length === 0 ? (
        <ErrorState
          title="Unable to load bookings"
          message={errorMessage}
          onRetry={() =>
            void fetchBookings({
              isInitial: hasLoadedForUserRef.current !== (user?.id ?? null),
            })
          }
        />
      ) : bookings.length === 0 ? (
        <EmptyState
          icon={Ticket}
          title="No bookings yet"
          description="Events you book will appear here with your ticket details and booking status."
          action={
            <Button type="button" onClick={() => navigate('/')}>
              <CalendarDays className="h-4 w-4" aria-hidden="true" />
              Explore events
            </Button>
          }
        />
      ) : (
        <div className="space-y-5">
          <BookingSummary stats={summary} />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <BookingHistoryFilters
              selectedFilter={selectedFilter}
              onSelectFilter={setSelectedFilter}
            />

            <div className="flex items-center gap-3 text-sm text-muted-foreground">
              <span>
                {filteredBookings.length === 1
                  ? '1 booking'
                  : `${filteredBookings.length} bookings`}
              </span>
              {isRefreshing ? (
                <span role="status" aria-live="polite">
                  Refreshing...
                </span>
              ) : null}
            </div>
          </div>

          {errorMessage ? (
            <ErrorState
              title="Unable to refresh bookings"
              message={errorMessage}
              onRetry={() => void fetchBookings({ isInitial: false })}
            />
          ) : null}

          {filteredBookings.length === 0 ? (
            <EmptyState
              icon={Ticket}
              title={emptyFilterCopy.title}
              description={emptyFilterCopy.description}
              action={
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setSelectedFilter('all')}
                >
                  View all bookings
                </Button>
              }
            />
          ) : (
            <div className="space-y-4">
              {filteredBookings.map((booking) => (
                <BookingCard key={booking.id} booking={booking} />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
