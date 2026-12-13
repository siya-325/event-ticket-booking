import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { AxiosAdapter, InternalAxiosRequestConfig } from 'axios';
import { AxiosError } from 'axios';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppLayout } from '@/components/layout/AppLayout';
import { AuthProvider } from '@/context/AuthContext';
import { setStoredToken } from '@/lib/auth-storage';
import { DiscoverEventsPage } from '@/pages/DiscoverEventsPage';
import { ProtectedRoute } from '@/routes/ProtectedRoute';
import { apiClient } from '@/services/api';
import type { User } from '@/types/auth';
import type { EventItem } from '@/types/events';

const REGULAR_USER: User = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Demo User',
  email: 'user@example.com',
  role: 'USER',
};

const ADMIN_USER: User = {
  id: '22222222-2222-4222-8222-222222222222',
  name: 'Demo Admin',
  email: 'admin@example.com',
  role: 'ADMIN',
};

function makeEvent(overrides: Partial<EventItem> = {}): EventItem {
  return {
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    eventCode: 'EVT-001',
    name: 'Indie Music Festival',
    venue: 'Horizon Open Air Amphitheatre',
    category: 'Concert',
    startsAt: '2026-12-20T12:30:00.000Z', // 20 Dec 2026, 6:00 PM IST
    ticketPrice: '999.50',
    seatsAvailable: 150,
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
    deletedAt: null,
    ...overrides,
  };
}

