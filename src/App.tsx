/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  Activity,
  BarChart3,
  CalendarDays,
  History,
  Home,
  LogOut,
  Settings,
  Table2,
  UserCog,
} from 'lucide-react';
import { auth, googleProvider, testFirestoreConnection } from './services/firebase';
import {
  fetchSampleDataFromServer,
  fetchServerProfile,
  requestAllocationFromServer,
  requestCancelLeaveFromServer,
  retryEmailViaServer,
  sendEmailDigestsViaServer,
} from './services/apiClient';
import {
  commitAllocationTransaction,
  commitCancelLeaveTransaction,
  deleteTimetableEntry,
  ensureBootstrapHodUser,
  markNotificationRead,
  saveClassRecord,
  saveDepartmentRecord,
  saveSettingsRecord,
  saveSubjectRecord,
  saveTimetableEntry,
  saveUserRecord,
  seedSampleDataToFirestore,
  subscribeCollegeData,
  subscribeUserProfile,
  updateNotificationEmailStatus,
} from './services/firestoreData';
import { buildCancelLeavePlan, runAllocationEngine } from './shared/allocationEngine';
import { buildSampleCollegeData } from './shared/sampleData';
import { emailToKey, formatDateDisplay, getNowInTimezone, normalizeEmail } from './shared/timeUtils';
import {
  DEFAULT_SETTINGS,
  type AppNotification,
  type CollegeClass,
  type CollegeSettings,
  type CollegeSnapshot,
  type Department,
  type LeaveRecord,
  type LeaveSource,
  type Subject,
  type TimetableEntry,
  type UserProfile,
  type UserRole,
} from './shared/types';
import { AuthScreen } from './components/AuthScreen';
import { ErrorBoundary } from './components/ErrorBoundary';
import { HodDashboard, type HodTab } from './components/HodDashboard';
import { NotificationBell, NotificationDrawer, NotificationPopup } from './components/NotificationCenter';
import { ParticleRingIntro } from './components/ParticleRingIntro';
import { ReportLeaveModal } from './components/ReportLeaveModal';
import { TeacherDashboard, type TeacherTab } from './components/TeacherDashboard';

type AppStage = 'intro' | 'auth' | 'app';

const EMPTY_SNAPSHOT: CollegeSnapshot = {
  users: [],
  departments: [],
  subjects: [],
  classes: [],
  settings: DEFAULT_SETTINGS,
  timetable: [],
  leaves: [],
  assignments: [],
  substituteSlots: [],
  notifications: [],
};

