export interface ExtensionTab {
  id?: number;
  windowId?: number;
}

export type ExtensionMessageListener = (
  message: unknown,
  sender: unknown,
  sendResponse: (response?: unknown) => void,
) => boolean | void;

export interface ExtensionApi {
  runtime: {
    getURL: (path: string) => string;
    sendMessage: (message: unknown) => Promise<unknown>;
    onMessage: {
      addListener: (listener: ExtensionMessageListener) => void;
      removeListener: (listener: ExtensionMessageListener) => void;
    };
  };
  tabs: {
    create: (createProperties: { url: string }) => Promise<ExtensionTab>;
    getCurrent: () => Promise<ExtensionTab | undefined>;
    update: (
      tabId: number,
      updateProperties: { active?: boolean },
    ) => Promise<ExtensionTab | undefined>;
  };
  windows?: {
    update: (windowId: number, updateInfo: { focused?: boolean }) => Promise<void>;
  };
  action?: {
    onClicked: {
      addListener: (listener: () => void) => void;
      removeListener: (listener: () => void) => void;
    };
  };
}

interface RawEvent<T extends (...args: never[]) => unknown> {
  addListener: (listener: T) => void;
  removeListener: (listener: T) => void;
}

interface RawExtensionGlobal {
  runtime?: {
    id?: string;
    lastError?: { message?: string };
    getURL?: (path: string) => string;
    sendMessage?: (...args: unknown[]) => unknown;
    onMessage?: RawEvent<ExtensionMessageListener>;
  };
  tabs?: {
    create?: (...args: unknown[]) => unknown;
    getCurrent?: (...args: unknown[]) => unknown;
    update?: (...args: unknown[]) => unknown;
  };
  windows?: {
    update?: (...args: unknown[]) => unknown;
  };
  action?: {
    onClicked?: RawEvent<() => void>;
  };
}

function isExtensionGlobal(value: unknown): value is RawExtensionGlobal {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as RawExtensionGlobal).runtime?.id === 'string' &&
    (value as RawExtensionGlobal).runtime!.id!.length > 0
  );
}

function isPromiseLike(value: unknown): value is Promise<unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { then?: unknown }).then === 'function'
  );
}

function invokeAsync<T>(
  runtime: NonNullable<RawExtensionGlobal['runtime']>,
  target: object,
  fn: ((...args: unknown[]) => unknown) | undefined,
  args: unknown[],
  usesPromiseApi: boolean,
): Promise<T> {
  if (typeof fn !== 'function') {
    return Promise.reject(new Error('Requested extension API method is unavailable.'));
  }

  if (usesPromiseApi) {
    try {
      const result = fn.apply(target, args);
      return isPromiseLike(result)
        ? (result as Promise<T>)
        : Promise.resolve(result as T);
    } catch (error) {
      return Promise.reject(error);
    }
  }

  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const callback = (result: unknown) => {
      if (settled) return;
      settled = true;
      const lastError = runtime.lastError;
      if (lastError) {
        reject(new Error(lastError.message ?? 'Extension API call failed.'));
        return;
      }
      resolve(result as T);
    };

    try {
      const result = fn.apply(target, [...args, callback]);
      if (isPromiseLike(result)) {
        (result as Promise<T>).then(
          (value) => {
            if (settled) return;
            settled = true;
            resolve(value);
          },
          (error) => {
            if (settled) return;
            settled = true;
            reject(error);
          },
        );
      }
    } catch (error) {
      if (!settled) {
        settled = true;
        reject(error);
      }
    }
  });
}

export function getExtensionApi(
  globalObj: Record<string, unknown> = globalThis as Record<string, unknown>,
): ExtensionApi | null {
  const candidateBrowser = globalObj.browser;
  const candidateChrome = globalObj.chrome;

  const usesPromiseApi = isExtensionGlobal(candidateBrowser);
  const raw = usesPromiseApi
    ? candidateBrowser
    : isExtensionGlobal(candidateChrome)
      ? candidateChrome
      : null;

  if (!raw?.runtime || !raw.tabs || !raw.runtime.onMessage || !raw.runtime.getURL) {
    return null;
  }

  const runtime = raw.runtime;
  const tabs = raw.tabs;
  const onMessage = raw.runtime.onMessage;
  const getURL = raw.runtime.getURL;

  if (!onMessage || !getURL) {
    return null;
  }

  const api: ExtensionApi = {
    runtime: {
      getURL: (path: string) => getURL.call(runtime, path),
      sendMessage: (message: unknown) =>
        invokeAsync<unknown>(runtime, runtime, runtime.sendMessage, [message], usesPromiseApi),
      onMessage: {
        addListener: (listener) => onMessage.addListener(listener),
        removeListener: (listener) => onMessage.removeListener(listener),
      },
    },
    tabs: {
      create: (createProperties) =>
        invokeAsync<ExtensionTab>(runtime, tabs, tabs.create, [createProperties], usesPromiseApi),
      getCurrent: () =>
        invokeAsync<ExtensionTab | undefined>(runtime, tabs, tabs.getCurrent, [], usesPromiseApi),
      update: (tabId, updateProperties) =>
        invokeAsync<ExtensionTab | undefined>(
          runtime,
          tabs,
          tabs.update,
          [tabId, updateProperties],
          usesPromiseApi,
        ),
    },
  };

  if (raw.windows && typeof raw.windows.update === 'function') {
    const windows = raw.windows;
    api.windows = {
      update: async (windowId, updateInfo) => {
        await invokeAsync<unknown>(
          runtime,
          windows,
          windows.update,
          [windowId, updateInfo],
          usesPromiseApi,
        );
      },
    };
  }

  if (raw.action?.onClicked) {
    const onClicked = raw.action.onClicked;
    api.action = {
      onClicked: {
        addListener: (listener) => onClicked.addListener(listener),
        removeListener: (listener) => onClicked.removeListener(listener),
      },
    };
  }

  return api;
}
