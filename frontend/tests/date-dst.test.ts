import { describe, expect, it } from 'vitest';
import { toLocalNextDayStartIso, toLocalStartOfDayIso } from '@/lib/date';

describe('Daylight-Saving Calendar Boundary Arithmetic (America/New_York)', () => {
  it('runs DST regression tests explicitly in America/New_York', () => {
    expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe(
      'America/New_York',
    );
  });

  it('handles the Spring DST transition (23-hour local day) using calendar arithmetic rather than +24h', () => {
    // On 2026-03-08, America/New_York springs forward from EST (UTC-5) to EDT (UTC-4) at 2:00 AM.
    const startIso = toLocalStartOfDayIso('2026-03-08');
    const endBeforeIso = toLocalNextDayStartIso('2026-03-08');

    expect(startIso).toBe('2026-03-08T05:00:00.000Z');
    expect(endBeforeIso).toBe('2026-03-09T04:00:00.000Z');

    const diffHours =
      (Date.parse(endBeforeIso!) - Date.parse(startIso!)) / (60 * 60 * 1000);
    expect(diffHours).toBe(23);
  });

  it('handles the Autumn DST transition (25-hour local day) using calendar arithmetic rather than +24h', () => {
    // On 2026-11-01, America/New_York falls back from EDT (UTC-4) to EST (UTC-5) at 2:00 AM.
    const startIso = toLocalStartOfDayIso('2026-11-01');
    const endBeforeIso = toLocalNextDayStartIso('2026-11-01');

    expect(startIso).toBe('2026-11-01T04:00:00.000Z');
    expect(endBeforeIso).toBe('2026-11-02T05:00:00.000Z');

    const diffHours =
      (Date.parse(endBeforeIso!) - Date.parse(startIso!)) / (60 * 60 * 1000);
    expect(diffHours).toBe(25);
  });
});
