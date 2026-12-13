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

export async function saveVaultFileWithPicker(
  content: string,
  suggestedFileName: string,
  existingHandle: FileSystemFileHandle | null = null,
  win: FilePickerWindow = window as unknown as FilePickerWindow,
): Promise<VaultFileRef | null> {
  let handle: FileSystemFileHandle | null = existingHandle;
  const normalizedName = ensureVaultExtension(suggestedFileName);

  if (!handle) {
    if (typeof win.showSaveFilePicker !== 'function') {
      throw new Error('File System Access API is not supported in this browser.');
    }
    try {
      handle = await win.showSaveFilePicker({
        suggestedName: normalizedName,
        types: VAULT_FILE_TYPES,
      });
    } catch (error) {
      if (isAbortError(error)) {
        return null;
      }
      throw error;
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

export interface DownloadDeps {
  doc?: Document;
  urlApi?: Pick<typeof URL, 'createObjectURL' | 'revokeObjectURL'>;
}

export function downloadVaultFile(
  content: string,
  fileName: string,
  deps: DownloadDeps = {},
): VaultFileRef {
  const doc = deps.doc ?? document;
  const urlApi = deps.urlApi ?? URL;
  const normalizedName = ensureVaultExtension(fileName);
  const blob = new Blob([content], { type: 'application/json' });
  const objectUrl = urlApi.createObjectURL(blob);

  try {
    const anchor = doc.createElement('a');
    anchor.href = objectUrl;
    anchor.download = normalizedName;
    anchor.style.display = 'none';
    doc.body.appendChild(anchor);
    anchor.click();
    doc.body.removeChild(anchor);
  } finally {
    urlApi.revokeObjectURL(objectUrl);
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
): Promise<VaultFileRef | null> {
  if (existingHandle || supportsFileSystemAccess(win)) {
    return saveVaultFileWithPicker(content, fileName, existingHandle, win);
  }
  return downloadVaultFile(content, fileName);
}
