import {
  AlertCircle,
  CalendarDays,
  CheckCircle2,
  Plus,
  RefreshCw,
  SearchX,
  Ticket,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AdminEventCard } from '@/components/admin/AdminEventCard';
import { AdminEventsTable } from '@/components/admin/AdminEventsTable';
import { AdminEventSummary } from '@/components/admin/AdminEventSummary';
import { AdminStatusTabs } from '@/components/admin/AdminStatusTabs';
import { AddSeatsDialog } from '@/components/admin/AddSeatsDialog';
import { DeleteEventDialog } from '@/components/admin/DeleteEventDialog';
import { EventFormDialog } from '@/components/admin/EventFormDialog';
import { ActiveFilters } from '@/components/events/ActiveFilters';
import { EventFilters } from '@/components/events/EventFilters';
import { EmptyState } from '@/components/shared/EmptyState';
import { ErrorState } from '@/components/shared/ErrorState';
import { PageHeader } from '@/components/shared/PageHeader';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/hooks/useAuth';
import {
  canAddSeatsToEvent,
  computeAdminEventSummary,
  filterAdminEventsByStatus,
  type AdminEventStatusFilter,
} from '@/lib/admin-events';
import { normalizeApiError } from '@/lib/api-error';
import {
  INITIAL_EVENT_FILTERS,
  buildEventSearchParams,
  deriveCategoryOptions,
  hasActiveSearchCriteria,
  type EventFilterValues,
} from '@/lib/event-filters';
import { suggestNextEventCode } from '@/lib/event-form';
import { listAdminEvents, searchAdminEvents } from '@/services/events.service';
import type { AddSeatsResponseData, EventItem } from '@/types/events';

const SEARCH_DEBOUNCE_MS = 300;

