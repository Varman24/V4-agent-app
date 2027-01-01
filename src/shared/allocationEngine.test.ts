import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCancelLeavePlan, computeSubCounts, runAllocationEngine } from './allocationEngine';
import { emailToKey } from './timeUtils';
import { DEFAULT_SETTINGS, type Assignment, type Department, type LeaveRecord, type SubstituteSlot, type TimetableEntry, type UserProfile } from './types';

function makeUser(name: string, email: string, dept: string, role: 'HOD' | 'Teacher' = 'Teacher', active = true): UserProfile {
  return {
    id: email,
    name,
    email,
    role,
    departmentId: dept,
    active,
    teacherKey: emailToKey(email),
  };
}

const depts: Department[] = [
  { id: 'cse', name: 'CSE', hodEmail: 'hod.cse@college.edu' },
  { id: 'ece', name: 'ECE', hodEmail: 'hod.ece@college.edu' },
];

const baseUsers: UserProfile[] = [
  makeUser('CSE HOD', 'hod.cse@college.edu', 'cse', 'HOD'),
  makeUser('ECE HOD', 'hod.ece@college.edu', 'ece', 'HOD'),
  makeUser('Absent', 'absent@college.edu', 'cse'),
  makeUser('Same Dept Heavy', 'same.heavy@college.edu', 'cse'),
  makeUser('Other Dept Light', 'other.light@college.edu', 'ece'),
  makeUser('Same Dept Light', 'same.light@college.edu', 'cse'),
];

test('covers only periods where the absent teacher has a class', () => {
  const timetable: TimetableEntry[] = [
    { id: 't1', teacherId: 'absent@college.edu', teacherKey: emailToKey('absent@college.edu'), day: 'TUE', period: 2, subjectId: 's1', classId: 'c1', room: 'CS-101' },
    { id: 't2', teacherId: 'absent@college.edu', teacherKey: emailToKey('absent@college.edu'), day: 'TUE', period: 5, subjectId: 's2', classId: 'c2', room: 'CS-102' },
  ];

  const result = runAllocationEngine({
    absentTeacherId: 'absent@college.edu',
    date: '2026-12-29', // Tuesday
    source: 'text',
    nowIso: '2026-12-29T03:00:00.000Z',
    isToday: false,
    currentMinutesInTz: 480,
    users: baseUsers,
    departments: depts,
    settings: DEFAULT_SETTINGS,
    timetable,
    leaves: [],
    assignments: [],
    substituteSlots: [],
  });

  assert.equal(result.createdAssignments.length, 2);
  assert.deepEqual(
    result.createdAssignments.map((a) => a.period),
    [2, 5]
  );
  // HOD must never be assigned
  assert.ok(result.createdAssignments.every((a) => !a.substituteId.startsWith('hod.')));
  // Every assignment has a non-empty reason
  assert.ok(result.createdAssignments.every((a) => a.reason.length > 5));
});

test('skips ended periods when leave is for today', () => {
  const timetable: TimetableEntry[] = [
    { id: 't1', teacherId: 'absent@college.edu', teacherKey: emailToKey('absent@college.edu'), day: 'TUE', period: 1, subjectId: 's1', classId: 'c1', room: 'CS-101' },
    { id: 't2', teacherId: 'absent@college.edu', teacherKey: emailToKey('absent@college.edu'), day: 'TUE', period: 4, subjectId: 's2', classId: 'c2', room: 'CS-102' },
  ];

  const result = runAllocationEngine({
    absentTeacherId: 'absent@college.edu',
    date: '2026-12-29',
    source: 'voice',
    nowIso: '2026-12-29T05:00:00.000Z',
    isToday: true,
    currentMinutesInTz: 10 * 60 + 30, // 10:30 AM -> Period 1 (09:00-09:50) ended
    users: baseUsers,
    departments: depts,
    settings: DEFAULT_SETTINGS,
    timetable,
    leaves: [],
    assignments: [],
    substituteSlots: [],
  });

  assert.deepEqual(result.skippedPastPeriods, [1]);
  assert.deepEqual(
    result.createdAssignments.map((a) => a.period),
    [4]
  );
});

