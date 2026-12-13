import { MoreHorizontal, Pencil, PlusCircle, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { canAddSeatsToEvent } from '@/lib/admin-events';
import type { EventItem } from '@/types/events';

interface EventActionsMenuProps {
  event: EventItem;
  onEdit: (event: EventItem) => void;
  onAddSeats: (event: EventItem) => void;
  onDelete: (event: EventItem) => void;
}

export function EventActionsMenu({
  event,
  onEdit,
  onAddSeats,
  onDelete,
}: EventActionsMenuProps) {
  const addSeatsEligible = canAddSeatsToEvent(event);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={`Actions for ${event.name}`}
          />
        }
      >
        <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
      </DropdownMenuTrigger>

      <DropdownMenuContent align="end" className="w-52">
        <DropdownMenuItem onClick={() => onEdit(event)}>
          <Pencil aria-hidden="true" />
          <span>Edit event</span>
        </DropdownMenuItem>

        <DropdownMenuItem
          disabled={!addSeatsEligible}
          onClick={() => {
            if (addSeatsEligible) {
              onAddSeats(event);
            }
          }}
        >
          <PlusCircle aria-hidden="true" />
          <div className="flex flex-col">
            <span>Add seats</span>
            {!addSeatsEligible ? (
              <span className="text-[11px] text-muted-foreground">
                Past events cannot add seats
              </span>
            ) : null}
          </div>
        </DropdownMenuItem>

        <DropdownMenuSeparator />

        <DropdownMenuItem variant="destructive" onClick={() => onDelete(event)}>
          <Trash2 aria-hidden="true" />
          <span>Delete event</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
