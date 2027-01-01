import { Router } from 'express';
import { z } from 'zod';
import { parseLeaveInput } from '../src/shared/leaveParser.ts';
import { buildSampleCollegeData } from '../src/shared/sampleData.ts';
import { getNowInTimezone, isValidDateFormat } from '../src/shared/timeUtils.ts';
import type { EmailDigestPayload } from '../src/shared/types.ts';
import { buildAllocationEmailDigests, executeCancelLeave, executeLeaveAllocation } from './services/allocationService.ts';
import { getBootstrapHodEmail, getEmailConfigStatus, requireVerifiedAuth, type AuthenticatedRequest } from './services/authService.ts';
import { sendEmailDigests } from './services/emailService.ts';

const dayEnum = z.enum(['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT']);
const roleEnum = z.enum(['HOD', 'Teacher']);

const userSchema = z.object({
  id: z.string().min(3).max(160),
  name: z.string().min(1).max(120),
  email: z.string().email().max(160),
  role: roleEnum,
  departmentId: z.string().min(1).max(128),
  active: z.boolean(),
  teacherKey: z.string().min(1).max(128),
  updatedAt: z.string().optional(),
});

const departmentSchema = z.object({
  id: z.string().min(1).max(128),
  name: z.string().min(1).max(120),
  hodEmail: z.string().email().max(160),
});

const subjectSchema = z.object({
  id: z.string().min(1).max(128),
  name: z.string().min(1).max(120),
  code: z.string().max(24).optional(),
  departmentId: z.string().min(1).max(128),
});

const classSchema = z.object({
  id: z.string().min(1).max(128),
  name: z.string().min(1).max(120),
  departmentId: z.string().min(1).max(128),
});

const settingsSchema = z.object({
  periodsPerDay: z.number().int().min(1).max(12),
  weeklyLimit: z.number().int().min(1).max(20),
  timezone: z.string().max(64).default('Asia/Kolkata'),
  periodTimes: z
    .array(
      z.object({
        period: z.number().int().min(1).max(12),
        start: z.string().regex(/^\d{2}:\d{2}$/),
        end: z.string().regex(/^\d{2}:\d{2}$/),
      })
    )
    .min(1)
    .max(12),
  customAudioLabel: z.string().max(120).optional(),
});

const timetableSchema = z.object({
  id: z.string().min(1).max(128),
  teacherId: z.string().email().max(160),
  teacherKey: z.string().min(1).max(128),
  day: dayEnum,
  period: z.number().int().min(1).max(12),
  subjectId: z.string().min(1).max(128),
  classId: z.string().min(1).max(128),
  room: z.string().min(1).max(48),
});

const leaveSchema = z.object({
  id: z.string().min(1).max(128),
  teacherId: z.string().email().max(160),
  teacherKey: z.string().min(1).max(128),
  date: z.string().refine(isValidDateFormat, 'Invalid date YYYY-MM-DD'),
  source: z.enum(['voice', 'text', 'manual']),
  status: z.enum(['active', 'cancelled']),
  note: z.string().max(240).optional(),
  createdAt: z.string().max(64),
  cancelledAt: z.string().max(64).optional(),
});

const assignmentSchema = z.object({
  id: z.string().min(1).max(128),
  leaveId: z.string().min(1).max(128),
  absentTeacherId: z.string().email().max(160),
  date: z.string().refine(isValidDateFormat, 'Invalid date'),
  period: z.number().int().min(1).max(12),
  classId: z.string().min(1).max(128),
  departmentId: z.string().min(1).max(128),
  subjectId: z.string().min(1).max(128),
  room: z.string().min(1).max(48),
  substituteId: z.string().max(160),
  substituteKey: z.string().max(128).optional(),
  status: z.enum(['assigned', 'uncovered', 'reassigned', 'cancelled']),
  reason: z.string().min(1).max(320),
  createdAt: z.string().max(64),
});

const slotSchema = z.object({
  id: z.string().min(1).max(128),
  assignmentId: z.string().min(1).max(128),
  teacherId: z.string().email().max(160),
  date: z.string().refine(isValidDateFormat, 'Invalid date'),
  period: z.number().int().min(1).max(12),
});