test('a lower weekly substitution count beats same department', () => {
  const users = [
    makeUser('CSE HOD', 'hod.cse@college.edu', 'cse', 'HOD'),
    makeUser('Absent', 'absent@college.edu', 'cse'),
    makeUser('Same Dept (2 wk)', 'same@college.edu', 'cse'),
    makeUser('Other Dept (0 wk)', 'other@college.edu', 'ece'),
  ];

  const timetable: TimetableEntry[] = [
    { id: 't1', teacherId: 'absent@college.edu', teacherKey: emailToKey('absent@college.edu'), day: 'TUE', period: 3, subjectId: 's1', classId: 'c1', room: 'CS-101' },
  ];

  const priorAssignments: Assignment[] = [
    { id: '2026-12-28_1_x', leaveId: 'lv1', absentTeacherId: 'z@college.edu', date: '2026-12-28', period: 1, classId: 'x', departmentId: 'cse', subjectId: 's1', room: 'R1', substituteId: 'same@college.edu', status: 'assigned', reason: 'prev', createdAt: '2026-12-28T03:00:00Z' },
    { id: '2026-12-28_2_y', leaveId: 'lv1', absentTeacherId: 'z@college.edu', date: '2026-12-28', period: 2, classId: 'y', departmentId: 'cse', subjectId: 's1', room: 'R1', substituteId: 'same@college.edu', status: 'assigned', reason: 'prev', createdAt: '2026-12-28T03:00:00Z' },
  ];

  const result = runAllocationEngine({
    absentTeacherId: 'absent@college.edu',
    date: '2026-12-29',
    source: 'text',
    nowIso: '2026-12-29T03:00:00.000Z',
    isToday: false,
    currentMinutesInTz: 480,
    users,
    departments: depts,
    settings: DEFAULT_SETTINGS,
    timetable,
    leaves: [],
    assignments: priorAssignments,
    substituteSlots: [],
  });

  assert.equal(result.createdAssignments[0].substituteId, 'other@college.edu');
});

test('tie on weekly & monthly count prefers same department, then longest ago', () => {
  const users = [
    makeUser('CSE HOD', 'hod.cse@college.edu', 'cse', 'HOD'),
    makeUser('Absent', 'absent@college.edu', 'cse'),
    makeUser('Other Dept', 'a.other@college.edu', 'ece'),
    makeUser('Same Dept Recent', 'b.same@college.edu', 'cse'),
    makeUser('Same Dept Older', 'c.same@college.edu', 'cse'),
  ];

  const timetable: TimetableEntry[] = [
    { id: 't1', teacherId: 'absent@college.edu', teacherKey: emailToKey('absent@college.edu'), day: 'TUE', period: 2, subjectId: 's1', classId: 'c1', room: 'CS-101' },
  ];

  const priorAssignments: Assignment[] = [
    { id: 'a1', leaveId: 'lv1', absentTeacherId: 'z@college.edu', date: '2026-11-20', period: 1, classId: 'x', departmentId: 'cse', subjectId: 's1', room: 'R1', substituteId: 'b.same@college.edu', status: 'assigned', reason: 'prev', createdAt: '2026-11-20T03:00:00Z' },
    { id: 'a2', leaveId: 'lv2', absentTeacherId: 'z@college.edu', date: '2026-11-05', period: 1, classId: 'y', departmentId: 'cse', subjectId: 's1', room: 'R1', substituteId: 'c.same@college.edu', status: 'assigned', reason: 'prev', createdAt: '2026-11-05T03:00:00Z' },
  ];

  const result = runAllocationEngine({
    absentTeacherId: 'absent@college.edu',
    date: '2026-12-29',
    source: 'text',
    nowIso: '2026-12-29T03:00:00.000Z',
    isToday: false,
    currentMinutesInTz: 480,
    users,
    departments: depts,
    settings: DEFAULT_SETTINGS,
    timetable,
    leaves: [],
    assignments: priorAssignments,
    substituteSlots: [],
  });

  // Same dept beats other dept on 0/0 tie; older last sub beats recent
  assert.equal(result.createdAssignments[0].substituteId, 'c.same@college.edu');
});

