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

const SECOND_USER: User = {
  id: '33333333-3333-4333-8333-333333333333',
  name: 'User B',
  email: 'userb@example.com',
  role: 'USER',
};

const ADMIN_USER: User = {
  id: '22222222-2222-4222-8222-222222222222',
  name: 'Admin User',
  email: 'admin@example.com',
  role: 'ADMIN',
};

function makeHistoryItem(
  overrides: Partial<BookingHistoryItem> = {},
): BookingHistoryItem {
  return {
    id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    userId: REGULAR_USER.id,
    eventId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    tickets: 2,
    unitPrice: '999.50',
    totalPrice: '1999.00',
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
      startsAt: '2026-12-20T12:30:00.000Z', // 20 Dec 2026, 6:00 pm IST
      deletedAt: null,
    },
    ...overrides,
  };
}

function createApiError(
  status: number,
  code: string,
  message: string,
  config: InternalAxiosRequestConfig,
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
        error: { code, message },
      },
    },
  );
}

let triggerAccountSwitch: (() => Promise<void>) | null = null;

function AccountSwitchProbe() {
  const { login } = useAuth();
  triggerAccountSwitch = async () => {
    await login({ email: 'userb@example.com', password: 'Password@123' });
  };
  return null;
}

function renderMyBookingsApp(options: { withAccountSwitchProbe?: boolean } = {}) {
  return render(
    <MemoryRouter initialEntries={['/my-bookings']}>
      <AuthProvider>
        <Routes>
          <Route element={<ProtectedRoute />}>
            <Route element={<AppLayout />}>
              <Route path="/" element={<h1>Discover Events</h1>} />
              <Route
                path="/my-bookings"
                element={
                  <>
                    {options.withAccountSwitchProbe ? (
                      <AccountSwitchProbe />
                    ) : null}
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

describe('My Bookings History & Filtering (Phase 5C Cycle A)', () => {
  let originalAdapter: AxiosAdapter | undefined;

  beforeEach(() => {
    window.sessionStorage.clear();
    originalAdapter = apiClient.defaults.adapter as AxiosAdapter | undefined;
    triggerAccountSwitch = null;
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

  it('requests GET /api/bookings/me without client-supplied userId, preserves backend ordering, renders snapshots, local dates, summary counts, and filters without extra API calls', async () => {
    const user = userEvent.setup();
    setStoredToken('user-jwt');

    const upcomingBooking = makeHistoryItem({
      id: 'bk-upcoming',
      tickets: 2,
      unitPrice: '999.50',
      totalPrice: '1999.00',
      status: 'CONFIRMED',
      bookedAt: '2026-12-14T08:00:00.000Z', // 14 Dec 2026, 1:30 pm IST
      canCancel: true,
      event: {
        id: 'evt-up',
        eventCode: 'EVT-UP',
        name: 'Horizon Symphony Night',
        venue: 'Riverfront Hall',
        category: 'Concert',
        startsAt: '2026-12-20T12:30:00.000Z', // 20 Dec 2026, 6:00 pm IST
        deletedAt: null,
      },
    });

    const deletedFutureBooking = makeHistoryItem({
      id: 'bk-deleted-future',
      tickets: 1,
      unitPrice: '500.00',
      totalPrice: '500.00',
      status: 'CONFIRMED',
      bookedAt: '2026-12-13T09:00:00.000Z',
      canCancel: false,
      event: {
        id: 'evt-del-fut',
        eventCode: 'EVT-DEL-FUT',
        name: 'Archived Pop-Up Showcase',
        venue: 'Studio Annex',
        category: 'Culinary Arts', // unknown fallback category
        startsAt: '2026-12-28T14:00:00.000Z',
        deletedAt: '2026-12-14T00:00:00.000Z',
      },
    });

    const pastConfirmedBooking = makeHistoryItem({
      id: 'bk-past',
      tickets: 3,
      unitPrice: '0.00',
      totalPrice: '0.00',
      status: 'CONFIRMED',
      bookedAt: '2026-12-05T10:00:00.000Z',
      canCancel: false,
      event: {
        id: 'evt-past',
        eventCode: 'EVT-PAST',
        name: 'Community Design Meetup',
        venue: 'Civic Studio',
        category: 'Workshop',
        startsAt: '2026-12-10T12:30:00.000Z', // 10 Dec 2026, 6:00 pm IST
        deletedAt: null,
      },
    });

    const cancelledBooking = makeHistoryItem({
      id: 'bk-cancelled',
      tickets: 4,
      unitPrice: '125000.00',
      totalPrice: '500000.00',
      status: 'CANCELLED',
      bookedAt: '2026-12-01T06:00:00.000Z',
      cancelledAt: '2026-12-02T07:30:00.000Z', // 2 Dec 2026, 1:00 pm IST
      canCancel: false,
      event: {
        id: 'evt-can',
        eventCode: 'EVT-CAN',
        name: 'Annual Tech Summit',
        venue: 'Convention Center',
        category: 'Conference',
        startsAt: '2026-12-25T09:00:00.000Z',
        deletedAt: null,
      },
    });

    const bookings = [
      upcomingBooking,
      deletedFutureBooking,
      pastConfirmedBooking,
      cancelledBooking,
    ];

    const historyRequests: Array<{
      url?: string;
      params?: unknown;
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
        historyRequests.push({
          url: config.url,
          params: config.params,
          data: config.data,
        });
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: {
            success: true,
            message: 'Bookings retrieved successfully.',
            data: { bookings, total: bookings.length },
          },
        };
      }
      throw new Error(`Unexpected request: ${config.url}`);
    };

    renderMyBookingsApp();

    await waitFor(() => {
      expect(screen.getByText('Horizon Symphony Night')).toBeInTheDocument();
    });

    expect(historyRequests).toHaveLength(1);
    expect(historyRequests[0].params).toBeUndefined();
    expect(historyRequests[0].data).toBeUndefined();

    // Summary metrics reflect complete collection (booking counts, not ticket quantities)
    const summary = screen.getByLabelText(/booking summary/i);
    expect(within(summary).getByText('Total bookings')).toBeInTheDocument();
    expect(within(summary).getByText('4')).toBeInTheDocument();
    expect(within(summary).getByText('Upcoming')).toBeInTheDocument();
    expect(within(summary).getByText('1')).toBeInTheDocument();
    expect(within(summary).getByText('Cancelled')).toBeInTheDocument();
    expect(
      within(summary).getByTestId('summary-total-bookings'),
    ).toHaveTextContent('4');
    expect(
      within(summary).getByTestId('summary-upcoming-bookings'),
    ).toHaveTextContent('1');
    expect(
      within(summary).getByTestId('summary-cancelled-bookings'),
    ).toHaveTextContent('1');

    // Backend ordering preserved
    const cards = screen.getAllByTestId('booking-card');
    expect(cards).toHaveLength(4);
    expect(
      within(cards[0]).getByText('Horizon Symphony Night'),
    ).toBeInTheDocument();
    expect(
      within(cards[1]).getByText('Archived Pop-Up Showcase'),
    ).toBeInTheDocument();
    expect(
      within(cards[2]).getByText('Community Design Meetup'),
    ).toBeInTheDocument();
    expect(within(cards[3]).getByText('Annual Tech Summit')).toBeInTheDocument();

    // Card 0: Upcoming confirmed details, local IST date & time, historical snapshots
    expect(within(cards[0]).getByText('Concert')).toBeInTheDocument();
    expect(within(cards[0]).getByText('Riverfront Hall')).toBeInTheDocument();
    expect(within(cards[0]).getByText(/20 Dec 2026/i)).toBeInTheDocument();
    expect(within(cards[0]).getByText(/6:00\s*pm/i)).toBeInTheDocument();
    expect(within(cards[0]).getByText(/2 tickets/i)).toBeInTheDocument();
    expect(within(cards[0]).getByText('₹999.50')).toBeInTheDocument();
    expect(within(cards[0]).getByText('₹1,999.00')).toBeInTheDocument();
    expect(within(cards[0]).getByText(/booking total/i)).toBeInTheDocument();
    expect(
      within(cards[0]).queryByText(/amount paid/i),
    ).not.toBeInTheDocument();
    expect(within(cards[0]).getByText('Confirmed')).toBeInTheDocument();
    expect(within(cards[0]).getByText(/14 Dec 2026/i)).toBeInTheDocument();

    // Card 1: Soft-deleted future event preserved and marked unavailable
    expect(within(cards[1]).getByText('Culinary Arts')).toBeInTheDocument();
    expect(
      within(cards[1]).getByText(/event unavailable/i),
    ).toBeInTheDocument();

    // Card 2: Past confirmed free event
    expect(within(cards[2]).getByText('Past event')).toBeInTheDocument();
    expect(within(cards[2]).getAllByText('Free').length).toBeGreaterThanOrEqual(
      1,
    );

    // Card 3: Cancelled booking with INR grouping and cancelledAt timestamp
    expect(within(cards[3]).getByText('Cancelled')).toBeInTheDocument();
    expect(within(cards[3]).getByText('₹1,25,000.00')).toBeInTheDocument();
    expect(within(cards[3]).getByText('₹5,00,000.00')).toBeInTheDocument();
    expect(within(cards[3]).getByText(/2 Dec 2026/i)).toBeInTheDocument();

    // Filter tabs work purely locally without triggering additional API calls
    await user.click(screen.getByRole('tab', { name: /^upcoming$/i }));
    expect(screen.getAllByTestId('booking-card')).toHaveLength(1);
    expect(screen.getByText('Horizon Symphony Night')).toBeInTheDocument();
    // Summary remains fixed to complete collection
    expect(
      within(summary).getByTestId('summary-total-bookings'),
    ).toHaveTextContent('4');

    await user.click(screen.getByRole('tab', { name: /^past$/i }));
    expect(screen.getAllByTestId('booking-card')).toHaveLength(1);
    expect(screen.getByText('Community Design Meetup')).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: /^cancelled$/i }));
    expect(screen.getAllByTestId('booking-card')).toHaveLength(1);
    expect(screen.getByText('Annual Tech Summit')).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: /^all bookings$/i }));
    expect(screen.getAllByTestId('booking-card')).toHaveLength(4);
    expect(screen.getByText('Archived Pop-Up Showcase')).toBeInTheDocument();

    expect(historyRequests).toHaveLength(1);
  });

  it('renders empty history state with Explore events navigation to Discover, and empty filter state with return to All bookings', async () => {
    const user = userEvent.setup();
    setStoredToken('user-jwt');

    let scenario: 'empty' | 'only-upcoming' = 'empty';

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
        const list =
          scenario === 'empty'
            ? []
            : [makeHistoryItem({ id: 'bk-only-up', status: 'CONFIRMED' })];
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
      throw new Error(`Unexpected request: ${config.url}`);
    };

    const { unmount } = renderMyBookingsApp();

    await waitFor(() => {
      expect(screen.getByText(/no bookings yet/i)).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /explore events/i }));
    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: /discover events/i }),
      ).toBeInTheDocument();
    });

    unmount();

    // Now test empty filtered state when user has upcoming bookings only
    scenario = 'only-upcoming';
    renderMyBookingsApp();

    await waitFor(() => {
      expect(screen.getByText('Indie Music Festival')).toBeInTheDocument();
    });

    await user.click(screen.getByRole('tab', { name: /^cancelled$/i }));
    expect(screen.getByText(/no cancelled bookings/i)).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: /view all bookings/i }),
    );
    expect(screen.getByText('Indie Music Festival')).toBeInTheDocument();
  });

  it('displays API error state (not empty state) and allows manual retry, and loads only own bookings for ADMIN', async () => {
    const user = userEvent.setup();
    setStoredToken('admin-jwt');

    let attempt = 0;
    const adminBooking = makeHistoryItem({
      id: 'bk-admin-own',
      userId: ADMIN_USER.id,
      event: {
        id: 'evt-admin',
        eventCode: 'EVT-ADM',
        name: 'Admin Personal Booking',
        venue: 'Main Hall',
        category: 'Conference',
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
          data: { success: true, message: 'OK', data: { user: ADMIN_USER } },
        };
      }
      if (config.url === '/bookings/me') {
        attempt += 1;
        if (attempt === 1) {
          throw createApiError(
            500,
            'INTERNAL_SERVER_ERROR',
            'Unable to load booking history right now.',
            config,
          );
        }
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: {
            success: true,
            message: 'OK',
            data: { bookings: [adminBooking], total: 1 },
          },
        };
      }
      throw new Error(`Unexpected request: ${config.url}`);
    };

    renderMyBookingsApp();

    await waitFor(() => {
      expect(
        screen.getByText(/unable to load booking history right now/i),
      ).toBeInTheDocument();
    });
    expect(screen.queryByText(/no bookings yet/i)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /try again/i }));

    await waitFor(() => {
      expect(screen.getByText('Admin Personal Booking')).toBeInTheDocument();
    });
  });

  it('prevents older read responses and previous-account responses from overwriting newer booking history', async () => {
    const user = userEvent.setup();
    setStoredToken('user-a-jwt');

    let historyCall = 0;
    let resolveSlowRefresh!: () => void;
    let resolveUserAAfterSwitch!: () => void;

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
          data: { success: true, message: 'OK', data: { user: REGULAR_USER } },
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
            data: { user: SECOND_USER, token: 'user-b-jwt' },
          },
        };
      }

      if (config.url === '/bookings/me') {
        historyCall += 1;
        if (historyCall === 1) {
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
                  makeHistoryItem({
                    id: 'bk-initial',
                    event: {
                      id: 'evt-1',
                      eventCode: 'E1',
                      name: 'Initial User A Event',
                      venue: 'Hall A',
                      category: 'Concert',
                      startsAt: '2026-12-20T12:00:00.000Z',
                      deletedAt: null,
                    },
                  }),
                ],
                total: 1,
              },
            },
          };
        }

        if (historyCall === 2) {
          // Slow first refresh — will be superseded by call 3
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
              data: {
                bookings: [
                  makeHistoryItem({
                    id: 'bk-stale',
                    event: {
                      id: 'evt-stale',
                      eventCode: 'E-STALE',
                      name: 'Stale Refresh Event',
                      venue: 'Hall S',
                      category: 'Concert',
                      startsAt: '2026-12-20T12:00:00.000Z',
                      deletedAt: null,
                    },
                  }),
                ],
                total: 1,
              },
            },
          };
        }

        if (historyCall === 3) {
          // Newer refresh finishes before slow refresh resolves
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
                  makeHistoryItem({
                    id: 'bk-fresh',
                    event: {
                      id: 'evt-fresh',
                      eventCode: 'E-FRESH',
                      name: 'Fresh User A Event',
                      venue: 'Hall F',
                      category: 'Concert',
                      startsAt: '2026-12-20T12:00:00.000Z',
                      deletedAt: null,
                    },
                  }),
                ],
                total: 1,
              },
            },
          };
        }

        if (historyCall === 4) {
          // Slow User A refresh interrupted by account switch to User B
          expect(authHeader).toBe('Bearer user-a-jwt');
          await new Promise<void>((resolve) => {
            resolveUserAAfterSwitch = resolve;
          });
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
                  makeHistoryItem({
                    id: 'bk-leak',
                    event: {
                      id: 'evt-leak',
                      eventCode: 'E-LEAK',
                      name: 'Leaked User A Event',
                      venue: 'Hall L',
                      category: 'Concert',
                      startsAt: '2026-12-20T12:00:00.000Z',
                      deletedAt: null,
                    },
                  }),
                ],
                total: 1,
              },
            },
          };
        }

        expect(authHeader).toBe('Bearer user-b-jwt');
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
                makeHistoryItem({
                  id: 'bk-user-b',
                  userId: SECOND_USER.id,
                  event: {
                    id: 'evt-b',
                    eventCode: 'E-B',
                    name: 'User B Exclusive Event',
                    venue: 'Hall B',
                    category: 'Workshop',
                    startsAt: '2026-12-22T12:00:00.000Z',
                    deletedAt: null,
                  },
                }),
              ],
              total: 1,
            },
          },
        };
      }

      throw new Error(`Unexpected request: ${config.url}`);
    };

    renderMyBookingsApp({ withAccountSwitchProbe: true });

    await waitFor(() => {
      expect(screen.getByText('Initial User A Event')).toBeInTheDocument();
    });

    // Trigger slow refresh (call 2), then immediately trigger newer refresh (call 3)
    const refreshBtn = screen.getByRole('button', { name: /refresh/i });
    await user.click(refreshBtn);
    await user.click(refreshBtn);

    await waitFor(() => {
      expect(screen.getByText('Fresh User A Event')).toBeInTheDocument();
    });

    await act(async () => {
      resolveSlowRefresh();
    });

    // Stale response must NOT overwrite Fresh User A Event
    expect(screen.getByText('Fresh User A Event')).toBeInTheDocument();
    expect(screen.queryByText('Stale Refresh Event')).not.toBeInTheDocument();

    // Start slow refresh for User A (call 4), then switch account to User B (call 5)
    await user.click(refreshBtn);
    await act(async () => {
      await triggerAccountSwitch?.();
    });

    await waitFor(() => {
      expect(screen.getByText('User B Exclusive Event')).toBeInTheDocument();
    });

    await act(async () => {
      resolveUserAAfterSwitch();
    });

    expect(screen.getByText('User B Exclusive Event')).toBeInTheDocument();
    expect(screen.queryByText('Leaked User A Event')).not.toBeInTheDocument();
  });
});
