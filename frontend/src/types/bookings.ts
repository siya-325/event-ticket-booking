export type BookingStatus = 'CONFIRMED' | 'CANCELLED';

export interface BookingItem {
  id: string;
  userId: string;
  eventId: string;
  tickets: number;
  unitPrice: string;
  totalPrice: string;
  status: BookingStatus;
  bookedAt: string;
  cancelledAt: string | null;
}

export interface BookEventInput {
  tickets: number;
}

export interface BookEventResponseData {
  booking: BookingItem;
  seatsAvailable: number;
}

export interface BookingHistoryEvent {
  id: string;
  eventCode: string;
  name: string;
  venue: string;
  category: string;
  startsAt: string;
  deletedAt: string | null;
}

export interface BookingHistoryItem extends BookingItem {
  canCancel: boolean;
  event: BookingHistoryEvent;
}

export interface BookingHistoryResponseData {
  bookings: BookingHistoryItem[];
  total: number;
}

export interface CancelBookingResponseData {
  booking: BookingItem;
  seatsAvailable: number;
}
