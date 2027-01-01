import { auth } from './firebase';
import type { AllocationResult, CancelLeaveResult } from '../shared/allocationEngine';
import type {
  Assignment,
  CollegeClass,
  CollegeSettings,
  CollegeSnapshot,
  Department,
  EmailDigestPayload,
  EmailStatus,
  LeaveRecord,
  LeaveSource,
  NotificationType,
  Subject,
  SubstituteSlot,
  TimetableEntry,
  UserProfile,
} from '../shared/types';
import type { ParsedLeaveIntent } from '../shared/leaveParser';

async function getIdToken(): Promise<string> {
  const user = auth.currentUser;
  if (!user) throw new Error('Please sign in with Google first.');
  return user.getIdToken();
}

async function authFetch<T>(url: string, options: RequestInit = {}): Promise<T> {
  const token = await getIdToken();
  const res = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...(options.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(typeof data?.error === 'string' ? data.error : `Request failed (${res.status})`);
  }
  return data as T;
}

export async function fetchServerHealth(): Promise<{
  ok: boolean;
  timezone: string;
  email: { configured: boolean };
  bootstrapHodConfigured: boolean;
}> {
  const res = await fetch('/api/health');
  if (!res.ok) throw new Error('Server health check failed.');
  return res.json();
}

export async function fetchServerProfile(): Promise<{
  uid: string;
  email: string;
  emailVerified: boolean;
  name?: string;
  isBootstrapHod: boolean;
  emailServiceConfigured: boolean;
}> {
  return authFetch('/api/profile');
}

export async function parseLeaveOnServer(text: string): Promise<ParsedLeaveIntent> {
  return authFetch('/api/leaves/parse', {
    method: 'POST',
    body: JSON.stringify({ text }),
  });
}

export async function requestAllocationFromServer(payload: {
  absentTeacherId: string;
  date: string;
  source: LeaveSource;
  note?: string;
  users: UserProfile[];
  departments: Department[];
  subjects: Subject[];
  classes: CollegeClass[];
  settings: CollegeSettings;
  timetable: TimetableEntry[];
  leaves: LeaveRecord[];
  assignments: Assignment[];
  substituteSlots: SubstituteSlot[];
}): Promise<{
  allocation: AllocationResult;
  nowIso: string;
  emailDigests: EmailDigestPayload[];
}> {
  return authFetch('/api/leaves/allocate', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function requestCancelLeaveFromServer(payload: {
  leave: LeaveRecord;
  assignments: Assignment[];
  users: UserProfile[];
}): Promise<{ plan: CancelLeaveResult }> {
  return authFetch('/api/leaves/cancel', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function sendEmailDigestsViaServer(digests: EmailDigestPayload[]): Promise<{
  configured: boolean;
  results: Array<{
    to: string;
    notificationIds: string[];
    status: EmailStatus;
    error?: string;
  }>;
}> {
  return authFetch('/api/notifications/send-email', {
    method: 'POST',
    body: JSON.stringify({ digests }),
  });
}

export async function retryEmailViaServer(payload: {
  notificationId: string;
  to: string;
  subject: string;
  text: string;
  type: NotificationType;
}): Promise<{
  configured: boolean;
  result: {
    to: string;
    notificationIds: string[];
    status: EmailStatus;
    error?: string;
  };
}> {
  return authFetch('/api/notifications/retry-email', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function fetchSampleDataFromServer(): Promise<{ data: CollegeSnapshot }> {
  return authFetch('/api/seed/sample', { method: 'POST' });
}
