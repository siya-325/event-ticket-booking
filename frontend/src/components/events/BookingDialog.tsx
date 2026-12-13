import {
  AlertCircle,
  CalendarDays,
  CheckCircle2,
  Loader2,
  MapPin,
  Minus,
  Plus,
  RefreshCw,
} from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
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
import { normalizeApiError } from '@/lib/api-error';
import { getStoredToken } from '@/lib/auth-storage';
import {
  calculateBookingTotalMinorUnits,
  exceedsMaxBookingTotal,
  formatInr,
  formatInrFromMinorUnits,
  isFreePrice,
} from '@/lib/currency';
import { formatEventDateTime, hasEventStarted } from '@/lib/date';
import { bookEventTickets } from '@/services/events.service';
import type { BookEventResponseData } from '@/types/bookings';
import type { EventItem } from '@/types/events';

const MAX_PG_INT4 = 2_147_483_647;

export interface AvailabilityRefreshOutcome {
  event: EventItem | null;
  failed: boolean;
}

interface BookingDialogProps {
  event: EventItem | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onEventUpdated: (updatedEvent: EventItem) => void;
  onBookingConfirmed: (
    result: BookEventResponseData,
  ) => Promise<{ revalidated: boolean }>;
  onRefreshEventAvailability: (
    eventId: string,
  ) => Promise<AvailabilityRefreshOutcome>;
  onRefreshDiscovery: () => Promise<void>;
}

interface QuantityValidationResult {
  tickets: number | null;
  estimatedMinorUnits: bigint | null;
  error: string | null;
}

function validateTicketQuantity(
  rawValue: string,
  event: EventItem,
): QuantityValidationResult {
  if (event.seatsAvailable <= 0) {
    return {
      tickets: null,
      estimatedMinorUnits: null,
      error: 'This event is sold out.',
    };
  }

  const trimmed = rawValue.trim();
  if (!trimmed) {
    return {
      tickets: null,
      estimatedMinorUnits: null,
      error: 'Please enter the number of tickets.',
    };
  }

  if (!/^\d+$/.test(trimmed)) {
    if (/^-\d+$/.test(trimmed)) {
      return {
        tickets: null,
        estimatedMinorUnits: null,
        error: 'Ticket quantity must be at least 1.',
      };
    }
    if (trimmed.includes('.')) {
      return {
        tickets: null,
        estimatedMinorUnits: null,
        error: 'Ticket quantity must be a whole number.',
      };
    }
    return {
      tickets: null,
      estimatedMinorUnits: null,
      error: 'Please enter a valid whole number.',
    };
  }

  const quantityBigInt = BigInt(trimmed);
  if (quantityBigInt < 1n) {
    return {
      tickets: null,
      estimatedMinorUnits: null,
      error: 'Ticket quantity must be at least 1.',
    };
  }

  if (quantityBigInt > BigInt(MAX_PG_INT4)) {
    return {
      tickets: null,
      estimatedMinorUnits: null,
      error: 'Ticket quantity exceeds the maximum supported limit.',
    };
  }

  if (quantityBigInt > BigInt(event.seatsAvailable)) {
    return {
      tickets: null,
      estimatedMinorUnits: null,
      error:
        event.seatsAvailable === 1
          ? 'Only 1 seat is currently available.'
          : `Only ${event.seatsAvailable} seats are currently available.`,
    };
  }

  const tickets = Number(quantityBigInt);
  const estimatedMinorUnits = calculateBookingTotalMinorUnits(
    event.ticketPrice,
    tickets,
  );

  if (
    estimatedMinorUnits !== null &&
    exceedsMaxBookingTotal(estimatedMinorUnits)
  ) {
    return {
      tickets: null,
      estimatedMinorUnits,
      error:
        'Estimated total exceeds the maximum supported booking amount. Please reduce the ticket quantity.',
    };
  }

  return {
    tickets,
    estimatedMinorUnits,
    error: null,
  };
}

