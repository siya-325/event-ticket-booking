import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { AxiosAdapter } from 'axios';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppLayout } from '@/components/layout/AppLayout';
import { AuthProvider } from '@/context/AuthContext';
import { setStoredToken } from '@/lib/auth-storage';
import { MyBookingsPage } from '@/pages/MyBookingsPage';
import { ProtectedRoute } from '@/routes/ProtectedRoute';
import { apiClient } from '@/services/api';
import type { User } from '@/types/auth';
import type { BookingHistoryItem } from '@/types/bookings';

const REGULAR_USER: User = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'User A',
  email: 'usera@example.com',
  role: 'USER',
};

function makeHistoryItem(
  overrides: Partial<BookingHistoryItem> = {},
): BookingHistoryItem {
  return {
    id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    userId: REGULAR_USER.id,
    eventId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    tickets: 2,
    unitPrice: '500.00',
    totalPrice: '1000.00',
    status: 'CONFIRMED',
    bookedAt: '2026-12-12T10:00:00.000Z',
    cancelledAt: null,
    canCancel: true,
    event: {
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      eventCode: 'EVT-001',
      name: 'Indie Music Festival',
      venue: 'Horizon Amphitheatre',
      category: 'Concert',
      startsAt: '2026-12-20T12:30:00.000Z',
      deletedAt: null,
    },
    ...overrides,
  };
}

function renderMyBookings() {
  return render(
    <MemoryRouter initialEntries={['/my-bookings']}>
      <AuthProvider>
        <Routes>
          <Route element={<ProtectedRoute />}>
            <Route element={<AppLayout />}>
              <Route path="/" element={<h1>Discover Events</h1>} />
              <Route path="/my-bookings" element={<MyBookingsPage />} />
            </Route>
          </Route>
        </Routes>
      </AuthProvider>
    </MemoryRouter>,
  );
}

