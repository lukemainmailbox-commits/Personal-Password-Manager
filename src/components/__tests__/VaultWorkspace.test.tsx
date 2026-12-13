import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useReducer } from 'react';
import { VaultWorkspace } from '../VaultWorkspace';
import { createEmptyVault } from '../../crypto/envelope';
import { vaultReducer, initialVaultState } from '../../state/vaultReducer';
import type { VaultPayload } from '../../types/vault';

const SEED =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';

function WorkspaceHarness({
  initialVault,
  onSave = vi.fn().mockResolvedValue(true),
  onLock = vi.fn(),
}: {
  initialVault: VaultPayload;
  onSave?: () => Promise<boolean>;
  onLock?: () => void;
}) {
  const [state, dispatch] = useReducer(
    vaultReducer,
    vaultReducer(initialVaultState, {
      type: 'UNLOCK_VAULT',
      vault: initialVault,
      seedPhrase: SEED,
      fileRef: { fileName: 'personal.vault', handle: null },
    }),
  );

  if (!state.vault) return null;

  return (
    <VaultWorkspace
      vault={state.vault}
      fileName={state.fileRef?.fileName ?? 'personal.vault'}
      selectedEntryId={state.selectedEntryId}
      isDirty={state.isDirty}
      isSaving={false}
      onSelectEntry={(id) => dispatch({ type: 'SELECT_ENTRY', id })}
      onAddEntry={(entry) => dispatch({ type: 'ADD_ENTRY', entry })}
      onUpdateEntry={(id, entry) => dispatch({ type: 'UPDATE_ENTRY', id, entry })}
      onDeleteEntry={(id) => dispatch({ type: 'DELETE_ENTRY', id })}
      onSave={async () => {
        const ok = await onSave();
        if (ok) dispatch({ type: 'MARK_SAVED' });
      }}
      onLock={onLock}
    />
  );
}

describe('VaultWorkspace & EntryEditor', () => {
  beforeEach(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: vi.fn().mockResolvedValue(undefined),
      },
      configurable: true,
    });
  });

  it('renders empty state when vault has no entries', () => {
    render(<WorkspaceHarness initialVault={createEmptyVault('Personal Vault')} />);
    expect(screen.getByText(/no entries yet/i)).toBeInTheDocument();
    expect(screen.getByText('Personal Vault')).toBeInTheDocument();
  });

  it('adds an entry, shows Unsaved changes badge, searches, reveals password, copies, edits, deletes, saves, and locks', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn().mockResolvedValue(true);
    const onLock = vi.fn();

    render(
      <WorkspaceHarness
        initialVault={createEmptyVault('Personal Vault')}
        onSave={onSave}
        onLock={onLock}
      />,
    );

    // Add first entry
    await user.click(screen.getByRole('button', { name: /new entry/i }));
    await user.type(screen.getByLabelText(/^title/i), 'GitHub');
    await user.type(screen.getByLabelText(/username/i), 'octocat@example.com');
    await user.type(screen.getByLabelText(/^password/i), 'SuperSecret!123');
    await user.type(screen.getByLabelText(/url/i), 'https://github.com');
    await user.type(screen.getByLabelText(/tags/i), 'dev, code');
    await user.click(screen.getByRole('button', { name: /save entry/i }));

    // Unsaved changes badge appears & entry is visible
    expect(screen.getByText(/unsaved changes/i)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'GitHub' })).toBeInTheDocument();

    // Password is masked by default, Show reveals it, Hide masks it again
    const pwDisplay = screen.getByTestId('entry-password-value');
    expect(pwDisplay).toHaveAttribute('data-masked', 'true');
    expect(pwDisplay.textContent).not.toContain('SuperSecret!123');

    await user.click(screen.getByRole('button', { name: /show password/i }));
    expect(pwDisplay).toHaveAttribute('data-masked', 'false');
    expect(pwDisplay.textContent).toBe('SuperSecret!123');

    await user.click(screen.getByRole('button', { name: /hide password/i }));
    expect(pwDisplay).toHaveAttribute('data-masked', 'true');

    // Copy username and copy password
    const writeText = vi.spyOn(navigator.clipboard, 'writeText');
    await user.click(screen.getByRole('button', { name: /copy username/i }));
    expect(writeText).toHaveBeenCalledWith('octocat@example.com');

    await user.click(screen.getByRole('button', { name: /copy password/i }));
    expect(writeText).toHaveBeenCalledWith('SuperSecret!123');

    // Add second entry to test search filtering
    await user.click(screen.getByRole('button', { name: /new entry/i }));
    await user.type(screen.getByLabelText(/^title/i), 'Fastmail');
    await user.type(screen.getByLabelText(/username/i), 'mail@example.com');
    await user.type(screen.getByLabelText(/^password/i), 'MailPass!456');
    await user.click(screen.getByRole('button', { name: /save entry/i }));

    const searchInput = screen.getByPlaceholderText(/search/i);
    await user.type(searchInput, 'dev');
    expect(screen.getByRole('button', { name: /github/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /fastmail/i })).not.toBeInTheDocument();

    await user.clear(searchInput);

    // Click Save -> calls onSave and clears Unsaved changes badge
    await user.click(screen.getByRole('button', { name: /^save$/i }));
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/unsaved changes/i)).not.toBeInTheDocument();

    // Edit Fastmail -> marks dirty again
    await user.click(screen.getByRole('button', { name: /^edit$/i }));
    const titleInput = screen.getByLabelText(/^title/i);
    await user.clear(titleInput);
    await user.type(titleInput, 'Fastmail Personal');
    await user.click(screen.getByRole('button', { name: /save entry/i }));
    expect(screen.getByRole('heading', { name: 'Fastmail Personal' })).toBeInTheDocument();
    expect(screen.getByText(/unsaved changes/i)).toBeInTheDocument();

    // Delete Fastmail Personal
    await user.click(screen.getByRole('button', { name: /delete/i }));
    expect(screen.queryByRole('button', { name: /fastmail personal/i })).not.toBeInTheDocument();

    // Lock vault
    await user.click(screen.getByRole('button', { name: /lock/i }));
    expect(onLock).toHaveBeenCalledTimes(1);
  });
});
