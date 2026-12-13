import { AlertCircle, CalendarDays, RefreshCw, SearchX } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActiveFilters } from '@/components/events/ActiveFilters';
import {
  BookingDialog,
  type AvailabilityRefreshOutcome,
} from '@/components/events/BookingDialog';
import { EventFilters } from '@/components/events/EventFilters';
import { EventGrid, EventGridSkeleton } from '@/components/events/EventGrid';
import { EmptyState } from '@/components/shared/EmptyState';
import { ErrorState } from '@/components/shared/ErrorState';
import { PageHeader } from '@/components/shared/PageHeader';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/hooks/useAuth';
import { normalizeApiError } from '@/lib/api-error';
import { hasEventStarted } from '@/lib/date';
import {
  INITIAL_EVENT_FILTERS,
  buildEventSearchParams,
  deriveCategoryOptions,
  hasActiveSearchCriteria,
  type EventFilterValues,
} from '@/lib/event-filters';
import { listUpcomingEvents, searchEvents } from '@/services/events.service';
import type { BookEventResponseData } from '@/types/bookings';
import type { EventItem } from '@/types/events';

const SEARCH_DEBOUNCE_MS = 300;

export function DiscoverEventsPage() {
  const { user } = useAuth();
  const [events, setEvents] = useState<EventItem[]>([]);
  const [unfilteredEvents, setUnfilteredEvents] = useState<EventItem[]>([]);
  const [nameInput, setNameInput] = useState('');
  const [appliedName, setAppliedName] = useState('');
  const [appliedFilters, setAppliedFilters] = useState<EventFilterValues>(
    INITIAL_EVENT_FILTERS,
  );
  const [isInitialLoading, setIsInitialLoading] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [interactionNotice, setInteractionNotice] = useState<string | null>(
    null,
  );
  const [selectedEvent, setSelectedEvent] = useState<EventItem | null>(null);
  const [isBookingDialogOpen, setIsBookingDialogOpen] = useState(false);

  const requestIdRef = useRef<number>(0);
  const abortControllerRef = useRef<AbortController | null>(null);
  const hasLoadedOnceRef = useRef<boolean>(false);
  const debounceTimerRef = useRef<number | null>(null);
  const activeUserIdRef = useRef<string | null>(user?.id ?? null);
  activeUserIdRef.current = user?.id ?? null;

  const isFiltered = hasActiveSearchCriteria(appliedName, appliedFilters);

  const availableCategories = useMemo(
    () => deriveCategoryOptions(unfilteredEvents, appliedFilters.category),
    [unfilteredEvents, appliedFilters.category],
  );

  const fetchEvents = useCallback(
    async (options: {
      name: string;
      filters: EventFilterValues;
      isInitial: boolean;
    }): Promise<{ events: EventItem[] } | null> => {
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

      const useSearchEndpoint = hasActiveSearchCriteria(
        options.name,
        options.filters,
      );

      try {
        const result = useSearchEndpoint
          ? await searchEvents(
              buildEventSearchParams(options.name, options.filters),
              controller.signal,
            )
          : await listUpcomingEvents(controller.signal);

        if (
          controller.signal.aborted ||
          requestIdRef.current !== requestId ||
          activeUserIdRef.current !== expectedUserId
        ) {
          return null;
        }

        hasLoadedOnceRef.current = true;
        setEvents(result.events);
        if (!useSearchEndpoint) {
          setUnfilteredEvents(result.events);
        }
        setIsInitialLoading(false);
        setIsRefreshing(false);
        return { events: result.events };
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
    setSelectedEvent(null);
    setIsBookingDialogOpen(false);
    setInteractionNotice(null);
  }, [user?.id]);

  useEffect(() => {
    void fetchEvents({
      name: appliedName,
      filters: appliedFilters,
      isInitial: !hasLoadedOnceRef.current,
    });

    return () => {
      abortControllerRef.current?.abort();
    };
  }, [fetchEvents, appliedName, appliedFilters, user?.id]);

  useEffect(() => {
    return () => {
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
      }
    };
  }, []);

  function clearPendingDebounce() {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
  }

  function handleNameInputChange(nextValue: string) {
    setNameInput(nextValue);
    clearPendingDebounce();
    debounceTimerRef.current = window.setTimeout(() => {
      debounceTimerRef.current = null;
      setAppliedName(nextValue);
    }, SEARCH_DEBOUNCE_MS);
  }

  function handleRemoveName() {
    clearPendingDebounce();
    setNameInput('');
    setAppliedName('');
  }

  function handleRemoveFilter(key: keyof EventFilterValues) {
    setAppliedFilters((prev) => ({
      ...prev,
      [key]: '',
    }));
  }

  function handleResetAdvancedFilters() {
    setAppliedFilters(INITIAL_EVENT_FILTERS);
  }

  function handleClearAll() {
    clearPendingDebounce();
    setNameInput('');
    setAppliedName('');
    setAppliedFilters(INITIAL_EVENT_FILTERS);
  }

  function handleSelectEventForBooking(event: EventItem) {
    if (hasEventStarted(event.startsAt)) {
      setInteractionNotice(
        `"${event.name}" has already started and can no longer be booked.`,
      );
      void fetchEvents({
        name: appliedName,
        filters: appliedFilters,
        isInitial: false,
      });
      return;
    }

    setInteractionNotice(null);
    setSelectedEvent(event);
    setIsBookingDialogOpen(true);
  }

  const handleEventUpdated = useCallback((updatedEvent: EventItem) => {
    setSelectedEvent(updatedEvent);
    setEvents((prev) =>
      prev.map((item) => (item.id === updatedEvent.id ? updatedEvent : item)),
    );
    setUnfilteredEvents((prev) =>
      prev.map((item) => (item.id === updatedEvent.id ? updatedEvent : item)),
    );
  }, []);

  const handleRefreshDiscovery = useCallback(async () => {
    await fetchEvents({
      name: appliedName,
      filters: appliedFilters,
      isInitial: false,
    });
  }, [fetchEvents, appliedName, appliedFilters]);

  const handleBookingConfirmed = useCallback(
    async (
      result: BookEventResponseData,
    ): Promise<{ revalidated: boolean }> => {
      // Update inventory strictly from confirmed backend response (no optimistic deduction)
      setEvents((prev) =>
        prev.map((item) =>
          item.id === result.booking.eventId
            ? { ...item, seatsAvailable: result.seatsAvailable }
            : item,
        ),
      );
      setUnfilteredEvents((prev) =>
        prev.map((item) =>
          item.id === result.booking.eventId
            ? { ...item, seatsAvailable: result.seatsAvailable }
            : item,
        ),
      );
      setSelectedEvent((prev) =>
        prev && prev.id === result.booking.eventId
          ? { ...prev, seatsAvailable: result.seatsAvailable }
          : prev,
      );

      // Revalidate discovery results while preserving confirmed success state if revalidation fails
      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      const requestId = requestIdRef.current + 1;
      requestIdRef.current = requestId;
      const expectedUserId = activeUserIdRef.current;
      const useSearchEndpoint = hasActiveSearchCriteria(
        appliedName,
        appliedFilters,
      );

      try {
        const refreshed = useSearchEndpoint
          ? await searchEvents(
              buildEventSearchParams(appliedName, appliedFilters),
              controller.signal,
            )
          : await listUpcomingEvents(controller.signal);

        if (
          controller.signal.aborted ||
          requestIdRef.current !== requestId ||
          activeUserIdRef.current !== expectedUserId
        ) {
          return { revalidated: true };
        }

        setEvents(refreshed.events);
        if (!useSearchEndpoint) {
          setUnfilteredEvents(refreshed.events);
        }
        return { revalidated: true };
      } catch (error) {
        const normalized = normalizeApiError(error);
        if (normalized.kind === 'cancelled' || controller.signal.aborted) {
          return { revalidated: true };
        }
        return { revalidated: false };
      }
    },
    [appliedName, appliedFilters],
  );

  const handleRefreshEventAvailability = useCallback(
    async (eventId: string): Promise<AvailabilityRefreshOutcome> => {
      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      const requestId = requestIdRef.current + 1;
      requestIdRef.current = requestId;
      const expectedUserId = activeUserIdRef.current;
      const useSearchEndpoint = hasActiveSearchCriteria(
        appliedName,
        appliedFilters,
      );

      try {
        const activeResult = useSearchEndpoint
          ? await searchEvents(
              buildEventSearchParams(appliedName, appliedFilters),
              controller.signal,
            )
          : await listUpcomingEvents(controller.signal);

        if (
          controller.signal.aborted ||
          requestIdRef.current !== requestId ||
          activeUserIdRef.current !== expectedUserId
        ) {
          return { event: null, failed: true };
        }

        setEvents(activeResult.events);
        if (!useSearchEndpoint) {
          setUnfilteredEvents(activeResult.events);
        }

        const matchedInActive = activeResult.events.find(
          (item) => item.id === eventId,
        );
        if (matchedInActive) {
          return { event: matchedInActive, failed: false };
        }

        if (!useSearchEndpoint) {
          return { event: null, failed: false };
        }

        // Active search filters may exclude the selected event; query unfiltered upcoming list
        const unfilteredResult = await listUpcomingEvents(controller.signal);

        if (
          controller.signal.aborted ||
          requestIdRef.current !== requestId ||
          activeUserIdRef.current !== expectedUserId
        ) {
          return { event: null, failed: true };
        }

        setUnfilteredEvents(unfilteredResult.events);
        const matchedInUnfiltered = unfilteredResult.events.find(
          (item) => item.id === eventId,
        );
        return {
          event: matchedInUnfiltered ?? null,
          failed: false,
        };
      } catch {
        return { event: null, failed: true };
      }
    },
    [appliedName, appliedFilters],
  );

  const countLabel = isFiltered
    ? events.length === 1
      ? '1 matching event'
      : `${events.length} matching events`
    : events.length === 1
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
            onClick={() =>
              void fetchEvents({
                name: appliedName,
                filters: appliedFilters,
                isInitial: false,
              })
            }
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

      <div className="space-y-3">
        <EventFilters
          nameQuery={nameInput}
          onNameQueryChange={handleNameInputChange}
          appliedFilters={appliedFilters}
          availableCategories={availableCategories}
          onApplyFilters={setAppliedFilters}
          onResetFilters={handleResetAdvancedFilters}
        />

        <ActiveFilters
          appliedName={appliedName}
          appliedFilters={appliedFilters}
          onRemoveName={handleRemoveName}
          onRemoveFilter={handleRemoveFilter}
          onClearAll={handleClearAll}
        />
      </div>

      {interactionNotice ? (
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" aria-hidden="true" />
          <AlertTitle>Event unavailable</AlertTitle>
          <AlertDescription>{interactionNotice}</AlertDescription>
        </Alert>
      ) : null}

      {isInitialLoading ? (
        <EventGridSkeleton />
      ) : errorMessage ? (
        <ErrorState
          title="Unable to load events"
          message={errorMessage}
          onRetry={() =>
            void fetchEvents({
              name: appliedName,
              filters: appliedFilters,
              isInitial: !hasLoadedOnceRef.current,
            })
          }
        />
      ) : events.length === 0 ? (
        isFiltered ? (
          <EmptyState
            icon={SearchX}
            title="No matching events"
            description="No upcoming events match your current search or filter criteria."
            action={
              <Button type="button" variant="outline" onClick={handleClearAll}>
                Clear all filters
              </Button>
            }
          />
        ) : (
          <EmptyState
            icon={CalendarDays}
            title="No upcoming events available"
            description="Check back soon for newly scheduled concerts, conferences, workshops, and live experiences."
            action={
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  void fetchEvents({
                    name: appliedName,
                    filters: appliedFilters,
                    isInitial: false,
                  })
                }
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Refresh
              </Button>
            }
          />
        )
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
          <EventGrid
            events={events}
            onBookEvent={handleSelectEventForBooking}
          />
        </div>
      )}

      <BookingDialog
        event={selectedEvent}
        open={isBookingDialogOpen}
        onOpenChange={setIsBookingDialogOpen}
        onEventUpdated={handleEventUpdated}
        onBookingConfirmed={handleBookingConfirmed}
        onRefreshEventAvailability={handleRefreshEventAvailability}
        onRefreshDiscovery={handleRefreshDiscovery}
      />
    </div>
  );
}
