import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { AxiosAdapter } from 'axios';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppLayout } from '@/components/layout/AppLayout';
import { AuthProvider } from '@/context/AuthContext';
import { setStoredToken } from '@/lib/auth-storage';
import { DiscoverEventsPage } from '@/pages/DiscoverEventsPage';
import { MyBookingsPage } from '@/pages/MyBookingsPage';
import { ProtectedRoute } from '@/routes/ProtectedRoute';
import { apiClient } from '@/services/api';
import type { User } from '@/types/auth';
import type { BookingHistoryItem } from '@/types/bookings';
import type { EventItem } from '@/types/events';

const REGULAR_USER: User = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Demo User',
  email: 'user@example.com',
  role: 'USER',
};

function makeEvent(overrides: Partial<EventItem> = {}): EventItem {
  return {
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    eventCode: 'EVT-001',
    name: 'Indie Music Festival',
    venue: 'Horizon Amphitheatre',
    category: 'Concert',
    startsAt: '2026-12-20T12:30:00.000Z',
    ticketPrice: '19.99',
    seatsAvailable: 5,
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
    deletedAt: null,
    ...overrides,
  };
}

function renderDiscoverPage(useRealMyBookings = false) {
  return render(
    <MemoryRouter initialEntries={['/']}>
      <AuthProvider>
        <Routes>
          <Route element={<ProtectedRoute />}>
            <Route element={<AppLayout />}>
              <Route path="/" element={<DiscoverEventsPage />} />
              <Route
                path="/my-bookings"
                element={
                  useRealMyBookings ? (
                    <MyBookingsPage />
                  ) : (
                    <h1>My Bookings</h1>
                  )
                }
              />
            </Route>
          </Route>
        </Routes>
      </AuthProvider>
    </MemoryRouter>,
  );
}

