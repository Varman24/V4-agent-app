import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  runTransaction,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import {
  DEFAULT_SETTINGS,
  type AppNotification,
  type Assignment,
  type CollegeClass,
  type CollegeSettings,
  type CollegeSnapshot,
  type Department,
  type EmailStatus,
  type LeaveRecord,
  type Subject,
  type SubstituteSlot,
  type TimetableEntry,
  type UserProfile,
} from '../shared/types';
import type { AllocationResult, CancelLeaveResult } from '../shared/allocationEngine';
import { normalizeEmail } from '../shared/timeUtils';

export function subscribeUserProfile(
  email: string,
  onData: (profile: UserProfile | null) => void,
  onError: (err: unknown) => void
): Unsubscribe {
  const key = normalizeEmail(email);
  return onSnapshot(
    doc(db, 'users', key),
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      onData({ id: snap.id, ...(snap.data() as Omit<UserProfile, 'id'>) });
    },
    (error) => {
      onError(error);
    }
  );
}

export function subscribeCollegeData(params: {
  email: string;
  role: 'HOD' | 'Teacher';
  onUpdate: (partial: Partial<CollegeSnapshot>) => void;
  onError: (err: unknown) => void;
}): () => void {
  const email = normalizeEmail(params.email);
  const unsubs: Unsubscribe[] = [];
  const isHod = params.role === 'HOD';

  const safeErr = (op: OperationType, path: string) => (error: unknown) => {
    try {
      handleFirestoreError(error, op, path);
    } catch (e) {
      params.onError(e);
    }
  };

  // Shared reference collections (readable by all active registered faculty)
  unsubs.push(
    onSnapshot(
      query(collection(db, 'departments'), limit(50)),
      (snap) =>
        params.onUpdate({
          departments: snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Department, 'id'>) })),
        }),
      safeErr(OperationType.LIST, 'departments')
    )
  );

  unsubs.push(
    onSnapshot(
      query(collection(db, 'subjects'), limit(200)),
      (snap) =>
        params.onUpdate({
          subjects: snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Subject, 'id'>) })),
        }),
      safeErr(OperationType.LIST, 'subjects')
    )
  );

  unsubs.push(
    onSnapshot(
      query(collection(db, 'classes'), limit(200)),
      (snap) =>
        params.onUpdate({
          classes: snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CollegeClass, 'id'>) })),
        }),
      safeErr(OperationType.LIST, 'classes')
    )
  );

  unsubs.push(
    onSnapshot(
      doc(db, 'settings', 'college'),
      (snap) => {
        params.onUpdate({
          settings: snap.exists() ? (snap.data() as CollegeSettings) : DEFAULT_SETTINGS,
        });
      },
      safeErr(OperationType.GET, 'settings/college')
    )
  );

  // Scoped faculty & operational collections
  if (isHod) {
    unsubs.push(
      onSnapshot(
        query(collection(db, 'users'), limit(300)),
        (snap) =>
          params.onUpdate({
            users: snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<UserProfile, 'id'>) })),
          }),
        safeErr(OperationType.LIST, 'users')
      )
    );
    unsubs.push(
      onSnapshot(
        query(collection(db, 'timetable'), limit(1500)),
        (snap) =>
          params.onUpdate({
            timetable: snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<TimetableEntry, 'id'>) })),
          }),
        safeErr(OperationType.LIST, 'timetable')
      )
    );
    unsubs.push(
      onSnapshot(
        query(collection(db, 'leaves'), limit(500)),
        (snap) =>
          params.onUpdate({
            leaves: snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<LeaveRecord, 'id'>) })),
          }),
        safeErr(OperationType.LIST, 'leaves')
      )
    );
    unsubs.push(
      onSnapshot(
        query(collection(db, 'assignments'), limit(1000)),
        (snap) =>
          params.onUpdate({
            assignments: snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Assignment, 'id'>) })),
          }),
        safeErr(OperationType.LIST, 'assignments')
      )
    );
    unsubs.push(
      onSnapshot(
        query(collection(db, 'substituteSlots'), limit(1000)),
        (snap) =>
          params.onUpdate({
            substituteSlots: snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SubstituteSlot, 'id'>) })),
          }),
        safeErr(OperationType.LIST, 'substituteSlots')
      )
    );
    unsubs.push(
      onSnapshot(
        query(collection(db, 'notifications'), limit(200)),
        (snap) =>
          params.onUpdate({
            notifications: snap.docs
              .map((d) => ({ id: d.id, ...(d.data() as Omit<AppNotification, 'id'>) }))
              .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
          }),
        safeErr(OperationType.LIST, 'notifications')
      )
    );
  } else {
    // Teachers strictly read only their own records
    unsubs.push(
      onSnapshot(
        query(collection(db, 'timetable'), where('teacherId', '==', email), limit(100)),
        (snap) =>
          params.onUpdate({
            timetable: snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<TimetableEntry, 'id'>) })),
          }),
        safeErr(OperationType.LIST, 'timetable')
      )
    );
    unsubs.push(
      onSnapshot(
        query(collection(db, 'leaves'), where('teacherId', '==', email), limit(100)),
        (snap) =>
          params.onUpdate({
            leaves: snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<LeaveRecord, 'id'>) })),
          }),
        safeErr(OperationType.LIST, 'leaves')
      )
    );
    // Merge assignments where teacher is absent OR assigned substitute
    let absentItems: Assignment[] = [];
    let subItems: Assignment[] = [];
    const emitMerged = () => {
      const map = new Map<string, Assignment>();
      for (const a of [...absentItems, ...subItems]) map.set(a.id, a);
      params.onUpdate({ assignments: Array.from(map.values()) });
    };
    unsubs.push(
      onSnapshot(
        query(collection(db, 'assignments'), where('absentTeacherId', '==', email), limit(200)),
        (snap) => {
          absentItems = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Assignment, 'id'>) }));
          emitMerged();
        },
        safeErr(OperationType.LIST, 'assignments')
      )
    );
    unsubs.push(
      onSnapshot(
        query(collection(db, 'assignments'), where('substituteId', '==', email), limit(200)),
        (snap) => {
          subItems = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Assignment, 'id'>) }));
          emitMerged();
        },
        safeErr(OperationType.LIST, 'assignments')
      )
    );
    unsubs.push(
      onSnapshot(
        query(collection(db, 'substituteSlots'), where('teacherId', '==', email), limit(200)),
        (snap) =>
          params.onUpdate({
            substituteSlots: snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SubstituteSlot, 'id'>) })),
          }),
        safeErr(OperationType.LIST, 'substituteSlots')
      )
    );
    unsubs.push(
      onSnapshot(
        query(collection(db, 'notifications'), where('userId', '==', email), limit(100)),
        (snap) =>
          params.onUpdate({
            notifications: snap.docs
              .map((d) => ({ id: d.id, ...(d.data() as Omit<AppNotification, 'id'>) }))
              .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
          }),
        safeErr(OperationType.LIST, 'notifications')
      )
    );
  }

  return () => {
    for (const u of unsubs) u();
  };
}

