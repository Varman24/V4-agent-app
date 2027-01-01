import { AlertTriangle, Bell, Check, Mail, RefreshCw, X } from 'lucide-react';
import type { AppNotification, EmailStatus } from '../shared/types';

interface NotificationBellProps {
  unreadCount: number;
  onClick: () => void;
}

export function NotificationBell({ unreadCount, onClick }: NotificationBellProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`Open notifications (${unreadCount} unread)`}
      className="relative inline-flex items-center justify-center min-w-[44px] min-h-[44px] rounded-xl bg-[#10131B] border border-white/[0.08] text-[#CBD5E1] hover:text-white hover:bg-[#161B26] transition-colors"
    >
      <Bell className="w-4.5 h-4.5" />
      {unreadCount > 0 && (
        <span className="absolute top-1.5 right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#EF4444] text-white text-[10px] font-mono font-semibold tabular-nums flex items-center justify-center">
          {unreadCount > 9 ? '9+' : unreadCount}
        </span>
      )}
    </button>
  );
}

interface NotificationPopupProps {
  notification: AppNotification;
  onDismiss: () => void;
  onOpenDrawer: () => void;
}

export function NotificationPopup({ notification, onDismiss, onOpenDrawer }: NotificationPopupProps) {
  const isUrgent = notification.type === 'uncovered_alert';
  return (
    <div
      role="status"
      data-testid="notification-popup"
      className={`fixed bottom-20 lg:bottom-6 right-4 sm:right-6 z-50 w-[min(92vw,380px)] rounded-2xl border p-4 shadow-2xl bg-[#10131B] ${
        isUrgent ? 'border-red-500/45' : 'border-[#7C6AF6]/40'
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          {isUrgent ? (
            <AlertTriangle className="w-4.5 h-4.5 text-red-400 shrink-0 mt-0.5" />
          ) : (
            <Bell className="w-4.5 h-4.5 text-[#7C6AF6] shrink-0 mt-0.5" />
          )}
          <div className="min-w-0 space-y-1">
            <p className="text-sm font-semibold text-white leading-snug">{notification.title}</p>
            <p className="text-xs text-[#9AA3B5] leading-relaxed line-clamp-3">{notification.message}</p>
            <button
              type="button"
              onClick={() => {
                onDismiss();
                onOpenDrawer();
              }}
              className="text-xs font-medium text-[#A99BFF] hover:text-white pt-1 transition-colors"
            >
              View details
            </button>
          </div>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss notification pop-up"
          className="min-w-[36px] min-h-[36px] -mr-1.5 -mt-1.5 inline-flex items-center justify-center rounded-lg text-[#6C7589] hover:text-white hover:bg-white/[0.06]"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}

function emailStatusLabel(status: EmailStatus): { text: string; colorClass: string } {
  switch (status) {
    case 'sent':
      return { text: 'Email sent', colorClass: 'text-emerald-400' };
    case 'failed':
      return { text: 'Email failed', colorClass: 'text-red-400' };
    case 'not_configured':
      return { text: 'Email not configured', colorClass: 'text-amber-400' };
    default:
      return { text: 'Email pending', colorClass: 'text-[#9AA3B5]' };
  }
}

interface NotificationDrawerProps {
  open: boolean;
  notifications: AppNotification[];
  retryingId: string | null;
  onClose: () => void;
  onMarkRead: (id: string) => void;
  onMarkAllRead: () => void;
  onRetryEmail: (notif: AppNotification) => void;
}

export function NotificationDrawer({
  open,
  notifications,
  retryingId,
  onClose,
  onMarkRead,
  onMarkAllRead,
  onRetryEmail,
}: NotificationDrawerProps) {
  if (!open) return null;
  const unread = notifications.filter((n) => !n.readAt).length;

  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-label="Notifications">
      <button
        type="button"
        aria-label="Close notifications"
        onClick={onClose}
        className="absolute inset-0 bg-black/65"
      />
      <div className="relative w-full max-w-md h-full bg-[#0C0F16] border-l border-white/[0.08] flex flex-col">
        <div className="flex items-center justify-between px-5 h-16 border-b border-white/[0.08]">
          <div>
            <h2 className="font-display text-base font-semibold text-white">Notifications</h2>
            <p className="text-xs text-[#9AA3B5] tabular-nums">{unread} unread · {notifications.length} total</p>
          </div>
          <div className="flex items-center gap-2">
            {unread > 0 && (
              <button
                type="button"
                onClick={onMarkAllRead}
                className="min-h-[40px] px-3 rounded-lg text-xs font-medium text-[#A99BFF] hover:bg-white/[0.05] transition-colors"
              >
                Mark all read
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close notifications panel"
              className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-xl text-[#9AA3B5] hover:text-white hover:bg-white/[0.06]"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-white/[0.06]">
          {notifications.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <Bell className="w-7 h-7 text-[#6C7589] mx-auto" />
              <p className="text-sm font-medium text-white">No notifications yet</p>
              <p className="text-xs text-[#6C7589]">
                Substitute assignments, leave confirmations, and uncovered-period alerts appear here in real time.
              </p>
            </div>
          ) : (
            notifications.map((n) => {
              const status = emailStatusLabel(n.emailStatus);
              const isUrgent = n.type === 'uncovered_alert';
              return (
                <div
                  key={n.id}
                  className={`p-4 space-y-2 ${n.readAt ? 'opacity-80' : 'bg-[#121622]'}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-0.5 min-w-0">
                      <p className={`text-sm font-semibold ${isUrgent ? 'text-red-300' : 'text-white'}`}>
                        {n.title}
                      </p>
                      <p className="text-[11px] text-[#6C7589] font-mono tabular-nums">
                        {new Date(n.createdAt).toLocaleString('en-IN', {
                          timeZone: 'Asia/Kolkata',
                          day: '2-digit',
                          month: 'short',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}{' '}
                        IST · {!n.readAt ? 'Unread' : 'Read'}
                      </p>
                    </div>
                    {!n.readAt && (
                      <button
                        type="button"
                        onClick={() => onMarkRead(n.id)}
                        aria-label={`Mark "${n.title}" as read`}
                        className="shrink-0 min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-lg text-[#9AA3B5] hover:text-emerald-400 hover:bg-white/[0.06]"
                      >
                        <Check className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                  <p className="text-xs text-[#CBD5E1] leading-relaxed whitespace-pre-line">{n.message}</p>
                  <div className="flex items-center justify-between gap-2 pt-1 text-xs">
                    <span className={`inline-flex items-center gap-1.5 ${status.colorClass}`}>
                      <Mail className="w-3.5 h-3.5" />
                      <span>{status.text}</span>
                    </span>
                    {(n.emailStatus === 'failed' || n.emailStatus === 'not_configured') && n.emailTo && (
                      <button
                        type="button"
                        disabled={retryingId === n.id}
                        onClick={() => onRetryEmail(n)}
                        className="inline-flex items-center gap-1.5 min-h-[34px] px-2.5 rounded-lg bg-[#1A2030] hover:bg-[#232B40] text-[#E2E8F0] font-medium transition-colors disabled:opacity-50"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${retryingId === n.id ? 'animate-spin' : ''}`} />
                        Retry email
                      </button>
                    )}
                  </div>
                  {n.emailError && (
                    <p className="text-[11px] text-amber-300/90 break-words">{n.emailError}</p>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