function makeNotificationId(): string {
  return `n_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function V4App() {
  const autostart = useMemo(() => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('autostart') === '1';
  }, []);

  const [stage, setStage] = useState<AppStage>(() => (autostart ? 'auth' : 'intro'));
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [unauthorizedEmail, setUnauthorizedEmail] = useState<string | null>(null);

  // Live Firestore profile + college data
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [snapshot, setSnapshot] = useState<CollegeSnapshot>(EMPTY_SNAPSHOT);
  const [dataError, setDataError] = useState<string | null>(null);

  // Isolated Preview Mode (runs deterministic allocation engine in local React state)
  const [previewMode, setPreviewMode] = useState(false);
  const [previewRole, setPreviewRole] = useState<UserRole>('Teacher');
  const [previewSnapshot, setPreviewSnapshot] = useState<CollegeSnapshot>(() => buildSampleCollegeData());

  // Navigation
  const [teacherTab, setTeacherTab] = useState<TeacherTab>('home');
  const [hodTab, setHodTab] = useState<HodTab>('live');

  // Modals & notifications
  const [leaveModalOpen, setLeaveModalOpen] = useState(false);
  const [leaveTargetTeacher, setLeaveTargetTeacher] = useState<UserProfile | null>(null);
  const [leaveSubmitting, setLeaveSubmitting] = useState(false);
  const [leaveError, setLeaveError] = useState<string | null>(null);
  const [notifOpen, setNotifOpen] = useState(false);
  const [popupNotif, setPopupNotif] = useState<AppNotification | null>(null);
  const [retryingNotifId, setRetryingNotifId] = useState<string | null>(null);
  const seenNotifIdsRef = useRef<Set<string>>(new Set());
  const firstNotifSyncRef = useRef(true);

  const activeData = previewMode ? previewSnapshot : snapshot;

  const activeProfile: UserProfile | null = useMemo(() => {
    if (!previewMode) return profile;
    if (previewRole === 'HOD') {
      return previewSnapshot.users.find((u) => u.role === 'HOD') || previewSnapshot.users[0] || null;
    }
    return previewSnapshot.users.find((u) => u.role === 'Teacher') || previewSnapshot.users[0] || null;
  }, [previewMode, previewRole, previewSnapshot.users, profile]);

  // Startup Firestore connectivity probe
  useEffect(() => {
    testFirestoreConnection();
  }, []);

  // Firebase Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      setAuthError(null);
      setUnauthorizedEmail(null);
      setDataError(null);

      if (!user) {
        setProfile(null);
        setSnapshot(EMPTY_SNAPSHOT);
        setAuthReady(true);
        return;
      }

      if (!user.emailVerified || !user.email) {
        setUnauthorizedEmail(user.email || 'Unverified account');
        setAuthReady(true);
        return;
      }

      try {
        const serverProfile = await fetchServerProfile();
        if (serverProfile.isBootstrapHod) {
          await ensureBootstrapHodUser({
            email: serverProfile.email,
            name: user.displayName || serverProfile.name || 'Head of Department',
            teacherKey: emailToKey(serverProfile.email),
          });
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.warn('Bootstrap check failed:', msg);
        setDataError(`Bootstrap verification error: ${msg}`);
      }

      setAuthReady(true);
    });
    return unsub;
  }, []);

  // Subscribe to user profile doc in Firestore
  useEffect(() => {
    if (previewMode || !authReady || !firebaseUser?.email || !firebaseUser.emailVerified) return;

    const email = normalizeEmail(firebaseUser.email);
    const unsub = subscribeUserProfile(
      email,
      (userProf) => {
        if (!userProf || !userProf.active) {
          setProfile(null);
          setUnauthorizedEmail(email);
          setStage((prev) => (prev === 'intro' ? 'intro' : 'auth'));
          return;
        }
        setProfile(userProf);
        setUnauthorizedEmail(null);
        setStage('app');
      },
      (err) => {
        setDataError(err instanceof Error ? err.message : 'Unable to verify your faculty profile.');
        setUnauthorizedEmail(email);
      }
    );
    return unsub;
  }, [previewMode, authReady, firebaseUser?.email, firebaseUser?.emailVerified]);

  // Subscribe to real-time Firestore collections once authenticated & registered
  useEffect(() => {
    if (previewMode || !profile || !firebaseUser) return;
    const unsub = subscribeCollegeData({
      email: profile.email,
      role: profile.role,
      onUpdate: (partial) => setSnapshot((prev) => ({ ...prev, ...partial })),
      onError: (err) => {
        setDataError(err instanceof Error ? err.message : 'Real-time sync error.');
      },
    });
    return unsub;
  }, [previewMode, profile?.email, profile?.role, firebaseUser]);

  // Real-time pop-up for unread notifications addressed to the current user (plus urgent HOD uncovered alerts)
  useEffect(() => {
    if (!activeProfile) return;
    const myEmail = activeProfile.email.toLowerCase();
    const myPopupNotifs = activeData.notifications.filter(
      (n) =>
        n.userId.toLowerCase() === myEmail ||
        (activeProfile.role === 'HOD' && n.type === 'uncovered_alert')
    );

    if (firstNotifSyncRef.current && myPopupNotifs.length > 0) {
      firstNotifSyncRef.current = false;
      const latestUnread = myPopupNotifs.find((n) => !n.readAt);
      for (const n of myPopupNotifs) seenNotifIdsRef.current.add(n.id);
      if (latestUnread) setPopupNotif(latestUnread);
      return;
    }

    const freshUnread = myPopupNotifs.find((n) => !seenNotifIdsRef.current.has(n.id) && !n.readAt);
    for (const n of myPopupNotifs) seenNotifIdsRef.current.add(n.id);
    if (freshUnread) setPopupNotif(freshUnread);
  }, [activeData.notifications, activeProfile?.email, activeProfile?.role]);

  const visibleNotifications = useMemo(() => {
    if (!activeProfile) return [];
    const myEmail = activeProfile.email.toLowerCase();
    return activeData.notifications.filter(
      (n) => activeProfile.role === 'HOD' || n.userId.toLowerCase() === myEmail
    );
  }, [activeData.notifications, activeProfile]);

  const unreadCount = useMemo(
    () => visibleNotifications.filter((n) => !n.readAt).length,
    [visibleNotifications]
  );

  // --- Auth actions ---
  const handleGoogleSignIn = async () => {
    setAuthLoading(true);
    setAuthError(null);
    setUnauthorizedEmail(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      const rawMsg = err instanceof Error ? err.message : 'Google sign-in failed.';
      const host = typeof window !== 'undefined' ? window.location.hostname : '';
      let friendly = rawMsg;
      if (code === 'auth/popup-closed-by-user' || rawMsg.includes('popup-closed-by-user')) {
        friendly = 'Sign-in popup was closed. Try again when ready.';
      } else if (code === 'auth/popup-blocked' || rawMsg.includes('popup-blocked')) {
        friendly = 'Sign-in popup was blocked by your browser. Allow popups for this site and try again.';
      } else if (code === 'auth/unauthorized-domain' || rawMsg.includes('unauthorized-domain')) {
        friendly = `This domain (${host}) is not authorized in Firebase Authentication. Add it under Authentication → Settings → Authorized domains.`;
      } else if (code === 'auth/operation-not-allowed' || rawMsg.includes('operation-not-allowed')) {
        friendly = 'Google Sign-In is not enabled in Firebase Authentication. Enable Google under Authentication → Sign-in method.';
      } else if (code === 'auth/cancelled-popup-request' || rawMsg.includes('cancelled-popup-request')) {
        friendly = 'Sign-in request was cancelled. Click Continue with Google once and complete the popup.';
      }
      setAuthError(friendly);
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSignOut = async () => {
    setPreviewMode(false);
    setUnauthorizedEmail(null);
    setProfile(null);
    setPopupNotif(null);
    seenNotifIdsRef.current.clear();
    firstNotifSyncRef.current = true;
    if (auth.currentUser) {
      await signOut(auth);
    }
    setStage('auth');
  };

  const handleEnterPreview = (role: UserRole) => {
    setPreviewSnapshot(buildSampleCollegeData());
    setPreviewRole(role);
    setPreviewMode(true);
    setTeacherTab('home');
    setHodTab('live');
    seenNotifIdsRef.current.clear();
    firstNotifSyncRef.current = true;
    setStage('app');
  };

  // --- Leave submission (real server engine + Firestore transaction + Gmail SMTP) ---
  const openReportLeave = useCallback(
    (target?: UserProfile) => {
      setLeaveTargetTeacher(target || activeProfile);
      setLeaveError(null);
      setLeaveModalOpen(true);
    },
    [activeProfile]
  );

  const handleConfirmLeave = async ({
    date,
    source,
    note,
  }: {
    date: string;
    source: LeaveSource;
    note: string;
  }) => {
    const target = leaveTargetTeacher || activeProfile;
    if (!target) return;

    setLeaveSubmitting(true);
    setLeaveError(null);

    try {
      const classById = new Map(activeData.classes.map((c) => [c.id, c]));
      const subjectById = new Map(activeData.subjects.map((s) => [s.id, s]));
      const userByEmail = new Map(activeData.users.map((u) => [u.email.toLowerCase(), u]));
      const dateLabel = formatDateDisplay(date);

      const buildNotifs = (
        allocation: ReturnType<typeof runAllocationEngine>,
        nowIso: string,
        defaultEmailStatus: AppNotification['emailStatus']
      ): AppNotification[] => {
        const list: AppNotification[] = [];
        const allChanged = [...allocation.createdAssignments, ...allocation.updatedAssignments];

        // 1. Group by substitute -> one notification/email per substitute per leave
        const bySub = new Map<string, typeof allChanged>();
        for (const a of allChanged) {
          if (a.status === 'assigned' && a.substituteId) {
            const key = a.substituteId.toLowerCase();
            bySub.set(key, [...(bySub.get(key) || []), a]);
          }
        }
        for (const [subEmail, items] of bySub.entries()) {
          const lines = items
            .sort((a, b) => a.period - b.period)
            .map(
              (a) =>
                `P${a.period} · ${classById.get(a.classId)?.name || a.classId} · ${subjectById.get(a.subjectId)?.name || a.subjectId} · Room ${a.room}`
            );
          list.push({
            id: makeNotificationId(),
            userId: subEmail,
            type: 'substitute_assigned',
            title: `Substitute duty on ${dateLabel}`,
            message: `Covering ${target.name}:\n${lines.join('\n')}`,
            emailStatus: defaultEmailStatus,
            emailSubject: `Substitute Duty: ${dateLabel} (${items.length} period${items.length > 1 ? 's' : ''})`,
            emailTo: subEmail,
            createdAt: nowIso,
          });
        }

        // 2. Absent teacher confirmation
        const coverSummary = allChanged.length
          ? allChanged
              .sort((a, b) => a.period - b.period)
              .map(
                (a) =>
                  `P${a.period} · ${a.status === 'uncovered' ? 'Uncovered (HOD alerted)' : userByEmail.get(a.substituteId.toLowerCase())?.name || a.substituteId}`
              )
              .join('\n')
          : 'No remaining classes require substitutes.';
        list.push({
          id: makeNotificationId(),
          userId: target.email.toLowerCase(),
          type: 'leave_confirmed',
          title: `Leave confirmed · ${dateLabel}`,
          message: coverSummary,
          emailStatus: defaultEmailStatus,
          emailSubject: `Leave Confirmed: ${dateLabel}`,
          emailTo: target.email.toLowerCase(),
          createdAt: nowIso,
        });

        // 3. Urgent uncovered-period alerts to department HOD ONLY
        for (const alert of allocation.uncoveredAlerts) {
          if (!alert.hodEmail) continue;
          list.push({
            id: makeNotificationId(),
            userId: alert.hodEmail.toLowerCase(),
            type: 'uncovered_alert',
            title: `Urgent: Period ${alert.period} uncovered (${dateLabel})`,
            message: `${classById.get(alert.classId)?.name || alert.classId} · ${subjectById.get(alert.subjectId)?.name || alert.subjectId} · Room ${alert.room}. ${alert.reason}.`,
            emailStatus: defaultEmailStatus,
            emailSubject: `URGENT: Uncovered Period ${alert.period} on ${dateLabel}`,
            emailTo: alert.hodEmail.toLowerCase(),
            createdAt: nowIso,
          });
        }

        return list;
      };

      if (previewMode) {
        const now = new Date();
        const tzNow = getNowInTimezone(now);
        const allocation = runAllocationEngine({
          absentTeacherId: target.email,
          date,
          source,
          note,
          nowIso: now.toISOString(),
          isToday: date === tzNow.date,
          currentMinutesInTz: tzNow.minutes,
          users: previewSnapshot.users,
          departments: previewSnapshot.departments,
          settings: previewSnapshot.settings,
          timetable: previewSnapshot.timetable,
          leaves: previewSnapshot.leaves,
          assignments: previewSnapshot.assignments,
          substituteSlots: previewSnapshot.substituteSlots,
        });
        const newNotifs = buildNotifs(allocation, now.toISOString(), 'not_configured');
        const updatedMap = new Map(allocation.updatedAssignments.map((a) => [a.id, a]));
        setPreviewSnapshot((prev) => ({
          ...prev,
          leaves: [...prev.leaves, allocation.leaveRecord],
          assignments: [
            ...prev.assignments.map((a) => updatedMap.get(a.id) || a),
            ...allocation.createdAssignments,
          ],
          substituteSlots: [
            ...prev.substituteSlots.filter((s) => !allocation.deletedSlotIds.includes(s.id)),
            ...allocation.createdSlots,
          ],
          notifications: [...newNotifs, ...prev.notifications],
        }));
        setLeaveModalOpen(false);
        return;
      }

      // Real flow: Server executes deterministic allocation engine -> Firestore transaction commits atomically -> Nodemailer sends emails
      const { allocation, nowIso, emailDigests } = await requestAllocationFromServer({
        absentTeacherId: target.email,
        date,
        source,
        note,
        users: snapshot.users.length > 0 ? snapshot.users : [target],
        departments: snapshot.departments,
        subjects: snapshot.subjects,
        classes: snapshot.classes,
        settings: snapshot.settings,
        timetable: snapshot.timetable,
        leaves: snapshot.leaves,
        assignments: snapshot.assignments,
        substituteSlots: snapshot.substituteSlots,
      });

      const notifs = buildNotifs(allocation, nowIso, 'pending');
      const notifIds = await commitAllocationTransaction({
        allocation,
        notifications: notifs,
      });

      setLeaveModalOpen(false);

      // Map notification IDs to email digests so delivery status is recorded per notification
      if (emailDigests.length > 0) {
        const mappedDigests = emailDigests.map((d) => ({
          ...d,
          notificationIds: notifs
            .filter((n) => n.emailTo?.toLowerCase() === d.to.toLowerCase())
            .map((n) => n.id),
        }));
        const canUpdateEmailStatus = activeProfile?.role === 'HOD';
        try {
          const emailResp = await sendEmailDigestsViaServer(mappedDigests);
          if (canUpdateEmailStatus) {
            for (const res of emailResp.results) {
              for (const nid of res.notificationIds) {
                if (notifIds.includes(nid)) {
                  await updateNotificationEmailStatus(nid, res.status, res.error).catch(() => undefined);
                }
              }
            }
          }
        } catch {
          if (canUpdateEmailStatus) {
            for (const nid of notifIds) {
              await updateNotificationEmailStatus(
                nid,
                'failed',
                'Email request failed; assignment remains active.'
              ).catch(() => undefined);
            }
          }
        }
      }
    } catch (err) {
      setLeaveError(err instanceof Error ? err.message : 'Unable to submit leave.');
    } finally {
      setLeaveSubmitting(false);
    }
  };

  const handleCancelLeave = async (leave: LeaveRecord) => {
    const nowIso = new Date().toISOString();
    const dateLabel = formatDateDisplay(leave.date);

    if (previewMode) {
      const plan = buildCancelLeavePlan({
        leave,
        nowIso,
        assignments: previewSnapshot.assignments,
        users: previewSnapshot.users,
      });
      const newNotifs: AppNotification[] = [
        ...plan.affectedSubstitutes.map((subEmail) => ({
          id: makeNotificationId(),
          userId: subEmail,
          type: 'leave_cancelled' as const,
          title: `Substitute duty cancelled · ${dateLabel}`,
          message: `The leave for ${leave.teacherId} on ${dateLabel} was cancelled. You are no longer needed to cover those periods.`,
          emailStatus: 'not_configured' as const,
          createdAt: nowIso,
        })),
        {
          id: makeNotificationId(),
          userId: leave.teacherId.toLowerCase(),
          type: 'leave_cancelled',
          title: `Leave cancelled · ${dateLabel}`,
          message: `Your leave on ${dateLabel} has been cancelled and affected substitutes were notified.`,
          emailStatus: 'not_configured',
          createdAt: nowIso,
        },
      ];
      const cancelledMap = new Map(plan.cancelledAssignments.map((a) => [a.id, a]));
      setPreviewSnapshot((prev) => ({
        ...prev,
        leaves: prev.leaves.map((l) => (l.id === plan.cancelledLeave.id ? plan.cancelledLeave : l)),
        assignments: prev.assignments.map((a) => cancelledMap.get(a.id) || a),
        substituteSlots: prev.substituteSlots.filter((s) => !plan.deletedSlotIds.includes(s.id)),
        notifications: [...newNotifs, ...prev.notifications],
      }));
      return;
    }

    const { plan } = await requestCancelLeaveFromServer({
      leave,
      assignments: snapshot.assignments,
      users: snapshot.users.length > 0 ? snapshot.users : activeProfile ? [activeProfile] : [],
    });

    const notifications: Array<Omit<AppNotification, 'id'>> = [
      ...plan.affectedSubstitutes.map((subEmail) => ({
        userId: subEmail,
        type: 'leave_cancelled' as const,
        title: `Substitute duty cancelled · ${dateLabel}`,
        message: `Leave on ${dateLabel} was cancelled. Your substitute slot has been released.`,
        emailStatus: 'pending' as const,
        emailTo: subEmail,
        emailSubject: `Substitute Duty Cancelled: ${dateLabel}`,
        createdAt: nowIso,
      })),
      {
        userId: leave.teacherId.toLowerCase(),
        type: 'leave_cancelled',
        title: `Leave cancelled · ${dateLabel}`,
        message: `Your leave on ${dateLabel} has been cancelled.`,
        emailStatus: 'not_configured',
        createdAt: nowIso,
      },
    ];
    await commitCancelLeaveTransaction({ plan, notifications });
  };

  // --- CRUD handlers (preview mode vs Firestore) ---
  const handleSaveTimetableSlot = async (entry: TimetableEntry) => {
    if (previewMode) {
      setPreviewSnapshot((prev) => {
        const exists = prev.timetable.some((t) => t.id === entry.id);
        return {
          ...prev,
          timetable: exists
            ? prev.timetable.map((t) => (t.id === entry.id ? entry : t))
            : [...prev.timetable, entry],
        };
      });
      return;
    }
    await saveTimetableEntry(entry);
  };

  const handleDeleteTimetableSlot = async (id: string) => {
    if (previewMode) {
      setPreviewSnapshot((prev) => ({
        ...prev,
        timetable: prev.timetable.filter((t) => t.id !== id),
      }));
      return;
    }
    await deleteTimetableEntry(id);
  };

  const handleSaveUser = async (user: UserProfile) => {
    if (previewMode) {
      setPreviewSnapshot((prev) => ({
        ...prev,
        users: prev.users.some((u) => u.id === user.id)
          ? prev.users.map((u) => (u.id === user.id ? user : u))
          : [...prev.users, user],
      }));
      return;
    }
    await saveUserRecord(user);
  };

  const handleSaveDepartment = async (dept: Department) => {
    if (previewMode) {
      setPreviewSnapshot((prev) => ({
        ...prev,
        departments: prev.departments.some((d) => d.id === dept.id)
          ? prev.departments.map((d) => (d.id === dept.id ? dept : d))
          : [...prev.departments, dept],
      }));
      return;
    }
    await saveDepartmentRecord(dept);
  };

  const handleSaveSubject = async (subject: Subject) => {
    if (previewMode) {
      setPreviewSnapshot((prev) => ({
        ...prev,
        subjects: prev.subjects.some((s) => s.id === subject.id)
          ? prev.subjects.map((s) => (s.id === subject.id ? subject : s))
          : [...prev.subjects, subject],
      }));
      return;
    }
    await saveSubjectRecord(subject);
  };

  const handleSaveClass = async (cls: CollegeClass) => {
    if (previewMode) {
      setPreviewSnapshot((prev) => ({
        ...prev,
        classes: prev.classes.some((c) => c.id === cls.id)
          ? prev.classes.map((c) => (c.id === cls.id ? cls : c))
          : [...prev.classes, cls],
      }));
      return;
    }
    await saveClassRecord(cls);
  };

  const handleSaveSettings = async (settings: CollegeSettings) => {
    if (previewMode) {
      setPreviewSnapshot((prev) => ({ ...prev, settings }));
      return;
    }
    await saveSettingsRecord(settings);
  };

  const handleLoadSampleData = async () => {
    if (previewMode) {
      setPreviewSnapshot(buildSampleCollegeData());
      return;
    }
    const { data } = await fetchSampleDataFromServer();
    await seedSampleDataToFirestore(data);
  };

  const handleMarkNotifRead = async (id: string) => {
    const nowIso = new Date().toISOString();
    if (previewMode) {
      setPreviewSnapshot((prev) => ({
        ...prev,
        notifications: prev.notifications.map((n) => (n.id === id ? { ...n, readAt: nowIso } : n)),
      }));
      return;
    }
    await markNotificationRead(id);
  };

  const handleMarkAllRead = async () => {
    const unread = visibleNotifications.filter((n) => !n.readAt);
    for (const n of unread) {
      await handleMarkNotifRead(n.id);
    }
  };

  const handleRetryEmail = async (notif: AppNotification) => {
    if (!notif.emailTo) return;
    setRetryingNotifId(notif.id);
    try {
      if (previewMode) {
        setPreviewSnapshot((prev) => ({
          ...prev,
          notifications: prev.notifications.map((n) =>
            n.id === notif.id
              ? {
                  ...n,
                  emailStatus: 'not_configured',
                  emailError: 'Preview mode does not send real SMTP emails. Configure GMAIL_USER and GMAIL_APP_PASSWORD in Secrets.',
                }
              : n
          ),
        }));
        return;
      }
      const { result } = await retryEmailViaServer({
        notificationId: notif.id,
        to: notif.emailTo,
        subject: notif.emailSubject || notif.title,
        text: notif.message,
        type: notif.type,
      });
      await updateNotificationEmailStatus(notif.id, result.status, result.error);
    } finally {
      setRetryingNotifId(null);
    }
  };

  // --- Screen routing ---
  if (stage === 'intro') {
    return <ParticleRingIntro onContinue={() => setStage(activeProfile ? 'app' : 'auth')} />;
  }

  if (stage === 'auth' || !activeProfile) {
    return (
      <AuthScreen
        loading={authLoading || (!previewMode && Boolean(firebaseUser) && !unauthorizedEmail && !authReady)}
        error={authError || dataError}
        unauthorizedEmail={unauthorizedEmail}
        onGoogleSignIn={handleGoogleSignIn}
        onSignOut={handleSignOut}
        onEnterPreview={handleEnterPreview}
        onReplayIntro={() => setStage('intro')}
      />
    );
  }

  const isHod = activeProfile.role === 'HOD';
  const navItems = isHod
    ? [
        { id: 'live', label: 'Live', icon: Activity },
        { id: 'timetables', label: 'Timetables', icon: Table2 },
        { id: 'counts', label: 'Counts', icon: BarChart3 },
        { id: 'manage', label: 'Manage', icon: Settings },
      ]
    : [
        { id: 'home', label: 'Home', icon: Home },
        { id: 'timetable', label: 'Timetable', icon: CalendarDays },
        { id: 'history', label: 'History', icon: History },
      ];

  const currentTabId = isHod ? hodTab : teacherTab;
  const setTabId = (id: string) => {
    if (isHod) setHodTab(id as HodTab);
    else setTeacherTab(id as TeacherTab);
  };

  return (
    <div className="min-h-screen bg-[#090B10] text-[#F1F3F9] flex flex-col lg:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-60 lg:shrink-0 border-r border-white/[0.08] bg-[#0B0E14] sticky top-0 h-screen">
        <div className="h-16 px-6 flex items-center justify-between border-b border-white/[0.06]">
          <span className="font-display text-xl font-bold tracking-tight text-white">V4</span>
          <span className="text-[11px] font-mono text-[#6C7589]">{activeProfile.role}</span>
        </div>

        <nav className="flex-1 p-3 space-y-1" aria-label="Primary navigation">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = currentTabId === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTabId(item.id)}
                className={`w-full min-h-[44px] px-3.5 rounded-xl flex items-center gap-3 text-sm font-medium transition-colors ${
                  active
                    ? 'bg-[#7C6AF6]/18 text-white'
                    : 'text-[#9AA3B5] hover:text-white hover:bg-white/[0.04]'
                }`}
              >
                <Icon className={`w-4.5 h-4.5 ${active ? 'text-[#A99BFF]' : ''}`} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-white/[0.06] space-y-3">
          {previewMode && (
            <button
              type="button"
              onClick={() => {
                const next: UserRole = previewRole === 'HOD' ? 'Teacher' : 'HOD';
                setPreviewRole(next);
                setPopupNotif(null);
                seenNotifIdsRef.current.clear();
                firstNotifSyncRef.current = true;
              }}
              className="w-full min-h-[40px] px-3 rounded-xl bg-[#161B26] border border-white/10 inline-flex items-center justify-center gap-2 text-xs font-medium text-[#CBD5E1] hover:text-white transition-colors"
            >
              <UserCog className="w-4 h-4 text-[#F97316]" />
              Switch to {previewRole === 'HOD' ? 'Teacher' : 'HOD'}
            </button>
          )}
          <div className="space-y-0.5">
            <p className="text-xs font-medium text-white truncate">{activeProfile.name}</p>
            <p className="text-[11px] font-mono text-[#6C7589] truncate">{activeProfile.email}</p>
          </div>
          <button
            type="button"
            onClick={handleSignOut}
            className="w-full min-h-[40px] px-3 rounded-xl hover:bg-white/[0.05] inline-flex items-center gap-2 text-xs font-medium text-[#9AA3B5] hover:text-white transition-colors"
          >
            <LogOut className="w-4 h-4" />
            {previewMode ? 'Exit preview' : 'Sign out'}
          </button>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Compact Top Header (52px on mobile, 64px on desktop) */}
        <header className="sticky top-0 z-30 h-[52px] lg:h-16 px-4 lg:px-8 flex items-center justify-between bg-[#090B10]/95 border-b border-white/[0.08]">
          <div className="flex items-center gap-3 min-w-0">
            <span className="lg:hidden font-display text-lg font-bold tracking-tight text-white">V4</span>
            <span className="hidden lg:inline text-xs text-[#9AA3B5]">
              {isHod ? 'Head of Department Console' : 'Faculty Workspace'}
              {previewMode ? ' · Preview Sandbox' : ''}
            </span>
            {previewMode && (
              <button
                type="button"
                onClick={() => setPreviewRole(previewRole === 'HOD' ? 'Teacher' : 'HOD')}
                className="lg:hidden min-h-[36px] px-2.5 rounded-lg bg-[#161B26] border border-white/10 text-[11px] font-medium text-[#CBD5E1] whitespace-nowrap"
              >
                {previewRole === 'HOD' ? '→ Teacher' : '→ HOD'}
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <NotificationBell unreadCount={unreadCount} onClick={() => setNotifOpen(true)} />
            <button
              type="button"
              onClick={handleSignOut}
              aria-label={previewMode ? 'Exit preview mode' : 'Sign out'}
              className="lg:hidden min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-xl bg-[#10131B] border border-white/[0.08] text-[#9AA3B5] hover:text-white"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Scrollable Content */}
        <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 pb-24 lg:pb-10">
          {isHod ? (
            <HodDashboard
              tab={hodTab}
              users={activeData.users}
              departments={activeData.departments}
              subjects={activeData.subjects}
              classes={activeData.classes}
              settings={activeData.settings}
              timetable={activeData.timetable}
              leaves={activeData.leaves}
              assignments={activeData.assignments}
              onQuickReportLeaveForTeacher={(t) => openReportLeave(t)}
              onSaveTimetableSlot={handleSaveTimetableSlot}
              onDeleteTimetableSlot={handleDeleteTimetableSlot}
              onSaveUser={handleSaveUser}
              onSaveDepartment={handleSaveDepartment}
              onSaveSubject={handleSaveSubject}
              onSaveClass={handleSaveClass}
              onSaveSettings={handleSaveSettings}
              onLoadSampleData={handleLoadSampleData}
            />
          ) : (
            <TeacherDashboard
              tab={teacherTab}
              teacher={activeProfile}
              departments={activeData.departments}
              subjects={activeData.subjects}
              classes={activeData.classes}
              settings={activeData.settings}
              timetable={activeData.timetable}
              leaves={activeData.leaves}
              assignments={activeData.assignments}
              onOpenReportLeave={() => openReportLeave(activeProfile)}
              onCancelLeave={handleCancelLeave}
              onSaveTimetableSlot={handleSaveTimetableSlot}
              onDeleteTimetableSlot={handleDeleteTimetableSlot}
            />
          )}
        </main>

        {/* Mobile Bottom Navigation (64px + safe-area -> combined sticky = 116px < 15% of 844px) */}
        <nav
          aria-label="Mobile navigation"
          className="lg:hidden fixed bottom-0 left-0 right-0 z-40 h-16 bg-[#0B0E14] border-t border-white/[0.08] pb-safe"
        >
          <div
            className={`grid h-full ${isHod ? 'grid-cols-4' : 'grid-cols-3'}`}
          >
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = currentTabId === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTabId(item.id)}
                  className={`flex flex-col items-center justify-center gap-1 min-h-[44px] transition-colors ${
                    active ? 'text-[#A99BFF]' : 'text-[#6C7589]'
                  }`}
                >
                  <Icon className="w-5 h-5" />
                  <span className="text-[11px] font-medium leading-none">{item.label}</span>
                </button>
              );
            })}
          </div>
        </nav>
      </div>

      {/* Modals & Pop-ups */}
      {leaveTargetTeacher && (
        <ReportLeaveModal
          open={leaveModalOpen}
          teacher={leaveTargetTeacher}
          availableTeachers={isHod ? activeData.users.filter((u) => u.active) : undefined}
          onChangeTeacher={isHod ? (u) => { setLeaveTargetTeacher(u); setLeaveError(null); } : undefined}
          timetable={activeData.timetable}
          subjects={activeData.subjects}
          classes={activeData.classes}
          settings={activeData.settings}
          existingLeaves={activeData.leaves}
          submitting={leaveSubmitting}
          error={leaveError}
          onClose={() => setLeaveModalOpen(false)}
          onConfirm={handleConfirmLeave}
        />
      )}

      {popupNotif && (
        <NotificationPopup
          notification={popupNotif}
          onDismiss={() => setPopupNotif(null)}
          onOpenDrawer={() => setNotifOpen(true)}
        />
      )}

      <NotificationDrawer
        open={notifOpen}
        notifications={visibleNotifications}
        retryingId={retryingNotifId}
        onClose={() => setNotifOpen(false)}
        onMarkRead={handleMarkNotifRead}
        onMarkAllRead={handleMarkAllRead}
        onRetryEmail={handleRetryEmail}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <V4App />
    </ErrorBoundary>
  );
}
