import { buildCancelLeavePlan, runAllocationEngine, type AllocationInput, type AllocationResult, type CancelLeaveResult } from '../../src/shared/allocationEngine.ts';
import { formatDateDisplay, getNowInTimezone } from '../../src/shared/timeUtils.ts';
import type { Assignment, CollegeClass, EmailDigestPayload, LeaveRecord, Subject, UserProfile } from '../../src/shared/types.ts';

/**
 * Orchestrates the pure deterministic allocation engine on the server and builds
 * clean per-substitute, absent-teacher, and urgent HOD email digests.
 */
export function executeLeaveAllocation(input: Omit<AllocationInput, 'nowIso' | 'isToday' | 'currentMinutesInTz'> & { now?: Date }): {
  allocation: AllocationResult;
  nowIso: string;
} {
  const now = input.now ?? new Date();
  const tzNow = getNowInTimezone(now);
  const allocation = runAllocationEngine({
    ...input,
    nowIso: now.toISOString(),
    isToday: input.date === tzNow.date,
    currentMinutesInTz: tzNow.minutes,
  });
  return { allocation, nowIso: now.toISOString() };
}

export function executeCancelLeave(params: {
  leave: LeaveRecord;
  assignments: Assignment[];
  users: UserProfile[];
  now?: Date;
}): CancelLeaveResult {
  const nowIso = (params.now ?? new Date()).toISOString();
  return buildCancelLeavePlan({
    leave: params.leave,
    nowIso,
    assignments: params.assignments,
    users: params.users,
  });
}

export function buildAllocationEmailDigests(params: {
  date: string;
  absentTeacher: UserProfile;
  assignments: Assignment[];
  users: UserProfile[];
  subjects: Subject[];
  classes: CollegeClass[];
  notificationIdsByUser?: Record<string, string[]>;
}): EmailDigestPayload[] {
  const userByEmail = new Map(params.users.map((u) => [u.email.toLowerCase(), u]));
  const subjectById = new Map(params.subjects.map((s) => [s.id, s]));
  const classById = new Map(params.classes.map((c) => [c.id, c]));
  const dateLabel = formatDateDisplay(params.date);
  const digests: EmailDigestPayload[] = [];

  // Group assigned periods by substitute (ONE email per substitute per leave)
  const bySub = new Map<string, Assignment[]>();
  const uncovered: Assignment[] = [];

  for (const a of params.assignments) {
    if (a.status === 'uncovered') {
      uncovered.push(a);
    } else if (a.status === 'assigned' && a.substituteId) {
      const key = a.substituteId.toLowerCase();
      const list = bySub.get(key) ?? [];
      list.push(a);
      bySub.set(key, list);
    }
  }

  for (const [subEmail, items] of bySub.entries()) {
    const sub = userByEmail.get(subEmail);
    const lines = items
      .sort((a, b) => a.period - b.period)
      .map((a) => {
        const clsName = classById.get(a.classId)?.name || a.classId;
        const subName = subjectById.get(a.subjectId)?.name || a.subjectId;
        return `Period ${a.period} · ${clsName} · ${subName} · Room ${a.room}`;
      });
    digests.push({
      to: subEmail,
      recipientName: sub?.name || subEmail,
      subject: `Substitute Duty: ${dateLabel} (${items.length} period${items.length > 1 ? 's' : ''})`,
      text: [
        `Hello ${sub?.name || 'Faculty'},`,
        `You have been assigned to cover classes for ${params.absentTeacher.name} on ${dateLabel}:`,
        '',
        ...lines,
        '',
        'Please open V4 to view full timetable details.',
      ].join('\n'),
      notificationIds: params.notificationIdsByUser?.[subEmail] || [],
      type: 'substitute_assigned',
    });
  }

  // Absent teacher confirmation summary
  if (params.assignments.length > 0) {
    const summaryLines = params.assignments
      .sort((a, b) => a.period - b.period)
      .map((a) => {
        const clsName = classById.get(a.classId)?.name || a.classId;
        const subLabel =
          a.status === 'uncovered'
            ? 'UNCOVERED (HOD alerted)'
            : userByEmail.get(a.substituteId.toLowerCase())?.name || a.substituteId;
        return `Period ${a.period} · ${clsName} · Covered by: ${subLabel}`;
      });
    digests.push({
      to: params.absentTeacher.email.toLowerCase(),
      recipientName: params.absentTeacher.name,
      subject: `Leave Confirmed: ${dateLabel}`,
      text: [
        `Hello ${params.absentTeacher.name},`,
        `Your leave for ${dateLabel} is recorded. Coverage status:`,
        '',
        ...summaryLines,
      ].join('\n'),
      notificationIds: params.notificationIdsByUser?.[params.absentTeacher.email.toLowerCase()] || [],
      type: 'leave_confirmed',
    });
  }

  // Uncovered alerts (urgent email to HOD)
  if (uncovered.length > 0) {
    const hodEmails = new Set(
      params.users.filter((u) => u.role === 'HOD' && u.active).map((u) => u.email.toLowerCase())
    );
    const lines = uncovered
      .sort((a, b) => a.period - b.period)
      .map((a) => {
        const clsName = classById.get(a.classId)?.name || a.classId;
        const subName = subjectById.get(a.subjectId)?.name || a.subjectId;
        return `URGENT · Period ${a.period} · ${clsName} · ${subName} · Room ${a.room}`;
      });

    for (const hodEmail of hodEmails) {
      digests.push({
        to: hodEmail,
        recipientName: userByEmail.get(hodEmail)?.name || 'HOD',
        subject: `URGENT: ${uncovered.length} uncovered period(s) on ${dateLabel}`,
        text: [
          `No free substitute teacher was found for ${params.absentTeacher.name}'s classes on ${dateLabel}:`,
          '',
          ...lines,
          '',
          'Please open V4 Live Coverage immediately to arrange manual cover.',
        ].join('\n'),
        notificationIds: params.notificationIdsByUser?.[hodEmail] || [],
        type: 'uncovered_alert',
      });
    }
  }

  return digests;
}
