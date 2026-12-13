import { AlertCircle, Loader2, RefreshCw } from 'lucide-react';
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
import { Separator } from '@/components/ui/separator';
import { useAuth } from '@/hooks/useAuth';
import { canAddSeatsToEvent } from '@/lib/admin-events';
import { normalizeApiError } from '@/lib/api-error';
import { getStoredToken } from '@/lib/auth-storage';
import { MAX_PG_INT4 } from '@/lib/event-form';
import { addEventSeats } from '@/services/events.service';
import type { AddSeatsResponseData, EventItem } from '@/types/events';

interface AddSeatsDialogProps {
  event: EventItem | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSeatsAdded: (result: AddSeatsResponseData) => Promise<void>;
  onRefreshUnfiltered: () => Promise<EventItem[] | null>;
}

interface SeatAdditionValidation {
  seats: number | null;
  estimatedTotal: number | null;
  error: string | null;
}

function validateAdditionalSeats(
  rawValue: string,
  currentAvailable: number,
): SeatAdditionValidation {
  const trimmed = rawValue.trim();
  if (!trimmed) {
    return {
      seats: null,
      estimatedTotal: null,
      error: 'Please enter the number of additional seats.',
    };
  }

  if (trimmed.startsWith('-')) {
    return {
      seats: null,
      estimatedTotal: null,
      error: 'Additional seats must be at least 1.',
    };
  }

  if (/^\d+\.\d*$/.test(trimmed)) {
    return {
      seats: null,
      estimatedTotal: null,
      error: 'Additional seats must be a whole number.',
    };
  }

  if (!/^\d+$/.test(trimmed)) {
    return {
      seats: null,
      estimatedTotal: null,
      error: 'Please enter a valid whole number.',
    };
  }

  const seatsBigInt = BigInt(trimmed);
  if (seatsBigInt < 1n) {
    return {
      seats: null,
      estimatedTotal: null,
      error: 'Additional seats must be at least 1.',
    };
  }

  if (seatsBigInt > BigInt(MAX_PG_INT4)) {
    return {
      seats: null,
      estimatedTotal: null,
      error: 'Additional seats exceeds the supported integer column limit.',
    };
  }

  const projectedBigInt = BigInt(currentAvailable) + seatsBigInt;
  if (projectedBigInt > BigInt(MAX_PG_INT4)) {
    return {
      seats: null,
      estimatedTotal: null,
      error:
        'Estimated resulting availability exceeds the supported integer capacity limit.',
    };
  }

  return {
    seats: Number(seatsBigInt),
    estimatedTotal: Number(projectedBigInt),
    error: null,
  };
}

