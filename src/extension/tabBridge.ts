import { getExtensionApi, type ExtensionApi, type ExtensionMessageListener } from './browserApi';

export const FOCUS_PING_MESSAGE_TYPE = 'SEEDVAULT_FOCUS_PING';

export interface FocusPingResponse {
  tabId: number | null;
  windowId: number | null;
}

function isFocusPingMessage(message: unknown): boolean {
  return (
    typeof message === 'object' &&
    message !== null &&
    (message as { type?: unknown }).type === FOCUS_PING_MESSAGE_TYPE
  );
}

export function registerExtensionTabBridge(
  api: ExtensionApi | null = getExtensionApi(),
): () => void {
  if (!api) {
    return () => {};
  }

  const listener: ExtensionMessageListener = (message, _sender, sendResponse) => {
    if (!isFocusPingMessage(message)) {
      return undefined;
    }

    api.tabs
      .getCurrent()
      .then((tab) => {
        const response: FocusPingResponse = {
          tabId: typeof tab?.id === 'number' ? tab.id : null,
          windowId: typeof tab?.windowId === 'number' ? tab.windowId : null,
        };
        sendResponse(response);
      })
      .catch(() => {
        const response: FocusPingResponse = { tabId: null, windowId: null };
        sendResponse(response);
      });

    // Return true synchronously so Chromium keeps the response channel open for async reply.
    return true;
  };

  api.runtime.onMessage.addListener(listener);
  return () => {
    api.runtime.onMessage.removeListener(listener);
  };
}
