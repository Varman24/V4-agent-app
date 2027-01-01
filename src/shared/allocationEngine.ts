import {
  assignmentDocId,
  getDayCodeForDate,
  getMonthKey,
  getWeekBounds,
  hasPeriodEnded,
  leaveDocId,
  substituteSlotDocId,
} from './timeUtils.ts';
import type {
  Assignment,
  CollegeSettings,
  Department,
  LeaveRecord,
  LeaveSource,
  SubstituteSlot,
  TeacherSubCounts,
  TimetableEntry,
  UserProfile,
} from './types.ts';

export interface AllocationInput {
  absentTeacherId: string;
  date: string; // YYYY-MM-DD
  source: LeaveSource;
  note?: string;
  nowIso: string;
  isToday: boolean;
  currentMinutesInTz: number;
  users: UserProfile[];
  departments: Department[];
  settings: CollegeSettings;
  timetable: TimetableEntry[];
  leaves: LeaveRecord[];
  assignments: Assignment[];
  substituteSlots: SubstituteSlot[];
}

export interface UncoveredAlert {
  assignmentId: string;
  period: number;
  classId: string;
  subjectId: string;
  room: string;
  departmentId: string;
  hodEmail: string;
  reason: string;
}

export interface AllocationResult {
  leaveRecord: LeaveRecord;
  createdAssignments: Assignment[];
  updatedAssignments: Assignment[];
  createdSlots: SubstituteSlot[];
  deletedSlotIds: string[];
  uncoveredAlerts: UncoveredAlert[];
  skippedPastPeriods: number[];
  affectedSubstitutes: string[];
  isSunday: boolean;
}

export interface CancelLeaveResult {
  cancelledLeave: LeaveRecord;
  cancelledAssignments: Assignment[];
  deletedSlotIds: string[];
  affectedSubstitutes: string[];
  affectedAbsentTeachers: string[];
}

interface MutableStats {
  weekCount: number;
  monthCount: number;
  totalCount: number;
  lastSubDate: string | null;
  subPeriodsToday: Set<number>;
}

/**
 * Pure helper to compute weekly, monthly, total counts and last substitution date
 * for every user from active assignments.
 */
export function computeSubCounts(
  assignments: Assignment[],
  referenceDate: string
): Map<string, TeacherSubCounts> {
  const { start: weekStart, end: weekEnd } = getWeekBounds(referenceDate);
  const monthKey = getMonthKey(referenceDate);
  const map = new Map<string, TeacherSubCounts>();

  for (const a of assignments) {
    if (a.status !== 'assigned' || !a.substituteId) continue;
    const tid = a.substituteId.toLowerCase();
    let entry = map.get(tid);
    if (!entry) {
      entry = {
        teacherId: tid,
        weekly: 0,
        monthly: 0,
        total: 0,
        lastSubDate: null,
      };
      map.set(tid, entry);
    }
    entry.total += 1;
    if (a.date >= weekStart && a.date <= weekEnd) {
      entry.weekly += 1;
    }
    if (getMonthKey(a.date) === monthKey) {
      entry.monthly += 1;
    }
    if (a.date <= referenceDate && (!entry.lastSubDate || a.date > entry.lastSubDate)) {
      entry.lastSubDate = a.date;
    }
  }

  return map;
}

function compareCandidates(
  a: { user: UserProfile; stats: MutableStats; sameDept: boolean },
  b: { user: UserProfile; stats: MutableStats; sameDept: boolean }
): number {
  // 1. Fewest substitutions this week (fairness beats department)
  if (a.stats.weekCount !== b.stats.weekCount) {
    return a.stats.weekCount - b.stats.weekCount;
  }
  // 2. Fewest substitutions this month
  if (a.stats.monthCount !== b.stats.monthCount) {
    return a.stats.monthCount - b.stats.monthCount;
  }
  // 3. Same department as the absent teacher
  if (a.sameDept !== b.sameDept) {
    return a.sameDept ? -1 : 1;
  }
  // 4. Longest time since last substitution (never assigned comes first)
  const dateA = a.stats.lastSubDate ?? '0000-00-00';
  const dateB = b.stats.lastSubDate ?? '0000-00-00';
  if (dateA !== dateB) {
    return dateA.localeCompare(dateB);
  }
  // 5. User ID (lowercase email)
  return a.user.email.toLowerCase().localeCompare(b.user.email.toLowerCase());
}

/**
 * Deterministic Substitute Allocation Engine.
 * No AI model chooses the substitute. Pure function: inputs -> assignments + reasons.
 */
