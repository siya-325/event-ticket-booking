import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  AxiosError,
  AxiosHeaders,
  type AxiosAdapter,
  type InternalAxiosRequestConfig,
} from 'axios';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppLayout } from '@/components/layout/AppLayout';
import { AuthProvider } from '@/context/AuthContext';
import { useAuth } from '@/hooks/useAuth';
import { setStoredToken } from '@/lib/auth-storage';
import { DiscoverEventsPage } from '@/pages/DiscoverEventsPage';
import { MyBookingsPage } from '@/pages/MyBookingsPage';
import { ProtectedRoute } from '@/routes/ProtectedRoute';
import { apiClient } from '@/services/api';
import type { User } from '@/types/auth';
import type { BookingHistoryItem } from '@/types/bookings';
import type { EventItem } from '@/types/events';

const USER_A: User = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'User A',
  email: 'usera@example.com',
  role: 'USER',
};

const USER_B: User = {
  id: '33333333-3333-4333-8333-333333333333',
  name: 'User B',
  email: 'userb@example.com',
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
    ticketPrice: '500.00',
    seatsAvailable: 10,
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
    deletedAt: null,
    ...overrides,
  };
}

function createApiError(
  status: number,
  code: string,
  message: string,
  config: InternalAxiosRequestConfig,
  details?: Array<{ field: string; message: string }>,
): AxiosError {
  return new AxiosError(
    message,
    AxiosError.ERR_BAD_REQUEST,
    config,
    {},
    {
      status,
      statusText: 'Error',
      headers: {},
      config,
      data: {
        success: false,
        error: {
          code,
          message,
          ...(details ? { details } : {}),
        },
      },
    },
  );
}

let triggerSessionSwitch: (() => Promise<void>) | null = null;

function SessionSwitchProbe() {
  const { login } = useAuth();
  triggerSessionSwitch = async () => {
    await login({ email: 'userb@example.com', password: 'Password@123' });
  };
  return null;
}

function renderDiscoverApp(withSessionProbe = false) {
  return render(
    <MemoryRouter initialEntries={['/']}>
      <AuthProvider>
        <Routes>
          <Route element={<ProtectedRoute />}>
            <Route element={<AppLayout />}>
              <Route
                path="/"
                element={
                  <>
                    {withSessionProbe ? <SessionSwitchProbe /> : null}
                    <DiscoverEventsPage />
                  </>
                }
              />
            </Route>
          </Route>
          <Route path="/login" element={<h1>Sign In Page</h1>} />
        </Routes>
      </AuthProvider>
    </MemoryRouter>,
  );
}

