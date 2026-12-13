import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Landing } from '../Landing';

describe('Landing', () => {
  it('renders Create New Vault and Open Existing Vault buttons and offline privacy notice', () => {
    render(<Landing onCreate={vi.fn()} onOpen={vi.fn()} />);

    expect(screen.getByRole('button', { name: /create new vault/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /open existing vault/i })).toBeInTheDocument();
    expect(screen.getByText(/100% offline/i)).toBeInTheDocument();
    expect(screen.getByText(/never leave this device/i)).toBeInTheDocument();
  });

  it('invokes onCreate and onOpen callbacks on click', async () => {
    const user = userEvent.setup();
    const onCreate = vi.fn();
    const onOpen = vi.fn();
    render(<Landing onCreate={onCreate} onOpen={onOpen} />);

    await user.click(screen.getByRole('button', { name: /create new vault/i }));
    expect(onCreate).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: /open existing vault/i }));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });
});
