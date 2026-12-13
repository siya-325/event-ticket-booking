import type { BookingHistoryFilter } from '@/lib/bookings';
import { cn } from '@/lib/utils';

interface FilterTabOption {
  value: BookingHistoryFilter;
  label: string;
}

const FILTER_TABS: FilterTabOption[] = [
  { value: 'all', label: 'All bookings' },
  { value: 'upcoming', label: 'Upcoming' },
  { value: 'past', label: 'Past' },
  { value: 'cancelled', label: 'Cancelled' },
];

interface BookingHistoryFiltersProps {
  selectedFilter: BookingHistoryFilter;
  onSelectFilter: (filter: BookingHistoryFilter) => void;
}

export function BookingHistoryFilters({
  selectedFilter,
  onSelectFilter,
}: BookingHistoryFiltersProps) {
  return (
    <div
      role="tablist"
      aria-label="Filter booking history"
      className="inline-flex max-w-full flex-wrap items-center gap-1 rounded-xl border border-border bg-muted/50 p-1"
    >
      {FILTER_TABS.map((tab) => {
        const isActive = selectedFilter === tab.value;
        return (
          <button
            key={tab.value}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => onSelectFilter(tab.value)}
            className={cn(
              'cursor-pointer rounded-lg px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              isActive
                ? 'bg-card text-foreground shadow-xs'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}