export async function ensureBootstrapHodUser(profile: {
  email: string;
  name: string;
  teacherKey: string;
}): Promise<void> {
  const email = normalizeEmail(profile.email);
  const ref = doc(db, 'users', email);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        name: profile.name || 'Head of Department',
        email,
        role: 'HOD',
        departmentId: 'dept_cse',
        active: true,
        teacherKey: profile.teacherKey,
        updatedAt: new Date().toISOString(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${email}`);
  }

  try {
    const settingsRef = doc(db, 'settings', 'college');
    const settingsSnap = await getDoc(settingsRef);
    if (!settingsSnap.exists()) {
      await setDoc(settingsRef, DEFAULT_SETTINGS);
    }
  } catch (err) {
    console.warn('Default settings bootstrap skipped:', err instanceof Error ? err.message : err);
  }
}

export async function commitAllocationTransaction(params: {
  allocation: AllocationResult;
  notifications: Array<Omit<AppNotification, 'id'> & { id?: string }>;
}): Promise<string[]> {
  const createdNotifIds: string[] = [];
  try {
    await runTransaction(db, async (tx) => {
      const { allocation } = params;
      const leaveRef = doc(db, 'leaves', allocation.leaveRecord.id);
      const leaveSnap = await tx.get(leaveRef);
      if (leaveSnap.exists() && leaveSnap.data()?.status === 'active') {
        throw new Error(`Leave already exists for ${allocation.leaveRecord.date}.`);
      }

      // Verify every new substituteSlot lock is unoccupied (prevents double booking)
      for (const slot of allocation.createdSlots) {
        const slotRef = doc(db, 'substituteSlots', slot.id);
        let slotSnap;
        try {
          slotSnap = await tx.get(slotRef);
        } catch {
          throw new Error(`Double-booking prevented for ${slot.teacherId} in Period ${slot.period}.`);
        }
        if (slotSnap.exists() && !allocation.deletedSlotIds.includes(slot.id)) {
          throw new Error(`Double-booking prevented for ${slot.teacherId} in Period ${slot.period}.`);
        }
      }

      // Strip id field when writing document bodies
      const { id: _lid, ...leaveBody } = allocation.leaveRecord;
      tx.set(leaveRef, leaveBody);

      for (const delId of allocation.deletedSlotIds) {
        tx.delete(doc(db, 'substituteSlots', delId));
      }

      for (const a of [...allocation.createdAssignments, ...allocation.updatedAssignments]) {
        const { id: aid, ...body } = a;
        tx.set(doc(db, 'assignments', aid), body);
      }

      for (const slot of allocation.createdSlots) {
        const { id: sid, ...body } = slot;
        tx.set(doc(db, 'substituteSlots', sid), body);
      }

      for (const n of params.notifications) {
        const nRef = n.id ? doc(db, 'notifications', n.id) : doc(collection(db, 'notifications'));
        createdNotifIds.push(nRef.id);
        const { id: _nid, ...body } = n;
        tx.set(nRef, body);
      }
    });
    return createdNotifIds;
  } catch (err) {
    if (err instanceof Error && (err.message.includes('already exists') || err.message.includes('Double-booking'))) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, 'leaves/transaction');
  }
}

export async function commitCancelLeaveTransaction(params: {
  plan: CancelLeaveResult;
  notifications: Array<Omit<AppNotification, 'id'>>;
}): Promise<void> {
  try {
    await runTransaction(db, async (tx) => {
      const leaveRef = doc(db, 'leaves', params.plan.cancelledLeave.id);
      const { id: _lid, ...leaveBody } = params.plan.cancelledLeave;
      tx.set(leaveRef, leaveBody);

      for (const a of params.plan.cancelledAssignments) {
        const { id: aid, ...body } = a;
        tx.set(doc(db, 'assignments', aid), body);
      }
      for (const delId of params.plan.deletedSlotIds) {
        tx.delete(doc(db, 'substituteSlots', delId));
      }
      for (const n of params.notifications) {
        const nRef = doc(collection(db, 'notifications'));
        tx.set(nRef, n);
      }
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'leaves/cancel');
  }
}

export async function saveTimetableEntry(entry: TimetableEntry): Promise<void> {
  const { id, ...body } = entry;
  try {
    await setDoc(doc(db, 'timetable', id), body);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `timetable/${id}`);
  }
}

export async function deleteTimetableEntry(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'timetable', id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `timetable/${id}`);
  }
}

export async function saveUserRecord(user: UserProfile): Promise<void> {
  const { id, ...body } = user;
  try {
    await setDoc(doc(db, 'users', normalizeEmail(id)), {
      ...body,
      email: normalizeEmail(body.email),
      updatedAt: new Date().toISOString(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${id}`);
  }
}

