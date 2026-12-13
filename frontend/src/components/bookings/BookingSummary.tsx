import type { BookingSummaryStats } from '@/lib/bookings';

interface BookingSummaryProps {
  stats: BookingSummaryStats;
}

export function BookingSummary({ stats }: BookingSummaryProps) {
  return (
    <section
      aria-label="Booking summary"
      className="grid grid-cols-1 gap-3 sm:grid-cols-3"
    >
      <div className="rounded-xl border border-border bg-card px-4 py-3.5 shadow-xs">
        <p className="text-xs font-medium text-muted-foreground">
          Total bookings
        </p>
        <p
          data-testid="summary-total-bookings"
          className="mt-1 text-2xl font-semibold tracking-tight text-foreground"
        >
          {stats.total}
        </p>
      </div>

      <div className="rounded-xl border border-border bg-card px-4 py-3.5 shadow-xs">
        <p className="text-xs font-medium text-muted-foreground">Upcoming</p>
        <p
          data-testid="summary-upcoming-bookings"
          className="mt-1 text-2xl font-semibold tracking-tight text-foreground"
        >
          {stats.upcoming}
        </p>
      </div>

      <div className="rounded-xl border border-border bg-card px-4 py-3.5 shadow-xs">
        <p className="text-xs font-medium text-muted-foreground">Cancelled</p>
        <p
          data-testid="summary-cancelled-bookings"
          className="mt-1 text-2xl font-semibold tracking-tight text-foreground"
        >
          {stats.cancelled}
        </p>
      </div>
    </section>
  );
}
