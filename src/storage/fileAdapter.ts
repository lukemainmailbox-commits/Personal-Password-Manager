import type { VaultFileRef } from '../types/vault';

export interface FilePickerAcceptType {
  description?: string;
  accept: Record<string, string[]>;
}

export interface OpenFilePickerOptions {
  multiple?: boolean;
  excludeAcceptAllOption?: boolean;
  types?: FilePickerAcceptType[];
}

export interface SaveFilePickerOptions {
  suggestedName?: string;
  excludeAcceptAllOption?: boolean;
  types?: FilePickerAcceptType[];
  startIn?: FileSystemHandle | string;
}

export interface FilePickerWindow {
  showOpenFilePicker?: (options?: OpenFilePickerOptions) => Promise<FileSystemFileHandle[]>;
  showSaveFilePicker?: (options?: SaveFilePickerOptions) => Promise<FileSystemFileHandle>;
}

export interface OpenedVaultFile {
  content: string;
  fileName: string;
  handle: FileSystemFileHandle | null;
}

const VAULT_FILE_TYPES: FilePickerAcceptType[] = [
  {
    description: 'Encrypted Vault Files',
    accept: {
      'application/json': ['.vault', '.json'],
    },
  },
];

export function ensureVaultExtension(fileName: string): string {
  const trimmed = fileName.trim();
  if (!trimmed) {
    return 'my-passwords.vault';
  }
  return /\.vault$/i.test(trimmed) ? trimmed : `${trimmed}.vault`;
}

function parseTimestampStem(fileName?: string | null): number | null {
  if (!fileName) {
    return null;
  }
  const match = fileName.trim().match(/^(\d+)(?:\.vault)?$/i);
  if (!match) {
    return null;
  }
  const parsed = Number(match[1]);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

export function generateTimestampVaultFileName(
  nowMs: number = Date.now(),
  previousFileName?: string | null,
): string {
  const currentSeconds = Math.floor(nowMs / 1000);
  const previousSeconds = parseTimestampStem(previousFileName);
  const nextSeconds =
    previousSeconds !== null
      ? Math.max(currentSeconds, previousSeconds + 1)
      : currentSeconds;
  return ensureVaultExtension(String(nextSeconds));
}

export function supportsFileSystemAccess(
  win: FilePickerWindow = window as unknown as FilePickerWindow,
): boolean {
  return (
    typeof win.showOpenFilePicker === 'function' &&
    typeof win.showSaveFilePicker === 'function'
  );
}

function isAbortError(error: unknown): boolean {
  return (
    error instanceof Error && error.name === 'AbortError'
  ) || (
    typeof error === 'object' &&
    error !== null &&
    'name' in error &&
    (error as { name?: unknown }).name === 'AbortError'
  );
}

export async function openVaultFileWithPicker(
  win: FilePickerWindow = window as unknown as FilePickerWindow,
): Promise<OpenedVaultFile | null> {
  if (typeof win.showOpenFilePicker !== 'function') {
    throw new Error('File System Access API is not supported in this browser.');
  }
  try {
    const handles = await win.showOpenFilePicker({
      multiple: false,
      types: VAULT_FILE_TYPES,
    });
    const handle = handles[0];
    if (!handle) return null;
    const file = await handle.getFile();
    const content = await file.text();
    return {
      content,
      fileName: file.name || handle.name,
      handle,
    };
  } catch (error) {
    if (isAbortError(error)) {
      return null;
    }
    throw error;
  }
}

async function requestSaveFileHandle(
  win: FilePickerWindow,
  suggestedName: string,
  startIn: FileSystemHandle | null,
): Promise<FileSystemFileHandle | null> {
  if (typeof win.showSaveFilePicker !== 'function') {
    throw new Error('File System Access API is not supported in this browser.');
  }

  const baseOptions: SaveFilePickerOptions = {
    suggestedName,
    types: VAULT_FILE_TYPES,
  };

  try {
    return await win.showSaveFilePicker(startIn ? { ...baseOptions, startIn } : baseOptions);
  } catch (error) {
    if (isAbortError(error)) {
      return null;
    }
    if (startIn && error instanceof TypeError) {
      try {
        return await win.showSaveFilePicker(baseOptions);
      } catch (retryError) {
        if (isAbortError(retryError)) {
          return null;
        }
        throw retryError;
      }
    }
    throw error;
  }
}

export async function saveVaultFileWithPicker(
  content: string,
  suggestedFileName: string,
  existingHandle: FileSystemFileHandle | null = null,
  win: FilePickerWindow = window as unknown as FilePickerWindow,
  startIn: FileSystemHandle | null = null,
): Promise<VaultFileRef | null> {
  let handle: FileSystemFileHandle | null = existingHandle;
  const normalizedName = ensureVaultExtension(suggestedFileName);

  if (!handle) {
    handle = await requestSaveFileHandle(win, normalizedName, startIn);
    if (!handle) {
      return null;
    }
  }

  const writable = await handle.createWritable();
  try {
    await writable.write(content);
  } finally {
    await writable.close();
  }

  return {
    fileName: handle.name || normalizedName,
    handle,
  };
}

export async function readUploadedFile(file: File): Promise<OpenedVaultFile> {
  const content =
    typeof file.text === 'function'
      ? await file.text()
      : await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
          reader.onerror = () => reject(reader.error ?? new Error('Failed to read file.'));
          reader.readAsText(file);
        });
  return {
    content,
    fileName: file.name,
    handle: null,
  };
}

export const DEFAULT_REVOKE_DELAY_MS = 1_000;

export interface DownloadDeps {
  doc?: Document;
  urlApi?: Pick<typeof URL, 'createObjectURL' | 'revokeObjectURL'>;
  revokeDelayMs?: number;
  scheduleRevoke?: (callback: () => void, delayMs: number) => void;
}

export function downloadVaultFile(
  content: string,
  fileName: string,
  deps: DownloadDeps = {},
): VaultFileRef {
  const doc = deps.doc ?? document;
  const urlApi = deps.urlApi ?? URL;
  const revokeDelayMs = deps.revokeDelayMs ?? DEFAULT_REVOKE_DELAY_MS;
  const scheduleRevoke =
    deps.scheduleRevoke ??
    ((callback: () => void, delayMs: number) => {
      setTimeout(callback, delayMs);
    });
  const normalizedName = ensureVaultExtension(fileName);
  const blob = new Blob([content], { type: 'application/json' });
  const objectUrl = urlApi.createObjectURL(blob);
  let anchor: HTMLAnchorElement | null = null;

  try {
    anchor = doc.createElement('a');
    anchor.href = objectUrl;
    anchor.download = normalizedName;
    anchor.style.display = 'none';
    doc.body.appendChild(anchor);
    anchor.click();
  } finally {
    if (anchor) {
      doc.body.removeChild(anchor);
    }
    // Defer revocation so WebKit/Safari extension tabs finish reading the Blob before cleanup.
    scheduleRevoke(() => {
      urlApi.revokeObjectURL(objectUrl);
    }, revokeDelayMs);
  }

  return {
    fileName: normalizedName,
    handle: null,
  };
}

export async function saveVaultContent(
  content: string,
  fileName: string,
  existingHandle: FileSystemFileHandle | null = null,
  win: FilePickerWindow = window as unknown as FilePickerWindow,
  startIn: FileSystemHandle | null = null,
): Promise<VaultFileRef | null> {
  if (existingHandle || supportsFileSystemAccess(win)) {
    return saveVaultFileWithPicker(content, fileName, existingHandle, win, startIn);
  }
  return downloadVaultFile(content, fileName);
}
