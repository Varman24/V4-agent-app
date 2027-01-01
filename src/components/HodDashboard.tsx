import { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Search, UserX } from 'lucide-react';
import { computeSubCounts } from '../shared/allocationEngine';
import { formatDateDisplay, getCurrentPeriod, getNowInTimezone } from '../shared/timeUtils';
import { HodManagePanel } from './HodManagePanel';
import { TimetableEditor } from './TimetableEditor';
import type {
  Assignment,
  CollegeClass,
  CollegeSettings,
  Department,
  LeaveRecord,
  Subject,
  TimetableEntry,
  UserProfile,
} from '../shared/types';

export type HodTab = 'live' | 'timetables' | 'counts' | 'manage';

interface HodDashboardProps {
  tab: HodTab;
  users: UserProfile[];
  departments: Department[];
  subjects: Subject[];
  classes: CollegeClass[];
  settings: CollegeSettings;
  timetable: TimetableEntry[];
  leaves: LeaveRecord[];
  assignments: Assignment[];
  onQuickReportLeaveForTeacher: (teacher: UserProfile) => void;
  onSaveTimetableSlot: (entry: TimetableEntry) => Promise<void>;
  onDeleteTimetableSlot: (id: string) => Promise<void>;
  onSaveUser: (user: UserProfile) => Promise<void>;
  onSaveDepartment: (dept: Department) => Promise<void>;
  onSaveSubject: (subject: Subject) => Promise<void>;
  onSaveClass: (cls: CollegeClass) => Promise<void>;
  onSaveSettings: (settings: CollegeSettings) => Promise<void>;
  onLoadSampleData: () => Promise<void>;
}

