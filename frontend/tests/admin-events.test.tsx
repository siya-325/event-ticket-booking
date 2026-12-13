import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  AxiosError,
  type AxiosAdapter,
  type InternalAxiosRequestConfig,
} from 'axios';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppLayout } from '@/components/layout/AppLayout';
import { AuthProvider } from '@/context/AuthContext';
import { setStoredToken } from '@/lib/auth-storage';
import { AdminEventsPage } from '@/pages/AdminEventsPage';
import { DiscoverEventsPage } from '@/pages/DiscoverEventsPage';
import { AdminRoute } from '@/routes/AdminRoute';
import { ProtectedRoute } from '@/routes/ProtectedRoute';
import { apiClient } from '@/services/api';
import type { User } from '@/types/auth';
import type { EventItem } from '@/types/events';

const ADMIN_USER: User = {
  id: '22222222-2222-4222-8222-222222222222',
  name: 'Demo Admin',
  email: 'admin@example.com',
  role: 'ADMIN',
};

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
    venue: 'Horizon Open Air Amphitheatre',
    category: 'Concert',
    startsAt: '2026-12-20T12:30:00.000Z',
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

function renderAdminApp(initialPath = '/admin') {
  return render(
    <MemoryRouter initialEntries={[initialPath]}>
      <AuthProvider>
        <Routes>
          <Route element={<ProtectedRoute />}>
            <Route element={<AppLayout />}>
              <Route path="/" element={<DiscoverEventsPage />} />
              <Route element={<AdminRoute />}>
                <Route path="/admin" element={<AdminEventsPage />} />
              </Route>
            </Route>
          </Route>
        </Routes>
      </AuthProvider>
    </MemoryRouter>,
  );
}

function createAdminFixtureEvents(): EventItem[] {
  return [
    makeEvent({
      id: 'evt-past-open',
      eventCode: 'EVT-PAST-1',
      name: 'Design Archive Masterclass',
      venue: 'Foundry Design Lab',
      category: 'Workshop',
      startsAt: '2026-12-01T12:30:00.000Z', // 1 Dec 2026, 6:00 pm IST (past)
      ticketPrice: '899.00',
      seatsAvailable: 30,
    }),
    makeEvent({
      id: 'evt-past-soldout',
      eventCode: 'EVT-PAST-2',
      name: 'Winter Heritage Walk',
      venue: 'Old City Square',
      category: 'Heritage',
      startsAt: '2026-12-05T04:30:00.000Z', // 5 Dec 2026, 10:00 am IST (past, 0 seats)
      ticketPrice: '0.00',
      seatsAvailable: 0,
    }),
    makeEvent({
      id: 'evt-up-open',
      eventCode: 'EVT-UP-1',
      name: 'Indie Music Festival',
      venue: 'Riverfront Amphitheatre',
      category: 'Concert',
      startsAt: '2026-12-20T12:30:00.000Z', // 20 Dec 2026, 6:00 pm IST (upcoming)
      ticketPrice: '999.50',
      seatsAvailable: 149,
    }),
    makeEvent({
      id: 'evt-up-soldout',
      eventCode: 'EVT-UP-2',
      name: 'Startup Connect',
      venue: 'Innovation Hub',
      category: 'Conference',
      startsAt: '2027-01-10T14:00:00.000Z', // 10 Jan 2027, 7:30 pm IST (upcoming sold out)
      ticketPrice: '799.00',
      seatsAvailable: 0,
    }),
  ];
}

