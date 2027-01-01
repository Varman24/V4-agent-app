import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Calendar, CheckCircle2, Mic, MicOff, X } from 'lucide-react';
import { parseLeaveInput } from '../shared/leaveParser';
import {
  formatDateDisplay,
  getDayCodeForDate,
  getNowInTimezone,
  hasPeriodEnded,
  isValidDateFormat,
} from '../shared/timeUtils';
import {
  isVoiceRecognitionSupported,
  startLeaveVoiceCapture,
  type SpeechRecognitionHandle,
} from '../services/voiceService';
import type {
  CollegeClass,
  CollegeSettings,
  LeaveRecord,
  LeaveSource,
  Subject,
  TimetableEntry,
  UserProfile,
} from '../shared/types';

interface ReportLeaveModalProps {
  open: boolean;
  teacher: UserProfile;
  availableTeachers?: UserProfile[];
  onChangeTeacher?: (teacher: UserProfile) => void;
  timetable: TimetableEntry[];
  subjects: Subject[];
  classes: CollegeClass[];
  settings: CollegeSettings;
  existingLeaves: LeaveRecord[];
  submitting: boolean;
  error: string | null;
  onClose: () => void;
  onConfirm: (params: { date: string; source: LeaveSource; note: string }) => Promise<void>;
}

