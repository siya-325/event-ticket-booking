import { SlidersHorizontal, Search, X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet';
import {
  INITIAL_EVENT_FILTERS,
  countActiveAdvancedFilters,
  validateEventFilters,
  type EventFilterErrors,
  type EventFilterValues,
} from '@/lib/event-filters';

interface EventFiltersProps {
  nameQuery: string;
  onNameQueryChange: (value: string) => void;
  appliedFilters: EventFilterValues;
  availableCategories: string[];
  onApplyFilters: (nextFilters: EventFilterValues) => void;
  description?: string;
}

export function EventFilters({
  nameQuery,
  onNameQueryChange,
  appliedFilters,
  availableCategories,
  onApplyFilters,
  description = 'Narrow upcoming events by venue, category, local dates, or ticket price.',
}: EventFiltersProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [draftFilters, setDraftFilters] =
    useState<EventFilterValues>(appliedFilters);
  const [draftErrors, setDraftErrors] = useState<EventFilterErrors>({});

  const activeAdvancedCount = countActiveAdvancedFilters(appliedFilters);

  function handleOpenChange(open: boolean) {
    if (open) {
      setDraftFilters(appliedFilters);
      setDraftErrors({});
    }
    setIsOpen(open);
  }

  function updateDraftField<K extends keyof EventFilterValues>(
    field: K,
    value: EventFilterValues[K],
  ) {
    setDraftFilters((prev) => ({ ...prev, [field]: value }));
    if (draftErrors[field]) {
      setDraftErrors((prev) => ({ ...prev, [field]: undefined }));
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const validationErrors = validateEventFilters(draftFilters);
    setDraftErrors(validationErrors);

    if (Object.keys(validationErrors).length > 0) {
      return;
    }

    onApplyFilters({
      venue: draftFilters.venue.trim(),
      category: draftFilters.category.trim(),
      startDate: draftFilters.startDate.trim(),
      endDate: draftFilters.endDate.trim(),
      minPrice: draftFilters.minPrice.trim(),
      maxPrice: draftFilters.maxPrice.trim(),
    });
    setIsOpen(false);
  }

  function handleResetAdvanced() {
    setDraftFilters(INITIAL_EVENT_FILTERS);
    setDraftErrors({});
  }

  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
      <div className="relative flex-1">
        <Search
          className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden="true"
        />
        <Input
          type="search"
          value={nameQuery}
          onChange={(e) => onNameQueryChange(e.target.value)}
          placeholder="Search events by name..."
          aria-label="Search events by name"
          className="pl-10 pr-9 [&::-webkit-search-cancel-button]:hidden [&::-webkit-search-decoration]:hidden"
        />
        {nameQuery ? (
          <button
            type="button"
            onClick={() => onNameQueryChange('')}
            aria-label="Clear search query"
            className="absolute top-1/2 right-2.5 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        ) : null}
      </div>

      <Sheet open={isOpen} onOpenChange={handleOpenChange}>
        <SheetTrigger
          render={
            <Button
              type="button"
              variant="outline"
              className="h-11 shrink-0 justify-center gap-2 px-4"
            />
          }
        >
          <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
          <span>Filters</span>
          {activeAdvancedCount > 0 ? (
            <Badge variant="secondary" className="ml-0.5 px-1.5 text-xs">
              {activeAdvancedCount}
            </Badge>
          ) : null}
        </SheetTrigger>

        <SheetContent
          side="right"
          className="flex w-full flex-col overflow-y-auto sm:max-w-md"
        >
          <SheetHeader className="border-b border-border pb-4">
            <SheetTitle>Filter events</SheetTitle>
            <SheetDescription>{description}</SheetDescription>
          </SheetHeader>

          <form
            id="event-filters-form"
            noValidate
            onSubmit={handleSubmit}
            className="flex flex-1 flex-col gap-4 px-4 py-2"
          >
            <div className="space-y-1.5">
              <Label htmlFor="filter-venue">Venue</Label>
              <Input
                id="filter-venue"
                type="text"
                placeholder="e.g. Ahmedabad, Convention Centre"
                value={draftFilters.venue}
                onChange={(e) => updateDraftField('venue', e.target.value)}
                aria-invalid={Boolean(draftErrors.venue)}
                aria-describedby={
                  draftErrors.venue ? 'filter-venue-error' : undefined
                }
              />
              {draftErrors.venue ? (
                <p
                  id="filter-venue-error"
                  role="alert"
                  className="text-xs font-medium text-destructive"
                >
                  {draftErrors.venue}
                </p>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="filter-category">Category</Label>
              <select
                id="filter-category"
                value={draftFilters.category}
                onChange={(e) => updateDraftField('category', e.target.value)}
                aria-invalid={Boolean(draftErrors.category)}
                aria-describedby={
                  draftErrors.category ? 'filter-category-error' : undefined
                }
                className="h-11 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground transition-colors outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/25"
              >
                <option value="">All categories</option>
                {availableCategories.map((category) => (
                  <option key={category.toLowerCase()} value={category}>
                    {category}
                  </option>
                ))}
              </select>
              {draftErrors.category ? (
                <p
                  id="filter-category-error"
                  role="alert"
                  className="text-xs font-medium text-destructive"
                >
                  {draftErrors.category}
                </p>
              ) : null}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="filter-start-date">From date</Label>
                <Input
                  id="filter-start-date"
                  type="date"
                  value={draftFilters.startDate}
                  onChange={(e) =>
                    updateDraftField('startDate', e.target.value)
                  }
                  aria-invalid={Boolean(draftErrors.startDate)}
                  aria-describedby={
                    draftErrors.startDate
                      ? 'filter-start-date-error'
                      : undefined
                  }
                />
                {draftErrors.startDate ? (
                  <p
                    id="filter-start-date-error"
                    role="alert"
                    className="text-xs font-medium text-destructive"
                  >
                    {draftErrors.startDate}
                  </p>
                ) : null}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="filter-end-date">Until date</Label>
                <Input
                  id="filter-end-date"
                  type="date"
                  value={draftFilters.endDate}
                  onChange={(e) => updateDraftField('endDate', e.target.value)}
                  aria-invalid={Boolean(draftErrors.endDate)}
                  aria-describedby={
                    draftErrors.endDate ? 'filter-end-date-error' : undefined
                  }
                />
                {draftErrors.endDate ? (
                  <p
                    id="filter-end-date-error"
                    role="alert"
                    className="text-xs font-medium text-destructive"
                  >
                    {draftErrors.endDate}
                  </p>
                ) : null}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="filter-min-price">Minimum price (₹)</Label>
                <Input
                  id="filter-min-price"
                  type="text"
                  inputMode="decimal"
                  placeholder="0.00"
                  value={draftFilters.minPrice}
                  onChange={(e) => updateDraftField('minPrice', e.target.value)}
                  aria-invalid={Boolean(draftErrors.minPrice)}
                  aria-describedby={
                    draftErrors.minPrice ? 'filter-min-price-error' : undefined
                  }
                />
                {draftErrors.minPrice ? (
                  <p
                    id="filter-min-price-error"
                    role="alert"
                    className="text-xs font-medium text-destructive"
                  >
                    {draftErrors.minPrice}
                  </p>
                ) : null}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="filter-max-price">Maximum price (₹)</Label>
                <Input
                  id="filter-max-price"
                  type="text"
                  inputMode="decimal"
                  placeholder="5000.00"
                  value={draftFilters.maxPrice}
                  onChange={(e) => updateDraftField('maxPrice', e.target.value)}
                  aria-invalid={Boolean(draftErrors.maxPrice)}
                  aria-describedby={
                    draftErrors.maxPrice ? 'filter-max-price-error' : undefined
                  }
                />
                {draftErrors.maxPrice ? (
                  <p
                    id="filter-max-price-error"
                    role="alert"
                    className="text-xs font-medium text-destructive"
                  >
                    {draftErrors.maxPrice}
                  </p>
                ) : null}
              </div>
            </div>

            <p className="text-xs text-muted-foreground">
              Calendar dates are inclusive in your local timezone.
            </p>
          </form>

          <SheetFooter className="border-t border-border pt-4 sm:flex-row sm:justify-between">
            <Button
              type="button"
              variant="outline"
              onClick={handleResetAdvanced}
            >
              Reset filters
            </Button>
            <Button type="submit" form="event-filters-form">
              Apply filters
            </Button>
          </SheetFooter>
        </SheetContent>
      </Sheet>
    </div>
  );
}
