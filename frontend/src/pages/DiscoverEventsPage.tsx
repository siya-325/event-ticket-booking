import { CalendarDays } from 'lucide-react';
import { EmptyState } from '@/components/shared/EmptyState';
import { PageHeader } from '@/components/shared/PageHeader';

export function DiscoverEventsPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Discover Events"
        description="Browse upcoming events and reserve tickets."
      />
      <EmptyState
        icon={CalendarDays}
        title="Event discovery coming in Phase 5B"
        description="Phase 5A development placeholder. Event listing, search filters, and ticket booking will be connected here in Phase 5B."
      />
    </div>
  );
}
