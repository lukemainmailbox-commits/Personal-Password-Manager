import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../App';
import type { OfflineStatus } from '../pwa/registerSw';
import type { RegisterSwFn } from '../hooks/usePwaUpdate';
import type { SaveFilePickerOptions } from '../storage/fileAdapter';

const WRONG_SEED =
  'legal winner thank year wave sausage worth useful legal winner thank yellow';

async function completeCreateVaultFlow(user: ReturnType<typeof userEvent.setup>): Promise<string> {
  expect(screen.getByRole('button', { name: /create new vault/i })).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: /create new vault/i }));

  const wordElements = screen.getAllByTestId('seed-word');
  expect(wordElements).toHaveLength(12);
  const words = wordElements.map((el) => {
    const spans = el.querySelectorAll('span');
    return spans[1].textContent?.trim() ?? '';
  });

  const confirmInputs = screen.getAllByPlaceholderText(/enter word #/i);
  expect(confirmInputs).toHaveLength(2);
  for (const input of confirmInputs) {
    const placeholder = input.getAttribute('placeholder') ?? '';
    const match = placeholder.match(/#(\d+)/);
    expect(match).not.toBeNull();
    const wordNumber = Number(match![1]);
    await user.type(input, words[wordNumber - 1]);
  }

  await user.click(screen.getByRole('button', { name: /create & save vault/i }));
  return words.join(' ');
}

describe('App end-to-end vault lifecycle & security invariants (File System Access API)', () => {
  let savedFiles: Map<string, string>;
  let mintedHandles: Array<{
    name: string;
    handle: FileSystemFileHandle;
    createWritable: ReturnType<typeof vi.fn>;
  }>;
  let latestHandle: FileSystemFileHandle | null;
  let showSaveFilePickerMock: ReturnType<typeof vi.fn>;
  let showOpenFilePickerMock: ReturnType<typeof vi.fn>;
  let originalOpenPicker: unknown;
  let originalSavePicker: unknown;

  beforeEach(() => {
    savedFiles = new Map<string, string>();
    mintedHandles = [];
    latestHandle = null;
    localStorage.clear();
    sessionStorage.clear();

    showSaveFilePickerMock = vi.fn(async (options?: SaveFilePickerOptions) => {
      const fileName = options?.suggestedName ?? 'untitled.vault';
      const writable = {
        write: vi.fn(async (data: string) => {
          savedFiles.set(fileName, data);
        }),
        close: vi.fn().mockResolvedValue(undefined),
      };
      const createWritable = vi.fn().mockResolvedValue(writable);
      const handle = {
        name: fileName,
        createWritable,
        getFile: vi.fn(async () => ({
          name: fileName,
          text: async () => savedFiles.get(fileName) ?? '',
        })),
      } as unknown as FileSystemFileHandle;

      mintedHandles.push({ name: fileName, handle, createWritable });
      latestHandle = handle;
      return handle;
    });

    showOpenFilePickerMock = vi.fn(async () => {
      if (!latestHandle) {
        throw new Error('No saved handle available to open.');
      }
      return [latestHandle];
    });

    const win = window as unknown as Record<string, unknown>;
    originalOpenPicker = win.showOpenFilePicker;
    originalSavePicker = win.showSaveFilePicker;
    win.showSaveFilePicker = showSaveFilePickerMock;
    win.showOpenFilePicker = showOpenFilePickerMock;

    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
      configurable: true,
    });
  });

  afterEach(() => {
    const win = window as unknown as Record<string, unknown>;
    if (originalOpenPicker === undefined) {
      delete win.showOpenFilePicker;
    } else {
      win.showOpenFilePicker = originalOpenPicker;
    }
    if (originalSavePicker === undefined) {
      delete win.showSaveFilePicker;
    } else {
      win.showSaveFilePicker = originalSavePicker;
    }
    vi.restoreAllMocks();
  });

  it('completes Create → Add Entry → Save (new unique timestamp file) → Lock → Open → Wrong Seed → Correct Seed with zero Web Storage usage and beforeunload guard', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(1_765_599_371_400);
    const user = userEvent.setup();
    render(<App pbkdf2Iterations={1_000} />);

    // 1-3. Create & Save Vault -> writes encrypted JSON to timestamped file
    const originalSeed = await completeCreateVaultFlow(user);

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /my-passwords\.vault/i })).toBeInTheDocument();
    });

    expect(showSaveFilePickerMock).toHaveBeenCalledTimes(1);
    const firstCallOptions = showSaveFilePickerMock.mock.calls[0][0] as SaveFilePickerOptions;
    expect(firstCallOptions.suggestedName).toMatch(/^\d{10,}\.vault$/);
    const firstFileName = firstCallOptions.suggestedName!;
    expect(screen.getByText(firstFileName)).toBeInTheDocument();

    const firstSavedContent = savedFiles.get(firstFileName);
    expect(firstSavedContent).toContain('"format": "browser-vault"');
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);

    // 4. Add "GitHub" entry
    await user.click(screen.getByRole('button', { name: /new entry/i }));
    await user.type(screen.getByLabelText(/^title/i), 'GitHub');
    await user.type(screen.getByLabelText(/username/i), 'octocat@example.com');
    await user.type(screen.getByLabelText(/^password/i), 'Gh$ecretPass99!');
    await user.type(screen.getByLabelText(/url/i), 'https://github.com');
    await user.type(screen.getByLabelText(/tags/i), 'dev');
    await user.click(screen.getByRole('button', { name: /save entry/i }));

    expect(screen.getByText(/unsaved changes/i)).toBeInTheDocument();

    // 5. Verify beforeunload guard fires when dirty
    const dirtyUnloadEvent = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(dirtyUnloadEvent);
    expect(dirtyUnloadEvent.defaultPrevented).toBe(true);

    // 6. Save -> prompts for a NEW unique timestamp filename (even within the same second) and does NOT overwrite first handle
    await user.click(screen.getByRole('button', { name: /^save$/i }));
    await waitFor(() => {
      expect(screen.queryByText(/unsaved changes/i)).not.toBeInTheDocument();
    });

    expect(showSaveFilePickerMock).toHaveBeenCalledTimes(2);
    expect(mintedHandles[0].createWritable).toHaveBeenCalledTimes(1);

    const secondCallOptions = showSaveFilePickerMock.mock.calls[1][0] as SaveFilePickerOptions;
    expect(secondCallOptions.startIn).toBe(mintedHandles[0].handle);
    expect(secondCallOptions.suggestedName).toMatch(/^\d{10,}\.vault$/);
    const secondFileName = secondCallOptions.suggestedName!;
    expect(secondFileName).not.toBe(firstFileName);

    expect(screen.getByText(secondFileName)).toBeInTheDocument();
    expect(screen.getByText(`Saved as ${secondFileName}`)).toBeInTheDocument();
    expect(screen.queryByText(/saved in place/i)).not.toBeInTheDocument();

    const secondSavedContent = savedFiles.get(secondFileName);
    expect(secondSavedContent).toContain('"format": "browser-vault"');
    expect(secondSavedContent).not.toContain('Gh$ecretPass99!');
    expect(savedFiles.get(firstFileName)).toBe(firstSavedContent);
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);

    const cleanUnloadEvent = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(cleanUnloadEvent);
    expect(cleanUnloadEvent.defaultPrevented).toBe(false);

    // 7. Lock -> returns to Landing
    await user.click(screen.getByRole('button', { name: /lock/i }));
    expect(screen.getByRole('button', { name: /open existing vault/i })).toBeInTheDocument();
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);

    // 8. Open Existing Vault -> loads latest saved timestamped .vault JSON
    await user.click(screen.getByRole('button', { name: /open existing vault/i }));
    await waitFor(() => {
      expect(screen.getByText(secondFileName)).toBeInTheDocument();
    });

    // 9. Try wrong seed -> fails with clear error alert
    const seedTextarea = screen.getByLabelText(/seed phrase/i);
    await user.type(seedTextarea, WRONG_SEED);
    await user.click(screen.getByRole('button', { name: /unlock vault/i }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/unable to decrypt/i);
    });

    // 10. Enter original seed -> unlocks and restores GitHub entry & password
    await user.clear(seedTextarea);
    await user.type(seedTextarea, originalSeed);
    await user.click(screen.getByRole('button', { name: /unlock vault/i }));

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'GitHub' })).toBeInTheDocument();
    });
    await user.click(screen.getByRole('button', { name: /show password/i }));
    expect(screen.getByTestId('entry-password-value').textContent).toBe('Gh$ecretPass99!');

    // Final Web Storage security check
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });

  it('keeps vault dirty and preserves previous filename when Save picker is cancelled (AbortError)', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(1_765_599_371_400);
    const user = userEvent.setup();
    render(<App pbkdf2Iterations={1_000} />);

    await completeCreateVaultFlow(user);
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /my-passwords\.vault/i })).toBeInTheDocument();
    });

    const firstFileName = (showSaveFilePickerMock.mock.calls[0][0] as SaveFilePickerOptions)
      .suggestedName!;
    expect(screen.getByText(firstFileName)).toBeInTheDocument();

    // Add entry so vault becomes dirty
    await user.click(screen.getByRole('button', { name: /new entry/i }));
    await user.type(screen.getByLabelText(/^title/i), 'GitLab');
    await user.type(screen.getByLabelText(/^password/i), 'Gl$ecretPass99!');
    await user.click(screen.getByRole('button', { name: /save entry/i }));
    expect(screen.getByText(/unsaved changes/i)).toBeInTheDocument();

    // Cancel the next save picker
    showSaveFilePickerMock.mockRejectedValueOnce(new DOMException('User aborted', 'AbortError'));
    await user.click(screen.getByRole('button', { name: /^save$/i }));

    await waitFor(() => {
      expect(showSaveFilePickerMock).toHaveBeenCalledTimes(2);
    });
    expect(screen.getByText(/unsaved changes/i)).toBeInTheDocument();
    expect(screen.getByText(firstFileName)).toBeInTheDocument();
    expect(mintedHandles[0].createWritable).toHaveBeenCalledTimes(1);
  });
});

