import { describe, it, expect } from 'vitest';
import {
  initialVaultState,
  vaultReducer,
  type EntryDraft,
} from '../vaultReducer';
import { createEmptyVault } from '../../crypto/envelope';

const SEED =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';

const DRAFT: EntryDraft = {
  title: 'GitHub',
  username: 'alice@example.com',
  password: 's3cr3t-password!',
  url: 'https://github.com',
  notes: 'Personal account',
  tags: ['dev', 'work'],
};

describe('vaultReducer', () => {
  it('UNLOCK_VAULT stores decrypted vault, seedPhrase, fileRef, and sets status unlocked with isDirty false', () => {
    const vault = createEmptyVault('Personal Vault');
    const fileRef = { fileName: 'personal.vault', handle: null };

    const next = vaultReducer(initialVaultState, {
      type: 'UNLOCK_VAULT',
      vault,
      seedPhrase: SEED,
      fileRef,
    });

    expect(next.status).toBe('unlocked');
    expect(next.vault).toEqual(vault);
    expect(next.seedPhrase).toBe(SEED);
    expect(next.fileRef).toEqual(fileRef);
    expect(next.isDirty).toBe(false);
  });

  it('ADD_ENTRY appends new entry with unique id/timestamps, updates vault.updatedAt, and marks dirty', () => {
    const baseTime = new Date('2026-01-01T00:00:00.000Z');
    const vault = createEmptyVault('Personal Vault', baseTime);
    const unlocked = vaultReducer(initialVaultState, {
      type: 'UNLOCK_VAULT',
      vault,
      seedPhrase: SEED,
      fileRef: { fileName: 'personal.vault', handle: null },
    });

    const added = vaultReducer(unlocked, {
      type: 'ADD_ENTRY',
      entry: DRAFT,
      id: 'id-1',
      now: '2026-01-02T12:00:00.000Z',
    });

    expect(added.isDirty).toBe(true);
    expect(added.vault?.entries).toHaveLength(1);
    expect(added.vault?.updatedAt).toBe('2026-01-02T12:00:00.000Z');
    expect(added.vault?.entries[0]).toEqual({
      ...DRAFT,
      id: 'id-1',
      createdAt: '2026-01-02T12:00:00.000Z',
      updatedAt: '2026-01-02T12:00:00.000Z',
    });
    expect(added.selectedEntryId).toBe('id-1');

    // Adding a second entry without explicit id still generates a unique id
    const added2 = vaultReducer(added, {
      type: 'ADD_ENTRY',
      entry: { ...DRAFT, title: 'GitLab' },
    });
    expect(added2.vault?.entries).toHaveLength(2);
    expect(added2.vault?.entries[1].id).toBeTruthy();
    expect(added2.vault?.entries[1].id).not.toBe('id-1');
  });

  it('UPDATE_ENTRY updates target entry fields and updatedAt while preserving createdAt and marks dirty', () => {
    const vault = createEmptyVault('Personal Vault', new Date('2026-01-01T00:00:00.000Z'));
    let state = vaultReducer(initialVaultState, {
      type: 'UNLOCK_VAULT',
      vault,
      seedPhrase: SEED,
      fileRef: { fileName: 'personal.vault', handle: null },
    });
    state = vaultReducer(state, {
      type: 'ADD_ENTRY',
      entry: DRAFT,
      id: 'id-1',
      now: '2026-01-02T12:00:00.000Z',
    });
    state = vaultReducer(state, { type: 'MARK_SAVED' });
    expect(state.isDirty).toBe(false);

    const updated = vaultReducer(state, {
      type: 'UPDATE_ENTRY',
      id: 'id-1',
      entry: { ...DRAFT, title: 'GitHub Enterprise', password: 'new-password!' },
      now: '2026-01-03T15:30:00.000Z',
    });

    expect(updated.isDirty).toBe(true);
    expect(updated.vault?.updatedAt).toBe('2026-01-03T15:30:00.000Z');
    const entry = updated.vault?.entries[0];
    expect(entry?.title).toBe('GitHub Enterprise');
    expect(entry?.password).toBe('new-password!');
    expect(entry?.createdAt).toBe('2026-01-02T12:00:00.000Z');
    expect(entry?.updatedAt).toBe('2026-01-03T15:30:00.000Z');
  });

  it('DELETE_ENTRY removes entry by id, clears selectedEntryId if selected, and marks dirty', () => {
    const vault = createEmptyVault('Personal Vault');
    let state = vaultReducer(initialVaultState, {
      type: 'UNLOCK_VAULT',
      vault,
      seedPhrase: SEED,
      fileRef: { fileName: 'personal.vault', handle: null },
    });
    state = vaultReducer(state, { type: 'ADD_ENTRY', entry: DRAFT, id: 'id-1' });
    state = vaultReducer(state, { type: 'MARK_SAVED' });

    const afterDelete = vaultReducer(state, {
      type: 'DELETE_ENTRY',
      id: 'id-1',
      now: '2026-01-04T00:00:00.000Z',
    });

    expect(afterDelete.vault?.entries).toHaveLength(0);
    expect(afterDelete.selectedEntryId).toBeNull();
    expect(afterDelete.isDirty).toBe(true);
    expect(afterDelete.vault?.updatedAt).toBe('2026-01-04T00:00:00.000Z');
  });

  it('MARK_SAVED clears isDirty and optionally updates fileRef', () => {
    const vault = createEmptyVault('Personal Vault');
    let state = vaultReducer(initialVaultState, {
      type: 'UNLOCK_VAULT',
      vault,
      seedPhrase: SEED,
      fileRef: { fileName: 'old.vault', handle: null },
    });
    state = vaultReducer(state, { type: 'ADD_ENTRY', entry: DRAFT, id: 'id-1' });
    expect(state.isDirty).toBe(true);

    const newFileRef = { fileName: 'new.vault', handle: null };
    const saved = vaultReducer(state, { type: 'MARK_SAVED', fileRef: newFileRef });
    expect(saved.isDirty).toBe(false);
    expect(saved.fileRef).toEqual(newFileRef);
  });

  it('LOCK_VAULT clears all sensitive vault data from state', () => {
    const vault = createEmptyVault('Personal Vault');
    let state = vaultReducer(initialVaultState, {
      type: 'UNLOCK_VAULT',
      vault,
      seedPhrase: SEED,
      fileRef: { fileName: 'personal.vault', handle: null },
    });
    state = vaultReducer(state, { type: 'ADD_ENTRY', entry: DRAFT, id: 'id-1' });

    const locked = vaultReducer(state, { type: 'LOCK_VAULT' });
    expect(locked).toEqual({
      status: 'locked',
      vault: null,
      seedPhrase: null,
      fileRef: null,
      selectedEntryId: null,
      isDirty: false,
    });
  });
});
