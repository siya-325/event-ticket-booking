import type { AdminEventStatusFilter } from '@/lib/admin-events';
import { cn } from '@/lib/utils';

interface StatusTabOption {
  value: AdminEventStatusFilter;
  label: string;
}

const STATUS_TABS: StatusTabOption[] = [
  { value: 'all', label: 'All events' },
  { value: 'upcoming', label: 'Upcoming' },
  { value: 'past', label: 'Past' },
  { value: 'sold_out', label: 'Sold out' },
];

interface AdminStatusTabsProps {
  selectedStatus: AdminEventStatusFilter;
  onSelectStatus: (status: AdminEventStatusFilter) => void;
}

export function AdminStatusTabs({
  selectedStatus,
  onSelectStatus,
}: AdminStatusTabsProps) {
  return (
    <div
      role="tablist"
      aria-label="Filter administrator events by status"
      className="inline-flex max-w-full flex-wrap items-center gap-1 rounded-xl border border-border bg-muted/50 p-1"
    >
      {STATUS_TABS.map((tab) => {
        const isActive = selectedStatus === tab.value;
        return (
          <button
            key={tab.value}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => onSelectStatus(tab.value)}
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
