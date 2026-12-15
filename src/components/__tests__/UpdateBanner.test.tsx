import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { UpdateBanner } from '../UpdateBanner';

describe('UpdateBanner', () => {
  it('uses status live-region semantics and enables Reload to update when canReloadNow is true', async () => {
    const user = userEvent.setup();
    const onReload = vi.fn();
    const onDismiss = vi.fn();

    render(
      <UpdateBanner
        canReloadNow
        onReload={onReload}
        onDismiss={onDismiss}
      />,
    );

    const status = screen.getByRole('status');
    expect(status).toHaveAttribute('aria-live', 'polite');
    expect(status).toHaveTextContent(/new version of seedvault is ready/i);

    const reloadBtn = screen.getByRole('button', { name: /reload to update/i });
    expect(reloadBtn).toBeEnabled();

    await user.click(reloadBtn);
    expect(onReload).toHaveBeenCalledTimes(1);
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it('instructs to save and lock and disables immediate reload when canReloadNow is false', async () => {
    const user = userEvent.setup();
    const onReload = vi.fn();
    const onDismiss = vi.fn();

    render(
      <UpdateBanner
        canReloadNow={false}
        onReload={onReload}
        onDismiss={onDismiss}
      />,
    );

    const status = screen.getByRole('status');
    expect(status).toHaveTextContent(/save and lock/i);

    const reloadBtn = screen.getByRole('button', { name: /reload to update/i });
    expect(reloadBtn).toBeDisabled();

    await user.click(reloadBtn);
    expect(onReload).not.toHaveBeenCalled();
  });

  it('calls onDismiss when Dismiss is clicked', async () => {
    const user = userEvent.setup();
    const onDismiss = vi.fn();

    render(
      <UpdateBanner
        canReloadNow={false}
        onReload={vi.fn()}
        onDismiss={onDismiss}
      />,
    );

    await user.click(screen.getByRole('button', { name: /dismiss/i }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});
