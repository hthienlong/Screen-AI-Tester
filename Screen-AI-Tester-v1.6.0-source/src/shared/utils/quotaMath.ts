export const GOOGLE_QUOTA_TIMEZONE = 'America/Los_Angeles';

interface ZonedParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

const pacificFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: GOOGLE_QUOTA_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

function getZonedParts(epochMs: number): ZonedParts {
  const parts = pacificFormatter.formatToParts(new Date(epochMs));
  const lookup: Record<string, number> = {};
  for (const p of parts) {
    if (p.type !== 'literal') {
      lookup[p.type] = Number.parseInt(p.value, 10);
    }
  }
  return {
    year: lookup.year,
    month: lookup.month,
    day: lookup.day,
    hour: lookup.hour === 24 ? 0 : lookup.hour,
    minute: lookup.minute,
    second: lookup.second,
  };
}

/**
 * Returns the current calendar date string (YYYY-MM-DD) in America/Los_Angeles (IANA DST-aware).
 */
export function getPacificDateKey(nowMs = Date.now()): string {
  const p = getZonedParts(nowMs);
  const mm = String(p.month).padStart(2, '0');
  const dd = String(p.day).padStart(2, '0');
  return `${p.year}-${mm}-${dd}`;
}

/**
 * Computes the exact UTC epoch timestamp (ms) of the next 00:00:00 in America/Los_Angeles,
 * accurately handling both PST (UTC-8) and PDT (UTC-7) DST transitions without hardcoding offsets.
 */
export function getNextPacificMidnightEpochMs(nowMs = Date.now()): number {
  const p = getZonedParts(nowMs);
  // Compute next calendar date (year, month, day + 1) using UTC calendar arithmetic
  const nextCal = new Date(Date.UTC(p.year, p.month - 1, p.day + 1, 0, 0, 0));
  const targetYear = nextCal.getUTCFullYear();
  const targetMonth = nextCal.getUTCMonth() + 1;
  const targetDay = nextCal.getUTCDate();

  // Start with a close guess (UTC+8h offset from UTC midnight -> 08:00 UTC) and converge in 2 iterations
  let guessMs = Date.UTC(targetYear, targetMonth - 1, targetDay, 8, 0, 0);
  for (let i = 0; i < 3; i += 1) {
    const z = getZonedParts(guessMs);
    const actualAsUtc = Date.UTC(z.year, z.month - 1, z.day, z.hour, z.minute, z.second);
    const targetAsUtc = Date.UTC(targetYear, targetMonth - 1, targetDay, 0, 0, 0);
    const diffMs = targetAsUtc - actualAsUtc;
    if (diffMs === 0) break;
    guessMs += diffMs;
  }

  return guessMs;
}
