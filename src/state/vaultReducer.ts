import type { VaultEntry, VaultFileRef, VaultPayload } from '../types/vault';

export interface EntryDraft {
  title: string;
  username: string;
  password: string;
  url: string;
  notes: string;
  tags: string[];
}

export interface VaultState {
  status: 'locked' | 'unlocked';
  vault: VaultPayload | null;
  seedPhrase: string | null;
  fileRef: VaultFileRef | null;
  selectedEntryId: string | null;
  isDirty: boolean;
}

export type VaultAction =
  | {
      type: 'UNLOCK_VAULT';
      vault: VaultPayload;
      seedPhrase: string;
      fileRef: VaultFileRef;
    }
  | {
      type: 'ADD_ENTRY';
      entry: EntryDraft;
      id?: string;
      now?: string;
    }
  | {
      type: 'UPDATE_ENTRY';
      id: string;
      entry: EntryDraft;
      now?: string;
    }
  | {
      type: 'DELETE_ENTRY';
      id: string;
      now?: string;
    }
  | {
      type: 'SELECT_ENTRY';
      id: string | null;
    }
  | {
      type: 'MARK_SAVED';
      fileRef?: VaultFileRef;
    }
  | {
      type: 'LOCK_VAULT';
    };

export const initialVaultState: VaultState = {
  status: 'locked',
  vault: null,
  seedPhrase: null,
  fileRef: null,
  selectedEntryId: null,
  isDirty: false,
};

function generateEntryId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function vaultReducer(state: VaultState, action: VaultAction): VaultState {
  switch (action.type) {
    case 'UNLOCK_VAULT':
      return {
        status: 'unlocked',
        vault: action.vault,
        seedPhrase: action.seedPhrase,
        fileRef: action.fileRef,
        selectedEntryId: action.vault.entries[0]?.id ?? null,
        isDirty: false,
      };

    case 'ADD_ENTRY': {
      if (!state.vault) return state;
      const timestamp = action.now ?? new Date().toISOString();
      const id = action.id ?? generateEntryId();
      const newEntry: VaultEntry = {
        ...action.entry,
        id,
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      return {
        ...state,
        vault: {
          ...state.vault,
          updatedAt: timestamp,
          entries: [...state.vault.entries, newEntry],
        },
        selectedEntryId: id,
        isDirty: true,
      };
    }

    case 'UPDATE_ENTRY': {
      if (!state.vault) return state;
      const timestamp = action.now ?? new Date().toISOString();
      let found = false;
      const entries = state.vault.entries.map((item) => {
        if (item.id !== action.id) return item;
        found = true;
        return {
          ...item,
          ...action.entry,
          id: item.id,
          createdAt: item.createdAt,
          updatedAt: timestamp,
        };
      });
      if (!found) return state;
      return {
        ...state,
        vault: {
          ...state.vault,
          updatedAt: timestamp,
          entries,
        },
        isDirty: true,
      };
    }

    case 'DELETE_ENTRY': {
      if (!state.vault) return state;
      const timestamp = action.now ?? new Date().toISOString();
      const entries = state.vault.entries.filter((item) => item.id !== action.id);
      if (entries.length === state.vault.entries.length) return state;
      const nextSelected =
        state.selectedEntryId === action.id ? null : state.selectedEntryId;
      return {
        ...state,
        vault: {
          ...state.vault,
          updatedAt: timestamp,
          entries,
        },
        selectedEntryId: nextSelected,
        isDirty: true,
      };
    }

    case 'SELECT_ENTRY':
      return {
        ...state,
        selectedEntryId: action.id,
      };

    case 'MARK_SAVED':
      return {
        ...state,
        isDirty: false,
        fileRef: action.fileRef ?? state.fileRef,
      };

    case 'LOCK_VAULT':
      return { ...initialVaultState };

    default:
      return state;
  }
}