describe('Booking Conflicts & Inventory Refresh (Phase 5B Cycle D)', () => {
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

  it('handles 409 INSUFFICIENT_SEATS by refreshing availability (including unfiltered fallback), preserving user quantity without silent reduction, and disabling confirmation until adjusted', async () => {
    const user = userEvent.setup();
    setStoredToken('user-a-jwt');

    const initialEvent = makeEvent({
      id: 'evt-conflict',
      name: 'Acoustic Night',
      seatsAvailable: 5,
    });
    const reducedEvent = makeEvent({
      id: 'evt-conflict',
      name: 'Acoustic Night',
      seatsAvailable: 2,
    });

    let searchCount = 0;
    let listCount = 0;
    const bookingRequests: number[] = [];

    apiClient.defaults.adapter = async (config) => {
      if (config.url === '/auth/me') {
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: { success: true, message: 'OK', data: { user: USER_A } },
        };
      }

      if (config.url === '/events') {
        listCount += 1;
        // First load returns 5 seats; fallback unfiltered refresh returns 2 seats
        const evt = listCount === 1 ? initialEvent : reducedEvent;
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: {
            success: true,
            message: 'OK',
            data: { events: [evt], total: 1 },
          },
        };
      }

      if (config.url === '/events/search') {
        searchCount += 1;
        // First search returns event; post-conflict search omits it so fallback /events is needed
        const events = searchCount === 1 ? [initialEvent] : [];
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

      if (config.url === '/events/evt-conflict/book') {
        const body =
          typeof config.data === 'string'
            ? JSON.parse(config.data)
            : config.data;
        bookingRequests.push(body.tickets);

        if (body.tickets === 4) {
          // Exact backend INSUFFICIENT_SEATS envelope (no numeric seatsAvailable property)
          throw createApiError(
            409,
            'INSUFFICIENT_SEATS',
            'Only 2 seat(s) available for this event.',
            config,
            [
              {
                field: 'tickets',
                message: 'Requested 4 ticket(s), but only 2 seat(s) available.',
              },
            ],
          );
        }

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
                id: 'bk-1',
                userId: USER_A.id,
                eventId: 'evt-conflict',
                tickets: 2,
                unitPrice: '500.00',
                totalPrice: '1000.00',
                status: 'CONFIRMED',
                bookedAt: '2026-12-15T10:02:00.000Z',
                cancelledAt: null,
              },
              seatsAvailable: 0,
            },
          },
        };
      }

      throw new Error(`Unexpected request: ${config.url}`);
    };

    renderDiscoverApp();
    await waitFor(() => {
      expect(screen.getByText('Acoustic Night')).toBeInTheDocument();
    });

    // Apply name search before booking
    const searchInput = screen.getByRole('searchbox', {
      name: /search events by name/i,
    });
    await user.type(searchInput, 'Acoustic');
    await waitFor(() => expect(searchCount).toBe(1), { timeout: 1500 });

    await user.click(screen.getByRole('button', { name: /book tickets/i }));
    const dialog = await screen.findByRole('dialog');

    const qtyInput = within(dialog).getByLabelText(/number of tickets/i);
    await user.clear(qtyInput);
    await user.type(qtyInput, '4');

    await user.click(
      within(dialog).getByRole('button', { name: /confirm booking/i }),
    );

    // Dialog remains open, refreshed availability shows 2 seats left, user's quantity (4) is NOT silently changed
    await waitFor(() => {
      expect(within(dialog).getByText(/2 seats left/i)).toBeInTheDocument();
    });
    expect(qtyInput).toHaveValue('4');
    expect(
      within(dialog).getByText(/only 2 seats are currently available/i),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole('button', { name: /confirm booking/i }),
    ).toBeDisabled();
    expect(bookingRequests).toEqual([4]);

    // User explicitly adjusts quantity to 2 and confirms
    await user.clear(qtyInput);
    await user.type(qtyInput, '2');
    const confirmBtn = within(dialog).getByRole('button', {
      name: /confirm booking/i,
    });
    expect(confirmBtn).toBeEnabled();

    await user.click(confirmBtn);
    await waitFor(() => {
      expect(
        within(dialog).getByRole('heading', { name: /you're booked!/i }),
      ).toBeInTheDocument();
    });
    expect(bookingRequests).toEqual([4, 2]);
  });

  it('disables confirmation when refreshed event after INSUFFICIENT_SEATS is sold out or when availability refresh fails', async () => {
    const user = userEvent.setup();
    setStoredToken('user-a-jwt');

    const initialEvent = makeEvent({
      id: 'evt-soldout-race',
      name: 'Sold Out Race',
      seatsAvailable: 3,
    });

    let listCall = 0;
    let failRefresh = false;

    apiClient.defaults.adapter = async (config) => {
      if (config.url === '/auth/me') {
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: { success: true, message: 'OK', data: { user: USER_A } },
        };
      }
      if (config.url === '/events') {
        listCall += 1;
        if (listCall > 1 && failRefresh) {
          throw new AxiosError('Network Error', AxiosError.ERR_NETWORK, config);
        }
        const evt =
          listCall === 1
            ? initialEvent
            : { ...initialEvent, seatsAvailable: 0 };
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: {
            success: true,
            message: 'OK',
            data: { events: [evt], total: 1 },
          },
        };
      }
      if (config.url === '/events/evt-soldout-race/book') {
        throw createApiError(
          409,
          'INSUFFICIENT_SEATS',
          'Insufficient seats available for this event.',
          config,
        );
      }
      throw new Error(`Unexpected request: ${config.url}`);
    };

    renderDiscoverApp();
    await waitFor(() => {
      expect(screen.getByText('Sold Out Race')).toBeInTheDocument();
    });

    // First test refresh failure after INSUFFICIENT_SEATS
    failRefresh = true;
    await user.click(screen.getByRole('button', { name: /book tickets/i }));
    const dialog = await screen.findByRole('dialog');

    await user.click(
      within(dialog).getByRole('button', { name: /confirm booking/i }),
    );

    await waitFor(() => {
      expect(
        within(dialog).getByText(/current availability could not be verified/i),
      ).toBeInTheDocument();
    });
    expect(
      within(dialog).getByRole('button', { name: /confirm booking/i }),
    ).toBeDisabled();

    // Now allow retry refresh to succeed with 0 seats (sold out)
    failRefresh = false;
    await user.click(
      within(dialog).getByRole('button', { name: /retry refresh/i }),
    );

    await waitFor(() => {
      expect(
        within(dialog).getByText(/this event is sold out/i),
      ).toBeInTheDocument();
    });
    expect(
      within(dialog).getByRole('button', { name: /confirm booking/i }),
    ).toBeDisabled();
  });

  it('handles backend EVENT_ALREADY_STARTED, EVENT_NOT_FOUND, and BOOKING_TOTAL_LIMIT_EXCEEDED errors properly', async () => {
    const user = userEvent.setup();
    setStoredToken('user-a-jwt');

    const evtStarted = makeEvent({
      id: 'evt-started',
      name: 'Race Start Event',
    });
    const evtDeleted = makeEvent({ id: 'evt-deleted', name: 'Deleted Event' });
    const evtLimit = makeEvent({
      id: 'evt-limit',
      name: 'Limit Event',
      seatsAvailable: 100,
    });

    let activeEvents = [evtStarted, evtDeleted, evtLimit];
    let bookingAttemptForLimit = 0;

    apiClient.defaults.adapter = async (config) => {
      if (config.url === '/auth/me') {
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: { success: true, message: 'OK', data: { user: USER_A } },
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
            data: { events: activeEvents, total: activeEvents.length },
          },
        };
      }
      if (config.url === '/events/evt-started/book') {
        activeEvents = activeEvents.filter((e) => e.id !== 'evt-started');
        throw createApiError(
          409,
          'EVENT_ALREADY_STARTED',
          'Cannot book tickets for an event that has already started.',
          config,
        );
      }
      if (config.url === '/events/evt-deleted/book') {
        activeEvents = activeEvents.filter((e) => e.id !== 'evt-deleted');
        throw createApiError(
          404,
          'EVENT_NOT_FOUND',
          'Event not found.',
          config,
        );
      }
      if (config.url === '/events/evt-limit/book') {
        bookingAttemptForLimit += 1;
        if (bookingAttemptForLimit === 1) {
          throw createApiError(
            400,
            'BOOKING_TOTAL_LIMIT_EXCEEDED',
            'Total booking amount exceeds the maximum supported monetary limit.',
            config,
          );
        }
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
                id: 'bk-limit',
                userId: USER_A.id,
                eventId: 'evt-limit',
                tickets: 1,
                unitPrice: '500.00',
                totalPrice: '500.00',
                status: 'CONFIRMED',
                bookedAt: '2026-12-15T10:02:00.000Z',
                cancelledAt: null,
              },
              seatsAvailable: 99,
            },
          },
        };
      }
      throw new Error(`Unexpected request: ${config.url}`);
    };

    renderDiscoverApp();
    await waitFor(() => {
      expect(screen.getByText('Race Start Event')).toBeInTheDocument();
    });

    // 1. EVENT_ALREADY_STARTED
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
        within(dialog).getByText(/has started and can no longer be booked/i),
      ).toBeInTheDocument();
    });
    expect(
      within(dialog).getByRole('button', { name: /confirm booking/i }),
    ).toBeDisabled();
    await user.click(within(dialog).getByRole('button', { name: /cancel/i }));
    await waitFor(() => {
      expect(screen.queryByText('Race Start Event')).not.toBeInTheDocument();
    });

    // 2. EVENT_NOT_FOUND (soft-deleted while open)
    await user.click(
      within(screen.getAllByTestId('event-card')[0]).getByRole('button', {
        name: /book tickets/i,
      }),
    );
    dialog = await screen.findByRole('dialog');
    await user.click(
      within(dialog).getByRole('button', { name: /confirm booking/i }),
    );
    await waitFor(() => {
      expect(
        within(dialog).getByText(/no longer available/i),
      ).toBeInTheDocument();
    });
    expect(
      within(dialog).getByRole('button', { name: /confirm booking/i }),
    ).toBeDisabled();
    await user.click(within(dialog).getByRole('button', { name: /cancel/i }));
    await waitFor(() => {
      expect(screen.queryByText('Deleted Event')).not.toBeInTheDocument();
    });

    // 3. BOOKING_TOTAL_LIMIT_EXCEEDED allows reducing quantity and retrying
    await user.click(
      within(screen.getAllByTestId('event-card')[0]).getByRole('button', {
        name: /book tickets/i,
      }),
    );
    dialog = await screen.findByRole('dialog');
    const qtyInput = within(dialog).getByLabelText(/number of tickets/i);
    await user.clear(qtyInput);
    await user.type(qtyInput, '10');
    await user.click(
      within(dialog).getByRole('button', { name: /confirm booking/i }),
    );
    await waitFor(() => {
      expect(
        within(dialog).getByText(
          /exceeds the maximum supported monetary limit/i,
        ),
      ).toBeInTheDocument();
    });
    await user.clear(qtyInput);
    await user.type(qtyInput, '1');
    await user.click(
      within(dialog).getByRole('button', { name: /confirm booking/i }),
    );
    await waitFor(() => {
      expect(
        within(dialog).getByRole('heading', { name: /you're booked!/i }),
      ).toBeInTheDocument();
    });
  });

  it('handles ambiguous network failures without automatic retry and prevents repeated submission', async () => {
    const user = userEvent.setup();
    setStoredToken('user-a-jwt');

    const evt = makeEvent({ id: 'evt-net', name: 'Network Test Event' });
    let bookCalls = 0;

    apiClient.defaults.adapter = async (config) => {
      if (config.url === '/auth/me') {
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: { success: true, message: 'OK', data: { user: USER_A } },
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
            data: { events: [evt], total: 1 },
          },
        };
      }
      if (config.url === '/events/evt-net/book') {
        bookCalls += 1;
        throw new AxiosError(
          'timeout of 10000ms exceeded',
          'ECONNABORTED',
          config,
        );
      }
      throw new Error(`Unexpected request: ${config.url}`);
    };

    renderDiscoverApp();
    await waitFor(() => {
      expect(screen.getByText('Network Test Event')).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /book tickets/i }));
    const dialog = await screen.findByRole('dialog');
    await user.click(
      within(dialog).getByRole('button', { name: /confirm booking/i }),
    );

    await waitFor(() => {
      expect(
        within(dialog).getByText(
          /couldn't confirm the outcome of your booking/i,
        ),
      ).toBeInTheDocument();
    });
    expect(bookCalls).toBe(1);
    expect(
      within(dialog).getByRole('button', { name: /confirm booking/i }),
    ).toBeDisabled();
  });

  it('performs no optimistic seat deduction, preserves confirmed booking if revalidation fails, preserves active filters, and blocks stale refreshes from overwriting confirmed inventory', async () => {
    const user = userEvent.setup();
    setStoredToken('user-a-jwt');

    const evt = makeEvent({
      id: 'evt-inv',
      name: 'Jazz Fusion Live',
      seatsAvailable: 10,
    });

    let resolveBooking!: () => void;
    let resolveStaleSearch!: () => void;
    let searchCount = 0;
    let shouldFailRevalidation = false;

    apiClient.defaults.adapter = async (config) => {
      if (config.url === '/auth/me') {
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: { success: true, message: 'OK', data: { user: USER_A } },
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
            data: { events: [evt], total: 1 },
          },
        };
      }
      if (config.url === '/events/search') {
        searchCount += 1;
        const callNum = searchCount;

        if (callNum === 1) {
          // Initial search returns 10 seats
          return {
            status: 200,
            statusText: 'OK',
            headers: {},
            config,
            data: {
              success: true,
              message: 'OK',
              data: { events: [evt], total: 1 },
            },
          };
        }

        if (callNum === 2) {
          // Slow/stale search started before booking finishes
          await new Promise<void>((resolve) => {
            resolveStaleSearch = resolve;
          });
          return {
            status: 200,
            statusText: 'OK',
            headers: {},
            config,
            data: {
              success: true,
              message: 'OK',
              data: { events: [{ ...evt, seatsAvailable: 10 }], total: 1 },
            },
          };
        }

        if (shouldFailRevalidation) {
          throw new AxiosError('Network Error', AxiosError.ERR_NETWORK, config);
        }

        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: {
            success: true,
            message: 'OK',
            data: { events: [{ ...evt, seatsAvailable: 7 }], total: 1 },
          },
        };
      }
      if (config.url === '/events/evt-inv/book') {
        await new Promise<void>((resolve) => {
          resolveBooking = resolve;
        });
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
                id: 'bk-inv',
                userId: USER_A.id,
                eventId: 'evt-inv',
                tickets: 3,
                unitPrice: '500.00',
                totalPrice: '1500.00',
                status: 'CONFIRMED',
                bookedAt: '2026-12-15T10:02:00.000Z',
                cancelledAt: null,
              },
              seatsAvailable: 7,
            },
          },
        };
      }
      throw new Error(`Unexpected request: ${config.url}`);
    };

    renderDiscoverApp();
    await waitFor(() => {
      expect(screen.getByText('Jazz Fusion Live')).toBeInTheDocument();
    });

    const searchInput = screen.getByRole('searchbox', {
      name: /search events by name/i,
    });
    await user.type(searchInput, 'Jazz');
    await waitFor(() => expect(searchCount).toBe(1), { timeout: 1500 });

    // Start a second slow search while opening booking dialog
    await user.clear(searchInput);
    await user.type(searchInput, 'Jazz Fusion');
    await waitFor(() => expect(searchCount).toBe(2), { timeout: 1500 });

    await user.click(screen.getByRole('button', { name: /book tickets/i }));
    const dialog = await screen.findByRole('dialog');
    const qtyInput = within(dialog).getByLabelText(/number of tickets/i);
    await user.clear(qtyInput);
    await user.type(qtyInput, '3');

    shouldFailRevalidation = true;
    await user.click(
      within(dialog).getByRole('button', { name: /confirm booking/i }),
    );

    // No optimistic deduction while booking is pending
    expect(
      within(screen.getByTestId('event-card')).getByText('10 seats left'),
    ).toBeInTheDocument();

    await act(async () => {
      resolveBooking();
    });

    // Confirmed booking succeeds even though revalidation failed
    await waitFor(() => {
      expect(
        within(dialog).getByRole('heading', { name: /you're booked!/i }),
      ).toBeInTheDocument();
    });
    expect(
      within(dialog).getByText(
        /updated event availability could not be retrieved/i,
      ),
    ).toBeInTheDocument();

    // Confirmed card seat count updated to 7 from backend response
    expect(screen.getByText('7 seats left')).toBeInTheDocument();

    // Resolve stale search that returned 10 seats — must NOT overwrite confirmed 7 seats left
    await act(async () => {
      resolveStaleSearch();
    });
    expect(screen.getByText('7 seats left')).toBeInTheDocument();
    expect(screen.queryByText('10 seats left')).not.toBeInTheDocument();

    // Continue exploring preserves active search filter
    await user.click(
      within(dialog).getByRole('button', { name: /continue exploring/i }),
    );
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(searchInput).toHaveValue('Jazz Fusion');
  });

  it('prevents stale booking responses from a previous authenticated session from updating a newer session', async () => {
    const user = userEvent.setup();
    setStoredToken('user-a-jwt');

    const userAEvent = makeEvent({
      id: 'evt-session',
      name: 'User A Session Event',
      seatsAvailable: 10,
    });
    const userBEvent = makeEvent({
      id: 'evt-session',
      name: 'User B Refreshed Event',
      seatsAvailable: 9,
    });

    let resolveUserABooking!: () => void;
    let activeEventsList = [userAEvent];

    apiClient.defaults.adapter = async (config) => {
      const authHeader =
        config.headers instanceof AxiosHeaders
          ? config.headers.get('Authorization')
          : (config.headers as Record<string, unknown> | undefined)
              ?.Authorization;

      if (config.url === '/auth/me') {
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: { success: true, message: 'OK', data: { user: USER_A } },
        };
      }
      if (config.url === '/auth/login') {
        activeEventsList = [userBEvent];
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: {
            success: true,
            message: 'OK',
            data: { user: USER_B, token: 'user-b-jwt' },
          },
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
            data: { events: activeEventsList, total: activeEventsList.length },
          },
        };
      }
      if (config.url === '/events/evt-session/book') {
        expect(authHeader).toBe('Bearer user-a-jwt');
        await new Promise<void>((resolve) => {
          resolveUserABooking = resolve;
        });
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
                id: 'bk-stale-session',
                userId: USER_A.id,
                eventId: 'evt-session',
                tickets: 2,
                unitPrice: '500.00',
                totalPrice: '1000.00',
                status: 'CONFIRMED',
                bookedAt: '2026-12-15T10:02:00.000Z',
                cancelledAt: null,
              },
              seatsAvailable: 8,
            },
          },
        };
      }
      throw new Error(`Unexpected request: ${config.url}`);
    };

    renderDiscoverApp(true);
    await waitFor(() => {
      expect(screen.getByText('User A Session Event')).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /book tickets/i }));
    const dialog = await screen.findByRole('dialog');
    await user.click(
      within(dialog).getByRole('button', { name: /confirm booking/i }),
    );

    // While User A's booking is pending, switch session to User B
    await act(async () => {
      await triggerSessionSwitch?.();
    });
    await waitFor(() => {
      expect(screen.getByText('User B Refreshed Event')).toBeInTheDocument();
    });
    expect(screen.getByText('9 seats left')).toBeInTheDocument();

    // Resolve User A's old booking response — must NOT mutate User B's seat count (9) or open confirmation
    await act(async () => {
      resolveUserABooking();
    });

    expect(screen.getByText('9 seats left')).toBeInTheDocument();
    expect(screen.queryByText('8 seats left')).not.toBeInTheDocument();
    expect(screen.queryByText(/you're booked!/i)).not.toBeInTheDocument();
  });
});

