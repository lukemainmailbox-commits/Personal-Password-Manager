import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { PasswordGenerator } from '../PasswordGenerator';

describe('PasswordGenerator', () => {
  it('displays a generated password on mount', () => {
    render(<PasswordGenerator onSelect={vi.fn()} />);
    const preview = screen.getByTestId('generated-password');
    expect(preview.textContent?.length).toBe(20);
  });

  it('regenerates a password matching new constraints when changing length or toggling character sets', async () => {
    const user = userEvent.setup();
    render(<PasswordGenerator onSelect={vi.fn()} />);

    const slider = screen.getByLabelText(/length/i);
    fireEvent.change(slider, { target: { value: '32' } });
    expect(screen.getByTestId('generated-password').textContent).toHaveLength(32);

    // Disable lowercase, uppercase, symbols -> digits only
    await user.click(screen.getByLabelText(/lowercase/i));
    await user.click(screen.getByLabelText(/uppercase/i));
    await user.click(screen.getByLabelText(/symbols/i));

    const digitsOnly = screen.getByTestId('generated-password').textContent ?? '';
    expect(digitsOnly).toMatch(/^[0-9]{32}$/);
  });

  it('generates a new password on clicking Regenerate and invokes onSelect on clicking Use Password', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(<PasswordGenerator onSelect={onSelect} />);

    const initial = screen.getByTestId('generated-password').textContent;
    await user.click(screen.getByRole('button', { name: /regenerate/i }));
    const regenerated = screen.getByTestId('generated-password').textContent;
    expect(regenerated).not.toBe(initial);

    await user.click(screen.getByRole('button', { name: /use password/i }));
    expect(onSelect).toHaveBeenCalledWith(regenerated);
  });
});
