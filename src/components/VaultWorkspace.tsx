import { useMemo, useState } from 'react';
import {
  Shield,
  Save,
  Lock,
  Plus,
  Search,
  Eye,
  EyeOff,
  Copy,
  Pencil,
  Trash2,
  ExternalLink,
  Check,
} from 'lucide-react';
import type { VaultPayload } from '../types/vault';
import type { EntryDraft } from '../state/vaultReducer';
import { searchEntries } from '../state/searchEntries';
import { EntryEditor } from './EntryEditor';

export interface VaultWorkspaceProps {
  vault: VaultPayload;
  fileName: string;
  selectedEntryId: string | null;
  isDirty: boolean;
  isSaving: boolean;
  saveStatusMessage?: string | null;
  onSelectEntry: (id: string | null) => void;
  onAddEntry: (entry: EntryDraft) => void;
  onUpdateEntry: (id: string, entry: EntryDraft) => void;
  onDeleteEntry: (id: string) => void;
  onSave: () => void | Promise<void>;
  onLock: () => void;
  onCopyValue?: (value: string, isSecret: boolean) => void | Promise<void>;
}

type EditorMode = 'view' | 'add' | 'edit';

export function VaultWorkspace({
  vault,
  fileName,
  selectedEntryId,
  isDirty,
  isSaving,
  saveStatusMessage = null,
  onSelectEntry,
  onAddEntry,
  onUpdateEntry,
  onDeleteEntry,
  onSave,
  onLock,
  onCopyValue,
}: VaultWorkspaceProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [mode, setMode] = useState<EditorMode>('view');
  const [revealedEntryId, setRevealedEntryId] = useState<string | null>(null);
  const [copiedField, setCopiedField] = useState<'username' | 'password' | null>(null);

  const filteredEntries = useMemo(
    () => searchEntries(vault.entries, searchQuery),
    [vault.entries, searchQuery],
  );

  const selectedEntry = useMemo(
    () => vault.entries.find((e) => e.id === selectedEntryId) ?? null,
    [vault.entries, selectedEntryId],
  );

  const isPasswordRevealed =
    selectedEntry !== null && revealedEntryId === selectedEntry.id;

  const handleCopy = async (value: string, field: 'username' | 'password') => {
    try {
      if (onCopyValue) {
        await onCopyValue(value, field === 'password');
      } else {
        await navigator.clipboard.writeText(value);
      }
      setCopiedField(field);
      setTimeout(() => {
        setCopiedField((curr) => (curr === field ? null : curr));
      }, 2000);
    } catch {
      // Clipboard API unavailable
    }
  };

  const handleSelectEntry = (id: string) => {
    onSelectEntry(id);
    setMode('view');
    setRevealedEntryId(null);
  };

  const isSafeExternalUrl = (rawUrl: string): boolean => {
    try {
      const parsed = new URL(rawUrl);
      return parsed.protocol === 'https:' || parsed.protocol === 'http:';
    } catch {
      return false;
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-950 text-slate-100">
      <header className="border-b border-slate-800 bg-slate-900/90 px-4 py-3 sm:px-6">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-400">
              <Shield className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="truncate text-base font-bold text-slate-50">
                  {vault.vaultName}
                </h1>
                {isDirty && (
                  <span className="inline-flex items-center rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-xs font-medium text-amber-300">
                    Unsaved changes
                  </span>
                )}
              </div>
              <p className="truncate text-xs text-slate-400">{fileName}</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {saveStatusMessage && (
              <span className="text-xs text-emerald-400">{saveStatusMessage}</span>
            )}
            <button
              type="button"
              onClick={onSave}
              disabled={isSaving}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-sm font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-50 cursor-pointer"
            >
              <Save className="h-4 w-4" aria-hidden="true" />
              {isSaving ? 'Saving…' : 'Save'}
            </button>
            <button
              type="button"
              onClick={onLock}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-2 text-sm font-medium text-slate-200 transition hover:bg-slate-700 cursor-pointer"
            >
              <Lock className="h-4 w-4" aria-hidden="true" />
              Lock
            </button>
          </div>
        </div>
      </header>

      <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col md:flex-row">
        <aside className="w-full border-b border-slate-800 bg-slate-900/40 p-4 md:w-80 md:border-b-0 md:border-r">
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search title, user, URL, tags..."
                aria-label="Search entries"
                className="w-full rounded-lg border border-slate-700 bg-slate-950 py-2 pl-9 pr-3 text-sm text-slate-100 placeholder-slate-500 focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500"
              />
            </div>
            <button
              type="button"
              onClick={() => setMode('add')}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-emerald-600 px-3 py-2 text-sm font-semibold text-white hover:bg-emerald-500 cursor-pointer"
              aria-label="New Entry"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span className="hidden sm:inline">New Entry</span>
            </button>
          </div>

          <div className="mt-4 space-y-1.5">
            {vault.entries.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-800 p-6 text-center">
                <p className="text-sm font-medium text-slate-300">No entries yet</p>
                <p className="mt-1 text-xs text-slate-500">
                  Click &ldquo;New Entry&rdquo; to add your first login.
                </p>
              </div>
            ) : filteredEntries.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500">
                No entries match &ldquo;{searchQuery}&rdquo;.
              </p>
            ) : (
              filteredEntries.map((entry) => {
                const isSelected = entry.id === selectedEntryId && mode === 'view';
                return (
                  <button
                    key={entry.id}
                    type="button"
                    onClick={() => handleSelectEntry(entry.id)}
                    className={`w-full rounded-xl border px-3.5 py-3 text-left transition cursor-pointer ${
                      isSelected
                        ? 'border-emerald-500/50 bg-emerald-500/10'
                        : 'border-transparent bg-slate-900/60 hover:border-slate-700 hover:bg-slate-800/70'
                    }`}
                  >
                    <p className="truncate text-sm font-semibold text-slate-100">
                      {entry.title}
                    </p>
                    {entry.username && (
                      <p className="mt-0.5 truncate text-xs text-slate-400">
                        {entry.username}
                      </p>
                    )}
                    {entry.tags.length > 0 && (
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {entry.tags.map((tag) => (
                          <span
                            key={tag}
                            className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-medium text-slate-300"
                          >
                            {tag}
                          </span>
                        ))}
                      </div>
                    )}
                  </button>
                );
              })
            )}
          </div>
        </aside>

        <section className="flex-1 p-6">
          {mode === 'add' ? (
            <div className="mx-auto max-w-xl rounded-2xl border border-slate-800 bg-slate-900/70 p-6">
              <EntryEditor
                onSave={(draft) => {
                  onAddEntry(draft);
                  setMode('view');
                }}
                onCancel={() => setMode('view')}
              />
            </div>
          ) : mode === 'edit' && selectedEntry ? (
            <div className="mx-auto max-w-xl rounded-2xl border border-slate-800 bg-slate-900/70 p-6">
              <EntryEditor
                initialEntry={selectedEntry}
                onSave={(draft) => {
                  onUpdateEntry(selectedEntry.id, draft);
                  setMode('view');
                }}
                onCancel={() => setMode('view')}
              />
            </div>
          ) : selectedEntry ? (
            <div className="mx-auto max-w-xl rounded-2xl border border-slate-800 bg-slate-900/70 p-6 space-y-5">
              <div className="flex items-start justify-between gap-4 border-b border-slate-800 pb-4">
                <div>
                  <h2 className="text-xl font-bold text-slate-50">
                    {selectedEntry.title}
                  </h2>
                  {selectedEntry.tags.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {selectedEntry.tags.map((tag) => (
                        <span
                          key={tag}
                          className="rounded-full bg-slate-800 px-2.5 py-0.5 text-xs text-slate-300"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setMode('edit')}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 cursor-pointer"
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onDeleteEntry(selectedEntry.id);
                      setRevealedEntryId(null);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/30 bg-red-950/30 px-3 py-1.5 text-xs font-medium text-red-300 hover:bg-red-950/60 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Delete
                  </button>
                </div>
              </div>

              <div className="space-y-4">
                <div className="rounded-xl border border-slate-800 bg-slate-950 p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-slate-400">Username</span>
                    {selectedEntry.username && (
                      <button
                        type="button"
                        onClick={() => handleCopy(selectedEntry.username, 'username')}
                        aria-label="Copy username"
                        className="inline-flex items-center gap-1 text-xs font-medium text-emerald-400 hover:text-emerald-300 cursor-pointer"
                      >
                        {copiedField === 'username' ? (
                          <>
                            <Check className="h-3.5 w-3.5" aria-hidden="true" />
                            Copied
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                            Copy
                          </>
                        )}
                      </button>
                    )}
                  </div>
                  <p className="mt-1 break-all text-sm text-slate-100">
                    {selectedEntry.username || <span className="text-slate-600">—</span>}
                  </p>
                </div>

                <div className="rounded-xl border border-slate-800 bg-slate-950 p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-slate-400">Password</span>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() =>
                          setRevealedEntryId((prev) =>
                            prev === selectedEntry.id ? null : selectedEntry.id,
                          )
                        }
                        aria-label={isPasswordRevealed ? 'Hide password' : 'Show password'}
                        className="inline-flex items-center gap-1 text-xs font-medium text-slate-300 hover:text-slate-100 cursor-pointer"
                      >
                        {isPasswordRevealed ? (
                          <>
                            <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                            Hide
                          </>
                        ) : (
                          <>
                            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                            Show
                          </>
                        )}
                      </button>
                      {selectedEntry.password && (
                        <button
                          type="button"
                          onClick={() => handleCopy(selectedEntry.password, 'password')}
                          aria-label="Copy password"
                          className="inline-flex items-center gap-1 text-xs font-medium text-emerald-400 hover:text-emerald-300 cursor-pointer"
                        >
                          {copiedField === 'password' ? (
                            <>
                              <Check className="h-3.5 w-3.5" aria-hidden="true" />
                              Copied
                            </>
                          ) : (
                            <>
                              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                              Copy
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  </div>
                  <p
                    data-testid="entry-password-value"
                    data-masked={isPasswordRevealed ? 'false' : 'true'}
                    className="mt-1 break-all font-mono text-sm text-slate-100"
                  >
                    {selectedEntry.password
                      ? isPasswordRevealed
                        ? selectedEntry.password
                        : '••••••••••••••••'
                      : '—'}
                  </p>
                </div>

                {selectedEntry.url && (
                  <div className="rounded-xl border border-slate-800 bg-slate-950 p-3.5">
                    <span className="text-xs font-medium text-slate-400">URL</span>
                    <div className="mt-1">
                      {isSafeExternalUrl(selectedEntry.url) ? (
                        <a
                          href={selectedEntry.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 break-all text-sm text-emerald-400 hover:underline"
                        >
                          {selectedEntry.url}
                          <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        </a>
                      ) : (
                        <p className="break-all text-sm text-slate-200">{selectedEntry.url}</p>
                      )}
                    </div>
                  </div>
                )}

                {selectedEntry.notes && (
                  <div className="rounded-xl border border-slate-800 bg-slate-950 p-3.5">
                    <span className="text-xs font-medium text-slate-400">Notes</span>
                    <p className="mt-1 whitespace-pre-wrap text-sm text-slate-200">
                      {selectedEntry.notes}
                    </p>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="flex h-full min-h-[260px] flex-col items-center justify-center rounded-2xl border border-dashed border-slate-800 p-8 text-center">
              <p className="text-sm font-medium text-slate-300">
                {vault.entries.length === 0
                  ? 'Your vault is empty'
                  : 'Select an entry to view its credentials'}
              </p>
              <button
                type="button"
                onClick={() => setMode('add')}
                className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-500 cursor-pointer"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                Add Entry
              </button>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