function makeHistoryBooking(
  overrides: Partial<BookingHistoryItem> = {},
): BookingHistoryItem {
  return {
    id: 'bk-hist-1',
    userId: USER_A.id,
    eventId: 'evt-hist-1',
    tickets: 2,
    unitPrice: '500.00',
    totalPrice: '1000.00',
    status: 'CONFIRMED',
    bookedAt: '2026-12-12T10:00:00.000Z',
    cancelledAt: null,
    canCancel: true,
    event: {
      id: 'evt-hist-1',
      eventCode: 'EVT-H1',
      name: 'Conflict Test Concert',
      venue: 'Main Arena',
      category: 'Concert',
      startsAt: '2026-12-20T12:30:00.000Z',
      deletedAt: null,
    },
    ...overrides,
  };
}

let triggerMyBookingsLogout: (() => void) | null = null;
let triggerMyBookingsSwitch: (() => Promise<void>) | null = null;

function BookingsSessionProbe() {
  const { logout, login } = useAuth();
  triggerMyBookingsLogout = logout;
  triggerMyBookingsSwitch = async () => {
    await login({ email: 'userb@example.com', password: 'Password@123' });
  };
  return null;
}

function renderMyBookingsApp(withSessionProbe = false) {
  return render(
    <MemoryRouter initialEntries={['/my-bookings']}>
      <AuthProvider>
        <Routes>
          <Route element={<ProtectedRoute />}>
            <Route element={<AppLayout />}>
              <Route path="/" element={<DiscoverEventsPage />} />
              <Route
                path="/my-bookings"
                element={
                  <>
                    {withSessionProbe ? <BookingsSessionProbe /> : null}
                    <MyBookingsPage />
                  </>
                }
              />
            </Route>
          </Route>
          <Route path="/login" element={<h1>Sign In Page</h1>} />
        </Routes>
      </AuthProvider>
    </MemoryRouter>,
  );
}

