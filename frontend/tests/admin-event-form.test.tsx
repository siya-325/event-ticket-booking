import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AxiosError, type AxiosAdapter, type InternalAxiosRequestConfig } from 'axios';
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

    await user.click(screen.getByRole('button', { name: /create event/i }));
    const dialog = await screen.findByRole('dialog');
    expect(
      within(dialog).getByRole('heading', { name: /create event/i }),
    ).toBeInTheDocument();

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
    await user.type(within(dialog).getByLabelText(/event code/i), 'evt-010');
    await user.type(
      within(dialog).getByLabelText(/event name/i),
      'Test Event',
    );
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
      within(dialog).getByText(/start time must be strictly in the future/i),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText(/cannot be negative/i),
    ).toBeInTheDocument();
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
      within(dialog).getByText(/start time must be strictly in the future/i),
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
    await user.type(
      screen.getByLabelText(/search events by name/i),
      'Summit',
    );
    await waitFor(() => {
      expect(searchCalls.length).toBeGreaterThanOrEqual(1);
    });
    await user.click(screen.getByRole('tab', { name: /^upcoming$/i }));
    expect(
      screen.getByRole('tab', { name: /^upcoming$/i }),
    ).toHaveAttribute('aria-selected', 'true');

    // Create a free, zero-seat event with an arbitrary new category
    await user.click(screen.getByRole('button', { name: /create event/i }));
    const dialog = await screen.findByRole('dialog');

    await user.type(
      within(dialog).getByLabelText(/event code/i),
      '  evt-free-0  ',
    );
    await user.type(
      within(dialog).getByLabelText(/event name/i),
      'Community Showcase',
    );
    await user.type(within(dialog).getByLabelText(/category/i), 'Standup');
    await user.type(
      within(dialog).getByLabelText(/venue/i),
      'Sabarmati Hall',
    );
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
    expect(
      screen.getByRole('tab', { name: /^upcoming$/i }),
    ).toHaveAttribute('aria-selected', 'true');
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

    await user.click(screen.getByRole('button', { name: /create event/i }));
    const dialog = await screen.findByRole('dialog');

    await user.type(within(dialog).getByLabelText(/event code/i), 'EVT-001');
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
});
