import { useCallback, useEffect, useRef } from 'react';

export const DEFAULT_CLIPBOARD_CLEAR_MS = 30_000;

export function useClipboard(clearAfterMs: number = DEFAULT_CLIPBOARD_CLEAR_MS) {
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cancelPendingClear = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const copy = useCallback(
    async (text: string, autoClear: boolean = true): Promise<void> => {
      cancelPendingClear();
      await navigator.clipboard.writeText(text);

      if (autoClear) {
        timerRef.current = setTimeout(() => {
          timerRef.current = null;
          void navigator.clipboard.writeText('').catch(() => {
            // Ignore clipboard clear errors when tab is unfocused
          });
        }, clearAfterMs);
      }
    },
    [cancelPendingClear, clearAfterMs],
  );

  useEffect(() => cancelPendingClear, [cancelPendingClear]);

  return { copy, cancelPendingClear };
}
