import { describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { usePwaUpdate, type RegisterSwFn } from '../usePwaUpdate';

describe('usePwaUpdate', () => {
  it('initializes with updateAvailable === false and calls registerFn on mount', () => {
    const cleanup = vi.fn();
    const registerFn = vi.fn<RegisterSwFn>(() => cleanup);

    const { result } = renderHook(() => usePwaUpdate(registerFn));

    expect(result.current.updateAvailable).toBe(false);
    expect(registerFn).toHaveBeenCalledTimes(1);
    expect(() => result.current.applyUpdate()).not.toThrow();
  });

  it('sets updateAvailable to true when onUpdateAvailable fires and triggers stored callback on applyUpdate', () => {
    const triggerUpdate = vi.fn();
    let notify: ((cb: () => void) => void) | undefined;
    const registerFn = vi.fn<RegisterSwFn>((options) => {
      notify = options?.onUpdateAvailable;
      return vi.fn();
    });

    const { result } = renderHook(() => usePwaUpdate(registerFn));

    act(() => {
      notify?.(triggerUpdate);
    });

    expect(result.current.updateAvailable).toBe(true);

    act(() => {
      result.current.applyUpdate();
    });

    expect(triggerUpdate).toHaveBeenCalledTimes(1);
  });

  it('sets updateAvailable to false when dismissUpdate is called', () => {
    let notify: ((cb: () => void) => void) | undefined;
    const registerFn = vi.fn<RegisterSwFn>((options) => {
      notify = options?.onUpdateAvailable;
      return vi.fn();
    });

    const { result } = renderHook(() => usePwaUpdate(registerFn));

    act(() => {
      notify?.(vi.fn());
    });
    expect(result.current.updateAvailable).toBe(true);

    act(() => {
      result.current.dismissUpdate();
    });
    expect(result.current.updateAvailable).toBe(false);
  });

  it('invokes cleanup returned by registerFn on unmount', () => {
    const cleanup = vi.fn();
    const registerFn = vi.fn<RegisterSwFn>(() => cleanup);

    const { unmount } = renderHook(() => usePwaUpdate(registerFn));
    expect(cleanup).not.toHaveBeenCalled();

    unmount();
    expect(cleanup).toHaveBeenCalledTimes(1);
  });
});