test('rested teachers (including 4+ weekly) beat unrested teachers; unrested used only as last option', () => {
  const users = [
    makeUser('CSE HOD', 'hod.cse@college.edu', 'cse', 'HOD'),
    makeUser('Absent', 'absent@college.edu', 'cse'),
    makeUser('Unrested Light', 'unrested@college.edu', 'cse'),
    makeUser('Rested Over Limit', 'rested.heavy@college.edu', 'cse'),
  ];

  const timetable: TimetableEntry[] = [
    { id: 't1', teacherId: 'absent@college.edu', teacherKey: emailToKey('absent@college.edu'), day: 'TUE', period: 3, subjectId: 's1', classId: 'c1', room: 'CS-101' },
  ];

  // Unrested is subbing Period 2 today (adjacent to 3) -> NOT rested
  // Rested Over Limit already has 4 subs on Monday -> Pool 2 (Rested >= 4)
  const priorAssignments: Assignment[] = [
    { id: 'u_today', leaveId: 'lv0', absentTeacherId: 'x@college.edu', date: '2026-12-29', period: 2, classId: 'cx', departmentId: 'cse', subjectId: 's1', room: 'R1', substituteId: 'unrested@college.edu', status: 'assigned', reason: 'prev', createdAt: '2026-12-29T01:00:00Z' },
    ...[1, 2, 3, 4].map((p) => ({
      id: `m_${p}`,
      leaveId: 'lvm',
      absentTeacherId: 'x@college.edu',
      date: '2026-12-28',
      period: p,
      classId: `cm${p}`,
      departmentId: 'cse',
      subjectId: 's1',
      room: 'R1',
      substituteId: 'rested.heavy@college.edu',
      status: 'assigned' as const,
      reason: 'prev',
      createdAt: '2026-12-28T01:00:00Z',
    })),
  ];

  const result = runAllocationEngine({
    absentTeacherId: 'absent@college.edu',
    date: '2026-12-29',
    source: 'text',
    nowIso: '2026-12-29T03:00:00.000Z',
    isToday: false,
    currentMinutesInTz: 480,
    users,
    departments: depts,
    settings: DEFAULT_SETTINGS,
    timetable,
    leaves: [],
    assignments: priorAssignments,
    substituteSlots: [],
  });

  // Pool 2 (rested >= 4) beats Pool 3 (unrested)
  assert.equal(result.createdAssignments[0].substituteId, 'rested.heavy@college.edu');
  assert.match(result.createdAssignments[0].reason, /4\+\/wk fallback/);

  // Now mark rested.heavy as busy in Period 3 -> must fall back to unrested (Pool 3)
  const resultFallback = runAllocationEngine({
    absentTeacherId: 'absent@college.edu',
    date: '2026-12-29',
    source: 'text',
    nowIso: '2026-12-29T03:00:00.000Z',
    isToday: false,
    currentMinutesInTz: 480,
    users,
    departments: depts,
    settings: DEFAULT_SETTINGS,
    timetable: [
      ...timetable,
      { id: 't_busy', teacherId: 'rested.heavy@college.edu', teacherKey: emailToKey('rested.heavy@college.edu'), day: 'TUE', period: 3, subjectId: 's9', classId: 'c9', room: 'CS-109' },
    ],
    leaves: [],
    assignments: priorAssignments,
    substituteSlots: [],
  });

  assert.equal(resultFallback.createdAssignments[0].substituteId, 'unrested@college.edu');
  assert.match(resultFallback.createdAssignments[0].reason, /Back-to-back fallback/);
});

test('alerts the department HOD only when no active Teacher is free', () => {
  const users = [
    makeUser('CSE HOD', 'hod.cse@college.edu', 'cse', 'HOD'),
    makeUser('ECE HOD', 'hod.ece@college.edu', 'ece', 'HOD'),
    makeUser('Absent', 'absent@college.edu', 'ece'),
    makeUser('Only Teacher', 'only@college.edu', 'cse'),
  ];

  const timetable: TimetableEntry[] = [
    { id: 't1', teacherId: 'absent@college.edu', teacherKey: emailToKey('absent@college.edu'), day: 'TUE', period: 1, subjectId: 's1', classId: 'c1', room: 'EC-101' },
    { id: 't2', teacherId: 'only@college.edu', teacherKey: emailToKey('only@college.edu'), day: 'TUE', period: 1, subjectId: 's2', classId: 'c2', room: 'CS-101' },
  ];

  const result = runAllocationEngine({
    absentTeacherId: 'absent@college.edu',
    date: '2026-12-29',
    source: 'text',
    nowIso: '2026-12-29T03:00:00.000Z',
    isToday: false,
    currentMinutesInTz: 480,
    users,
    departments: depts,
    settings: DEFAULT_SETTINGS,
    timetable,
    leaves: [],
    assignments: [],
    substituteSlots: [],
  });

  assert.equal(result.createdAssignments[0].status, 'uncovered');
  assert.equal(result.uncoveredAlerts.length, 1);
  assert.equal(result.uncoveredAlerts[0].hodEmail, 'hod.ece@college.edu');
});

