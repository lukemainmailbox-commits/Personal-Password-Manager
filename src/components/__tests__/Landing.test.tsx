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
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('enables buttons and hides alert when isCryptoSupported is true', () => {
    render(<Landing onCreate={vi.fn()} onOpen={vi.fn()} isCryptoSupported />);

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /create new vault/i })).toBeEnabled();
    expect(screen.getByRole('button', { name: /open existing vault/i })).toBeEnabled();
  });

  it('displays HTTPS requirement alert and disables actions when Web Crypto is unavailable', async () => {
    const user = userEvent.setup();
    const onCreate = vi.fn();
    const onOpen = vi.fn();
    render(<Landing onCreate={onCreate} onOpen={onOpen} isCryptoSupported={false} />);

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(/https/i);
    expect(alert).toHaveTextContent(/localhost/i);

    const createButton = screen.getByRole('button', { name: /create new vault/i });
    const openButton = screen.getByRole('button', { name: /open existing vault/i });
    expect(createButton).toBeDisabled();
    expect(openButton).toBeDisabled();

    await user.click(createButton);
    await user.click(openButton);
    expect(onCreate).not.toHaveBeenCalled();
    expect(onOpen).not.toHaveBeenCalled();
  });

  it.each([
    ['ready', /offline ready/i],
    ['installing', /preparing offline mode/i],
    ['dev', /dev mode — use npm run pwa for offline install/i],
    ['error', /offline mode unavailable/i],
  ] as const)(
    'renders subtle role="status" indicator for offlineStatus="%s" without rendering an alert',
    (status, pattern) => {
      render(<Landing onCreate={vi.fn()} onOpen={vi.fn()} offlineStatus={status} />);

      const indicator = screen.getByRole('status');
      expect(indicator).toHaveTextContent(pattern);
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    },
  );

  it('omits the offline status indicator when offlineStatus is unsupported or omitted', () => {
    const { rerender } = render(<Landing onCreate={vi.fn()} onOpen={vi.fn()} />);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();

    rerender(<Landing onCreate={vi.fn()} onOpen={vi.fn()} offlineStatus="unsupported" />);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });
});
