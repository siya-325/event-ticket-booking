import { Settings2 } from 'lucide-react';
import { EmptyState } from '@/components/shared/EmptyState';
import { PageHeader } from '@/components/shared/PageHeader';

export function AdminEventsPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Manage Events"
        description="Create, update, and manage upcoming event capacity."
      />
      <EmptyState
        icon={Settings2}
        title="Administrator management coming in Phase 5D"
        description="Phase 5A development placeholder. Event creation, editing, seat addition, and soft deletion controls will appear here in Phase 5D."
      />
    </div>
  );
}
