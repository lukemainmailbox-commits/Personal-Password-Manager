import { describe, expect, it, vi } from 'vitest';
import {
  registerServiceWorker,
  type ServiceWorkerContainerLike,
  type ServiceWorkerLike,
  type ServiceWorkerRegistrationLike,
} from '../registerSw';

class FakeServiceWorker implements ServiceWorkerLike {
  state: string;
  postMessage = vi.fn();
  private listeners = new Set<() => void>();

  constructor(initialState = 'installing') {
    this.state = initialState;
  }

  addEventListener(_type: 'statechange', listener: () => void): void {
    this.listeners.add(listener);
  }

  removeEventListener(_type: 'statechange', listener: () => void): void {
    this.listeners.delete(listener);
  }

  listenerCount(): number {
    return this.listeners.size;
  }

  setState(nextState: string): void {
    this.state = nextState;
    for (const listener of [...this.listeners]) {
      listener();
    }
  }
}

class FakeRegistration implements ServiceWorkerRegistrationLike {
  installing: FakeServiceWorker | null = null;
  waiting: FakeServiceWorker | null = null;
  private listeners = new Set<() => void>();

  addEventListener(_type: 'updatefound', listener: () => void): void {
    this.listeners.add(listener);
  }

  removeEventListener(_type: 'updatefound', listener: () => void): void {
    this.listeners.delete(listener);
  }

  listenerCount(): number {
    return this.listeners.size;
  }

  triggerUpdateFound(installingWorker: FakeServiceWorker): void {
    this.installing = installingWorker;
    for (const listener of [...this.listeners]) {
      listener();
    }
  }
}

class FakeServiceWorkerContainer implements ServiceWorkerContainerLike {
  controller: unknown = {};
  private listeners = new Set<() => void>();
  register: ServiceWorkerContainerLike['register'];

  constructor(registrationPromise: Promise<ServiceWorkerRegistrationLike>) {
    this.register = vi.fn(() => registrationPromise);
  }

  addEventListener(_type: 'controllerchange', listener: () => void): void {
    this.listeners.add(listener);
  }

  removeEventListener(_type: 'controllerchange', listener: () => void): void {
    this.listeners.delete(listener);
  }

  listenerCount(): number {
    return this.listeners.size;
  }

