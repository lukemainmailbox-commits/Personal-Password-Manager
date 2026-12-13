import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CreateVault } from '../CreateVault';

const FIXED_SEED =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';

describe('CreateVault', () => {
  beforeEach(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: vi.fn().mockResolvedValue(undefined),
      },
      configurable: true,
    });
  });

  it('displays a 12-word generated seed phrase and a vault name input defaulting to my-passwords.vault', () => {
    render(
      <CreateVault
        initialSeedPhrase={FIXED_SEED}
        verificationIndices={[2, 11]}
        onVaultCreated={vi.fn()}
        onCancel={vi.fn()}
      />,
    );

    const nameInput = screen.getByLabelText(/vault name/i) as HTMLInputElement;
    expect(nameInput.value).toBe('my-passwords.vault');

    // All 12 words are displayed
    expect(screen.getAllByTestId('seed-word')).toHaveLength(12);
    expect(screen.getByText('about')).toBeInTheDocument();
  });

  it('copies the seed phrase via navigator.clipboard.writeText when clicking Copy', async () => {
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, 'writeText');

    render(
      <CreateVault
        initialSeedPhrase={FIXED_SEED}
        verificationIndices={[2, 11]}
        onVaultCreated={vi.fn()}
        onCancel={vi.fn()}
      />,
    );

    await user.click(screen.getByRole('button', { name: /copy seed phrase/i }));
    expect(writeText).toHaveBeenCalledWith(FIXED_SEED);
  });

  it('prompts for 2 specific word positions, disables submit until matching, then invokes onVaultCreated', async () => {
    const user = userEvent.setup();
    const onVaultCreated = vi.fn();

    render(
      <CreateVault
        initialSeedPhrase={FIXED_SEED}
        verificationIndices={[2, 11]}
        onVaultCreated={onVaultCreated}
        onCancel={vi.fn()}
      />,
    );

    const word3Input = screen.getByLabelText(/word #3/i);
    const word12Input = screen.getByLabelText(/word #12/i);
    const submitBtn = screen.getByRole('button', { name: /create & save vault/i });

    expect(submitBtn).toBeDisabled();

    // Enter wrong words -> still disabled
    await user.type(word3Input, 'wrong');
    await user.type(word12Input, 'word');
    expect(submitBtn).toBeDisabled();

    // Enter matching words (case-insensitive)
    await user.clear(word3Input);
    await user.type(word3Input, 'ABANDON');
    await user.clear(word12Input);
    await user.type(word12Input, 'about');

    expect(submitBtn).toBeEnabled();

    await user.click(submitBtn);
    expect(onVaultCreated).toHaveBeenCalledWith({
      vaultName: 'my-passwords.vault',
      seedPhrase: FIXED_SEED,
    });
  });
});
