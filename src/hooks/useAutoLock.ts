import { useEffect, useRef } from 'react';

export const DEFAULT_AUTO_LOCK_MS = 5 * 60 * 1000;

export interface UseAutoLockOptions {
  enabled: boolean;
  timeoutMs?: number;
  onLock: () => void;
}

const ACTIVITY_EVENTS: Array<keyof WindowEventMap> = [
  'mousemove',
  'keydown',
  'click',
  'touchstart',
];

export function useAutoLock({
  enabled,
  timeoutMs = DEFAULT_AUTO_LOCK_MS,
  onLock,
}: UseAutoLockOptions): void {
  const onLockRef = useRef(onLock);
  onLockRef.current = onLock;

  useEffect(() => {
    if (!enabled) return;

    let timerId: ReturnType<typeof setTimeout> | null = null;

    const resetTimer = () => {
      if (timerId !== null) {
        clearTimeout(timerId);
      }
      timerId = setTimeout(() => {
        onLockRef.current();
      }, timeoutMs);
    };

    resetTimer();

    for (const eventName of ACTIVITY_EVENTS) {
      window.addEventListener(eventName, resetTimer, { passive: true });
    }

    return () => {
      if (timerId !== null) {
        clearTimeout(timerId);
      }
      for (const eventName of ACTIVITY_EVENTS) {
        window.removeEventListener(eventName, resetTimer);
      }
    };
  }, [enabled, timeoutMs]);
}
