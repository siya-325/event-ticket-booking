import { Ban, CalendarCheck2, Clock3 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { getAdminDerivedEventStatus } from '@/lib/admin-events';
import type { EventItem } from '@/types/events';

interface EventStatusBadgeProps {
  event: EventItem;
}

export function EventStatusBadge({ event }: EventStatusBadgeProps) {
  const status = getAdminDerivedEventStatus(event);

  if (status === 'past') {
    return (
      <Badge
        variant="outline"
        className="border-border bg-muted text-muted-foreground"
      >
        <Clock3 className="h-3 w-3 shrink-0" aria-hidden="true" />
        Past
      </Badge>
    );
  }

  if (status === 'sold_out') {
    return (
      <Badge variant="destructive">
        <Ban className="h-3 w-3 shrink-0" aria-hidden="true" />
        Sold out
      </Badge>
    );
  }

  return (
    <Badge
      variant="outline"
      className="border-emerald-200 bg-emerald-50 text-emerald-700"
    >
      <CalendarCheck2 className="h-3 w-3 shrink-0" aria-hidden="true" />
      Upcoming
    </Badge>
  );
}
