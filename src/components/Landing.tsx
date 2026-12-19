import { Shield, FolderOpen, PlusCircle, Lock, AlertTriangle } from 'lucide-react';
import type { OfflineStatus } from '../pwa/registerSw';

const OFFLINE_STATUS_CONFIG: Record<
  Exclude<OfflineStatus, 'unsupported'>,
  { label: string; dotClass: string; textClass: string }
> = {
  ready: {
    label: 'Offline ready',
    dotClass: 'bg-emerald-400',
    textClass: 'text-emerald-300',
  },
  installing: {
    label: 'Preparing offline mode...',
    dotClass: 'bg-emerald-400/70 animate-pulse',
    textClass: 'text-slate-300',
  },
  dev: {
    label: 'Dev mode — use npm run pwa for offline install',
    dotClass: 'bg-amber-400',
    textClass: 'text-amber-200',
  },
  error: {
    label: 'Offline mode unavailable',
    dotClass: 'bg-amber-400',
    textClass: 'text-amber-200',
  },
};

export interface LandingProps {
  onCreate: () => void;
  onOpen: () => void;
  isCryptoSupported?: boolean;
  offlineStatus?: OfflineStatus;
}

export function Landing({
  onCreate,
  onOpen,
  isCryptoSupported = true,
  offlineStatus,
}: LandingProps) {
  const statusConfig =
    offlineStatus && offlineStatus !== 'unsupported'
      ? OFFLINE_STATUS_CONFIG[offlineStatus]
      : null;
  return (
    <main className="min-h-screen flex items-center justify-center bg-gradient-to-b from-slate-950 via-slate-900 to-slate-950 px-4 py-12">
      <div className="w-full max-w-xl rounded-2xl border border-slate-800 bg-slate-900/80 p-8 shadow-2xl backdrop-blur">
        <div className="flex flex-col items-center text-center">
          <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-400 ring-1 ring-emerald-500/30">
            <Shield className="h-7 w-7" aria-hidden="true" />
          </div>
          <h1 className="text-3xl font-bold tracking-tight text-slate-50">
            SeedVault
          </h1>
          <p className="mt-2 text-sm text-slate-400">
            Portable, zero-knowledge password manager unlocked by a 12-word BIP-39 seed phrase.
          </p>
        </div>

        {!isCryptoSupported && (
          <div
            role="alert"
            className="mt-6 flex items-start gap-3 rounded-xl border border-amber-500/30 bg-amber-950/40 p-4 text-left"
          >
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" aria-hidden="true" />
            <div className="text-xs leading-relaxed text-amber-100">
              <p className="font-semibold text-amber-200">
                Secure Context (HTTPS) Required
              </p>
              <p className="mt-1 text-amber-100/90">
                Web Crypto is unavailable on insecure HTTP origins. Open SeedVault over HTTPS or
                localhost to create or unlock a vault.
              </p>
            </div>
          </div>
        )}

        <div className="mt-8 grid gap-4 sm:grid-cols-2">
          <button
            type="button"
            disabled={!isCryptoSupported}
            onClick={onCreate}
            className="flex flex-col items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 py-5 text-sm font-semibold text-white shadow-lg shadow-emerald-950/50 transition hover:bg-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-400 focus:ring-offset-2 focus:ring-offset-slate-900 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-emerald-600"
          >
            <PlusCircle className="h-6 w-6" aria-hidden="true" />
            <span>Create New Vault</span>
            <span className="text-xs font-normal text-emerald-100/85">
              Generate a 12-word seed &amp; .vault file
            </span>
          </button>

          <button
            type="button"
            disabled={!isCryptoSupported}
            onClick={onOpen}
            className="flex flex-col items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-800/80 px-5 py-5 text-sm font-semibold text-slate-100 transition hover:border-slate-600 hover:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-400 focus:ring-offset-2 focus:ring-offset-slate-900 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-slate-700 disabled:hover:bg-slate-800/80"
          >
            <FolderOpen className="h-6 w-6 text-emerald-400" aria-hidden="true" />
            <span>Open Existing Vault</span>
            <span className="text-xs font-normal text-slate-400">
              Load a .vault file from disk or cloud folder
            </span>
          </button>
        </div>

        <div className="mt-8 flex items-start gap-3 rounded-xl border border-emerald-500/20 bg-emerald-950/30 p-4 text-left">
          <Lock className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
          <p className="text-xs leading-relaxed text-emerald-100/90">
            100% offline in your browser. Your seed phrase and passwords never leave this device.
            Encrypted locally with PBKDF2-SHA256 (600,000 iterations) and AES-256-GCM.
          </p>
        </div>

        {statusConfig && (
          <div className="mt-4 flex justify-center">
            <p
              role="status"
              aria-live="polite"
              className={`inline-flex items-center gap-2 rounded-full border border-slate-800 bg-slate-950/70 px-3 py-1 text-xs ${statusConfig.textClass}`}
            >
              <span
                className={`h-2 w-2 rounded-full ${statusConfig.dotClass}`}
                aria-hidden="true"
              />
              <span>{statusConfig.label}</span>
            </p>
          </div>
        )}
      </div>
    </main>
  );
}