export function createApiRouter(): Router {
  const router = Router();

  // Public runtime health & non-secret status
  router.get('/health', (_req, res) => {
    res.json({
      ok: true,
      timezone: 'Asia/Kolkata',
      now: getNowInTimezone(),
      email: getEmailConfigStatus(),
      bootstrapHodConfigured: Boolean(getBootstrapHodEmail()),
    });
  });

  // Protected: Verify ID token & return bootstrap role info
  router.get('/profile', requireVerifiedAuth, (req: AuthenticatedRequest, res) => {
    res.json({
      uid: req.authUser!.uid,
      email: req.authUser!.email,
      emailVerified: req.authUser!.emailVerified,
      name: req.authUser!.name,
      isBootstrapHod: req.authUser!.isBootstrapHod,
      emailServiceConfigured: getEmailConfigStatus().configured,
    });
  });

  // Protected: Deterministic voice/text leave phrase parser
  router.post('/leaves/parse', requireVerifiedAuth, (req, res) => {
    const parsed = z.object({ text: z.string().max(300) }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid leave text payload.' });
      return;
    }
    res.json(parseLeaveInput(parsed.data.text));
  });

  // Protected: Server runs deterministic allocation engine (never AI, never browser choice)
  router.post('/leaves/allocate', requireVerifiedAuth, (req: AuthenticatedRequest, res) => {
    const bodySchema = z.object({
      absentTeacherId: z.string().email().max(160),
      date: z.string().refine(isValidDateFormat, 'Date must be YYYY-MM-DD'),
      source: z.enum(['voice', 'text', 'manual']),
      note: z.string().max(240).optional(),
      users: z.array(userSchema).max(500),
      departments: z.array(departmentSchema).max(100),
      subjects: z.array(subjectSchema).max(500),
      classes: z.array(classSchema).max(500),
      settings: settingsSchema,
      timetable: z.array(timetableSchema).max(5000),
      leaves: z.array(leaveSchema).max(5000),
      assignments: z.array(assignmentSchema).max(10000),
      substituteSlots: z.array(slotSchema).max(10000),
    });

    const parsed = bodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid allocation payload.', details: parsed.error.flatten() });
      return;
    }

    const caller = req.authUser!;
    const targetEmail = parsed.data.absentTeacherId.toLowerCase();
    // Teachers can only submit leave for themselves; bootstrap HOD can submit for anyone
    if (targetEmail !== caller.email && !caller.isBootstrapHod) {
      const callerRecord = parsed.data.users.find((u) => u.email.toLowerCase() === caller.email);
      if (!callerRecord || callerRecord.role !== 'HOD' || !callerRecord.active) {
        res.status(403).json({ error: 'Teachers can only report their own leave.' });
        return;
      }
    }

    try {
      const { allocation, nowIso } = executeLeaveAllocation({
        absentTeacherId: targetEmail,
        date: parsed.data.date,
        source: parsed.data.source,
        note: parsed.data.note,
        users: parsed.data.users,
        departments: parsed.data.departments,
        settings: parsed.data.settings,
        timetable: parsed.data.timetable,
        leaves: parsed.data.leaves,
        assignments: parsed.data.assignments,
        substituteSlots: parsed.data.substituteSlots,
      });

      const absentTeacher = parsed.data.users.find((u) => u.email.toLowerCase() === targetEmail);
      if (!absentTeacher) {
        res.status(404).json({ error: `Faculty record not found for ${targetEmail}.` });
        return;
      }
      const emailDigests = buildAllocationEmailDigests({
        date: parsed.data.date,
        absentTeacher,
        assignments: [...allocation.createdAssignments, ...allocation.updatedAssignments],
        users: parsed.data.users,
        subjects: parsed.data.subjects,
        classes: parsed.data.classes,
      });

      res.json({ allocation, nowIso, emailDigests });
    } catch (err) {
      res.status(409).json({
        error: err instanceof Error ? err.message : 'Unable to allocate substitutes.',
      });
    }
  });

  // Protected: Server builds leave cancellation plan
  router.post('/leaves/cancel', requireVerifiedAuth, (req: AuthenticatedRequest, res) => {
    const bodySchema = z.object({
      leave: leaveSchema,
      assignments: z.array(assignmentSchema).max(10000),
      users: z.array(userSchema).max(500),
    });
    const parsed = bodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid cancel payload.' });
      return;
    }

    const caller = req.authUser!;
    if (parsed.data.leave.teacherId.toLowerCase() !== caller.email && !caller.isBootstrapHod) {
      const callerRecord = parsed.data.users.find((u) => u.email.toLowerCase() === caller.email);
      if (!callerRecord || callerRecord.role !== 'HOD' || !callerRecord.active) {
        res.status(403).json({ error: 'Teachers can only cancel their own leave.' });
        return;
      }
    }

    const plan = executeCancelLeave(parsed.data);
    res.json({ plan });
  });

  // Protected: Send email digests via Nodemailer over Gmail SMTP (after Firestore commit)
  router.post('/notifications/send-email', requireVerifiedAuth, async (req, res) => {
    const emailPayloadSchema = z.object({
      to: z.string().email().max(160),
      recipientName: z.string().min(1).max(120),
      subject: z.string().min(1).max(200),
      text: z.string().min(1).max(4000),
      notificationIds: z.array(z.string().max(128)).max(50),
      type: z.enum([
        'substitute_assigned',
        'leave_confirmed',
        'leave_cancelled',
        'reassigned',
        'uncovered_alert',
      ]),
    });

    const parsed = z.object({ digests: z.array(emailPayloadSchema).max(50) }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid email digest payload.' });
      return;
    }

    const results = await sendEmailDigests(parsed.data.digests as EmailDigestPayload[]);
    res.json({ results, configured: getEmailConfigStatus().configured });
  });

  // Protected: Retry a failed notification email
  router.post('/notifications/retry-email', requireVerifiedAuth, async (req, res) => {
    const parsed = z
      .object({
        notificationId: z.string().min(1).max(128),
        to: z.string().email().max(160),
        subject: z.string().min(1).max(200),
        text: z.string().min(1).max(4000),
        type: z.enum([
          'substitute_assigned',
          'leave_confirmed',
          'leave_cancelled',
          'reassigned',
          'uncovered_alert',
        ]),
      })
      .safeParse(req.body);

    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid retry email payload.' });
      return;
    }

    const [result] = await sendEmailDigests([
      {
        to: parsed.data.to,
        recipientName: parsed.data.to,
        subject: parsed.data.subject,
        text: parsed.data.text,
        notificationIds: [parsed.data.notificationId],
        type: parsed.data.type,
      },
    ]);

    res.json({ result, configured: getEmailConfigStatus().configured });
  });

  // Protected: Generate deterministic sample college data (3 depts, 15 teachers, full timetables)
  router.post('/seed/sample', requireVerifiedAuth, (req: AuthenticatedRequest, res) => {
    const bootstrapEmail = getBootstrapHodEmail() || req.authUser!.email;
    const data = buildSampleCollegeData({ bootstrapHodEmail: bootstrapEmail });
    res.json({ data });
  });

  return router;
}
