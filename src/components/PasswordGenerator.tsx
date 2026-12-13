import { useState } from 'react';
import { RefreshCw, Check } from 'lucide-react';
import {
  DEFAULT_PASSWORD_OPTIONS,
  generatePassword,
  type PasswordOptions,
} from '../crypto/passwordGen';

export interface PasswordGeneratorProps {
  onSelect: (password: string) => void;
}

export function PasswordGenerator({ onSelect }: PasswordGeneratorProps) {
  const [options, setOptions] = useState<PasswordOptions>(DEFAULT_PASSWORD_OPTIONS);
  const [password, setPassword] = useState<string>(() =>
    generatePassword(DEFAULT_PASSWORD_OPTIONS),
  );

  const updateOptions = (next: PasswordOptions) => {
    const anyEnabled = next.lowercase || next.uppercase || next.digits || next.symbols;
    if (!anyEnabled) return;
    setOptions(next);
    setPassword(generatePassword(next));
  };

  const handleRegenerate = () => {
    setPassword(generatePassword(options));
  };

  const enabledCount = [
    options.lowercase,
    options.uppercase,
    options.digits,
    options.symbols,
  ].filter(Boolean).length;

  return (
    <div className="rounded-xl border border-slate-700 bg-slate-950 p-4 space-y-4">
      <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-900 px-3 py-2.5">
        <code
          data-testid="generated-password"
          className="break-all font-mono text-sm text-emerald-300"
        >
          {password}
        </code>
        <button
          type="button"
          onClick={handleRegenerate}
          aria-label="Regenerate password"
          className="shrink-0 rounded-md border border-slate-700 bg-slate-800 p-1.5 text-slate-200 hover:bg-slate-700 cursor-pointer"
        >
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <div>
        <div className="flex items-center justify-between text-xs text-slate-300">
          <label htmlFor="pw-gen-length">Length</label>
          <span className="font-mono font-semibold text-emerald-400">{options.length}</span>
        </div>
        <input
          id="pw-gen-length"
          type="range"
          min={8}
          max={64}
          value={options.length}
          onChange={(e) =>
            updateOptions({ ...options, length: Number(e.target.value) })
          }
          className="mt-1.5 w-full accent-emerald-500"
        />
      </div>

      <div className="grid grid-cols-2 gap-2 text-xs text-slate-300">
        {(
          [
            ['lowercase', 'Lowercase (a-z)'],
            ['uppercase', 'Uppercase (A-Z)'],
            ['digits', 'Digits (0-9)'],
            ['symbols', 'Symbols (!@#$)'],
          ] as const
        ).map(([key, label]) => {
          const checked = options[key];
          const isLastEnabled = checked && enabledCount === 1;
          return (
            <label
              key={key}
              className="flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-900/70 px-2.5 py-2 cursor-pointer"
            >
              <input
                type="checkbox"
                checked={checked}
                disabled={isLastEnabled}
                onChange={(e) =>
                  updateOptions({ ...options, [key]: e.target.checked })
                }
                className="accent-emerald-500"
              />
              <span>{label}</span>
            </label>
          );
        })}
      </div>

      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => onSelect(password)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-500 cursor-pointer"
        >
          <Check className="h-3.5 w-3.5" aria-hidden="true" />
          Use Password
        </button>
      </div>
    </div>
  );
}
