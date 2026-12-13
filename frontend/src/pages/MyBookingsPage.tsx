import {
  AlertCircle,
  CalendarDays,
  CheckCircle2,
  RefreshCw,
  Ticket,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BookingCard } from '@/components/bookings/BookingCard';
import { BookingHistoryFilters } from '@/components/bookings/BookingHistoryFilters';
import { BookingSummary } from '@/components/bookings/BookingSummary';
import { CancelBookingDialog } from '@/components/bookings/CancelBookingDialog';
import { EmptyState } from '@/components/shared/EmptyState';
import { ErrorState } from '@/components/shared/ErrorState';
import { PageHeader } from '@/components/shared/PageHeader';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/hooks/useAuth';
import { normalizeApiError } from '@/lib/api-error';
import {
  computeBookingSummary,
  filterBookings,
  isBookingCancellable,
  mergeCancelledBooking,
  type BookingHistoryFilter,
} from '@/lib/bookings';
import { hasEventStarted } from '@/lib/date';
import { getMyBookings } from '@/services/bookings.service';
import type { BookingHistoryItem, BookingItem } from '@/types/bookings';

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
  const [interactionNotice, setInteractionNotice] = useState<string | null>(
    null,
  );
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [revalidationWarning, setRevalidationWarning] = useState<string | null>(
    null,
  );
  const [selectedBooking, setSelectedBooking] =
    useState<BookingHistoryItem | null>(null);
  const [isCancelDialogOpen, setIsCancelDialogOpen] = useState(false);

  const requestIdRef = useRef<number>(0);
  const abortControllerRef = useRef<AbortController | null>(null);
  const hasLoadedForUserRef = useRef<string | null>(null);
  const activeUserIdRef = useRef<string | null>(user?.id ?? null);
  activeUserIdRef.current = user?.id ?? null;

  const fetchBookings = useCallback(
    async (options: {
      isInitial: boolean;
    }): Promise<BookingHistoryItem[] | null> => {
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
        setRevalidationWarning(null);
        setSelectedBooking((prev) => {
          if (!prev) return null;
          return (
            result.bookings.find((item) => item.id === prev.id) ?? prev
          );
        });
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

    setInteractionNotice(null);
    setSuccessMessage(null);
    setRevalidationWarning(null);
    setSelectedBooking(null);
    setIsCancelDialogOpen(false);

    void fetchBookings({
      isInitial: hasLoadedForUserRef.current !== currentUserId,
    });

    return () => {
      abortControllerRef.current?.abort();
    };
  }, [fetchBookings, user?.id]);

  const handleRequestCancel = useCallback(
    (booking: BookingHistoryItem) => {
      setSuccessMessage(null);
      setRevalidationWarning(null);

      if (!isBookingCancellable(booking)) {
        const reason =
          booking.event.deletedAt !== null
            ? `"${booking.event.name}" is no longer available and this booking cannot be cancelled.`
            : hasEventStarted(booking.event.startsAt)
              ? `"${booking.event.name}" has already started and can no longer be cancelled.`
              : `This booking for "${booking.event.name}" is no longer eligible for cancellation.`;
        setInteractionNotice(reason);
        void fetchBookings({ isInitial: false });
        return;
      }

      setInteractionNotice(null);
      setSelectedBooking(booking);
      setIsCancelDialogOpen(true);
    },
    [fetchBookings],
  );

  const handleCancellationConfirmed = useCallback(
    async (cancelled: BookingItem) => {
      // Cancel any earlier in-flight read so stale CONFIRMED snapshots cannot overwrite this state
      abortControllerRef.current?.abort();
      requestIdRef.current += 1;

      setBookings((prev) =>
        prev.map((item) =>
          item.id === cancelled.id
            ? mergeCancelledBooking(item, cancelled)
            : item,
        ),
      );
      setIsCancelDialogOpen(false);
      setSelectedBooking(null);
      setInteractionNotice(null);
      setErrorMessage(null);
      setRevalidationWarning(null);
      setSuccessMessage('Booking cancelled successfully.');

      // Revalidate history from backend while preserving confirmed cancelled state on refresh failure
      const controller = new AbortController();
      abortControllerRef.current = controller;
      const requestId = requestIdRef.current + 1;
      requestIdRef.current = requestId;
      const expectedUserId = activeUserIdRef.current;

      setIsRefreshing(true);
      try {
        const refreshed = await getMyBookings(controller.signal);
        if (
          controller.signal.aborted ||
          requestIdRef.current !== requestId ||
          activeUserIdRef.current !== expectedUserId
        ) {
          return;
        }
        hasLoadedForUserRef.current = expectedUserId;
        setBookings(refreshed.bookings);
        setRevalidationWarning(null);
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
        setRevalidationWarning(
          'Your booking was cancelled, but refreshed booking history could not be retrieved.',
        );
      } finally {
        if (
          requestIdRef.current === requestId &&
          activeUserIdRef.current === expectedUserId
        ) {
          setIsRefreshing(false);
        }
      }
    },
    [],
  );

  const handleRefreshHistory = useCallback(async () => {
    return fetchBookings({ isInitial: false });
  }, [fetchBookings]);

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

      {successMessage ? (
        <Alert variant="success">
          <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
          <AlertTitle>Booking updated</AlertTitle>
          <AlertDescription>{successMessage}</AlertDescription>
        </Alert>
      ) : null}

      {revalidationWarning ? (
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" aria-hidden="true" />
          <AlertTitle>History refresh needed</AlertTitle>
          <AlertDescription className="space-y-2">
            <p>{revalidationWarning}</p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isRefreshing}
              onClick={() => void fetchBookings({ isInitial: false })}
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              Refresh history
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}

      {interactionNotice ? (
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" aria-hidden="true" />
          <AlertTitle>Cancellation unavailable</AlertTitle>
          <AlertDescription>{interactionNotice}</AlertDescription>
        </Alert>
      ) : null}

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
                <BookingCard
                  key={booking.id}
                  booking={booking}
                  onRequestCancel={handleRequestCancel}
                />
              ))}
            </div>
          )}
        </div>
      )}

      <CancelBookingDialog
        booking={selectedBooking}
        open={isCancelDialogOpen}
        onOpenChange={(nextOpen) => {
          setIsCancelDialogOpen(nextOpen);
          if (!nextOpen) {
            setSelectedBooking(null);
          }
        }}
        onCancellationConfirmed={handleCancellationConfirmed}
        onRefreshHistory={handleRefreshHistory}
      />
    </div>
  );
}
