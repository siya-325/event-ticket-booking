import { apiClient } from '@/services/api';
import type { ApiSuccessResponse } from '@/types/api';
import type {
  BookingHistoryResponseData,
  CancelBookingResponseData,
} from '@/types/bookings';

/**
 * Fetches the authenticated user's complete booking history from GET /api/bookings/me.
 * Ownership is derived strictly from the authenticated Bearer token on the backend.
 */
export async function getMyBookings(
  signal?: AbortSignal,
): Promise<BookingHistoryResponseData> {
  const response = await apiClient.get<
    ApiSuccessResponse<BookingHistoryResponseData>
  >('/bookings/me', { signal });
  return response.data.data;
}

/**
 * Submits a full booking cancellation to POST /api/bookings/:id/cancel without unsupported fields.
 */
export async function cancelBooking(
  bookingId: string,
): Promise<CancelBookingResponseData> {
  const response = await apiClient.post<
    ApiSuccessResponse<CancelBookingResponseData>
  >(`/bookings/${bookingId}/cancel`);
  return response.data.data;
}
