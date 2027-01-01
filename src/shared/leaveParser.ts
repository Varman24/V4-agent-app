import { addDays, getDayCodeForDate, getNowInTimezone, isValidDateFormat, parseDateParts } from './timeUtils.ts';

export interface ParsedLeaveIntent {
  date: string | null; // YYYY-MM-DD
  confidence: 'high' | 'medium' | 'low';
  matchedPhrase: string;
  isSunday: boolean;
  isPast: boolean;
  reason?: string;
}

const MONTH_INDEX: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

const WEEKDAY_INDEX: Record<string, number> = {
  sunday: 0,
  sun: 0,
  monday: 1,
  mon: 1,
  tuesday: 2,
  tue: 2,
  tues: 2,
  wednesday: 3,
  wed: 3,
  thursday: 4,
  thu: 4,
  thur: 4,
  thurs: 4,
  friday: 5,
  fri: 5,
  saturday: 6,
  sat: 6,
};

function formatYmd(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function finalize(date: string, today: string, matchedPhrase: string, confidence: 'high' | 'medium'): ParsedLeaveIntent {
  return {
    date,
    confidence,
    matchedPhrase,
    isSunday: getDayCodeForDate(date) === null,
    isPast: date < today,
  };
}

/**
 * Deterministic parser for spoken or typed leave requests such as:
 * - "I am leave today"
 * - "taking leave tomorrow"
 * - "sick leave day after tomorrow"
 * - "on leave on 2026-12-30"
 * - "leave on 31 Dec"
 * - "not coming Friday"
 */
export function parseLeaveInput(rawText: string, now: Date = new Date()): ParsedLeaveIntent {
  const today = getNowInTimezone(now).date;
  const text = rawText.trim().toLowerCase();

  if (!text) {
    return {
      date: null,
      confidence: 'low',
      matchedPhrase: '',
      isSunday: false,
      isPast: false,
      reason: 'Empty request',
    };
  }

  // 1. Explicit ISO date YYYY-MM-DD
  const isoMatch = /\b(\d{4}-\d{2}-\d{2})\b/.exec(text);
  if (isoMatch && isValidDateFormat(isoMatch[1])) {
    return finalize(isoMatch[1], today, isoMatch[1], 'high');
  }

  // 2. Day after tomorrow
  if (/\bday\s+after\s+tomorrow\b/.test(text)) {
    return finalize(addDays(today, 2), today, 'day after tomorrow', 'high');
  }

  // 3. Tomorrow
  if (/\b(tomorrow|tmrw|tmr)\b/.test(text)) {
    return finalize(addDays(today, 1), today, 'tomorrow', 'high');
  }

  // 4. Today
  if (/\b(today|this\s+morning|this\s+afternoon)\b/.test(text)) {
    return finalize(today, today, 'today', 'high');
  }

  // 5. Numeric date DD/MM/YYYY or DD-MM-YYYY or DD/MM
  const slashMatch = /\b(\d{1,2})[\/\-](\d{1,2})(?:[\/\-](\d{2,4}))?\b/.exec(text);
  if (slashMatch) {
    const { year: todayYear } = parseDateParts(today);
    const d = Number(slashMatch[1]);
    const m = Number(slashMatch[2]);
    let y = slashMatch[3] ? Number(slashMatch[3]) : todayYear;
    if (y < 100) y += 2000;
    const candidate = formatYmd(y, m, d);
    if (isValidDateFormat(candidate)) {
      const resolved = !slashMatch[3] && candidate < today ? formatYmd(todayYear + 1, m, d) : candidate;
      return finalize(resolved, today, slashMatch[0], 'high');
    }
  }

  // 6. Named month date: "30 dec", "30th december", "dec 30", "december 30 2026"
  const monthNames = Object.keys(MONTH_INDEX).join('|');
  const dmRegex = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(${monthNames})(?:\\s+(\\d{4}))?\\b`);
  const dmMatch = dmRegex.exec(text);
  if (dmMatch) {
    const { year: todayYear } = parseDateParts(today);
    const d = Number(dmMatch[1]);
    const m = MONTH_INDEX[dmMatch[2]];
    const y = dmMatch[3] ? Number(dmMatch[3]) : todayYear;
    const candidate = formatYmd(y, m, d);
    if (isValidDateFormat(candidate)) {
      const resolved = !dmMatch[3] && candidate < today ? formatYmd(todayYear + 1, m, d) : candidate;
      return finalize(resolved, today, dmMatch[0], 'high');
    }
  }

  const mdRegex = new RegExp(`\\b(${monthNames})\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?\\b`);
  const mdMatch = mdRegex.exec(text);
  if (mdMatch) {
    const { year: todayYear } = parseDateParts(today);
    const m = MONTH_INDEX[mdMatch[1]];
    const d = Number(mdMatch[2]);
    const y = mdMatch[3] ? Number(mdMatch[3]) : todayYear;
    const candidate = formatYmd(y, m, d);
    if (isValidDateFormat(candidate)) {
      const resolved = !mdMatch[3] && candidate < today ? formatYmd(todayYear + 1, m, d) : candidate;
      return finalize(resolved, today, mdMatch[0], 'high');
    }
  }

  // 7. Weekday name: "monday", "on friday", "next tuesday"
  const dayNames = Object.keys(WEEKDAY_INDEX).join('|');
  const wdRegex = new RegExp(`\\b(?:next\\s+)?(${dayNames})\\b`);
  const wdMatch = wdRegex.exec(text);
  if (wdMatch) {
    const targetDow = WEEKDAY_INDEX[wdMatch[1]];
    const { year, month, day } = parseDateParts(today);
    const currentDow = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
    let diff = (targetDow - currentDow + 7) % 7;
    if (diff === 0 && wdMatch[0].startsWith('next ')) {
      diff = 7;
    }
    return finalize(addDays(today, diff), today, wdMatch[0], 'medium');
  }

  // 8. Generic leave phrase without date defaults to today with medium confidence
  if (/\b(leave|absent|sick|off\s+today|not\s+coming|cannot\s+come|can't\s+come)\b/.test(text)) {
    return finalize(today, today, 'defaulted to today', 'medium');
  }

  return {
    date: null,
    confidence: 'low',
    matchedPhrase: '',
    isSunday: false,
    isPast: false,
    reason: 'Could not find a date. Try "I am leave today", "tomorrow", or pick a date.',
  };
}
