import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  Clock,
  MapPin,
  Ticket,
  XCircle,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import { isBookingCancellable } from '@/lib/bookings';
import { getCategoryVisual } from '@/lib/category-visuals';
import { formatInr, isFreePrice } from '@/lib/currency';
import {
  formatEventDate,
  formatEventDateTime,
  formatEventTime,
  hasEventStarted,
} from '@/lib/date';
import type { BookingHistoryItem } from '@/types/bookings';

interface BookingCardProps {
  booking: BookingHistoryItem;
  onRequestCancel?: (booking: BookingHistoryItem) => void;
}

function formatPriceDisplay(price: string): string {
  return isFreePrice(price) ? 'Free' : formatInr(price);
}

function formatTicketCount(tickets: number): string {
  return tickets === 1 ? '1 ticket' : `${tickets} tickets`;
}

export function BookingCard({ booking, onRequestCancel }: BookingCardProps) {
  const { icon: CategoryIcon, badgeClass } = getCategoryVisual(
    booking.event.category,
  );
  const eventDeleted = booking.event.deletedAt !== null;
  const eventStarted = hasEventStarted(booking.event.startsAt);
  const isCancelled = booking.status === 'CANCELLED';
  const eligibleToCancel = isBookingCancellable(booking);

  const dateLabel = formatEventDate(booking.event.startsAt);
  const timeLabel = formatEventTime(booking.event.startsAt);
  const bookedAtLabel = formatEventDateTime(booking.bookedAt);
  const cancelledAtLabel = booking.cancelledAt
    ? formatEventDateTime(booking.cancelledAt)
    : null;

  return (
    <Card
      data-testid="booking-card"
      className="border border-border bg-card shadow-xs"
    >
      <CardHeader className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Badge
              variant="outline"
              className={`max-w-full truncate ${badgeClass}`}
            >
              <CategoryIcon
                className="h-3.5 w-3.5 shrink-0"
                aria-hidden="true"
              />
              <span className="truncate">{booking.event.category}</span>
            </Badge>

            {isCancelled ? (
              <Badge
                variant="outline"
                className="border-destructive/30 bg-destructive/10 text-destructive"
              >
                <XCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Cancelled</span>
              </Badge>
            ) : (
              <Badge
                variant="outline"
                className="border-success/30 bg-success/10 text-success"
              >
                <CheckCircle2
                  className="h-3.5 w-3.5 shrink-0"
                  aria-hidden="true"
                />
                <span>Confirmed</span>
              </Badge>
            )}

            {eventDeleted ? (
              <Badge
                variant="outline"
                className="border-border bg-muted text-muted-foreground"
              >
                <AlertTriangle
                  className="h-3.5 w-3.5 shrink-0"
                  aria-hidden="true"
                />
                <span>Event unavailable</span>
              </Badge>
            ) : !isCancelled && eventStarted ? (
              <Badge
                variant="outline"
                className="border-border bg-muted text-muted-foreground"
              >
                <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Past event</span>
              </Badge>
            ) : null}
          </div>

          <span className="text-xs text-muted-foreground">
            Booked on {bookedAtLabel}
          </span>
        </div>

        <CardTitle className="min-w-0 text-base font-semibold tracking-tight text-foreground break-words sm:text-lg">
          {booking.event.name}
        </CardTitle>
      </CardHeader>

      <CardContent className="space-y-4">
        <div className="grid grid-cols-1 gap-2 text-sm text-muted-foreground sm:grid-cols-2">
          <div className="flex items-start gap-2">
            <CalendarDays
              className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground"
              aria-hidden="true"
            />
            <span className="min-w-0 break-words text-foreground/90">
              {dateLabel}
              {timeLabel ? ` · ${timeLabel}` : ''}
            </span>
          </div>

          <div className="flex items-start gap-2">
            <MapPin
              className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground"
              aria-hidden="true"
            />
            <span className="min-w-0 break-words">{booking.event.venue}</span>
          </div>
        </div>

        <Separator />

        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:flex sm:flex-wrap sm:items-center sm:gap-6">
            <div className="min-w-0">
              <p className="text-xs text-muted-foreground">Tickets</p>
              <p className="mt-0.5 inline-flex items-center gap-1.5 font-medium text-foreground">
                <Ticket
                  className="h-3.5 w-3.5 shrink-0 text-muted-foreground"
                  aria-hidden="true"
                />
                <span>{formatTicketCount(booking.tickets)}</span>
              </p>
            </div>

            <div className="min-w-0">
              <p className="text-xs text-muted-foreground">Unit price</p>
              <p className="mt-0.5 font-medium break-all text-foreground">
                {formatPriceDisplay(booking.unitPrice)}
              </p>
            </div>

            <div className="col-span-2 min-w-0 sm:col-span-1">
              <p className="text-xs text-muted-foreground">Booking total</p>
              <p className="mt-0.5 text-base font-semibold break-all text-foreground">
                {formatPriceDisplay(booking.totalPrice)}
              </p>
            </div>
          </div>

          <div className="flex flex-col items-start gap-1.5 sm:items-end">
            {isCancelled ? (
              cancelledAtLabel ? (
                <p className="text-xs text-muted-foreground">
                  Cancelled on {cancelledAtLabel}
                </p>
              ) : null
            ) : (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!eligibleToCancel}
                onClick={() => onRequestCancel?.(booking)}
                className={
                  eligibleToCancel
                    ? 'border-destructive/30 text-destructive hover:bg-destructive/10 hover:text-destructive'
                    : undefined
                }
              >
                Cancel booking
              </Button>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
