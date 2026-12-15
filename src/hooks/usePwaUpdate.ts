import { useCallback, useEffect, useRef, useState } from 'react';
import { registerServiceWorker, type RegisterSwOptions } from '../pwa/registerSw';

export type RegisterSwFn = (options?: RegisterSwOptions) => () => void;

export interface UsePwaUpdateResult {
  updateAvailable: boolean;
  applyUpdate: () => void;
  dismissUpdate: () => void;
}

export function usePwaUpdate(
  registerFn: RegisterSwFn = registerServiceWorker,
): UsePwaUpdateResult {
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const applyUpdateRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const cleanup = registerFn({
      onUpdateAvailable: (triggerUpdate) => {
        applyUpdateRef.current = triggerUpdate;
        setUpdateAvailable(true);
      },
    });
    return () => {
      applyUpdateRef.current = null;
      cleanup();
    };
  }, [registerFn]);

  const applyUpdate = useCallback(() => {
    applyUpdateRef.current?.();
  }, []);

  const dismissUpdate = useCallback(() => {
    setUpdateAvailable(false);
  }, []);

  return {
    updateAvailable,
    applyUpdate,
    dismissUpdate,
  };
}
