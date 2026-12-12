import { Ticket } from 'lucide-react';
import { EmptyState } from '@/components/shared/EmptyState';
import { PageHeader } from '@/components/shared/PageHeader';

export function MyBookingsPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="My Bookings"
        description="View your upcoming and past ticket reservations."
      />
      <EmptyState
        icon={Ticket}
        title="Booking history coming in Phase 5C"
        description="Phase 5A development placeholder. Your confirmed and cancelled ticket reservations will appear here in Phase 5C."
      />
    </div>
  );
}
