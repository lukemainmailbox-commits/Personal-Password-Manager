import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../App';

const WRONG_SEED =
  'legal winner thank year wave sausage worth useful legal winner thank yellow';

describe('App end-to-end vault lifecycle & security invariants', () => {
  let savedContent = '';
  let mockHandle: FileSystemFileHandle;
  let originalOpenPicker: unknown;
  let originalSavePicker: unknown;

  beforeEach(() => {
    savedContent = '';
    localStorage.clear();
    sessionStorage.clear();

    const writable = {
      write: vi.fn(async (data: string) => {
        savedContent = data;
      }),
      close: vi.fn().mockResolvedValue(undefined),
    };

    mockHandle = {
      name: 'my-passwords.vault',
      createWritable: vi.fn().mockResolvedValue(writable),
      getFile: vi.fn(async () => ({
        name: 'my-passwords.vault',
        text: async () => savedContent,
      })),
    } as unknown as FileSystemFileHandle;

    const win = window as unknown as Record<string, unknown>;
    originalOpenPicker = win.showOpenFilePicker;
    originalSavePicker = win.showSaveFilePicker;
    win.showSaveFilePicker = vi.fn().mockResolvedValue(mockHandle);
    win.showOpenFilePicker = vi.fn().mockResolvedValue([mockHandle]);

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

  it('completes Create → Add Entry → Save → Lock → Open → Wrong Seed → Correct Seed with zero Web Storage usage and beforeunload guard', async () => {
    const user = userEvent.setup();
    render(<App pbkdf2Iterations={1_000} />);

    // 1. Start on Landing
    expect(screen.getByRole('button', { name: /create new vault/i })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /create new vault/i }));

    // 2. Read the 12 generated words from CreateVault
    const wordElements = screen.getAllByTestId('seed-word');
    expect(wordElements).toHaveLength(12);
    const words = wordElements.map((el) => {
      // Each li has two spans: index ("1.") and word
      const spans = el.querySelectorAll('span');
      return spans[1].textContent?.trim() ?? '';
    });
    const originalSeed = words.join(' ');

    // Fill the two prompted verification words
    const confirmInputs = screen.getAllByPlaceholderText(/enter word #/i);
    expect(confirmInputs).toHaveLength(2);
    for (const input of confirmInputs) {
      const placeholder = input.getAttribute('placeholder') ?? '';
      const match = placeholder.match(/#(\d+)/);
      expect(match).not.toBeNull();
      const wordNumber = Number(match![1]);
      await user.type(input, words[wordNumber - 1]);
    }

    // 3. Create & Save Vault -> writes encrypted JSON via mocked file handle
    await user.click(screen.getByRole('button', { name: /create & save vault/i }));

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /my-passwords\.vault/i })).toBeInTheDocument();
    });
    expect(savedContent).toContain('"format": "browser-vault"');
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

    // 6. Save -> clears unsaved changes badge and beforeunload guard
    await user.click(screen.getByRole('button', { name: /^save$/i }));
    await waitFor(() => {
      expect(screen.queryByText(/unsaved changes/i)).not.toBeInTheDocument();
    });
    expect(savedContent).not.toContain('Gh$ecretPass99!');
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

    // 8. Open Existing Vault -> loads saved .vault JSON
    await user.click(screen.getByRole('button', { name: /open existing vault/i }));
    await waitFor(() => {
      expect(screen.getByText('my-passwords.vault')).toBeInTheDocument();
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
});
