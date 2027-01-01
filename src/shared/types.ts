export type UserRole = 'HOD' | 'Teacher';

export type DayCode = 'MON' | 'TUE' | 'WED' | 'THU' | 'FRI' | 'SAT';

export const DAY_CODES: DayCode[] = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];

export const DAY_LABELS: Record<DayCode, string> = {
  MON: 'Monday',
  TUE: 'Tuesday',
  WED: 'Wednesday',
  THU: 'Thursday',
  FRI: 'Friday',
  SAT: 'Saturday',
};

export interface PeriodTime {
  period: number;
  start: string; // HH:MM (24h, Asia/Kolkata)
  end: string;   // HH:MM (24h, Asia/Kolkata)
}

export interface CollegeSettings {
  periodsPerDay: number;
  weeklyLimit: number;
  timezone: string;
  periodTimes: PeriodTime[];
  customAudioLabel?: string;
}

export interface UserProfile {
  id: string; // lowercase email
  name: string;
  email: string; // lowercase
  role: UserRole;
  departmentId: string;
  active: boolean;
  teacherKey: string; // safe alphanumeric key for fixed Firestore doc IDs
  updatedAt?: string;
}

export interface Department {
  id: string;
  name: string;
  hodEmail: string;
}

export interface Subject {
  id: string;
  name: string;
  code?: string;
  departmentId: string;
}

export interface CollegeClass {
  id: string;
  name: string;
  departmentId: string;
}

export interface TimetableEntry {
  id: string; // teacherKey_day_period
  teacherId: string; // lowercase email
  teacherKey: string;
  day: DayCode;
  period: number;
  subjectId: string;
  classId: string;
  room: string;
}

export type LeaveSource = 'voice' | 'text' | 'manual';
export type LeaveStatus = 'active' | 'cancelled';

export interface LeaveRecord {
  id: string; // teacherKey_date
  teacherId: string; // lowercase email
  teacherKey: string;
  date: string; // YYYY-MM-DD
  source: LeaveSource;
  status: LeaveStatus;
  note?: string;
  createdAt: string;
  cancelledAt?: string;
}

export type AssignmentStatus = 'assigned' | 'uncovered' | 'reassigned' | 'cancelled';

export interface Assignment {
  id: string; // date_period_classId
  leaveId: string;
  absentTeacherId: string; // lowercase email
  date: string; // YYYY-MM-DD
  period: number;
  classId: string;
  departmentId: string;
  subjectId: string;
  room: string;
  substituteId: string; // lowercase email, or '' when uncovered
  substituteKey?: string;
  status: AssignmentStatus;
  reason: string;
  createdAt: string;
}

export interface SubstituteSlot {
  id: string; // date_period_teacherKey
  assignmentId: string;
  teacherId: string;
  date: string;
  period: number;
}

export type NotificationType =
  | 'substitute_assigned'
  | 'leave_confirmed'
  | 'leave_cancelled'
  | 'reassigned'
  | 'uncovered_alert';

export type EmailStatus = 'pending' | 'sent' | 'failed' | 'not_configured';

export interface AppNotification {
  id: string;
  userId: string; // lowercase email
  type: NotificationType;
  title: string;
  message: string;
  readAt?: string;
  emailStatus: EmailStatus;
  emailError?: string;
  emailSubject?: string;
  emailTo?: string;
  createdAt: string;
}

export interface ScheduleIndex {
  teacherKey: string;
  departmentId: string;
  role: UserRole;
  active: boolean;
  displayLabel: string;
  busySlots: string[]; // e.g. ["MON_1", "MON_3"]
  subHistoryDates: string[]; // YYYY-MM-DD dates of active substitutions
  updatedAt?: string;
}

export interface EmailDigestPayload {
  to: string;
  recipientName: string;
  subject: string;
  text: string;
  html?: string;
  notificationIds: string[];
  type: NotificationType;
}

export interface TeacherSubCounts {
  teacherId: string;
  weekly: number;
  monthly: number;
  total: number;
  lastSubDate: string | null;
}

export interface CollegeSnapshot {
  users: UserProfile[];
  departments: Department[];
  subjects: Subject[];
  classes: CollegeClass[];
  settings: CollegeSettings;
  timetable: TimetableEntry[];
  leaves: LeaveRecord[];
  assignments: Assignment[];
  substituteSlots: SubstituteSlot[];
  notifications: AppNotification[];
}

export const DEFAULT_PERIOD_TIMES: PeriodTime[] = [
  { period: 1, start: '09:00', end: '09:50' },
  { period: 2, start: '09:50', end: '10:40' },
  { period: 3, start: '10:55', end: '11:45' },
  { period: 4, start: '11:45', end: '12:35' },
  { period: 5, start: '13:30', end: '14:20' },
  { period: 6, start: '14:20', end: '15:10' },
  { period: 7, start: '15:10', end: '16:00' },
];

export const DEFAULT_SETTINGS: CollegeSettings = {
  periodsPerDay: 7,
  weeklyLimit: 4,
  timezone: 'Asia/Kolkata',
  periodTimes: DEFAULT_PERIOD_TIMES,
};
