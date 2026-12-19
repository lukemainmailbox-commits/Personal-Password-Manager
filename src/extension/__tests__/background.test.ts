import { describe, expect, it, vi } from 'vitest';
import type { ExtensionApi } from '../browserApi';
import { FOCUS_PING_MESSAGE_TYPE } from '../tabBridge';
import {
  openOrFocusVaultTab,
  registerBackgroundLauncher,
} from '../../../extension/background';

function createBackgroundMockApi(options: { withWindows?: boolean; withAction?: boolean } = {}) {
  const { withWindows = true, withAction = true } = options;
  const clickListeners = new Set<() => void>();

  const api: ExtensionApi = {
    runtime: {
      getURL: vi.fn((p: string) => `chrome-extension://seedvault/${p}`),
      sendMessage: vi.fn(),
      onMessage: { addListener: vi.fn(), removeListener: vi.fn() },
    },
    tabs: {
      create: vi.fn().mockResolvedValue({ id: 100 }),
      getCurrent: vi.fn(),
      update: vi.fn().mockResolvedValue({ id: 42, windowId: 7 }),
    },
  };

  if (withWindows) {
    api.windows = {
      update: vi.fn().mockResolvedValue(undefined),
    };
  }

  if (withAction) {
    api.action = {
      onClicked: {
        addListener: vi.fn((listener: () => void) => {
          clickListeners.add(listener);
        }),
        removeListener: vi.fn((listener: () => void) => {
          clickListeners.delete(listener);
        }),
      },
    };
  }

  return { api, clickListeners };
}

describe('extension background launcher', () => {
  it('focuses existing tab and window when ping succeeds', async () => {
    const { api } = createBackgroundMockApi();
    vi.mocked(api.runtime.sendMessage).mockResolvedValue({ tabId: 42, windowId: 7 });

    await openOrFocusVaultTab(api);

    expect(api.runtime.sendMessage).toHaveBeenCalledWith({ type: FOCUS_PING_MESSAGE_TYPE });
    expect(api.tabs.update).toHaveBeenCalledWith(42, { active: true });
    expect(api.windows!.update).toHaveBeenCalledWith(7, { focused: true });
    expect(api.tabs.create).not.toHaveBeenCalled();
  });

  it('focuses existing tab without throwing when windows API is absent (iOS Safari)', async () => {
    const { api } = createBackgroundMockApi({ withWindows: false });
    vi.mocked(api.runtime.sendMessage).mockResolvedValue({ tabId: 42, windowId: undefined });

    await expect(openOrFocusVaultTab(api)).resolves.toBeUndefined();
    expect(api.tabs.update).toHaveBeenCalledWith(42, { active: true });
    expect(api.tabs.create).not.toHaveBeenCalled();
  });

  it('focuses existing tab without calling windows.update when windowId is missing', async () => {
    const { api } = createBackgroundMockApi({ withWindows: true });
    vi.mocked(api.runtime.sendMessage).mockResolvedValue({ tabId: 42, windowId: null });

    await openOrFocusVaultTab(api);

    expect(api.tabs.update).toHaveBeenCalledWith(42, { active: true });
    expect(api.windows!.update).not.toHaveBeenCalled();
    expect(api.tabs.create).not.toHaveBeenCalled();
  });

  it('does not open a duplicate tab if windows.update rejects after tabs.update succeeds', async () => {
    const { api } = createBackgroundMockApi({ withWindows: true });
    vi.mocked(api.runtime.sendMessage).mockResolvedValue({ tabId: 42, windowId: 7 });
    vi.mocked(api.windows!.update).mockRejectedValue(new Error('Window focus unsupported'));

    await expect(openOrFocusVaultTab(api)).resolves.toBeUndefined();
    expect(api.tabs.update).toHaveBeenCalledWith(42, { active: true });
    expect(api.tabs.create).not.toHaveBeenCalled();
  });

  it('opens a new tab when ping rejects (no open SeedVault tab)', async () => {
    const { api } = createBackgroundMockApi();
    vi.mocked(api.runtime.sendMessage).mockRejectedValue(
      new Error('Receiving end does not exist.'),
    );

    await openOrFocusVaultTab(api);

    expect(api.tabs.update).not.toHaveBeenCalled();
    expect(api.tabs.create).toHaveBeenCalledWith({
      url: 'chrome-extension://seedvault/index.html',
    });
  });

  it('opens a new tab when ping resolves with undefined or missing tabId', async () => {
    const { api } = createBackgroundMockApi();
    vi.mocked(api.runtime.sendMessage).mockResolvedValueOnce(undefined);
    await openOrFocusVaultTab(api);

    vi.mocked(api.runtime.sendMessage).mockResolvedValueOnce({ tabId: null, windowId: null });
    await openOrFocusVaultTab(api);

    expect(api.tabs.update).not.toHaveBeenCalled();
    expect(api.tabs.create).toHaveBeenCalledTimes(2);
    expect(api.tabs.create).toHaveBeenCalledWith({
      url: 'chrome-extension://seedvault/index.html',
    });
  });

  it('falls back to opening a new tab if tabs.update rejects (stale tab closed mid-flight)', async () => {
    const { api } = createBackgroundMockApi();
    vi.mocked(api.runtime.sendMessage).mockResolvedValue({ tabId: 42, windowId: 7 });
    vi.mocked(api.tabs.update).mockRejectedValue(new Error('No tab with id: 42'));

    await openOrFocusVaultTab(api);

    expect(api.tabs.update).toHaveBeenCalledWith(42, { active: true });
    expect(api.tabs.create).toHaveBeenCalledWith({
      url: 'chrome-extension://seedvault/index.html',
    });
  });

  it('registers action.onClicked synchronously and invokes openOrFocusVaultTab on click', async () => {
    const { api, clickListeners } = createBackgroundMockApi();
    vi.mocked(api.runtime.sendMessage).mockRejectedValue(new Error('no listener'));

    const cleanup = registerBackgroundLauncher(api);
    expect(clickListeners.size).toBe(1);

    const [onClick] = [...clickListeners];
    onClick();
    await Promise.resolve();
    await Promise.resolve();

    expect(api.runtime.sendMessage).toHaveBeenCalledWith({ type: FOCUS_PING_MESSAGE_TYPE });
    expect(api.tabs.create).toHaveBeenCalledWith({
      url: 'chrome-extension://seedvault/index.html',
    });

    cleanup();
    expect(clickListeners.size).toBe(0);
  });

  it('is a safe no-op when api is null or action API is missing', () => {
    expect(() => registerBackgroundLauncher(null)()).not.toThrow();
    const { api } = createBackgroundMockApi({ withAction: false });
    expect(() => registerBackgroundLauncher(api)()).not.toThrow();
  });
});