test('simultaneous sequential leaves never double-book a substitute slot', () => {
  const users = [
    makeUser('CSE HOD', 'hod.cse@college.edu', 'cse', 'HOD'),
    makeUser('T1', 't1@college.edu', 'cse'),
    makeUser('T2', 't2@college.edu', 'cse'),
    makeUser('Sub A', 'suba@college.edu', 'cse'),
    makeUser('Sub B', 'subb@college.edu', 'cse'),
  ];

  const timetable: TimetableEntry[] = [
    { id: 'x1', teacherId: 't1@college.edu', teacherKey: emailToKey('t1@college.edu'), day: 'TUE', period: 2, subjectId: 's1', classId: 'c1', room: 'CS-101' },
    { id: 'x2', teacherId: 't2@college.edu', teacherKey: emailToKey('t2@college.edu'), day: 'TUE', period: 2, subjectId: 's2', classId: 'c2', room: 'CS-102' },
  ];

  const r1 = runAllocationEngine({
    absentTeacherId: 't1@college.edu',
    date: '2026-12-29',
    source: 'text',
    nowIso: '2026-12-29T03:00:00.000Z',
    isToday: false,
    currentMinutesInTz: 480,
    users,
    departments: depts,
    settings: DEFAULT_SETTINGS,
    timetable,
    leaves: [],
    assignments: [],
    substituteSlots: [],
  });

  const r2 = runAllocationEngine({
    absentTeacherId: 't2@college.edu',
    date: '2026-12-29',
    source: 'text',
    nowIso: '2026-12-29T03:00:00.000Z',
    isToday: false,
    currentMinutesInTz: 480,
    users,
    departments: depts,
    settings: DEFAULT_SETTINGS,
    timetable,
    leaves: [r1.leaveRecord],
    assignments: r1.createdAssignments,
    substituteSlots: r1.createdSlots,
  });

  const s1 = r1.createdAssignments[0].substituteId;
  const s2 = r2.createdAssignments[0].substituteId;
  assert.notEqual(s1, s2);
  assert.equal(new Set([s1, s2]).size, 2);
});

