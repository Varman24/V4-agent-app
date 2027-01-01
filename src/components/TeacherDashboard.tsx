import { useMemo, useState } from 'react';
import { CalendarOff, CheckCircle2, Clock, Mic, Trash2 } from 'lucide-react';
import { computeSubCounts } from '../shared/allocationEngine';
import {
  formatDateDisplay,
  getCurrentPeriod,
  getNowInTimezone,
  hasPeriodEnded,
} from '../shared/timeUtils';
import { TimetableEditor } from './TimetableEditor';
import {
  DAY_LABELS,
  type Assignment,
  type CollegeClass,
  type CollegeSettings,
  type Department,
  type LeaveRecord,
  type Subject,
  type TimetableEntry,
  type UserProfile,
} from '../shared/types';

export type TeacherTab = 'home' | 'timetable' | 'history';

interface TeacherDashboardProps {
  tab: TeacherTab;
  teacher: UserProfile;
  departments: Department[];
  subjects: Subject[];
  classes: CollegeClass[];
  settings: CollegeSettings;
  timetable: TimetableEntry[];
  leaves: LeaveRecord[];
  assignments: Assignment[];
  onOpenReportLeave: () => void;
  onCancelLeave: (leave: LeaveRecord) => Promise<void>;
  onSaveTimetableSlot: (entry: TimetableEntry) => Promise<void>;
  onDeleteTimetableSlot: (id: string) => Promise<void>;
}