describe('Booking Cancellation Eligibility, Dialog & No-Timer Checks (Phase 5C Cycle B)', () => {
  let originalAdapter: AxiosAdapter | undefined;

  beforeEach(() => {
    window.sessionStorage.clear();
    originalAdapter = apiClient.defaults.adapter as AxiosAdapter | undefined;
    vi.useFakeTimers({
      toFake: ['Date'],
      now: new Date('2026-12-15T10:00:00.000Z'),
    });
  });

  afterEach(() => {
    apiClient.defaults.adapter = originalAdapter;
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('enforces cancellation eligibility across upcoming, canCancel=false, cancelled, past, exact-start, soft-deleted, and refreshed bookings', async () => {
    const user = userEvent.setup();
    setStoredToken('user-jwt');

    const nowIso = '2026-12-15T10:00:00.000Z';

    const initialBookings: BookingHistoryItem[] = [
      makeHistoryItem({
        id: 'bk-eligible',
        canCancel: true,
        event: {
          id: 'evt-1',
          eventCode: 'E1',
          name: 'Eligible Future Concert',
          venue: 'Main Arena',
          category: 'Concert',
          startsAt: '2026-12-20T12:00:00.000Z',
          deletedAt: null,
        },
      }),
      makeHistoryItem({
        id: 'bk-backend-blocked',
        canCancel: false,
        event: {
          id: 'evt-2',
          eventCode: 'E2',
          name: 'Backend Blocked Future Show',
          venue: 'Studio B',
          category: 'Theatre',
          startsAt: '2026-12-21T12:00:00.000Z',
          deletedAt: null,
        },
      }),
      makeHistoryItem({
        id: 'bk-cancelled',
        status: 'CANCELLED',
        cancelledAt: '2026-12-13T10:00:00.000Z',
        canCancel: false,
        event: {
          id: 'evt-3',
          eventCode: 'E3',
          name: 'Already Cancelled Show',
          venue: 'Hall C',
          category: 'Conference',
          startsAt: '2026-12-22T12:00:00.000Z',
          deletedAt: null,
        },
      }),
      makeHistoryItem({
        id: 'bk-past',
        canCancel: false,
        event: {
          id: 'evt-4',
          eventCode: 'E4',
          name: 'Past Event Booking',
          venue: 'Hall D',
          category: 'Workshop',
          startsAt: '2026-12-14T12:00:00.000Z',
          deletedAt: null,
        },
      }),
      makeHistoryItem({
        id: 'bk-exact-start',
        canCancel: true, // even if stale flag was true, exact start instant must prevent cancellation
        event: {
          id: 'evt-5',
          eventCode: 'E5',
          name: 'Exact Instant Booking',
          venue: 'Hall E',
          category: 'Sports',
          startsAt: nowIso,
          deletedAt: null,
        },
      }),
      makeHistoryItem({
        id: 'bk-deleted',
        canCancel: true, // even if stale flag was true, soft-deleted event prevents cancellation
        event: {
          id: 'evt-6',
          eventCode: 'E6',
          name: 'Soft Deleted Event Booking',
          venue: 'Hall F',
          category: 'Concert',
          startsAt: '2026-12-25T12:00:00.000Z',
          deletedAt: '2026-12-14T12:00:00.000Z',
        },
      }),
    ];

    let fetchCount = 0;

    apiClient.defaults.adapter = async (config) => {
      if (config.url === '/auth/me') {
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: { success: true, message: 'OK', data: { user: REGULAR_USER } },
        };
      }
      if (config.url === '/bookings/me') {
        fetchCount += 1;
        const payload =
          fetchCount === 1
            ? initialBookings
            : initialBookings.map((b) =>
                b.id === 'bk-eligible' ? { ...b, canCancel: false } : b,
              );
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: {
            success: true,
            message: 'OK',
            data: { bookings: payload, total: payload.length },
          },
        };
      }
      throw new Error(`Unexpected request: ${config.url}`);
    };

    renderMyBookings();

    await waitFor(() => {
      expect(screen.getByText('Eligible Future Concert')).toBeInTheDocument();
    });

    const cards = screen.getAllByTestId('booking-card');
    expect(cards).toHaveLength(6);

    expect(
      within(cards[0]).getByRole('button', { name: /cancel booking/i }),
    ).toBeEnabled();
    expect(
      within(cards[1]).getByRole('button', { name: /cancel booking/i }),
    ).toBeDisabled();
    expect(
      within(cards[2]).queryByRole('button', { name: /cancel booking/i }),
    ).not.toBeInTheDocument();
    expect(
      within(cards[3]).getByRole('button', { name: /cancel booking/i }),
    ).toBeDisabled();
    expect(
      within(cards[4]).getByRole('button', { name: /cancel booking/i }),
    ).toBeDisabled();
    expect(
      within(cards[5]).getByRole('button', { name: /cancel booking/i }),
    ).toBeDisabled();

    // Refresh updates eligibility from backend
    await user.click(screen.getByRole('button', { name: /refresh/i }));
    await waitFor(() => {
      expect(
        within(screen.getAllByTestId('booking-card')[0]).getByRole('button', {
          name: /cancel booking/i,
        }),
      ).toBeDisabled();
    });
  });

  it('opens confirmation dialog, allows Keep booking without mutation, prevents duplicate submits, submits booking UUID only, updates state, and preserves selected tab', async () => {
    const user = userEvent.setup();
    setStoredToken('user-jwt');

    const bookingId = '11111111-2222-4333-8444-555555555555';
    const eventId = '99999999-8888-4777-8666-555555555555';

    const upcomingBooking = makeHistoryItem({
      id: bookingId,
      eventId,
      tickets: 3,
      unitPrice: '450.00',
      totalPrice: '1350.00',
      status: 'CONFIRMED',
      canCancel: true,
      event: {
        id: eventId,
        eventCode: 'EVT-CONF',
        name: 'Summer Jazz Evening',
        venue: 'Riverfront Stage',
        category: 'Concert',
        startsAt: '2026-12-20T18:00:00.000Z',
        deletedAt: null,
      },
    });

    const pastBooking = makeHistoryItem({
      id: '22222222-2222-4333-8444-555555555555',
      status: 'CONFIRMED',
      canCancel: false,
      event: {
        id: 'evt-past',
        eventCode: 'EVT-PAST',
        name: 'Earlier Talk',
        venue: 'Auditorium',
        category: 'Conference',
        startsAt: '2026-12-10T10:00:00.000Z',
        deletedAt: null,
      },
    });

    let currentBookings = [upcomingBooking, pastBooking];
    let resolveCancel!: () => void;
    const cancelRequests: Array<{
      url?: string;
      method?: string;
      data?: unknown;
    }> = [];

    apiClient.defaults.adapter = async (config) => {
      if (config.url === '/auth/me') {
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: { success: true, message: 'OK', data: { user: REGULAR_USER } },
        };
      }
      if (config.url === '/bookings/me') {
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: {
            success: true,
            message: 'OK',
            data: { bookings: currentBookings, total: currentBookings.length },
          },
        };
      }
      if (config.url === `/bookings/${bookingId}/cancel`) {
        cancelRequests.push({
          url: config.url,
          method: config.method,
          data: config.data,
        });

        await new Promise<void>((resolve) => {
          resolveCancel = resolve;
        });

        const cancelledAtIso = '2026-12-15T10:01:00.000Z';
        currentBookings = [
          {
            ...upcomingBooking,
            status: 'CANCELLED',
            cancelledAt: cancelledAtIso,
            canCancel: false,
          },
          pastBooking,
        ];

        // Cancellation response intentionally returns SerializedBooking without nested event
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: {
            success: true,
            message: 'Booking cancelled successfully.',
            data: {
              booking: {
                id: bookingId,
                userId: REGULAR_USER.id,
                eventId,
                tickets: 3,
                unitPrice: '450.00',
                totalPrice: '1350.00',
                status: 'CANCELLED',
                bookedAt: upcomingBooking.bookedAt,
                cancelledAt: cancelledAtIso,
              },
              seatsAvailable: 25,
            },
          },
        };
      }
      throw new Error(`Unexpected request: ${config.url}`);
    };

    renderMyBookings();

    await waitFor(() => {
      expect(screen.getByText('Summer Jazz Evening')).toBeInTheDocument();
    });

    // Select Upcoming tab before cancelling
    await user.click(screen.getByRole('tab', { name: /^upcoming$/i }));
    expect(screen.getAllByTestId('booking-card')).toHaveLength(1);

    // Open confirmation dialog
    await user.click(screen.getByRole('button', { name: /cancel booking/i }));
    const dialog = await screen.findByRole('dialog');

    expect(
      within(dialog).getByRole('heading', { name: /cancel this booking\?/i }),
    ).toBeInTheDocument();
    expect(within(dialog).getByText('Summer Jazz Evening')).toBeInTheDocument();
    expect(within(dialog).getByText(/3\s*tickets/i)).toBeInTheDocument();
    expect(within(dialog).getByText('₹1,350.00')).toBeInTheDocument();
    expect(within(dialog).getByText(/cannot be undone/i)).toBeInTheDocument();
    expect(
      within(dialog).queryByLabelText(/number of tickets/i),
    ).not.toBeInTheDocument();
    expect(within(dialog).queryByText(/refund/i)).not.toBeInTheDocument();

    // Non-destructive action receives initial focus
    const keepBtn = within(dialog).getByRole('button', {
      name: /keep booking/i,
    });
    expect(keepBtn).toHaveFocus();

    // Keep booking closes dialog without mutation
    await user.click(keepBtn);
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(cancelRequests).toHaveLength(0);

    // Reopen and confirm cancellation (rapid double click produces only 1 request)
    await user.click(screen.getByRole('button', { name: /cancel booking/i }));
    const confirmDialog = await screen.findByRole('dialog');
    const confirmCancelBtn = within(confirmDialog).getByRole('button', {
      name: /cancel booking/i,
    });

    await user.click(confirmCancelBtn);
    await user.click(confirmCancelBtn);

    expect(cancelRequests).toHaveLength(1);
    expect(cancelRequests[0].method).toBe('post');
    expect(cancelRequests[0].url).toBe(`/bookings/${bookingId}/cancel`);
    expect(cancelRequests[0].data).toBeUndefined();
    expect(confirmCancelBtn).toBeDisabled();
    expect(
      within(confirmDialog).getByRole('button', { name: /keep booking/i }),
    ).toBeDisabled();

    // No optimistic status update while pending
    const pendingCard = screen.getByTestId('booking-card');
    expect(
      within(pendingCard).getByText('Summer Jazz Evening'),
    ).toBeInTheDocument();
    expect(within(pendingCard).getByText('Confirmed')).toBeInTheDocument();

    await act(async () => {
      resolveCancel();
    });

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    // Success feedback shown, selected Upcoming tab preserved (now empty)
    expect(
      screen.getByText(/booking cancelled successfully/i),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('tab', { name: /^upcoming$/i }),
    ).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText(/no upcoming bookings/i)).toBeInTheDocument();

    // Summary counts updated
    const summary = screen.getByLabelText(/booking summary/i);
    expect(
      within(summary).getByTestId('summary-total-bookings'),
    ).toHaveTextContent('2');
    expect(
      within(summary).getByTestId('summary-upcoming-bookings'),
    ).toHaveTextContent('0');
    expect(
      within(summary).getByTestId('summary-cancelled-bookings'),
    ).toHaveTextContent('1');

    // Cancelled booking remains visible in Cancelled and All bookings with preserved event details, prices, and cancelledAt
    await user.click(screen.getByRole('tab', { name: /^cancelled$/i }));
    const cancelledCard = screen.getByTestId('booking-card');
    expect(
      within(cancelledCard).getByText('Summer Jazz Evening'),
    ).toBeInTheDocument();
    expect(
      within(cancelledCard).getByText('Riverfront Stage'),
    ).toBeInTheDocument();
    expect(within(cancelledCard).getByText('₹450.00')).toBeInTheDocument();
    expect(within(cancelledCard).getByText('₹1,350.00')).toBeInTheDocument();
    expect(
      within(cancelledCard).getByText(/15 Dec 2026/i),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: /^all bookings$/i }));
    expect(screen.getAllByTestId('booking-card')).toHaveLength(2);
  });

  it('prevents opening or submitting cancellation when controlled clock reaches or passes event start time without timers', async () => {
    const user = userEvent.setup();
    setStoredToken('user-jwt');

    const startsAtIso = '2026-12-15T10:05:00.000Z';
    const booking = makeHistoryItem({
      id: 'bk-no-timer',
      canCancel: true,
      event: {
        id: 'evt-no-timer',
        eventCode: 'EVT-NT',
        name: 'Starting Soon Event',
        venue: 'Main Hall',
        category: 'Concert',
        startsAt: startsAtIso,
        deletedAt: null,
      },
    });

    let historyCalls = 0;
    let cancelCalls = 0;

    apiClient.defaults.adapter = async (config) => {
      if (config.url === '/auth/me') {
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: { success: true, message: 'OK', data: { user: REGULAR_USER } },
        };
      }
      if (config.url === '/bookings/me') {
        historyCalls += 1;
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: {
            success: true,
            message: 'OK',
            data: { bookings: [booking], total: 1 },
          },
        };
      }
      if (config.url === '/bookings/bk-no-timer/cancel') {
        cancelCalls += 1;
        throw new Error('Must not submit cancellation once event has started');
      }
      throw new Error(`Unexpected request: ${config.url}`);
    };

    renderMyBookings();

    await waitFor(() => {
      expect(screen.getByText('Starting Soon Event')).toBeInTheDocument();
    });

    // Case 1: Clock advances past startsAt before user clicks Cancel booking
    vi.setSystemTime(new Date('2026-12-15T10:05:01.000Z'));

    await user.click(screen.getByRole('button', { name: /cancel booking/i }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => {
      expect(
        screen.getByText(/already started|can no longer be cancelled/i),
      ).toBeInTheDocument();
    });
    expect(historyCalls).toBe(2);
    expect(cancelCalls).toBe(0);

    // Case 2: Reset clock before startsAt, refresh, open dialog, advance clock to exact start instant, attempt confirm
    vi.setSystemTime(new Date('2026-12-15T10:00:00.000Z'));
    await user.click(screen.getByRole('button', { name: /refresh/i }));
    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: /cancel booking/i }),
      ).toBeEnabled();
    });

    await user.click(screen.getByRole('button', { name: /cancel booking/i }));
    const dialog = await screen.findByRole('dialog');

    vi.setSystemTime(new Date(startsAtIso));

    await user.click(
      within(dialog).getByRole('button', { name: /cancel booking/i }),
    );

    expect(cancelCalls).toBe(0);
    expect(
      within(dialog).getByText(/already started|can no longer be cancelled/i),
    ).toBeInTheDocument();
  });
});
