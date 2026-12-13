import { useState, type FormEvent } from 'react';
import { Eye, EyeOff, Wand2 } from 'lucide-react';
import type { EntryDraft } from '../state/vaultReducer';
import type { VaultEntry } from '../types/vault';
import { PasswordGenerator } from './PasswordGenerator';

export interface EntryEditorProps {
  initialEntry?: VaultEntry | null;
  onSave: (draft: EntryDraft) => void;
  onCancel: () => void;
}

export function EntryEditor({ initialEntry = null, onSave, onCancel }: EntryEditorProps) {
  const [title, setTitle] = useState(initialEntry?.title ?? '');
  const [username, setUsername] = useState(initialEntry?.username ?? '');
  const [password, setPassword] = useState(initialEntry?.password ?? '');
  const [url, setUrl] = useState(initialEntry?.url ?? '');
  const [tagsInput, setTagsInput] = useState(initialEntry?.tags.join(', ') ?? '');
  const [notes, setNotes] = useState(initialEntry?.notes ?? '');
  const [showPassword, setShowPassword] = useState(false);
  const [showGenerator, setShowGenerator] = useState(false);

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const trimmedTitle = title.trim();
    if (!trimmedTitle) return;

    const tags = tagsInput
      .split(',')
      .map((t) => t.trim())
      .filter((t) => t.length > 0);

    onSave({
      title: trimmedTitle,
      username: username.trim(),
      password,
      url: url.trim(),
      notes,
      tags,
    });
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="flex items-center justify-between border-b border-slate-800 pb-3">
        <h2 className="text-lg font-semibold text-slate-100">
          {initialEntry ? 'Edit Entry' : 'New Entry'}
        </h2>
      </div>

      <div>
        <label htmlFor="entry-title" className="block text-xs font-medium text-slate-300">
          Title *
        </label>
        <input
          id="entry-title"
          type="text"
          required
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="e.g., GitHub"
          className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder-slate-500 focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500"
        />
      </div>

      <div>
        <label htmlFor="entry-username" className="block text-xs font-medium text-slate-300">
          Username / Email
        </label>
        <input
          id="entry-username"
          type="text"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          placeholder="user@example.com"
          className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder-slate-500 focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500"
        />
      </div>

      <div>
        <div className="flex items-center justify-between">
          <label htmlFor="entry-password" className="block text-xs font-medium text-slate-300">
            Password
          </label>
          <button
            type="button"
            onClick={() => setShowGenerator((prev) => !prev)}
            className="inline-flex items-center gap-1 text-xs font-medium text-emerald-400 hover:text-emerald-300 cursor-pointer"
          >
            <Wand2 className="h-3.5 w-3.5" aria-hidden="true" />
            {showGenerator ? 'Hide Generator' : 'Generate Password'}
          </button>
        </div>
        <div className="mt-1 flex gap-2">
          <input
            id="entry-password"
            type={showPassword ? 'text' : 'password'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Enter or generate a strong password"
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-sm text-slate-100 placeholder-slate-500 focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500"
          />
          <button
            type="button"
            onClick={() => setShowPassword((prev) => !prev)}
            aria-label={showPassword ? 'Hide password input' : 'Show password input'}
            className="rounded-lg border border-slate-700 bg-slate-800 px-3 text-slate-300 hover:bg-slate-700 cursor-pointer"
          >
            {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        </div>
        {showGenerator && (
          <div className="mt-3">
            <PasswordGenerator
              onSelect={(generated) => {
                setPassword(generated);
                setShowGenerator(false);
              }}
            />
          </div>
        )}
      </div>

      <div>
        <label htmlFor="entry-url" className="block text-xs font-medium text-slate-300">
          URL
        </label>
        <input
          id="entry-url"
          type="text"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://example.com"
          className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder-slate-500 focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500"
        />
      </div>

      <div>
        <label htmlFor="entry-tags" className="block text-xs font-medium text-slate-300">
          Tags (comma-separated)
        </label>
        <input
          id="entry-tags"
          type="text"
          value={tagsInput}
          onChange={(e) => setTagsInput(e.target.value)}
          placeholder="dev, work, finance"
          className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder-slate-500 focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500"
        />
      </div>

      <div>
        <label htmlFor="entry-notes" className="block text-xs font-medium text-slate-300">
          Notes
        </label>
        <textarea
          id="entry-notes"
          rows={3}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Additional details or recovery hints..."
          className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder-slate-500 focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500"
        />
      </div>

      <div className="flex items-center justify-end gap-3 pt-2">
        <button
          type="button"
          onClick={onCancel}
          className="rounded-lg border border-slate-700 px-4 py-2 text-sm font-medium text-slate-300 hover:bg-slate-800 cursor-pointer"
        >
          Cancel
        </button>
        <button
          type="submit"
          className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-500 cursor-pointer"
        >
          Save Entry
        </button>
      </div>
    </form>
  );
}
