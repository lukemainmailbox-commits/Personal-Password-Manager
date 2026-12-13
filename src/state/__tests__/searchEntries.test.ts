import { describe, it, expect } from 'vitest';
import { searchEntries } from '../searchEntries';
import type { VaultEntry } from '../../types/vault';

const ENTRIES: VaultEntry[] = [
  {
    id: '1',
    title: 'GitHub',
    username: 'dev@example.com',
    password: 'UltraSecretPassword123',
    url: 'https://github.com/myorg',
    notes: 'SSH key backup',
    tags: ['dev', 'code'],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: '2',
    title: 'Fastmail',
    username: 'alice.smith@fastmail.com',
    password: 'MailSecretKeyword999',
    url: 'https://app.fastmail.com',
    notes: 'Primary email',
    tags: ['email', 'personal'],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

describe('searchEntries', () => {
  it('returns all entries when query is empty or whitespace', () => {
    expect(searchEntries(ENTRIES, '')).toEqual(ENTRIES);
    expect(searchEntries(ENTRIES, '   \t\n  ')).toEqual(ENTRIES);
  });

  it('matches case-insensitively across title, username, url, and tags', () => {
    expect(searchEntries(ENTRIES, 'github').map((e) => e.id)).toEqual(['1']);
    expect(searchEntries(ENTRIES, 'ALICE.SMITH').map((e) => e.id)).toEqual(['2']);
    expect(searchEntries(ENTRIES, 'myorg').map((e) => e.id)).toEqual(['1']);
    expect(searchEntries(ENTRIES, 'PERSONAL').map((e) => e.id)).toEqual(['2']);
  });

  it('does not match on the password field', () => {
    expect(searchEntries(ENTRIES, 'UltraSecretPassword123')).toEqual([]);
    expect(searchEntries(ENTRIES, 'MailSecretKeyword999')).toEqual([]);
  });
});
