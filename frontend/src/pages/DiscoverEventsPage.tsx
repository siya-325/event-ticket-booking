import { CalendarDays, RefreshCw, SearchX } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActiveFilters } from '@/components/events/ActiveFilters';
import { EventFilters } from '@/components/events/EventFilters';
import { EventGrid, EventGridSkeleton } from '@/components/events/EventGrid';
import { EmptyState } from '@/components/shared/EmptyState';
import { ErrorState } from '@/components/shared/ErrorState';
import { PageHeader } from '@/components/shared/PageHeader';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/hooks/useAuth';
import { normalizeApiError } from '@/lib/api-error';
import {
  INITIAL_EVENT_FILTERS,
  buildEventSearchParams,
  deriveCategoryOptions,
  hasActiveSearchCriteria,
  type EventFilterValues,
} from '@/lib/event-filters';
import { listUpcomingEvents, searchEvents } from '@/services/events.service';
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
    }) => {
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
          return;
        }

        hasLoadedOnceRef.current = true;
        setEvents(result.events);
        if (!useSearchEndpoint) {
          setUnfilteredEvents(result.events);
        }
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
    },
    [],
  );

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
          <EventGrid events={events} />
        </div>
      )}
    </div>
  );
}