describe('Administrator Event Listing, Summary, Tabs & Filters (Phase 5D Cycle A)', () => {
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

  it('requests GET /api/events?includePast=true on mount, defaults to All events, renders upcoming/past/sold-out events in backend order, and computes accurate summary counts', async () => {
    setStoredToken('admin-jwt');
    const fixtureEvents = createAdminFixtureEvents();
    const requests: Array<{
      url?: string;
      params?: Record<string, unknown>;
    }> = [];

    apiClient.defaults.adapter = async (config) => {
      requests.push({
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
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: {
            success: true,
            message: 'Events retrieved successfully.',
            data: { events: fixtureEvents, total: fixtureEvents.length },
          },
        };
      }

      throw new Error(`Unexpected request: ${config.url}`);
    };

    renderAdminApp('/admin');

    expect(
      await screen.findByRole('heading', { name: /manage events/i }),
    ).toBeInTheDocument();

    await waitFor(() => {
      const eventListReq = requests.find((r) => r.url === '/events');
      expect(eventListReq).toBeDefined();
      expect(String(eventListReq?.params?.includePast)).toBe('true');
    });

    // Default tab is All events
    const allTab = screen.getByRole('tab', { name: /^all events$/i });
    expect(allTab).toHaveAttribute('aria-selected', 'true');

    // Summary cards: 4 total, 2 upcoming (open + sold out), 2 past (open + 0-seat past), 1 upcoming sold out
    expect(screen.getByTestId('admin-summary-total')).toHaveTextContent('4');
    expect(screen.getByTestId('admin-summary-upcoming')).toHaveTextContent('2');
    expect(screen.getByTestId('admin-summary-past')).toHaveTextContent('2');
    expect(screen.getByTestId('admin-summary-soldout')).toHaveTextContent('1');

    // Desktop table preserves backend ordering and renders all 4 events
    const table = screen.getByRole('table');
    const rows = within(table).getAllByRole('row').slice(1); // exclude header
    expect(rows).toHaveLength(4);
    expect(rows[0]).toHaveTextContent('Design Archive Masterclass');
    expect(rows[0]).toHaveTextContent('EVT-PAST-1');
    expect(rows[0]).toHaveTextContent('₹899.00');
    expect(rows[1]).toHaveTextContent('Winter Heritage Walk');
    expect(rows[1]).toHaveTextContent('EVT-PAST-2');
    expect(rows[1]).toHaveTextContent('Free');
    expect(rows[2]).toHaveTextContent('Indie Music Festival');
    expect(rows[2]).toHaveTextContent('EVT-UP-1');
    expect(rows[2]).toHaveTextContent('₹999.50');
    expect(rows[3]).toHaveTextContent('Startup Connect');
    expect(rows[3]).toHaveTextContent('EVT-UP-2');
    expect(rows[3]).toHaveTextContent('Sold out');

    expect(screen.getByText('4 events')).toBeInTheDocument();
  });

  it('filters locally across All events, Upcoming, Past, and Sold out tabs without extra API requests and keeps past 0-seat events out of Sold out', async () => {
    const user = userEvent.setup();
    setStoredToken('admin-jwt');
    const fixtureEvents = createAdminFixtureEvents();
    let eventRequestsCount = 0;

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

      if (config.url === '/events') {
        eventRequestsCount += 1;
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: {
            success: true,
            message: 'Events retrieved successfully.',
            data: { events: fixtureEvents, total: fixtureEvents.length },
          },
        };
      }

      throw new Error(`Unexpected request: ${config.url}`);
    };

    renderAdminApp('/admin');

    expect(await screen.findByRole('table')).toBeInTheDocument();
    const initialRequestCount = eventRequestsCount;

    await user.click(screen.getByRole('tab', { name: /^upcoming$/i }));
    expect(screen.getByRole('tab', { name: /^upcoming$/i })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    const upcomingRows = within(screen.getByRole('table'))
      .getAllByRole('row')
      .slice(1);
    expect(upcomingRows).toHaveLength(2);
    expect(upcomingRows[0]).toHaveTextContent('Indie Music Festival');
    expect(upcomingRows[1]).toHaveTextContent('Startup Connect');
    expect(screen.getByText('2 events')).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: /^past$/i }));
    const pastRows = within(screen.getByRole('table'))
      .getAllByRole('row')
      .slice(1);
    expect(pastRows).toHaveLength(2);
    expect(pastRows[0]).toHaveTextContent('Design Archive Masterclass');
    expect(pastRows[1]).toHaveTextContent('Winter Heritage Walk');

    await user.click(screen.getByRole('tab', { name: /^sold out$/i }));
    const soldOutRows = within(screen.getByRole('table'))
      .getAllByRole('row')
      .slice(1);
    expect(soldOutRows).toHaveLength(1);
    expect(soldOutRows[0]).toHaveTextContent('Startup Connect');
    // Past 0-seat event must NOT appear in Sold out
    expect(
      within(screen.getByRole('table')).queryByText('Winter Heritage Walk'),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: /^all events$/i }));
    expect(
      within(screen.getByRole('table')).getAllByRole('row').slice(1),
    ).toHaveLength(4);

    // Zero additional API calls from status tab changes
    expect(eventRequestsCount).toBe(initialRequestCount);
  });

  it('supports administrator search with includePast=true, historical date filtering, dynamic historical categories, draft-only Reset filters, and preserves unfiltered summary counts', async () => {
    const user = userEvent.setup();
    setStoredToken('admin-jwt');
    const fixtureEvents = createAdminFixtureEvents();
    const searchCalls: Array<Record<string, unknown>> = [];
    let listCalls = 0;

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

      if (config.url === '/events') {
        listCalls += 1;
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: {
            success: true,
            message: 'Events retrieved successfully.',
            data: { events: fixtureEvents, total: fixtureEvents.length },
          },
        };
      }

      if (config.url === '/events/search') {
        const params = (config.params ?? {}) as Record<string, unknown>;
        searchCalls.push(params);
        const filtered = fixtureEvents.filter((item) => {
          if (
            typeof params.name === 'string' &&
            !item.name.toLowerCase().includes(params.name.toLowerCase())
          ) {
            return false;
          }
          if (
            typeof params.category === 'string' &&
            item.category.toLowerCase() !== params.category.toLowerCase()
          ) {
            return false;
          }
          if (
            typeof params.startDate === 'string' &&
            Date.parse(item.startsAt) < Date.parse(params.startDate)
          ) {
            return false;
          }
          if (
            typeof params.endBefore === 'string' &&
            Date.parse(item.startsAt) >= Date.parse(params.endBefore)
          ) {
            return false;
          }
          return true;
        });

        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: {
            success: true,
            message: 'Events retrieved successfully.',
            data: { events: filtered, total: filtered.length },
          },
        };
      }

      throw new Error(`Unexpected request: ${config.url}`);
    };

    renderAdminApp('/admin');
    const table = await screen.findByRole('table');
    expect(
      within(table).getByText('Design Archive Masterclass'),
    ).toBeInTheDocument();

    // Debounced name search preserves includePast=true
    const searchInput = screen.getByLabelText(/search events by name/i);
    await user.type(searchInput, 'Heritage');

    await waitFor(() => {
      expect(searchCalls.length).toBeGreaterThanOrEqual(1);
    });
    expect(searchCalls[searchCalls.length - 1]).toEqual({
      name: 'Heritage',
      includePast: true,
    });
    expect(
      within(screen.getByRole('table')).getByText('Winter Heritage Walk'),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole('table')).queryByText('Indie Music Festival'),
    ).not.toBeInTheDocument();

    // Unfiltered summary counts remain unchanged during search
    expect(screen.getByTestId('admin-summary-total')).toHaveTextContent('4');
    expect(screen.getByTestId('admin-summary-upcoming')).toHaveTextContent('2');
    expect(screen.getByTestId('admin-summary-past')).toHaveTextContent('2');
    expect(screen.getByTestId('admin-summary-soldout')).toHaveTextContent('1');

    // Clear name search -> returns to GET /api/events?includePast=true
    const listCallsBeforeClear = listCalls;
    await user.click(
      screen.getByRole('button', { name: /clear search query/i }),
    );
    await waitFor(() => {
      expect(listCalls).toBeGreaterThan(listCallsBeforeClear);
    });

    // Open Filters drawer -> dynamic categories include historical 'Heritage'
    await user.click(screen.getByRole('button', { name: /filters/i }));
    const categorySelect = screen.getByLabelText(/category/i);
    expect(
      within(categorySelect).getByRole('option', { name: 'Heritage' }),
    ).toBeInTheDocument();

    // Historical date range in Asia/Kolkata: 2026-12-01 to 2026-12-05
    await user.selectOptions(categorySelect, 'Heritage');
    await user.type(screen.getByLabelText(/from date/i), '2026-12-01');
    await user.type(screen.getByLabelText(/until date/i), '2026-12-05');

    // Draft-only Reset filters clears draft fields, keeps panel open, makes NO API request
    const searchCountBeforeReset = searchCalls.length;
    await user.click(screen.getByRole('button', { name: /reset filters/i }));
    expect(screen.getByLabelText(/from date/i)).toHaveValue('');
    expect(screen.getByLabelText(/until date/i)).toHaveValue('');
    expect(categorySelect).toHaveValue('');
    expect(searchCalls).toHaveLength(searchCountBeforeReset);

    // Re-enter historical dates and apply
    await user.type(screen.getByLabelText(/from date/i), '2026-12-01');
    await user.type(screen.getByLabelText(/until date/i), '2026-12-05');
    await user.click(screen.getByRole('button', { name: /apply filters/i }));

    await waitFor(() => {
      expect(searchCalls.length).toBeGreaterThan(searchCountBeforeReset);
    });

    // In Asia/Kolkata (+05:30): 2026-12-01 00:00 IST -> 2026-11-30T18:30:00.000Z
    // 2026-12-06 00:00 IST -> 2026-12-05T18:30:00.000Z
    expect(searchCalls[searchCalls.length - 1]).toEqual({
      startDate: '2026-11-30T18:30:00.000Z',
      endBefore: '2026-12-05T18:30:00.000Z',
      includePast: true,
    });

    expect(
      within(screen.getByRole('table')).getByText('Design Archive Masterclass'),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole('table')).getByText('Winter Heritage Walk'),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole('table')).queryByText('Indie Music Festival'),
    ).not.toBeInTheDocument();

    // Categories remain preserved during filtered search
    await user.click(screen.getByRole('button', { name: /filters/i }));
    const categoryAfterFilter = screen.getByLabelText(/category/i);
    expect(
      within(categoryAfterFilter).getByRole('option', { name: 'Concert' }),
    ).toBeInTheDocument();
    expect(
      within(categoryAfterFilter).getByRole('option', { name: 'Heritage' }),
    ).toBeInTheDocument();
  });

  it('renders empty state, empty status-tab state, and API error state with retry', async () => {
    const user = userEvent.setup();
    setStoredToken('admin-jwt');
    let failNextEventsCall = true;
    let returnEvents: EventItem[] = [];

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

      if (config.url === '/events') {
        if (failNextEventsCall) {
          throw createHttpAxiosError(
            500,
            'INTERNAL_SERVER_ERROR',
            'Unable to fetch administrator events.',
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
            message: 'Events retrieved successfully.',
            data: { events: returnEvents, total: returnEvents.length },
          },
        };
      }

      throw new Error(`Unexpected request: ${config.url}`);
    };

    renderAdminApp('/admin');

    expect(
      await screen.findByText('Unable to fetch administrator events.'),
    ).toBeInTheDocument();

    // Retry succeeds with empty event collection
    failNextEventsCall = false;
    returnEvents = [];
    await user.click(screen.getByRole('button', { name: /try again/i }));

    expect(
      await screen.findByText(/no active event records/i),
    ).toBeInTheDocument();

    // Refresh with an upcoming event only -> Past tab shows empty tab message
    returnEvents = [
      makeEvent({
        id: 'evt-only-up',
        startsAt: '2026-12-20T12:30:00.000Z',
        seatsAvailable: 10,
      }),
    ];
    await user.click(screen.getByRole('button', { name: /^refresh$/i }));
    const refreshedTable = await screen.findByRole('table');
    expect(
      within(refreshedTable).getByText('Indie Music Festival'),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: /^past$/i }));
    expect(await screen.findByText(/no past events/i)).toBeInTheDocument();
  });

  it('prevents regular USER from initiating administrator listing requests and keeps Discover upcoming-only for ADMIN', async () => {
    setStoredToken('user-jwt');
    const requestedUrls: Array<{
      url?: string;
      params?: Record<string, unknown>;
    }> = [];
    let currentUser = REGULAR_USER;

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
          data: { success: true, message: 'OK', data: { user: currentUser } },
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
            data: { events: [], total: 0 },
          },
        };
      }

      throw new Error(`Unexpected request: ${config.url}`);
    };

    // Regular user visiting /admin sees Access denied and zero /events calls
    const userRender = renderAdminApp('/admin');
    expect(
      await screen.findByRole('heading', { name: /access denied/i }),
    ).toBeInTheDocument();
    expect(requestedUrls.filter((r) => r.url === '/events')).toHaveLength(0);
    userRender.unmount();

    // Admin visiting Discover (/) calls GET /events WITHOUT includePast=true
    requestedUrls.length = 0;
    currentUser = ADMIN_USER;
    setStoredToken('admin-jwt');
    renderAdminApp('/');
    expect(
      await screen.findByRole('heading', { name: /discover events/i }),
    ).toBeInTheDocument();

    await waitFor(() => {
      const discoverReq = requestedUrls.find((r) => r.url === '/events');
      expect(discoverReq).toBeDefined();
      expect(discoverReq?.params?.includePast).toBeUndefined();
    });
  });
});
