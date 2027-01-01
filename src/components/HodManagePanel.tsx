import { useState } from 'react';
import { Database, Plus, Save, UserPlus } from 'lucide-react';
import { emailToKey, slugifyId } from '../shared/timeUtils';
import type {
  CollegeClass,
  CollegeSettings,
  Department,
  Subject,
  UserProfile,
  UserRole,
} from '../shared/types';

interface HodManagePanelProps {
  users: UserProfile[];
  departments: Department[];
  subjects: Subject[];
  classes: CollegeClass[];
  settings: CollegeSettings;
  onSaveUser: (user: UserProfile) => Promise<void>;
  onSaveDepartment: (dept: Department) => Promise<void>;
  onSaveSubject: (subject: Subject) => Promise<void>;
  onSaveClass: (cls: CollegeClass) => Promise<void>;
  onSaveSettings: (settings: CollegeSettings) => Promise<void>;
  onLoadSampleData: () => Promise<void>;
}

type ManageSection = 'users' | 'academics' | 'schedule';

export function HodManagePanel({
  users,
  departments,
  subjects,
  classes,
  settings,
  onSaveUser,
  onSaveDepartment,
  onSaveSubject,
  onSaveClass,
  onSaveSettings,
  onLoadSampleData,
}: HodManagePanelProps) {
  const [section, setSection] = useState<ManageSection>('users');
  const [busy, setBusy] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // User form
  const [uName, setUName] = useState('');
  const [uEmail, setUEmail] = useState('');
  const [uRole, setURole] = useState<UserRole>('Teacher');
  const [uDept, setUDept] = useState(departments[0]?.id || 'dept_cse');

  // Dept form
  const [dName, setDName] = useState('');
  const [dHod, setDHod] = useState('');

  // Subject form
  const [sName, setSName] = useState('');
  const [sCode, setSCode] = useState('');
  const [sDept, setSDept] = useState(departments[0]?.id || 'dept_cse');

  // Class form
  const [cName, setCName] = useState('');
  const [cDept, setCDept] = useState(departments[0]?.id || 'dept_cse');

  // Settings draft
  const [draftPeriods, setDraftPeriods] = useState(settings.periodsPerDay);
  const [draftLimit, setDraftLimit] = useState(settings.weeklyLimit);
  const [draftTimes, setDraftTimes] = useState(settings.periodTimes);

  const flash = (type: 'ok' | 'err', text: string) => {
    setFeedback({ type, text });
    window.setTimeout(() => setFeedback(null), 4000);
  };

  const handleAddUser = async (e: React.FormEvent) => {
    e.preventDefault();
    const email = uEmail.trim().toLowerCase();
    if (!uName.trim() || !email.includes('@')) {
      flash('err', 'Enter a valid name and college email.');
      return;
    }
    setBusy('user');
    try {
      await onSaveUser({
        id: email,
        name: uName.trim().slice(0, 120),
        email,
        role: uRole,
        departmentId: uDept || departments[0]?.id || 'dept_cse',
        active: true,
        teacherKey: emailToKey(email),
        updatedAt: new Date().toISOString(),
      });
      setUName('');
      setUEmail('');
      flash('ok', `Added ${email} as ${uRole}.`);
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Failed to save user.');
    } finally {
      setBusy(null);
    }
  };

  const handleToggleActive = async (u: UserProfile) => {
    setBusy(u.id);
    try {
      await onSaveUser({ ...u, active: !u.active, updatedAt: new Date().toISOString() });
      flash('ok', `${u.name} marked ${!u.active ? 'active' : 'inactive'}.`);
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Update failed.');
    } finally {
      setBusy(null);
    }
  };

  const handleAddDept = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dName.trim() || !dHod.trim().includes('@')) {
      flash('err', 'Enter department name and valid HOD email.');
      return;
    }
    setBusy('dept');
    try {
      await onSaveDepartment({
        id: `dept_${slugifyId(dName, 32)}`,
        name: dName.trim(),
        hodEmail: dHod.trim().toLowerCase(),
      });
      setDName('');
      setDHod('');
      flash('ok', `Department "${dName.trim()}" saved.`);
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Failed to save department.');
    } finally {
      setBusy(null);
    }
  };

  const handleAddSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sName.trim()) return;
    setBusy('sub');
    try {
      await onSaveSubject({
        id: `sub_${slugifyId(sCode || sName, 32)}`,
        name: sName.trim(),
        code: sCode.trim().toUpperCase() || undefined,
        departmentId: sDept || departments[0]?.id || 'dept_cse',
      });
      setSName('');
      setSCode('');
      flash('ok', `Subject "${sName.trim()}" saved.`);
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Failed to save subject.');
    } finally {
      setBusy(null);
    }
  };

  const handleAddClass = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cName.trim()) return;
    setBusy('cls');
    try {
      await onSaveClass({
        id: `cls_${slugifyId(cName, 32)}`,
        name: cName.trim(),
        departmentId: cDept || departments[0]?.id || 'dept_cse',
      });
      setCName('');
      flash('ok', `Class "${cName.trim()}" saved.`);
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Failed to save class.');
    } finally {
      setBusy(null);
    }
  };

  const handleSaveSchedule = async () => {
    const count = Math.max(1, Math.min(12, Number(draftPeriods) || 7));
    const trimmed = Array.from({ length: count }, (_, idx) => {
      const p = idx + 1;
      const existing = draftTimes.find((t) => t.period === p);
      return existing || { period: p, start: '09:00', end: '09:50' };
    });
    setBusy('settings');
    try {
      await onSaveSettings({
        ...settings,
        periodsPerDay: count,
        weeklyLimit: Math.max(1, Math.min(20, Number(draftLimit) || 4)),
        timezone: 'Asia/Kolkata',
        periodTimes: trimmed,
      });
      setDraftTimes(trimmed);
      flash('ok', 'Period times and college rules updated.');
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Failed to save settings.');
    } finally {
      setBusy(null);
    }
  };

  const handleSeed = async () => {
    setBusy('seed');
    try {
      await onLoadSampleData();
      flash('ok', 'Loaded 3 departments, 3 HODs, 15 teachers, and full timetables.');
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Failed to load sample data.');
    } finally {
      setBusy(null);
    }
  };

  const deptName = (id: string) => departments.find((d) => d.id === id)?.name || id;

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-[#10131B] border border-white/[0.08] rounded-xl w-fit">
          {([
            ['users', 'Users'],
            ['academics', 'Depts & Classes'],
            ['schedule', 'Period Times'],
          ] as Array<[ManageSection, string]>).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setSection(key)}
              className={`min-h-[40px] px-3.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                section === key ? 'bg-[#7C6AF6] text-white' : 'text-[#9AA3B5] hover:text-white'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <button
          type="button"
          disabled={busy === 'seed'}
          onClick={handleSeed}
          className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-xl bg-[#161B26] hover:bg-[#1E2534] border border-white/12 text-xs font-medium text-[#E2E8F0] transition-colors whitespace-nowrap"
        >
          <Database className="w-4 h-4 text-[#F97316]" />
          {busy === 'seed' ? 'Loading sample data...' : 'Load sample data'}
        </button>
      </div>

      {feedback && (
        <div
          role="status"
          className={`p-3 rounded-xl border text-xs ${
            feedback.type === 'ok'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
              : 'bg-red-500/10 border-red-500/30 text-red-300'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {section === 'users' && (
        <div className="space-y-5">
          <form onSubmit={handleAddUser} className="bg-[#10131B] border border-white/[0.08] rounded-2xl p-5 space-y-4">
            <h2 className="font-display text-base font-semibold text-white">Add faculty member</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <input
                type="text"
                placeholder="Full name"
                value={uName}
                onChange={(e) => setUName(e.target.value)}
                aria-label="Faculty full name"
                className="min-h-[44px] px-3 rounded-xl bg-[#090B10] border border-white/12 text-sm text-white placeholder:text-[#6C7589] focus:outline-none focus:border-[#7C6AF6]"
              />
              <input
                type="email"
                placeholder="college@email.edu"
                value={uEmail}
                onChange={(e) => setUEmail(e.target.value)}
                aria-label="Faculty email address"
                className="min-h-[44px] px-3 rounded-xl bg-[#090B10] border border-white/12 text-sm text-white placeholder:text-[#6C7589] focus:outline-none focus:border-[#7C6AF6]"
              />
              <select
                value={uDept}
                onChange={(e) => setUDept(e.target.value)}
                aria-label="Faculty department"
                className="min-h-[44px] px-3 rounded-xl bg-[#090B10] border border-white/12 text-sm text-white focus:outline-none focus:border-[#7C6AF6]"
              >
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>{d.name}</option>
                ))}
              </select>
              <select
                value={uRole}
                onChange={(e) => setURole(e.target.value as UserRole)}
                aria-label="Faculty role"
                className="min-h-[44px] px-3 rounded-xl bg-[#090B10] border border-white/12 text-sm text-white focus:outline-none focus:border-[#7C6AF6]"
              >
                <option value="Teacher">Teacher</option>
                <option value="HOD">HOD (never substituted)</option>
              </select>
            </div>
            <button
              type="submit"
              disabled={busy === 'user'}
              className="inline-flex items-center gap-2 min-h-[44px] px-4 rounded-xl bg-[#7C6AF6] hover:bg-[#6A57EC] text-white text-xs font-semibold transition-colors disabled:opacity-50"
            >
              <UserPlus className="w-4 h-4" />
              {busy === 'user' ? 'Adding...' : 'Add user'}
            </button>
          </form>

          <div className="overflow-x-auto bg-[#10131B] border border-white/[0.08] rounded-2xl">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-white/[0.08] text-[#9AA3B5]">
                <tr>
                  <th className="py-3 px-4 font-medium">Name</th>
                  <th className="py-3 px-4 font-medium">Email</th>
                  <th className="py-3 px-4 font-medium">Department</th>
                  <th className="py-3 px-4 font-medium">Role</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-4 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {users.map((u) => (
                  <tr key={u.id}>
                    <td className="py-3 px-4 font-medium text-white whitespace-nowrap">{u.name}</td>
                    <td className="py-3 px-4 font-mono text-[#9AA3B5]">{u.email}</td>
                    <td className="py-3 px-4 text-[#CBD5E1]">{deptName(u.departmentId)}</td>
                    <td className="py-3 px-4 text-[#CBD5E1]">{u.role}</td>
                    <td className="py-3 px-4">
                      <span className={u.active ? 'text-emerald-400' : 'text-[#6C7589]'}>
                        {u.active ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        disabled={busy === u.id}
                        onClick={() => handleToggleActive(u)}
                        className="min-h-[36px] px-3 rounded-lg bg-[#161B26] hover:bg-[#1E2534] text-[#CBD5E1] font-medium transition-colors"
                      >
                        {u.active ? 'Deactivate' : 'Activate'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {section === 'academics' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {/* Departments */}
          <div className="bg-[#10131B] border border-white/[0.08] rounded-2xl p-5 space-y-4">
            <h2 className="font-display text-base font-semibold text-white">Departments</h2>
            <form onSubmit={handleAddDept} className="space-y-2.5">
              <input
                type="text"
                placeholder="Department name"
                value={dName}
                onChange={(e) => setDName(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl bg-[#090B10] border border-white/12 text-sm text-white placeholder:text-[#6C7589]"
              />
              <input
                type="email"
                placeholder="HOD email"
                value={dHod}
                onChange={(e) => setDHod(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl bg-[#090B10] border border-white/12 text-sm text-white placeholder:text-[#6C7589]"
              />
              <button
                type="submit"
                disabled={busy === 'dept'}
                className="w-full inline-flex items-center justify-center gap-1.5 min-h-[44px] rounded-xl bg-[#7C6AF6] hover:bg-[#6A57EC] text-xs font-semibold text-white"
              >
                <Plus className="w-4 h-4" /> Save department
              </button>
            </form>
            <div className="divide-y divide-white/[0.06] text-xs">
              {departments.map((d) => (
                <div key={d.id} className="py-2.5">
                  <p className="font-medium text-white">{d.name}</p>
                  <p className="text-[#9AA3B5] font-mono">{d.hodEmail}</p>
                </div>
              ))}
            </div>
          </div>

          {/* Subjects */}
          <div className="bg-[#10131B] border border-white/[0.08] rounded-2xl p-5 space-y-4">
            <h2 className="font-display text-base font-semibold text-white">Subjects</h2>
            <form onSubmit={handleAddSubject} className="space-y-2.5">
              <input
                type="text"
                placeholder="Subject name"
                value={sName}
                onChange={(e) => setSName(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl bg-[#090B10] border border-white/12 text-sm text-white placeholder:text-[#6C7589]"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  placeholder="Code (CS301)"
                  value={sCode}
                  onChange={(e) => setSCode(e.target.value)}
                  className="min-h-[44px] px-3 rounded-xl bg-[#090B10] border border-white/12 text-sm text-white placeholder:text-[#6C7589]"
                />
                <select
                  value={sDept}
                  onChange={(e) => setSDept(e.target.value)}
                  className="min-h-[44px] px-2.5 rounded-xl bg-[#090B10] border border-white/12 text-xs text-white"
                >
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>{d.name}</option>
                  ))}
                </select>
              </div>
              <button
                type="submit"
                disabled={busy === 'sub'}
                className="w-full inline-flex items-center justify-center gap-1.5 min-h-[44px] rounded-xl bg-[#7C6AF6] hover:bg-[#6A57EC] text-xs font-semibold text-white"
              >
                <Plus className="w-4 h-4" /> Save subject
              </button>
            </form>
            <div className="divide-y divide-white/[0.06] text-xs max-h-72 overflow-y-auto">
              {subjects.map((s) => (
                <div key={s.id} className="py-2 flex items-center justify-between gap-2">
                  <span className="text-white truncate">{s.name}</span>
                  <span className="text-[#9AA3B5] font-mono shrink-0">{s.code || deptName(s.departmentId)}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Classes */}
          <div className="bg-[#10131B] border border-white/[0.08] rounded-2xl p-5 space-y-4">
            <h2 className="font-display text-base font-semibold text-white">Classes</h2>
            <form onSubmit={handleAddClass} className="space-y-2.5">
              <input
                type="text"
                placeholder="Class name (e.g. CSE 3-A)"
                value={cName}
                onChange={(e) => setCName(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl bg-[#090B10] border border-white/12 text-sm text-white placeholder:text-[#6C7589]"
              />
              <select
                value={cDept}
                onChange={(e) => setCDept(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl bg-[#090B10] border border-white/12 text-sm text-white"
              >
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>{d.name}</option>
                ))}
              </select>
              <button
                type="submit"
                disabled={busy === 'cls'}
                className="w-full inline-flex items-center justify-center gap-1.5 min-h-[44px] rounded-xl bg-[#7C6AF6] hover:bg-[#6A57EC] text-xs font-semibold text-white"
              >
                <Plus className="w-4 h-4" /> Save class
              </button>
            </form>
            <div className="divide-y divide-white/[0.06] text-xs max-h-72 overflow-y-auto">
              {classes.map((c) => (
                <div key={c.id} className="py-2 flex items-center justify-between gap-2">
                  <span className="text-white">{c.name}</span>
                  <span className="text-[#9AA3B5]">{deptName(c.departmentId)}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {section === 'schedule' && (
        <div className="bg-[#10131B] border border-white/[0.08] rounded-2xl p-5 space-y-5 max-w-2xl">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label htmlFor="periods-per-day" className="block text-xs text-[#9AA3B5] mb-1">Periods per day</label>
              <input
                id="periods-per-day"
                type="number"
                min={1}
                max={12}
                value={draftPeriods}
                onChange={(e) => {
                  const val = Math.max(1, Math.min(12, Number(e.target.value) || 1));
                  setDraftPeriods(val);
                  setDraftTimes((prev) =>
                    Array.from({ length: val }, (_, idx) => {
                      const p = idx + 1;
                      return prev.find((t) => t.period === p) || { period: p, start: '09:00', end: '09:50' };
                    })
                  );
                }}
                className="w-full min-h-[44px] px-3 rounded-xl bg-[#090B10] border border-white/12 text-sm font-mono tabular-nums text-white"
              />
            </div>
            <div>
              <label htmlFor="weekly-limit" className="block text-xs text-[#9AA3B5] mb-1">Soft weekly cap</label>
              <input
                id="weekly-limit"
                type="number"
                min={1}
                max={20}
                value={draftLimit}
                onChange={(e) => setDraftLimit(Math.max(1, Math.min(20, Number(e.target.value) || 4)))}
                className="w-full min-h-[44px] px-3 rounded-xl bg-[#090B10] border border-white/12 text-sm font-mono tabular-nums text-white"
              />
            </div>
          </div>

          <div className="space-y-2">
            {draftTimes.slice(0, draftPeriods).map((pt, idx) => (
              <div key={pt.period} className="grid grid-cols-3 items-center gap-3">
                <span className="text-xs font-mono tabular-nums text-[#CBD5E1]">Period {pt.period}</span>
                <input
                  type="time"
                  value={pt.start}
                  aria-label={`Period ${pt.period} start time`}
                  onChange={(e) =>
                    setDraftTimes((prev) => prev.map((row, i) => (i === idx ? { ...row, start: e.target.value } : row)))
                  }
                  className="min-h-[42px] px-3 rounded-xl bg-[#090B10] border border-white/12 text-xs font-mono tabular-nums text-white"
                />
                <input
                  type="time"
                  value={pt.end}
                  aria-label={`Period ${pt.period} end time`}
                  onChange={(e) =>
                    setDraftTimes((prev) => prev.map((row, i) => (i === idx ? { ...row, end: e.target.value } : row)))
                  }
                  className="min-h-[42px] px-3 rounded-xl bg-[#090B10] border border-white/12 text-xs font-mono tabular-nums text-white"
                />
              </div>
            ))}
          </div>

          <button
            type="button"
            disabled={busy === 'settings'}
            onClick={handleSaveSchedule}
            className="inline-flex items-center gap-2 min-h-[46px] px-5 rounded-xl bg-[#7C6AF6] hover:bg-[#6A57EC] text-xs font-semibold text-white transition-colors disabled:opacity-50"
          >
            <Save className="w-4 h-4" />
            {busy === 'settings' ? 'Saving...' : 'Save period times'}
          </button>
        </div>
      )}
    </div>
  );
}
