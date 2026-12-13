export interface EventItem {
  id: string;
  eventCode: string;
  name: string;
  venue: string;
  category: string;
  startsAt: string;
  ticketPrice: string;
  seatsAvailable: number;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface EventListResponseData {
  events: EventItem[];
  total: number;
}

export interface EventSearchParams {
  name?: string;
  venue?: string;
  category?: string;
  startDate?: string;
  endBefore?: string;
  minPrice?: string;
  maxPrice?: string;
}

export interface AdminEventSearchParams extends EventSearchParams {
  includePast?: boolean;
}

export interface CreateEventInput {
  eventCode: string;
  name: string;
  venue: string;
  category: string;
  startsAt: string;
  ticketPrice: number;
  seatsAvailable: number;
}

export interface UpdateEventInput {
  eventCode?: string;
  name?: string;
  venue?: string;
  category?: string;
  startsAt?: string;
  ticketPrice?: number;
}

export interface EventMutationResponseData {
  event: EventItem;
}

export interface AddSeatsInput {
  seats: number;
}

export interface AddSeatsResponseData {
  eventId: string;
  seatsAdded: number;
  seatsAvailable: number;
}
