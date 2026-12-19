export interface ServiceWorkerLike {
  state: string;
  postMessage: (message: unknown) => void;
  addEventListener: (type: 'statechange', listener: () => void) => void;
  removeEventListener: (type: 'statechange', listener: () => void) => void;
}

export interface ServiceWorkerRegistrationLike {
  installing: ServiceWorkerLike | null;
  waiting: ServiceWorkerLike | null;
  addEventListener: (type: 'updatefound', listener: () => void) => void;
  removeEventListener: (type: 'updatefound', listener: () => void) => void;
}

export interface ServiceWorkerContainerLike {
  controller: unknown;
  register: (
    scriptURL: string,
    options?: { scope?: string },
  ) => Promise<ServiceWorkerRegistrationLike>;
  addEventListener: (type: 'controllerchange', listener: () => void) => void;
  removeEventListener: (type: 'controllerchange', listener: () => void) => void;
}

export interface RegisterSwOptions {
  isProd?: boolean;
  protocol?: string;
  serviceWorker?: ServiceWorkerContainerLike;
  reload?: () => void;
  onUpdateAvailable?: (applyUpdate: () => void) => void;
}

function getDefaultServiceWorker(): ServiceWorkerContainerLike | undefined {
  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    return navigator.serviceWorker as unknown as ServiceWorkerContainerLike;
  }
  return undefined;
}

function isHttpProtocol(protocol: string | undefined): boolean {
  return protocol === 'http:' || protocol === 'https:';
}

export function registerServiceWorker(options: RegisterSwOptions = {}): () => void {
  const isProd = options.isProd ?? import.meta.env.PROD;
  const protocol =
    'protocol' in options
      ? options.protocol
      : typeof window !== 'undefined'
        ? window.location.protocol
        : undefined;
  const serviceWorker =
    'serviceWorker' in options ? options.serviceWorker : getDefaultServiceWorker();
  const reload = options.reload ?? (() => window.location.reload());
  const onUpdateAvailable = options.onUpdateAvailable;

  if (!isProd || !isHttpProtocol(protocol) || !serviceWorker) {
    return () => {};
  }

  let disposed = false;
  let updateTriggered = false;
  let reloading = false;
  let registration: ServiceWorkerRegistrationLike | null = null;
  let trackedInstalling: ServiceWorkerLike | null = null;
  let installingStateListener: (() => void) | null = null;

  const detachInstallingListener = () => {
    if (trackedInstalling && installingStateListener) {
      trackedInstalling.removeEventListener('statechange', installingStateListener);
    }
    trackedInstalling = null;
    installingStateListener = null;
  };

  const handleControllerChange = () => {
    if (!updateTriggered || reloading) {
      return;
    }
    reloading = true;
    reload();
  };

  serviceWorker.addEventListener('controllerchange', handleControllerChange);

  const applyUpdate = (worker: ServiceWorkerLike) => {
    if (updateTriggered) {
      return;
    }
    updateTriggered = true;
    worker.postMessage({ type: 'SKIP_WAITING' });
  };

  const notifyWaiting = (worker: ServiceWorkerLike) => {
    if (disposed) {
      return;
    }
    onUpdateAvailable?.(() => applyUpdate(worker));
  };

  const handleUpdateFound = () => {
    detachInstallingListener();
    const installing = registration?.installing;
    if (!installing) {
      return;
    }

    const onStateChange = () => {
      if (installing.state === 'installed' && serviceWorker.controller) {
        notifyWaiting(installing);
      }
    };

    trackedInstalling = installing;
    installingStateListener = onStateChange;
    installing.addEventListener('statechange', onStateChange);
  };

  serviceWorker
    .register('./sw.js', { scope: './' })
    .then((reg) => {
      if (disposed) {
        return;
      }
      registration = reg;
      if (reg.waiting) {
        notifyWaiting(reg.waiting);
      }
      reg.addEventListener('updatefound', handleUpdateFound);
    })
    .catch(() => {
      // Ignore registration failures (e.g., private browsing or restricted storage)
    });

  return () => {
    disposed = true;
    detachInstallingListener();
    if (registration) {
      registration.removeEventListener('updatefound', handleUpdateFound);
    }
    serviceWorker.removeEventListener('controllerchange', handleControllerChange);
  };
}