export async function saveDepartmentRecord(dept: Department): Promise<void> {
  const { id, ...body } = dept;
  try {
    await setDoc(doc(db, 'departments', id), {
      ...body,
      hodEmail: normalizeEmail(body.hodEmail),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `departments/${id}`);
  }
}

export async function saveSubjectRecord(subject: Subject): Promise<void> {
  const { id, ...body } = subject;
  try {
    await setDoc(doc(db, 'subjects', id), body);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `subjects/${id}`);
  }
}

export async function saveClassRecord(cls: CollegeClass): Promise<void> {
  const { id, ...body } = cls;
  try {
    await setDoc(doc(db, 'classes', id), body);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `classes/${id}`);
  }
}

export async function saveSettingsRecord(settings: CollegeSettings): Promise<void> {
  try {
    await setDoc(doc(db, 'settings', 'college'), settings);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'settings/college');
  }
}

export async function markNotificationRead(id: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'notifications', id), {
      readAt: new Date().toISOString(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `notifications/${id}`);
  }
}

export async function updateNotificationEmailStatus(
  id: string,
  status: EmailStatus,
  error?: string
): Promise<void> {
  try {
    await updateDoc(doc(db, 'notifications', id), {
      emailStatus: status,
      ...(error ? { emailError: error.slice(0, 300) } : {}),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `notifications/${id}`);
  }
}

export async function seedSampleDataToFirestore(data: CollegeSnapshot): Promise<void> {
  const ops: Array<{ path: string; id: string; body: Record<string, unknown> }> = [];
  for (const d of data.departments) {
    const { id, ...body } = d;
    ops.push({ path: 'departments', id, body: body as Record<string, unknown> });
  }
  for (const s of data.subjects) {
    const { id, ...body } = s;
    ops.push({ path: 'subjects', id, body: body as Record<string, unknown> });
  }
  for (const c of data.classes) {
    const { id, ...body } = c;
    ops.push({ path: 'classes', id, body: body as Record<string, unknown> });
  }
  for (const u of data.users) {
    const { id, ...body } = u;
    ops.push({ path: 'users', id: normalizeEmail(id), body: body as Record<string, unknown> });
  }
  ops.push({ path: 'settings', id: 'college', body: data.settings as unknown as Record<string, unknown> });
  for (const t of data.timetable) {
    const { id, ...body } = t;
    ops.push({ path: 'timetable', id, body: body as Record<string, unknown> });
  }
  for (const l of data.leaves) {
    const { id, ...body } = l;
    ops.push({ path: 'leaves', id, body: body as Record<string, unknown> });
  }
  for (const a of data.assignments) {
    const { id, ...body } = a;
    ops.push({ path: 'assignments', id, body: body as Record<string, unknown> });
  }
  for (const sl of data.substituteSlots) {
    const { id, ...body } = sl;
    ops.push({ path: 'substituteSlots', id, body: body as Record<string, unknown> });
  }
  for (const n of data.notifications) {
    const { id, ...body } = n;
    ops.push({ path: 'notifications', id, body: body as Record<string, unknown> });
  }

  // Firestore writeBatch limit is 500 operations
  try {
    for (let i = 0; i < ops.length; i += 400) {
      const batch = writeBatch(db);
      for (const item of ops.slice(i, i + 400)) {
        batch.set(doc(db, item.path, item.id), item.body);
      }
      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'batch_seed');
  }
}
