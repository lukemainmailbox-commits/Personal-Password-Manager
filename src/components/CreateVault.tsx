import { useMemo, useState, type FormEvent } from 'react';
import { ArrowLeft, Copy, Check, RefreshCw, AlertTriangle } from 'lucide-react';
import {
  generateSeedPhrase,
  normalizeSeedPhrase,
  pickVerificationIndices,
} from '../crypto/mnemonic';

export interface CreateVaultResult {
  vaultName: string;
  seedPhrase: string;
}

export interface CreateVaultProps {
  initialSeedPhrase?: string;
  verificationIndices?: number[];
  isSubmitting?: boolean;
  errorMessage?: string | null;
  onVaultCreated: (result: CreateVaultResult) => void | Promise<void>;
  onCancel: () => void;
}

export function CreateVault({
  initialSeedPhrase,
  verificationIndices,
  isSubmitting = false,
  errorMessage = null,
  onVaultCreated,
  onCancel,
}: CreateVaultProps) {
  const [vaultName, setVaultName] = useState('my-passwords.vault');
  const [seedPhrase, setSeedPhrase] = useState<string>(
    () => initialSeedPhrase ?? generateSeedPhrase(),
  );
  const [indices, setIndices] = useState<number[]>(
    () => verificationIndices ?? pickVerificationIndices(12, 2),
  );
  const [confirmInputs, setConfirmInputs] = useState<Record<number, string>>({});
  const [copied, setCopied] = useState(false);

  const words = useMemo(() => normalizeSeedPhrase(seedPhrase).split(' '), [seedPhrase]);

  const handleRegenerate = () => {
    const nextSeed = generateSeedPhrase();
    setSeedPhrase(nextSeed);
    setIndices(pickVerificationIndices(12, 2));
    setConfirmInputs({});
    setCopied(false);
  };

  const handleCopySeed = async () => {
    try {
      await navigator.clipboard.writeText(seedPhrase);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard API unavailable
    }
  };

  const allConfirmed =
    vaultName.trim().length > 0 &&
    indices.every((idx) => {
      const typed = (confirmInputs[idx] ?? '').trim().toLowerCase();
      return typed.length > 0 && typed === words[idx];
    });

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!allConfirmed || isSubmitting) return;
    onVaultCreated({
      vaultName: vaultName.trim(),
      seedPhrase: normalizeSeedPhrase(seedPhrase),
    });
  };

  return (
    <main className="min-h-screen flex items-center justify-center bg-slate-950 px-4 py-10">
      <div className="w-full max-w-2xl rounded-2xl border border-slate-800 bg-slate-900 p-6 sm:p-8 shadow-2xl">
        <button
          type="button"
          onClick={onCancel}
          className="mb-4 inline-flex items-center gap-1.5 text-sm text-slate-400 hover:text-slate-200 cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back
        </button>

        <h1 className="text-2xl font-bold text-slate-50">Create New Vault</h1>
        <p className="mt-1 text-sm text-slate-400">
          Write down your 12-word recovery seed phrase and store it safely offline. It is the only way to unlock your vault.
        </p>

        <form onSubmit={handleSubmit} className="mt-6 space-y-6">
          <div>
            <label
              htmlFor="vault-name-input"
              className="block text-sm font-medium text-slate-200"
            >
              Vault Name
            </label>
            <input
              id="vault-name-input"
              type="text"
              value={vaultName}
              onChange={(e) => setVaultName(e.target.value)}
              placeholder="my-passwords.vault"
              className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-slate-100 placeholder-slate-500 focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500"
              required
            />
          </div>

          <div className="rounded-xl border border-amber-500/30 bg-amber-950/20 p-4">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
              <p className="text-xs leading-relaxed text-amber-200/90">
                <strong>No password reset exists.</strong> Anyone with these 12 words can decrypt your vault file, and losing them permanently locks your data.
              </p>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-slate-200">
                Your 12-Word Seed Phrase
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleRegenerate}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 cursor-pointer"
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  Regenerate
                </button>
                <button
                  type="button"
                  onClick={handleCopySeed}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20 cursor-pointer"
                >
                  {copied ? (
                    <>
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      Copy Seed Phrase
                    </>
                  )}
                </button>
              </div>
            </div>

            <ol className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              {words.map((word, index) => (
                <li
                  key={`${index}-${word}`}
                  data-testid="seed-word"
                  className="flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-sm"
                >
                  <span className="w-5 text-right text-xs text-slate-500 select-none">
                    {index + 1}.
                  </span>
                  <span className="text-emerald-300">{word}</span>
                </li>
              ))}
            </ol>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
            <h2 className="text-sm font-semibold text-slate-200">
              Confirm Your Seed Phrase
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              Re-enter the two requested words to confirm you have saved your seed phrase.
            </p>
            <div className="mt-3 grid gap-4 sm:grid-cols-2">
              {indices.map((wordIdx) => {
                const inputId = `confirm-word-${wordIdx + 1}`;
                const value = confirmInputs[wordIdx] ?? '';
                const isMatch =
                  value.trim().length > 0 &&
                  value.trim().toLowerCase() === words[wordIdx];
                return (
                  <div key={wordIdx}>
                    <label
                      htmlFor={inputId}
                      className="block text-xs font-medium text-slate-300"
                    >
                      Word #{wordIdx + 1}
                    </label>
                    <input
                      id={inputId}
                      type="text"
                      autoComplete="off"
                      spellCheck={false}
                      value={value}
                      onChange={(e) =>
                        setConfirmInputs((prev) => ({
                          ...prev,
                          [wordIdx]: e.target.value,
                        }))
                      }
                      placeholder={`Enter word #${wordIdx + 1}`}
                      className={`mt-1 w-full rounded-lg border bg-slate-900 px-3 py-2 font-mono text-sm text-slate-100 focus:outline-none focus:ring-1 ${
                        isMatch
                          ? 'border-emerald-500 focus:border-emerald-500 focus:ring-emerald-500'
                          : 'border-slate-700 focus:border-emerald-500 focus:ring-emerald-500'
                      }`}
                    />
                  </div>
                );
              })}
            </div>
          </div>

          {errorMessage && (
            <div
              role="alert"
              className="rounded-lg border border-red-500/40 bg-red-950/40 px-4 py-3 text-sm text-red-200"
            >
              {errorMessage}
            </div>
          )}

          <div className="flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onCancel}
              className="rounded-lg border border-slate-700 px-4 py-2.5 text-sm font-medium text-slate-300 hover:bg-slate-800 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!allConfirmed || isSubmitting}
              className="rounded-lg bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
            >
              {isSubmitting ? 'Encrypting & Saving…' : 'Create & Save Vault'}
            </button>
          </div>
        </form>
      </div>
    </main>
  );
}
