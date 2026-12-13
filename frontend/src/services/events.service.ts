import { apiClient } from '@/services/api';
import type { ApiSuccessResponse } from '@/types/api';
import type { BookEventInput, BookEventResponseData } from '@/types/bookings';
import type {
  AdminEventSearchParams,
  EventListResponseData,
  EventSearchParams,
} from '@/types/events';

/**
 * Fetches upcoming non-deleted events from GET /api/events without includePast.
 */
export async function listUpcomingEvents(
  signal?: AbortSignal,
): Promise<EventListResponseData> {
  const response = await apiClient.get<
    ApiSuccessResponse<EventListResponseData>
  >('/events', { signal });
  return response.data.data;
}

/**
 * Searches upcoming non-deleted events via GET /api/events/search using validated query parameters.
 */
export async function searchEvents(
  params: EventSearchParams,
  signal?: AbortSignal,
): Promise<EventListResponseData> {
  const response = await apiClient.get<
    ApiSuccessResponse<EventListResponseData>
  >('/events/search', {
    params,
    signal,
  });
  return response.data.data;
}

/**
 * Fetches all non-deleted events (upcoming and past) for administrators via GET /api/events?includePast=true.
 */
export async function listAdminEvents(
  signal?: AbortSignal,
): Promise<EventListResponseData> {
  const response = await apiClient.get<
    ApiSuccessResponse<EventListResponseData>
  >('/events', {
    params: { includePast: true },
    signal,
  });
  return response.data.data;
}

/**
 * Searches all non-deleted events (upcoming and past) for administrators via GET /api/events/search?includePast=true.
 */
export async function searchAdminEvents(
  params: EventSearchParams,
  signal?: AbortSignal,
): Promise<EventListResponseData> {
  const queryParams: AdminEventSearchParams = {
    ...params,
    includePast: true,
  };
  const response = await apiClient.get<
    ApiSuccessResponse<EventListResponseData>
  >('/events/search', {
    params: queryParams,
    signal,
  });
  return response.data.data;
}

/**
 * Submits a transactional ticket booking request to POST /api/events/:id/book with only { tickets }.
 */
export async function bookEventTickets(
  eventId: string,
  payload: BookEventInput,
): Promise<BookEventResponseData> {
  const response = await apiClient.post<
    ApiSuccessResponse<BookEventResponseData>
  >(`/events/${eventId}/book`, {
    tickets: payload.tickets,
  });
  return response.data.data;
}
