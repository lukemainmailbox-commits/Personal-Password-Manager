import { describe, expect, it, vi } from 'vitest';
import type { ExtensionApi, ExtensionMessageListener } from '../browserApi';
import { FOCUS_PING_MESSAGE_TYPE, registerExtensionTabBridge } from '../tabBridge';

function createMockApi(
  getCurrentImpl: () => Promise<{ id?: number; windowId?: number } | undefined>,
) {
  const listeners = new Set<ExtensionMessageListener>();
  const api: ExtensionApi = {
    runtime: {
      getURL: (p) => `chrome-extension://test/${p}`,
      sendMessage: vi.fn(),
      onMessage: {
        addListener: vi.fn((listener) => {
          listeners.add(listener);
        }),
        removeListener: vi.fn((listener) => {
          listeners.delete(listener);
        }),
      },
    },
    tabs: {
      create: vi.fn(),
      getCurrent: vi.fn(getCurrentImpl),
      update: vi.fn(),
    },
  };
  return { api, listeners };
}

async function flushPromises(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

describe('registerExtensionTabBridge', () => {
  it('is a safe no-op when api is null', () => {
    const cleanup = registerExtensionTabBridge(null);
    expect(() => cleanup()).not.toThrow();
  });

  it('returns true synchronously and responds with { tabId, windowId } on focus ping', async () => {
    const { api, listeners } = createMockApi(async () => ({ id: 42, windowId: 7 }));
    const cleanup = registerExtensionTabBridge(api);
    const sendResponse = vi.fn();

    expect(listeners.size).toBe(1);
    const [listener] = [...listeners];
    const result = listener({ type: FOCUS_PING_MESSAGE_TYPE }, {}, sendResponse);

    expect(result).toBe(true);
    await flushPromises();
    expect(api.tabs.getCurrent).toHaveBeenCalledTimes(1);
    expect(sendResponse).toHaveBeenCalledWith({ tabId: 42, windowId: 7 });

    cleanup();
    expect(api.runtime.onMessage.removeListener).toHaveBeenCalledWith(listener);
    expect(listeners.size).toBe(0);
  });

  it('ignores unrelated messages without calling tabs.getCurrent or sendResponse', () => {
    const { api, listeners } = createMockApi(async () => ({ id: 42, windowId: 7 }));
    registerExtensionTabBridge(api);
    const [listener] = [...listeners];
    const sendResponse = vi.fn();

    expect(listener(null, {}, sendResponse)).toBeUndefined();
    expect(listener('ping', {}, sendResponse)).toBeUndefined();
    expect(listener({}, {}, sendResponse)).toBeUndefined();
    expect(listener({ type: 'OTHER' }, {}, sendResponse)).toBeUndefined();

    expect(api.tabs.getCurrent).not.toHaveBeenCalled();
    expect(sendResponse).not.toHaveBeenCalled();
  });

  it('responds with null IDs when tabs.getCurrent returns undefined or rejects', async () => {
    const undefinedCase = createMockApi(async () => undefined);
    registerExtensionTabBridge(undefinedCase.api);
    const [listenerA] = [...undefinedCase.listeners];
    const sendResponseA = vi.fn();

    expect(listenerA({ type: FOCUS_PING_MESSAGE_TYPE }, {}, sendResponseA)).toBe(true);
    await flushPromises();
    expect(sendResponseA).toHaveBeenCalledWith({ tabId: null, windowId: null });

    const rejectCase = createMockApi(async () => {
      throw new Error('tab lookup failed');
    });
    registerExtensionTabBridge(rejectCase.api);
    const [listenerB] = [...rejectCase.listeners];
    const sendResponseB = vi.fn();

    expect(listenerB({ type: FOCUS_PING_MESSAGE_TYPE }, {}, sendResponseB)).toBe(true);
    await flushPromises();
    expect(sendResponseB).toHaveBeenCalledWith({ tabId: null, windowId: null });
  });
});
