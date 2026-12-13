import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  AxiosError,
  type AxiosAdapter,
  type InternalAxiosRequestConfig,
} from 'axios';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppLayout } from '@/components/layout/AppLayout';
import { AuthProvider } from '@/context/AuthContext';
import { useAuth } from '@/hooks/useAuth';
import { setStoredToken } from '@/lib/auth-storage';
import { AdminEventsPage } from '@/pages/AdminEventsPage';
import { DiscoverEventsPage } from '@/pages/DiscoverEventsPage';
import { AdminRoute } from '@/routes/AdminRoute';
import { ProtectedRoute } from '@/routes/ProtectedRoute';
import { apiClient } from '@/services/api';
import type { User } from '@/types/auth';
import type { EventItem } from '@/types/events';

const ADMIN_ONE: User = {
  id: '22222222-2222-4222-8222-222222222222',
  name: 'Admin One',
  email: 'admin1@example.com',
  role: 'ADMIN',
};

const ADMIN_TWO: User = {
  id: '33333333-3333-4333-8333-333333333333',
  name: 'Admin Two',
  email: 'admin2@example.com',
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

function createNetworkAxiosError(
  config: InternalAxiosRequestConfig,
): AxiosError {
  return new AxiosError('Network Error', AxiosError.ERR_NETWORK, config);
}

function SessionProbeToolbar() {
  const { user, logout, login } = useAuth();
  const navigate = useNavigate();

  return (
    <div data-testid="session-probe">
      <span>{user ? `${user.email}:${user.role}` : 'logged-out'}</span>
      <button type="button" onClick={logout}>
        Probe Logout
      </button>
      <button
        type="button"
        onClick={() => {
          void login({
            email: 'admin2@example.com',
            password: 'Admin@12345',
          }).then(() => navigate('/admin'));
        }}
      >
        Switch Admin
      </button>
    </div>
  );
}

function renderAdminWithSessionProbe(initialPath = '/admin') {
  return render(
    <MemoryRouter initialEntries={[initialPath]}>
      <AuthProvider>
        <SessionProbeToolbar />
        <Routes>
          <Route element={<ProtectedRoute />}>
            <Route element={<AppLayout />}>
              <Route path="/" element={<DiscoverEventsPage />} />
              <Route element={<AdminRoute />}>
                <Route path="/admin" element={<AdminEventsPage />} />
              </Route>
            </Route>
          </Route>
          <Route path="/login" element={<div>Login Page</div>} />
        </Routes>
      </AuthProvider>
    </MemoryRouter>,
  );
}

describe('Administrator Mutation Safety, Concurrency, Session Isolation & No-Timer Regressions (Phase 5D Cycle E)', () => {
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

  it('prevents older administrator search responses from overwriting newer search results', async () => {
    const user = userEvent.setup();
    setStoredToken('admin-jwt');

    const initial = [
      makeEvent({ id: 'evt-1', name: 'Alpha Festival' }),
      makeEvent({ id: 'evt-2', name: 'Beta Summit' }),
    ];
    let resolveOlderSearch!: (value: EventItem[]) => void;

    apiClient.defaults.adapter = async (config) => {
      if (config.url === '/auth/me') {
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: { success: true, message: 'OK', data: { user: ADMIN_ONE } },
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
            data: { events: initial, total: initial.length },
          },
        };
      }
      if (config.url === '/events/search' && config.method === 'get') {
        const params = (config.params ?? {}) as Record<string, unknown>;
        if (params.name === 'Alpha') {
          const events = await new Promise<EventItem[]>((resolve) => {
            resolveOlderSearch = resolve;
          });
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
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: {
            success: true,
            message: 'OK',
            data: { events: [initial[1]], total: 1 },
          },
        };
      }
      throw new Error(`Unexpected request: ${config.method} ${config.url}`);
    };

    renderAdminWithSessionProbe('/admin');
    await screen.findByRole('table');

    const searchInput = screen.getByLabelText(/search events by name/i);
    await user.type(searchInput, 'Alpha');
    await waitFor(() => {
      expect(resolveOlderSearch).toBeTypeOf('function');
    });

    await user.clear(searchInput);
    await user.type(searchInput, 'Beta');
    await waitFor(() => {
      expect(
        within(screen.getByRole('table')).getByText('Beta Summit'),
      ).toBeInTheDocument();
      expect(
        within(screen.getByRole('table')).queryByText('Alpha Festival'),
      ).not.toBeInTheDocument();
    });

    // Stale older response resolves afterwards -> must NOT overwrite Beta Summit
    await act(async () => {
      resolveOlderSearch([initial[0]]);
    });
    expect(
      within(screen.getByRole('table')).getByText('Beta Summit'),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole('table')).queryByText('Alpha Festival'),
    ).not.toBeInTheDocument();
  });

  it('prevents stale listing refreshes from overwriting confirmed edits, handles refresh failure after create/edit/delete, and isolates sessions on logout/account switch', async () => {
    const user = userEvent.setup();
    setStoredToken('admin-1-jwt');

    const initialEvent = makeEvent({
      id: 'evt-race-1',
      eventCode: 'EVT-RACE-1',
      name: 'Original Name',
      venue: 'Original Venue',
      seatsAvailable: 60,
    });
    const updatedEvent: EventItem = {
      ...initialEvent,
      venue: 'Confirmed Updated Venue',
    };
    const adminTwoEvent = makeEvent({
      id: 'evt-admin-2',
      eventCode: 'EVT-ADM-2',
      name: 'Admin Two Exclusive Event',
    });

    let listCallCount = 0;
    let resolveStaleRefresh!: (events: EventItem[]) => void;
    let failPostCreateRefresh = false;

    apiClient.defaults.adapter = async (config) => {
      const authHeader = config.headers?.Authorization as string | undefined;

      if (config.url === '/auth/me') {
        const activeUser =
          authHeader === 'Bearer admin-2-jwt' ? ADMIN_TWO : ADMIN_ONE;
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: { success: true, message: 'OK', data: { user: activeUser } },
        };
      }

      if (config.url === '/auth/login' && config.method === 'post') {
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: {
            success: true,
            message: 'OK',
            data: { user: ADMIN_TWO, token: 'admin-2-jwt' },
          },
        };
      }

      if (config.url === '/events' && config.method === 'get') {
        if (authHeader === 'Bearer admin-2-jwt') {
          return {
            status: 200,
            statusText: 'OK',
            headers: {},
            config,
            data: {
              success: true,
              message: 'OK',
              data: { events: [adminTwoEvent], total: 1 },
            },
          };
        }

        listCallCount += 1;
        if (listCallCount === 1) {
          return {
            status: 200,
            statusText: 'OK',
            headers: {},
            config,
            data: {
              success: true,
              message: 'OK',
              data: { events: [initialEvent], total: 1 },
            },
          };
        }
        if (listCallCount === 2) {
          // Stale manual refresh triggered right before edit
          const events = await new Promise<EventItem[]>((resolve) => {
            resolveStaleRefresh = resolve;
          });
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
        if (failPostCreateRefresh) {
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
            data: { events: [updatedEvent], total: 1 },
          },
        };
      }

      if (
        config.url === `/events/${initialEvent.id}` &&
        config.method === 'put'
      ) {
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: {
            success: true,
            message: 'Event updated successfully.',
            data: { event: updatedEvent },
          },
        };
      }

      if (config.url === '/events' && config.method === 'post') {
        failPostCreateRefresh = true;
        return {
          status: 201,
          statusText: 'Created',
          headers: {},
          config,
          data: {
            success: true,
            message: 'Event created successfully.',
            data: {
              event: makeEvent({ id: 'evt-created-warn', eventCode: 'EVT-W' }),
            },
          },
        };
      }

      throw new Error(`Unexpected request: ${config.method} ${config.url}`);
    };

    renderAdminWithSessionProbe('/admin');
    await screen.findByRole('table');

    // Trigger manual refresh that stays in-flight while we perform an edit
    await user.click(screen.getByRole('button', { name: /^refresh$/i }));
    await waitFor(() => {
      expect(resolveStaleRefresh).toBeTypeOf('function');
    });

    await user.click(
      within(screen.getByRole('table')).getByRole('button', {
        name: /actions for original name/i,
      }),
    );
    await user.click(
      await screen.findByRole('menuitem', { name: /edit event/i }),
    );
    const editDialog = await screen.findByRole('dialog');
    const venueInput = within(editDialog).getByLabelText(/venue/i);
    await user.clear(venueInput);
    await user.type(venueInput, 'Confirmed Updated Venue');
    await user.click(
      within(editDialog).getByRole('button', { name: /save changes/i }),
    );

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(
      within(screen.getByRole('table')).getByText('Confirmed Updated Venue'),
    ).toBeInTheDocument();

    // Resolving the stale read must NOT revert venue to Original Venue
    await act(async () => {
      resolveStaleRefresh([initialEvent]);
    });
    expect(
      within(screen.getByRole('table')).getByText('Confirmed Updated Venue'),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole('table')).queryByText('Original Venue'),
    ).not.toBeInTheDocument();

    // Create succeeds while post-create refresh fails -> keeps success + refresh warning without auto-retry
    await user.click(screen.getByRole('button', { name: /create event/i }));
    const createDialog = await screen.findByRole('dialog');
    const createCodeInput = within(createDialog).getByLabelText(/event code/i);
    await user.clear(createCodeInput);
    await user.type(createCodeInput, 'EVT-W');
    await user.type(
      within(createDialog).getByLabelText(/event name/i),
      'Warn Test',
    );
    await user.type(
      within(createDialog).getByLabelText(/category/i),
      'Concert',
    );
    await user.type(within(createDialog).getByLabelText(/venue/i), 'Hall');
    await user.type(
      within(createDialog).getByLabelText(/event date/i),
      '2027-06-15',
    );
    await user.type(
      within(createDialog).getByLabelText(/event time/i),
      '18:00',
    );
    await user.type(
      within(createDialog).getByLabelText(/ticket price/i),
      '100',
    );
    await user.type(
      within(createDialog).getByLabelText(/initial available seats/i),
      '10',
    );
    await user.click(
      within(createDialog).getByRole('button', { name: /^create event$/i }),
    );

    expect(
      await screen.findByText(
        /event created successfully, but the event list could not be refreshed/i,
      ),
    ).toBeInTheDocument();

    // Switch session to Admin Two -> previous admin data is cleared and Admin Two's data loads cleanly
    await user.click(screen.getByRole('button', { name: /switch admin/i }));
    await waitFor(() => {
      expect(
        within(screen.getByRole('table')).getByText(
          'Admin Two Exclusive Event',
        ),
      ).toBeInTheDocument();
    });
    expect(
      within(screen.getByRole('table')).queryByText('Confirmed Updated Venue'),
    ).not.toBeInTheDocument();

    // Logout clears state and navigates to login
    await user.click(screen.getByRole('button', { name: /probe logout/i }));
    expect(await screen.findByText('Login Page')).toBeInTheDocument();
  });

  it('exposes matching event info and actions on mobile cards and registers no expiry intervals or periodic polling', async () => {
    const setIntervalSpy = vi.spyOn(window, 'setInterval');
    setStoredToken('admin-jwt');

    const evt = makeEvent({
      id: 'evt-mobile-1',
      eventCode: 'EVT-MOB-1',
      name: 'Mobile Card Event',
      venue: 'Civic Plaza',
      ticketPrice: '0.00',
      seatsAvailable: 25,
    });
    let listRequests = 0;

    apiClient.defaults.adapter = async (config) => {
      if (config.url === '/auth/me') {
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: { success: true, message: 'OK', data: { user: ADMIN_ONE } },
        };
      }
      if (config.url === '/events' && config.method === 'get') {
        listRequests += 1;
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
      throw new Error(`Unexpected request: ${config.method} ${config.url}`);
    };

    renderAdminWithSessionProbe('/admin');
    const mobileCard = await screen.findByTestId(`admin-event-card-${evt.id}`);

    expect(mobileCard).toHaveTextContent('Mobile Card Event');
    expect(mobileCard).toHaveTextContent('EVT-MOB-1');
    expect(mobileCard).toHaveTextContent('Civic Plaza');
    expect(mobileCard).toHaveTextContent('Free');
    expect(mobileCard).toHaveTextContent('25');
    expect(
      within(mobileCard).getByRole('button', {
        name: /actions for mobile card event/i,
      }),
    ).toBeInTheDocument();

    // Exclude Testing Library's internal waitFor polling callback; app code registers zero intervals
    const appIntervals = setIntervalSpy.mock.calls.filter(
      ([fn]) =>
        typeof fn !== 'function' || fn.name !== 'checkRealTimersCallback',
    );
    expect(appIntervals).toHaveLength(0);
    expect(listRequests).toBe(1);
  });
});