export function ReportLeaveModal({
  open,
  teacher,
  availableTeachers,
  onChangeTeacher,
  timetable,
  subjects,
  classes,
  settings,
  existingLeaves,
  submitting,
  error,
  onClose,
  onConfirm,
}: ReportLeaveModalProps) {
  const tzNow = getNowInTimezone();
  const [inputText, setInputText] = useState('');
  const [selectedDate, setSelectedDate] = useState(tzNow.date);
  const [source, setSource] = useState<LeaveSource>('text');
  const [listening, setListening] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const recRef = useRef<SpeechRecognitionHandle | null>(null);

  const subjectById = useMemo(() => new Map(subjects.map((s) => [s.id, s])), [subjects]);
  const classById = useMemo(() => new Map(classes.map((c) => [c.id, c])), [classes]);
  const periodTimeByNo = useMemo(
    () => new Map(settings.periodTimes.map((pt) => [pt.period, pt])),
    [settings.periodTimes]
  );

  useEffect(() => {
    if (!open) {
      recRef.current?.stop();
      recRef.current = null;
      setListening(false);
      setVoiceError(null);
      setInputText('');
      setSelectedDate(getNowInTimezone().date);
      setSource('text');
    }
  }, [open]);

  const handleTextChange = (val: string) => {
    setInputText(val);
    setSource('text');
    if (val.trim()) {
      const parsed = parseLeaveInput(val);
      if (parsed.date && !parsed.isPast) {
        setSelectedDate(parsed.date);
      }
    }
  };

  const handleVoiceToggle = async () => {
    if (listening) {
      recRef.current?.stop();
      recRef.current = null;
      setListening(false);
      return;
    }

    setVoiceError(null);
    setListening(true);
    const handle = await startLeaveVoiceCapture({
      onTranscript: (transcript) => {
        setInputText(transcript);
        setSource('voice');
        const parsed = parseLeaveInput(transcript);
        if (parsed.date && !parsed.isPast) {
          setSelectedDate(parsed.date);
        }
      },
      onError: (msg) => setVoiceError(msg),
      onEnd: () => {
        setListening(false);
        recRef.current = null;
      },
    });
    recRef.current = handle;
  };

  const dayCode = isValidDateFormat(selectedDate) ? getDayCodeForDate(selectedDate) : null;
  const isToday = selectedDate === tzNow.date;
  const isPast = selectedDate < tzNow.date;
  const duplicateActive = existingLeaves.some(
    (l) => l.teacherId.toLowerCase() === teacher.email.toLowerCase() && l.date === selectedDate && l.status === 'active'
  );

  const dayClasses = useMemo(() => {
    if (!dayCode) return [];
    return timetable
      .filter((t) => t.teacherId.toLowerCase() === teacher.email.toLowerCase() && t.day === dayCode)
      .sort((a, b) => a.period - b.period)
      .map((entry) => {
        const pt = periodTimeByNo.get(entry.period);
        const ended = isToday && hasPeriodEnded(pt, tzNow.minutes);
        return { entry, pt, ended };
      });
  }, [dayCode, timetable, teacher.email, periodTimeByNo, isToday, tzNow.minutes]);

  const activeToCover = dayClasses.filter((d) => !d.ended);
  const canConfirm = isValidDateFormat(selectedDate) && !isPast && !duplicateActive && !submitting;

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4" role="dialog" aria-modal="true" aria-label="Report leave">
      <button type="button" aria-label="Close report leave modal" onClick={onClose} className="absolute inset-0 bg-black/70" />
      <div className="relative w-full sm:max-w-lg max-h-[92vh] overflow-y-auto bg-[#10131B] border border-white/10 rounded-t-3xl sm:rounded-2xl flex flex-col">
        <div className="flex items-center justify-between px-5 h-16 border-b border-white/[0.08] shrink-0">
          <div>
            <h2 className="font-display text-lg font-semibold text-white">Report leave</h2>
            <p className="text-xs text-[#9AA3B5]">{teacher.name} · Substitutes assigned automatically</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-xl text-[#9AA3B5] hover:text-white hover:bg-white/[0.06]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-5">
          {availableTeachers && availableTeachers.length > 1 && onChangeTeacher && (
            <div className="space-y-1.5">
              <label htmlFor="leave-teacher-select" className="block text-xs font-medium text-[#CBD5E1]">
                Faculty member
              </label>
              <select
                id="leave-teacher-select"
                value={teacher.email}
                onChange={(e) => {
                  const found = availableTeachers.find(
                    (u) => u.email.toLowerCase() === e.target.value.toLowerCase()
                  );
                  if (found) onChangeTeacher(found);
                }}
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#090B10] border border-white/12 text-sm text-white focus:outline-none focus:border-[#7C6AF6]"
              >
                {availableTeachers.map((u) => (
                  <option key={u.id} value={u.email}>
                    {u.name} ({u.role})
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Voice or Text input */}
          <div className="space-y-2.5">
            <label htmlFor="leave-text-input" className="block text-xs font-medium text-[#CBD5E1]">
              Say or type your leave request
            </label>
            <div className="flex items-stretch gap-2">
              <input
                id="leave-text-input"
                type="text"
                value={inputText}
                onChange={(e) => handleTextChange(e.target.value)}
                placeholder='e.g. "I am leave today" or "tomorrow"'
                className="flex-1 min-h-[46px] px-3.5 rounded-xl bg-[#090B10] border border-white/12 text-sm text-white placeholder:text-[#6C7589] focus:outline-none focus:border-[#7C6AF6]"
              />
              <button
                type="button"
                onClick={handleVoiceToggle}
                aria-label={listening ? 'Stop voice capture' : 'Speak leave request'}
                className={`min-w-[48px] min-h-[46px] px-3.5 rounded-xl inline-flex items-center justify-center gap-1.5 text-xs font-medium transition-colors border ${
                  listening
                    ? 'bg-red-500/20 border-red-500/50 text-red-300'
                    : 'bg-[#161B26] border-white/12 text-[#E2E8F0] hover:bg-[#1E2534]'
                }`}
              >
                {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4 text-[#7C6AF6]" />}
                <span className="hidden sm:inline">{listening ? 'Stop' : 'Speak'}</span>
              </button>
            </div>
            {voiceError && (
              <p className="text-xs text-amber-300">{voiceError}</p>
            )}
            {!isVoiceRecognitionSupported() && !voiceError && (
              <p className="text-xs text-[#6C7589]">Voice recognition unavailable here — typing works normally.</p>
            )}
          </div>

          {/* Explicit date picker for future dates */}
          <div className="space-y-2">
            <label htmlFor="leave-date-input" className="block text-xs font-medium text-[#CBD5E1]">
              Leave date
            </label>
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Calendar className="w-4 h-4 text-[#6C7589] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="leave-date-input"
                  type="date"
                  min={tzNow.date}
                  value={selectedDate}
                  onChange={(e) => {
                    setSelectedDate(e.target.value);
                    setSource('manual');
                  }}
                  className="w-full min-h-[46px] pl-10 pr-3 rounded-xl bg-[#090B10] border border-white/12 text-sm font-mono tabular-nums text-white focus:outline-none focus:border-[#7C6AF6]"
                />
              </div>
              <button
                type="button"
                onClick={() => setSelectedDate(tzNow.date)}
                className="min-h-[46px] px-3 rounded-xl bg-[#161B26] border border-white/10 text-xs font-medium text-[#CBD5E1] hover:text-white whitespace-nowrap"
              >
                Today
              </button>
            </div>
          </div>

          {/* Preview affected classes */}
          <div className="space-y-2.5 pt-2 border-t border-white/[0.08]">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-white">
                {formatDateDisplay(selectedDate)}
              </h3>
              <span className="text-xs text-[#9AA3B5] font-mono tabular-nums">
                {dayCode ? `${activeToCover.length} to cover` : 'Sunday · Holiday'}
              </span>
            </div>

            {isPast && (
              <div className="flex items-center gap-2 p-3 rounded-xl bg-red-500/10 border border-red-500/25 text-xs text-red-300">
                <AlertCircle className="w-4 h-4 shrink-0" />
                Cannot report leave for a past date.
              </div>
            )}

            {duplicateActive && (
              <div className="flex items-center gap-2 p-3 rounded-xl bg-amber-500/10 border border-amber-500/25 text-xs text-amber-300">
                <AlertCircle className="w-4 h-4 shrink-0" />
                You already have an active leave recorded for this date.
              </div>
            )}

            {!dayCode ? (
              <p className="text-xs text-[#9AA3B5] py-3">
                Sunday has no scheduled classes. Choose Monday to Saturday if you need substitutes.
              </p>
            ) : dayClasses.length === 0 ? (
              <p className="text-xs text-[#9AA3B5] py-3">
                No classes scheduled on this day. Confirming will record your leave without needing substitutes.
              </p>
            ) : (
              <div className="divide-y divide-white/[0.06] rounded-xl bg-[#090B10] border border-white/[0.08]">
                {dayClasses.map(({ entry, pt, ended }) => (
                  <div key={entry.id} className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs">
                    <div className="min-w-0">
                      <p className={`font-medium ${ended ? 'text-[#6C7589] line-through' : 'text-white'}`}>
                        Period {entry.period} · {classById.get(entry.classId)?.name || entry.classId}
                      </p>
                      <p className="text-[#9AA3B5] truncate">
                        {subjectById.get(entry.subjectId)?.name || entry.subjectId} · Room {entry.room}
                      </p>
                    </div>
                    <span className={`font-mono tabular-nums shrink-0 ${ended ? 'text-[#6C7589]' : 'text-[#A99BFF]'}`}>
                      {ended ? 'Ended' : pt ? `${pt.start}–${pt.end}` : 'Pending'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {error && (
            <div className="flex items-start gap-2 p-3 rounded-xl bg-red-500/10 border border-red-500/25 text-xs text-red-300">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex items-center gap-3 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[48px] px-4 rounded-xl bg-[#161B26] border border-white/10 text-sm font-medium text-[#CBD5E1] hover:text-white transition-colors"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!canConfirm}
              onClick={() => onConfirm({ date: selectedDate, source, note: inputText.trim() })}
              className="flex-1 inline-flex items-center justify-center gap-2 min-h-[48px] px-5 rounded-xl bg-[#7C6AF6] hover:bg-[#6A57EC] text-white font-display font-semibold text-sm transition-colors disabled:opacity-50"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{submitting ? 'Assigning substitutes...' : 'Confirm leave'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
