import { EventActionsMenu } from '@/components/admin/EventActionsMenu';
import { EventStatusBadge } from '@/components/admin/EventStatusBadge';
import { Badge } from '@/components/ui/badge';
import { getCategoryVisual } from '@/lib/category-visuals';
import { formatInr, isFreePrice } from '@/lib/currency';
import { formatEventDateTime } from '@/lib/date';
import type { EventItem } from '@/types/events';

interface AdminEventsTableProps {
  events: EventItem[];
  onEdit: (event: EventItem) => void;
  onAddSeats: (event: EventItem) => void;
  onDelete: (event: EventItem) => void;
}

export function AdminEventsTable({
  events,
  onEdit,
  onAddSeats,
  onDelete,
}: AdminEventsTableProps) {
  return (
    <div className="hidden overflow-x-auto rounded-xl border border-border bg-card shadow-xs md:block">
      <table className="w-full border-collapse text-left text-sm">
        <thead>
          <tr className="border-b border-border bg-muted/40 text-xs font-medium text-muted-foreground">
            <th scope="col" className="px-4 py-3">
              Event
            </th>
            <th scope="col" className="px-4 py-3">
              Category
            </th>
            <th scope="col" className="px-4 py-3">
              Venue
            </th>
            <th scope="col" className="px-4 py-3">
              Start date &amp; time
            </th>
            <th scope="col" className="px-4 py-3">
              Price
            </th>
            <th scope="col" className="px-4 py-3">
              Available seats
            </th>
            <th scope="col" className="px-4 py-3">
              Status
            </th>
            <th scope="col" className="px-4 py-3 text-right">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {events.map((event) => {
            const { icon: CategoryIcon, badgeClass } = getCategoryVisual(
              event.category,
            );
            const priceLabel = isFreePrice(event.ticketPrice)
              ? 'Free'
              : formatInr(event.ticketPrice);

            return (
              <tr
                key={event.id}
                data-testid={`admin-event-row-${event.id}`}
                className="transition-colors hover:bg-muted/20"
              >
                <td className="max-w-[240px] px-4 py-3.5 align-top">
                  <div className="font-medium break-words text-foreground">
                    {event.name}
                  </div>
                  <div className="mt-0.5 font-mono text-xs text-muted-foreground">
                    {event.eventCode}
                  </div>
                </td>

                <td className="max-w-[160px] px-4 py-3.5 align-top">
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
                </td>

                <td className="max-w-[220px] px-4 py-3.5 align-top text-muted-foreground break-words">
                  {event.venue}
                </td>

                <td className="px-4 py-3.5 align-top whitespace-nowrap text-foreground/90">
                  {formatEventDateTime(event.startsAt)}
                </td>

                <td className="px-4 py-3.5 align-top font-medium whitespace-nowrap text-foreground">
                  {priceLabel}
                </td>

                <td className="px-4 py-3.5 align-top whitespace-nowrap text-foreground">
                  {event.seatsAvailable.toLocaleString('en-IN')}
                </td>

                <td className="px-4 py-3.5 align-top whitespace-nowrap">
                  <EventStatusBadge event={event} />
                </td>

                <td className="px-4 py-3.5 text-right align-top">
                  <EventActionsMenu
                    event={event}
                    onEdit={onEdit}
                    onAddSeats={onAddSeats}
                    onDelete={onDelete}
                  />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
