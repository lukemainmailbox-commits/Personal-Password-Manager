import { getExtensionApi, type ExtensionApi } from '../src/extension/browserApi';
import { FOCUS_PING_MESSAGE_TYPE, type FocusPingResponse } from '../src/extension/tabBridge';

export async function openOrFocusVaultTab(api: ExtensionApi): Promise<void> {
  let response: Partial<FocusPingResponse> | undefined;
  try {
    const raw = await api.runtime.sendMessage({ type: FOCUS_PING_MESSAGE_TYPE });
    if (typeof raw === 'object' && raw !== null) {
      response = raw as Partial<FocusPingResponse>;
    }
  } catch {
    response = undefined;
  }

  if (typeof response?.tabId === 'number') {
    try {
      await api.tabs.update(response.tabId, { active: true });
    } catch {
      await api.tabs.create({ url: api.runtime.getURL('index.html') });
      return;
    }

    if (typeof response.windowId === 'number' && api.windows) {
      try {
        await api.windows.update(response.windowId, { focused: true });
      } catch {
        // Tab is already active; avoid opening a duplicate if window focus fails.
      }
    }
    return;
  }

  await api.tabs.create({ url: api.runtime.getURL('index.html') });
}

export function registerBackgroundLauncher(api: ExtensionApi | null): () => void {
  if (!api?.action?.onClicked) {
    return () => {};
  }

  const handleClicked = () => {
    void openOrFocusVaultTab(api);
  };

  api.action.onClicked.addListener(handleClicked);
  return () => {
    api.action?.onClicked.removeListener(handleClicked);
  };
}

// Register synchronously at module evaluation so MV3 service workers wake cleanly.
registerBackgroundLauncher(getExtensionApi());
