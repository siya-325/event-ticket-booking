import { apiClient } from '@/services/api';
import type { ApiMessageResponse, ApiSuccessResponse } from '@/types/api';
import type { BookEventInput, BookEventResponseData } from '@/types/bookings';
import type {
  AddSeatsInput,
  AddSeatsResponseData,
  AdminEventSearchParams,
  CreateEventInput,
  EventItem,
  EventListResponseData,
  EventMutationResponseData,
  EventSearchParams,
  UpdateEventInput,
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
 * Creates a new upcoming event via POST /api/events.
 */
export async function createAdminEvent(
  payload: CreateEventInput,
): Promise<EventItem> {
  const response = await apiClient.post<
    ApiSuccessResponse<EventMutationResponseData>
  >('/events', payload);
  return response.data.data.event;
}

/**
 * Partially updates an existing non-deleted event via PUT /api/events/:id.
 */
export async function updateAdminEvent(
  eventId: string,
  payload: UpdateEventInput,
): Promise<EventItem> {
  const response = await apiClient.put<
    ApiSuccessResponse<EventMutationResponseData>
  >(`/events/${eventId}`, payload);
  return response.data.data.event;
}

/**
 * Adds available seats to an upcoming event via POST /api/events/:id/add-seats.
 */
export async function addEventSeats(
  eventId: string,
  payload: AddSeatsInput,
): Promise<AddSeatsResponseData> {
  const response = await apiClient.post<
    ApiSuccessResponse<AddSeatsResponseData>
  >(`/events/${eventId}/add-seats`, {
    seats: payload.seats,
  });
  return response.data.data;
}

/**
 * Soft-deletes an event via DELETE /api/events/:id (response omits data).
 */
export async function deleteAdminEvent(
  eventId: string,
): Promise<ApiMessageResponse> {
  const response = await apiClient.delete<ApiMessageResponse>(
    `/events/${eventId}`,
  );
  return response.data;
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