describe('App fallback download flow (Safari / Firefox / Mobile)', () => {
  let originalOpenPicker: unknown;
  let originalSavePicker: unknown;
  let originalCreateObjectURL: typeof URL.createObjectURL;
  let originalRevokeObjectURL: typeof URL.revokeObjectURL;
  let downloadedFiles: string[];
  let createObjectURLMock: ReturnType<typeof vi.fn>;
  let revokeObjectURLMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    downloadedFiles = [];
    localStorage.clear();
    sessionStorage.clear();

    const win = window as unknown as Record<string, unknown>;
    originalOpenPicker = win.showOpenFilePicker;
    originalSavePicker = win.showSaveFilePicker;
    delete win.showOpenFilePicker;
    delete win.showSaveFilePicker;

    originalCreateObjectURL = URL.createObjectURL;
    originalRevokeObjectURL = URL.revokeObjectURL;
    let blobCounter = 0;
    createObjectURLMock = vi.fn(() => `blob:mock-vault-${++blobCounter}`);
    revokeObjectURLMock = vi.fn();
    URL.createObjectURL = createObjectURLMock;
    URL.revokeObjectURL = revokeObjectURLMock;

    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      downloadedFiles.push(this.download);
    });

    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
      configurable: true,
    });
  });

  afterEach(() => {
    const win = window as unknown as Record<string, unknown>;
    if (originalOpenPicker === undefined) {
      delete win.showOpenFilePicker;
    } else {
      win.showOpenFilePicker = originalOpenPicker;
    }
    if (originalSavePicker === undefined) {
      delete win.showSaveFilePicker;
    } else {
      win.showSaveFilePicker = originalSavePicker;
    }
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
    vi.restoreAllMocks();
  });

  it('downloads strictly unique <unix-seconds>.vault files on create and every subsequent save within the same second', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(1_765_599_371_900);
    const user = userEvent.setup();
    render(<App pbkdf2Iterations={1_000} />);

    // 1. Create vault -> triggers first Blob download
    await completeCreateVaultFlow(user);
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /my-passwords\.vault/i })).toBeInTheDocument();
    });

    expect(downloadedFiles).toHaveLength(1);
    const firstFileName = downloadedFiles[0];
    expect(firstFileName).toMatch(/^\d{10,}\.vault$/);
    expect(screen.getByText(firstFileName)).toBeInTheDocument();
    expect(createObjectURLMock).toHaveBeenCalledTimes(1);
    await waitFor(
      () => {
        expect(revokeObjectURLMock).toHaveBeenCalledWith('blob:mock-vault-1');
      },
      { timeout: 2_500 },
    );

    // 2. Add an entry and click Save -> triggers second unique download
    await user.click(screen.getByRole('button', { name: /new entry/i }));
    await user.type(screen.getByLabelText(/^title/i), 'Fastmail');
    await user.type(screen.getByLabelText(/username/i), 'alice@fastmail.com');
    await user.type(screen.getByLabelText(/^password/i), 'Fm$ecret123!');
    await user.click(screen.getByRole('button', { name: /save entry/i }));
    expect(screen.getByText(/unsaved changes/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^save$/i }));
    await waitFor(() => {
      expect(screen.queryByText(/unsaved changes/i)).not.toBeInTheDocument();
    });

    expect(downloadedFiles).toHaveLength(2);
    const secondFileName = downloadedFiles[1];
    expect(secondFileName).toMatch(/^\d{10,}\.vault$/);
    expect(secondFileName).not.toBe(firstFileName);
    expect(screen.getByText(secondFileName)).toBeInTheDocument();
    expect(screen.getByText(`Downloaded ${secondFileName}`)).toBeInTheDocument();
    expect(createObjectURLMock).toHaveBeenCalledTimes(2);
    await waitFor(
      () => {
        expect(revokeObjectURLMock).toHaveBeenCalledWith('blob:mock-vault-2');
      },
      { timeout: 2_500 },
    );

    // 3. Edit the entry and click Save again -> triggers third strictly unique download
    await user.click(screen.getByRole('button', { name: /edit/i }));
    const notesInput = screen.getByLabelText(/notes/i);
    await user.type(notesInput, 'Backup codes stored offline');
    await user.click(screen.getByRole('button', { name: /save entry/i }));
    expect(screen.getByText(/unsaved changes/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^save$/i }));
    await waitFor(() => {
      expect(screen.queryByText(/unsaved changes/i)).not.toBeInTheDocument();
    });

    expect(downloadedFiles).toHaveLength(3);
    const thirdFileName = downloadedFiles[2];
    expect(thirdFileName).toMatch(/^\d{10,}\.vault$/);
    expect(new Set(downloadedFiles).size).toBe(3);
    expect(screen.getByText(thirdFileName)).toBeInTheDocument();
    expect(screen.getByText(`Downloaded ${thirdFileName}`)).toBeInTheDocument();
    expect(createObjectURLMock).toHaveBeenCalledTimes(3);
    await waitFor(
      () => {
        expect(revokeObjectURLMock).toHaveBeenCalledWith('blob:mock-vault-3');
      },
      { timeout: 2_500 },
    );

    // Security check
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });
});

