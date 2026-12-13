import type { VaultEntry } from '../types/vault';

export function searchEntries(entries: readonly VaultEntry[], query: string): VaultEntry[] {
  const normalized = query.trim().toLowerCase();
  if (normalized.length === 0) {
    return [...entries];
  }

  return entries.filter((entry) => {
    if (entry.title.toLowerCase().includes(normalized)) return true;
    if (entry.username.toLowerCase().includes(normalized)) return true;
    if (entry.url.toLowerCase().includes(normalized)) return true;
    if (entry.tags.some((tag) => tag.toLowerCase().includes(normalized))) return true;
    return false;
  });
}
