import { useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { ArrowLeft, FileKey2, CheckCircle2, AlertCircle, Upload } from 'lucide-react';
import { parseVaultEnvelope } from '../crypto/envelope';
import { normalizeSeedPhrase, validateSeedPhrase } from '../crypto/mnemonic';
import { decryptVault } from '../crypto/vaultCrypto';
import { readUploadedFile, type OpenedVaultFile } from '../storage/fileAdapter';
import type { VaultFileRef, VaultPayload } from '../types/vault';

export interface UnlockVaultResult {
  vault: VaultPayload;
  seedPhrase: string;
  fileRef: VaultFileRef;
}

export interface UnlockVaultProps {
  initialFile?: OpenedVaultFile | null;
  onSelectFile?: () => Promise<OpenedVaultFile | null>;
  onUnlocked: (result: UnlockVaultResult) => void;
  onCancel: () => void;
}

export function UnlockVault({
  initialFile = null,
  onSelectFile,
  onUnlocked,
  onCancel,
}: UnlockVaultProps) {
  const [selectedFile, setSelectedFile] = useState<OpenedVaultFile | null>(initialFile);
  const [seedInput, setSeedInput] = useState('');
  const [isDecrypting, setIsDecrypting] = useState(false);
  const [decryptError, setDecryptError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const envelopeCheck = useMemo(() => {
    if (!selectedFile) return null;
    try {
      const envelope = parseVaultEnvelope(selectedFile.content);
      return { ok: true as const, envelope };
    } catch (error) {
      return {
        ok: false as const,
        message: error instanceof Error ? error.message : 'Invalid vault file format.',
      };
    }
  }, [selectedFile]);

  const seedValidation = useMemo(() => {
    if (seedInput.trim().length === 0) return null;
    return validateSeedPhrase(seedInput);
  }, [seedInput]);

  const canUnlock =
    Boolean(envelopeCheck?.ok) &&
    Boolean(seedValidation?.valid) &&
    !isDecrypting;

  const handleChooseFileClick = async () => {
    setDecryptError(null);
    if (onSelectFile) {
      const picked = await onSelectFile();
      if (picked) {
        setSelectedFile(picked);
      }
      return;
    }
    fileInputRef.current?.click();
  };

  const handleFallbackFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setDecryptError(null);
    const opened = await readUploadedFile(file);
    setSelectedFile(opened);
    event.target.value = '';
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!envelopeCheck?.ok || !selectedFile || !seedValidation?.valid || isDecrypting) {
      return;
    }

    setIsDecrypting(true);
    setDecryptError(null);
    try {
      const normalizedSeed = normalizeSeedPhrase(seedInput);
      const vault = await decryptVault(envelopeCheck.envelope, normalizedSeed);
      onUnlocked({
        vault,
        seedPhrase: normalizedSeed,
        fileRef: {
          fileName: selectedFile.fileName,
          handle: selectedFile.handle,
        },
      });
    } catch (error) {
      setDecryptError(
        error instanceof Error
          ? error.message
          : 'Unable to decrypt vault. Check your seed phrase or vault file.',
      );
    } finally {
      setIsDecrypting(false);
    }
  };

  return (
    <main className="min-h-screen flex items-center justify-center bg-slate-950 px-4 py-10">
      <div className="w-full max-w-xl rounded-2xl border border-slate-800 bg-slate-900 p-6 sm:p-8 shadow-2xl">
        <button
          type="button"
          onClick={onCancel}
          className="mb-4 inline-flex items-center gap-1.5 text-sm text-slate-400 hover:text-slate-200 cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back
        </button>

        <h1 className="text-2xl font-bold text-slate-50">Unlock Vault</h1>
        <p className="mt-1 text-sm text-slate-400">
          Select your encrypted <code className="text-slate-200">.vault</code> file and enter your 12-word seed phrase.
        </p>

        <form onSubmit={handleSubmit} className="mt-6 space-y-6">
          <div>
            <span className="block text-sm font-medium text-slate-200">
              Vault File
            </span>
            <input
              ref={fileInputRef}
              type="file"
              accept=".vault,.json"
              onChange={handleFallbackFileChange}
              className="hidden"
              aria-label="Upload vault file"
            />
            <div className="mt-2 flex items-center justify-between gap-3 rounded-xl border border-slate-700 bg-slate-950 p-4">
              <div className="flex items-center gap-3 min-w-0">
                <FileKey2 className="h-5 w-5 shrink-0 text-emerald-400" aria-hidden="true" />
                <div className="min-w-0">
                  {selectedFile ? (
                    <>
                      <p className="truncate text-sm font-medium text-slate-100">
                        {selectedFile.fileName}
                      </p>
                      {envelopeCheck?.ok ? (
                        <p className="text-xs text-emerald-400">
                          Valid v{envelopeCheck.envelope.version} vault ({envelopeCheck.envelope.kdf.iterations.toLocaleString()} PBKDF2 iterations)
                        </p>
                      ) : (
                        <p className="text-xs text-red-400">
                          {envelopeCheck?.message}
                        </p>
                      )}
                    </>
                  ) : (
                    <p className="text-sm text-slate-400">No vault file selected</p>
                  )}
                </div>
              </div>

              <button
                type="button"
                onClick={handleChooseFileClick}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700 cursor-pointer"
              >
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                {selectedFile ? 'Change File' : 'Choose File'}
              </button>
            </div>
          </div>

          <div>
            <label
              htmlFor="seed-phrase-input"
              className="block text-sm font-medium text-slate-200"
            >
              12-Word Seed Phrase
            </label>
            <textarea
              id="seed-phrase-input"
              rows={3}
              autoComplete="off"
              spellCheck={false}
              value={seedInput}
              onChange={(e) => {
                setSeedInput(e.target.value);
                if (decryptError) setDecryptError(null);
              }}
              placeholder="Enter your 12 BIP-39 words separated by spaces..."
              className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3.5 py-2.5 font-mono text-sm text-slate-100 placeholder-slate-500 focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500"
            />

            {seedValidation && (
              <div className="mt-2 text-xs">
                {seedValidation.valid ? (
                  <p className="inline-flex items-center gap-1.5 text-emerald-400">
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Valid 12-word BIP-39 seed phrase (checksum verified)
                  </p>
                ) : seedValidation.reason === 'word_count' ? (
                  <p className="text-slate-400">
                    {seedValidation.wordCount} / 12 words entered
                  </p>
                ) : seedValidation.reason === 'unknown_words' ? (
                  <p className="inline-flex items-center gap-1.5 text-amber-400">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    Unknown BIP-39 word(s):{' '}
                    {seedValidation.invalidWords
                      .map((w) => `"${w.word}" (#${w.index + 1})`)
                      .join(', ')}
                  </p>
                ) : (
                  <p className="inline-flex items-center gap-1.5 text-amber-400">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    Invalid BIP-39 checksum — check for a typo or swapped word order.
                  </p>
                )}
              </div>
            )}
          </div>

          {decryptError && (
            <div
              role="alert"
              className="rounded-lg border border-red-500/40 bg-red-950/40 px-4 py-3 text-sm text-red-200"
            >
              {decryptError}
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
              disabled={!canUnlock}
              className="rounded-lg bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
            >
              {isDecrypting ? 'Decrypting…' : 'Unlock Vault'}
            </button>
          </div>
        </form>
      </div>
    </main>
  );
}