export function BookingDialog({
  event,
  open,
  onOpenChange,
  onEventUpdated,
  onBookingConfirmed,
  onRefreshEventAvailability,
  onRefreshDiscovery,
}: BookingDialogProps) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [quantityInput, setQuantityInput] = useState('1');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [availabilityNotice, setAvailabilityNotice] = useState<string | null>(
    null,
  );
  const [isEventUnavailable, setIsEventUnavailable] = useState(false);
  const [isAvailabilityUnverified, setIsAvailabilityUnverified] =
    useState(false);
  const [isUncertainOutcome, setIsUncertainOutcome] = useState(false);
  const [confirmedResult, setConfirmedResult] =
    useState<BookEventResponseData | null>(null);
  const [revalidationFailed, setRevalidationFailed] = useState(false);
  const [isRetryingRevalidation, setIsRetryingRevalidation] = useState(false);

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

    setQuantityInput('1');
    setIsSubmitting(false);
    setDialogError(null);
    setAvailabilityNotice(null);
    setIsEventUnavailable(false);
    setIsAvailabilityUnverified(false);
    setIsUncertainOutcome(false);
    setConfirmedResult(null);
    setRevalidationFailed(false);
    setIsRetryingRevalidation(false);
    submittingRef.current = false;
  }, [open, eventId]);

  if (!event) {
    return null;
  }

  const currentEvent = event;
  const validation = validateTicketQuantity(quantityInput, currentEvent);
  const maxSelectableSeats = Math.min(currentEvent.seatsAvailable, MAX_PG_INT4);

  const canDecrement =
    !isSubmitting &&
    !isEventUnavailable &&
    !isUncertainOutcome &&
    validation.tickets !== null &&
    validation.tickets > 1;

  const canIncrement =
    !isSubmitting &&
    !isEventUnavailable &&
    !isUncertainOutcome &&
    currentEvent.seatsAvailable > 0 &&
    validation.tickets !== null &&
    validation.tickets < maxSelectableSeats;

  const canConfirm =
    !isSubmitting &&
    !isEventUnavailable &&
    !isAvailabilityUnverified &&
    !isUncertainOutcome &&
    currentEvent.seatsAvailable > 0 &&
    validation.tickets !== null &&
    validation.error === null;

  function handleStep(delta: number) {
    const current = validation.tickets ?? 1;
    const next = Math.min(Math.max(1, current + delta), maxSelectableSeats);
    setQuantityInput(String(next));
    setDialogError(null);
  }

  function handleQuantityChange(nextValue: string) {
    setQuantityInput(nextValue);
    if (dialogError) {
      setDialogError(null);
    }
    if (isAvailabilityUnverified) {
      setIsAvailabilityUnverified(false);
      setAvailabilityNotice(null);
    }
  }

  async function handleRefreshAvailabilityClick() {
    setAvailabilityNotice(null);
    setDialogError(null);

    const outcome = await onRefreshEventAvailability(currentEvent.id);
    if (outcome.failed) {
      setIsAvailabilityUnverified(true);
      setAvailabilityNotice(
        'Current availability could not be verified. Please try refreshing again.',
      );
      return;
    }

    if (!outcome.event) {
      setIsEventUnavailable(true);
      setIsAvailabilityUnverified(false);
      setDialogError('This event is no longer available for booking.');
      return;
    }

    setIsAvailabilityUnverified(false);
    onEventUpdated(outcome.event);
    setAvailabilityNotice(
      outcome.event.seatsAvailable === 0
        ? 'This event is now sold out.'
        : `Updated availability: ${outcome.event.seatsAvailable} seat(s) left.`,
    );
  }

  async function handleSubmit(formEvent: FormEvent<HTMLFormElement>) {
    formEvent.preventDefault();

    if (submittingRef.current || isSubmitting) {
      return;
    }

    if (hasEventStarted(currentEvent.startsAt)) {
      setIsEventUnavailable(true);
      setDialogError(
        'This event has already started and can no longer be booked.',
      );
      void onRefreshDiscovery();
      return;
    }

    if (!canConfirm || validation.tickets === null) {
      return;
    }

    const capturedSession = {
      userId: activeSessionRef.current.userId,
      token: activeSessionRef.current.token,
    };

    submittingRef.current = true;
    setIsSubmitting(true);
    setDialogError(null);
    setAvailabilityNotice(null);

    try {
      const response = await bookEventTickets(currentEvent.id, {
        tickets: validation.tickets,
      });

      if (
        activeSessionRef.current.userId !== capturedSession.userId ||
        activeSessionRef.current.token !== capturedSession.token
      ) {
        return;
      }

      setConfirmedResult(response);
      const { revalidated } = await onBookingConfirmed(response);
      if (!revalidated) {
        setRevalidationFailed(true);
      }
    } catch (error) {
      if (
        activeSessionRef.current.userId !== capturedSession.userId ||
        activeSessionRef.current.token !== capturedSession.token
      ) {
        return;
      }

      const normalized = normalizeApiError(error);

      if (normalized.code === 'INSUFFICIENT_SEATS') {
        setDialogError(normalized.message);
        const refreshOutcome = await onRefreshEventAvailability(
          currentEvent.id,
        );

        if (
          activeSessionRef.current.userId !== capturedSession.userId ||
          activeSessionRef.current.token !== capturedSession.token
        ) {
          return;
        }

        if (refreshOutcome.failed) {
          setIsAvailabilityUnverified(true);
          setAvailabilityNotice(
            'Current availability could not be verified. Please refresh before trying again.',
          );
        } else if (!refreshOutcome.event) {
          setIsEventUnavailable(true);
          setAvailabilityNotice(
            'This event is no longer available in upcoming listings.',
          );
        } else {
          onEventUpdated(refreshOutcome.event);
          setAvailabilityNotice(
            refreshOutcome.event.seatsAvailable === 0
              ? 'This event is now sold out.'
              : `Updated availability: ${refreshOutcome.event.seatsAvailable} seat(s) available.`,
          );
        }
      } else if (normalized.code === 'EVENT_ALREADY_STARTED') {
        setIsEventUnavailable(true);
        setDialogError('This event has started and can no longer be booked.');
        void onRefreshDiscovery();
      } else if (normalized.code === 'EVENT_NOT_FOUND') {
        setIsEventUnavailable(true);
        setDialogError('This event is no longer available.');
        void onRefreshDiscovery();
      } else if (normalized.code === 'BOOKING_TOTAL_LIMIT_EXCEEDED') {
        setDialogError(normalized.message);
      } else if (normalized.kind !== 'unauthorized') {
        setIsUncertainOutcome(true);
        setDialogError(
          "We couldn't confirm the outcome of your booking. Please check My Bookings before attempting another booking.",
        );
        void onRefreshDiscovery();
      }
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  }

  async function handleRetryDiscoveryRefresh() {
    setIsRetryingRevalidation(true);
    try {
      await onRefreshDiscovery();
      setRevalidationFailed(false);
    } finally {
      setIsRetryingRevalidation(false);
    }
  }

  function handleViewMyBookings() {
    onOpenChange(false);
    navigate('/my-bookings');
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent showCloseButton={!isSubmitting}>
        {confirmedResult ? (
          <div className="space-y-5">
            <DialogHeader>
              <div className="mb-1 flex items-center gap-2 text-success">
                <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
                <span className="text-xs font-semibold tracking-wide uppercase">
                  Booking confirmed
                </span>
              </div>
              <DialogTitle>You&apos;re booked!</DialogTitle>
              <DialogDescription>
                Your tickets have been reserved. Review your confirmed booking
                details below.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-3 rounded-lg border border-border bg-muted/40 p-4 text-sm">
              <div className="flex items-start justify-between gap-3">
                <span className="text-muted-foreground">Event</span>
                <span className="text-right font-medium text-foreground">
                  {currentEvent.name}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-muted-foreground">Tickets</span>
                <span className="font-medium text-foreground">
                  {confirmedResult.booking.tickets}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-muted-foreground">Unit price</span>
                <span className="font-medium text-foreground">
                  {formatInr(confirmedResult.booking.unitPrice)}
                </span>
              </div>
              <Separator />
              <div className="flex items-center justify-between gap-3">
                <span className="font-medium text-foreground">
                  Booking total
                </span>
                <span className="text-base font-semibold text-foreground">
                  {formatInr(confirmedResult.booking.totalPrice)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-muted-foreground">Status</span>
                <Badge variant="secondary">
                  {confirmedResult.booking.status}
                </Badge>
              </div>
            </div>

            {revalidationFailed ? (
              <Alert variant="destructive">
                <AlertCircle className="h-4 w-4" aria-hidden="true" />
                <AlertTitle>Availability refresh needed</AlertTitle>
                <AlertDescription className="space-y-2">
                  <p>
                    Your booking is confirmed, but updated event availability
                    could not be retrieved.
                  </p>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void handleRetryDiscoveryRefresh()}
                    disabled={isRetryingRevalidation}
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${isRetryingRevalidation ? 'animate-spin' : ''}`}
                      aria-hidden="true"
                    />
                    Refresh events
                  </Button>
                </AlertDescription>
              </Alert>
            ) : null}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={handleViewMyBookings}
                className="w-full sm:w-auto"
              >
                View My Bookings
              </Button>
              <Button
                type="button"
                onClick={() => onOpenChange(false)}
                className="w-full sm:w-auto"
              >
                Continue exploring
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <form noValidate onSubmit={handleSubmit} className="space-y-5">
            <DialogHeader>
              <div className="flex items-center gap-2">
                <Badge variant="secondary">{currentEvent.category}</Badge>
              </div>
              <DialogTitle>Book tickets</DialogTitle>
              <DialogDescription>{currentEvent.name}</DialogDescription>
            </DialogHeader>

            <div className="space-y-2 rounded-lg border border-border bg-muted/30 p-3.5 text-sm">
              <div className="flex items-start gap-2 text-foreground/90">
                <CalendarDays
                  className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground"
                  aria-hidden="true"
                />
                <span>{formatEventDateTime(currentEvent.startsAt)}</span>
              </div>
              <div className="flex items-start gap-2 text-muted-foreground">
                <MapPin
                  className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground"
                  aria-hidden="true"
                />
                <span className="break-words">{currentEvent.venue}</span>
              </div>
              <Separator className="my-2" />
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">Ticket price</span>
                <span className="font-semibold text-foreground">
                  {isFreePrice(currentEvent.ticketPrice)
                    ? 'Free'
                    : formatInr(currentEvent.ticketPrice)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">Available seats</span>
                <span className="font-medium text-foreground">
                  {currentEvent.seatsAvailable === 0
                    ? 'Sold out'
                    : `${currentEvent.seatsAvailable} seats left`}
                </span>
              </div>
            </div>

            {dialogError ? (
              <Alert variant="destructive">
                <AlertCircle className="h-4 w-4" aria-hidden="true" />
                <AlertTitle>Booking notice</AlertTitle>
                <AlertDescription className="space-y-2">
                  <p>{dialogError}</p>
                  {isUncertainOutcome ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleViewMyBookings}
                    >
                      Check My Bookings
                    </Button>
                  ) : null}
                </AlertDescription>
              </Alert>
            ) : null}

            {availabilityNotice ? (
              <Alert>
                <AlertCircle className="h-4 w-4" aria-hidden="true" />
                <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
                  <span>{availabilityNotice}</span>
                  {isAvailabilityUnverified ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      onClick={() => void handleRefreshAvailabilityClick()}
                    >
                      <RefreshCw className="h-3 w-3" aria-hidden="true" />
                      Retry refresh
                    </Button>
                  ) : null}
                </AlertDescription>
              </Alert>
            ) : null}

            <div className="space-y-2">
              <Label htmlFor="booking-tickets-input">Number of tickets</Label>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="icon-lg"
                  aria-label="Decrease ticket quantity"
                  disabled={!canDecrement}
                  onClick={() => handleStep(-1)}
                >
                  <Minus className="h-4 w-4" aria-hidden="true" />
                </Button>

                <Input
                  id="booking-tickets-input"
                  type="text"
                  inputMode="numeric"
                  value={quantityInput}
                  onChange={(e) => handleQuantityChange(e.target.value)}
                  disabled={
                    isSubmitting || isEventUnavailable || isUncertainOutcome
                  }
                  aria-invalid={Boolean(validation.error)}
                  aria-describedby={
                    validation.error ? 'booking-tickets-error' : undefined
                  }
                  className="text-center font-medium"
                />

                <Button
                  type="button"
                  variant="outline"
                  size="icon-lg"
                  aria-label="Increase ticket quantity"
                  disabled={!canIncrement}
                  onClick={() => handleStep(1)}
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                </Button>
              </div>
              {validation.error ? (
                <p
                  id="booking-tickets-error"
                  role="alert"
                  className="text-xs font-medium text-destructive"
                >
                  {validation.error}
                </p>
              ) : null}
            </div>

            <div className="space-y-1 rounded-lg border border-border bg-card p-3.5">
              <div className="flex items-center justify-between gap-3">
                <span className="text-sm font-medium text-muted-foreground">
                  Estimated total
                </span>
                <span
                  data-testid="booking-estimated-total"
                  className="text-lg font-semibold text-foreground"
                >
                  {validation.estimatedMinorUnits !== null
                    ? formatInrFromMinorUnits(validation.estimatedMinorUnits)
                    : '—'}
                </span>
              </div>
              <p className="text-xs text-muted-foreground">
                Final booking amount is determined when the server processes
                your request.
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
              <Button type="submit" disabled={!canConfirm}>
                {isSubmitting ? (
                  <>
                    <Loader2
                      className="h-4 w-4 animate-spin"
                      aria-hidden="true"
                    />
                    Confirming booking...
                  </>
                ) : (
                  'Confirm booking'
                )}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
