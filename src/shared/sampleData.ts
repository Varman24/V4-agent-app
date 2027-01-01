import { DAY_CODES, DEFAULT_SETTINGS, type AppNotification, type Assignment, type CollegeClass, type CollegeSnapshot, type DayCode, type Department, type LeaveRecord, type Subject, type SubstituteSlot, type TimetableEntry, type UserProfile } from './types.ts';
import { addDays, emailToKey, getDayCodeForDate, getNowInTimezone, timetableDocId } from './timeUtils.ts';

export function buildSampleCollegeData(options?: {
  bootstrapHodEmail?: string;
  now?: Date;
}): CollegeSnapshot {
  const now = options?.now ?? new Date();
  const todayInfo = getNowInTimezone(now);
  const hodBootstrap = options?.bootstrapHodEmail?.trim().toLowerCase() || 'hod.cse@v4college.edu';

  const departments: Department[] = [
    { id: 'dept_cse', name: 'Computer Science', hodEmail: hodBootstrap },
    { id: 'dept_ece', name: 'Electronics & Comm.', hodEmail: 'hod.ece@v4college.edu' },
    { id: 'dept_mech', name: 'Mechanical Engg.', hodEmail: 'hod.mech@v4college.edu' },
  ];

  // 3 HODs + 15 Teachers (5 per department)
  const rawUsers: Array<{ name: string; email: string; role: 'HOD' | 'Teacher'; dept: string }> = [
    // HODs (never assigned as substitutes)
    { name: 'Dr. Kavitha Rao', email: hodBootstrap, role: 'HOD', dept: 'dept_cse' },
    { name: 'Dr. Arvind Menon', email: 'hod.ece@v4college.edu', role: 'HOD', dept: 'dept_ece' },
    { name: 'Dr. Suresh Kulkarni', email: 'hod.mech@v4college.edu', role: 'HOD', dept: 'dept_mech' },

    // CSE (5 Teachers)
    { name: 'Ananya Sharma', email: 'ananya.sharma@v4college.edu', role: 'Teacher', dept: 'dept_cse' },
    { name: 'Vikram Nair', email: 'vikram.nair@v4college.edu', role: 'Teacher', dept: 'dept_cse' },
    { name: 'Priya Iyer', email: 'priya.iyer@v4college.edu', role: 'Teacher', dept: 'dept_cse' },
    { name: 'Rohan Deshmukh', email: 'rohan.deshmukh@v4college.edu', role: 'Teacher', dept: 'dept_cse' },
    { name: 'Meera Krishnan', email: 'meera.krishnan@v4college.edu', role: 'Teacher', dept: 'dept_cse' },

    // ECE (5 Teachers)
    { name: 'Karthik Reddy', email: 'karthik.reddy@v4college.edu', role: 'Teacher', dept: 'dept_ece' },
    { name: 'Divya Patil', email: 'divya.patil@v4college.edu', role: 'Teacher', dept: 'dept_ece' },
    { name: 'Nikhil Verma', email: 'nikhil.verma@v4college.edu', role: 'Teacher', dept: 'dept_ece' },
    { name: 'Sneha Joshi', email: 'sneha.joshi@v4college.edu', role: 'Teacher', dept: 'dept_ece' },
    { name: 'Arjun Pillai', email: 'arjun.pillai@v4college.edu', role: 'Teacher', dept: 'dept_ece' },

    // MECH (5 Teachers)
    { name: 'Rahul Banerjee', email: 'rahul.banerjee@v4college.edu', role: 'Teacher', dept: 'dept_mech' },
    { name: 'Neha Gupta', email: 'neha.gupta@v4college.edu', role: 'Teacher', dept: 'dept_mech' },
    { name: 'Siddharth Rao', email: 'siddharth.rao@v4college.edu', role: 'Teacher', dept: 'dept_mech' },
    { name: 'Pooja Bhat', email: 'pooja.bhat@v4college.edu', role: 'Teacher', dept: 'dept_mech' },
    { name: 'Aditya Sen', email: 'aditya.sen@v4college.edu', role: 'Teacher', dept: 'dept_mech' },
  ];

  const users: UserProfile[] = rawUsers.map((u) => ({
    id: u.email.toLowerCase(),
    name: u.name,
    email: u.email.toLowerCase(),
    role: u.role,
    departmentId: u.dept,
    active: true,
    teacherKey: emailToKey(u.email),
    updatedAt: now.toISOString(),
  }));

  const subjects: Subject[] = [
    // CSE
    { id: 'sub_dsa', name: 'Data Structures', code: 'CS301', departmentId: 'dept_cse' },
    { id: 'sub_dbms', name: 'Database Systems', code: 'CS302', departmentId: 'dept_cse' },
    { id: 'sub_os', name: 'Operating Systems', code: 'CS303', departmentId: 'dept_cse' },
    { id: 'sub_cn', name: 'Computer Networks', code: 'CS304', departmentId: 'dept_cse' },
    { id: 'sub_ml', name: 'Machine Learning', code: 'CS401', departmentId: 'dept_cse' },
    // ECE
    { id: 'sub_dsp', name: 'Digital Signal Processing', code: 'EC301', departmentId: 'dept_ece' },
    { id: 'sub_vlsi', name: 'VLSI Design', code: 'EC302', departmentId: 'dept_ece' },
    { id: 'sub_emb', name: 'Embedded Systems', code: 'EC303', departmentId: 'dept_ece' },
    { id: 'sub_comm', name: 'Communication Theory', code: 'EC304', departmentId: 'dept_ece' },
    { id: 'sub_ant', name: 'Antennas & Wave Prop.', code: 'EC401', departmentId: 'dept_ece' },
    // MECH
    { id: 'sub_thermo', name: 'Thermodynamics', code: 'ME301', departmentId: 'dept_mech' },
    { id: 'sub_fluid', name: 'Fluid Mechanics', code: 'ME302', departmentId: 'dept_mech' },
    { id: 'sub_cad', name: 'CAD / CAM Systems', code: 'ME303', departmentId: 'dept_mech' },
    { id: 'sub_mfg', name: 'Manufacturing Tech', code: 'ME304', departmentId: 'dept_mech' },
    { id: 'sub_dom', name: 'Dynamics of Machinery', code: 'ME401', departmentId: 'dept_mech' },
  ];

  const classes: CollegeClass[] = [
    { id: 'cls_cse_2a', name: 'CSE 2-A', departmentId: 'dept_cse' },
    { id: 'cls_cse_3a', name: 'CSE 3-A', departmentId: 'dept_cse' },
    { id: 'cls_cse_3b', name: 'CSE 3-B', departmentId: 'dept_cse' },
    { id: 'cls_ece_2a', name: 'ECE 2-A', departmentId: 'dept_ece' },
    { id: 'cls_ece_3a', name: 'ECE 3-A', departmentId: 'dept_ece' },
    { id: 'cls_mech_2a', name: 'MECH 2-A', departmentId: 'dept_mech' },
    { id: 'cls_mech_3a', name: 'MECH 3-A', departmentId: 'dept_mech' },
  ];

  const deptSubjects: Record<string, Subject[]> = {
    dept_cse: subjects.filter((s) => s.departmentId === 'dept_cse'),
    dept_ece: subjects.filter((s) => s.departmentId === 'dept_ece'),
    dept_mech: subjects.filter((s) => s.departmentId === 'dept_mech'),
  };
  const deptClasses: Record<string, CollegeClass[]> = {
    dept_cse: classes.filter((c) => c.departmentId === 'dept_cse'),
    dept_ece: classes.filter((c) => c.departmentId === 'dept_ece'),
    dept_mech: classes.filter((c) => c.departmentId === 'dept_mech'),
  };
  const roomPrefix: Record<string, string> = {
    dept_cse: 'CS-',
    dept_ece: 'EC-',
    dept_mech: 'ME-',
  };

  // Full Mon–Sat timetables (7 periods/day) with 2–3 free periods per teacher each day
  // so substitutions always have realistic rested candidates and occasional contention!
  const timetable: TimetableEntry[] = [];
  const teachers = users.filter((u) => u.role === 'Teacher');

  teachers.forEach((teacher, tIdx) => {
    const subs = deptSubjects[teacher.departmentId];
    const clsList = deptClasses[teacher.departmentId];
    const deptLocalIdx = tIdx % 5;

    DAY_CODES.forEach((day: DayCode, dIdx: number) => {
      // Deterministic free periods per teacher/day (2-3 free slots each day)
      const free1 = ((deptLocalIdx * 2 + dIdx) % 7) + 1;
      const free2 = ((deptLocalIdx * 2 + dIdx + 3) % 7) + 1;
      const free3 = (dIdx + deptLocalIdx) % 2 === 0 ? ((deptLocalIdx + dIdx + 5) % 7) + 1 : -1;

      for (let period = 1; period <= DEFAULT_SETTINGS.periodsPerDay; period++) {
        if (period === free1 || period === free2 || period === free3) continue;
        const subject = subs[(deptLocalIdx + dIdx + period) % subs.length];
        const collegeClass = clsList[(deptLocalIdx + period + dIdx) % clsList.length];
        const roomNum = 101 + ((period - 1) % 4) + (deptLocalIdx % 2) * 10;
        timetable.push({
          id: timetableDocId(teacher.teacherKey, day, period),
          teacherId: teacher.email,
          teacherKey: teacher.teacherKey,
          day,
          period,
          subjectId: subject.id,
          classId: collegeClass.id,
          room: `${roomPrefix[teacher.departmentId]}${roomNum}`,
        });
      }
    });
  });

  // Seed a small historical record from earlier this month/week (avoiding today's conflicts)
  // so the fairness sorting & counts display rich real data right after loading.
  const yesterday = addDays(todayInfo.date, -1);
  const twoDaysAgo = addDays(todayInfo.date, -2);
  const validPastDate = getDayCodeForDate(yesterday) ? yesterday : twoDaysAgo;
  const leaves: LeaveRecord[] = [];
  const assignments: Assignment[] = [];
  const substituteSlots: SubstituteSlot[] = [];
  const notifications: AppNotification[] = [];

  if (validPastDate < todayInfo.date && getDayCodeForDate(validPastDate)) {
    const pastDay = getDayCodeForDate(validPastDate)!;
    const sampleAbsent = users.find((u) => u.email === 'rohan.deshmukh@v4college.edu')!;
    const sampleSub1 = users.find((u) => u.email === 'vikram.nair@v4college.edu')!;
    const sampleSub2 = users.find((u) => u.email === 'priya.iyer@v4college.edu')!;
    const sampleClasses = timetable
      .filter((t) => t.teacherId === sampleAbsent.email && t.day === pastDay)
      .slice(0, 2);

    if (sampleClasses.length > 0) {
      const lvId = `${sampleAbsent.teacherKey}_${validPastDate}`;
      leaves.push({
        id: lvId,
        teacherId: sampleAbsent.email,
        teacherKey: sampleAbsent.teacherKey,
        date: validPastDate,
        source: 'text' as const,
        status: 'active' as const,
        note: 'Academic conference travel',
        createdAt: new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString(),
      });

      sampleClasses.forEach((cls, idx) => {
        const sub = idx === 0 ? sampleSub1 : sampleSub2;
        const aId = `${validPastDate}_${cls.period}_${cls.classId}`;
        assignments.push({
          id: aId,
          leaveId: lvId,
          absentTeacherId: sampleAbsent.email,
          date: validPastDate,
          period: cls.period,
          classId: cls.classId,
          departmentId: sampleAbsent.departmentId,
          subjectId: cls.subjectId,
          room: cls.room,
          substituteId: sub.email,
          substituteKey: sub.teacherKey,
          status: 'assigned' as const,
          reason: `Rested (<4/wk) · 0 wk / 0 mo · same dept`,
          createdAt: new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString(),
        });
        substituteSlots.push({
          id: `${validPastDate}_${cls.period}_${sub.teacherKey}`,
          assignmentId: aId,
          teacherId: sub.email,
          date: validPastDate,
          period: cls.period,
        });
      });

      notifications.push({
        id: 'notif_seed_1',
        userId: sampleSub1.email,
        type: 'substitute_assigned' as const,
        title: `Substitute duty on ${validPastDate}`,
        message: `Assigned to cover ${sampleAbsent.name} (${sampleClasses.length} period${sampleClasses.length > 1 ? 's' : ''}).`,
        emailStatus: 'not_configured' as const,
        createdAt: new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString(),
      });
    }
  }

  return {
    users,
    departments,
    subjects,
    classes,
    settings: DEFAULT_SETTINGS,
    timetable,
    leaves,
    assignments,
    substituteSlots,
    notifications,
  };
}
