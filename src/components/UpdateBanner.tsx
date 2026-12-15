import { RefreshCw, X } from 'lucide-react';

export interface UpdateBannerProps {
  canReloadNow: boolean;
  onReload: () => void;
  onDismiss: () => void;
}

export function UpdateBanner({
  canReloadNow,
  onReload,
  onDismiss,
}: UpdateBannerProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="border-b border-emerald-500/30 bg-slate-900/95 px-4 py-2.5 text-slate-100 backdrop-blur"
    >
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 text-xs sm:text-sm">
        <div className="flex items-center gap-2.5">
          <RefreshCw className="h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
          <p className="text-slate-200">
            {canReloadNow
              ? 'A new version of SeedVault is ready.'
              : 'An update is ready. Save and lock your vault before updating to avoid losing unsaved changes.'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={!canReloadNow}
            onClick={onReload}
            className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-400 cursor-pointer disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-500"
          >
            Reload to update
          </button>
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss update notification"
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-300 transition hover:bg-slate-700 focus:outline-none focus:ring-2 focus:ring-slate-500 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Dismiss</span>
          </button>
        </div>
      </div>
    </div>
  );
}