export function runAllocationEngine(input: AllocationInput): AllocationResult {
  const absentEmail = input.absentTeacherId.toLowerCase();
  const absentUser = input.users.find((u) => u.email.toLowerCase() === absentEmail);
  if (!absentUser) {
    throw new Error(`Absent teacher not found: ${absentEmail}`);
  }

  const leaveId = leaveDocId(absentUser.teacherKey, input.date);
  const existingLeave = input.leaves.find((l) => l.id === leaveId && l.status === 'active');
  if (existingLeave) {
    throw new Error(`Leave already recorded for ${absentUser.name} on ${input.date}.`);
  }

  const dayCode = getDayCodeForDate(input.date);
  const leaveRecord: LeaveRecord = {
    id: leaveId,
    teacherId: absentEmail,
    teacherKey: absentUser.teacherKey,
    date: input.date,
    source: input.source,
    status: 'active',
    ...(input.note ? { note: input.note.slice(0, 240) } : {}),
    createdAt: input.nowIso,
  };

  if (!dayCode) {
    return {
      leaveRecord,
      createdAssignments: [],
      updatedAssignments: [],
      createdSlots: [],
      deletedSlotIds: [],
      uncoveredAlerts: [],
      skippedPastPeriods: [],
      affectedSubstitutes: [],
      isSunday: true,
    };
  }

  const { start: weekStart, end: weekEnd } = getWeekBounds(input.date);
  const monthKey = getMonthKey(input.date);
  const weeklyLimit = input.settings.weeklyLimit || 4;
  const periodTimeByNumber = new Map(input.settings.periodTimes.map((pt) => [pt.period, pt]));
  const deptById = new Map(input.departments.map((d) => [d.id, d]));

  // Active leave set for the target date (including the new absent teacher)
  const onLeaveToday = new Set<string>([absentEmail]);
  for (const lv of input.leaves) {
    if (lv.date === input.date && lv.status === 'active') {
      onLeaveToday.add(lv.teacherId.toLowerCase());
    }
  }

  // Timetable busy periods for that day
  const teachingBusyByTeacher = new Map<string, Set<number>>();
  for (const slot of input.timetable) {
    if (slot.day !== dayCode) continue;
    const tid = slot.teacherId.toLowerCase();
    let set = teachingBusyByTeacher.get(tid);
    if (!set) {
      set = new Set<number>();
      teachingBusyByTeacher.set(tid, set);
    }
    set.add(slot.period);
  }

  // Initialize mutable stats for all active Teachers (never HODs)
  const statsByTeacher = new Map<string, MutableStats>();
  for (const user of input.users) {
    const email = user.email.toLowerCase();
    statsByTeacher.set(email, {
      weekCount: 0,
      monthCount: 0,
      totalCount: 0,
      lastSubDate: null,
      subPeriodsToday: new Set<number>(),
    });
  }

  // Populate historical counts & today's active substitutions
  // Note: If the absent teacher was previously assigned to cover someone else's period today,
  // we must free those slots and reassign those duties!
  const dutiesToReassign: Assignment[] = [];
  const deletedSlotIds: string[] = [];

  for (const a of input.assignments) {
    if (a.status !== 'assigned' || !a.substituteId) continue;
    const subEmail = a.substituteId.toLowerCase();
    const isReassignableToday = a.date === input.date && subEmail === absentEmail;

    if (isReassignableToday) {
      dutiesToReassign.push(a);
      deletedSlotIds.push(substituteSlotDocId(input.date, a.period, absentUser.teacherKey));
      continue;
    }

    const stats = statsByTeacher.get(subEmail);
    if (!stats) continue;
    stats.totalCount += 1;
    if (a.date >= weekStart && a.date <= weekEnd) {
      stats.weekCount += 1;
    }
    if (getMonthKey(a.date) === monthKey) {
      stats.monthCount += 1;
    }
    if (a.date === input.date) {
      stats.subPeriodsToday.add(a.period);
    }
    if (a.date <= input.date && (!stats.lastSubDate || a.date > stats.lastSubDate)) {
      stats.lastSubDate = a.date;
    }
  }

  // Also respect any pre-existing substituteSlots lock documents for today (prevents double booking)
  const lockedSlotSet = new Set<string>();
  for (const s of input.substituteSlots) {
    if (s.date !== input.date) continue;
    if (deletedSlotIds.includes(s.id)) continue;
    lockedSlotSet.add(`${s.period}_${s.teacherId.toLowerCase()}`);
    const stats = statsByTeacher.get(s.teacherId.toLowerCase());
    if (stats) stats.subPeriodsToday.add(s.period);
  }

  // Build ordered list of classes to cover:
  // (a) Absent teacher's own classes on dayCode
  // (b) Existing substitute duties held by absent teacher on input.date (cascade reassignment!)
  interface WorkItem {
    kind: 'own' | 'reassign';
    period: number;
    classId: string;
    subjectId: string;
    room: string;
    departmentId: string;
    absentTeacherId: string;
    existingAssignment?: Assignment;
  }

  const workItems: WorkItem[] = [];
  const skippedPastPeriods: number[] = [];

  const ownClasses = input.timetable
    .filter((t) => t.teacherId.toLowerCase() === absentEmail && t.day === dayCode)
    .sort((a, b) => a.period - b.period);

  for (const cls of ownClasses) {
    if (input.isToday && hasPeriodEnded(periodTimeByNumber.get(cls.period), input.currentMinutesInTz)) {
      skippedPastPeriods.push(cls.period);
      continue;
    }
    workItems.push({
      kind: 'own',
      period: cls.period,
      classId: cls.classId,
      subjectId: cls.subjectId,
      room: cls.room,
      departmentId: absentUser.departmentId,
      absentTeacherId: absentEmail,
    });
  }

  for (const duty of dutiesToReassign) {
    if (input.isToday && hasPeriodEnded(periodTimeByNumber.get(duty.period), input.currentMinutesInTz)) {
      skippedPastPeriods.push(duty.period);
      continue;
    }
    workItems.push({
      kind: 'reassign',
      period: duty.period,
      classId: duty.classId,
      subjectId: duty.subjectId,
      room: duty.room,
      departmentId: duty.departmentId,
      absentTeacherId: duty.absentTeacherId,
      existingAssignment: duty,
    });
  }

  // Cover in strict period order (tie-break by classId for determinism)
  workItems.sort((a, b) => (a.period !== b.period ? a.period - b.period : a.classId.localeCompare(b.classId)));

  const createdAssignments: Assignment[] = [];
  const updatedAssignments: Assignment[] = [];
  const createdSlots: SubstituteSlot[] = [];
  const uncoveredAlerts: UncoveredAlert[] = [];
  const affectedSubsSet = new Set<string>();

  for (const item of workItems) {
    const aId = assignmentDocId(input.date, item.period, item.classId);

    // Filter eligible candidates: active Teacher, not HOD, not on leave, no class, no substitution/slot lock
    const eligible = input.users
      .filter((u) => {
        if (!u.active) return false;
        if (u.role === 'HOD') return false;
        const email = u.email.toLowerCase();
        if (onLeaveToday.has(email)) return false;
        if (teachingBusyByTeacher.get(email)?.has(item.period)) return false;
        const stats = statsByTeacher.get(email);
        if (!stats || stats.subPeriodsToday.has(item.period)) return false;
        if (lockedSlotSet.has(`${item.period}_${email}`)) return false;
        return true;
      })
      .map((u) => {
        const email = u.email.toLowerCase();
        const stats = statsByTeacher.get(email)!;
        const isRested =
          !stats.subPeriodsToday.has(item.period - 1) &&
          !stats.subPeriodsToday.has(item.period + 1);
        const sameDept = u.departmentId === item.departmentId;
        return { user: u, stats, isRested, sameDept };
      });

    // Pool selection: first non-empty pool wins
    const pool1 = eligible.filter((c) => c.isRested && c.stats.weekCount < weeklyLimit);
    const pool2 = eligible.filter((c) => c.isRested && c.stats.weekCount >= weeklyLimit);
    const pool3 = eligible.filter((c) => !c.isRested);

    let chosenPool = pool1;
    let poolLabel = `Rested (<${weeklyLimit}/wk)`;
    if (pool1.length === 0 && pool2.length > 0) {
      chosenPool = pool2;
      poolLabel = `Rested (${weeklyLimit}+/wk fallback)`;
    } else if (pool1.length === 0 && pool2.length === 0 && pool3.length > 0) {
      chosenPool = pool3;
      poolLabel = 'Back-to-back fallback (no rested teacher free)';
    }

    if (chosenPool.length === 0) {
      const dept = deptById.get(item.departmentId);
      const hodEmail = dept?.hodEmail.toLowerCase() ??
        input.users.find((u) => u.role === 'HOD' && u.active)?.email.toLowerCase() ??
        '';
      const reason =
        item.kind === 'reassign'
          ? `Reassignment failed: no free teacher in Period ${item.period}`
          : `No free teacher available in Period ${item.period}`;

      const assignment: Assignment = {
        id: aId,
        leaveId: item.existingAssignment?.leaveId ?? leaveId,
        absentTeacherId: item.absentTeacherId,
        date: input.date,
        period: item.period,
        classId: item.classId,
        departmentId: item.departmentId,
        subjectId: item.subjectId,
        room: item.room,
        substituteId: '',
        substituteKey: '',
        status: 'uncovered',
        reason,
        createdAt: item.existingAssignment?.createdAt ?? input.nowIso,
      };

      if (item.kind === 'reassign') {
        updatedAssignments.push(assignment);
      } else {
        createdAssignments.push(assignment);
      }

      uncoveredAlerts.push({
        assignmentId: aId,
        period: item.period,
        classId: item.classId,
        subjectId: item.subjectId,
        room: item.room,
        departmentId: item.departmentId,
        hodEmail,
        reason,
      });
      continue;
    }

    chosenPool.sort(compareCandidates);
    const winner = chosenPool[0];
    const winnerEmail = winner.user.email.toLowerCase();
    const prevWeek = winner.stats.weekCount;
    const prevMonth = winner.stats.monthCount;

    const deptLabel = winner.sameDept ? 'same dept' : 'cross dept';
    const prefix = item.kind === 'reassign' ? `Reassigned from ${absentUser.name}: ` : '';
    const reason = `${prefix}${poolLabel} · ${prevWeek} wk / ${prevMonth} mo · ${deptLabel}`.slice(0, 320);

    const assignment: Assignment = {
      id: aId,
      leaveId: item.existingAssignment?.leaveId ?? leaveId,
      absentTeacherId: item.absentTeacherId,
      date: input.date,
      period: item.period,
      classId: item.classId,
      departmentId: item.departmentId,
      subjectId: item.subjectId,
      room: item.room,
      substituteId: winnerEmail,
      substituteKey: winner.user.teacherKey,
      status: 'assigned',
      reason,
      createdAt: item.existingAssignment?.createdAt ?? input.nowIso,
    };

    if (item.kind === 'reassign') {
      updatedAssignments.push(assignment);
    } else {
      createdAssignments.push(assignment);
    }

    createdSlots.push({
      id: substituteSlotDocId(input.date, item.period, winner.user.teacherKey),
      assignmentId: aId,
      teacherId: winnerEmail,
      date: input.date,
      period: item.period,
    });

    affectedSubsSet.add(winnerEmail);

    // Update counts & busy state BEFORE picking the next period
    winner.stats.weekCount += 1;
    winner.stats.monthCount += 1;
    winner.stats.totalCount += 1;
    winner.stats.subPeriodsToday.add(item.period);
    winner.stats.lastSubDate = input.date;
    lockedSlotSet.add(`${item.period}_${winnerEmail}`);
  }

  return {
    leaveRecord,
    createdAssignments,
    updatedAssignments,
    createdSlots,
    deletedSlotIds,
    uncoveredAlerts,
    skippedPastPeriods,
    affectedSubstitutes: Array.from(affectedSubsSet),
    isSunday: false,
  };
}

