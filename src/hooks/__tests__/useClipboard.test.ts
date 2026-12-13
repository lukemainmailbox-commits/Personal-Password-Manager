import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useClipboard } from '../useClipboard';

describe('useClipboard', () => {
  let writeText: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.useFakeTimers();
    writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('writes secret to clipboard and clears it after 30 seconds', async () => {
    const { result } = renderHook(() => useClipboard(30_000));

    await act(async () => {
      await result.current.copy('my-secret-password', true);
    });
    expect(writeText).toHaveBeenCalledWith('my-secret-password');

    act(() => {
      vi.advanceTimersByTime(29_999);
    });
    expect(writeText).toHaveBeenCalledTimes(1);

    await act(async () => {
      vi.advanceTimersByTime(1);
    });
    expect(writeText).toHaveBeenCalledTimes(2);
    expect(writeText).toHaveBeenLastCalledWith('');
  });

  it('cancels pending clear timer on subsequent copy or unmount', async () => {
    const { result, unmount } = renderHook(() => useClipboard(30_000));

    await act(async () => {
      await result.current.copy('secret-1', true);
    });

    act(() => {
      vi.advanceTimersByTime(20_000);
    });

    // Second copy resets the 30s timer
    await act(async () => {
      await result.current.copy('secret-2', true);
    });

    act(() => {
      vi.advanceTimersByTime(15_000);
    });
    // Still not cleared because only 15s elapsed since secret-2
    expect(writeText).toHaveBeenCalledTimes(2);

    // Unmounting cancels the pending clear timer
    unmount();
    act(() => {
      vi.advanceTimersByTime(30_000);
    });
    expect(writeText).toHaveBeenCalledTimes(2);
  });
});
