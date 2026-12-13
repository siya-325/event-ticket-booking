import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axios, { type AxiosAdapter } from 'axios';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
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

function makeEvent(overrides: Partial<EventItem> = {}): EventItem {
  return {
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    eventCode: 'EVT-001',
    name: 'Indie Music Festival',
    venue: 'Horizon Amphitheatre, Ahmedabad',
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

function renderDiscoverPage() {
  return render(
    <MemoryRouter initialEntries={['/']}>
      <AuthProvider>
        <Routes>
          <Route element={<ProtectedRoute />}>
            <Route element={<AppLayout />}>
              <Route path="/" element={<DiscoverEventsPage />} />
            </Route>
          </Route>
        </Routes>
      </AuthProvider>
    </MemoryRouter>,
  );
}

describe('Event Search, Filtering, Categories & Concurrency (Phase 5B Cycle B)', () => {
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

  it('debounces event-name search, trims whitespace, preserves unrelated active filters, and returns to GET /api/events when all filters are cleared', async () => {
    const user = userEvent.setup();
    setStoredToken('user-jwt');

    const initialEvents = [
      makeEvent({
        id: 'evt-1',
        name: 'Indie Music Festival',
        category: 'Concert',
      }),
      makeEvent({
        id: 'evt-2',
        name: 'Future Tech Summit',
        category: 'Conference',
      }),
    ];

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
            data: { events: initialEvents, total: initialEvents.length },
          },
        };
      }

      if (config.url === '/events/search') {
        const nameParam = config.params?.name as string | undefined;
        const filtered = nameParam
          ? initialEvents.filter((e) =>
              e.name.toLowerCase().includes(nameParam.toLowerCase()),
            )
          : initialEvents;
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

      throw new Error(`Unexpected URL: ${config.url}`);
    };

    renderDiscoverPage();

    await waitFor(() => {
      expect(screen.getByText('Indie Music Festival')).toBeInTheDocument();
    });

    const searchInput = screen.getByRole('searchbox', {
      name: /search events by name/i,
    });
    await user.type(searchInput, '  Tech  ');

    // Debounce should prevent immediate request before ~300ms
    expect(requests.filter((r) => r.url === '/events/search')).toHaveLength(0);

    await waitFor(
      () => {
        expect(requests.filter((r) => r.url === '/events/search')).toHaveLength(
          1,
        );
      },
      { timeout: 1500 },
    );

    expect(
      requests.filter((r) => r.url === '/events/search')[0].params,
    ).toEqual({ name: 'Tech' });

    await waitFor(() => {
      expect(
        screen.queryByText('Indie Music Festival'),
      ).not.toBeInTheDocument();
    });
    expect(screen.getByText('Future Tech Summit')).toBeInTheDocument();

    // Clearing search returns to GET /api/events when no other filters remain
    await user.clear(searchInput);
    await waitFor(
      () => {
        expect(requests.filter((r) => r.url === '/events')).toHaveLength(2);
      },
      { timeout: 1500 },
    );
  });

  it('keeps draft filters isolated until Apply filters is clicked, preserves existing results on close without applying, and distinguishes Reset filters vs Clear all', async () => {
    const user = userEvent.setup();
    setStoredToken('user-jwt');

    const initialEvents = [
      makeEvent({
        id: 'evt-1',
        name: 'Ahmedabad Music Gala',
        venue: 'Riverfront, Ahmedabad',
        category: 'Concert',
        startsAt: '2026-12-31T17:30:00.000Z', // 31 Dec 2026 11:00 PM IST
        ticketPrice: '0.00',
      }),
      makeEvent({
        id: 'evt-2',
        name: 'Mumbai Jazz Evening',
        venue: 'Bandra Amphitheatre, Mumbai',
        category: 'concert', // case-insensitive duplicate of Concert
        startsAt: '2026-12-31T18:30:00.000Z', // 1 Jan 2027 12:00 AM IST
        ticketPrice: '1500.00',
      }),
      makeEvent({
        id: 'evt-3',
        name: 'Pottery Workshop',
        venue: 'Craft Loft, Pune',
        category: 'Pottery & Ceramics',
        startsAt: '2026-12-28T10:00:00.000Z',
        ticketPrice: '450.00',
      }),
    ];

    const searchCalls: Array<Record<string, unknown>> = [];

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
            data: { events: initialEvents, total: initialEvents.length },
          },
        };
      }
      if (config.url === '/events/search') {
        const params = (config.params ?? {}) as Record<string, unknown>;
        searchCalls.push(params);
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: {
            success: true,
            message: 'OK',
            data: { events: [initialEvents[0]], total: 1 },
          },
        };
      }
      throw new Error(`Unexpected URL: ${config.url}`);
    };

    renderDiscoverPage();

    await waitFor(() => {
      expect(screen.getByText('Ahmedabad Music Gala')).toBeInTheDocument();
    });

    // Apply name search first
    const searchInput = screen.getByRole('searchbox', {
      name: /search events by name/i,
    });
    await user.type(searchInput, 'Music');
    await waitFor(() => expect(searchCalls).toHaveLength(1), { timeout: 1500 });

    // Open filters panel
    await user.click(screen.getByRole('button', { name: /filters/i }));
    const dialog = await screen.findByRole('dialog');

    // Dynamic categories deduplicated case-insensitively (Concert + Pottery & Ceramics + All categories)
    const categorySelect = within(dialog).getByLabelText(/category/i);
    const options = within(categorySelect).getAllByRole('option');
    expect(options.map((o) => o.textContent)).toEqual([
      'All categories',
      'Concert',
      'Pottery & Ceramics',
    ]);

    // Edit draft venue and close WITHOUT applying
    const venueInput = within(dialog).getByLabelText(/venue/i);
    await user.type(venueInput, 'Unapplied Venue');
    expect(searchCalls).toHaveLength(1);

    await user.click(within(dialog).getByRole('button', { name: /close/i }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(searchCalls).toHaveLength(1);

    // Reopen panel: draft must reset to applied filters (empty venue)
    await user.click(screen.getByRole('button', { name: /filters/i }));
    const reopenedDialog = await screen.findByRole('dialog');
    expect(within(reopenedDialog).getByLabelText(/venue/i)).toHaveValue('');

    // Fill combined filters: venue, category, same-day/IST dates, zero-valued minPrice
    await user.type(
      within(reopenedDialog).getByLabelText(/venue/i),
      'Ahmedabad',
    );
    await user.selectOptions(
      within(reopenedDialog).getByLabelText(/category/i),
      'Concert',
    );
    fireEvent.change(within(reopenedDialog).getByLabelText(/from date/i), {
      target: { value: '2026-12-20' },
    });
    fireEvent.change(within(reopenedDialog).getByLabelText(/until date/i), {
      target: { value: '2026-12-31' },
    });
    await user.type(
      within(reopenedDialog).getByLabelText(/minimum price/i),
      '0',
    );
    await user.type(
      within(reopenedDialog).getByLabelText(/maximum price/i),
      '999.50',
    );

    // Still no extra request before Apply filters
    expect(searchCalls).toHaveLength(1);

    await user.click(
      within(reopenedDialog).getByRole('button', { name: /apply filters/i }),
    );

    await waitFor(() => expect(searchCalls).toHaveLength(2));
    expect(searchCalls[1]).toEqual({
      name: 'Music',
      venue: 'Ahmedabad',
      category: 'Concert',
      startDate: '2026-12-19T18:30:00.000Z',
      endBefore: '2026-12-31T18:30:00.000Z',
      minPrice: '0',
      maxPrice: '999.50',
    });

    // Remove individual filter chip preserves remaining filters
    await user.click(
      screen.getByRole('button', { name: /remove venue filter/i }),
    );
    await waitFor(() => expect(searchCalls).toHaveLength(3));
    expect(searchCalls[2]).toEqual({
      name: 'Music',
      category: 'Concert',
      startDate: '2026-12-19T18:30:00.000Z',
      endBefore: '2026-12-31T18:30:00.000Z',
      minPrice: '0',
      maxPrice: '999.50',
    });

    // Category options remain preserved even when search returned 1 event
    await user.click(screen.getByRole('button', { name: /filters/i }));
    const afterSearchDialog = await screen.findByRole('dialog');
    const afterOptions = within(
      within(afterSearchDialog).getByLabelText(/category/i),
    ).getAllByRole('option');
    expect(afterOptions.map((o) => o.textContent)).toEqual([
      'All categories',
      'Concert',
      'Pottery & Ceramics',
    ]);

    // Reset filters clears draft fields inside the open panel without closing or firing a request yet
    await user.click(
      within(afterSearchDialog).getByRole('button', { name: /reset filters/i }),
    );
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(within(afterSearchDialog).getByLabelText(/venue/i)).toHaveValue('');
    expect(within(afterSearchDialog).getByLabelText(/category/i)).toHaveValue(
      '',
    );
    expect(within(afterSearchDialog).getByLabelText(/from date/i)).toHaveValue(
      '',
    );
    expect(within(afterSearchDialog).getByLabelText(/until date/i)).toHaveValue(
      '',
    );
    expect(
      within(afterSearchDialog).getByLabelText(/minimum price/i),
    ).toHaveValue('');
    expect(
      within(afterSearchDialog).getByLabelText(/maximum price/i),
    ).toHaveValue('');
    expect(searchCalls).toHaveLength(3);

    // Closing after Reset filters without clicking Apply filters preserves active filters
    await user.click(
      within(afterSearchDialog).getByRole('button', { name: /close/i }),
    );
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(searchCalls).toHaveLength(3);

    // Reopen, click Reset filters, then Apply filters -> clears advanced filters while preserving main name search
    await user.click(screen.getByRole('button', { name: /filters/i }));
    const resetApplyDialog = await screen.findByRole('dialog');
    await user.click(
      within(resetApplyDialog).getByRole('button', { name: /reset filters/i }),
    );
    await user.click(
      within(resetApplyDialog).getByRole('button', { name: /apply filters/i }),
    );
    await waitFor(() => expect(searchCalls).toHaveLength(4));
    expect(searchCalls[3]).toEqual({ name: 'Music' });

    // Remove individual name filter chip or click Clear all
    await user.click(screen.getByRole('button', { name: /clear all/i }));
    await waitFor(() => {
      expect(searchInput).toHaveValue('');
    });
  });

  it('validates invalid price filters and inverted date ranges without submitting invalid requests', async () => {
    const user = userEvent.setup();
    setStoredToken('user-jwt');

    const searchCalls: Array<Record<string, unknown>> = [];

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
            data: { events: [makeEvent()], total: 1 },
          },
        };
      }
      if (config.url === '/events/search') {
        searchCalls.push((config.params ?? {}) as Record<string, unknown>);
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
      throw new Error(`Unexpected URL: ${config.url}`);
    };

    renderDiscoverPage();
    await waitFor(() => {
      expect(screen.getByText('Indie Music Festival')).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /filters/i }));
    const dialog = await screen.findByRole('dialog');

    // Negative price + >2 decimal precision + inverted dates
    await user.type(within(dialog).getByLabelText(/minimum price/i), '-10');
    await user.type(within(dialog).getByLabelText(/maximum price/i), '10.123');
    fireEvent.change(within(dialog).getByLabelText(/from date/i), {
      target: { value: '2027-01-10' },
    });
    fireEvent.change(within(dialog).getByLabelText(/until date/i), {
      target: { value: '2027-01-05' },
    });

    await user.click(
      within(dialog).getByRole('button', { name: /apply filters/i }),
    );

    expect(searchCalls).toHaveLength(0);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(within(dialog).getAllByRole('alert').length).toBeGreaterThanOrEqual(
      2,
    );

    // Fix to inverted price range (min > max)
    const minPriceInput = within(dialog).getByLabelText(/minimum price/i);
    const maxPriceInput = within(dialog).getByLabelText(/maximum price/i);
    await user.clear(minPriceInput);
    await user.type(minPriceInput, '1500');
    await user.clear(maxPriceInput);
    await user.type(maxPriceInput, '500');
    fireEvent.change(within(dialog).getByLabelText(/from date/i), {
      target: { value: '2027-01-05' },
    });

    await user.click(
      within(dialog).getByRole('button', { name: /apply filters/i }),
    );
    expect(searchCalls).toHaveLength(0);
    expect(
      within(dialog).getByText(/minimum price cannot be greater/i),
    ).toBeInTheDocument();
  });

  it('prevents stale responses from overwriting newer results, suppresses cancelled request errors, and renders empty filtered results with clear action', async () => {
    const user = userEvent.setup();
    setStoredToken('user-jwt');

    let resolveFirstSearch!: () => void;
    let firstSearchSignalAborted = false;
    let searchInvocation = 0;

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
            data: {
              events: [makeEvent({ id: 'init', name: 'Initial Event' })],
              total: 1,
            },
          },
        };
      }
      if (config.url === '/events/search') {
        searchInvocation += 1;
        const callIndex = searchInvocation;

        if (callIndex === 1) {
          await new Promise<void>((resolve) => {
            resolveFirstSearch = resolve;
            config.signal?.addEventListener?.('abort', () => {
              firstSearchSignalAborted = true;
            });
          });
          if (config.signal?.aborted) {
            throw new axios.CanceledError('aborted');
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
                events: [makeEvent({ id: 'stale', name: 'Stale Result' })],
                total: 1,
              },
            },
          };
        }

        if (callIndex === 2) {
          return {
            status: 200,
            statusText: 'OK',
            headers: {},
            config,
            data: {
              success: true,
              message: 'OK',
              data: {
                events: [makeEvent({ id: 'latest', name: 'Latest Result' })],
                total: 1,
              },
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
            data: { events: [], total: 0 },
          },
        };
      }

      throw new Error(`Unexpected URL: ${config.url}`);
    };

    renderDiscoverPage();
    await waitFor(() => {
      expect(screen.getByText('Initial Event')).toBeInTheDocument();
    });

    const searchInput = screen.getByRole('searchbox', {
      name: /search events by name/i,
    });
    await user.type(searchInput, 'First');

    await waitFor(() => expect(searchInvocation).toBe(1), { timeout: 1500 });

    // Trigger second search while first is still in flight
    await user.clear(searchInput);
    await user.type(searchInput, 'Second');

    await waitFor(() => expect(searchInvocation).toBe(2), { timeout: 1500 });
    await waitFor(() => {
      expect(screen.getByText('Latest Result')).toBeInTheDocument();
    });
    expect(firstSearchSignalAborted).toBe(true);

    // Resolve first (stale/aborted) search — must NOT overwrite Latest Result or show error
    resolveFirstSearch();
    await waitFor(() => {
      expect(screen.getByText('Latest Result')).toBeInTheDocument();
    });
    expect(screen.queryByText('Stale Result')).not.toBeInTheDocument();
    expect(screen.queryByText(/cancelled/i)).not.toBeInTheDocument();

    // Third search returns empty filtered results
    await user.clear(searchInput);
    await user.type(searchInput, 'NothingMatches');
    await waitFor(() => expect(searchInvocation).toBe(3), { timeout: 1500 });
    await waitFor(() => {
      expect(screen.getByText(/no matching events/i)).toBeInTheDocument();
    });

    await user.click(
      screen.getByRole('button', { name: /clear all filters/i }),
    );
    await waitFor(() => {
      expect(screen.getByText('Initial Event')).toBeInTheDocument();
    });
  });
});
