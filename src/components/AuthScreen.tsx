import { AlertCircle, LogOut, ShieldCheck, UserCheck } from 'lucide-react';
import type { UserRole } from '../shared/types';

interface AuthScreenProps {
  loading: boolean;
  error: string | null;
  unauthorizedEmail: string | null;
  onGoogleSignIn: () => void;
  onSignOut: () => void;
  onEnterPreview: (role: UserRole) => void;
  onReplayIntro: () => void;
}

export function AuthScreen({
  loading,
  error,
  unauthorizedEmail,
  onGoogleSignIn,
  onSignOut,
  onEnterPreview,
  onReplayIntro,
}: AuthScreenProps) {
  return (
    <div className="min-h-screen bg-[#06070A] text-[#F1F3F9] flex flex-col">
      <header className="h-16 px-6 flex items-center justify-between border-b border-white/[0.06]">
        <span className="font-display text-lg font-bold tracking-tight text-white">V4</span>
        <button
          type="button"
          onClick={onReplayIntro}
          className="min-h-[40px] px-3 text-xs font-medium text-[#9AA3B5] hover:text-white transition-colors"
        >
          Replay ring
        </button>
      </header>

      <main className="flex-1 flex items-center justify-center p-6">
        <div className="w-full max-w-md space-y-6">
          <div className="space-y-2">
            <p className="text-xs font-medium text-[#9AA3B5]">
              College Substitute Scheduler · Asia/Kolkata
            </p>
            <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-white">
              Fair, automatic faculty coverage.
            </h1>
            <p className="text-sm text-[#9AA3B5] leading-relaxed">
              Sign in with your pre-registered college Google account to view schedules, report leave by voice or text, and manage live substitutions.
            </p>
          </div>

          {unauthorizedEmail ? (
            <div
              className="bg-[#10131B] border border-red-500/30 rounded-2xl p-6 space-y-4"
              data-testid="unauthorized-gate"
            >
              <div className="flex items-start gap-3">
                <AlertCircle className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <h2 className="font-display text-lg font-semibold text-white">Contact your HOD</h2>
                  <p className="text-sm text-[#CBD5E1] leading-relaxed">
                    The account <span className="font-mono text-xs text-white break-all">{unauthorizedEmail}</span> is not pre-registered in V4 or is currently inactive. Ask your Head of Department to add your email.
                  </p>
                </div>
              </div>
              {error && (
                <div className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-500/10 border border-amber-500/25 text-xs text-amber-200 leading-relaxed break-words">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}
              <button
                type="button"
                onClick={onSignOut}
                className="w-full inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-xl bg-[#161B26] hover:bg-[#1E2534] border border-white/10 text-sm font-medium text-white transition-colors"
              >
                <LogOut className="w-4 h-4" />
                Sign out and switch account
              </button>
            </div>
          ) : (
            <div className="bg-[#10131B] border border-white/[0.08] rounded-2xl p-6 space-y-4">
              {error && (
                <div className="flex items-start gap-2.5 p-3 rounded-xl bg-red-500/10 border border-red-500/25 text-xs text-red-300 leading-relaxed">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="button"
                disabled={loading}
                onClick={onGoogleSignIn}
                className="w-full inline-flex items-center justify-center gap-3 min-h-[48px] px-5 rounded-xl bg-white hover:bg-[#E8ECF4] text-[#0B0D14] font-semibold text-sm transition-colors disabled:opacity-60"
              >
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                  />
                </svg>
                <span>{loading ? 'Signing in...' : 'Continue with Google'}</span>
              </button>

              <p className="text-xs text-[#6C7589] text-center">
                Pre-registered faculty emails only. First HOD signs in with the configured bootstrap email.
              </p>

              <div className="pt-4 border-t border-white/[0.08] space-y-2.5">
                <p className="text-xs text-[#9AA3B5]">
                  Local sandbox (runs the real allocation engine in-browser with 3 departments &amp; 15 teachers):
                </p>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => onEnterPreview('Teacher')}
                    className="inline-flex items-center justify-center gap-2 min-h-[44px] px-3 rounded-xl bg-[#161B26] hover:bg-[#1E2534] border border-white/10 text-xs font-medium text-[#E2E8F0] transition-colors whitespace-nowrap"
                  >
                    <UserCheck className="w-4 h-4 text-[#7C6AF6]" />
                    Teacher preview
                  </button>
                  <button
                    type="button"
                    onClick={() => onEnterPreview('HOD')}
                    className="inline-flex items-center justify-center gap-2 min-h-[44px] px-3 rounded-xl bg-[#161B26] hover:bg-[#1E2534] border border-white/10 text-xs font-medium text-[#E2E8F0] transition-colors whitespace-nowrap"
                  >
                    <ShieldCheck className="w-4 h-4 text-[#F97316]" />
                    HOD preview
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
