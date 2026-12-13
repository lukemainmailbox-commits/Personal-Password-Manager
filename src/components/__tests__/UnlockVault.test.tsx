import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { UnlockVault } from '../UnlockVault';
import { createEmptyVault } from '../../crypto/envelope';
import { encryptVault } from '../../crypto/vaultCrypto';

const SEED_VALID =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
const SEED_WRONG =
  'legal winner thank year wave sausage worth useful legal winner thank yellow';

async function makeEncryptedFile(seed = SEED_VALID) {
  const payload = createEmptyVault('Work Vault');
  const envelope = await encryptVault(payload, seed, { iterations: 1_000 });
  return {
    payload,
    file: {
      content: JSON.stringify(envelope),
      fileName: 'work.vault',
      handle: null,
    },
  };
}

describe('UnlockVault', () => {
  it('displays chosen filename, shows inline seed validation feedback, and disables Unlock until valid', async () => {
    const user = userEvent.setup();
    const { file } = await makeEncryptedFile();

    render(
      <UnlockVault
        initialFile={file}
        onSelectFile={vi.fn()}
        onUnlocked={vi.fn()}
        onCancel={vi.fn()}
      />,
    );

    expect(screen.getByText('work.vault')).toBeInTheDocument();
    const unlockBtn = screen.getByRole('button', { name: /unlock vault/i });
    expect(unlockBtn).toBeDisabled();

    const textarea = screen.getByLabelText(/seed phrase/i);

    // Partial phrase -> word count feedback
    await user.type(textarea, 'abandon abandon');
    expect(screen.getByText(/2 \/ 12 words/i)).toBeInTheDocument();
    expect(unlockBtn).toBeDisabled();

    // Unknown word feedback
    await user.clear(textarea);
    await user.type(
      textarea,
      'abandon notawordxyz abandon abandon abandon abandon abandon abandon abandon abandon abandon about',
    );
    expect(screen.getByText(/unknown bip-39 word.*"notawordxyz"/i)).toBeInTheDocument();
    expect(unlockBtn).toBeDisabled();

    // Bad checksum feedback
    await user.clear(textarea);
    await user.type(
      textarea,
      'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon',
    );
    expect(screen.getByText(/checksum/i)).toBeInTheDocument();
    expect(unlockBtn).toBeDisabled();

    // Valid phrase -> enabled
    await user.clear(textarea);
    await user.type(textarea, SEED_VALID);
    expect(screen.getByText(/valid 12-word/i)).toBeInTheDocument();
    expect(unlockBtn).toBeEnabled();
  });

  it('shows a clear error banner when decryption fails with wrong seed', async () => {
    const user = userEvent.setup();
    const { file } = await makeEncryptedFile(SEED_VALID);
    const onUnlocked = vi.fn();

    render(
      <UnlockVault
        initialFile={file}
        onSelectFile={vi.fn()}
        onUnlocked={onUnlocked}
        onCancel={vi.fn()}
      />,
    );

    await user.type(screen.getByLabelText(/seed phrase/i), SEED_WRONG);
    await user.click(screen.getByRole('button', { name: /unlock vault/i }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/unable to decrypt/i);
    });
    expect(onUnlocked).not.toHaveBeenCalled();
  });

  it('calls onUnlocked with decrypted vault payload on success', async () => {
    const user = userEvent.setup();
    const { payload, file } = await makeEncryptedFile(SEED_VALID);
    const onUnlocked = vi.fn();

    render(
      <UnlockVault
        initialFile={file}
        onSelectFile={vi.fn()}
        onUnlocked={onUnlocked}
        onCancel={vi.fn()}
      />,
    );

    await user.type(screen.getByLabelText(/seed phrase/i), SEED_VALID);
    await user.click(screen.getByRole('button', { name: /unlock vault/i }));

    await waitFor(() => {
      expect(onUnlocked).toHaveBeenCalledWith({
        vault: payload,
        seedPhrase: SEED_VALID,
        fileRef: { fileName: 'work.vault', handle: null },
      });
    });
  });
});
