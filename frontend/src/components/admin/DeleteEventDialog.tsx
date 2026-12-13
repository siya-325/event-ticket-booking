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
import { formatEventDateTime } from '@/lib/date';
import { deleteAdminEvent } from '@/services/events.service';
import type { EventItem } from '@/types/events';

interface DeleteEventDialogProps {
  event: EventItem | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDeleted: (deletedEventId: string) => Promise<void>;
  onRefreshUnfiltered: () => Promise<EventItem[] | null>;
}

export function DeleteEventDialog({
  event,
  open,
  onOpenChange,
  onDeleted,
  onRefreshUnfiltered,
}: DeleteEventDialogProps) {
  const { user } = useAuth();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [isActionDisabled, setIsActionDisabled] = useState(false);
  const [isUncertainOutcome, setIsUncertainOutcome] = useState(false);
  const [isRefreshingState, setIsRefreshingState] = useState(false);

  const submittingRef = useRef(false);
  const keepEventBtnRef = useRef<HTMLButtonElement>(null);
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

    setIsSubmitting(false);
    setDialogError(null);
    setIsActionDisabled(false);
    setIsUncertainOutcome(false);
    setIsRefreshingState(false);
    submittingRef.current = false;
  }, [open, eventId]);

  if (!event) {
    return null;
  }

  const targetEvent = event;

  async function verifyViaUnfilteredListing(
    capturedSession: { userId: string | null; token: string | null },
    targetId: string,
  ) {
    setIsRefreshingState(true);
    try {
      const unfiltered = await onRefreshUnfiltered();
      if (
        activeSessionRef.current.userId !== capturedSession.userId ||
        activeSessionRef.current.token !== capturedSession.token
      ) {
        return;
      }

      if (unfiltered === null) {
        setDialogError(
          'We could not confirm whether the deletion succeeded, and the active event list could not be refreshed. Please refresh and verify before retrying.',
        );
        return;
      }

      const stillPresent = unfiltered.some((item) => item.id === targetId);
      if (stillPresent) {
        setIsActionDisabled(false);
        setDialogError(
          'We could not confirm the deletion response. This event still appears in the active event list.',
        );
      } else {
        setIsActionDisabled(true);
        setDialogError(
          'We could not confirm the deletion response, and this event no longer appears in the active event list.',
        );
      }
    } finally {
      setIsRefreshingState(false);
    }
  }

  async function handleConfirmDelete() {
    if (submittingRef.current || isSubmitting || isActionDisabled) {
      return;
    }

    const capturedSession = {
      userId: activeSessionRef.current.userId,
      token: activeSessionRef.current.token,
    };

    submittingRef.current = true;
    setIsSubmitting(true);
    setDialogError(null);
    setIsUncertainOutcome(false);

    try {
      await deleteAdminEvent(targetEvent.id);

      if (
        activeSessionRef.current.userId !== capturedSession.userId ||
        activeSessionRef.current.token !== capturedSession.token
      ) {
        return;
      }

      await onDeleted(targetEvent.id);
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

      if (normalized.code === 'EVENT_HAS_ACTIVE_BOOKINGS') {
        setIsActionDisabled(true);
        setDialogError(
          'This event has confirmed bookings and cannot currently be deleted.',
        );
      } else if (normalized.code === 'EVENT_NOT_FOUND') {
        setIsActionDisabled(true);
        setDialogError('This event is no longer available.');
        void onRefreshUnfiltered();
      } else if (normalized.code === 'FORBIDDEN') {
        setIsActionDisabled(true);
        setDialogError(
          'Administrator privileges are required to delete events.',
        );
      } else if (
        normalized.kind === 'network' ||
        normalized.kind === 'server' ||
        normalized.kind === 'unknown'
      ) {
        setIsUncertainOutcome(true);
        setDialogError(
          'We could not confirm the deletion outcome. Checking active events...',
        );
        await verifyViaUnfilteredListing(capturedSession, targetEvent.id);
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
      <DialogContent
        showCloseButton={!isSubmitting}
        initialFocus={keepEventBtnRef}
      >
        <DialogHeader>
          <DialogTitle>Delete this event?</DialogTitle>
          <DialogDescription>
            The event will no longer appear in event listings. Existing
            historical booking records will be preserved, and the application
            does not provide event restoration.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2.5 rounded-lg border border-border bg-muted/40 p-4 text-sm">
          <div className="flex items-start justify-between gap-3">
            <span className="text-muted-foreground">Event</span>
            <span className="text-right font-medium break-words text-foreground">
              {targetEvent.name}
            </span>
          </div>
          <div className="flex items-center justify-between gap-3">
            <span className="text-muted-foreground">Event code</span>
            <span className="font-mono text-xs font-medium text-foreground">
              {targetEvent.eventCode}
            </span>
          </div>
          <Separator />
          <div className="flex items-start justify-between gap-3">
            <span className="text-muted-foreground">Start date &amp; time</span>
            <span className="text-right font-medium text-foreground">
              {formatEventDateTime(targetEvent.startsAt)}
            </span>
          </div>
        </div>

        {dialogError ? (
          <Alert variant="destructive">
            <AlertCircle className="h-4 w-4" aria-hidden="true" />
            <AlertTitle>Deletion notice</AlertTitle>
            <AlertDescription className="space-y-2">
              <p>{dialogError}</p>
              {isUncertainOutcome ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isRefreshingState}
                  onClick={() =>
                    void verifyViaUnfilteredListing(
                      {
                        userId: activeSessionRef.current.userId,
                        token: activeSessionRef.current.token,
                      },
                      targetEvent.id,
                    )
                  }
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${isRefreshingState ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                  Refresh event list
                </Button>
              ) : null}
            </AlertDescription>
          </Alert>
        ) : null}

        <DialogFooter>
          <Button
            ref={keepEventBtnRef}
            type="button"
            variant="outline"
            disabled={isSubmitting}
            onClick={() => onOpenChange(false)}
          >
            Keep event
          </Button>
          <Button
            type="button"
            variant="destructive"
            disabled={isSubmitting || isActionDisabled || isRefreshingState}
            onClick={() => void handleConfirmDelete()}
          >
            {isSubmitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                Deleting event...
              </>
            ) : (
              'Delete event'
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