describe('Ticket Booking Dialog & Interactions (Phase 5B Cycle C)', () => {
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

  it('opens booking dialog with default quantity 1, resets quantity for different events, validates quantities, enforces exact minor-unit totals and max total limit', async () => {
    const user = userEvent.setup();
    setStoredToken('user-jwt');

    const events: EventItem[] = [
      makeEvent({
        id: 'evt-decimal',
        name: 'Decimal Precision Concert',
        ticketPrice: '19.99',
        seatsAvailable: 5,
      }),
      makeEvent({
        id: 'evt-free',
        name: 'Community Open Mic',
        ticketPrice: '0.00',
        seatsAvailable: 10,
      }),
      makeEvent({
        id: 'evt-max-limit',
        name: 'Ultra VIP Gala',
        ticketPrice: '99999999.99',
        seatsAvailable: 200_000_000,
      }),
    ];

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
      if (config.url === '/events') {
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: {
            success: true,
            message: 'OK',
            data: { events, total: events.length },
          },
        };
      }
      throw new Error(`Unexpected request: ${config.url}`);
    };

    renderDiscoverPage();

    await waitFor(() => {
      expect(screen.getByText('Decimal Precision Concert')).toBeInTheDocument();
    });

    const cards = screen.getAllByTestId('event-card');
    await user.click(
      within(cards[0]).getByRole('button', { name: /book tickets/i }),
    );

    const dialog = await screen.findByRole('dialog');
    const qtyInput = within(dialog).getByLabelText(/number of tickets/i);
    expect(qtyInput).toHaveValue('1');
    expect(within(dialog).getByText(/estimated total/i)).toBeInTheDocument();
    expect(
      within(dialog).getByTestId('booking-estimated-total'),
    ).toHaveTextContent('₹19.99');

    // Increment & decrement controls
    const decrementBtn = within(dialog).getByRole('button', {
      name: /decrease ticket quantity/i,
    });
    const incrementBtn = within(dialog).getByRole('button', {
      name: /increase ticket quantity/i,
    });
    expect(decrementBtn).toBeDisabled();

    await user.click(incrementBtn);
    await user.click(incrementBtn);
    expect(qtyInput).toHaveValue('3');
    // 19.99 * 3 = 59.97 (no float drift)
    expect(within(dialog).getByText('₹59.97')).toBeInTheDocument();

    // Reject empty, zero, negative, fractional, and > seatsAvailable
    const confirmBtn = within(dialog).getByRole('button', {
      name: /confirm booking/i,
    });

    await user.clear(qtyInput);
    expect(confirmBtn).toBeDisabled();

    await user.type(qtyInput, '0');
    expect(confirmBtn).toBeDisabled();

    await user.clear(qtyInput);
    await user.type(qtyInput, '-2');
    expect(confirmBtn).toBeDisabled();

    await user.clear(qtyInput);
    await user.type(qtyInput, '1.5');
    expect(qtyInput).toHaveValue('1.5');
    expect(confirmBtn).toBeDisabled();

    await user.clear(qtyInput);
    await user.type(qtyInput, '6');
    expect(confirmBtn).toBeDisabled();

    // Booking exactly all remaining seats (5) is permitted
    await user.clear(qtyInput);
    await user.type(qtyInput, '5');
    expect(confirmBtn).toBeEnabled();
    expect(incrementBtn).toBeDisabled();
    expect(within(dialog).getByText('₹99.95')).toBeInTheDocument();

    // Close and open Free event -> quantity must reset to 1
    await user.click(within(dialog).getByRole('button', { name: /cancel/i }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    await user.click(
      within(cards[1]).getByRole('button', { name: /book tickets/i }),
    );
    const freeDialog = await screen.findByRole('dialog');
    expect(within(freeDialog).getByLabelText(/number of tickets/i)).toHaveValue(
      '1',
    );
    expect(within(freeDialog).getByText('₹0.00')).toBeInTheDocument();
    await user.click(
      within(freeDialog).getByRole('button', { name: /cancel/i }),
    );

    // Max booking total Decimal(18, 2) validation
    await user.click(
      within(cards[2]).getByRole('button', { name: /book tickets/i }),
    );
    const maxDialog = await screen.findByRole('dialog');
    const maxQtyInput = within(maxDialog).getByLabelText(/number of tickets/i);
    await user.clear(maxQtyInput);
    await user.type(maxDialog ? maxQtyInput : maxQtyInput, '100000001');
    expect(
      within(maxDialog).getByRole('button', { name: /confirm booking/i }),
    ).toBeDisabled();
    expect(
      within(maxDialog).getByText(/maximum supported/i),
    ).toBeInTheDocument();
  });

  it('submits exact { tickets } payload, blocks rapid duplicate submissions, displays Youre booked confirmation with backend values, and supports Continue exploring without automatic redirect', async () => {
    const user = userEvent.setup();
    setStoredToken('user-jwt');

    const events: EventItem[] = [
      makeEvent({
        id: 'evt-book-1',
        name: 'Horizon Symphony',
        ticketPrice: '500.00',
        seatsAvailable: 10,
      }),
    ];

    let resolveBooking!: () => void;
    const bookingCalls: Array<{ url?: string; body: unknown }> = [];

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
      if (config.url === '/events') {
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: {
            success: true,
            message: 'OK',
            data: { events, total: events.length },
          },
        };
      }
      if (config.url === '/events/evt-book-1/book') {
        const parsedBody =
          typeof config.data === 'string'
            ? JSON.parse(config.data)
            : config.data;
        bookingCalls.push({ url: config.url, body: parsedBody });

        await new Promise<void>((resolve) => {
          resolveBooking = resolve;
        });

        // Backend returns updated authoritative price (e.g., 550.00 instead of preview 500.00)
        return {
          status: 201,
          statusText: 'Created',
          headers: {},
          config,
          data: {
            success: true,
            message: 'Booking confirmed successfully.',
            data: {
              booking: {
                id: 'booking-uuid-1',
                userId: REGULAR_USER.id,
                eventId: 'evt-book-1',
                tickets: 2,
                unitPrice: '550.00',
                totalPrice: '1100.00',
                status: 'CONFIRMED',
                bookedAt: '2026-12-15T10:01:00.000Z',
                cancelledAt: null,
              },
              seatsAvailable: 8,
            },
          },
        };
      }
      throw new Error(`Unexpected request: ${config.url}`);
    };

    renderDiscoverPage();

    await waitFor(() => {
      expect(screen.getByText('Horizon Symphony')).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /book tickets/i }));
    const dialog = await screen.findByRole('dialog');

    const qtyInput = within(dialog).getByLabelText(/number of tickets/i);
    await user.clear(qtyInput);
    await user.type(qtyInput, '2');

    const confirmBtn = within(dialog).getByRole('button', {
      name: /confirm booking/i,
    });

    // Trigger rapid duplicate clicks while pending
    await user.click(confirmBtn);
    await user.click(confirmBtn);

    expect(bookingCalls).toHaveLength(1);
    expect(bookingCalls[0].body).toEqual({ tickets: 2 });
    expect(qtyInput).toBeDisabled();

    await act(async () => {
      resolveBooking();
    });

    await waitFor(() => {
      expect(
        within(dialog).getByRole('heading', { name: /you're booked!/i }),
      ).toBeInTheDocument();
    });

    // Uses authoritative backend values (550.00 & 1100.00), not preview estimate (1000.00)
    expect(within(dialog).getByText('Horizon Symphony')).toBeInTheDocument();
    expect(within(dialog).getByText('₹550.00')).toBeInTheDocument();
    expect(within(dialog).getByText('₹1,100.00')).toBeInTheDocument();
    expect(within(dialog).getByText('CONFIRMED')).toBeInTheDocument();
    expect(within(dialog).getByText(/booking total/i)).toBeInTheDocument();

    // View My Bookings action is offered without automatic redirect or payment labels
    expect(
      within(dialog).getByRole('button', { name: /view my bookings/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: /discover events/i, hidden: true }),
    ).toBeInTheDocument();
    expect(
      within(dialog).queryByText(/amount paid|payment successful/i),
    ).not.toBeInTheDocument();

    // Continue exploring closes dialog and keeps user on Discover page
    await user.click(
      within(dialog).getByRole('button', { name: /continue exploring/i }),
    );
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(
      screen.getByRole('heading', { name: /discover events/i, hidden: true }),
    ).toBeInTheDocument();
  });

  it('prevents opening or submitting a booking when controlled clock reaches or passes event start time', async () => {
    const user = userEvent.setup();
    setStoredToken('user-jwt');

    const startsAtIso = '2026-12-15T10:05:00.000Z';
    const events: EventItem[] = [
      makeEvent({
        id: 'evt-expiring',
        name: 'Starting Soon Workshop',
        startsAt: startsAtIso,
        seatsAvailable: 12,
      }),
    ];

    let bookingCalls = 0;
    let eventsFetchCount = 0;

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
      if (config.url === '/events') {
        eventsFetchCount += 1;
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: {
            success: true,
            message: 'OK',
            data: { events, total: events.length },
          },
        };
      }
      if (config.url === '/events/evt-expiring/book') {
        bookingCalls += 1;
        throw new Error('Should not submit booking for started event');
      }
      throw new Error(`Unexpected request: ${config.url}`);
    };

    renderDiscoverPage();
    await waitFor(() => {
      expect(screen.getByText('Starting Soon Workshop')).toBeInTheDocument();
    });

    // Case 1: Advance controlled clock past startsAt BEFORE clicking Book tickets
    vi.setSystemTime(new Date('2026-12-15T10:05:01.000Z'));

    await user.click(screen.getByRole('button', { name: /book tickets/i }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => {
      expect(
        screen.getByText(/already started|no longer be booked/i),
      ).toBeInTheDocument();
    });
    expect(eventsFetchCount).toBe(2);

    // Case 2: Reset clock before startsAt, open dialog, then advance clock to exact start instant before confirming
    vi.setSystemTime(new Date('2026-12-15T10:00:00.000Z'));
    await user.click(screen.getByRole('button', { name: /refresh/i }));

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: /book tickets/i }),
      ).toBeEnabled();
    });

    await user.click(screen.getByRole('button', { name: /book tickets/i }));
    const dialog = await screen.findByRole('dialog');

    vi.setSystemTime(new Date(startsAtIso));

    await user.click(
      within(dialog).getByRole('button', { name: /confirm booking/i }),
    );

    expect(bookingCalls).toBe(0);
    expect(
      within(dialog).getByText(/already started|can no longer be booked/i),
    ).toBeInTheDocument();
  });

  it('navigates to /my-bookings when View My Bookings is clicked after confirmation and loads real history, and offers My Bookings recovery on ambiguous booking failures', async () => {
    const user = userEvent.setup();
    setStoredToken('user-jwt');

    const events: EventItem[] = [
      makeEvent({
        id: 'evt-nav-1',
        name: 'Symphony Under Stars',
        ticketPrice: '750.00',
        seatsAvailable: 10,
      }),
      makeEvent({
        id: 'evt-nav-2',
        name: 'Timeout Recovery Event',
        ticketPrice: '500.00',
        seatsAvailable: 5,
      }),
    ];

    const historyItem: BookingHistoryItem = {
      id: 'bk-nav-1',
      userId: REGULAR_USER.id,
      eventId: 'evt-nav-1',
      tickets: 2,
      unitPrice: '750.00',
      totalPrice: '1500.00',
      status: 'CONFIRMED',
      bookedAt: '2026-12-15T10:01:00.000Z',
      cancelledAt: null,
      canCancel: true,
      event: {
        id: 'evt-nav-1',
        eventCode: 'EVT-001',
        name: 'Symphony Under Stars',
        venue: 'Horizon Amphitheatre',
        category: 'Concert',
        startsAt: '2026-12-20T12:30:00.000Z',
        deletedAt: null,
      },
    };

    let historyCalls = 0;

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
      if (config.url === '/events') {
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: {
            success: true,
            message: 'OK',
            data: { events, total: events.length },
          },
        };
      }
      if (config.url === '/events/evt-nav-1/book') {
        return {
          status: 201,
          statusText: 'Created',
          headers: {},
          config,
          data: {
            success: true,
            message: 'Booking confirmed successfully.',
            data: {
              booking: {
                id: 'bk-nav-1',
                userId: REGULAR_USER.id,
                eventId: 'evt-nav-1',
                tickets: 2,
                unitPrice: '750.00',
                totalPrice: '1500.00',
                status: 'CONFIRMED',
                bookedAt: '2026-12-15T10:01:00.000Z',
                cancelledAt: null,
              },
              seatsAvailable: 8,
            },
          },
        };
      }
      if (config.url === '/events/evt-nav-2/book') {
        throw {
          isAxiosError: true,
          code: 'ECONNABORTED',
          message: 'timeout exceeded',
          config,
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
            data: { bookings: [historyItem], total: 1 },
          },
        };
      }
      throw new Error(`Unexpected request: ${config.url}`);
    };

    renderDiscoverPage(true);

    await waitFor(() => {
      expect(screen.getByText('Symphony Under Stars')).toBeInTheDocument();
    });

    // Book first event and explicitly navigate via View My Bookings
    const cards = screen.getAllByTestId('event-card');
    await user.click(
      within(cards[0]).getByRole('button', { name: /book tickets/i }),
    );
    let dialog = await screen.findByRole('dialog');
    await user.click(
      within(dialog).getByRole('button', { name: /confirm booking/i }),
    );

    await waitFor(() => {
      expect(
        within(dialog).getByRole('heading', { name: /you're booked!/i }),
      ).toBeInTheDocument();
    });

    // No automatic navigation before clicking View My Bookings
    expect(historyCalls).toBe(0);

    await user.click(
      within(dialog).getByRole('button', { name: /view my bookings/i }),
    );

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(
        screen.getByRole('heading', { name: /my bookings/i }),
      ).toBeInTheDocument();
    });
    await waitFor(() => {
      expect(screen.getByText('Symphony Under Stars')).toBeInTheDocument();
    });
    expect(historyCalls).toBe(1);

    // Return to Discover and trigger ambiguous booking outcome
    await user.click(screen.getByRole('link', { name: /^discover$/i }));
    await waitFor(() => {
      expect(screen.getByText('Timeout Recovery Event')).toBeInTheDocument();
    });

    await user.click(
      within(screen.getAllByTestId('event-card')[1]).getByRole('button', {
        name: /book tickets/i,
      }),
    );
    dialog = await screen.findByRole('dialog');
    await user.click(
      within(dialog).getByRole('button', { name: /confirm booking/i }),
    );

    await waitFor(() => {
      expect(
        within(dialog).getByText(/check my bookings before attempting another booking/i),
      ).toBeInTheDocument();
    });

    await user.click(
      within(dialog).getByRole('button', {
        name: /check my bookings|view my bookings/i,
      }),
    );

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(
        screen.getByRole('heading', { name: /my bookings/i }),
      ).toBeInTheDocument();
    });
    expect(historyCalls).toBe(2);
  });
});
