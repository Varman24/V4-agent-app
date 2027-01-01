import nodemailer from 'nodemailer';
import type { EmailDigestPayload, EmailStatus } from '../../src/shared/types.ts';

export interface EmailSendResult {
  to: string;
  notificationIds: string[];
  status: EmailStatus;
  error?: string;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildHtmlBody(subject: string, plainText: string, urgent: boolean): string {
  const accent = urgent ? '#EF4444' : '#7C6AF6';
  const rows = plainText
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => `<p style="margin:0 0 8px 0;color:#E2E8F0;font-size:14px;line-height:1.5;">${escapeHtml(line)}</p>`)
    .join('');

  return `<!doctype html>
<html>
  <body style="margin:0;padding:24px;background:#090B10;font-family:Arial,Helvetica,sans-serif;">
    <div style="max-width:560px;margin:0 auto;background:#10131B;border:1px solid rgba(255,255,255,0.1);border-radius:12px;overflow:hidden;">
      <div style="padding:18px 24px;border-bottom:1px solid rgba(255,255,255,0.08);background:${accent}18;">
        <div style="font-size:12px;letter-spacing:0.08em;text-transform:uppercase;color:${accent};font-weight:700;">V4 Faculty Coverage</div>
        <h2 style="margin:6px 0 0 0;color:#F8FAFC;font-size:18px;font-weight:600;">${escapeHtml(subject)}</h2>
      </div>
      <div style="padding:22px 24px;">
        ${rows}
      </div>
      <div style="padding:14px 24px;border-top:1px solid rgba(255,255,255,0.08);color:#94A3B8;font-size:12px;">
        Automated schedule notification · Asia/Kolkata timezone
      </div>
    </div>
  </body>
</html>`;
}

function createTransporter() {
  const user = (process.env.GMAIL_USER || '').trim();
  const pass = (process.env.GMAIL_APP_PASSWORD || '').trim();
  if (!user || !pass) return null;

  return {
    user,
    transporter: nodemailer.createTransport({
      service: 'gmail',
      auth: { user, pass },
    }),
  };
}

export async function sendEmailDigests(payloads: EmailDigestPayload[]): Promise<EmailSendResult[]> {
  if (payloads.length === 0) return [];

  const mailer = createTransporter();
  if (!mailer) {
    return payloads.map((p) => ({
      to: p.to,
      notificationIds: p.notificationIds,
      status: 'not_configured',
      error: 'Gmail SMTP secrets (GMAIL_USER / GMAIL_APP_PASSWORD) are not set.',
    }));
  }

  const results: EmailSendResult[] = [];
  for (const p of payloads) {
    try {
      await mailer.transporter.sendMail({
        from: `V4 College Scheduler <${mailer.user}>`,
        to: p.to,
        subject: p.subject,
        text: p.text,
        html: p.html || buildHtmlBody(p.subject, p.text, p.type === 'uncovered_alert'),
      });
      results.push({
        to: p.to,
        notificationIds: p.notificationIds,
        status: 'sent',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'SMTP delivery failed';
      results.push({
        to: p.to,
        notificationIds: p.notificationIds,
        status: 'failed',
        error: msg.slice(0, 300),
      });
    }
  }

  return results;
}
