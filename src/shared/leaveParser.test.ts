import test from 'node:test';
import assert from 'node:assert/strict';
import { parseLeaveInput } from './leaveParser';
import { getDayCodeForDate, getWeekBounds, hasPeriodEnded } from './timeUtils';

// Fixed anchor: Tuesday, 29 Dec 2026 10:00 IST (04:30 UTC)
const ANCHOR = new Date('2026-12-29T04:30:00.000Z');

test('parses natural language leave phrases in Asia/Kolkata', () => {
  assert.equal(parseLeaveInput('I am leave today', ANCHOR).date, '2026-12-29');
  assert.equal(parseLeaveInput('sick leave tomorrow', ANCHOR).date, '2026-12-30');
  assert.equal(parseLeaveInput('day after tomorrow off', ANCHOR).date, '2026-12-31');
  assert.equal(parseLeaveInput('on leave 2027-01-04', ANCHOR).date, '2027-01-04');
  assert.equal(parseLeaveInput('taking leave on 31 Dec', ANCHOR).date, '2026-12-31');
  assert.equal(parseLeaveInput('not coming Friday', ANCHOR).date, '2027-01-01');
  assert.equal(parseLeaveInput('leave 02/01/2027', ANCHOR).date, '2027-01-02');
});

test('flags Sunday and empty requests properly', () => {
  const sunday = parseLeaveInput('leave on 2027-01-03', ANCHOR);
  assert.equal(sunday.isSunday, true);
  assert.equal(getDayCodeForDate('2027-01-03'), null);

  const empty = parseLeaveInput('   ', ANCHOR);
  assert.equal(empty.date, null);
});

test('week bounds run Monday through Saturday', () => {
  const bounds = getWeekBounds('2026-12-29'); // Tuesday
  assert.deepEqual(bounds, { start: '2026-12-28', end: '2027-01-02' });

  const satBounds = getWeekBounds('2027-01-02'); // Saturday
  assert.deepEqual(satBounds, { start: '2026-12-28', end: '2027-01-02' });
});

test('hasPeriodEnded compares period end time in minutes', () => {
  assert.equal(hasPeriodEnded({ period: 1, start: '09:00', end: '09:50' }, 9 * 60 + 50), true);
  assert.equal(hasPeriodEnded({ period: 1, start: '09:00', end: '09:50' }, 9 * 60 + 49), false);
});