describe('App Secure Context guard & non-destructive PWA updates', () => {
  let originalOpenPicker: unknown;
  let originalSavePicker: unknown;
  let savedFiles: Map<string, string>;

  beforeEach(() => {
    savedFiles = new Map<string, string>();
    localStorage.clear();
    sessionStorage.clear();

    const showSaveFilePickerMock = vi.fn(async (options?: SaveFilePickerOptions) => {
      const fileName = options?.suggestedName ?? 'untitled.vault';
      return {
        name: fileName,
        createWritable: vi.fn().mockResolvedValue({
          write: vi.fn(async (data: string) => {
            savedFiles.set(fileName, data);
          }),
          close: vi.fn().mockResolvedValue(undefined),
        }),
      } as unknown as FileSystemFileHandle;
    });

    const win = window as unknown as Record<string, unknown>;
    originalOpenPicker = win.showOpenFilePicker;
    originalSavePicker = win.showSaveFilePicker;
    win.showSaveFilePicker = showSaveFilePickerMock;
    win.showOpenFilePicker = vi.fn();
  });

  afterEach(() => {
    const win = window as unknown as Record<string, unknown>;
    if (originalOpenPicker === undefined) {
      delete win.showOpenFilePicker;
    } else {
      win.showOpenFilePicker = originalOpenPicker;
    }
    if (originalSavePicker === undefined) {
      delete win.showSaveFilePicker;
    } else {
      win.showSaveFilePicker = originalSavePicker;
    }
    vi.restoreAllMocks();
  });

  it('blocks vault creation and opening when Web Crypto is unavailable (insecure HTTP)', () => {
    render(<App isCryptoSupported={false} registerSw={() => () => {}} />);

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(/https/i);
    expect(screen.getByRole('button', { name: /create new vault/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /open existing vault/i })).toBeDisabled();
  });

  it('shows UpdateBanner with Reload enabled while locked and invokes applyUpdate on click', async () => {
    const user = userEvent.setup();
    const triggerReload = vi.fn();
    let notifyUpdate: ((cb: () => void) => void) | undefined;
    const registerSw: RegisterSwFn = (options) => {
      notifyUpdate = options?.onUpdateAvailable;
      return vi.fn();
    };

    render(<App pbkdf2Iterations={1_000} registerSw={registerSw} />);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();

    act(() => {
      notifyUpdate?.(triggerReload);
    });

    const banner = screen.getByRole('status');
    expect(banner).toHaveTextContent(/new version of seedvault is ready/i);
    const reloadButton = screen.getByRole('button', { name: /reload to update/i });
    expect(reloadButton).toBeEnabled();

    await user.click(reloadButton);
    expect(triggerReload).toHaveBeenCalledTimes(1);
  });

  it('blocks immediate reload in UpdateBanner while unlocked with unsaved edits and re-enables after saving', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(1_765_599_372_000);
    const user = userEvent.setup();
    const triggerReload = vi.fn();
    let notifyUpdate: ((cb: () => void) => void) | undefined;
    const registerSw: RegisterSwFn = (options) => {
      notifyUpdate = options?.onUpdateAvailable;
      return vi.fn();
    };

    render(<App pbkdf2Iterations={1_000} registerSw={registerSw} />);

    await completeCreateVaultFlow(user);
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /my-passwords\.vault/i })).toBeInTheDocument();
    });

    // Make vault dirty
    await user.click(screen.getByRole('button', { name: /new entry/i }));
    await user.type(screen.getByLabelText(/^title/i), 'Proton');
    await user.type(screen.getByLabelText(/^password/i), 'Pr0tonP@ss!');
    await user.click(screen.getByRole('button', { name: /save entry/i }));
    expect(screen.getByText(/unsaved changes/i)).toBeInTheDocument();

    // Update arrives while dirty -> immediate reload must be disabled
    act(() => {
      notifyUpdate?.(triggerReload);
    });

    const banner = screen.getByRole('status');
    expect(banner).toHaveTextContent(/save and lock/i);
    const reloadButton = screen.getByRole('button', { name: /reload to update/i });
    expect(reloadButton).toBeDisabled();
    await user.click(reloadButton);
    expect(triggerReload).not.toHaveBeenCalled();

    // Save vault -> isDirty becomes false -> Reload becomes enabled
    await user.click(screen.getByRole('button', { name: /^save$/i }));
    await waitFor(() => {
      expect(screen.queryByText(/unsaved changes/i)).not.toBeInTheDocument();
    });

    expect(screen.getByRole('button', { name: /reload to update/i })).toBeEnabled();

    // Lock -> stays enabled on Landing and invokes triggerReload when clicked
    await user.click(screen.getByRole('button', { name: /lock/i }));
    const landingReloadBtn = screen.getByRole('button', { name: /reload to update/i });
    expect(landingReloadBtn).toBeEnabled();
    await user.click(landingReloadBtn);
    expect(triggerReload).toHaveBeenCalledTimes(1);
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });

  it('wires offlineStatus from registerSw to Landing while preserving zero-storage invariants', () => {
    let notifyStatus: ((status: OfflineStatus) => void) | undefined;
    const registerSw: RegisterSwFn = (options) => {
      notifyStatus = options?.onStatusChange;
      options?.onStatusChange?.('installing');
      return vi.fn();
    };

    render(<App registerSw={registerSw} />);

    expect(screen.getByRole('status')).toHaveTextContent(/preparing offline mode/i);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    act(() => {
      notifyStatus?.('ready');
    });

    expect(screen.getByRole('status')).toHaveTextContent(/offline ready/i);
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });

  it('registers the extension tab bridge on mount and runs its cleanup on unmount', () => {
    const cleanup = vi.fn();
    const registerTabBridge = vi.fn(() => cleanup);

    const { unmount } = render(
      <App registerSw={() => () => {}} registerTabBridge={registerTabBridge} />,
    );

    expect(registerTabBridge).toHaveBeenCalledTimes(1);
    expect(cleanup).not.toHaveBeenCalled();

    unmount();
    expect(cleanup).toHaveBeenCalledTimes(1);
  });
});