  triggerControllerChange(): void {
    for (const listener of [...this.listeners]) {
      listener();
    }
  }
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

describe('registerServiceWorker', () => {
  it('registers ./sw.js with scope ./ in production', async () => {
    const registration = new FakeRegistration();
    const container = new FakeServiceWorkerContainer(Promise.resolve(registration));

    registerServiceWorker({
      isProd: true,
      serviceWorker: container,
      reload: vi.fn(),
    });
    await flushMicrotasks();

    expect(container.register).toHaveBeenCalledTimes(1);
    expect(container.register).toHaveBeenCalledWith('./sw.js', { scope: './' });
  });

  it('notifies immediately when an already-waiting worker exists', async () => {
    const waitingWorker = new FakeServiceWorker('installed');
    const registration = new FakeRegistration();
    registration.waiting = waitingWorker;
    const container = new FakeServiceWorkerContainer(Promise.resolve(registration));
    const onUpdateAvailable = vi.fn();

    registerServiceWorker({
      isProd: true,
      serviceWorker: container,
      reload: vi.fn(),
      onUpdateAvailable,
    });
    await flushMicrotasks();

    expect(onUpdateAvailable).toHaveBeenCalledTimes(1);
    expect(typeof onUpdateAvailable.mock.calls[0][0]).toBe('function');
  });

  it('notifies when a newly found worker reaches installed state while controlled', async () => {
    const registration = new FakeRegistration();
    const container = new FakeServiceWorkerContainer(Promise.resolve(registration));
    container.controller = { state: 'activated' };
    const onUpdateAvailable = vi.fn();

    registerServiceWorker({
      isProd: true,
      serviceWorker: container,
      reload: vi.fn(),
      onUpdateAvailable,
    });
    await flushMicrotasks();

    const installing = new FakeServiceWorker('installing');
    registration.triggerUpdateFound(installing);
    expect(onUpdateAvailable).not.toHaveBeenCalled();

    installing.setState('installed');
    expect(onUpdateAvailable).toHaveBeenCalledTimes(1);
  });

  it('does not notify on first-time install when controller is null', async () => {
    const registration = new FakeRegistration();
    const container = new FakeServiceWorkerContainer(Promise.resolve(registration));
    container.controller = null;
    const onUpdateAvailable = vi.fn();

    registerServiceWorker({
      isProd: true,
      serviceWorker: container,
      reload: vi.fn(),
      onUpdateAvailable,
    });
    await flushMicrotasks();

    const installing = new FakeServiceWorker('installing');
    registration.triggerUpdateFound(installing);
    installing.setState('installed');

    expect(onUpdateAvailable).not.toHaveBeenCalled();
  });

  it('posts SKIP_WAITING on applyUpdate and reloads once on controllerchange', async () => {
    const waitingWorker = new FakeServiceWorker('installed');
    const registration = new FakeRegistration();
    registration.waiting = waitingWorker;
    const container = new FakeServiceWorkerContainer(Promise.resolve(registration));
    const reload = vi.fn();
    let capturedApply: (() => void) | undefined;

    registerServiceWorker({
      isProd: true,
      serviceWorker: container,
      reload,
      onUpdateAvailable: (apply) => {
        capturedApply = apply;
      },
    });
    await flushMicrotasks();

    expect(capturedApply).toBeDefined();
    // Unrequested controllerchange before user triggers update should not reload
    container.triggerControllerChange();
    expect(reload).not.toHaveBeenCalled();

    capturedApply!();
    expect(waitingWorker.postMessage).toHaveBeenCalledTimes(1);
    expect(waitingWorker.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });

    container.triggerControllerChange();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('guards against rapid double applyUpdate calls and duplicate controllerchange events', async () => {
    const waitingWorker = new FakeServiceWorker('installed');
    const registration = new FakeRegistration();
    registration.waiting = waitingWorker;
    const container = new FakeServiceWorkerContainer(Promise.resolve(registration));
    const reload = vi.fn();
    let capturedApply: (() => void) | undefined;

    registerServiceWorker({
      isProd: true,
      serviceWorker: container,
      reload,
      onUpdateAvailable: (apply) => {
        capturedApply = apply;
      },
    });
    await flushMicrotasks();

    capturedApply!();
    capturedApply!();
    capturedApply!();
    expect(waitingWorker.postMessage).toHaveBeenCalledTimes(1);

    container.triggerControllerChange();
    container.triggerControllerChange();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('is a no-op when isProd is false', () => {
    const registration = new FakeRegistration();
    const container = new FakeServiceWorkerContainer(Promise.resolve(registration));

    const cleanup = registerServiceWorker({
      isProd: false,
      serviceWorker: container,
      reload: vi.fn(),
    });

    expect(container.register).not.toHaveBeenCalled();
    expect(container.listenerCount()).toBe(0);
    expect(() => cleanup()).not.toThrow();
  });

  it('is a no-op when serviceWorker is undefined', () => {
    const cleanup = registerServiceWorker({
      isProd: true,
      serviceWorker: undefined,
      reload: vi.fn(),
    });

    expect(() => cleanup()).not.toThrow();
  });

  it.each([
    'chrome-extension:',
    'moz-extension:',
    'safari-web-extension:',
    'file:',
  ])('is a no-op on non-HTTP protocol %s', (protocol) => {
    const registration = new FakeRegistration();
    const container = new FakeServiceWorkerContainer(Promise.resolve(registration));

    const cleanup = registerServiceWorker({
      isProd: true,
      protocol,
      serviceWorker: container,
      reload: vi.fn(),
    });

    expect(container.register).not.toHaveBeenCalled();
    expect(container.listenerCount()).toBe(0);
    expect(() => cleanup()).not.toThrow();
  });

  it.each(['http:', 'https:'])('registers ./sw.js normally on %s protocol', async (protocol) => {
    const registration = new FakeRegistration();
    const container = new FakeServiceWorkerContainer(Promise.resolve(registration));

    registerServiceWorker({
      isProd: true,
      protocol,
      serviceWorker: container,
      reload: vi.fn(),
    });
    await flushMicrotasks();

    expect(container.register).toHaveBeenCalledTimes(1);
    expect(container.register).toHaveBeenCalledWith('./sw.js', { scope: './' });
  });

  it('catches and ignores rejected serviceWorker.register() without throwing', async () => {
    const container = new FakeServiceWorkerContainer(
      Promise.reject(new DOMException('Storage disabled', 'SecurityError')),
    );
    const onUpdateAvailable = vi.fn();

    registerServiceWorker({
      isProd: true,
      serviceWorker: container,
      reload: vi.fn(),
      onUpdateAvailable,
    });
    await flushMicrotasks();

    expect(onUpdateAvailable).not.toHaveBeenCalled();
  });

  it('detaches updatefound, statechange, and controllerchange listeners on cleanup', async () => {
    const registration = new FakeRegistration();
    const container = new FakeServiceWorkerContainer(Promise.resolve(registration));

    const cleanup = registerServiceWorker({
      isProd: true,
      serviceWorker: container,
      reload: vi.fn(),
    });
    await flushMicrotasks();

    const installing = new FakeServiceWorker('installing');
    registration.triggerUpdateFound(installing);

    expect(container.listenerCount()).toBe(1);
    expect(registration.listenerCount()).toBe(1);
    expect(installing.listenerCount()).toBe(1);

    cleanup();

    expect(container.listenerCount()).toBe(0);
    expect(registration.listenerCount()).toBe(0);
    expect(installing.listenerCount()).toBe(0);
  });
});
