import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useAutoLock } from '../useAutoLock';

describe('useAutoLock', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('fires onLock after configured inactivity duration (e.g. 5 minutes)', () => {
    const onLock = vi.fn();
    renderHook(() =>
      useAutoLock({ enabled: true, timeoutMs: 5 * 60 * 1000, onLock }),
    );

    act(() => {
      vi.advanceTimersByTime(5 * 60 * 1000 - 1);
    });
    expect(onLock).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(onLock).toHaveBeenCalledTimes(1);
  });

  it('resets the inactivity timer on mousemove, keydown, and click events', () => {
    const onLock = vi.fn();
    renderHook(() =>
      useAutoLock({ enabled: true, timeoutMs: 60_000, onLock }),
    );

    act(() => {
      vi.advanceTimersByTime(40_000);
      window.dispatchEvent(new Event('mousemove'));
      vi.advanceTimersByTime(40_000);
      window.dispatchEvent(new Event('keydown'));
      vi.advanceTimersByTime(40_000);
      window.dispatchEvent(new Event('click'));
      vi.advanceTimersByTime(59_999);
    });
    expect(onLock).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(onLock).toHaveBeenCalledTimes(1);
  });

  it('does not fire when disabled', () => {
    const onLock = vi.fn();
    renderHook(() =>
      useAutoLock({ enabled: false, timeoutMs: 10_000, onLock }),
    );

    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(onLock).not.toHaveBeenCalled();
  });
});
