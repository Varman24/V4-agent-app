import { useMemo, useState } from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import { timetableDocId } from '../shared/timeUtils';
import {
  DAY_CODES,
  DAY_LABELS,
  type CollegeClass,
  type CollegeSettings,
  type DayCode,
  type Subject,
  type TimetableEntry,
  type UserProfile,
} from '../shared/types';

interface TimetableEditorProps {
  teacher: UserProfile;
  entries: TimetableEntry[];
  subjects: Subject[];
  classes: CollegeClass[];
  settings: CollegeSettings;
  onSaveSlot: (entry: TimetableEntry) => Promise<void>;
  onDeleteSlot: (id: string) => Promise<void>;
}

export function TimetableEditor({
  teacher,
  entries,
  subjects,
  classes,
  settings,
  onSaveSlot,
  onDeleteSlot,
}: TimetableEditorProps) {
  const [activeDay, setActiveDay] = useState<DayCode>('MON');
  const [editing, setEditing] = useState<{
    day: DayCode;
    period: number;
    subjectId: string;
    classId: string;
    room: string;
    existingId?: string;
  } | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const deptSubjects = useMemo(
    () => subjects.filter((s) => s.departmentId === teacher.departmentId),
    [subjects, teacher.departmentId]
  );
  const allSubjects = deptSubjects.length > 0 ? deptSubjects : subjects;

  const deptClasses = useMemo(
    () => classes.filter((c) => c.departmentId === teacher.departmentId),
    [classes, teacher.departmentId]
  );
  const allClasses = deptClasses.length > 0 ? deptClasses : classes;

  const subjectById = useMemo(() => new Map(subjects.map((s) => [s.id, s])), [subjects]);
  const classById = useMemo(() => new Map(classes.map((c) => [c.id, c])), [classes]);

  const slotMap = useMemo(() => {
    const map = new Map<string, TimetableEntry>();
    for (const e of entries) {
      if (e.teacherId.toLowerCase() === teacher.email.toLowerCase()) {
        map.set(`${e.day}_${e.period}`, e);
      }
    }
    return map;
  }, [entries, teacher.email]);

  const periods = useMemo(
    () => Array.from({ length: settings.periodsPerDay }, (_, i) => i + 1),
    [settings.periodsPerDay]
  );

  const openEditor = (day: DayCode, period: number) => {
    const existing = slotMap.get(`${day}_${period}`);
    setError(null);
    setEditing({
      day,
      period,
      subjectId: existing?.subjectId || allSubjects[0]?.id || '',
      classId: existing?.classId || allClasses[0]?.id || '',
      room: existing?.room || '101',
      existingId: existing?.id,
    });
  };

  const handleSave = async () => {
    if (!editing) return;
    if (!editing.subjectId || !editing.classId || !editing.room.trim()) {
      setError('Select a subject, class, and room.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const entry: TimetableEntry = {
        id: timetableDocId(teacher.teacherKey, editing.day, editing.period),
        teacherId: teacher.email.toLowerCase(),
        teacherKey: teacher.teacherKey,
        day: editing.day,
        period: editing.period,
        subjectId: editing.subjectId,
        classId: editing.classId,
        room: editing.room.trim().slice(0, 48),
      };
      await onSaveSlot(entry);
      setEditing(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save class.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!editing?.existingId) return;
    setSaving(true);
    setError(null);
    try {
      await onDeleteSlot(editing.existingId);
      setEditing(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove class.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Mobile day selector */}
      <div className="flex lg:hidden items-center gap-1.5 overflow-x-auto pb-1">
        {DAY_CODES.map((day) => (
          <button
            key={day}
            type="button"
            onClick={() => setActiveDay(day)}
            className={`min-h-[42px] px-3.5 rounded-xl text-xs font-medium whitespace-nowrap transition-colors ${
              activeDay === day
                ? 'bg-[#7C6AF6] text-white'
                : 'bg-[#10131B] border border-white/[0.08] text-[#9AA3B5] hover:text-white'
            }`}
          >
            {day}
          </button>
        ))}
      </div>

      {/* Mobile list view for selected day */}
      <div className="lg:hidden divide-y divide-white/[0.06] rounded-2xl bg-[#10131B] border border-white/[0.08] overflow-hidden">
        {periods.map((p) => {
          const slot = slotMap.get(`${activeDay}_${p}`);
          const pt = settings.periodTimes.find((t) => t.period === p);
          return (
            <button
              key={p}
              type="button"
              onClick={() => openEditor(activeDay, p)}
              className="w-full min-h-[60px] px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-white/[0.03] transition-colors"
            >
              <div className="min-w-0">
                <p className="text-xs font-mono tabular-nums text-[#9AA3B5]">
                  P{p} · {pt ? `${pt.start}–${pt.end}` : 'Scheduled'}
                </p>
                {slot ? (
                  <>
                    <p className="text-sm font-medium text-white truncate">
                      {subjectById.get(slot.subjectId)?.name || slot.subjectId}
                    </p>
                    <p className="text-xs text-[#9AA3B5]">
                      {classById.get(slot.classId)?.name || slot.classId} · Room {slot.room}
                    </p>
                  </>
                ) : (
                  <p className="text-xs text-[#6C7589] mt-0.5">Free period — tap to add</p>
                )}
              </div>
              <Plus className={`w-4 h-4 shrink-0 ${slot ? 'text-[#6C7589] rotate-45' : 'text-[#7C6AF6]'}`} />
            </button>
          );
        })}
      </div>

      {/* Desktop full Mon–Sat grid */}
      <div className="hidden lg:block overflow-x-auto rounded-2xl bg-[#10131B] border border-white/[0.08]">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="border-b border-white/[0.08]">
              <th className="py-3 px-4 text-xs font-medium text-[#9AA3B5] w-28">Day</th>
              {periods.map((p) => {
                const pt = settings.periodTimes.find((t) => t.period === p);
                return (
                  <th key={p} className="py-3 px-2.5 text-xs font-medium text-[#9AA3B5] min-w-[132px]">
                    <div className="text-white font-mono tabular-nums">Period {p}</div>
                    <div className="text-[11px] font-mono tabular-nums text-[#6C7589]">
                      {pt ? `${pt.start}–${pt.end}` : ''}
                    </div>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-white/[0.06]">
            {DAY_CODES.map((day) => (
              <tr key={day}>
                <td className="py-3 px-4 text-xs font-medium text-[#CBD5E1] whitespace-nowrap">
                  {DAY_LABELS[day]}
                </td>
                {periods.map((p) => {
                  const slot = slotMap.get(`${day}_${p}`);
                  return (
                    <td key={p} className="p-1.5 align-top">
                      <button
                        type="button"
                        onClick={() => openEditor(day, p)}
                        className={`w-full min-h-[68px] p-2.5 rounded-xl text-left transition-colors border ${
                          slot
                            ? 'bg-[#161B26] border-white/[0.08] hover:border-[#7C6AF6]/60'
                            : 'bg-transparent border-dashed border-white/[0.07] hover:border-white/20 text-[#6C7589]'
                        }`}
                      >
                        {slot ? (
                          <div className="space-y-0.5">
                            <p className="text-xs font-semibold text-white line-clamp-1">
                              {subjectById.get(slot.subjectId)?.name || slot.subjectId}
                            </p>
                            <p className="text-[11px] text-[#9AA3B5] line-clamp-1">
                              {classById.get(slot.classId)?.name || slot.classId}
                            </p>
                            <p className="text-[11px] font-mono text-[#7C6AF6]">{slot.room}</p>
                          </div>
                        ) : (
                          <span className="text-[11px]">Free</span>
                        )}
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Slot edit modal */}
      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Edit timetable period">
          <button type="button" aria-label="Close slot editor" onClick={() => setEditing(null)} className="absolute inset-0 bg-black/70" />
          <div className="relative w-full max-w-md bg-[#10131B] border border-white/10 rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-display text-base font-semibold text-white">
                  {DAY_LABELS[editing.day]} · Period {editing.period}
                </h3>
                <p className="text-xs text-[#9AA3B5]">{teacher.name}</p>
              </div>
              <button
                type="button"
                onClick={() => setEditing(null)}
                aria-label="Close"
                className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-xl text-[#9AA3B5] hover:text-white hover:bg-white/[0.06]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {error && <p className="text-xs text-red-300 bg-red-500/10 border border-red-500/25 rounded-lg p-2.5">{error}</p>}

            <div className="space-y-3">
              <div>
                <label htmlFor="slot-subject" className="block text-xs text-[#9AA3B5] mb-1">Subject</label>
                <select
                  id="slot-subject"
                  value={editing.subjectId}
                  onChange={(e) => setEditing({ ...editing, subjectId: e.target.value })}
                  className="w-full min-h-[44px] px-3 rounded-xl bg-[#090B10] border border-white/12 text-sm text-white focus:outline-none focus:border-[#7C6AF6]"
                >
                  {allSubjects.length === 0 && <option value="">No subjects yet</option>}
                  {allSubjects.map((s) => (
                    <option key={s.id} value={s.id}>{s.name}{s.code ? ` (${s.code})` : ''}</option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="slot-class" className="block text-xs text-[#9AA3B5] mb-1">Class</label>
                <select
                  id="slot-class"
                  value={editing.classId}
                  onChange={(e) => setEditing({ ...editing, classId: e.target.value })}
                  className="w-full min-h-[44px] px-3 rounded-xl bg-[#090B10] border border-white/12 text-sm text-white focus:outline-none focus:border-[#7C6AF6]"
                >
                  {allClasses.length === 0 && <option value="">No classes yet</option>}
                  {allClasses.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="slot-room" className="block text-xs text-[#9AA3B5] mb-1">Room</label>
                <input
                  id="slot-room"
                  type="text"
                  maxLength={48}
                  value={editing.room}
                  onChange={(e) => setEditing({ ...editing, room: e.target.value })}
                  className="w-full min-h-[44px] px-3 rounded-xl bg-[#090B10] border border-white/12 text-sm text-white focus:outline-none focus:border-[#7C6AF6]"
                />
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 pt-2">
              {editing.existingId ? (
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleDelete}
                  className="inline-flex items-center gap-1.5 min-h-[44px] px-3.5 rounded-xl bg-red-500/15 hover:bg-red-500/25 text-red-300 text-xs font-medium transition-colors"
                >
                  <Trash2 className="w-4 h-4" />
                  Clear slot
                </button>
              ) : (
                <span />
              )}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setEditing(null)}
                  className="min-h-[44px] px-4 rounded-xl bg-[#161B26] text-xs font-medium text-[#CBD5E1]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={saving || !editing.subjectId || !editing.classId}
                  onClick={handleSave}
                  className="min-h-[44px] px-5 rounded-xl bg-[#7C6AF6] hover:bg-[#6A57EC] text-xs font-semibold text-white disabled:opacity-50"
                >
                  {saving ? 'Saving...' : 'Save period'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
