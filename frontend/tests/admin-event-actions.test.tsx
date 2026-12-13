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

function createNetworkAxiosError(
  config: InternalAxiosRequestConfig,
): AxiosError {
  return new AxiosError('Network Error', AxiosError.ERR_NETWORK, config);
}

function renderAdminPage() {
  return render(
    <MemoryRouter initialEntries={['/admin']}>
      <AuthProvider>
        <Routes>
          <Route element={<ProtectedRoute />}>
            <Route element={<AppLayout />}>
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

describe('Administrative Seat Addition (Phase 5D Cycle D)', () => {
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

  it('disables Add seats for past events, validates increment quantities, uses increment-only payload, applies authoritative backend availability, and updates Sold out tab naturally', async () => {
    const user = userEvent.setup();
    setStoredToken('admin-jwt');

    const soldOutUpcoming = makeEvent({
      id: '11111111-1111-4111-8111-111111111111',
      eventCode: 'EVT-SO-1',
      name: 'Startup Connect',
      startsAt: '2026-12-25T12:30:00.000Z',
      seatsAvailable: 0,
    });
    const pastEvent = makeEvent({
      id: '22222222-2222-4222-8222-222222222222',
      eventCode: 'EVT-PAST-1',
      name: 'Archive Summit',
      startsAt: '2026-12-01T12:30:00.000Z',
      seatsAvailable: 10,
    });
    const exactNowEvent = makeEvent({
      id: '33333333-3333-4333-8333-333333333333',
      eventCode: 'EVT-NOW-1',
      name: 'Exact Start Gala',
      startsAt: '2026-12-15T10:00:00.000Z',
      seatsAvailable: 5,
    });

    let currentEvents = [pastEvent, exactNowEvent, soldOutUpcoming];
    const addSeatsPayloads: Array<{
      url?: string;
      body: Record<string, unknown>;
    }> = [];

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
      if (config.url === '/events' && config.method === 'get') {
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: {
            success: true,
            message: 'OK',
            data: { events: currentEvents, total: currentEvents.length },
          },
        };
      }
      if (
        config.url === `/events/${soldOutUpcoming.id}/add-seats` &&
        config.method === 'post'
      ) {
        const body = JSON.parse(config.data as string) as Record<
          string,
          unknown
        >;
        addSeatsPayloads.push({ url: config.url, body });
        // Simulate concurrent booking reducing actual resulting availability to 48 instead of 50!
        const updated = { ...soldOutUpcoming, seatsAvailable: 48 };
        currentEvents = [pastEvent, exactNowEvent, updated];
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: {
            success: true,
            message: 'Seats added successfully.',
            data: {
              eventId: soldOutUpcoming.id,
              seatsAdded: 50,
              seatsAvailable: 48,
            },
          },
        };
      }
      throw new Error(`Unexpected request: ${config.method} ${config.url}`);
    };

    renderAdminPage();
    const table = await screen.findByRole('table');

    // Past event & exact-start event have Add seats disabled
    await user.click(
      within(table).getByRole('button', {
        name: /actions for archive summit/i,
      }),
    );
    const pastAddMenuItem = await screen.findByRole('menuitem', {
      name: /add seats/i,
    });
    expect(pastAddMenuItem).toHaveAttribute('aria-disabled', 'true');
    await user.keyboard('{Escape}');

    await user.click(
      within(table).getByRole('button', {
        name: /actions for exact start gala/i,
      }),
    );
    const exactNowMenuItem = await screen.findByRole('menuitem', {
      name: /add seats/i,
    });
    expect(exactNowMenuItem).toHaveAttribute('aria-disabled', 'true');
    await user.keyboard('{Escape}');

    // Switch to Sold out tab and preserve it
    await user.click(screen.getByRole('tab', { name: /^sold out$/i }));
    expect(
      within(screen.getByRole('table')).getByText('Startup Connect'),
    ).toBeInTheDocument();

    // Open Add seats for sold-out upcoming event
    await user.click(
      within(screen.getByRole('table')).getByRole('button', {
        name: /actions for startup connect/i,
      }),
    );
    await user.click(
      await screen.findByRole('menuitem', { name: /add seats/i }),
    );

    const dialog = await screen.findByRole('dialog');
    expect(
      within(dialog).getByRole('heading', { name: /add seats/i }),
    ).toBeInTheDocument();
    expect(within(dialog).getByText('EVT-SO-1')).toBeInTheDocument();

    const seatsInput = within(dialog).getByLabelText(/additional seats/i);
    const submitBtn = within(dialog).getByRole('button', {
      name: /^add seats$/i,
    });

    // Reject 0, negative, fractional, malformed, and integer overflow
    for (const invalidVal of ['0', '-5', '12.5', 'abc', '2147483648']) {
      await user.clear(seatsInput);
      await user.type(seatsInput, invalidVal);
      await user.click(submitBtn);
      expect(addSeatsPayloads).toHaveLength(0);
    }

    // Valid increment: 50 -> estimated resulting availability 50
    await user.clear(seatsInput);
    await user.type(seatsInput, '50');
    expect(
      within(dialog).getByTestId('add-seats-estimated-total'),
    ).toHaveTextContent('50');

    await user.click(submitBtn);

    await waitFor(() => {
      expect(addSeatsPayloads).toHaveLength(1);
    });
    expect(addSeatsPayloads[0].body).toEqual({ seats: 50 });

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(
      await screen.findByText(/seats added successfully/i),
    ).toBeInTheDocument();

    // Sold out tab stays selected, event disappears from Sold out, summary sold out becomes 0
    expect(screen.getByRole('tab', { name: /^sold out$/i })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.getByTestId('admin-summary-soldout')).toHaveTextContent('0');
    expect(
      await screen.findByText(/no sold-out upcoming events/i),
    ).toBeInTheDocument();

    // Switch to All events -> actual backend-returned 48 seats is shown (not estimate 50)
    await user.click(screen.getByRole('tab', { name: /^all events$/i }));
    expect(
      within(screen.getByRole('table')).getByText('48'),
    ).toBeInTheDocument();
  });

  it('prevents invalid seat addition if controlled clock reaches event start time while Add seats dialog is open (without timers)', async () => {
    const user = userEvent.setup();
    setStoredToken('admin-jwt');

    const upcoming = makeEvent({
      id: '44444444-4444-4444-8444-444444444444',
      eventCode: 'EVT-BOUNDARY',
      name: 'Boundary Concert',
      startsAt: '2026-12-15T10:05:00.000Z',
      seatsAvailable: 20,
    });
    let addSeatsPosts = 0;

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
      if (config.url === '/events' && config.method === 'get') {
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: {
            success: true,
            message: 'OK',
            data: { events: [upcoming], total: 1 },
          },
        };
      }
      if (config.url?.endsWith('/add-seats')) {
        addSeatsPosts += 1;
      }
      throw new Error(`Unexpected request: ${config.method} ${config.url}`);
    };

    renderAdminPage();
    const table = await screen.findByRole('table');

    await user.click(
      within(table).getByRole('button', {
        name: /actions for boundary concert/i,
      }),
    );
    await user.click(
      await screen.findByRole('menuitem', { name: /add seats/i }),
    );
    const dialog = await screen.findByRole('dialog');

    await user.type(within(dialog).getByLabelText(/additional seats/i), '10');

    // Advance controlled Date clock to exact start instant (no production timers)
    vi.setSystemTime(new Date('2026-12-15T10:05:00.000Z'));

    await user.click(
      within(dialog).getByRole('button', { name: /^add seats$/i }),
    );

    expect(
      await within(dialog).findByText(/already started/i),
    ).toBeInTheDocument();
    expect(addSeatsPosts).toBe(0);
  });

  it('handles SEAT_CAPACITY_LIMIT_EXCEEDED, confirmed add-seats with failed refresh, and ambiguous network failure without automatic retry', async () => {
    const user = userEvent.setup();
    setStoredToken('admin-jwt');

    const evt = makeEvent({
      id: '55555555-5555-4555-8555-555555555555',
      eventCode: 'EVT-CAP',
      name: 'Capacity Test Event',
      startsAt: '2027-01-15T12:30:00.000Z',
      seatsAvailable: 100,
    });

    let addSeatsAttempts = 0;
    let mode: 'capacity_error' | 'network_uncertain' | 'succeed_refresh_fail' =
      'capacity_error';
    let currentSeats = 100;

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
      if (config.url === '/events' && config.method === 'get') {
        if (mode === 'succeed_refresh_fail' && addSeatsAttempts >= 3) {
          throw createNetworkAxiosError(config);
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
              events: [{ ...evt, seatsAvailable: currentSeats }],
              total: 1,
            },
          },
        };
      }
      if (
        config.url === `/events/${evt.id}/add-seats` &&
        config.method === 'post'
      ) {
        addSeatsAttempts += 1;
        if (mode === 'capacity_error') {
          throw createHttpAxiosError(
            409,
            'SEAT_CAPACITY_LIMIT_EXCEEDED',
            'Adding seats would exceed the maximum supported event seat capacity.',
            config,
          );
        }
        if (mode === 'network_uncertain') {
          currentSeats = 125;
          throw createNetworkAxiosError(config);
        }
        currentSeats = 150;
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: {
            success: true,
            message: 'Seats added successfully.',
            data: { eventId: evt.id, seatsAdded: 25, seatsAvailable: 150 },
          },
        };
      }
      throw new Error(`Unexpected request: ${config.method} ${config.url}`);
    };

    renderAdminPage();
    const table = await screen.findByRole('table');

    await user.click(
      within(table).getByRole('button', {
        name: /actions for capacity test event/i,
      }),
    );
    await user.click(
      await screen.findByRole('menuitem', { name: /add seats/i }),
    );
    const dialog = await screen.findByRole('dialog');

    // 1. Capacity conflict -> displays backend error, keeps current seats at 100
    await user.type(within(dialog).getByLabelText(/additional seats/i), '10');
    await user.click(
      within(dialog).getByRole('button', { name: /^add seats$/i }),
    );
    expect(
      await within(dialog).findByText(
        /exceed the maximum supported event seat capacity/i,
      ),
    ).toBeInTheDocument();
    expect(addSeatsAttempts).toBe(1);

    // 2. Network uncertainty -> no auto retry, refreshes availability, locks immediate duplicate submit
    mode = 'network_uncertain';
    await user.click(
      within(dialog).getByRole('button', { name: /^add seats$/i }),
    );
    await waitFor(() => {
      expect(addSeatsAttempts).toBe(2);
    });
    expect(
      await within(dialog).findByText(/could not be confirmed/i),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole('button', { name: /^add seats$/i }),
    ).toBeDisabled();

    // Deliberate user acknowledgement unlocks submission
    await user.click(
      within(dialog).getByRole('button', {
        name: /acknowledge.*allow another/i,
      }),
    );
    expect(
      within(dialog).getByRole('button', { name: /^add seats$/i }),
    ).toBeEnabled();

    // 3. Succeeds while subsequent refresh fails -> stays successful with refresh warning
    mode = 'succeed_refresh_fail';
    const seatsInput = within(dialog).getByLabelText(/additional seats/i);
    await user.clear(seatsInput);
    await user.type(seatsInput, '25');
    await user.click(
      within(dialog).getByRole('button', { name: /^add seats$/i }),
    );

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(
      await screen.findByText(
        /seats added successfully, but the event list could not be refreshed/i,
      ),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole('table')).getByText('150'),
    ).toBeInTheDocument();
  });
});