/**
 * Pure cancellation logic: cancels the leave, marks all linked active/uncovered assignments
 * as cancelled, frees their substitute slot locks, and lists all affected users.
 */
export function buildCancelLeavePlan(params: {
  leave: LeaveRecord;
  nowIso: string;
  assignments: Assignment[];
  users: UserProfile[];
}): CancelLeaveResult {
  const userByEmail = new Map(params.users.map((u) => [u.email.toLowerCase(), u]));
  const cancelledLeave: LeaveRecord = {
    ...params.leave,
    status: 'cancelled',
    cancelledAt: params.nowIso,
  };

  const cancelledAssignments: Assignment[] = [];
  const deletedSlotIds: string[] = [];
  const affectedSubstitutes = new Set<string>();
  const affectedAbsentTeachers = new Set<string>();

  for (const a of params.assignments) {
    if (a.leaveId !== params.leave.id) continue;
    if (a.status === 'cancelled') continue;

    cancelledAssignments.push({
      ...a,
      status: 'cancelled',
      reason: `Leave cancelled on ${params.nowIso.slice(0, 10)}`.slice(0, 320),
    });

    if (a.substituteId) {
      const subEmail = a.substituteId.toLowerCase();
      affectedSubstitutes.add(subEmail);
      const subKey = a.substituteKey || userByEmail.get(subEmail)?.teacherKey;
      if (subKey) {
        deletedSlotIds.push(substituteSlotDocId(a.date, a.period, subKey));
      }
    }
    affectedAbsentTeachers.add(a.absentTeacherId.toLowerCase());
  }

  return {
    cancelledLeave,
    cancelledAssignments,
    deletedSlotIds,
    affectedSubstitutes: Array.from(affectedSubstitutes),
    affectedAbsentTeachers: Array.from(affectedAbsentTeachers),
  };
}