function AdminEventsSkeleton() {
  return (
    <div
      className="space-y-6"
      aria-busy="true"
      aria-label="Loading administrator events"
    >
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[0, 1, 2, 3].map((item) => (
          <div
            key={item}
            className="rounded-xl border border-border bg-card px-4 py-3.5"
          >
            <Skeleton className="h-3.5 w-24" />
            <Skeleton className="mt-2 h-7 w-12" />
          </div>
        ))}
      </div>
      <div className="rounded-xl border border-border bg-card p-4">
        <div className="space-y-3">
          {[0, 1, 2, 3].map((row) => (
            <div key={row} className="flex items-center justify-between gap-4">
              <Skeleton className="h-5 w-48" />
              <Skeleton className="h-5 w-24" />
              <Skeleton className="h-5 w-36" />
              <Skeleton className="h-5 w-28" />
              <Skeleton className="h-5 w-16" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function getEmptyTabCopy(status: AdminEventStatusFilter): {
  title: string;
  description: string;
} {
  switch (status) {
    case 'upcoming':
      return {
        title: 'No upcoming events',
        description:
          'There are no upcoming events in the current view. Create an event or switch tabs to review past events.',
      };
    case 'past':
      return {
        title: 'No past events',
        description:
          'Historical events that have already started will appear here.',
      };
    case 'sold_out':
      return {
        title: 'No sold-out upcoming events',
        description:
          'Upcoming events with zero available seats will appear here.',
      };
    default:
      return {
        title: 'No matching events',
        description: 'No events match this view.',
      };
  }
}

export function AdminEventsPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'ADMIN';

  const [events, setEvents] = useState<EventItem[]>([]);
  const [unfilteredEvents, setUnfilteredEvents] = useState<EventItem[]>([]);
  const [selectedStatus, setSelectedStatus] =
    useState<AdminEventStatusFilter>('all');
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
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [revalidationWarning, setRevalidationWarning] = useState<string | null>(
    null,
  );

  const [isFormDialogOpen, setIsFormDialogOpen] = useState(false);
  const [formMode, setFormMode] = useState<'create' | 'edit'>('create');
  const [editingEvent, setEditingEvent] = useState<EventItem | null>(null);
  const [seatAdditionEvent, setSeatAdditionEvent] = useState<EventItem | null>(
    null,
  );
  const [isAddSeatsDialogOpen, setIsAddSeatsDialogOpen] = useState(false);
  const [deletingEvent, setDeletingEvent] = useState<EventItem | null>(null);
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);

  const requestIdRef = useRef<number>(0);
  const abortControllerRef = useRef<AbortController | null>(null);
  const hasLoadedForUserRef = useRef<string | null>(null);
  const debounceTimerRef = useRef<number | null>(null);
  const activeUserIdRef = useRef<string | null>(user?.id ?? null);
  const activeIsAdminRef = useRef<boolean>(isAdmin);
  activeUserIdRef.current = user?.id ?? null;
  activeIsAdminRef.current = isAdmin;

  const isFiltered = hasActiveSearchCriteria(appliedName, appliedFilters);

  const availableCategories = useMemo(
    () => deriveCategoryOptions(unfilteredEvents, appliedFilters.category),
    [unfilteredEvents, appliedFilters.category],
  );

  const suggestedEventCode = useMemo(
    () => suggestNextEventCode(unfilteredEvents),
    [unfilteredEvents],
  );

  const summaryStats = useMemo(
    () => computeAdminEventSummary(unfilteredEvents),
    [unfilteredEvents],
  );

  const visibleEvents = useMemo(
    () => filterAdminEventsByStatus(events, selectedStatus),
    [events, selectedStatus],
  );

  const fetchAdminEvents = useCallback(
    async (options: {
      name: string;
      filters: EventFilterValues;
      isInitial: boolean;
      refreshUnfilteredToo?: boolean;
    }): Promise<{ ok: boolean; unfiltered: EventItem[] | null }> => {
      if (!activeIsAdminRef.current || !activeUserIdRef.current) {
        return { ok: false, unfiltered: null };
      }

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
        if (useSearchEndpoint) {
          const [searchResult, unfilteredResult] = await Promise.all([
            searchAdminEvents(
              buildEventSearchParams(options.name, options.filters),
              controller.signal,
            ),
            options.refreshUnfilteredToo
              ? listAdminEvents(controller.signal)
              : Promise.resolve(null),
          ]);

          if (
            controller.signal.aborted ||
            requestIdRef.current !== requestId ||
            activeUserIdRef.current !== expectedUserId ||
            !activeIsAdminRef.current
          ) {
            return { ok: false, unfiltered: null };
          }

          hasLoadedForUserRef.current = expectedUserId;
          setEvents(searchResult.events);
          if (unfilteredResult) {
            setUnfilteredEvents(unfilteredResult.events);
          }
          setRevalidationWarning(null);
          setIsInitialLoading(false);
          setIsRefreshing(false);
          return {
            ok: true,
            unfiltered: unfilteredResult ? unfilteredResult.events : null,
          };
        }

        const result = await listAdminEvents(controller.signal);

        if (
          controller.signal.aborted ||
          requestIdRef.current !== requestId ||
          activeUserIdRef.current !== expectedUserId ||
          !activeIsAdminRef.current
        ) {
          return { ok: false, unfiltered: null };
        }

        hasLoadedForUserRef.current = expectedUserId;
        setEvents(result.events);
        setUnfilteredEvents(result.events);
        setRevalidationWarning(null);
        setIsInitialLoading(false);
        setIsRefreshing(false);
        return { ok: true, unfiltered: result.events };
      } catch (error) {
        const normalized = normalizeApiError(error);
        if (normalized.kind === 'cancelled' || controller.signal.aborted) {
          return { ok: false, unfiltered: null };
        }

        if (
          requestIdRef.current !== requestId ||
          activeUserIdRef.current !== expectedUserId
        ) {
          return { ok: false, unfiltered: null };
        }

        setErrorMessage(normalized.message);
        setIsInitialLoading(false);
        setIsRefreshing(false);
        return { ok: false, unfiltered: null };
      }
    },
    [],
  );

  useEffect(() => {
    const currentUserId = user?.id ?? null;
    if (!isAdmin || !currentUserId) {
      abortControllerRef.current?.abort();
      requestIdRef.current += 1;
      hasLoadedForUserRef.current = null;
      setEvents([]);
      setUnfilteredEvents([]);
      setErrorMessage(null);
      setInteractionNotice(null);
      setSuccessMessage(null);
      setRevalidationWarning(null);
      setIsFormDialogOpen(false);
      setEditingEvent(null);
      setIsAddSeatsDialogOpen(false);
      setSeatAdditionEvent(null);
      setIsDeleteDialogOpen(false);
      setDeletingEvent(null);
      setIsInitialLoading(false);
      setIsRefreshing(false);
      return;
    }

    if (hasLoadedForUserRef.current !== currentUserId) {
      setEvents([]);
      setUnfilteredEvents([]);
      setSelectedStatus('all');
      setNameInput('');
      setAppliedName('');
      setAppliedFilters(INITIAL_EVENT_FILTERS);
      setErrorMessage(null);
      setInteractionNotice(null);
      setSuccessMessage(null);
      setRevalidationWarning(null);
      setIsFormDialogOpen(false);
      setEditingEvent(null);
      setIsAddSeatsDialogOpen(false);
      setSeatAdditionEvent(null);
      setIsDeleteDialogOpen(false);
      setDeletingEvent(null);
    }

    void fetchAdminEvents({
      name: appliedName,
      filters: appliedFilters,
      isInitial: hasLoadedForUserRef.current !== currentUserId,
    });

    return () => {
      abortControllerRef.current?.abort();
    };
  }, [fetchAdminEvents, appliedName, appliedFilters, user?.id, isAdmin]);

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

  function handleClearAll() {
    clearPendingDebounce();
    setNameInput('');
    setAppliedName('');
    setAppliedFilters(INITIAL_EVENT_FILTERS);
  }

  function handleOpenCreateDialog() {
    setFormMode('create');
    setEditingEvent(null);
    setInteractionNotice(null);
    setSuccessMessage(null);
    setRevalidationWarning(null);
    setIsFormDialogOpen(true);
  }

  const handleOpenEditDialog = useCallback((target: EventItem) => {
    setFormMode('edit');
    setEditingEvent(target);
    setInteractionNotice(null);
    setSuccessMessage(null);
    setRevalidationWarning(null);
    setIsFormDialogOpen(true);
  }, []);

  const handleOpenAddSeatsDialog = useCallback(
    (target: EventItem) => {
      setSuccessMessage(null);
      setRevalidationWarning(null);

      if (!canAddSeatsToEvent(target)) {
        setInteractionNotice(
          `"${target.name}" has already started. Additional seats cannot be added.`,
        );
        void fetchAdminEvents({
          name: appliedName,
          filters: appliedFilters,
          isInitial: false,
          refreshUnfilteredToo: true,
        });
        return;
      }

      setInteractionNotice(null);
      setSeatAdditionEvent(target);
      setIsAddSeatsDialogOpen(true);
    },
    [fetchAdminEvents, appliedName, appliedFilters],
  );

  const handleOpenDeleteDialog = useCallback((target: EventItem) => {
    setInteractionNotice(null);
    setSuccessMessage(null);
    setRevalidationWarning(null);
    setDeletingEvent(target);
    setIsDeleteDialogOpen(true);
  }, []);

  const handleRefreshUnfilteredForRecovery = useCallback(async (): Promise<
    EventItem[] | null
  > => {
    if (!activeIsAdminRef.current || !activeUserIdRef.current) {
      return null;
    }

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    const requestId = requestIdRef.current + 1;
    requestIdRef.current = requestId;
    const expectedUserId = activeUserIdRef.current;

    try {
      const result = await listAdminEvents(controller.signal);
      if (
        controller.signal.aborted ||
        requestIdRef.current !== requestId ||
        activeUserIdRef.current !== expectedUserId ||
        !activeIsAdminRef.current
      ) {
        return null;
      }

      hasLoadedForUserRef.current = expectedUserId;
      setUnfilteredEvents(result.events);
      if (!hasActiveSearchCriteria(appliedName, appliedFilters)) {
        setEvents(result.events);
      }
      return result.events;
    } catch {
      return null;
    }
  }, [appliedName, appliedFilters]);

  const revalidateAfterMutation = useCallback(
    async (warningOnFailure: string) => {
      const refreshed = await fetchAdminEvents({
        name: appliedName,
        filters: appliedFilters,
        isInitial: false,
        refreshUnfilteredToo: true,
      });

      if (!refreshed.ok) {
        setErrorMessage(null);
        setRevalidationWarning(warningOnFailure);
      }
    },
    [fetchAdminEvents, appliedName, appliedFilters],
  );

  const handleEventSaved = useCallback(
    async (savedEvent: EventItem, savedMode: 'create' | 'edit') => {
      setIsFormDialogOpen(false);
      setEditingEvent(null);
      setErrorMessage(null);
      setInteractionNotice(null);
      setRevalidationWarning(null);
      setSuccessMessage(
        savedMode === 'create'
          ? 'Event created successfully.'
          : 'Event updated successfully.',
      );

      if (savedMode === 'edit') {
        setUnfilteredEvents((prev) =>
          prev.map((item) => (item.id === savedEvent.id ? savedEvent : item)),
        );
        setEvents((prev) =>
          prev.map((item) => (item.id === savedEvent.id ? savedEvent : item)),
        );
      }

      await revalidateAfterMutation(
        savedMode === 'create'
          ? 'Event created successfully, but the event list could not be refreshed.'
          : 'Event updated successfully, but the event list could not be refreshed.',
      );
    },
    [revalidateAfterMutation],
  );

  const handleSeatsAdded = useCallback(
    async (result: AddSeatsResponseData) => {
      setIsAddSeatsDialogOpen(false);
      setSeatAdditionEvent(null);
      setErrorMessage(null);
      setInteractionNotice(null);
      setRevalidationWarning(null);
      setSuccessMessage('Seats added successfully.');

      setUnfilteredEvents((prev) =>
        prev.map((item) =>
          item.id === result.eventId
            ? { ...item, seatsAvailable: result.seatsAvailable }
            : item,
        ),
      );
      setEvents((prev) =>
        prev.map((item) =>
          item.id === result.eventId
            ? { ...item, seatsAvailable: result.seatsAvailable }
            : item,
        ),
      );

      await revalidateAfterMutation(
        'Seats added successfully, but the event list could not be refreshed.',
      );
    },
    [revalidateAfterMutation],
  );

  const handleEventDeleted = useCallback(
    async (deletedEventId: string) => {
      setIsDeleteDialogOpen(false);
      setDeletingEvent(null);
      setErrorMessage(null);
      setInteractionNotice(null);
      setRevalidationWarning(null);
      setSuccessMessage('Event deleted successfully.');

      setUnfilteredEvents((prev) =>
        prev.filter((item) => item.id !== deletedEventId),
      );
      setEvents((prev) => prev.filter((item) => item.id !== deletedEventId));

      await revalidateAfterMutation(
        'Event deleted successfully, but the event list could not be refreshed.',
      );
    },
    [revalidateAfterMutation],
  );

  if (!isAdmin) {
    return null;
  }

  const emptyTabCopy = getEmptyTabCopy(selectedStatus);
  const countLabel =
    visibleEvents.length === 1 ? '1 event' : `${visibleEvents.length} events`;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Manage events"
        description="Create, update, and manage your event inventory."
        actions={
          <>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                void fetchAdminEvents({
                  name: appliedName,
                  filters: appliedFilters,
                  isInitial: false,
                  refreshUnfilteredToo: true,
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
            <Button type="button" size="sm" onClick={handleOpenCreateDialog}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              Create event
            </Button>
          </>
        }
      />

      {successMessage ? (
        <Alert variant="success">
          <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
          <AlertTitle>Event inventory updated</AlertTitle>
          <AlertDescription>{successMessage}</AlertDescription>
        </Alert>
      ) : null}

      {interactionNotice ? (
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" aria-hidden="true" />
          <AlertTitle>Action unavailable</AlertTitle>
          <AlertDescription>{interactionNotice}</AlertDescription>
        </Alert>
      ) : null}

      {revalidationWarning ? (
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" aria-hidden="true" />
          <AlertTitle>Event list refresh needed</AlertTitle>
          <AlertDescription className="space-y-2">
            <p>{revalidationWarning}</p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isRefreshing}
              onClick={() =>
                void fetchAdminEvents({
                  name: appliedName,
                  filters: appliedFilters,
                  isInitial: false,
                  refreshUnfilteredToo: true,
                })
              }
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              Refresh events
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}

      {isInitialLoading ? (
        <AdminEventsSkeleton />
      ) : errorMessage && unfilteredEvents.length === 0 ? (
        <ErrorState
          title="Unable to load events"
          message={errorMessage}
          onRetry={() =>
            void fetchAdminEvents({
              name: appliedName,
              filters: appliedFilters,
              isInitial: hasLoadedForUserRef.current !== (user?.id ?? null),
              refreshUnfilteredToo: true,
            })
          }
        />
      ) : unfilteredEvents.length === 0 && !isFiltered ? (
        <EmptyState
          icon={CalendarDays}
          title="No active event records"
          description="Create your first event to start managing schedules, pricing, and seat capacity."
          action={
            <Button type="button" onClick={handleOpenCreateDialog}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              Create event
            </Button>
          }
        />
      ) : (
        <div className="space-y-5">
          <AdminEventSummary stats={summaryStats} />

          <div className="space-y-3">
            <EventFilters
              nameQuery={nameInput}
              onNameQueryChange={handleNameInputChange}
              appliedFilters={appliedFilters}
              availableCategories={availableCategories}
              onApplyFilters={setAppliedFilters}
              description="Narrow events by venue, category, local dates, or ticket price."
            />

            <ActiveFilters
              appliedName={appliedName}
              appliedFilters={appliedFilters}
              onRemoveName={handleRemoveName}
              onRemoveFilter={handleRemoveFilter}
              onClearAll={handleClearAll}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <AdminStatusTabs
              selectedStatus={selectedStatus}
              onSelectStatus={setSelectedStatus}
            />

            <div className="flex items-center gap-3 text-sm text-muted-foreground">
              <span>{countLabel}</span>
              {isRefreshing ? (
                <span role="status" aria-live="polite">
                  Updating results...
                </span>
              ) : null}
            </div>
          </div>

          {errorMessage ? (
            <ErrorState
              title="Unable to refresh events"
              message={errorMessage}
              onRetry={() =>
                void fetchAdminEvents({
                  name: appliedName,
                  filters: appliedFilters,
                  isInitial: false,
                  refreshUnfilteredToo: true,
                })
              }
            />
          ) : null}

          {events.length === 0 && isFiltered ? (
            <EmptyState
              icon={SearchX}
              title="No matching events"
              description="No events match your current search or filter criteria."
              action={
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleClearAll}
                >
                  Clear all filters
                </Button>
              }
            />
          ) : visibleEvents.length === 0 ? (
            <EmptyState
              icon={Ticket}
              title={emptyTabCopy.title}
              description={emptyTabCopy.description}
              action={
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setSelectedStatus('all')}
                >
                  View all events
                </Button>
              }
            />
          ) : (
            <>
              <AdminEventsTable
                events={visibleEvents}
                onEdit={handleOpenEditDialog}
                onAddSeats={handleOpenAddSeatsDialog}
                onDelete={handleOpenDeleteDialog}
              />
              <div className="space-y-3 md:hidden">
                {visibleEvents.map((event) => (
                  <AdminEventCard
                    key={event.id}
                    event={event}
                    onEdit={handleOpenEditDialog}
                    onAddSeats={handleOpenAddSeatsDialog}
                    onDelete={handleOpenDeleteDialog}
                  />
                ))}
              </div>
            </>
          )}
        </div>
      )}

      <EventFormDialog
        mode={formMode}
        event={editingEvent}
        open={isFormDialogOpen}
        onOpenChange={(nextOpen) => {
          setIsFormDialogOpen(nextOpen);
          if (!nextOpen) {
            setEditingEvent(null);
          }
        }}
        availableCategories={availableCategories}
        suggestedEventCode={suggestedEventCode}
        onSaved={handleEventSaved}
        onRefreshUnfiltered={handleRefreshUnfilteredForRecovery}
      />

      <AddSeatsDialog
        event={seatAdditionEvent}
        open={isAddSeatsDialogOpen}
        onOpenChange={(nextOpen) => {
          setIsAddSeatsDialogOpen(nextOpen);
          if (!nextOpen) {
            setSeatAdditionEvent(null);
          }
        }}
        onSeatsAdded={handleSeatsAdded}
        onRefreshUnfiltered={handleRefreshUnfilteredForRecovery}
      />

      <DeleteEventDialog
        event={deletingEvent}
        open={isDeleteDialogOpen}
        onOpenChange={(nextOpen) => {
          setIsDeleteDialogOpen(nextOpen);
          if (!nextOpen) {
            setDeletingEvent(null);
          }
        }}
        onDeleted={handleEventDeleted}
        onRefreshUnfiltered={handleRefreshUnfilteredForRecovery}
      />
    </div>
  );
}
