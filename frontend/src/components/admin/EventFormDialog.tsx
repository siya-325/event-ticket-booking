import { AlertCircle, Loader2 } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useAuth } from '@/hooks/useAuth';
import { normalizeApiError } from '@/lib/api-error';
import { getStoredToken } from '@/lib/auth-storage';
import { formatEventDateTime } from '@/lib/date';
import {
  getInitialEventFormValues,
  normalizeEventCode,
  validateEventForm,
  type EventFormErrors,
  type EventFormField,
  type EventFormValues,
} from '@/lib/event-form';
import { createAdminEvent, updateAdminEvent } from '@/services/events.service';
import type { EventItem } from '@/types/events';

interface EventFormDialogProps {
  mode: 'create' | 'edit';
  event: EventItem | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  availableCategories: string[];
  suggestedEventCode?: string;
  onSaved: (savedEvent: EventItem, mode: 'create' | 'edit') => Promise<void>;
  onRefreshUnfiltered: () => Promise<EventItem[] | null>;
}

function mapBackendFieldErrors(
  backendFields: Record<string, string>,
): EventFormErrors {
  const mapped: EventFormErrors = {};
  for (const [key, message] of Object.entries(backendFields)) {
    if (key === 'startsAt') {
      mapped.dateTime = message;
    } else if (
      key === 'eventCode' ||
      key === 'name' ||
      key === 'category' ||
      key === 'venue' ||
      key === 'ticketPrice' ||
      key === 'seatsAvailable'
    ) {
      mapped[key] = message;
    }
  }
  return mapped;
}