test('substitute taking leave cascades reassignment, and cancellation clears slots', () => {
  const users = [
    makeUser('CSE HOD', 'hod.cse@college.edu', 'cse', 'HOD'),
    makeUser('T1', 't1@college.edu', 'cse'),
    makeUser('Sub1', 'sub1@college.edu', 'cse'),
    makeUser('Sub2', 'sub2@college.edu', 'cse'),
  ];

  const timetable: TimetableEntry[] = [
    { id: 'x1', teacherId: 't1@college.edu', teacherKey: emailToKey('t1@college.edu'), day: 'TUE', period: 1, subjectId: 's1', classId: 'c1', room: 'CS-101' },
  ];

  // Step 1: T1 takes leave -> Sub1 assigned
  const leave1 = runAllocationEngine({
    absentTeacherId: 't1@college.edu',
    date: '2026-12-29',
    source: 'text',
    nowIso: '2026-12-29T03:00:00.000Z',
    isToday: false,
    currentMinutesInTz: 480,
    users,
    departments: depts,
    settings: DEFAULT_SETTINGS,
    timetable,
    leaves: [],
    assignments: [],
    substituteSlots: [],
  });
  assert.equal(leave1.createdAssignments[0].substituteId, 'sub1@college.edu');

  // Step 2: Sub1 later takes leave -> duty is reassigned to Sub2
  const leave2 = runAllocationEngine({
    absentTeacherId: 'sub1@college.edu',
    date: '2026-12-29',
    source: 'text',
    nowIso: '2026-12-29T03:10:00.000Z',
    isToday: false,
    currentMinutesInTz: 480,
    users,
    departments: depts,
    settings: DEFAULT_SETTINGS,
    timetable,
    leaves: [leave1.leaveRecord],
    assignments: leave1.createdAssignments,
    substituteSlots: leave1.createdSlots,
  });

  assert.equal(leave2.updatedAssignments.length, 1);
  assert.equal(leave2.updatedAssignments[0].substituteId, 'sub2@college.edu');
  assert.match(leave2.updatedAssignments[0].reason, /Reassigned from Sub1/);
  assert.equal(leave2.deletedSlotIds.length, 1);

  // Step 3: Cancel T1's leave -> cancels the reassigned duty & notifies Sub2
  const cancelPlan = buildCancelLeavePlan({
    leave: leave1.leaveRecord,
    nowIso: '2026-12-29T03:20:00.000Z',
    assignments: leave2.updatedAssignments,
    users,
  });

  assert.equal(cancelPlan.cancelledLeave.status, 'cancelled');
  assert.equal(cancelPlan.cancelledAssignments[0].status, 'cancelled');
  assert.deepEqual(cancelPlan.affectedSubstitutes, ['sub2@college.edu']);
  assert.equal(cancelPlan.deletedSlotIds.length, 1);

  const counts = computeSubCounts(cancelPlan.cancelledAssignments, '2026-12-29');
  assert.equal(counts.size, 0);
});

test('counts update between periods within the same leave request', () => {
  const users = [
    makeUser('CSE HOD', 'hod.cse@college.edu', 'cse', 'HOD'),
    makeUser('Absent', 'absent@college.edu', 'cse'),
    makeUser('Sub A', 'a@college.edu', 'cse'),
    makeUser('Sub B', 'b@college.edu', 'cse'),
  ];

  // Non-adjacent periods 1 and 4 so both stay rested
  const timetable: TimetableEntry[] = [
    { id: 'x1', teacherId: 'absent@college.edu', teacherKey: emailToKey('absent@college.edu'), day: 'TUE', period: 1, subjectId: 's1', classId: 'c1', room: 'CS-101' },
    { id: 'x2', teacherId: 'absent@college.edu', teacherKey: emailToKey('absent@college.edu'), day: 'TUE', period: 4, subjectId: 's2', classId: 'c2', room: 'CS-102' },
  ];

  const result = runAllocationEngine({
    absentTeacherId: 'absent@college.edu',
    date: '2026-12-29',
    source: 'text',
    nowIso: '2026-12-29T03:00:00.000Z',
    isToday: false,
    currentMinutesInTz: 480,
    users,
    departments: depts,
    settings: DEFAULT_SETTINGS,
    timetable,
    leaves: [],
    assignments: [],
    substituteSlots: [],
  });

  // Sub A gets period 1, then Sub B (0 wk < 1 wk) must get period 4
  assert.equal(result.createdAssignments[0].substituteId, 'a@college.edu');
  assert.equal(result.createdAssignments[1].substituteId, 'b@college.edu');
});

test('rejects duplicate active leave for the same teacher and date', () => {
  const existingLeave: LeaveRecord = {
    id: `${emailToKey('absent@college.edu')}_2026-12-29`,
    teacherId: 'absent@college.edu',
    teacherKey: emailToKey('absent@college.edu'),
    date: '2026-12-29',
    source: 'text',
    status: 'active',
    createdAt: '2026-12-29T01:00:00Z',
  };
  const slots: SubstituteSlot[] = [];

  assert.throws(
    () =>
      runAllocationEngine({
        absentTeacherId: 'absent@college.edu',
        date: '2026-12-29',
        source: 'text',
        nowIso: '2026-12-29T02:00:00Z',
        isToday: false,
        currentMinutesInTz: 480,
        users: baseUsers,
        departments: depts,
        settings: DEFAULT_SETTINGS,
        timetable: [],
        leaves: [existingLeave],
        assignments: [],
        substituteSlots: slots,
      }),
    /already recorded/i
  );
});
