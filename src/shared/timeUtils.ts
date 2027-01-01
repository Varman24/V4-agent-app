import { DAY_CODES, type DayCode, type PeriodTime } from './types.ts';

export const COLLEGE_TZ = 'Asia/Kolkata';

/** Convert an email address into a safe, deterministic Firestore document key segment. */
export function emailToKey(email: string): string {
  const normalized = email.trim().toLowerCase();
  return normalized
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64) || 'user';
}

export function slugifyId(input: string, maxLen = 48): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, maxLen) || 'item';
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function leaveDocId(teacherKey: string, date: string): string {
  return `${teacherKey}_${date}`;
}

export function timetableDocId(teacherKey: string, day: DayCode, period: number): string {
  return `${teacherKey}_${day}_${period}`;
}

export function assignmentDocId(date: string, period: number, classId: string): string {
  return `${date}_${period}_${classId}`;
}

export function substituteSlotDocId(date: string, period: number, teacherKey: string): string {
  return `${date}_${period}_${teacherKey}`;
}

/** Return YYYY-MM-DD and HH:MM in Asia/Kolkata (or specified TZ). */
export function getNowInTimezone(now: Date = new Date(), tz: string = COLLEGE_TZ): {
  date: string;
  time: string;
  minutes: number;
  dayCode: DayCode | null; // null on Sunday
  weekdayIndex: number; // 0 = Sun, 1 = Mon, ..., 6 = Sat
} {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    weekday: 'short',
  }).formatToParts(now);

  const pick = (type: string) => parts.find((p) => p.type === type)?.value || '';
  const year = pick('year');
  const month = pick('month');
  const day = pick('day');
  let hour = Number(pick('hour'));
  if (hour === 24) hour = 0;
  const minute = Number(pick('minute'));
  const weekdayStr = pick('weekday').slice(0, 3).toUpperCase();

  const weekdayMap: Record<string, number> = {
    SUN: 0,
    MON: 1,
    TUE: 2,
    WED: 3,
    THU: 4,
    FRI: 5,
    SAT: 6,
  };
  const weekdayIndex = weekdayMap[weekdayStr] ?? 1;
  const dayCode = weekdayIndex === 0 ? null : DAY_CODES[weekdayIndex - 1];

  return {
    date: `${year}-${month}-${day}`,
    time: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
    minutes: hour * 60 + minute,
    dayCode,
    weekdayIndex,
  };
}

/** Parse YYYY-MM-DD safely (timezone-independent calendar math). */
export function parseDateParts(dateStr: string): { year: number; month: number; day: number } {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  if (!match) {
    throw new Error(`Invalid date string: ${dateStr}`);
  }
  return {
    year: Number(match[1]),
    month: Number(match[2]),
    day: Number(match[3]),
  };
}

/** Add whole days to a YYYY-MM-DD string using UTC calendar arithmetic. */
export function addDays(dateStr: string, delta: number): string {
  const { year, month, day } = parseDateParts(dateStr);
  const dt = new Date(Date.UTC(year, month - 1, day + delta));
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Returns DayCode (MON–SAT) for a YYYY-MM-DD date, or null on Sunday. */
export function getDayCodeForDate(dateStr: string): DayCode | null {
  const { year, month, day } = parseDateParts(dateStr);
  const dt = new Date(Date.UTC(year, month - 1, day));
  const utcDay = dt.getUTCDay(); // 0 = Sun, 1 = Mon ... 6 = Sat
  if (utcDay === 0) return null;
  return DAY_CODES[utcDay - 1];
}

/** Monday–Saturday week range containing dateStr. */
export function getWeekBounds(dateStr: string): { start: string; end: string } {
  const { year, month, day } = parseDateParts(dateStr);
  const dt = new Date(Date.UTC(year, month - 1, day));
  const utcDay = dt.getUTCDay(); // 0=Sun..6=Sat
  const offsetFromMonday = utcDay === 0 ? -6 : 1 - utcDay;
  const start = addDays(dateStr, offsetFromMonday);
  const end = addDays(start, 5); // Saturday
  return { start, end };
}

/** Returns YYYY-MM key for a date string. */
export function getMonthKey(dateStr: string): string {
  return dateStr.slice(0, 7);
}

/** Convert HH:MM to minutes from midnight. */
export function timeToMinutes(hhmm: string): number {
  const match = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!match) return 0;
  return Number(match[1]) * 60 + Number(match[2]);
}

/** True if the period has already ended at currentMinutes (on the same date). */
export function hasPeriodEnded(periodTime: PeriodTime | undefined, currentMinutes: number): boolean {
  if (!periodTime) return false;
  return currentMinutes >= timeToMinutes(periodTime.end);
}

/** Return the currently active period number, or null if outside teaching hours. */
export function getCurrentPeriod(
  periodTimes: PeriodTime[],
  currentMinutes: number
): PeriodTime | null {
  for (const pt of periodTimes) {
    const start = timeToMinutes(pt.start);
    const end = timeToMinutes(pt.end);
    if (currentMinutes >= start && currentMinutes < end) {
      return pt;
    }
  }
  return null;
}

/** Return the next upcoming period after currentMinutes. */
export function getNextPeriod(
  periodTimes: PeriodTime[],
  currentMinutes: number
): PeriodTime | null {
  const sorted = [...periodTimes].sort((a, b) => a.period - b.period);
  return sorted.find((pt) => timeToMinutes(pt.start) > currentMinutes) ?? null;
}

export function isValidDateFormat(dateStr: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const { year, month, day } = parseDateParts(dateStr);
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

/** Human-friendly date display e.g. "Tue, 29 Dec 2026". */
export function formatDateDisplay(dateStr: string): string {
  if (!isValidDateFormat(dateStr)) return dateStr;
  const { year, month, day } = parseDateParts(dateStr);
  const dt = new Date(Date.UTC(year, month - 1, day));
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'UTC',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(dt);
}

/** Short human date e.g. "29 Dec". */
export function formatDateShort(dateStr: string): string {
  if (!isValidDateFormat(dateStr)) return dateStr;
  const { year, month, day } = parseDateParts(dateStr);
  const dt = new Date(Date.UTC(year, month - 1, day));
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'short',
  }).format(dt);
}

/** Number of whole days between two YYYY-MM-DD strings (b - a). */
export function daysBetween(a: string, b: string): number {
  const pa = parseDateParts(a);
  const pb = parseDateParts(b);
  const ta = Date.UTC(pa.year, pa.month - 1, pa.day);
  const tb = Date.UTC(pb.year, pb.month - 1, pb.day);
  return Math.round((tb - ta) / (24 * 60 * 60 * 1000));
}