export function EventFormDialog({
  mode,
  event,
  open,
  onOpenChange,
  availableCategories,
  suggestedEventCode = '',
  onSaved,
  onRefreshUnfiltered,
}: EventFormDialogProps) {
  const { user } = useAuth();
  const suggestedCodeRef = useRef(suggestedEventCode);
  suggestedCodeRef.current = suggestedEventCode;

  const [values, setValues] = useState<EventFormValues>(() =>
    getInitialEventFormValues(
      mode === 'edit' ? event : null,
      suggestedEventCode,
    ),
  );
  const [fieldErrors, setFieldErrors] = useState<EventFormErrors>({});
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [uncertainNotice, setUncertainNotice] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const submittingRef = useRef(false);
  const activeSessionRef = useRef<{
    userId: string | null;
    token: string | null;
  }>({
    userId: user?.id ?? null,
    token: getStoredToken(),
  });
  activeSessionRef.current = {
    userId: user?.id ?? null,
    token: getStoredToken(),
  };

  const eventId = event?.id ?? null;

  useEffect(() => {
    if (!open) {
      return;
    }

    setValues(
      getInitialEventFormValues(
        mode === 'edit' ? event : null,
        suggestedCodeRef.current,
      ),
    );
    setFieldErrors({});
    setDialogError(null);
    setUncertainNotice(null);
    setIsSubmitting(false);
    submittingRef.current = false;
  }, [open, mode, eventId, event]);

  if (mode === 'edit' && !event) {
    return null;
  }

  const editCheck =
    mode === 'edit' && event
      ? validateEventForm(values, { mode: 'edit', originalEvent: event })
      : null;
  const hasEditChanges = editCheck ? editCheck.hasChanges : true;

  function updateField<K extends EventFormField>(
    field: K,
    nextValue: EventFormValues[K],
  ) {
    setValues((prev) => ({ ...prev, [field]: nextValue }));
    if (
      fieldErrors[field] ||
      ((field === 'eventDate' || field === 'eventTime') && fieldErrors.dateTime)
    ) {
      setFieldErrors((prev) => ({
        ...prev,
        [field]: undefined,
        ...(field === 'eventDate' || field === 'eventTime'
          ? { dateTime: undefined }
          : {}),
      }));
    }
    if (dialogError) {
      setDialogError(null);
    }
    if (uncertainNotice) {
      setUncertainNotice(null);
    }
  }

  async function handleSubmit(formEvent: FormEvent<HTMLFormElement>) {
    formEvent.preventDefault();

    if (submittingRef.current || isSubmitting) {
      return;
    }

    const validation = validateEventForm(values, {
      mode,
      originalEvent: mode === 'edit' ? event : null,
    });

    if (Object.keys(validation.errors).length > 0) {
      setFieldErrors(validation.errors);
      return;
    }

    if (
      mode === 'edit' &&
      (!event || !validation.hasChanges || !validation.updatePayload)
    ) {
      return;
    }

    if (mode === 'create' && !validation.createPayload) {
      return;
    }

    const capturedSession = {
      userId: activeSessionRef.current.userId,
      token: activeSessionRef.current.token,
    };

    submittingRef.current = true;
    setIsSubmitting(true);
    setFieldErrors({});
    setDialogError(null);
    setUncertainNotice(null);

    try {
      const savedEvent =
        mode === 'create'
          ? await createAdminEvent(validation.createPayload!)
          : await updateAdminEvent(event!.id, validation.updatePayload!);

      if (
        activeSessionRef.current.userId !== capturedSession.userId ||
        activeSessionRef.current.token !== capturedSession.token
      ) {
        return;
      }

      await onSaved(savedEvent, mode);
    } catch (error) {
      if (
        activeSessionRef.current.userId !== capturedSession.userId ||
        activeSessionRef.current.token !== capturedSession.token
      ) {
        return;
      }

      const normalized = normalizeApiError(error);

      if (normalized.kind === 'unauthorized') {
        return;
      }

      if (normalized.code === 'EVENT_CODE_ALREADY_EXISTS') {
        setFieldErrors({ eventCode: normalized.message });
      } else if (normalized.code === 'INVALID_EVENT_DATE') {
        setFieldErrors({
          dateTime:
            mode === 'edit'
              ? 'New date and time must be in the future.'
              : 'Event date and time must be in the future.',
        });
      } else if (normalized.code === 'VALIDATION_ERROR') {
        const mapped = mapBackendFieldErrors(normalized.fieldErrors);
        setFieldErrors(mapped);
        if (Object.keys(mapped).length === 0) {
          setDialogError(normalized.message);
        }
      } else if (normalized.code === 'EVENT_NOT_FOUND') {
        setDialogError(
          'This event could not be found and may have been deleted.',
        );
        void onRefreshUnfiltered();
      } else if (normalized.code === 'FORBIDDEN') {
        setDialogError(
          'Administrator privileges are required to manage events.',
        );
      } else if (
        normalized.kind === 'network' ||
        normalized.kind === 'server' ||
        normalized.kind === 'unknown'
      ) {
        const refreshed = await onRefreshUnfiltered();
        if (
          activeSessionRef.current.userId !== capturedSession.userId ||
          activeSessionRef.current.token !== capturedSession.token
        ) {
          return;
        }

        if (mode === 'create') {
          const targetCode = normalizeEventCode(values.eventCode);
          const matching = refreshed?.find(
            (item) => item.eventCode === targetCode,
          );
          setUncertainNotice(
            matching
              ? `We could not confirm the request response, though an active event with code ${matching.eventCode} ("${matching.name}") is currently listed. Please review the list before submitting again.`
              : refreshed === null
                ? "We couldn't confirm whether the event was created, and the event list could not be refreshed. Please refresh and verify before retrying."
                : `We couldn't confirm whether the event was created. Code ${targetCode} does not appear in active listings (note: soft-deleted event codes remain reserved). Please verify before submitting again.`,
          );
        } else if (event) {
          const latest = refreshed?.find((item) => item.id === event.id);
          setUncertainNotice(
            latest
              ? `We couldn't confirm the update response. The latest retrieved record shows "${latest.name}" (${latest.eventCode}) at ${latest.venue} scheduled for ${formatEventDateTime(latest.startsAt)}.`
              : refreshed === null
                ? "We couldn't confirm the update response, and latest event details could not be retrieved. Please refresh before submitting again."
                : "We couldn't confirm the update response, and this event no longer appears in the active event list.",
          );
        }
      } else {
        setDialogError(normalized.message);
      }
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (isSubmitting && !nextOpen) {
          return;
        }
        onOpenChange(nextOpen);
      }}
    >
      <DialogContent showCloseButton={!isSubmitting} className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>
            {mode === 'create' ? 'Create event' : 'Edit event'}
          </DialogTitle>
          <DialogDescription>
            {mode === 'create'
              ? 'Enter the event schedule, venue, pricing, and initial available seat capacity.'
              : 'Update event details. Only modified fields will be saved.'}
          </DialogDescription>
        </DialogHeader>

        {dialogError ? (
          <Alert variant="destructive">
            <AlertCircle className="h-4 w-4" aria-hidden="true" />
            <AlertTitle>Unable to save event</AlertTitle>
            <AlertDescription>{dialogError}</AlertDescription>
          </Alert>
        ) : null}

        {uncertainNotice ? (
          <Alert variant="destructive">
            <AlertCircle className="h-4 w-4" aria-hidden="true" />
            <AlertTitle>Unconfirmed save outcome</AlertTitle>
            <AlertDescription>{uncertainNotice}</AlertDescription>
          </Alert>
        ) : null}

        <form noValidate onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="event-form-code">Event code</Label>
              <Input
                id="event-form-code"
                type="text"
                placeholder="e.g. EVT-009"
                value={values.eventCode}
                onChange={(e) => updateField('eventCode', e.target.value)}
                disabled={isSubmitting}
                aria-invalid={Boolean(fieldErrors.eventCode)}
                aria-describedby={
                  fieldErrors.eventCode
                    ? 'event-form-code-error'
                    : 'event-form-code-hint'
                }
              />
              <p
                id="event-form-code-hint"
                className="text-xs text-muted-foreground"
              >
                {mode === 'create'
                  ? 'Pre-filled with the next available code; you can edit it. Normalized to uppercase and must be unique.'
                  : 'Normalized to uppercase and must be unique across all events.'}
              </p>
              {fieldErrors.eventCode ? (
                <p
                  id="event-form-code-error"
                  role="alert"
                  className="text-xs font-medium text-destructive"
                >
                  {fieldErrors.eventCode}
                </p>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="event-form-category">Category</Label>
              <Input
                id="event-form-category"
                type="text"
                list="admin-event-category-suggestions"
                placeholder="e.g. Concert, Workshop"
                value={values.category}
                onChange={(e) => updateField('category', e.target.value)}
                disabled={isSubmitting}
                aria-invalid={Boolean(fieldErrors.category)}
                aria-describedby={
                  fieldErrors.category ? 'event-form-category-error' : undefined
                }
              />
              <datalist id="admin-event-category-suggestions">
                {availableCategories.map((category) => (
                  <option key={category.toLowerCase()} value={category} />
                ))}
              </datalist>
              {fieldErrors.category ? (
                <p
                  id="event-form-category-error"
                  role="alert"
                  className="text-xs font-medium text-destructive"
                >
                  {fieldErrors.category}
                </p>
              ) : null}
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="event-form-name">Event name</Label>
            <Input
              id="event-form-name"
              type="text"
              placeholder="e.g. Summer Music Festival"
              value={values.name}
              onChange={(e) => updateField('name', e.target.value)}
              disabled={isSubmitting}
              aria-invalid={Boolean(fieldErrors.name)}
              aria-describedby={
                fieldErrors.name ? 'event-form-name-error' : undefined
              }
            />
            {fieldErrors.name ? (
              <p
                id="event-form-name-error"
                role="alert"
                className="text-xs font-medium text-destructive"
              >
                {fieldErrors.name}
              </p>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="event-form-venue">Venue</Label>
            <Input
              id="event-form-venue"
              type="text"
              placeholder="e.g. Riverfront Event Centre, Ahmedabad"
              value={values.venue}
              onChange={(e) => updateField('venue', e.target.value)}
              disabled={isSubmitting}
              aria-invalid={Boolean(fieldErrors.venue)}
              aria-describedby={
                fieldErrors.venue ? 'event-form-venue-error' : undefined
              }
            />
            {fieldErrors.venue ? (
              <p
                id="event-form-venue-error"
                role="alert"
                className="text-xs font-medium text-destructive"
              >
                {fieldErrors.venue}
              </p>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="event-form-date">Event date</Label>
                <Input
                  id="event-form-date"
                  type="date"
                  value={values.eventDate}
                  onChange={(e) => updateField('eventDate', e.target.value)}
                  disabled={isSubmitting}
                  aria-invalid={Boolean(
                    fieldErrors.eventDate || fieldErrors.dateTime,
                  )}
                  aria-describedby={
                    [
                      fieldErrors.eventDate ? 'event-form-date-error' : null,
                      fieldErrors.dateTime ? 'event-form-datetime-error' : null,
                    ]
                      .filter(Boolean)
                      .join(' ') || undefined
                  }
                />
                {fieldErrors.eventDate ? (
                  <p
                    id="event-form-date-error"
                    role="alert"
                    className="text-xs font-medium text-destructive"
                  >
                    {fieldErrors.eventDate}
                  </p>
                ) : null}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="event-form-time">Event time</Label>
                <Input
                  id="event-form-time"
                  type="time"
                  value={values.eventTime}
                  onChange={(e) => updateField('eventTime', e.target.value)}
                  disabled={isSubmitting}
                  aria-invalid={Boolean(
                    fieldErrors.eventTime || fieldErrors.dateTime,
                  )}
                  aria-describedby={
                    [
                      fieldErrors.eventTime ? 'event-form-time-error' : null,
                      fieldErrors.dateTime ? 'event-form-datetime-error' : null,
                    ]
                      .filter(Boolean)
                      .join(' ') || undefined
                  }
                />
                {fieldErrors.eventTime ? (
                  <p
                    id="event-form-time-error"
                    role="alert"
                    className="text-xs font-medium text-destructive"
                  >
                    {fieldErrors.eventTime}
                  </p>
                ) : null}
              </div>
            </div>

            {fieldErrors.dateTime ? (
              <p
                id="event-form-datetime-error"
                data-testid="event-form-datetime-error"
                role="alert"
                className="text-xs font-medium text-destructive"
              >
                {fieldErrors.dateTime}
              </p>
            ) : null}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="event-form-price">Ticket price (₹)</Label>
              <Input
                id="event-form-price"
                type="text"
                inputMode="decimal"
                placeholder="0.00"
                value={values.ticketPrice}
                onChange={(e) => updateField('ticketPrice', e.target.value)}
                disabled={isSubmitting}
                aria-invalid={Boolean(fieldErrors.ticketPrice)}
                aria-describedby={
                  fieldErrors.ticketPrice ? 'event-form-price-error' : undefined
                }
              />
              {fieldErrors.ticketPrice ? (
                <p
                  id="event-form-price-error"
                  role="alert"
                  className="text-xs font-medium text-destructive"
                >
                  {fieldErrors.ticketPrice}
                </p>
              ) : null}
            </div>

            {mode === 'create' ? (
              <div className="space-y-1.5">
                <Label htmlFor="event-form-seats">
                  Initial available seats
                </Label>
                <Input
                  id="event-form-seats"
                  type="text"
                  inputMode="numeric"
                  placeholder="e.g. 100"
                  value={values.seatsAvailable}
                  onChange={(e) =>
                    updateField('seatsAvailable', e.target.value)
                  }
                  disabled={isSubmitting}
                  aria-invalid={Boolean(fieldErrors.seatsAvailable)}
                  aria-describedby={
                    fieldErrors.seatsAvailable
                      ? 'event-form-seats-error'
                      : undefined
                  }
                />
                {fieldErrors.seatsAvailable ? (
                  <p
                    id="event-form-seats-error"
                    role="alert"
                    className="text-xs font-medium text-destructive"
                  >
                    {fieldErrors.seatsAvailable}
                  </p>
                ) : null}
              </div>
            ) : (
              <div className="space-y-1.5">
                <Label htmlFor="event-form-seats-readonly">
                  Available seats
                </Label>
                <Input
                  id="event-form-seats-readonly"
                  type="text"
                  readOnly
                  value={
                    event ? event.seatsAvailable.toLocaleString('en-IN') : ''
                  }
                  className="bg-muted/50 text-muted-foreground"
                />
                <p className="text-xs text-muted-foreground">
                  Seat additions are managed separately through Add seats.
                </p>
              </div>
            )}
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={isSubmitting}
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={isSubmitting || (mode === 'edit' && !hasEditChanges)}
            >
              {isSubmitting ? (
                <>
                  <Loader2
                    className="h-4 w-4 animate-spin"
                    aria-hidden="true"
                  />
                  {mode === 'create'
                    ? 'Creating event...'
                    : 'Saving changes...'}
                </>
              ) : mode === 'create' ? (
                'Create event'
              ) : (
                'Save changes'
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
