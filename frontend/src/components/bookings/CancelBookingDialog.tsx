import { AlertCircle, Loader2, RefreshCw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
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
import { Separator } from '@/components/ui/separator';
import { useAuth } from '@/hooks/useAuth';
import { normalizeApiError } from '@/lib/api-error';
import { getStoredToken } from '@/lib/auth-storage';
import { isBookingCancellable } from '@/lib/bookings';
import { formatInr, isFreePrice } from '@/lib/currency';
import { hasEventStarted } from '@/lib/date';
import { cancelBooking } from '@/services/bookings.service';
import type { BookingHistoryItem, BookingItem } from '@/types/bookings';

interface CancelBookingDialogProps {
  booking: BookingHistoryItem | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCancellationConfirmed: (cancelled: BookingItem) => Promise<void>;
  onRefreshHistory: () => Promise<BookingHistoryItem[] | null>;
}

function getIneligibleMessage(booking: BookingHistoryItem): string {
  if (booking.status === 'CANCELLED') {
    return 'This booking has already been cancelled.';
  }
  if (booking.event.deletedAt !== null) {
    return 'This event is no longer available, so this booking cannot be cancelled.';
  }
  if (hasEventStarted(booking.event.startsAt)) {
    return 'This event has already started and can no longer be cancelled.';
  }
  return 'This booking is not eligible for cancellation.';
}

export function CancelBookingDialog({
  booking,
  open,
  onOpenChange,
  onCancellationConfirmed,
  onRefreshHistory,
}: CancelBookingDialogProps) {
  const { user } = useAuth();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [isActionDisabled, setIsActionDisabled] = useState(false);
  const [isUncertainOutcome, setIsUncertainOutcome] = useState(false);
  const [isRefreshingStatus, setIsRefreshingStatus] = useState(false);

  const submittingRef = useRef(false);
  const keepBookingBtnRef = useRef<HTMLButtonElement>(null);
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

  const bookingId = booking?.id ?? null;

  useEffect(() => {
    if (!open || !bookingId) {
      return;
    }

    setIsSubmitting(false);
    setDialogError(null);
    setIsActionDisabled(false);
    setIsUncertainOutcome(false);
    setIsRefreshingStatus(false);
    submittingRef.current = false;
  }, [open, bookingId]);

  if (!booking) {
    return null;
  }

  const currentBooking = booking;
  const totalDisplay = isFreePrice(currentBooking.totalPrice)
    ? 'Free'
    : formatInr(currentBooking.totalPrice);
  const ticketsLabel =
    currentBooking.tickets === 1
      ? '1 ticket'
      : `${currentBooking.tickets} tickets`;

  async function refreshAuthoritativeStatus(
    capturedSession: { userId: string | null; token: string | null },
    targetBookingId: string,
  ) {
    setIsRefreshingStatus(true);
    try {
      const refreshed = await onRefreshHistory();
      if (
        activeSessionRef.current.userId !== capturedSession.userId ||
        activeSessionRef.current.token !== capturedSession.token
      ) {
        return;
      }

      if (refreshed === null) {
        setIsUncertainOutcome(true);
        setDialogError(
          "We couldn't confirm the outcome of your cancellation, and refreshed booking history could not be retrieved.",
        );
        return;
      }

      const matched = refreshed.find((item) => item.id === targetBookingId);
      if (!matched) {
        setIsUncertainOutcome(false);
        setIsActionDisabled(true);
        setDialogError(
          'This booking could not be found in your booking history.',
        );
        return;
      }

      if (matched.status === 'CANCELLED') {
        setIsUncertainOutcome(false);
        setIsActionDisabled(true);
        setDialogError('This booking is now cancelled.');
        return;
      }

      setIsUncertainOutcome(false);
      if (!isBookingCancellable(matched)) {
        setIsActionDisabled(true);
        setDialogError(getIneligibleMessage(matched));
        return;
      }

      setIsActionDisabled(false);
      setDialogError(
        'Cancellation has not been confirmed. Your booking still shows as confirmed; you may try cancelling again if you still wish to proceed.',
      );
    } finally {
      setIsRefreshingStatus(false);
    }
  }

  async function handleConfirmCancel() {
    if (submittingRef.current || isSubmitting || isActionDisabled) {
      return;
    }

    const capturedSession = {
      userId: activeSessionRef.current.userId,
      token: activeSessionRef.current.token,
    };

    if (!capturedSession.userId || !capturedSession.token) {
      return;
    }

    if (!isBookingCancellable(currentBooking)) {
      setIsActionDisabled(true);
      setDialogError(getIneligibleMessage(currentBooking));
      void onRefreshHistory();
      return;
    }

    submittingRef.current = true;
    setIsSubmitting(true);
    setDialogError(null);
    setIsUncertainOutcome(false);

    try {
      const result = await cancelBooking(currentBooking.id);

      if (
        activeSessionRef.current.userId !== capturedSession.userId ||
        activeSessionRef.current.token !== capturedSession.token
      ) {
        return;
      }

      await onCancellationConfirmed(result.booking);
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

      if (normalized.code === 'BOOKING_ALREADY_CANCELLED') {
        setIsActionDisabled(true);
        setDialogError('This booking has already been cancelled.');
        void onRefreshHistory();
      } else if (normalized.code === 'EVENT_ALREADY_STARTED') {
        setIsActionDisabled(true);
        setDialogError(
          'This event has already started and can no longer be cancelled.',
        );
        void onRefreshHistory();
      } else if (normalized.code === 'EVENT_UNAVAILABLE') {
        setIsActionDisabled(true);
        setDialogError(
          'This event is no longer available, so this booking cannot be cancelled.',
        );
        void onRefreshHistory();
      } else if (normalized.code === 'BOOKING_NOT_FOUND') {
        setIsActionDisabled(true);
        setDialogError('This booking could not be found.');
        void onRefreshHistory();
      } else if (normalized.code === 'FORBIDDEN') {
        setIsActionDisabled(true);
        setDialogError('You do not have permission to cancel this booking.');
      } else if (normalized.code === 'SEAT_CAPACITY_LIMIT_EXCEEDED') {
        setDialogError(normalized.message);
      } else if (
        normalized.kind === 'network' ||
        normalized.kind === 'unknown'
      ) {
        setIsUncertainOutcome(true);
        setDialogError(
          "We couldn't confirm the outcome of your cancellation. Checking your latest booking status...",
        );
        await refreshAuthoritativeStatus(capturedSession, currentBooking.id);
      } else {
        setDialogError(
          'We could not complete your cancellation due to a server error. Please try again.',
        );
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
      <DialogContent
        showCloseButton={!isSubmitting}
        initialFocus={keepBookingBtnRef}
      >
        <DialogHeader>
          <DialogTitle>Cancel this booking?</DialogTitle>
          <DialogDescription>
            All tickets in this booking will be cancelled. This action cannot be
            undone.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 rounded-lg border border-border bg-muted/40 p-4 text-sm">
          <div className="flex items-start justify-between gap-3">
            <span className="text-muted-foreground">Event</span>
            <span className="text-right font-medium break-words text-foreground">
              {currentBooking.event.name}
            </span>
          </div>
          <div className="flex items-center justify-between gap-3">
            <span className="text-muted-foreground">Tickets to cancel</span>
            <span className="font-medium text-foreground">{ticketsLabel}</span>
          </div>
          <Separator />
          <div className="flex items-center justify-between gap-3">
            <span className="font-medium text-foreground">Booking total</span>
            <span className="text-base font-semibold text-foreground">
              {totalDisplay}
            </span>
          </div>
        </div>

        {dialogError ? (
          <Alert variant="destructive">
            <AlertCircle className="h-4 w-4" aria-hidden="true" />
            <AlertTitle>Cancellation notice</AlertTitle>
            <AlertDescription className="space-y-2">
              <p>{dialogError}</p>
              {isUncertainOutcome ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isRefreshingStatus}
                  onClick={() =>
                    void refreshAuthoritativeStatus(
                      {
                        userId: activeSessionRef.current.userId,
                        token: activeSessionRef.current.token,
                      },
                      currentBooking.id,
                    )
                  }
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${isRefreshingStatus ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                  Refresh booking status
                </Button>
              ) : null}
            </AlertDescription>
          </Alert>
        ) : null}

        <DialogFooter>
          <Button
            ref={keepBookingBtnRef}
            type="button"
            variant="outline"
            disabled={isSubmitting}
            onClick={() => onOpenChange(false)}
          >
            Keep booking
          </Button>
          <Button
            type="button"
            variant="destructive"
            disabled={
              isSubmitting ||
              isActionDisabled ||
              isUncertainOutcome ||
              isRefreshingStatus
            }
            onClick={() => void handleConfirmCancel()}
          >
            {isSubmitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                Cancelling booking...
              </>
            ) : (
              'Cancel booking'
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
