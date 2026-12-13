import type { AdminEventSummaryStats } from '@/lib/admin-events';

interface AdminEventSummaryProps {
  stats: AdminEventSummaryStats;
}

export function AdminEventSummary({ stats }: AdminEventSummaryProps) {
  return (
    <section
      aria-label="Event inventory summary"
      className="grid grid-cols-2 gap-3 lg:grid-cols-4"
    >
      <div className="rounded-xl border border-border bg-card px-4 py-3.5 shadow-xs">
        <p className="text-xs font-medium text-muted-foreground">
          Total events
        </p>
        <p
          data-testid="admin-summary-total"
          className="mt-1 text-2xl font-semibold tracking-tight text-foreground"
        >
          {stats.total}
        </p>
      </div>

      <div className="rounded-xl border border-border bg-card px-4 py-3.5 shadow-xs">
        <p className="text-xs font-medium text-muted-foreground">Upcoming</p>
        <p
          data-testid="admin-summary-upcoming"
          className="mt-1 text-2xl font-semibold tracking-tight text-foreground"
        >
          {stats.upcoming}
        </p>
      </div>

      <div className="rounded-xl border border-border bg-card px-4 py-3.5 shadow-xs">
        <p className="text-xs font-medium text-muted-foreground">Past</p>
        <p
          data-testid="admin-summary-past"
          className="mt-1 text-2xl font-semibold tracking-tight text-foreground"
        >
          {stats.past}
        </p>
      </div>

      <div className="rounded-xl border border-border bg-card px-4 py-3.5 shadow-xs">
        <p className="text-xs font-medium text-muted-foreground">Sold out</p>
        <p
          data-testid="admin-summary-soldout"
          className="mt-1 text-2xl font-semibold tracking-tight text-foreground"
        >
          {stats.soldOut}
        </p>
      </div>
    </section>
  );
}