function createHttpAxiosError(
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

function MockBookingsPage() {
  const navigate = useNavigate();
  return (
    <div>
      <h1>My Bookings</h1>
      <button type="button" onClick={() => navigate('/')}>
        Back to Discover
      </button>
    </div>
  );
}

function renderDiscoveryApp(initialPath = '/') {
  return render(
    <MemoryRouter initialEntries={[initialPath]}>
      <AuthProvider>
        <Routes>
          <Route element={<ProtectedRoute />}>
            <Route element={<AppLayout />}>
              <Route path="/" element={<DiscoverEventsPage />} />
              <Route path="/my-bookings" element={<MockBookingsPage />} />
            </Route>
          </Route>
        </Routes>
      </AuthProvider>
    </MemoryRouter>,
  );
}

describe('Event Discovery (Phase 5B Cycle A)', () => {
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

  it('requests GET /api/events on mount, preserves backend ordering, and renders names, venues, dates, prices, free events, sold-out state, and unknown categories', async () => {
    setStoredToken('user-jwt');

    const events: EventItem[] = [
      makeEvent({
        id: 'evt-1',
        eventCode: 'EVT-Z',
        name: 'Zebra Soundcheck',
        venue: 'Riverfront Hall',
        category: 'Concert',
        startsAt: '2026-12-20T12:30:00.000Z', // 20 Dec 2026, 6:00 pm IST
        ticketPrice: '999.50',
        seatsAvailable: 42,
      }),
      makeEvent({
        id: 'evt-2',
        eventCode: 'EVT-A',
        name: 'Alpha Community Meetup',
        venue: 'Town Hall Studio',
        category: 'Culinary Arts', // unknown category
        startsAt: '2026-12-22T04:30:00.000Z', // 22 Dec 2026, 10:00 am IST
        ticketPrice: '0.00',
        seatsAvailable: 25,
      }),
      makeEvent({
        id: 'evt-3',
        eventCode: 'EVT-S',
        name: 'Startup Connect',
        venue: 'Innovation Hub',
        category: 'Conference',
        startsAt: '2026-12-25T14:00:00.000Z', // 25 Dec 2026, 7:30 pm IST
        ticketPrice: '799.00',
        seatsAvailable: 0,
      }),
    ];

    const recordedRequests: Array<{
      url?: string;
      params?: Record<string, unknown>;
    }> = [];

    apiClient.defaults.adapter = async (config) => {
      recordedRequests.push({
        url: config.url,
        params: config.params as Record<string, unknown> | undefined,
      });

      if (config.url === '/auth/me') {
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: {
            success: true,
            message: 'OK',
            data: { user: REGULAR_USER },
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
            message: 'Events retrieved successfully.',
            data: { events, total: events.length },
          },
        };
      }

      throw new Error(`Unexpected request: ${config.url}`);
    };

    renderDiscoveryApp();

    await waitFor(() => {
      expect(screen.getByText('Zebra Soundcheck')).toBeInTheDocument();
    });

    const eventRequests = recordedRequests.filter((r) => r.url === '/events');
    expect(eventRequests).toHaveLength(1);
    expect(eventRequests[0].params?.includePast).toBeUndefined();

    // Results count
    expect(screen.getByText(/3\s+(upcoming\s+)?events/i)).toBeInTheDocument();

    // Backend ordering preserved (evt-1 -> evt-2 -> evt-3)
    const cards = screen.getAllByTestId('event-card');
    expect(cards).toHaveLength(3);
    expect(within(cards[0]).getByText('Zebra Soundcheck')).toBeInTheDocument();
    expect(
      within(cards[1]).getByText('Alpha Community Meetup'),
    ).toBeInTheDocument();
    expect(within(cards[2]).getByText('Startup Connect')).toBeInTheDocument();

    // Card 1: Concert details, formatted INR price, IST date & time, bookable
    expect(within(cards[0]).getByText('Riverfront Hall')).toBeInTheDocument();
    expect(within(cards[0]).getByText('Concert')).toBeInTheDocument();
    expect(within(cards[0]).getByText(/999\.50/)).toBeInTheDocument();
    expect(within(cards[0]).getByText(/42 seats left/i)).toBeInTheDocument();
    expect(within(cards[0]).getByText(/20 Dec 2026/i)).toBeInTheDocument();
    expect(within(cards[0]).getByText(/6:00\s*pm/i)).toBeInTheDocument();
    expect(
      within(cards[0]).getByRole('button', { name: /book tickets/i }),
    ).toBeEnabled();

    // Card 2: Unknown category fallback + Free event bookable
    expect(within(cards[1]).getByText('Culinary Arts')).toBeInTheDocument();
    expect(within(cards[1]).getByText('Free')).toBeInTheDocument();
    expect(
      within(cards[1]).getByRole('button', { name: /book tickets/i }),
    ).toBeEnabled();

    // Card 3: Sold-out event visible with disabled booking
    expect(within(cards[2]).getByText(/sold out/i)).toBeInTheDocument();
    expect(
      within(cards[2]).getByRole('button', { name: /book tickets|sold out/i }),
    ).toBeDisabled();
  });

  it('disables booking for already-started events and events starting at the exact current instant', async () => {
    setStoredToken('user-jwt');
    const nowIso = '2026-12-15T10:00:00.000Z';

    const events: EventItem[] = [
      makeEvent({
        id: 'evt-past',
        name: 'Already Started Show',
        startsAt: '2026-12-15T09:59:59.000Z',
        seatsAvailable: 10,
      }),
      makeEvent({
        id: 'evt-exact',
        name: 'Exact Instant Show',
        startsAt: nowIso,
        seatsAvailable: 10,
      }),
      makeEvent({
        id: 'evt-future',
        name: 'Upcoming Future Show',
        startsAt: '2026-12-15T10:00:01.000Z',
        seatsAvailable: 10,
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
    };

    renderDiscoveryApp();

    await waitFor(() => {
      expect(screen.getByText('Already Started Show')).toBeInTheDocument();
    });

    const cards = screen.getAllByTestId('event-card');
    expect(within(cards[0]).getByText(/event started/i)).toBeInTheDocument();
    expect(within(cards[0]).getByRole('button')).toBeDisabled();

    expect(within(cards[1]).getByText(/event started/i)).toBeInTheDocument();
    expect(within(cards[1]).getByRole('button')).toBeDisabled();

    expect(
      within(cards[2]).getByRole('button', { name: /book tickets/i }),
    ).toBeEnabled();
  });

  it('updates started status and removes omitted events when discovery data is refreshed', async () => {
    const user = userEvent.setup();
    setStoredToken('user-jwt');

    const initialEvents: EventItem[] = [
      makeEvent({
        id: 'evt-soon',
        name: 'Soon To Start Event',
        startsAt: '2026-12-15T10:05:00.000Z',
        seatsAvailable: 20,
      }),
      makeEvent({
        id: 'evt-omitted',
        name: 'Removed From Backend Event',
        startsAt: '2026-12-20T10:00:00.000Z',
        seatsAvailable: 20,
      }),
    ];

    const refreshedEvents: EventItem[] = [
      makeEvent({
        id: 'evt-soon',
        name: 'Soon To Start Event',
        startsAt: '2026-12-15T10:05:00.000Z',
        seatsAvailable: 20,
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
      if (config.url === '/events') {
        fetchCount += 1;
        const payload = fetchCount === 1 ? initialEvents : refreshedEvents;
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: {
            success: true,
            message: 'OK',
            data: { events: payload, total: payload.length },
          },
        };
      }
      throw new Error(`Unexpected request: ${config.url}`);
    };

    renderDiscoveryApp();

    await waitFor(() => {
      expect(screen.getByText('Soon To Start Event')).toBeInTheDocument();
    });
    expect(screen.getByText('Removed From Backend Event')).toBeInTheDocument();
    expect(
      within(screen.getAllByTestId('event-card')[0]).getByRole('button', {
        name: /book tickets/i,
      }),
    ).toBeEnabled();

    // Advance time past Soon To Start Event's startsAt, then refresh
    vi.setSystemTime(new Date('2026-12-15T10:06:00.000Z'));

    await user.click(screen.getByRole('button', { name: /refresh/i }));

    await waitFor(() => {
      expect(
        screen.queryByText('Removed From Backend Event'),
      ).not.toBeInTheDocument();
    });

    const remainingCards = screen.getAllByTestId('event-card');
    expect(remainingCards).toHaveLength(1);
    expect(
      within(remainingCards[0]).getByText(/event started/i),
    ).toBeInTheDocument();
    expect(within(remainingCards[0]).getByRole('button')).toBeDisabled();
  });

  it('displays empty state when no upcoming events exist and supports API error retry', async () => {
    const user = userEvent.setup();
    setStoredToken('user-jwt');

    let attempt = 0;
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
        attempt += 1;
        if (attempt === 1) {
          throw createHttpAxiosError(
            500,
            'INTERNAL_SERVER_ERROR',
            'Server failed to load upcoming events.',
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
            data: { events: [], total: 0 },
          },
        };
      }
      throw new Error(`Unexpected request: ${config.url}`);
    };

    renderDiscoveryApp();

    await waitFor(() => {
      expect(
        screen.getByText(/server failed to load upcoming events/i),
      ).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /try again/i }));

    await waitFor(() => {
      expect(
        screen.getByText(/no upcoming events available/i),
      ).toBeInTheDocument();
    });
  });

  it('does not request includePast=true for ADMIN users and refreshes events when navigating back to Discover', async () => {
    const user = userEvent.setup();
    setStoredToken('admin-jwt');

    const requestedUrls: Array<{
      url?: string;
      params?: Record<string, unknown>;
    }> = [];
    let eventsCallCount = 0;

    apiClient.defaults.adapter = async (config) => {
      requestedUrls.push({
        url: config.url,
        params: config.params as Record<string, unknown> | undefined,
      });

      if (config.url === '/auth/me') {
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: { success: true, message: 'OK', data: { user: ADMIN_USER } },
        };
      }
      if (config.url === '/events') {
        eventsCallCount += 1;
        const event = makeEvent({
          id: 'evt-admin-check',
          name:
            eventsCallCount === 1 ? 'First Load Event' : 'Updated Return Event',
        });
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: {
            success: true,
            message: 'OK',
            data: { events: [event], total: 1 },
          },
        };
      }
      throw new Error(`Unexpected request: ${config.url}`);
    };

    renderDiscoveryApp('/');

    await waitFor(() => {
      expect(screen.getByText('First Load Event')).toBeInTheDocument();
    });

    expect(
      requestedUrls.filter((r) => r.url === '/events')[0].params?.includePast,
    ).toBeUndefined();

    // Navigate away to My Bookings and back to Discover
    await user.click(screen.getByRole('link', { name: /my bookings/i }));
    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: /my bookings/i }),
      ).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /back to discover/i }));
    await waitFor(() => {
      expect(screen.getByText('Updated Return Event')).toBeInTheDocument();
    });
    expect(eventsCallCount).toBe(2);
  });
});
