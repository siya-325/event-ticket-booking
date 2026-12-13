import {
  CalendarDays,
  Clock,
  Drama,
  MapPin,
  Music,
  Palette,
  Presentation,
  Ticket,
  Trophy,
  type LucideIcon,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { formatInr, isFreePrice } from '@/lib/currency';
import { formatEventDate, formatEventTime, hasEventStarted } from '@/lib/date';
import type { EventItem } from '@/types/events';

interface EventCardProps {
  event: EventItem;
  onBook?: (event: EventItem) => void;
}

interface CategoryVisual {
  icon: LucideIcon;
  badgeClass: string;
}

const CATEGORY_VISUALS: Record<string, CategoryVisual> = {
  concert: {
    icon: Music,
    badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  },
  conference: {
    icon: Presentation,
    badgeClass: 'bg-sky-50 text-sky-700 border-sky-200',
  },
  sports: {
    icon: Trophy,
    badgeClass: 'bg-amber-50 text-amber-700 border-amber-200',
  },
  theatre: {
    icon: Drama,
    badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
  },
  theater: {
    icon: Drama,
    badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
  },
  workshop: {
    icon: Palette,
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
};

const FALLBACK_CATEGORY_VISUAL: CategoryVisual = {
  icon: CalendarDays,
  badgeClass: 'bg-secondary text-secondary-foreground border-border',
};

function getCategoryVisual(category: string): CategoryVisual {
  const normalized = category.trim().toLowerCase();
  return CATEGORY_VISUALS[normalized] ?? FALLBACK_CATEGORY_VISUAL;
}

function formatSeatLabel(seatsAvailable: number): string {
  if (seatsAvailable === 0) {
    return 'Sold out';
  }
  return seatsAvailable === 1 ? '1 seat left' : `${seatsAvailable} seats left`;
}

export function EventCard({ event, onBook }: EventCardProps) {
  const started = hasEventStarted(event.startsAt);
  const soldOut = event.seatsAvailable <= 0;
  const bookable = !started && !soldOut && event.deletedAt === null;
  const free = isFreePrice(event.ticketPrice);
  const { icon: CategoryIcon, badgeClass } = getCategoryVisual(event.category);

  const dateLabel = formatEventDate(event.startsAt);
  const timeLabel = formatEventTime(event.startsAt);

  return (
    <Card
      data-testid="event-card"
      className="flex h-full flex-col border border-border bg-card shadow-xs transition-colors hover:border-border/80"
    >
      <CardHeader className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Badge
            variant="outline"
            className={`max-w-full truncate ${badgeClass}`}
          >
            <CategoryIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">{event.category}</span>
          </Badge>

          {started ? (
            <Badge
              variant="outline"
              className="border-border bg-muted text-muted-foreground"
            >
              Event started
            </Badge>
          ) : soldOut ? (
            <Badge variant="destructive">Sold out</Badge>
          ) : (
            <span className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground">
              <Ticket className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{formatSeatLabel(event.seatsAvailable)}</span>
            </span>
          )}
        </div>

        <CardTitle className="min-w-0 text-base font-semibold tracking-tight text-foreground break-words">
          {event.name}
        </CardTitle>
      </CardHeader>

      <CardContent className="flex-1 space-y-2 text-sm text-muted-foreground">
        <div className="flex items-start gap-2">
          <CalendarDays
            className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground"
            aria-hidden="true"
          />
          <span className="min-w-0 break-words text-foreground/90">
            {dateLabel}
          </span>
        </div>

        {timeLabel ? (
          <div className="flex items-start gap-2">
            <Clock
              className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground"
              aria-hidden="true"
            />
            <span className="min-w-0 break-words">{timeLabel}</span>
          </div>
        ) : null}

        <div className="flex items-start gap-2">
          <MapPin
            className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground"
            aria-hidden="true"
          />
          <span className="min-w-0 break-words">{event.venue}</span>
        </div>
      </CardContent>

      <CardFooter className="mt-auto flex items-center justify-between gap-3 border-t border-border bg-muted/30">
        <div className="min-w-0">
          <p className="text-xs text-muted-foreground">Ticket price</p>
          <p className="truncate text-base font-semibold text-foreground">
            {free ? 'Free' : formatInr(event.ticketPrice)}
          </p>
        </div>

        <Button
          type="button"
          disabled={!bookable}
          onClick={() => onBook?.(event)}
          className="shrink-0"
        >
          Book tickets
        </Button>
      </CardFooter>
    </Card>
  );
}
