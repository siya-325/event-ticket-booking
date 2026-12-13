import { CalendarDays, MapPin, Ticket } from 'lucide-react';
import { EventActionsMenu } from '@/components/admin/EventActionsMenu';
import { EventStatusBadge } from '@/components/admin/EventStatusBadge';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { getCategoryVisual } from '@/lib/category-visuals';
import { formatInr, isFreePrice } from '@/lib/currency';
import { formatEventDateTime } from '@/lib/date';
import type { EventItem } from '@/types/events';

interface AdminEventCardProps {
  event: EventItem;
  onEdit: (event: EventItem) => void;
  onAddSeats: (event: EventItem) => void;
  onDelete: (event: EventItem) => void;
}

export function AdminEventCard({
  event,
  onEdit,
  onAddSeats,
  onDelete,
}: AdminEventCardProps) {
  const { icon: CategoryIcon, badgeClass } = getCategoryVisual(event.category);
  const priceLabel = isFreePrice(event.ticketPrice)
    ? 'Free'
    : formatInr(event.ticketPrice);

  return (
    <Card
      data-testid={`admin-event-card-${event.id}`}
      className="border border-border bg-card shadow-xs"
    >
      <CardHeader className="space-y-2.5 pb-3">
        <div className="flex items-start justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Badge
              variant="outline"
              className={`max-w-full truncate ${badgeClass}`}
            >
              <CategoryIcon
                className="h-3.5 w-3.5 shrink-0"
                aria-hidden="true"
              />
              <span className="truncate">{event.category}</span>
            </Badge>
            <EventStatusBadge event={event} />
          </div>

          <EventActionsMenu
            event={event}
            onEdit={onEdit}
            onAddSeats={onAddSeats}
            onDelete={onDelete}
          />
        </div>

        <div className="min-w-0">
          <CardTitle className="text-base font-semibold tracking-tight break-words text-foreground">
            {event.name}
          </CardTitle>
          <p className="mt-0.5 font-mono text-xs text-muted-foreground">
            {event.eventCode}
          </p>
        </div>
      </CardHeader>

      <CardContent className="space-y-2.5 text-sm text-muted-foreground">
        <div className="flex items-start gap-2">
          <CalendarDays
            className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground"
            aria-hidden="true"
          />
          <span className="min-w-0 break-words text-foreground/90">
            {formatEventDateTime(event.startsAt)}
          </span>
        </div>

        <div className="flex items-start gap-2">
          <MapPin
            className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground"
            aria-hidden="true"
          />
          <span className="min-w-0 break-words">{event.venue}</span>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-2.5">
          <div>
            <p className="text-xs text-muted-foreground">Ticket price</p>
            <p className="font-semibold text-foreground">{priceLabel}</p>
          </div>
          <div className="text-right">
            <p className="text-xs text-muted-foreground">Available seats</p>
            <p className="inline-flex items-center gap-1 font-medium text-foreground">
              <Ticket
                className="h-3.5 w-3.5 shrink-0 text-muted-foreground"
                aria-hidden="true"
              />
              <span>{event.seatsAvailable.toLocaleString('en-IN')}</span>
            </p>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
