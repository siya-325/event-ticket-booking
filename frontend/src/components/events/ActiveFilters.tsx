import { X } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { formatInr } from '@/lib/currency';
import type { EventFilterValues } from '@/lib/event-filters';

interface ActiveFiltersProps {
  appliedName: string;
  appliedFilters: EventFilterValues;
  onRemoveName: () => void;
  onRemoveFilter: (key: keyof EventFilterValues) => void;
  onClearAll: () => void;
}

interface FilterChipItem {
  id: string;
  label: string;
  removeLabel: string;
  onRemove: () => void;
}

export function ActiveFilters({
  appliedName,
  appliedFilters,
  onRemoveName,
  onRemoveFilter,
  onClearAll,
}: ActiveFiltersProps) {
  const chips: FilterChipItem[] = [];

  if (appliedName.trim()) {
    chips.push({
      id: 'name',
      label: `Search: "${appliedName.trim()}"`,
      removeLabel: 'Remove Search filter',
      onRemove: onRemoveName,
    });
  }

  if (appliedFilters.venue.trim()) {
    chips.push({
      id: 'venue',
      label: `Venue: ${appliedFilters.venue.trim()}`,
      removeLabel: 'Remove Venue filter',
      onRemove: () => onRemoveFilter('venue'),
    });
  }

  if (appliedFilters.category.trim()) {
    chips.push({
      id: 'category',
      label: `Category: ${appliedFilters.category.trim()}`,
      removeLabel: 'Remove Category filter',
      onRemove: () => onRemoveFilter('category'),
    });
  }

  if (appliedFilters.startDate.trim()) {
    chips.push({
      id: 'startDate',
      label: `From: ${appliedFilters.startDate.trim()}`,
      removeLabel: 'Remove From date filter',
      onRemove: () => onRemoveFilter('startDate'),
    });
  }

  if (appliedFilters.endDate.trim()) {
    chips.push({
      id: 'endDate',
      label: `Until: ${appliedFilters.endDate.trim()}`,
      removeLabel: 'Remove Until date filter',
      onRemove: () => onRemoveFilter('endDate'),
    });
  }

  if (appliedFilters.minPrice.trim()) {
    chips.push({
      id: 'minPrice',
      label: `Min: ${formatInr(appliedFilters.minPrice.trim())}`,
      removeLabel: 'Remove Minimum price filter',
      onRemove: () => onRemoveFilter('minPrice'),
    });
  }

  if (appliedFilters.maxPrice.trim()) {
    chips.push({
      id: 'maxPrice',
      label: `Max: ${formatInr(appliedFilters.maxPrice.trim())}`,
      removeLabel: 'Remove Maximum price filter',
      onRemove: () => onRemoveFilter('maxPrice'),
    });
  }

  if (chips.length === 0) {
    return null;
  }

  return (
    <div
      aria-label="Active filters"
      className="flex flex-wrap items-center gap-2"
    >
      {chips.map((chip) => (
        <Badge
          key={chip.id}
          variant="secondary"
          className="h-7 gap-1.5 rounded-full pr-1.5 pl-2.5 text-xs font-medium"
        >
          <span className="max-w-[220px] truncate">{chip.label}</span>
          <button
            type="button"
            onClick={chip.onRemove}
            aria-label={chip.removeLabel}
            className="inline-flex h-4 w-4 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-border/60 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="h-3 w-3" aria-hidden="true" />
          </button>
        </Badge>
      ))}

      <Button
        type="button"
        variant="ghost"
        size="xs"
        onClick={onClearAll}
        className="text-muted-foreground hover:text-foreground"
      >
        Clear all
      </Button>
    </div>
  );
}
