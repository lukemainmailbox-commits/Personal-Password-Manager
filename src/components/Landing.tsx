import { Shield, FolderOpen, PlusCircle, Lock } from 'lucide-react';

export interface LandingProps {
  onCreate: () => void;
  onOpen: () => void;
}

export function Landing({ onCreate, onOpen }: LandingProps) {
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

        <div className="mt-8 grid gap-4 sm:grid-cols-2">
          <button
            type="button"
            onClick={onCreate}
            className="flex flex-col items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 py-5 text-sm font-semibold text-white shadow-lg shadow-emerald-950/50 transition hover:bg-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-400 focus:ring-offset-2 focus:ring-offset-slate-900 cursor-pointer"
          >
            <PlusCircle className="h-6 w-6" aria-hidden="true" />
            <span>Create New Vault</span>
            <span className="text-xs font-normal text-emerald-100/85">
              Generate a 12-word seed &amp; .vault file
            </span>
          </button>

          <button
            type="button"
            onClick={onOpen}
            className="flex flex-col items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-800/80 px-5 py-5 text-sm font-semibold text-slate-100 transition hover:border-slate-600 hover:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-400 focus:ring-offset-2 focus:ring-offset-slate-900 cursor-pointer"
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
      </div>
    </main>
  );
}
