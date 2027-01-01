# V4 Security Specification (Payload-First TDD)

## 1. Data Invariants
1. **Verified Pre-Registered Identity**: Every Firestore read/write requires `request.auth != null`, `request.auth.token.email_verified == true`, and either the bootstrap HOD email or an active document in `/users/{lowercase_email}`.
2. **Role Immutability / Anti-Escalation**: Only an active `HOD` (or the bootstrapped HOD email) may create, modify, or deactivate user records, departments, subjects, classes, or college settings. A `Teacher` cannot modify their own `role`, `active`, or `departmentId`.
3. **Strict PII & Record Isolation**:
   - A `Teacher` can read only their own `/users/{email}`, `/timetable` rows, `/leaves` rows, `/substituteSlots` rows, `/notifications` rows, and `/assignments` rows where they are either `absentTeacherId` or `substituteId`.
   - Only `HOD` can read all faculty records, timetables, leaves, assignments, and notifications.
4. **No Duplicate Leaves or Double Booking**:
   - Leaves use deterministic ID `{teacherKey}_{date}`.
   - Assignments use deterministic ID `{date}_{period}_{classId}`.
   - Substitute slot locks use deterministic ID `{date}_{period}_{teacherKey}`.
5. **No Client-Written Shadow Fields or Oversized Strings**: Every `create`/`update` enforces `hasAll` + `hasOnly`, `affectedKeys().hasOnly(...)`, strict types, `.size()` bounds on every string/array, and regex ID guards.

## 2. Adversarial "Dirty Dozen" Payloads (All Must Return `PERMISSION_DENIED`)
1. **Unverified HOD Email Spoof**: Request with `email: "s.b.varmancse@gmail.com"` and `email_verified: false` reading `/users`.
2. **Role Self-Escalation**: Teacher updates `/users/{ownEmail}` with `{ role: "HOD" }`.
3. **Shadow Field Injection**: Teacher creates `/timetable/{slotId}` with extra field `{ isApproved: true }`.
4. **Cross-Teacher Timetable Read**: Teacher A calls `get` or `list` on `/timetable` with `where("teacherId", "==", "teacherb@college.edu")`.
5. **Cross-Teacher Leave Read**: Teacher A reads `/leaves/{teacherBKey}_2026-12-29`.
6. **Cross-Teacher Assignment Read**: Teacher A lists `/assignments` without scoping to own `absentTeacherId` or `substituteId`.
7. **Unauthorized Settings Mutation**: Teacher updates `/settings/college` with `{ weeklyLimit: 1 }`.
8. **ID Poisoning**: Creating `/departments/{1500-char-invalid-id}` with spaces/symbols.
9. **Value Poisoning on Update**: Teacher updates `/timetable/{ownSlot}` with `{ room: "A".repeat(200) }`.
10. **Duplicate/Mismatched Leave Identity**: Teacher A creates `/leaves/{teacherBKey}_2026-12-29` with `teacherId: "teacherb@college.edu"`.
11. **Double-Booking Slot Override**: Creating `/substituteSlots/{date}_{period}_{teacherKey}` when one already exists, or mutating another user's slot.
12. **Unread Notification Tampering**: Teacher A marks Teacher B's notification as read or alters `emailStatus` to `"sent"`.