export function TeacherDashboard({
  tab,
  teacher,
  departments,
  subjects,
  classes,
  settings,
  timetable,
  leaves,
  assignments,
  onOpenReportLeave,
  onCancelLeave,
  onSaveTimetableSlot,
  onDeleteTimetableSlot,
}: TeacherDashboardProps) {
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const tzNow = getNowInTimezone();
  const currentPeriod = getCurrentPeriod(settings.periodTimes, tzNow.minutes);

  const deptName = useMemo(
    () => departments.find((d) => d.id === teacher.departmentId)?.name || teacher.departmentId,
    [departments, teacher.departmentId]
  );
  const subjectById = useMemo(() => new Map(subjects.map((s) => [s.id, s])), [subjects]);
  const classById = useMemo(() => new Map(classes.map((c) => [c.id, c])), [classes]);
  const ptByPeriod = useMemo(
    () => new Map(settings.periodTimes.map((pt) => [pt.period, pt])),
    [settings.periodTimes]
  );

  const counts = useMemo(() => {
    const map = computeSubCounts(assignments, tzNow.date);
    return (
      map.get(teacher.email.toLowerCase()) || {
        teacherId: teacher.email.toLowerCase(),
        weekly: 0,
        monthly: 0,
        total: 0,
        lastSubDate: null,
      }
    );
  }, [assignments, tzNow.date, teacher.email]);

  const myEmail = teacher.email.toLowerCase();

  const todayClasses = useMemo(() => {
    if (!tzNow.dayCode) return [];
    return timetable
      .filter((t) => t.teacherId.toLowerCase() === myEmail && t.day === tzNow.dayCode)
      .sort((a, b) => a.period - b.period);
  }, [timetable, myEmail, tzNow.dayCode]);

  const todaySubDuties = useMemo(
    () =>
      assignments
        .filter((a) => a.date === tzNow.date && a.status === 'assigned' && a.substituteId.toLowerCase() === myEmail)
        .sort((a, b) => a.period - b.period),
    [assignments, tzNow.date, myEmail]
  );

  const activeLeaveToday = useMemo(
    () => leaves.find((l) => l.teacherId.toLowerCase() === myEmail && l.date === tzNow.date && l.status === 'active'),
    [leaves, myEmail, tzNow.date]
  );

  const myLeaves = useMemo(
    () =>
      leaves
        .filter((l) => l.teacherId.toLowerCase() === myEmail)
        .sort((a, b) => b.date.localeCompare(a.date)),
    [leaves, myEmail]
  );

  const mySubHistory = useMemo(
    () =>
      assignments
        .filter((a) => a.substituteId.toLowerCase() === myEmail)
        .sort((a, b) => (a.date !== b.date ? b.date.localeCompare(a.date) : b.period - a.period)),
    [assignments, myEmail]
  );

  const handleCancel = async (leave: LeaveRecord) => {
    setCancellingId(leave.id);
    try {
      await onCancelLeave(leave);
    } finally {
      setCancellingId(null);
    }
  };

  if (tab === 'timetable') {
    return (
      <div className="space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
          <div>
            <h1 className="font-display text-2xl font-semibold text-white">My timetable</h1>
            <p className="text-xs text-[#9AA3B5] mt-1">
              {deptName} · Tap any slot to add, edit, or clear a class
            </p>
          </div>
        </div>
        <TimetableEditor
          teacher={teacher}
          entries={timetable}
          subjects={subjects}
          classes={classes}
          settings={settings}
          onSaveSlot={onSaveTimetableSlot}
          onDeleteSlot={onDeleteTimetableSlot}
        />
      </div>
    );
  }

  if (tab === 'history') {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="font-display text-2xl font-semibold text-white">Leaves &amp; substitute history</h1>
          <p className="text-xs text-[#9AA3B5] mt-1">
            Weekly window runs Monday to Saturday · Timezone Asia/Kolkata
          </p>
        </div>

        {/* Counts row */}
        <div className="grid grid-cols-3 gap-3">
          <div className="bg-[#10131B] border border-white/[0.08] rounded-2xl p-4">
            <p className="text-xs text-[#9AA3B5]">This week</p>
            <p className="font-mono tabular-nums text-2xl font-semibold text-white mt-1">
              {counts.weekly}
              <span className="text-xs text-[#6C7589] font-normal"> / {settings.weeklyLimit}</span>
            </p>
          </div>
          <div className="bg-[#10131B] border border-white/[0.08] rounded-2xl p-4">
            <p className="text-xs text-[#9AA3B5]">This month</p>
            <p className="font-mono tabular-nums text-2xl font-semibold text-white mt-1">{counts.monthly}</p>
          </div>
          <div className="bg-[#10131B] border border-white/[0.08] rounded-2xl p-4">
            <p className="text-xs text-[#9AA3B5]">All time</p>
            <p className="font-mono tabular-nums text-2xl font-semibold text-white mt-1">{counts.total}</p>
          </div>
        </div>

        {/* My Leaves */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-white">My leaves</h2>
            <button
              type="button"
              onClick={onOpenReportLeave}
              className="min-h-[40px] px-3.5 rounded-xl bg-[#7C6AF6] hover:bg-[#6A57EC] text-white text-xs font-semibold transition-colors"
            >
              Report leave
            </button>
          </div>

          {myLeaves.length === 0 ? (
            <div className="bg-[#10131B] border border-white/[0.08] rounded-2xl p-6 text-center text-xs text-[#9AA3B5]">
              No leave records yet.
            </div>
          ) : (
            <div className="divide-y divide-white/[0.06] bg-[#10131B] border border-white/[0.08] rounded-2xl overflow-hidden">
              {myLeaves.map((leave) => {
                const linked = assignments
                  .filter((a) => a.leaveId === leave.id)
                  .sort((a, b) => a.period - b.period);
                const canCancel = leave.status === 'active' && leave.date >= tzNow.date;
                return (
                  <div key={leave.id} className="p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-white">{formatDateDisplay(leave.date)}</p>
                        <p className="text-xs text-[#9AA3B5] mt-0.5">
                          <span className={leave.status === 'active' ? 'text-[#F97316]' : 'text-[#6C7589]'}>
                            {leave.status === 'active' ? 'Active' : 'Cancelled'}
                          </span>
                          {' · '}Source: {leave.source}
                          {leave.note ? ` · “${leave.note}”` : ''}
                        </p>
                      </div>
                      {canCancel && (
                        <button
                          type="button"
                          disabled={cancellingId === leave.id}
                          onClick={() => handleCancel(leave)}
                          className="inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-xl bg-red-500/12 hover:bg-red-500/22 border border-red-500/25 text-xs font-medium text-red-300 transition-colors whitespace-nowrap shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          {cancellingId === leave.id ? 'Cancelling...' : 'Cancel leave'}
                        </button>
                      )}
                    </div>

                    {linked.length > 0 && (
                      <div className="pl-3 space-y-1 border-t border-white/[0.05] pt-2">
                        {linked.map((a) => (
                          <p key={a.id} className="text-xs text-[#CBD5E1] font-mono tabular-nums">
                            P{a.period} · {classById.get(a.classId)?.name || a.classId} ·{' '}
                            {a.status === 'uncovered' ? (
                              <span className="text-red-400">Uncovered (HOD alerted)</span>
                            ) : a.status === 'cancelled' ? (
                              <span className="text-[#6C7589]">Cancelled</span>
                            ) : (
                              <span className="text-emerald-400">Covered by {a.substituteId}</span>
                            )}
                          </p>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Substitute history */}
        <section className="space-y-3">
          <h2 className="font-display text-base font-semibold text-white">Substitute duties history</h2>
          {mySubHistory.length === 0 ? (
            <div className="bg-[#10131B] border border-white/[0.08] rounded-2xl p-6 text-center text-xs text-[#9AA3B5]">
              No substitute duties assigned yet.
            </div>
          ) : (
            <div className="overflow-x-auto bg-[#10131B] border border-white/[0.08] rounded-2xl">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-white/[0.08] text-[#9AA3B5]">
                  <tr>
                    <th className="py-3 px-4 font-medium">Date</th>
                    <th className="py-3 px-4 font-medium">Period</th>
                    <th className="py-3 px-4 font-medium">Class &amp; Subject</th>
                    <th className="py-3 px-4 font-medium">Room</th>
                    <th className="py-3 px-4 font-medium">Status</th>
                    <th className="py-3 px-4 font-medium">Reason</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {mySubHistory.map((a) => (
                    <tr key={a.id} className="hover:bg-white/[0.02]">
                      <td className="py-3 px-4 font-mono tabular-nums text-white whitespace-nowrap">{a.date}</td>
                      <td className="py-3 px-4 font-mono tabular-nums text-[#CBD5E1]">P{a.period}</td>
                      <td className="py-3 px-4 text-white">
                        {classById.get(a.classId)?.name || a.classId} · {subjectById.get(a.subjectId)?.name || a.subjectId}
                      </td>
                      <td className="py-3 px-4 font-mono text-[#CBD5E1]">{a.room}</td>
                      <td className="py-3 px-4">
                        <span className={a.status === 'cancelled' ? 'text-[#6C7589]' : 'text-emerald-400'}>
                          {a.status === 'cancelled' ? 'Cancelled' : 'Assigned'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-[#9AA3B5] max-w-xs truncate">{a.reason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    );
  }

  // HOME tab
  return (
    <div className="space-y-6">
      {/* Greeting + Primary CTA */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-[#10131B] border border-white/[0.08] rounded-2xl p-5 sm:p-6">
        <div className="space-y-1">
          <p className="text-xs text-[#9AA3B5] font-mono tabular-nums">
            {tzNow.dayCode ? DAY_LABELS[tzNow.dayCode] : 'Sunday'} · {formatDateDisplay(tzNow.date)} · {tzNow.time} IST
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold text-white">
            {teacher.name}
          </h1>
          <p className="text-xs text-[#9AA3B5]">
            {deptName}
            {currentPeriod ? ` · Now: Period ${currentPeriod.period} (${currentPeriod.start}–${currentPeriod.end})` : ' · Outside active period hours'}
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenReportLeave}
          disabled={Boolean(activeLeaveToday)}
          className="w-full md:w-auto inline-flex items-center justify-center gap-2.5 min-h-[54px] px-7 rounded-2xl bg-gradient-to-r from-[#F97316] to-[#EF4444] hover:opacity-95 text-white font-display font-semibold text-base transition-opacity disabled:opacity-45 whitespace-nowrap shrink-0"
        >
          <Mic className="w-5 h-5" />
          <span>{activeLeaveToday ? 'Leave active today' : 'Report leave'}</span>
        </button>
      </div>

      {/* Active leave notice */}
      {activeLeaveToday && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-2xl bg-[#1A1412] border border-orange-500/35">
          <div className="flex items-start gap-3">
            <CalendarOff className="w-5 h-5 text-[#F97316] shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold text-white">You are marked on leave today</p>
              <p className="text-xs text-[#CBD5E1]">
                {assignments.filter((a) => a.leaveId === activeLeaveToday.id && a.status === 'assigned').length} period(s) covered automatically.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={cancellingId === activeLeaveToday.id}
            onClick={() => handleCancel(activeLeaveToday)}
            className="min-h-[44px] px-4 rounded-xl bg-[#2A1D19] hover:bg-[#382620] text-xs font-semibold text-orange-200 transition-colors whitespace-nowrap"
          >
            {cancellingId === activeLeaveToday.id ? 'Cancelling...' : 'Cancel leave'}
          </button>
        </div>
      )}

      {/* Summary KPI strip */}
      <div className="grid grid-cols-3 gap-3">
        <div className="bg-[#10131B] border border-white/[0.08] rounded-2xl p-4">
          <p className="text-xs text-[#9AA3B5]">Week subs</p>
          <p className="font-mono tabular-nums text-2xl font-semibold text-white mt-1">
            {counts.weekly}
            <span className="text-xs font-normal text-[#6C7589]"> / {settings.weeklyLimit}</span>
          </p>
        </div>
        <div className="bg-[#10131B] border border-white/[0.08] rounded-2xl p-4">
          <p className="text-xs text-[#9AA3B5]">Month subs</p>
          <p className="font-mono tabular-nums text-2xl font-semibold text-white mt-1">{counts.monthly}</p>
        </div>
        <div className="bg-[#10131B] border border-white/[0.08] rounded-2xl p-4">
          <p className="text-xs text-[#9AA3B5]">Total subs</p>
          <p className="font-mono tabular-nums text-2xl font-semibold text-white mt-1">{counts.total}</p>
        </div>
      </div>

      {/* Main 2-column content on desktop */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        {/* Today's substitute duties */}
        <section className="space-y-3">
          <h2 className="font-display text-base font-semibold text-white">Today’s substitute duties</h2>
          {todaySubDuties.length === 0 ? (
            <div className="bg-[#10131B] border border-white/[0.08] rounded-2xl p-6 text-center space-y-1">
              <CheckCircle2 className="w-6 h-6 text-[#6C7589] mx-auto" />
              <p className="text-sm font-medium text-white">No substitute duties today</p>
              <p className="text-xs text-[#6C7589]">If you are assigned to cover a class, it appears here immediately.</p>
            </div>
          ) : (
            <div className="divide-y divide-white/[0.06] bg-[#10131B] border border-[#7C6AF6]/35 rounded-2xl overflow-hidden">
              {todaySubDuties.map((duty) => {
                const pt = ptByPeriod.get(duty.period);
                return (
                  <div key={duty.id} className="p-4 flex items-center justify-between gap-3">
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-sm font-semibold text-white">
                        Period {duty.period} · {classById.get(duty.classId)?.name || duty.classId}
                      </p>
                      <p className="text-xs text-[#CBD5E1] truncate">
                        {subjectById.get(duty.subjectId)?.name || duty.subjectId} · Room {duty.room}
                      </p>
                      <p className="text-[11px] text-[#9AA3B5] truncate">{duty.reason}</p>
                    </div>
                    <span className="font-mono tabular-nums text-xs text-[#A99BFF] shrink-0">
                      {pt ? `${pt.start}–${pt.end}` : 'Duty'}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Today's classes */}
        <section className="space-y-3">
          <h2 className="font-display text-base font-semibold text-white">Today’s classes</h2>
          {!tzNow.dayCode ? (
            <div className="bg-[#10131B] border border-white/[0.08] rounded-2xl p-6 text-center text-xs text-[#9AA3B5]">
              Sunday — no scheduled classes.
            </div>
          ) : todayClasses.length === 0 ? (
            <div className="bg-[#10131B] border border-white/[0.08] rounded-2xl p-6 text-center space-y-1">
              <Clock className="w-6 h-6 text-[#6C7589] mx-auto" />
              <p className="text-sm font-medium text-white">No classes scheduled today</p>
              <p className="text-xs text-[#6C7589]">Open My timetable to add your weekly periods.</p>
            </div>
          ) : (
            <div className="divide-y divide-white/[0.06] bg-[#10131B] border border-white/[0.08] rounded-2xl overflow-hidden">
              {todayClasses.map((slot) => {
                const pt = ptByPeriod.get(slot.period);
                const ended = hasPeriodEnded(pt, tzNow.minutes);
                const isNow = currentPeriod?.period === slot.period;
                const cover = activeLeaveToday
                  ? assignments.find((a) => a.date === tzNow.date && a.period === slot.period && a.classId === slot.classId && a.status !== 'cancelled')
                  : undefined;

                return (
                  <div key={slot.id} className="p-4 flex items-center justify-between gap-3">
                    <div className="min-w-0 space-y-0.5">
                      <p className={`text-sm font-semibold ${ended && !cover ? 'text-[#6C7589]' : 'text-white'}`}>
                        Period {slot.period} · {subjectById.get(slot.subjectId)?.name || slot.subjectId}
                        {isNow ? <span className="text-[#7C6AF6] text-xs font-normal ml-2">Now</span> : null}
                      </p>
                      <p className="text-xs text-[#9AA3B5]">
                        {classById.get(slot.classId)?.name || slot.classId} · Room {slot.room}
                        {cover ? (
                          <span className={cover.status === 'uncovered' ? 'text-red-400' : 'text-emerald-400'}>
                            {' '}· {cover.status === 'uncovered' ? 'Uncovered' : `Covered by ${cover.substituteId}`}
                          </span>
                        ) : null}
                      </p>
                    </div>
                    <span className="font-mono tabular-nums text-xs text-[#9AA3B5] shrink-0">
                      {pt ? `${pt.start}–${pt.end}` : ''}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
