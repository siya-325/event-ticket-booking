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
