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
        error: { code, message, ...(details ? { details } : {}) },
      },
    },
  );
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

describe('Administrator Event Creation Form & Validation (Phase 5D Cycle B)', () => {
  let originalAdapter: AxiosAdapter | undefined;

  beforeEach(() => {
    window.sessionStorage.clear();
    originalAdapter = apiClient.defaults.adapter as AxiosAdapter | undefined;
    vi.useFakeTimers({
      toFake: ['Date'],
      now: new Date('2026-12-15T10:00:00.000Z'), // 2026-12-15 15:30 IST
    });
  });

  afterEach(() => {
    apiClient.defaults.adapter = originalAdapter;
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('opens Create event dialog, validates required fields, numeric bounds, past/current start times, and invalid calendar dates', async () => {
    const user = userEvent.setup();
    setStoredToken('admin-jwt');
    let postCount = 0;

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
            data: { events: [makeEvent()], total: 1 },
          },
        };
      }
      if (config.url === '/events' && config.method === 'post') {
        postCount += 1;
      }
      throw new Error(`Unexpected request: ${config.method} ${config.url}`);
    };

    renderAdminPage();
    expect(await screen.findByRole('table')).toBeInTheDocument();

    await user.click(
      screen.getAllByRole('button', { name: /create event/i })[0],
    );
    const dialog = await screen.findByRole('dialog');
    expect(
      within(dialog).getByRole('heading', { name: /create event/i }),
    ).toBeInTheDocument();

    // Event code is pre-filled from active events (EVT-001 -> EVT-002); clearing it verifies required validation
    const codeInput = within(dialog).getByLabelText(/event code/i);
    expect(codeInput).toHaveValue('EVT-002');
    await user.clear(codeInput);

    // Submit empty form -> required field errors
    await user.click(
      within(dialog).getByRole('button', { name: /^create event$/i }),
    );
    expect(
      await within(dialog).findByText(/event code is required/i),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText(/event name is required/i),
    ).toBeInTheDocument();
    expect(postCount).toBe(0);

    // Fill invalid values: negative price, fractional seats, past date
    await user.type(codeInput, 'evt-010');
    await user.type(within(dialog).getByLabelText(/event name/i), 'Test Event');
    await user.type(within(dialog).getByLabelText(/category/i), 'Comedy');
    await user.type(within(dialog).getByLabelText(/venue/i), 'City Hall');
    await user.type(within(dialog).getByLabelText(/event date/i), '2026-12-10');
    await user.type(within(dialog).getByLabelText(/event time/i), '18:00');
    await user.type(within(dialog).getByLabelText(/ticket price/i), '-50');
    await user.type(
      within(dialog).getByLabelText(/initial available seats/i),
      '10.5',
    );

    await user.click(
      within(dialog).getByRole('button', { name: /^create event$/i }),
    );
    expect(
      within(dialog).getByText(/date and time must be in the future/i),
    ).toBeInTheDocument();
    expect(within(dialog).getByText(/cannot be negative/i)).toBeInTheDocument();
    expect(
      within(dialog).getByText(/must be a whole number/i),
    ).toBeInTheDocument();

    // Check excessive price precision, negative seats, integer overflow, and exact current instant
    const priceInput = within(dialog).getByLabelText(/ticket price/i);
    const seatsInput = within(dialog).getByLabelText(
      /initial available seats/i,
    );
    const dateInput = within(dialog).getByLabelText(/event date/i);
    const timeInput = within(dialog).getByLabelText(/event time/i);

    await user.clear(priceInput);
    await user.type(priceInput, '12.345');
    await user.clear(seatsInput);
    await user.type(seatsInput, '-1');
    await user.clear(dateInput);
    await user.type(dateInput, '2026-12-15');
    await user.clear(timeInput);
    await user.type(timeInput, '15:30'); // Exact current instant (10:00 UTC = 15:30 IST)

    await user.click(
      within(dialog).getByRole('button', { name: /^create event$/i }),
    );
    expect(
      within(dialog).getByText(/at most two decimal places/i),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText(/greater than or equal to 0/i),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText(/date and time must be in the future/i),
    ).toBeInTheDocument();

    // Integer overflow on seatsAvailable (> 2147483647)
    await user.clear(seatsInput);
    await user.type(seatsInput, '2147483648');
    await user.click(
      within(dialog).getByRole('button', { name: /^create event$/i }),
    );
    expect(
      within(dialog).getByText(/exceeds the supported integer/i),
    ).toBeInTheDocument();
    expect(postCount).toBe(0);
  });

  it('submits verified create payload with normalized eventCode, local-to-UTC startsAt, numeric ticketPrice, free & zero-seat support, and preserves filters and selected tab', async () => {
    const user = userEvent.setup();
    setStoredToken('admin-jwt');

    const initialEvents = [
      makeEvent({
        id: 'evt-up-1',
        eventCode: 'EVT-UP-1',
        name: 'Upcoming Summit',
        startsAt: '2026-12-20T12:30:00.000Z',
        seatsAvailable: 100,
      }),
      makeEvent({
        id: 'evt-past-1',
        eventCode: 'EVT-PAST-1',
        name: 'Past Summit',
        startsAt: '2026-12-01T12:30:00.000Z',
        seatsAvailable: 20,
      }),
    ];
    let currentEvents = [...initialEvents];
    const postedPayloads: Array<Record<string, unknown>> = [];
    const searchCalls: Array<Record<string, unknown>> = [];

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
      if (config.url === '/events/search' && config.method === 'get') {
        searchCalls.push((config.params ?? {}) as Record<string, unknown>);
        const filtered = currentEvents.filter((e) =>
          e.name.toLowerCase().includes('summit'),
        );
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: {
            success: true,
            message: 'OK',
            data: { events: filtered, total: filtered.length },
          },
        };
      }
      if (config.url === '/events' && config.method === 'post') {
        const body = JSON.parse(config.data as string) as Record<
          string,
          unknown
        >;
        postedPayloads.push(body);
        const created = makeEvent({
          id: 'evt-new-free',
          eventCode: body.eventCode as string,
          name: body.name as string,
          venue: body.venue as string,
          category: body.category as string,
          startsAt: body.startsAt as string,
          ticketPrice: '0.00',
          seatsAvailable: body.seatsAvailable as number,
        });
        currentEvents = [...currentEvents, created];
        return {
          status: 201,
          statusText: 'Created',
          headers: {},
          config,
          data: {
            success: true,
            message: 'Event created successfully.',
            data: { event: created },
          },
        };
      }
      throw new Error(`Unexpected request: ${config.method} ${config.url}`);
    };

    renderAdminPage();
    expect(await screen.findByRole('table')).toBeInTheDocument();

    // Activate search filter & Upcoming tab before creating
    await user.type(screen.getByLabelText(/search events by name/i), 'Summit');
    await waitFor(() => {
      expect(searchCalls.length).toBeGreaterThanOrEqual(1);
    });
    await user.click(screen.getByRole('tab', { name: /^upcoming$/i }));
    expect(screen.getByRole('tab', { name: /^upcoming$/i })).toHaveAttribute(
      'aria-selected',
      'true',
    );

    // Create a free, zero-seat event with an arbitrary new category
    await user.click(
      screen.getAllByRole('button', { name: /create event/i })[0],
    );
    const dialog = await screen.findByRole('dialog');

    const codeInput = within(dialog).getByLabelText(/event code/i);
    await user.clear(codeInput);
    await user.type(codeInput, '  evt-free-0  ');
    await user.type(
      within(dialog).getByLabelText(/event name/i),
      'Community Showcase',
    );
    await user.type(within(dialog).getByLabelText(/category/i), 'Standup');
    await user.type(within(dialog).getByLabelText(/venue/i), 'Sabarmati Hall');
    await user.type(within(dialog).getByLabelText(/event date/i), '2027-06-15');
    await user.type(within(dialog).getByLabelText(/event time/i), '18:00');
    await user.type(within(dialog).getByLabelText(/ticket price/i), '0');
    await user.type(
      within(dialog).getByLabelText(/initial available seats/i),
      '0',
    );

    await user.click(
      within(dialog).getByRole('button', { name: /^create event$/i }),
    );

    await waitFor(() => {
      expect(postedPayloads).toHaveLength(1);
    });

    // Exact verified POST payload (no extra fields, numeric price/seats, local 18:00 IST -> 12:30Z)
    expect(postedPayloads[0]).toEqual({
      eventCode: 'EVT-FREE-0',
      name: 'Community Showcase',
      venue: 'Sabarmati Hall',
      category: 'Standup',
      startsAt: '2027-06-15T12:30:00.000Z',
      ticketPrice: 0,
      seatsAvailable: 0,
    });
    expect(typeof postedPayloads[0].ticketPrice).toBe('number');
    expect(typeof postedPayloads[0].seatsAvailable).toBe('number');

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(
      await screen.findByText(/event created successfully/i),
    ).toBeInTheDocument();

    // Selected tab and active search remain preserved, while unfiltered summary updates to include the new event
    expect(screen.getByRole('tab', { name: /^upcoming$/i })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.getByLabelText(/search events by name/i)).toHaveValue(
      'Summit',
    );
    expect(screen.getByTestId('admin-summary-total')).toHaveTextContent('3');
    expect(screen.getByTestId('admin-summary-upcoming')).toHaveTextContent('2');
    expect(screen.getByTestId('admin-summary-soldout')).toHaveTextContent('1');

    // Newly created event did NOT match 'Summit' search so it isn't forced into filtered table
    expect(
      within(screen.getByRole('table')).queryByText('Community Showcase'),
    ).not.toBeInTheDocument();
  });

  it('handles duplicate eventCode errors without losing form values and prevents duplicate submissions while pending', async () => {
    const user = userEvent.setup();
    setStoredToken('admin-jwt');

    let postCalls = 0;
    let resolveDeferredPost!: () => void;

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
            data: { events: [makeEvent()], total: 1 },
          },
        };
      }
      if (config.url === '/events' && config.method === 'post') {
        postCalls += 1;
        if (postCalls === 1) {
          throw createHttpAxiosError(
            409,
            'EVENT_CODE_ALREADY_EXISTS',
            'An event with this event code already exists.',
            config,
          );
        }
        await new Promise<void>((resolve) => {
          resolveDeferredPost = resolve;
        });
        return {
          status: 201,
          statusText: 'Created',
          headers: {},
          config,
          data: {
            success: true,
            message: 'Event created successfully.',
            data: {
              event: makeEvent({ id: 'evt-created', eventCode: 'EVT-999' }),
            },
          },
        };
      }
      throw new Error(`Unexpected request: ${config.method} ${config.url}`);
    };

    renderAdminPage();
    expect(await screen.findByRole('table')).toBeInTheDocument();

    await user.click(
      screen.getAllByRole('button', { name: /create event/i })[0],
    );
    const dialog = await screen.findByRole('dialog');

    const initialCodeInput = within(dialog).getByLabelText(/event code/i);
    await user.clear(initialCodeInput);
    await user.type(initialCodeInput, 'EVT-001');
    await user.type(
      within(dialog).getByLabelText(/event name/i),
      'Duplicate Code Event',
    );
    await user.type(within(dialog).getByLabelText(/category/i), 'Concert');
    await user.type(within(dialog).getByLabelText(/venue/i), 'Main Arena');
    await user.type(within(dialog).getByLabelText(/event date/i), '2027-06-15');
    await user.type(within(dialog).getByLabelText(/event time/i), '18:00');
    await user.type(within(dialog).getByLabelText(/ticket price/i), '999.50');
    await user.type(
      within(dialog).getByLabelText(/initial available seats/i),
      '50',
    );

    const submitButton = within(dialog).getByRole('button', {
      name: /^create event$/i,
    });
    await user.click(submitButton);

    // Duplicate code error shown, dialog stays open, and entered values are preserved
    expect(
      await within(dialog).findByText(
        /an event with this event code already exists/i,
      ),
    ).toBeInTheDocument();
    expect(within(dialog).getByLabelText(/event name/i)).toHaveValue(
      'Duplicate Code Event',
    );
    expect(within(dialog).getByLabelText(/venue/i)).toHaveValue('Main Arena');

    // Change code and attempt rapid double submission
    const codeInput = within(dialog).getByLabelText(/event code/i);
    await user.clear(codeInput);
    await user.type(codeInput, 'EVT-999');

    await user.dblClick(submitButton);
    await waitFor(() => {
      expect(postCalls).toBe(2);
    });
    expect(submitButton).toBeDisabled();

    resolveDeferredPost();
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });

  it('auto-generates the next sequential EVT-XXX event code from unfiltered events (including past events and during filtered search), allows admin override, and defaults to EVT-001 when empty', async () => {
    const user = userEvent.setup();
    setStoredToken('admin-jwt');

    let currentEvents: EventItem[] = [
      makeEvent({
        id: 'evt-2',
        eventCode: 'EVT-002',
        name: 'Filtered Concert',
        startsAt: '2026-12-20T12:30:00.000Z',
      }),
      makeEvent({
        id: 'evt-8',
        eventCode: 'EVT-008',
        name: 'Past Workshop',
        startsAt: '2026-12-01T12:30:00.000Z',
      }),
    ];
    const postedPayloads: Array<Record<string, unknown>> = [];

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
      if (config.url === '/events/search' && config.method === 'get') {
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: {
            success: true,
            message: 'OK',
            data: { events: [currentEvents[0]], total: 1 },
          },
        };
      }
      if (config.url === '/events' && config.method === 'post') {
        const body = JSON.parse(config.data as string) as Record<
          string,
          unknown
        >;
        postedPayloads.push(body);
        const created = makeEvent({
          id: `evt-${postedPayloads.length + 10}`,
          eventCode: body.eventCode as string,
          name: body.name as string,
        });
        currentEvents = [...currentEvents, created];
        return {
          status: 201,
          statusText: 'Created',
          headers: {},
          config,
          data: {
            success: true,
            message: 'Event created successfully.',
            data: { event: created },
          },
        };
      }
      throw new Error(`Unexpected request: ${config.method} ${config.url}`);
    };

    renderAdminPage();
    await screen.findByRole('table');

    // Filter down to only EVT-002; EVT-008 is excluded from filtered table
    await user.type(
      screen.getByLabelText(/search events by name/i),
      'Filtered',
    );
    await waitFor(() => {
      expect(
        within(screen.getByRole('table')).queryByText('Past Workshop'),
      ).not.toBeInTheDocument();
    });

    // Open Create event -> pre-fills EVT-009 (computed from unfiltered collection including past EVT-008)
    await user.click(
      screen.getAllByRole('button', { name: /create event/i })[0],
    );
    let dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByLabelText(/event code/i)).toHaveValue('EVT-009');

    // Submit directly using the auto-generated EVT-009
    await user.type(
      within(dialog).getByLabelText(/event name/i),
      'Auto Code Gala',
    );
    await user.type(within(dialog).getByLabelText(/category/i), 'Concert');
    await user.type(within(dialog).getByLabelText(/venue/i), 'Grand Hall');
    await user.type(within(dialog).getByLabelText(/event date/i), '2027-06-15');
    await user.type(within(dialog).getByLabelText(/event time/i), '18:00');
    await user.type(within(dialog).getByLabelText(/ticket price/i), '500');
    await user.type(
      within(dialog).getByLabelText(/initial available seats/i),
      '50',
    );
    await user.click(
      within(dialog).getByRole('button', { name: /^create event$/i }),
    );

    await waitFor(() => {
      expect(postedPayloads).toHaveLength(1);
    });
    expect(postedPayloads[0].eventCode).toBe('EVT-009');
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    // Open Create event again -> now pre-fills EVT-010, and admin can override it to a custom code
    await user.click(
      screen.getAllByRole('button', { name: /create event/i })[0],
    );
    dialog = await screen.findByRole('dialog');
    const codeInput = within(dialog).getByLabelText(/event code/i);
    expect(codeInput).toHaveValue('EVT-010');

    await user.clear(codeInput);
    await user.type(codeInput, 'custom-2027');
    await user.type(
      within(dialog).getByLabelText(/event name/i),
      'Custom Code Gala',
    );
    await user.type(within(dialog).getByLabelText(/category/i), 'Concert');
    await user.type(within(dialog).getByLabelText(/venue/i), 'Grand Hall');
    await user.type(within(dialog).getByLabelText(/event date/i), '2027-06-20');
    await user.type(within(dialog).getByLabelText(/event time/i), '18:00');
    await user.type(within(dialog).getByLabelText(/ticket price/i), '250');
    await user.type(
      within(dialog).getByLabelText(/initial available seats/i),
      '30',
    );
    await user.click(
      within(dialog).getByRole('button', { name: /^create event$/i }),
    );

    await waitFor(() => {
      expect(postedPayloads).toHaveLength(2);
    });
    expect(postedPayloads[1].eventCode).toBe('CUSTOM-2027');
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    // When active event list becomes empty, Create event pre-fills EVT-001
    currentEvents = [];
    await user.click(
      screen.getByRole('button', { name: /clear search query/i }),
    );
    await waitFor(() => {
      expect(screen.getByText(/no active event records/i)).toBeInTheDocument();
    });
    await user.click(
      screen.getAllByRole('button', { name: /create event/i })[0],
    );
    dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByLabelText(/event code/i)).toHaveValue('EVT-001');
  });
});