export function HodDashboard({
  tab,
  users,
  departments,
  subjects,
  classes,
  settings,
  timetable,
  leaves,
  assignments,
  onQuickReportLeaveForTeacher,
  onSaveTimetableSlot,
  onDeleteTimetableSlot,
  onSaveUser,
  onSaveDepartment,
  onSaveSubject,
  onSaveClass,
  onSaveSettings,
  onLoadSampleData,
}: HodDashboardProps) {
  const tzNow = getNowInTimezone();
  const currentPeriod = getCurrentPeriod(settings.periodTimes, tzNow.minutes);

  const [selectedTeacherEmail, setSelectedTeacherEmail] = useState<string>(
    () => users.find((u) => u.role === 'Teacher')?.email || users[0]?.email || ''
  );
  const [liveDate, setLiveDate] = useState(tzNow.date);
  const [deptFilter, setDeptFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const userByEmail = useMemo(() => new Map(users.map((u) => [u.email.toLowerCase(), u])), [users]);
  const deptById = useMemo(() => new Map(departments.map((d) => [d.id, d])), [departments]);
  const subjectById = useMemo(() => new Map(subjects.map((s) => [s.id, s])), [subjects]);
  const classById = useMemo(() => new Map(classes.map((c) => [c.id, c])), [classes]);
  const ptByPeriod = useMemo(
    () => new Map(settings.periodTimes.map((pt) => [pt.period, pt])),
    [settings.periodTimes]
  );

  const countsMap = useMemo(() => computeSubCounts(assignments, tzNow.date), [assignments, tzNow.date]);

  const teachers = useMemo(
    () => users.filter((u) => u.role === 'Teacher').sort((a, b) => a.name.localeCompare(b.name)),
    [users]
  );

  const activeTeacher = useMemo(
    () =>
      teachers.find((t) => t.email.toLowerCase() === selectedTeacherEmail.toLowerCase()) ||
      teachers[0] ||
      users[0],
    [teachers, selectedTeacherEmail, users]
  );

  const dateAssignments = useMemo(
    () =>
      assignments
        .filter((a) => a.date === liveDate && a.status !== 'cancelled')
        .filter((a) => deptFilter === 'all' || a.departmentId === deptFilter)
        .sort((a, b) => a.period - b.period),
    [assignments, liveDate, deptFilter]
  );

  const uncoveredToday = useMemo(
    () => dateAssignments.filter((a) => a.status === 'uncovered'),
    [dateAssignments]
  );

  const leavesOnDate = useMemo(
    () => leaves.filter((l) => l.date === liveDate && l.status === 'active'),
    [leaves, liveDate]
  );

  const filteredTeachers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return teachers.filter((t) => {
      if (deptFilter !== 'all' && t.departmentId !== deptFilter) return false;
      if (!q) return true;
      return t.name.toLowerCase().includes(q) || t.email.toLowerCase().includes(q);
    });
  }, [teachers, deptFilter, searchQuery]);

  if (tab === 'manage') {
    return (
      <div className="space-y-5">
        <div>
          <h1 className="font-display text-2xl font-semibold text-white">Manage college</h1>
          <p className="text-xs text-[#9AA3B5] mt-1">
            Users, departments, subjects, classes, period timings, and sample data
          </p>
        </div>
        <HodManagePanel
          users={users}
          departments={departments}
          subjects={subjects}
          classes={classes}
          settings={settings}
          onSaveUser={onSaveUser}
          onSaveDepartment={onSaveDepartment}
          onSaveSubject={onSaveSubject}
          onSaveClass={onSaveClass}
          onSaveSettings={onSaveSettings}
          onLoadSampleData={onLoadSampleData}
        />
      </div>
    );
  }

  if (tab === 'timetables') {
    return (
      <div className="space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-semibold text-white">All teacher timetables</h1>
            <p className="text-xs text-[#9AA3B5] mt-1">
              Inspect or edit any faculty member’s weekly schedule
            </p>
          </div>
          {teachers.length > 0 && (
            <div className="flex items-center gap-2">
              <select
                value={activeTeacher?.email || ''}
                onChange={(e) => setSelectedTeacherEmail(e.target.value)}
                aria-label="Select teacher timetable"
                className="min-h-[44px] px-3.5 rounded-xl bg-[#10131B] border border-white/12 text-sm text-white focus:outline-none focus:border-[#7C6AF6]"
              >
                {teachers.map((t) => (
                  <option key={t.id} value={t.email}>
                    {t.name} · {deptById.get(t.departmentId)?.name || t.departmentId}
                  </option>
                ))}
              </select>
              {activeTeacher && (
                <button
                  type="button"
                  onClick={() => onQuickReportLeaveForTeacher(activeTeacher)}
                  className="inline-flex items-center gap-1.5 min-h-[44px] px-3.5 rounded-xl bg-[#161B26] hover:bg-[#1E2534] border border-white/10 text-xs font-medium text-[#E2E8F0] whitespace-nowrap"
                >
                  <UserX className="w-4 h-4 text-[#F97316]" />
                  Mark leave
                </button>
              )}
            </div>
          )}
        </div>

        {activeTeacher ? (
          <TimetableEditor
            teacher={activeTeacher}
            entries={timetable}
            subjects={subjects}
            classes={classes}
            settings={settings}
            onSaveSlot={onSaveTimetableSlot}
            onDeleteSlot={onDeleteTimetableSlot}
          />
        ) : (
          <div className="bg-[#10131B] border border-white/[0.08] rounded-2xl p-8 text-center text-sm text-[#9AA3B5]">
            No teachers registered yet. Open Manage to add faculty or load sample data.
          </div>
        )}
      </div>
    );
  }

  if (tab === 'counts') {
    const history = [...assignments]
      .sort((a, b) => (a.date !== b.date ? b.date.localeCompare(a.date) : b.period - a.period))
      .slice(0, 60);

    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-semibold text-white">Counts &amp; leave records</h1>
            <p className="text-xs text-[#9AA3B5] mt-1">
              Computed from active assignments · Mon–Sat weekly window
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-4 h-4 text-[#6C7589] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search teacher..."
                aria-label="Search teacher"
                className="min-h-[42px] pl-9 pr-3 rounded-xl bg-[#10131B] border border-white/10 text-xs text-white placeholder:text-[#6C7589] focus:outline-none focus:border-[#7C6AF6]"
              />
            </div>
            <select
              value={deptFilter}
              onChange={(e) => setDeptFilter(e.target.value)}
              aria-label="Filter by department"
              className="min-h-[42px] px-3 rounded-xl bg-[#10131B] border border-white/10 text-xs text-white"
            >
              <option value="all">All departments</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>{d.name}</option>
              ))}
            </select>
          </div>
        </div>

        {/* Teacher counts table */}
        <div className="overflow-x-auto bg-[#10131B] border border-white/[0.08] rounded-2xl">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-white/[0.08] text-[#9AA3B5]">
              <tr>
                <th className="py-3 px-4 font-medium">Teacher</th>
                <th className="py-3 px-4 font-medium">Dept</th>
                <th className="py-3 px-4 font-medium text-right">Weekly</th>
                <th className="py-3 px-4 font-medium text-right">Monthly</th>
                <th className="py-3 px-4 font-medium text-right">Total</th>
                <th className="py-3 px-4 font-medium">Last sub</th>
                <th className="py-3 px-4 font-medium text-right">Leaves</th>
                <th className="py-3 px-4 font-medium">Leave dates</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {filteredTeachers.map((t) => {
                const c = countsMap.get(t.email.toLowerCase());
                const tLeaves = leaves
                  .filter((l) => l.teacherId.toLowerCase() === t.email.toLowerCase() && l.status === 'active')
                  .sort((a, b) => b.date.localeCompare(a.date));
                return (
                  <tr key={t.id} className="hover:bg-white/[0.02]">
                    <td className="py-3 px-4 font-medium text-white whitespace-nowrap">{t.name}</td>
                    <td className="py-3 px-4 text-[#9AA3B5] whitespace-nowrap">
                      {deptById.get(t.departmentId)?.name || t.departmentId}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-right text-white">
                      {c?.weekly ?? 0}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-right text-[#CBD5E1]">
                      {c?.monthly ?? 0}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-right text-[#CBD5E1]">
                      {c?.total ?? 0}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-[#9AA3B5] whitespace-nowrap">
                      {c?.lastSubDate || '—'}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-right text-[#F97316]">
                      {tLeaves.length}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-[#9AA3B5] whitespace-nowrap">
                      {tLeaves.length > 0 ? tLeaves.slice(0, 3).map((l) => l.date).join(', ') : '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Full substitution history */}
        <section className="space-y-3">
          <h2 className="font-display text-base font-semibold text-white">Recent substitution history</h2>
          {history.length === 0 ? (
            <div className="bg-[#10131B] border border-white/[0.08] rounded-2xl p-6 text-center text-xs text-[#9AA3B5]">
              No substitutions recorded yet.
            </div>
          ) : (
            <div className="overflow-x-auto bg-[#10131B] border border-white/[0.08] rounded-2xl">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-white/[0.08] text-[#9AA3B5]">
                  <tr>
                    <th className="py-3 px-4 font-medium">Date</th>
                    <th className="py-3 px-4 font-medium">P</th>
                    <th className="py-3 px-4 font-medium">Class &amp; Room</th>
                    <th className="py-3 px-4 font-medium">Absent</th>
                    <th className="py-3 px-4 font-medium">Substitute</th>
                    <th className="py-3 px-4 font-medium">Status</th>
                    <th className="py-3 px-4 font-medium">Reason</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {history.map((a) => (
                    <tr key={a.id} className="hover:bg-white/[0.02]">
                      <td className="py-3 px-4 font-mono tabular-nums text-white whitespace-nowrap">{a.date}</td>
                      <td className="py-3 px-4 font-mono tabular-nums text-[#CBD5E1]">P{a.period}</td>
                      <td className="py-3 px-4 text-white whitespace-nowrap">
                        {classById.get(a.classId)?.name || a.classId} · {a.room}
                      </td>
                      <td className="py-3 px-4 text-[#CBD5E1] whitespace-nowrap">
                        {userByEmail.get(a.absentTeacherId.toLowerCase())?.name || a.absentTeacherId}
                      </td>
                      <td className="py-3 px-4 text-white whitespace-nowrap">
                        {a.substituteId ? userByEmail.get(a.substituteId.toLowerCase())?.name || a.substituteId : '—'}
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={
                            a.status === 'uncovered'
                              ? 'text-red-400 font-medium'
                              : a.status === 'cancelled'
                                ? 'text-[#6C7589]'
                                : 'text-emerald-400'
                          }
                        >
                          {a.status === 'uncovered' ? 'Uncovered' : a.status === 'cancelled' ? 'Cancelled' : 'Assigned'}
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

  // LIVE coverage tab
  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-mono tabular-nums text-[#9AA3B5]">
            {formatDateDisplay(liveDate)} · {tzNow.time} IST
            {currentPeriod ? ` · Current: Period ${currentPeriod.period} (${currentPeriod.start}–${currentPeriod.end})` : ''}
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold text-white mt-1">
            Live coverage
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="date"
            value={liveDate}
            onChange={(e) => setLiveDate(e.target.value)}
            aria-label="Select live coverage date"
            className="min-h-[44px] px-3 rounded-xl bg-[#10131B] border border-white/12 text-xs font-mono tabular-nums text-white"
          />
          <select
            value={deptFilter}
            onChange={(e) => setDeptFilter(e.target.value)}
            aria-label="Filter department"
            className="min-h-[44px] px-3 rounded-xl bg-[#10131B] border border-white/12 text-xs text-white"
          >
            <option value="all">All departments</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>{d.name}</option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => onQuickReportLeaveForTeacher(activeTeacher || users[0])}
            disabled={users.length === 0}
            className="inline-flex items-center gap-1.5 min-h-[44px] px-4 rounded-xl bg-[#7C6AF6] hover:bg-[#6A57EC] text-xs font-semibold text-white transition-colors whitespace-nowrap disabled:opacity-50"
          >
            <UserX className="w-4 h-4" />
            Report leave
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-[#10131B] border border-white/[0.08] rounded-2xl p-4">
          <p className="text-xs text-[#9AA3B5]">Teachers on leave</p>
          <p className="font-mono tabular-nums text-2xl font-semibold text-white mt-1">{leavesOnDate.length}</p>
        </div>
        <div className="bg-[#10131B] border border-white/[0.08] rounded-2xl p-4">
          <p className="text-xs text-[#9AA3B5]">Assigned subs</p>
          <p className="font-mono tabular-nums text-2xl font-semibold text-emerald-400 mt-1">
            {dateAssignments.filter((a) => a.status === 'assigned').length}
          </p>
        </div>
        <div className={`bg-[#10131B] border rounded-2xl p-4 ${uncoveredToday.length > 0 ? 'border-red-500/45' : 'border-white/[0.08]'}`}>
          <p className="text-xs text-[#9AA3B5]">Uncovered periods</p>
          <p className={`font-mono tabular-nums text-2xl font-semibold mt-1 ${uncoveredToday.length > 0 ? 'text-red-400' : 'text-white'}`}>
            {uncoveredToday.length}
          </p>
        </div>
        <div className="bg-[#10131B] border border-white/[0.08] rounded-2xl p-4">
          <p className="text-xs text-[#9AA3B5]">Active faculty</p>
          <p className="font-mono tabular-nums text-2xl font-semibold text-white mt-1">
            {teachers.filter((t) => t.active).length}
          </p>
        </div>
      </div>

      {/* Uncovered-period alerts */}
      {uncoveredToday.length > 0 && (
        <section className="rounded-2xl bg-[#1A0F12] border border-red-500/40 p-4 sm:p-5 space-y-3">
          <div className="flex items-center gap-2 text-red-400">
            <AlertTriangle className="w-5 h-5 shrink-0" />
            <h2 className="font-display text-base font-semibold text-white">
              Uncovered-period alerts ({uncoveredToday.length})
            </h2>
          </div>
          <div className="divide-y divide-red-500/15">
            {uncoveredToday.map((a) => (
              <div key={a.id} className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                <div>
                  <p className="font-semibold text-white">
                    Period {a.period} · {classById.get(a.classId)?.name || a.classId} · {subjectById.get(a.subjectId)?.name || a.subjectId} · Room {a.room}
                  </p>
                  <p className="text-red-300/90 mt-0.5">
                    Absent: {userByEmail.get(a.absentTeacherId.toLowerCase())?.name || a.absentTeacherId} · {a.reason}
                  </p>
                </div>
                <span className="font-mono text-red-300 shrink-0">
                  {deptById.get(a.departmentId)?.name || a.departmentId}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Active substitutions table */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-base font-semibold text-white">
            Substitutions for {formatDateDisplay(liveDate)}
          </h2>
          {teachers.length === 0 && (
            <button
              type="button"
              onClick={onLoadSampleData}
              className="min-h-[40px] px-3.5 rounded-xl bg-[#7C6AF6] hover:bg-[#6A57EC] text-xs font-semibold text-white"
            >
              Load sample data
            </button>
          )}
        </div>

        {dateAssignments.length === 0 ? (
          <div className="bg-[#10131B] border border-white/[0.08] rounded-2xl p-8 text-center space-y-2">
            <CheckCircle2 className="w-7 h-7 text-[#6C7589] mx-auto" />
            <p className="text-sm font-medium text-white">No substitutions needed on this date</p>
            <p className="text-xs text-[#6C7589]">
              When a teacher reports leave, assignments appear here automatically with no approval step required.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto bg-[#10131B] border border-white/[0.08] rounded-2xl">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-white/[0.08] text-[#9AA3B5]">
                <tr>
                  <th className="py-3 px-4 font-medium">Period</th>
                  <th className="py-3 px-4 font-medium">Substitute</th>
                  <th className="py-3 px-4 font-medium">Class</th>
                  <th className="py-3 px-4 font-medium">Subject</th>
                  <th className="py-3 px-4 font-medium">Room</th>
                  <th className="py-3 px-4 font-medium">Absent teacher</th>
                  <th className="py-3 px-4 font-medium">Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {dateAssignments.map((a) => {
                  const pt = ptByPeriod.get(a.period);
                  const isNow = liveDate === tzNow.date && currentPeriod?.period === a.period;
                  return (
                    <tr key={a.id} className={isNow ? 'bg-[#7C6AF6]/10' : 'hover:bg-white/[0.02]'}>
                      <td className="py-3 px-4 font-mono tabular-nums whitespace-nowrap">
                        <span className="text-white font-medium">P{a.period}</span>
                        {pt && <span className="text-[#6C7589] ml-1.5">{pt.start}</span>}
                        {isNow && <span className="text-[#A99BFF] ml-1.5">Live</span>}
                      </td>
                      <td className="py-3 px-4 font-medium whitespace-nowrap">
                        {a.status === 'uncovered' ? (
                          <span className="text-red-400">Uncovered</span>
                        ) : (
                          <span className="text-emerald-400">
                            {userByEmail.get(a.substituteId.toLowerCase())?.name || a.substituteId}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-white whitespace-nowrap">
                        {classById.get(a.classId)?.name || a.classId}
                      </td>
                      <td className="py-3 px-4 text-[#CBD5E1] whitespace-nowrap">
                        {subjectById.get(a.subjectId)?.name || a.subjectId}
                      </td>
                      <td className="py-3 px-4 font-mono text-[#CBD5E1] whitespace-nowrap">{a.room}</td>
                      <td className="py-3 px-4 text-[#9AA3B5] whitespace-nowrap">
                        {userByEmail.get(a.absentTeacherId.toLowerCase())?.name || a.absentTeacherId}
                      </td>
                      <td className="py-3 px-4 text-[#9AA3B5] max-w-xs truncate">{a.reason}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Quick leave trigger list so HOD can test cascading reassignment effortlessly */}
      {teachers.length > 0 && (
        <section className="space-y-3">
          <h2 className="font-display text-base font-semibold text-white">Active teachers on leave today ({leavesOnDate.length})</h2>
          {leavesOnDate.length === 0 ? (
            <p className="text-xs text-[#6C7589]">All teachers are currently marked present for {formatDateDisplay(liveDate)}.</p>
          ) : (
            <div className="divide-y divide-white/[0.06] bg-[#10131B] border border-white/[0.08] rounded-2xl overflow-hidden">
              {leavesOnDate.map((lv) => {
                const u = userByEmail.get(lv.teacherId.toLowerCase());
                return (
                  <div key={lv.id} className="px-4 py-3 flex items-center justify-between gap-3 text-xs">
                    <div>
                      <p className="text-sm font-medium text-white">{u?.name || lv.teacherId}</p>
                      <p className="text-[#9AA3B5]">
                        {u ? deptById.get(u.departmentId)?.name || u.departmentId : ''} · Source: {lv.source}
                        {lv.note ? ` · “${lv.note}”` : ''}
                      </p>
                    </div>
                    <span className="text-[#F97316] font-mono tabular-nums shrink-0">{lv.date}</span>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