describe('Administrator Event Deletion & Confirmation (Phase 5D Cycle D)', () => {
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

  it('opens Delete confirmation dialog, allows Keep event without mutation, confirms deletion without data property, and handles 409 EVENT_HAS_ACTIVE_BOOKINGS without optimistic removal', async () => {
    const user = userEvent.setup();
    setStoredToken('admin-jwt');

    const bookedUpcoming = makeEvent({
      id: '66666666-6666-4666-8666-666666666666',
      eventCode: 'EVT-BOOKED',
      name: 'Booked Upcoming Concert',
      startsAt: '2027-01-10T12:30:00.000Z',
      seatsAvailable: 10,
    });
    const pastEvent = makeEvent({
      id: '77777777-7777-4777-8777-777777777777',
      eventCode: 'EVT-PAST-DEL',
      name: 'Past Historical Event',
      startsAt: '2026-12-01T12:30:00.000Z',
      seatsAvailable: 0,
    });

    let currentEvents = [pastEvent, bookedUpcoming];
    const deleteCalls: string[] = [];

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
      if (config.url === '/events' && config.method === 'get') {
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: {
            success: true,
            message: 'OK',
            data: { events: currentEvents, total: currentEvents.length },
          },
        };
      }
      if (
        config.url === `/events/${bookedUpcoming.id}` &&
        config.method === 'delete'
      ) {
        deleteCalls.push(config.url);
        throw createHttpAxiosError(
          409,
          'EVENT_HAS_ACTIVE_BOOKINGS',
          'Event cannot be deleted because confirmed bookings exist.',
          config,
        );
      }
      if (
        config.url === `/events/${pastEvent.id}` &&
        config.method === 'delete'
      ) {
        deleteCalls.push(config.url);
        currentEvents = [bookedUpcoming];
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: {
            success: true,
            message: 'Event deleted successfully.',
          },
        };
      }
      throw new Error(`Unexpected request: ${config.method} ${config.url}`);
    };

    renderAdminPage();
    const table = await screen.findByRole('table');

    // Keep event closes dialog with zero DELETE requests
    await user.click(
      within(table).getByRole('button', {
        name: /actions for booked upcoming concert/i,
      }),
    );
    await user.click(
      await screen.findByRole('menuitem', { name: /delete event/i }),
    );
    let dialog = await screen.findByRole('dialog');
    expect(
      within(dialog).getByRole('heading', { name: /delete this event\?/i }),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText(/historical booking records will be preserved/i),
    ).toBeInTheDocument();

    const keepBtn = within(dialog).getByRole('button', { name: /keep event/i });
    expect(keepBtn).toHaveFocus();
    await user.click(keepBtn);
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(deleteCalls).toHaveLength(0);

    // Attempt deleting upcoming event with confirmed bookings -> 409 EVENT_HAS_ACTIVE_BOOKINGS, event remains visible
    await user.click(
      within(screen.getByRole('table')).getByRole('button', {
        name: /actions for booked upcoming concert/i,
      }),
    );
    await user.click(
      await screen.findByRole('menuitem', { name: /delete event/i }),
    );
    dialog = await screen.findByRole('dialog');
    await user.click(
      within(dialog).getByRole('button', { name: /^delete event$/i }),
    );

    expect(
      await within(dialog).findByText(
        /confirmed bookings and cannot currently be deleted/i,
      ),
    ).toBeInTheDocument();
    await user.click(
      within(dialog).getByRole('button', { name: /keep event/i }),
    );
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(
      within(screen.getByRole('table')).getByText('Booked Upcoming Concert'),
    ).toBeInTheDocument();

    // Delete past event -> 200 without data property, removed & summary updated
    await user.click(
      within(screen.getByRole('table')).getByRole('button', {
        name: /actions for past historical event/i,
      }),
    );
    await user.click(
      await screen.findByRole('menuitem', { name: /delete event/i }),
    );
    dialog = await screen.findByRole('dialog');
    await user.click(
      within(dialog).getByRole('button', { name: /^delete event$/i }),
    );

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(
      await screen.findByText(/event deleted successfully/i),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole('table')).queryByText('Past Historical Event'),
    ).not.toBeInTheDocument();
    expect(screen.getByTestId('admin-summary-total')).toHaveTextContent('1');
    expect(screen.getByTestId('admin-summary-past')).toHaveTextContent('0');
  });

  it('verifies ambiguous deletion outcome using unfiltered administrator listing without automatic retry', async () => {
    const user = userEvent.setup();
    setStoredToken('admin-jwt');

    const target = makeEvent({
      id: '88888888-8888-4888-8888-888888888888',
      eventCode: 'EVT-UNCERTAIN-DEL',
      name: 'Uncertain Delete Event',
    });

    let deleteAttempts = 0;
    let unfilteredChecks = 0;
    let searchChecks = 0;
    let eventStillExists = true;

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
      if (config.url === '/events' && config.method === 'get') {
        unfilteredChecks += 1;
        const events = eventStillExists ? [target] : [];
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
      if (config.url === '/events/search' && config.method === 'get') {
        searchChecks += 1;
        const events = eventStillExists ? [target] : [];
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
      if (config.url === `/events/${target.id}` && config.method === 'delete') {
        deleteAttempts += 1;
        eventStillExists = false; // Deleted on server, but network drops before response
        throw createNetworkAxiosError(config);
      }
      throw new Error(`Unexpected request: ${config.method} ${config.url}`);
    };

    renderAdminPage();
    await screen.findByRole('table');

    // Apply a filter so search endpoint is active
    await user.type(
      screen.getByLabelText(/search events by name/i),
      'Uncertain',
    );
    await waitFor(() => {
      expect(searchChecks).toBeGreaterThanOrEqual(1);
    });

    const unfilteredBeforeDelete = unfilteredChecks;
    await user.click(
      within(screen.getByRole('table')).getByRole('button', {
        name: /actions for uncertain delete event/i,
      }),
    );
    await user.click(
      await screen.findByRole('menuitem', { name: /delete event/i }),
    );
    const dialog = await screen.findByRole('dialog');
    await user.click(
      within(dialog).getByRole('button', { name: /^delete event$/i }),
    );

    await waitFor(() => {
      expect(deleteAttempts).toBe(1);
    });
    expect(
      await within(dialog).findByText(/could not confirm.*deletion/i),
    ).toBeInTheDocument();
    // Checked using unfiltered administrator listing, never retried automatically
    expect(unfilteredChecks).toBeGreaterThan(unfilteredBeforeDelete);
    expect(deleteAttempts).toBe(1);
    expect(
      within(dialog).getByText(/no longer appears in the active event list/i),
    ).toBeInTheDocument();
  });
});