describe('Booking Cancellation Conflicts, Ambiguous Recovery & Session Isolation (Phase 5C Cycle C)', () => {
  let originalAdapter: AxiosAdapter | undefined;

  beforeEach(() => {
    window.sessionStorage.clear();
    originalAdapter = apiClient.defaults.adapter as AxiosAdapter | undefined;
    triggerMyBookingsLogout = null;
    triggerMyBookingsSwitch = null;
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

  it('handles BOOKING_ALREADY_CANCELLED, EVENT_ALREADY_STARTED, EVENT_UNAVAILABLE, BOOKING_NOT_FOUND, FORBIDDEN, and SEAT_CAPACITY_LIMIT_EXCEEDED responses', async () => {
    const user = userEvent.setup();
    setStoredToken('user-a-jwt');

    const bkAlready = makeHistoryBooking({
      id: 'bk-already',
      event: {
        id: 'e1',
        eventCode: 'E1',
        name: 'Already Cancelled Event',
        venue: 'V1',
        category: 'Concert',
        startsAt: '2026-12-20T12:00:00.000Z',
        deletedAt: null,
      },
    });
    const bkStarted = makeHistoryBooking({
      id: 'bk-started',
      event: {
        id: 'e2',
        eventCode: 'E2',
        name: 'Started Race Event',
        venue: 'V2',
        category: 'Concert',
        startsAt: '2026-12-20T12:00:00.000Z',
        deletedAt: null,
      },
    });
    const bkUnavailable = makeHistoryBooking({
      id: 'bk-unavailable',
      event: {
        id: 'e3',
        eventCode: 'E3',
        name: 'Soft Deleted Event',
        venue: 'V3',
        category: 'Concert',
        startsAt: '2026-12-20T12:00:00.000Z',
        deletedAt: null,
      },
    });
    const bkNotFound = makeHistoryBooking({
      id: 'bk-not-found',
      event: {
        id: 'e4',
        eventCode: 'E4',
        name: 'Missing Booking Event',
        venue: 'V4',
        category: 'Concert',
        startsAt: '2026-12-20T12:00:00.000Z',
        deletedAt: null,
      },
    });
    const bkForbidden = makeHistoryBooking({
      id: 'bk-forbidden',
      event: {
        id: 'e5',
        eventCode: 'E5',
        name: 'Forbidden Booking Event',
        venue: 'V5',
        category: 'Concert',
        startsAt: '2026-12-20T12:00:00.000Z',
        deletedAt: null,
      },
    });
    const bkCapacity = makeHistoryBooking({
      id: 'bk-capacity',
      event: {
        id: 'e6',
        eventCode: 'E6',
        name: 'Capacity Limit Event',
        venue: 'V6',
        category: 'Concert',
        startsAt: '2026-12-20T12:00:00.000Z',
        deletedAt: null,
      },
    });

    let currentBookings = [
      bkAlready,
      bkStarted,
      bkUnavailable,
      bkNotFound,
      bkForbidden,
      bkCapacity,
    ];

    apiClient.defaults.adapter = async (config) => {
      if (config.url === '/auth/me') {
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: { success: true, message: 'OK', data: { user: USER_A } },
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
      if (config.url === '/bookings/bk-already/cancel') {
        currentBookings = currentBookings.map((b) =>
          b.id === 'bk-already'
            ? {
                ...b,
                status: 'CANCELLED',
                cancelledAt: '2026-12-15T09:50:00.000Z',
                canCancel: false,
              }
            : b,
        );
        throw createApiError(
          409,
          'BOOKING_ALREADY_CANCELLED',
          'This booking has already been cancelled.',
          config,
        );
      }
      if (config.url === '/bookings/bk-started/cancel') {
        currentBookings = currentBookings.map((b) =>
          b.id === 'bk-started' ? { ...b, canCancel: false } : b,
        );
        throw createApiError(
          409,
          'EVENT_ALREADY_STARTED',
          'Cannot cancel booking for an event that has already started.',
          config,
        );
      }
      if (config.url === '/bookings/bk-unavailable/cancel') {
        currentBookings = currentBookings.map((b) =>
          b.id === 'bk-unavailable'
            ? {
                ...b,
                canCancel: false,
                event: { ...b.event, deletedAt: '2026-12-15T09:55:00.000Z' },
              }
            : b,
        );
        throw createApiError(
          409,
          'EVENT_UNAVAILABLE',
          'Cannot cancel booking because the associated event is unavailable.',
          config,
        );
      }
      if (config.url === '/bookings/bk-not-found/cancel') {
        currentBookings = currentBookings.filter(
          (b) => b.id !== 'bk-not-found',
        );
        throw createApiError(
          404,
          'BOOKING_NOT_FOUND',
          'Booking not found.',
          config,
        );
      }
      if (config.url === '/bookings/bk-forbidden/cancel') {
        throw createApiError(
          403,
          'FORBIDDEN',
          'You do not have permission to cancel this booking.',
          config,
        );
      }
      if (config.url === '/bookings/bk-capacity/cancel') {
        throw createApiError(
          409,
          'SEAT_CAPACITY_LIMIT_EXCEEDED',
          'Restoring seats would exceed the maximum supported event seat capacity.',
          config,
        );
      }
      throw new Error(`Unexpected request: ${config.url}`);
    };

    renderMyBookingsApp();
    await waitFor(() => {
      expect(screen.getByText('Already Cancelled Event')).toBeInTheDocument();
    });

    // 1. BOOKING_ALREADY_CANCELLED
    let cards = screen.getAllByTestId('booking-card');
    await user.click(
      within(cards[0]).getByRole('button', { name: /cancel booking/i }),
    );
    let dialog = await screen.findByRole('dialog');
    await user.click(
      within(dialog).getByRole('button', { name: /cancel booking/i }),
    );
    await waitFor(() => {
      expect(
        within(dialog).getByText(/already been cancelled/i),
      ).toBeInTheDocument();
    });
    expect(
      within(dialog).getByRole('button', { name: /cancel booking/i }),
    ).toBeDisabled();
    await user.click(within(dialog).getByRole('button', { name: /close/i }));

    // 2. EVENT_ALREADY_STARTED
    cards = screen.getAllByTestId('booking-card');
    await user.click(
      within(cards[1]).getByRole('button', { name: /cancel booking/i }),
    );
    dialog = await screen.findByRole('dialog');
    await user.click(
      within(dialog).getByRole('button', { name: /cancel booking/i }),
    );
    await waitFor(() => {
      expect(
        within(dialog).getByText(
          /already started and can no longer be cancelled/i,
        ),
      ).toBeInTheDocument();
    });
    expect(
      within(dialog).getByRole('button', { name: /cancel booking/i }),
    ).toBeDisabled();
    await user.click(within(dialog).getByRole('button', { name: /close/i }));

    // 3. EVENT_UNAVAILABLE preserves historical record
    cards = screen.getAllByTestId('booking-card');
    await user.click(
      within(cards[2]).getByRole('button', { name: /cancel booking/i }),
    );
    dialog = await screen.findByRole('dialog');
    await user.click(
      within(dialog).getByRole('button', { name: /cancel booking/i }),
    );
    await waitFor(() => {
      expect(
        within(dialog).getByText(/no longer available/i),
      ).toBeInTheDocument();
    });
    await user.click(within(dialog).getByRole('button', { name: /close/i }));
    expect(screen.getByText('Soft Deleted Event')).toBeInTheDocument();

    // 4. BOOKING_NOT_FOUND
    cards = screen.getAllByTestId('booking-card');
    await user.click(
      within(cards[3]).getByRole('button', { name: /cancel booking/i }),
    );
    dialog = await screen.findByRole('dialog');
    await user.click(
      within(dialog).getByRole('button', { name: /cancel booking/i }),
    );
    await waitFor(() => {
      expect(
        within(dialog).getByText(/could not be found/i),
      ).toBeInTheDocument();
    });
    await user.click(within(dialog).getByRole('button', { name: /close/i }));
    await waitFor(() => {
      expect(
        screen.queryByText('Missing Booking Event'),
      ).not.toBeInTheDocument();
    });

    // 5. FORBIDDEN
    cards = screen.getAllByTestId('booking-card');
    await user.click(
      within(cards[3]).getByRole('button', { name: /cancel booking/i }),
    );
    dialog = await screen.findByRole('dialog');
    await user.click(
      within(dialog).getByRole('button', { name: /cancel booking/i }),
    );
    await waitFor(() => {
      expect(
        within(dialog).getByText(/do not have permission/i),
      ).toBeInTheDocument();
    });
    await user.click(within(dialog).getByRole('button', { name: /close/i }));

    // 6. SEAT_CAPACITY_LIMIT_EXCEEDED leaves booking CONFIRMED
    cards = screen.getAllByTestId('booking-card');
    await user.click(
      within(cards[4]).getByRole('button', { name: /cancel booking/i }),
    );
    dialog = await screen.findByRole('dialog');
    await user.click(
      within(dialog).getByRole('button', { name: /cancel booking/i }),
    );
    await waitFor(() => {
      expect(
        within(dialog).getByText(/maximum supported event seat capacity/i),
      ).toBeInTheDocument();
    });
    await user.click(
      within(dialog).getByRole('button', { name: /keep booking/i }),
    );
    expect(
      within(screen.getAllByTestId('booking-card')[4]).getByText('Confirmed'),
    ).toBeInTheDocument();
  });

  it('handles ambiguous cancellation timeouts without automatic retry across CANCELLED, CONFIRMED, and failed-refresh outcomes', async () => {
    const user = userEvent.setup();
    setStoredToken('user-a-jwt');

    let bookingState = makeHistoryBooking({
      id: 'bk-ambig',
      status: 'CONFIRMED',
      canCancel: true,
      event: {
        id: 'evt-ambig',
        eventCode: 'E-AMB',
        name: 'Ambiguous Network Event',
        venue: 'Main Arena',
        category: 'Concert',
        startsAt: '2026-12-20T12:00:00.000Z',
        deletedAt: null,
      },
    });

    let cancelCalls = 0;
    let historyMode: 'initial' | 'fail' | 'confirmed' | 'cancelled' = 'initial';

    apiClient.defaults.adapter = async (config) => {
      if (config.url === '/auth/me') {
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: { success: true, message: 'OK', data: { user: USER_A } },
        };
      }
      if (config.url === '/bookings/me') {
        if (historyMode === 'fail') {
          throw new AxiosError('Network Error', AxiosError.ERR_NETWORK, config);
        }
        if (historyMode === 'cancelled') {
          bookingState = {
            ...bookingState,
            status: 'CANCELLED',
            cancelledAt: '2026-12-15T10:02:00.000Z',
            canCancel: false,
          };
        }
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: {
            success: true,
            message: 'OK',
            data: { bookings: [bookingState], total: 1 },
          },
        };
      }
      if (config.url === '/bookings/bk-ambig/cancel') {
        cancelCalls += 1;
        throw new AxiosError(
          'timeout of 10000ms exceeded',
          'ECONNABORTED',
          config,
        );
      }
      throw new Error(`Unexpected request: ${config.url}`);
    };

    renderMyBookingsApp();
    await waitFor(() => {
      expect(screen.getByText('Ambiguous Network Event')).toBeInTheDocument();
    });

    // Case 1: Timeout + failed history refresh -> uncertainty message + Refresh booking status + Cancel disabled
    historyMode = 'fail';
    await user.click(screen.getByRole('button', { name: /cancel booking/i }));
    const dialog = await screen.findByRole('dialog');
    await user.click(
      within(dialog).getByRole('button', { name: /cancel booking/i }),
    );

    await waitFor(() => {
      expect(
        within(dialog).getByText(
          /couldn't confirm the outcome of your cancellation/i,
        ),
      ).toBeInTheDocument();
    });
    expect(cancelCalls).toBe(1);
    expect(
      within(dialog).getByRole('button', { name: /cancel booking/i }),
    ).toBeDisabled();

    // Case 2: Manual refresh shows booking is still CONFIRMED -> permits deliberate retry
    historyMode = 'confirmed';
    await user.click(
      within(dialog).getByRole('button', { name: /refresh booking status/i }),
    );
    await waitFor(() => {
      expect(
        within(dialog).getByText(/cancellation has not been confirmed/i),
      ).toBeInTheDocument();
    });
    expect(
      within(dialog).getByRole('button', { name: /cancel booking/i }),
    ).toBeEnabled();

    // Case 3: Deliberate retry times out again, then history shows CANCELLED -> disabled & updated
    historyMode = 'cancelled';
    await user.click(
      within(dialog).getByRole('button', { name: /cancel booking/i }),
    );
    await waitFor(() => {
      expect(
        within(dialog).getByText(/this booking is now cancelled/i),
      ).toBeInTheDocument();
    });
    expect(cancelCalls).toBe(2);
    expect(
      within(dialog).getByRole('button', { name: /cancel booking/i }),
    ).toBeDisabled();

    await user.click(within(dialog).getByRole('button', { name: /close/i }));
    expect(
      within(screen.getByTestId('booking-card')).getByText('Cancelled'),
    ).toBeInTheDocument();
  });

  it('preserves confirmed cancellation when revalidation fails and prevents stale history responses from overwriting confirmed cancellation', async () => {
    const user = userEvent.setup();
    setStoredToken('user-a-jwt');

    const booking = makeHistoryBooking({
      id: 'bk-reval',
      status: 'CONFIRMED',
      canCancel: true,
      event: {
        id: 'evt-reval',
        eventCode: 'E-REV',
        name: 'Revalidation Guard Concert',
        venue: 'Main Arena',
        category: 'Concert',
        startsAt: '2026-12-20T12:00:00.000Z',
        deletedAt: null,
      },
    });

    let historyCalls = 0;
    let resolveSlowRefresh!: () => void;
    let shouldFailPostCancelReval = true;

    apiClient.defaults.adapter = async (config) => {
      if (config.url === '/auth/me') {
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: { success: true, message: 'OK', data: { user: USER_A } },
        };
      }
      if (config.url === '/bookings/me') {
        historyCalls += 1;
        if (historyCalls === 1) {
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
        if (historyCalls === 2) {
          // Slow refresh started before cancellation
          await new Promise<void>((resolve) => {
            resolveSlowRefresh = resolve;
          });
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
        if (shouldFailPostCancelReval) {
          throw new AxiosError('Network Error', AxiosError.ERR_NETWORK, config);
        }
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: {
            success: true,
            message: 'OK',
            data: {
              bookings: [
                {
                  ...booking,
                  status: 'CANCELLED',
                  cancelledAt: '2026-12-15T10:03:00.000Z',
                  canCancel: false,
                },
              ],
              total: 1,
            },
          },
        };
      }
      if (config.url === '/bookings/bk-reval/cancel') {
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
                id: 'bk-reval',
                userId: USER_A.id,
                eventId: 'evt-reval',
                tickets: 2,
                unitPrice: '500.00',
                totalPrice: '1000.00',
                status: 'CANCELLED',
                bookedAt: booking.bookedAt,
                cancelledAt: '2026-12-15T10:03:00.000Z',
              },
              seatsAvailable: 12,
            },
          },
        };
      }
      throw new Error(`Unexpected request: ${config.url}`);
    };

    renderMyBookingsApp();
    await waitFor(() => {
      expect(
        screen.getByText('Revalidation Guard Concert'),
      ).toBeInTheDocument();
    });

    // Trigger slow background refresh before cancelling
    await user.click(screen.getByRole('button', { name: /refresh/i }));
    expect(historyCalls).toBe(2);

    // Open cancel dialog and confirm cancellation while slow refresh is still in flight
    await user.click(screen.getByRole('button', { name: /cancel booking/i }));
    const dialog = await screen.findByRole('dialog');
    await user.click(
      within(dialog).getByRole('button', { name: /cancel booking/i }),
    );

    await waitFor(() => {
      expect(
        screen.getByText(/booking cancelled successfully/i),
      ).toBeInTheDocument();
    });
    expect(
      screen.getByText(/refreshed booking history could not be retrieved/i),
    ).toBeInTheDocument();
    expect(
      within(screen.getByTestId('booking-card')).getByText('Cancelled'),
    ).toBeInTheDocument();

    // Resolve slow pre-cancellation CONFIRMED response — must NOT overwrite CANCELLED
    await act(async () => {
      resolveSlowRefresh();
    });
    expect(
      within(screen.getByTestId('booking-card')).getByText('Cancelled'),
    ).toBeInTheDocument();

    // Manual retry of history refresh succeeds
    shouldFailPostCancelReval = false;
    await user.click(screen.getByRole('button', { name: /refresh history/i }));
    await waitFor(() => {
      expect(
        screen.queryByText(/refreshed booking history could not be retrieved/i),
      ).not.toBeInTheDocument();
    });
  });

  it('aborts pending history reads on logout, blocks previous-session cancellation responses, and refreshes inventory when returning to Discover', async () => {
    const user = userEvent.setup();
    setStoredToken('user-a-jwt');

    let resolvePendingHistoryOnLogout!: () => void;
    let resolveUserACancel!: () => void;
    let eventsFetchCount = 0;
    let historyFetchCount = 0;

    const userABooking = makeHistoryBooking({
      id: 'bk-sess-a',
      event: {
        id: 'evt-sess-a',
        eventCode: 'E-SA',
        name: 'User A Cancel Target',
        venue: 'Hall A',
        category: 'Concert',
        startsAt: '2026-12-20T12:00:00.000Z',
        deletedAt: null,
      },
    });
    const userBBooking = makeHistoryBooking({
      id: 'bk-sess-b',
      userId: USER_B.id,
      event: {
        id: 'evt-sess-b',
        eventCode: 'E-SB',
        name: 'User B Active Booking',
        venue: 'Hall B',
        category: 'Workshop',
        startsAt: '2026-12-22T12:00:00.000Z',
        deletedAt: null,
      },
    });

    apiClient.defaults.adapter = async (config) => {
      if (config.url === '/auth/me') {
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: { success: true, message: 'OK', data: { user: USER_A } },
        };
      }
      if (config.url === '/auth/login') {
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: {
            success: true,
            message: 'OK',
            data: { user: USER_B, token: 'user-b-jwt' },
          },
        };
      }
      if (config.url === '/bookings/me') {
        historyFetchCount += 1;
        if (historyFetchCount === 1) {
          await new Promise<void>((resolve) => {
            resolvePendingHistoryOnLogout = resolve;
          });
          return {
            status: 200,
            statusText: 'OK',
            headers: {},
            config,
            data: {
              success: true,
              message: 'OK',
              data: { bookings: [userABooking], total: 1 },
            },
          };
        }
        const authHeader =
          config.headers instanceof AxiosHeaders
            ? config.headers.get('Authorization')
            : (config.headers as Record<string, unknown> | undefined)
                ?.Authorization;
        const list =
          authHeader === 'Bearer user-b-jwt' ? [userBBooking] : [userABooking];
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: {
            success: true,
            message: 'OK',
            data: { bookings: list, total: list.length },
          },
        };
      }
      if (config.url === '/bookings/bk-sess-a/cancel') {
        await new Promise<void>((resolve) => {
          resolveUserACancel = resolve;
        });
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
                id: 'bk-sess-a',
                userId: USER_A.id,
                eventId: 'evt-sess-a',
                tickets: 2,
                unitPrice: '500.00',
                totalPrice: '1000.00',
                status: 'CANCELLED',
                bookedAt: userABooking.bookedAt,
                cancelledAt: '2026-12-15T10:04:00.000Z',
              },
              seatsAvailable: 10,
            },
          },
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
            data: {
              events: [
                makeEvent({ name: 'Fresh Discover Event', seatsAvailable: 10 }),
              ],
              total: 1,
            },
          },
        };
      }
      throw new Error(`Unexpected request: ${config.url}`);
    };

    // Part 1: Logout while initial history request is pending
    const { unmount } = renderMyBookingsApp(true);
    await waitFor(() => {
      expect(historyFetchCount).toBe(1);
    });
    act(() => {
      triggerMyBookingsLogout?.();
    });
    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: /sign in page/i }),
      ).toBeInTheDocument();
    });
    await act(async () => {
      resolvePendingHistoryOnLogout();
    });
    expect(screen.queryByText('User A Cancel Target')).not.toBeInTheDocument();
    unmount();

    // Part 2: Previous-session cancellation response cannot update new session + return to Discover fetches fresh inventory
    setStoredToken('user-a-jwt');
    renderMyBookingsApp(true);
    await waitFor(() => {
      expect(screen.getByText('User A Cancel Target')).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /cancel booking/i }));
    const dialog = await screen.findByRole('dialog');
    await user.click(
      within(dialog).getByRole('button', { name: /cancel booking/i }),
    );

    // Switch to User B while User A's cancellation mutation is pending
    await act(async () => {
      await triggerMyBookingsSwitch?.();
    });
    await waitFor(() => {
      expect(screen.getByText('User B Active Booking')).toBeInTheDocument();
    });

    await act(async () => {
      resolveUserACancel();
    });

    expect(
      screen.queryByText(/booking cancelled successfully/i),
    ).not.toBeInTheDocument();
    expect(
      within(screen.getByTestId('booking-card')).getByText('Confirmed'),
    ).toBeInTheDocument();

    // Navigate back to Discover -> triggers fresh GET /api/events
    await user.click(screen.getByRole('link', { name: /^discover$/i }));
    await waitFor(() => {
      expect(screen.getByText('Fresh Discover Event')).toBeInTheDocument();
    });
    expect(eventsFetchCount).toBe(1);
  });
});