describe('Administrator Event Editing & Rescheduling (Phase 5D Cycle C)', () => {
  let originalAdapter: AxiosAdapter | undefined;

  beforeEach(() => {
    window.sessionStorage.clear();
    originalAdapter = apiClient.defaults.adapter as AxiosAdapter | undefined;
    vi.useFakeTimers({
      toFake: ['Date'],
      now: new Date('2026-12-15T10:00:00.000Z'), // 2026-12-15 15:30 IST
    });
  });

  afterEach(() => {
    apiClient.defaults.adapter = originalAdapter;
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('prepopulates local date/time from UTC, disables Save changes when unchanged, keeps seats read-only, and sends changed-fields-only PUT payload', async () => {
    const user = userEvent.setup();
    setStoredToken('admin-jwt');

    const initialEvent = makeEvent({
      id: 'evt-edit-1',
      eventCode: 'EVT-EDIT-1',
      name: 'Indie Music Festival',
      venue: 'Old Amphitheatre',
      category: 'Concert',
      startsAt: '2027-06-15T12:30:45.123Z', // 15 Jun 2027, 18:00:45.123 IST
      ticketPrice: '999.50',
      seatsAvailable: 149,
    });

    let currentEvents = [initialEvent];
    const putCalls: Array<{ url?: string; body: Record<string, unknown> }> = [];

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
        config.url === `/events/${initialEvent.id}` &&
        config.method === 'put'
      ) {
        const body = JSON.parse(config.data as string) as Record<
          string,
          unknown
        >;
        putCalls.push({ url: config.url, body });
        const updated: EventItem = {
          ...initialEvent,
          venue: (body.venue as string | undefined) ?? initialEvent.venue,
          updatedAt: '2026-12-15T10:05:00.000Z',
        };
        currentEvents = [updated];
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: {
            success: true,
            message: 'Event updated successfully.',
            data: { event: updated },
          },
        };
      }
      throw new Error(`Unexpected request: ${config.method} ${config.url}`);
    };

    renderAdminPage();
    const table = await screen.findByRole('table');

    const actionsBtn = within(table).getByRole('button', {
      name: /actions for indie music festival/i,
    });
    await user.click(actionsBtn);
    await user.click(
      await screen.findByRole('menuitem', { name: /edit event/i }),
    );

    const dialog = await screen.findByRole('dialog');
    expect(
      within(dialog).getByRole('heading', { name: /edit event/i }),
    ).toBeInTheDocument();

    // Prepopulated local values (18:00 IST, not 12:30 UTC!)
    expect(within(dialog).getByLabelText(/event code/i)).toHaveValue(
      'EVT-EDIT-1',
    );
    expect(within(dialog).getByLabelText(/event name/i)).toHaveValue(
      'Indie Music Festival',
    );
    expect(within(dialog).getByLabelText(/category/i)).toHaveValue('Concert');
    expect(within(dialog).getByLabelText(/venue/i)).toHaveValue(
      'Old Amphitheatre',
    );
    expect(within(dialog).getByLabelText(/event date/i)).toHaveValue(
      '2027-06-15',
    );
    expect(within(dialog).getByLabelText(/event time/i)).toHaveValue('18:00');
    expect(within(dialog).getByLabelText(/ticket price/i)).toHaveValue(
      '999.50',
    );

    // Available seats read-only and cannot be directly edited
    const seatsReadonly = within(dialog).getByLabelText(/available seats/i);
    expect(seatsReadonly).toHaveAttribute('readonly');
    expect(
      within(dialog).getByText(/managed separately through add seats/i),
    ).toBeInTheDocument();

    // Unchanged form cannot be submitted
    const saveBtn = within(dialog).getByRole('button', {
      name: /save changes/i,
    });
    expect(saveBtn).toBeDisabled();

    // Changing time then restoring original displayed value keeps form unchanged and omits startsAt
    const timeInput = within(dialog).getByLabelText(/event time/i);
    await user.clear(timeInput);
    await user.type(timeInput, '19:00');
    expect(saveBtn).toBeEnabled();
    await user.clear(timeInput);
    await user.type(timeInput, '18:00');
    expect(saveBtn).toBeDisabled();

    // Change only venue -> sends { venue } only (no startsAt, no seatsAvailable, no id/timestamps)
    const venueInput = within(dialog).getByLabelText(/venue/i);
    await user.clear(venueInput);
    await user.type(venueInput, 'Gandhinagar');
    expect(saveBtn).toBeEnabled();
    await user.click(saveBtn);

    await waitFor(() => {
      expect(putCalls).toHaveLength(1);
    });
    expect(putCalls[0].body).toEqual({ venue: 'Gandhinagar' });
    expect(putCalls[0].body).not.toHaveProperty('seatsAvailable');
    expect(putCalls[0].body).not.toHaveProperty('startsAt');
    expect(putCalls[0].body).not.toHaveProperty('id');

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(
      await screen.findByText(/event updated successfully/i),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole('table')).getByText('Gandhinagar'),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole('table')).getByText('149'),
    ).toBeInTheDocument();
  });

  it('allows editing past event descriptive fields while omitting historical startsAt and preserving seconds/ms, and allows rescheduling past events to future while rejecting past reschedules', async () => {
    const user = userEvent.setup();
    setStoredToken('admin-jwt');

    const pastEvent = makeEvent({
      id: 'evt-past-edit',
      eventCode: 'EVT-PAST-E1',
      name: 'Archive Design Talk',
      venue: 'Studio A',
      category: 'Workshop',
      startsAt: '2026-12-01T12:30:45.123Z', // 1 Dec 2026, 18:00:45.123 IST (past)
      ticketPrice: '500.00',
      seatsAvailable: 12,
    });

    let currentEvents = [pastEvent];
    const putPayloads: Array<Record<string, unknown>> = [];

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
      if (config.url === `/events/${pastEvent.id}` && config.method === 'put') {
        const body = JSON.parse(config.data as string) as Record<
          string,
          unknown
        >;
        putPayloads.push(body);
        const updated: EventItem = {
          ...currentEvents[0],
          ...(typeof body.name === 'string' ? { name: body.name } : {}),
          ...(typeof body.startsAt === 'string'
            ? { startsAt: body.startsAt }
            : {}),
        };
        currentEvents = [updated];
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: {
            success: true,
            message: 'Event updated successfully.',
            data: { event: updated },
          },
        };
      }
      throw new Error(`Unexpected request: ${config.method} ${config.url}`);
    };

    renderAdminPage();
    await screen.findByRole('table');

    // Switch to Past tab and preserve it across edits
    await user.click(screen.getByRole('tab', { name: /^past$/i }));
    expect(screen.getByRole('tab', { name: /^past$/i })).toHaveAttribute(
      'aria-selected',
      'true',
    );

    // Edit past event name without changing historical startsAt
    await user.click(
      within(screen.getByRole('table')).getByRole('button', {
        name: /actions for archive design talk/i,
      }),
    );
    await user.click(
      await screen.findByRole('menuitem', { name: /edit event/i }),
    );
    let dialog = await screen.findByRole('dialog');

    const nameInput = within(dialog).getByLabelText(/event name/i);
    await user.clear(nameInput);
    await user.type(nameInput, 'Archive Design Talk (Updated)');
    await user.click(
      within(dialog).getByRole('button', { name: /save changes/i }),
    );

    await waitFor(() => {
      expect(putPayloads).toHaveLength(1);
    });
    expect(putPayloads[0]).toEqual({ name: 'Archive Design Talk (Updated)' });
    expect(putPayloads[0]).not.toHaveProperty('startsAt');

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    // Still on Past tab, historical timestamp precision preserved
    expect(screen.getByRole('tab', { name: /^past$/i })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(currentEvents[0].startsAt).toBe('2026-12-01T12:30:45.123Z');

    // Open Edit again: attempt past reschedule & exact-current-instant reschedule -> rejected client-side
    await user.click(
      within(screen.getByRole('table')).getByRole('button', {
        name: /actions for archive design talk \(updated\)/i,
      }),
    );
    await user.click(
      await screen.findByRole('menuitem', { name: /edit event/i }),
    );
    dialog = await screen.findByRole('dialog');

    const dateInput = within(dialog).getByLabelText(/event date/i);
    const timeInput = within(dialog).getByLabelText(/event time/i);

    await user.clear(dateInput);
    await user.type(dateInput, '2026-12-10');
    await user.click(
      within(dialog).getByRole('button', { name: /save changes/i }),
    );
    expect(
      await within(dialog).findByText(
        /new date and time must be in the future/i,
      ),
    ).toBeInTheDocument();
    expect(putPayloads).toHaveLength(1);

    // Exact current instant (2026-12-15 15:30 IST) -> rejected
    await user.clear(dateInput);
    await user.type(dateInput, '2026-12-15');
    await user.clear(timeInput);
    await user.type(timeInput, '15:30');
    await user.click(
      within(dialog).getByRole('button', { name: /save changes/i }),
    );
    expect(
      await within(dialog).findByText(
        /new date and time must be in the future/i,
      ),
    ).toBeInTheDocument();
    expect(putPayloads).toHaveLength(1);

    // Reschedule past event to a valid future date -> succeeds and moves from Past to Upcoming!
    await user.clear(dateInput);
    await user.type(dateInput, '2027-04-01');
    await user.clear(timeInput);
    await user.type(timeInput, '18:00');
    await user.click(
      within(dialog).getByRole('button', { name: /save changes/i }),
    );

    await waitFor(() => {
      expect(putPayloads).toHaveLength(2);
    });
    expect(putPayloads[1]).toEqual({ startsAt: '2027-04-01T12:30:00.000Z' });

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    // Past tab stays selected and now shows No past events since the event moved to Upcoming
    expect(screen.getByRole('tab', { name: /^past$/i })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(await screen.findByText(/no past events/i)).toBeInTheDocument();
    expect(screen.getByTestId('admin-summary-upcoming')).toHaveTextContent('1');
    expect(screen.getByTestId('admin-summary-past')).toHaveTextContent('0');
  });

  it('handles duplicate eventCode errors during edit without overwriting inventory and preserves active search filters', async () => {
    const user = userEvent.setup();
    setStoredToken('admin-jwt');

    const evt = makeEvent({
      id: 'evt-dup-edit',
      eventCode: 'EVT-A',
      name: 'Jazz Summit',
      seatsAvailable: 42,
    });
    let putAttempts = 0;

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
            data: { events: [evt], total: 1 },
          },
        };
      }
      if (config.url === '/events/search' && config.method === 'get') {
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
      if (config.url === `/events/${evt.id}` && config.method === 'put') {
        putAttempts += 1;
        throw createHttpAxiosError(
          409,
          'EVENT_CODE_ALREADY_EXISTS',
          'An event with this event code already exists.',
          config,
        );
      }
      throw new Error(`Unexpected request: ${config.method} ${config.url}`);
    };

    renderAdminPage();
    await screen.findByRole('table');

    await user.type(screen.getByLabelText(/search events by name/i), 'Jazz');
    await waitFor(() => {
      expect(screen.getByLabelText(/search events by name/i)).toHaveValue(
        'Jazz',
      );
    });

    await user.click(
      within(screen.getByRole('table')).getByRole('button', {
        name: /actions for jazz summit/i,
      }),
    );
    await user.click(
      await screen.findByRole('menuitem', { name: /edit event/i }),
    );
    const dialog = await screen.findByRole('dialog');

    const codeInput = within(dialog).getByLabelText(/event code/i);
    await user.clear(codeInput);
    await user.type(codeInput, 'evt-taken');
    await user.click(
      within(dialog).getByRole('button', { name: /save changes/i }),
    );

    expect(
      await within(dialog).findByText(
        /an event with this event code already exists/i,
      ),
    ).toBeInTheDocument();
    expect(putAttempts).toBe(1);
    expect(within(dialog).getByLabelText(/event code/i)).toHaveValue(
      'evt-taken',
    );
    await user.click(within(dialog).getByRole('button', { name: /cancel/i }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(
      within(screen.getByRole('table')).getByText('42'),
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/search events by name/i)).toHaveValue('Jazz');
  });

  it('displays shared future date-time error beneath both Event date and Event time when changing a past event date to another past date, while still allowing venue-only edits on the past event', async () => {
    const user = userEvent.setup();
    setStoredToken('admin-jwt');

    const pastEvent = makeEvent({
      id: 'evt-past-venue-edit',
      eventCode: 'EVT-008',
      name: 'Design Master Class',
      venue: 'Foundry Design',
      category: 'Workshop',
      startsAt: '2026-12-01T18:00:00.000Z', // 1 Dec 2026, 23:30 IST (past)
      ticketPrice: '999.00',
      seatsAvailable: 30,
    });
    let currentEvents = [pastEvent];
    const putPayloads: Array<Record<string, unknown>> = [];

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
      if (config.url === `/events/${pastEvent.id}` && config.method === 'put') {
        const body = JSON.parse(config.data as string) as Record<
          string,
          unknown
        >;
        putPayloads.push(body);
        const updated: EventItem = {
          ...currentEvents[0],
          ...(typeof body.venue === 'string' ? { venue: body.venue } : {}),
        };
        currentEvents = [updated];
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: {
            success: true,
            message: 'Event updated successfully.',
            data: { event: updated },
          },
        };
      }
      throw new Error(`Unexpected request: ${config.method} ${config.url}`);
    };

    renderAdminPage();
    await screen.findByRole('table');

    await user.click(
      within(screen.getByRole('table')).getByRole('button', {
        name: /actions for design master class/i,
      }),
    );
    await user.click(
      await screen.findByRole('menuitem', { name: /edit event/i }),
    );
    let dialog = await screen.findByRole('dialog');

    // Change date from 2026-12-01 to 2026-12-09 (still in the past)
    const dateInput = within(dialog).getByLabelText(/event date/i);
    const timeInput = within(dialog).getByLabelText(/event time/i);
    await user.clear(dateInput);
    await user.type(dateInput, '2026-12-09');
    await user.click(
      within(dialog).getByRole('button', { name: /save changes/i }),
    );

    const sharedError = await within(dialog).findByTestId(
      'event-form-datetime-error',
    );
    expect(sharedError).toHaveTextContent(
      /new date and time must be in the future/i,
    );
    expect(dateInput).toHaveAttribute('aria-invalid', 'true');
    expect(timeInput).toHaveAttribute('aria-invalid', 'true');
    expect(dateInput.getAttribute('aria-describedby')).toContain(
      'event-form-datetime-error',
    );
    expect(timeInput.getAttribute('aria-describedby')).toContain(
      'event-form-datetime-error',
    );
    expect(putPayloads).toHaveLength(0);

    // Close and reopen, then edit ONLY the venue of the past event -> saves without changing startsAt
    await user.click(within(dialog).getByRole('button', { name: /cancel/i }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    await user.click(
      within(screen.getByRole('table')).getByRole('button', {
        name: /actions for design master class/i,
      }),
    );
    await user.click(
      await screen.findByRole('menuitem', { name: /edit event/i }),
    );
    dialog = await screen.findByRole('dialog');

    const venueInput = within(dialog).getByLabelText(/venue/i);
    await user.clear(venueInput);
    await user.type(venueInput, 'Foundry Design Studio');
    await user.click(
      within(dialog).getByRole('button', { name: /save changes/i }),
    );

    await waitFor(() => {
      expect(putPayloads).toHaveLength(1);
    });
    expect(putPayloads[0]).toEqual({ venue: 'Foundry Design Studio' });
    expect(putPayloads[0]).not.toHaveProperty('startsAt');

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(
      await screen.findByText(/event updated successfully/i),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole('table')).getByText('Foundry Design Studio'),
    ).toBeInTheDocument();
  });
});