export function AddSeatsDialog({
  event,
  open,
  onOpenChange,
  onSeatsAdded,
  onRefreshUnfiltered,
}: AddSeatsDialogProps) {
  const { user } = useAuth();
  const [seatsInput, setSeatsInput] = useState('');
  const [hasSubmittedOnce, setHasSubmittedOnce] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [isIneligible, setIsIneligible] = useState(false);
  const [isUncertainOutcome, setIsUncertainOutcome] = useState(false);
  const [uncertaintyAcknowledged, setUncertaintyAcknowledged] = useState(false);
  const [isRefreshingAvailability, setIsRefreshingAvailability] =
    useState(false);
  const [refreshedEventSnapshot, setRefreshedEventSnapshot] =
    useState<EventItem | null>(null);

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
    if (!open || !eventId) {
      return;
    }

    setSeatsInput('');
    setHasSubmittedOnce(false);
    setIsSubmitting(false);
    setDialogError(null);
    setIsIneligible(false);
    setIsUncertainOutcome(false);
    setUncertaintyAcknowledged(false);
    setIsRefreshingAvailability(false);
    setRefreshedEventSnapshot(null);
    submittingRef.current = false;
  }, [open, eventId]);

  if (!event) {
    return null;
  }

  const activeEvent = refreshedEventSnapshot ?? event;
  const validation = validateAdditionalSeats(
    seatsInput,
    activeEvent.seatsAvailable,
  );
  const showFieldError =
    hasSubmittedOnce || seatsInput.trim().length > 0 ? validation.error : null;

  const isLockedByUncertainty = isUncertainOutcome && !uncertaintyAcknowledged;
  const canSubmit =
    !isSubmitting &&
    !isIneligible &&
    !isRefreshingAvailability &&
    !isLockedByUncertainty;

  async function refreshAuthoritativeEvent(
    capturedSession: { userId: string | null; token: string | null },
    targetEventId: string,
  ) {
    setIsRefreshingAvailability(true);
    try {
      const refreshedList = await onRefreshUnfiltered();
      if (
        activeSessionRef.current.userId !== capturedSession.userId ||
        activeSessionRef.current.token !== capturedSession.token
      ) {
        return;
      }

      if (refreshedList === null) {
        setDialogError(
          'The seat-addition outcome could not be confirmed, and current availability could not be retrieved. Please refresh and verify before attempting another addition.',
        );
        return;
      }

      const matched = refreshedList.find((item) => item.id === targetEventId);
      if (!matched) {
        setIsIneligible(true);
        setDialogError(
          'The seat-addition outcome could not be confirmed, and this event no longer appears in the active event list.',
        );
        return;
      }

      setRefreshedEventSnapshot(matched);
      if (!canAddSeatsToEvent(matched)) {
        setIsIneligible(true);
        setDialogError(
          'The seat-addition outcome could not be confirmed, and this event has already started.',
        );
        return;
      }

      setDialogError(
        `The seat-addition outcome could not be confirmed (latest retrieved availability: ${matched.seatsAvailable.toLocaleString('en-IN')} seats). Because concurrent bookings or additions may also change inventory, verify availability before submitting again.`,
      );
    } finally {
      setIsRefreshingAvailability(false);
    }
  }

  async function handleSubmit(formEvent: FormEvent<HTMLFormElement>) {
    formEvent.preventDefault();

    if (submittingRef.current || isSubmitting || isLockedByUncertainty) {
      return;
    }

    setHasSubmittedOnce(true);

    if (!canAddSeatsToEvent(activeEvent)) {
      setIsIneligible(true);
      setDialogError(
        'This event has already started. Additional seats cannot be added.',
      );
      void onRefreshUnfiltered();
      return;
    }

    if (validation.seats === null || validation.error !== null) {
      return;
    }

    const capturedSession = {
      userId: activeSessionRef.current.userId,
      token: activeSessionRef.current.token,
    };

    submittingRef.current = true;
    setIsSubmitting(true);
    setDialogError(null);

    try {
      const result = await addEventSeats(activeEvent.id, {
        seats: validation.seats,
      });

      if (
        activeSessionRef.current.userId !== capturedSession.userId ||
        activeSessionRef.current.token !== capturedSession.token
      ) {
        return;
      }

      await onSeatsAdded(result);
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

      if (normalized.code === 'SEAT_CAPACITY_LIMIT_EXCEEDED') {
        setDialogError(normalized.message);
      } else if (normalized.code === 'EVENT_ALREADY_STARTED') {
        setIsIneligible(true);
        setDialogError(
          'This event has already started. Additional seats cannot be added.',
        );
        void onRefreshUnfiltered();
      } else if (normalized.code === 'EVENT_NOT_FOUND') {
        setIsIneligible(true);
        setDialogError('This event is no longer available.');
        void onRefreshUnfiltered();
      } else if (normalized.code === 'FORBIDDEN') {
        setIsIneligible(true);
        setDialogError(
          'Administrator privileges are required to add event seats.',
        );
      } else if (normalized.code === 'VALIDATION_ERROR') {
        setDialogError(normalized.message);
      } else if (
        normalized.kind === 'network' ||
        normalized.kind === 'server' ||
        normalized.kind === 'unknown'
      ) {
        setIsUncertainOutcome(true);
        setUncertaintyAcknowledged(false);
        setDialogError(
          'The seat-addition outcome could not be confirmed. Refreshing current availability...',
        );
        await refreshAuthoritativeEvent(capturedSession, activeEvent.id);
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
      <DialogContent showCloseButton={!isSubmitting}>
        <DialogHeader>
          <DialogTitle>Add seats</DialogTitle>
          <DialogDescription>
            Increase available seat inventory for this upcoming event.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2.5 rounded-lg border border-border bg-muted/40 p-4 text-sm">
          <div className="flex items-start justify-between gap-3">
            <span className="text-muted-foreground">Event</span>
            <span className="text-right font-medium break-words text-foreground">
              {activeEvent.name}
            </span>
          </div>
          <div className="flex items-center justify-between gap-3">
            <span className="text-muted-foreground">Event code</span>
            <span className="font-mono text-xs font-medium text-foreground">
              {activeEvent.eventCode}
            </span>
          </div>
          <Separator />
          <div className="flex items-center justify-between gap-3">
            <span className="text-muted-foreground">
              Current available seats
            </span>
            <span className="font-semibold text-foreground">
              {activeEvent.seatsAvailable.toLocaleString('en-IN')}
            </span>
          </div>
        </div>

        {dialogError ? (
          <Alert variant="destructive">
            <AlertCircle className="h-4 w-4" aria-hidden="true" />
            <AlertTitle>Seat addition notice</AlertTitle>
            <AlertDescription className="space-y-2">
              <p>{dialogError}</p>
              {isUncertainOutcome &&
              !isIneligible &&
              !uncertaintyAcknowledged ? (
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={isRefreshingAvailability}
                    onClick={() =>
                      void refreshAuthoritativeEvent(
                        {
                          userId: activeSessionRef.current.userId,
                          token: activeSessionRef.current.token,
                        },
                        activeEvent.id,
                      )
                    }
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${isRefreshingAvailability ? 'animate-spin' : ''}`}
                      aria-hidden="true"
                    />
                    Refresh availability
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={isRefreshingAvailability}
                    onClick={() => {
                      setUncertaintyAcknowledged(true);
                      setDialogError(null);
                    }}
                  >
                    Acknowledge &amp; allow another addition
                  </Button>
                </div>
              ) : null}
            </AlertDescription>
          </Alert>
        ) : null}

        <form noValidate onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="add-seats-quantity">Additional seats</Label>
            <Input
              id="add-seats-quantity"
              type="text"
              inputMode="numeric"
              placeholder="e.g. 50"
              value={seatsInput}
              onChange={(e) => {
                setSeatsInput(e.target.value);
                if (dialogError && !isUncertainOutcome) {
                  setDialogError(null);
                }
              }}
              disabled={isSubmitting || isIneligible || isLockedByUncertainty}
              aria-invalid={Boolean(showFieldError)}
              aria-describedby={
                showFieldError ? 'add-seats-quantity-error' : undefined
              }
            />
            {showFieldError ? (
              <p
                id="add-seats-quantity-error"
                role="alert"
                className="text-xs font-medium text-destructive"
              >
                {showFieldError}
              </p>
            ) : null}
          </div>

          <div className="space-y-1 rounded-lg border border-border bg-card p-3.5">
            <div className="flex items-center justify-between gap-3">
              <span className="text-sm font-medium text-muted-foreground">
                Estimated resulting availability
              </span>
              <span
                data-testid="add-seats-estimated-total"
                className="text-base font-semibold text-foreground"
              >
                {validation.estimatedTotal !== null
                  ? validation.estimatedTotal.toLocaleString('en-IN')
                  : '—'}
              </span>
            </div>
            <p className="text-xs text-muted-foreground">
              Actual resulting availability is confirmed by the server when your
              request is processed.
            </p>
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
            <Button type="submit" disabled={!canSubmit}>
              {isSubmitting ? (
                <>
                  <Loader2
                    className="h-4 w-4 animate-spin"
                    aria-hidden="true"
                  />
                  Adding seats...
                </>
              ) : (
                'Add seats'
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
