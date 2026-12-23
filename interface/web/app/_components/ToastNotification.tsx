"use client";

export type NotificationType = "succes" | "erreur" | "info";

export interface NotificationState {
  id: number;
  type: NotificationType;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  durationMs?: number;
}

interface ToastNotificationProps {
  notification: NotificationState | null;
  onDismiss: () => void;
}

/**
 * Notification accessible (succès, erreur, info) avec action optionnelle « Annuler ».
 */
export function ToastNotification({
  notification,
  onDismiss,
}: ToastNotificationProps) {
  if (!notification) return null;

  const isError = notification.type === "erreur";
  const isSuccess = notification.type === "succes";

  const containerClasses = isError
    ? "border-red-500/50 bg-red-950/95 text-red-100 shadow-red-950/50"
    : isSuccess
      ? "border-emerald-500/45 bg-slate-900/95 text-emerald-100 shadow-slate-950/60"
      : "border-cyan-500/45 bg-slate-900/95 text-slate-100 shadow-slate-950/60";

  const dotClasses = isError
    ? "bg-red-400"
    : isSuccess
      ? "bg-emerald-400"
      : "bg-cyan-400";

  return (
    <div
      className="pointer-events-none fixed inset-x-0 bottom-5 z-[60] flex justify-center px-4"
      aria-live={isError ? "assertive" : "polite"}
      aria-atomic="true"
    >
      <div
        role={isError ? "alert" : "status"}
        className={`animate-fade-in-up pointer-events-auto relative flex max-w-lg items-center gap-3 overflow-hidden rounded-2xl border px-4 py-3 text-sm shadow-2xl backdrop-blur-xl ${containerClasses}`}
      >
        <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${dotClasses}`} aria-hidden="true" />
        <p className="min-w-0 flex-1 text-xs leading-snug sm:text-sm">
          {notification.message}
        </p>

        {notification.actionLabel && notification.onAction && (
          <button
            type="button"
            onClick={notification.onAction}
            className="shrink-0 rounded-lg border border-cyan-400/50 bg-cyan-500/15 px-3 py-1 text-xs font-semibold text-cyan-200 transition hover:border-cyan-300 hover:bg-cyan-500/25 focus:outline-none focus:ring-2 focus:ring-cyan-400/70"
          >
            {notification.actionLabel}
          </button>
        )}

        <button
          type="button"
          onClick={onDismiss}
          aria-label="Fermer la notification"
          className="shrink-0 rounded-lg p-1 text-slate-400 transition hover:bg-slate-800/80 hover:text-slate-100 focus:outline-none focus:ring-2 focus:ring-cyan-400/60"
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
            className="h-3.5 w-3.5"
            aria-hidden="true"
          >
            <line x1="18" y1="6" x2="6" y2="18" />
            <line x1="6" y1="6" x2="18" y2="18" />
          </svg>
        </button>

        {notification.durationMs && notification.actionLabel && (
          <span
            aria-hidden="true"
            className="absolute inset-x-0 bottom-0 h-0.5 origin-left bg-cyan-400/80"
            style={{
              animation: `geniusShrinkBar ${notification.durationMs}ms linear forwards`,
            }}
          />
        )}
      </div>
    </div>
  );
}
