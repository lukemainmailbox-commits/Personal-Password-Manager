import { describe, expect, it, vi } from 'vitest';
import { getExtensionApi } from '../browserApi';

describe('getExtensionApi', () => {
  it('returns null when neither browser.runtime.id nor chrome.runtime.id is present', () => {
    expect(getExtensionApi({})).toBeNull();
    expect(getExtensionApi({ browser: {}, chrome: {} })).toBeNull();
    expect(getExtensionApi({ browser: { runtime: {} }, chrome: { runtime: {} } })).toBeNull();
  });

  it('prefers globalObj.browser over globalObj.chrome when both are defined', () => {
    const browserGetURL = vi.fn((path: string) => `moz-extension://id/${path}`);
    const chromeGetURL = vi.fn((path: string) => `chrome-extension://id/${path}`);

    const api = getExtensionApi({
      browser: {
        runtime: {
          id: 'browser-ext',
          getURL: browserGetURL,
          sendMessage: vi.fn().mockResolvedValue(undefined),
          onMessage: { addListener: vi.fn(), removeListener: vi.fn() },
        },
        tabs: {
          create: vi.fn().mockResolvedValue({ id: 1 }),
          getCurrent: vi.fn().mockResolvedValue({ id: 1 }),
          update: vi.fn().mockResolvedValue({ id: 1 }),
        },
      },
      chrome: {
        runtime: {
          id: 'chrome-ext',
          getURL: chromeGetURL,
          sendMessage: vi.fn(),
          onMessage: { addListener: vi.fn(), removeListener: vi.fn() },
        },
        tabs: {
          create: vi.fn(),
          getCurrent: vi.fn(),
          update: vi.fn(),
        },
      },
    });

    expect(api).not.toBeNull();
    expect(api!.runtime.getURL('index.html')).toBe('moz-extension://id/index.html');
    expect(browserGetURL).toHaveBeenCalledWith('index.html');
    expect(chromeGetURL).not.toHaveBeenCalled();
  });

  it('normalizes promise-returning browser.* calls and omits windows when absent (iOS Safari)', async () => {
    const rawBrowser = {
      runtime: {
        id: 'safari-ext',
        getURL: vi.fn((path: string) => `safari-web-extension://id/${path}`),
        sendMessage: vi.fn().mockResolvedValue({ tabId: 10, windowId: undefined }),
        onMessage: { addListener: vi.fn(), removeListener: vi.fn() },
      },
      tabs: {
        create: vi.fn().mockResolvedValue({ id: 11 }),
        getCurrent: vi.fn().mockResolvedValue({ id: 10 }),
        update: vi.fn().mockResolvedValue({ id: 10 }),
      },
      action: {
        onClicked: { addListener: vi.fn(), removeListener: vi.fn() },
      },
    };

    const api = getExtensionApi({ browser: rawBrowser });
    expect(api).not.toBeNull();
    expect(api!.windows).toBeUndefined();
    expect(api!.action).toBeDefined();

    expect(await api!.runtime.sendMessage({ type: 'PING' })).toEqual({
      tabId: 10,
      windowId: undefined,
    });
    expect(await api!.tabs.create({ url: 'index.html' })).toEqual({ id: 11 });
    expect(await api!.tabs.getCurrent()).toEqual({ id: 10 });
    expect(await api!.tabs.update(10, { active: true })).toEqual({ id: 10 });
  });

  it('normalizes callback-style chrome.* calls and rejects on runtime.lastError', async () => {
    const rawRuntime: {
      id: string;
      lastError?: { message?: string };
      getURL: (path: string) => string;
      sendMessage: (msg: unknown, cb: (res: unknown) => void) => void;
      onMessage: { addListener: () => void; removeListener: () => void };
    } = {
      id: 'chrome-ext',
      getURL: (path) => `chrome-extension://id/${path}`,
      sendMessage: (msg, cb) => {
        if (msg && typeof msg === 'object' && 'fail' in msg) {
          rawRuntime.lastError = { message: 'Receiving end does not exist.' };
          cb(undefined);
          rawRuntime.lastError = undefined;
          return;
        }
        cb({ tabId: 42, windowId: 7 });
      },
      onMessage: { addListener: vi.fn(), removeListener: vi.fn() },
    };

    const rawChrome = {
      runtime: rawRuntime,
      tabs: {
        create: (_props: { url: string }, cb: (tab: { id: number; windowId: number }) => void) => {
          cb({ id: 99, windowId: 7 });
        },
        getCurrent: (cb: (tab: { id: number; windowId: number }) => void) => {
          cb({ id: 42, windowId: 7 });
        },
        update: (
          tabId: number,
          _props: { active?: boolean },
          cb: (tab: { id: number; windowId: number }) => void,
        ) => {
          cb({ id: tabId, windowId: 7 });
        },
      },
      windows: {
        update: (windowId: number, _props: { focused?: boolean }, cb: () => void) => {
          if (windowId < 0) {
            rawRuntime.lastError = { message: 'No window with id' };
            cb();
            rawRuntime.lastError = undefined;
            return;
          }
          cb();
        },
      },
    };

    const api = getExtensionApi({ chrome: rawChrome });
    expect(api).not.toBeNull();
    expect(api!.windows).toBeDefined();

    expect(await api!.runtime.sendMessage({ type: 'PING' })).toEqual({ tabId: 42, windowId: 7 });
    await expect(api!.runtime.sendMessage({ fail: true })).rejects.toThrow(
      'Receiving end does not exist.',
    );

    expect(await api!.tabs.create({ url: 'chrome-extension://id/index.html' })).toEqual({
      id: 99,
      windowId: 7,
    });
    expect(await api!.tabs.getCurrent()).toEqual({ id: 42, windowId: 7 });
    expect(await api!.tabs.update(42, { active: true })).toEqual({ id: 42, windowId: 7 });

    await expect(api!.windows!.update(7, { focused: true })).resolves.toBeUndefined();
    await expect(api!.windows!.update(-1, { focused: true })).rejects.toThrow(
      'No window with id',
    );
  });
});
