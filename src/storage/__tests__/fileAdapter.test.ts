import { describe, it, expect, vi } from 'vitest';
import {
  supportsFileSystemAccess,
  openVaultFileWithPicker,
  saveVaultFileWithPicker,
  saveVaultContent,
  readUploadedFile,
  downloadVaultFile,
  ensureVaultExtension,
  generateTimestampVaultFileName,
  type FilePickerWindow,
} from '../fileAdapter';

describe('fileAdapter', () => {
  describe('ensureVaultExtension', () => {
    it('appends .vault if missing and preserves existing .vault suffix', () => {
      expect(ensureVaultExtension('my-passwords')).toBe('my-passwords.vault');
      expect(ensureVaultExtension('my-passwords.vault')).toBe('my-passwords.vault');
      expect(ensureVaultExtension('  my-passwords.VAULT  ')).toBe('my-passwords.VAULT');
      expect(ensureVaultExtension('   ')).toBe('my-passwords.vault');
    });
  });

  describe('generateTimestampVaultFileName', () => {
    it('truncates milliseconds via Math.floor and appends .vault', () => {
      expect(generateTimestampVaultFileName(1_765_599_371_999)).toBe('1765599371.vault');
    });

    it('bumps monotonically by 1 second when called during the same second as previousFileName', () => {
      expect(
        generateTimestampVaultFileName(1_765_599_371_250, '1765599371.vault'),
      ).toBe('1765599372.vault');
    });

    it('bumps monotonically even when clock value is earlier than previousFileName timestamp', () => {
      expect(
        generateTimestampVaultFileName(1_765_599_371_000, '1765599375.vault'),
      ).toBe('1765599376.vault');
    });

    it('handles case-insensitive .VAULT suffix and bare numeric stem identically', () => {
      expect(
        generateTimestampVaultFileName(1_765_599_371_250, '1765599371.VAULT'),
      ).toBe('1765599372.vault');
      expect(
        generateTimestampVaultFileName(1_765_599_371_250, '1765599371'),
      ).toBe('1765599372.vault');
    });

    it('ignores non-numeric, empty, or nullish previousFileName values', () => {
      expect(
        generateTimestampVaultFileName(1_765_599_371_500, 'my-passwords.vault'),
      ).toBe('1765599371.vault');
      expect(generateTimestampVaultFileName(1_765_599_371_500, '')).toBe('1765599371.vault');
      expect(generateTimestampVaultFileName(1_765_599_371_500, null)).toBe('1765599371.vault');
      expect(generateTimestampVaultFileName(1_765_599_371_500, undefined)).toBe('1765599371.vault');
    });

    it('uses Date.now() by default and matches /^\\d{10,}\\.vault$/', () => {
      const result = generateTimestampVaultFileName();
      expect(result).toMatch(/^\d{10,}\.vault$/);
    });
  });

  describe('supportsFileSystemAccess', () => {
    it('returns true when showOpenFilePicker and showSaveFilePicker exist', () => {
      const mockWin = {
        showOpenFilePicker: vi.fn(),
        showSaveFilePicker: vi.fn(),
      } as unknown as FilePickerWindow;
      expect(supportsFileSystemAccess(mockWin)).toBe(true);
    });

    it('returns false when picker APIs are missing', () => {
      expect(supportsFileSystemAccess({} as FilePickerWindow)).toBe(false);
      expect(
        supportsFileSystemAccess({ showOpenFilePicker: vi.fn() } as unknown as FilePickerWindow),
      ).toBe(false);
    });
  });

  describe('openVaultFileWithPicker', () => {
    it('calls showOpenFilePicker with .vault/.json filter and returns content, fileName, and handle', async () => {
      const mockFile = {
        name: 'personal.vault',
        text: vi.fn().mockResolvedValue('{"format":"browser-vault"}'),
      };
      const mockHandle = {
        name: 'personal.vault',
        getFile: vi.fn().mockResolvedValue(mockFile),
      } as unknown as FileSystemFileHandle;

      const showOpenFilePicker = vi.fn().mockResolvedValue([mockHandle]);
      const result = await openVaultFileWithPicker({ showOpenFilePicker } as unknown as FilePickerWindow);

      expect(showOpenFilePicker).toHaveBeenCalledWith(
        expect.objectContaining({
          multiple: false,
          types: expect.arrayContaining([
            expect.objectContaining({
              accept: expect.objectContaining({
                'application/json': expect.arrayContaining(['.vault', '.json']),
              }),
            }),
          ]),
        }),
      );
      expect(result).toEqual({
        content: '{"format":"browser-vault"}',
        fileName: 'personal.vault',
        handle: mockHandle,
      });
    });

    it('returns null cleanly when user cancels picker (AbortError)', async () => {
      const abortErr = new DOMException('User aborted', 'AbortError');
      const showOpenFilePicker = vi.fn().mockRejectedValue(abortErr);
      const result = await openVaultFileWithPicker({ showOpenFilePicker } as unknown as FilePickerWindow);
      expect(result).toBeNull();
    });
  });

  describe('saveVaultFileWithPicker', () => {
    it('writes in-place to existing handle without calling showSaveFilePicker', async () => {
      const writable = {
        write: vi.fn().mockResolvedValue(undefined),
        close: vi.fn().mockResolvedValue(undefined),
      };
      const existingHandle = {
        name: 'existing.vault',
        createWritable: vi.fn().mockResolvedValue(writable),
      } as unknown as FileSystemFileHandle;
      const showSaveFilePicker = vi.fn();

      const result = await saveVaultFileWithPicker(
        '{"encrypted":true}',
        'existing.vault',
        existingHandle,
        { showSaveFilePicker } as unknown as FilePickerWindow,
      );

      expect(showSaveFilePicker).not.toHaveBeenCalled();
      expect(existingHandle.createWritable).toHaveBeenCalledTimes(1);
      expect(writable.write).toHaveBeenCalledWith('{"encrypted":true}');
      expect(writable.close).toHaveBeenCalledTimes(1);
      expect(result).toEqual({
        fileName: 'existing.vault',
        handle: existingHandle,
      });
    });

    it('opens showSaveFilePicker with normalized .vault filename when no handle exists', async () => {
      const writable = {
        write: vi.fn().mockResolvedValue(undefined),
        close: vi.fn().mockResolvedValue(undefined),
      };
      const newHandle = {
        name: 'work.vault',
        createWritable: vi.fn().mockResolvedValue(writable),
      } as unknown as FileSystemFileHandle;
      const showSaveFilePicker = vi.fn().mockResolvedValue(newHandle);

      const result = await saveVaultFileWithPicker(
        '{"encrypted":true}',
        'work',
        null,
        { showSaveFilePicker } as unknown as FilePickerWindow,
      );

      expect(showSaveFilePicker).toHaveBeenCalledWith(
        expect.objectContaining({
          suggestedName: 'work.vault',
        }),
      );
      expect(writable.write).toHaveBeenCalledWith('{"encrypted":true}');
      expect(writable.close).toHaveBeenCalledTimes(1);
      expect(result).toEqual({
        fileName: 'work.vault',
        handle: newHandle,
      });
    });

    it('returns null cleanly when save picker is cancelled (AbortError)', async () => {
      const abortErr = new DOMException('User aborted', 'AbortError');
      const showSaveFilePicker = vi.fn().mockRejectedValue(abortErr);

      const result = await saveVaultFileWithPicker(
        '{"encrypted":true}',
        'work.vault',
        null,
        { showSaveFilePicker } as unknown as FilePickerWindow,
      );
      expect(result).toBeNull();
    });

    it('passes startIn directory hint to showSaveFilePicker when supplied', async () => {
      const writable = {
        write: vi.fn().mockResolvedValue(undefined),
        close: vi.fn().mockResolvedValue(undefined),
      };
      const previousHandle = {
        name: '1765599370.vault',
      } as unknown as FileSystemFileHandle;
      const newHandle = {
        name: '1765599371.vault',
        createWritable: vi.fn().mockResolvedValue(writable),
      } as unknown as FileSystemFileHandle;
      const showSaveFilePicker = vi.fn().mockResolvedValue(newHandle);

      const result = await saveVaultFileWithPicker(
        '{"encrypted":true}',
        '1765599371',
        null,
        { showSaveFilePicker } as unknown as FilePickerWindow,
        previousHandle,
      );

      expect(showSaveFilePicker).toHaveBeenCalledTimes(1);
      expect(showSaveFilePicker).toHaveBeenCalledWith(
        expect.objectContaining({
          suggestedName: '1765599371.vault',
          types: expect.any(Array),
          startIn: previousHandle,
        }),
      );
      expect(result).toEqual({
        fileName: '1765599371.vault',
        handle: newHandle,
      });
    });

    it('omits startIn from showSaveFilePicker options when startIn is null or omitted', async () => {
      const writable = {
        write: vi.fn().mockResolvedValue(undefined),
        close: vi.fn().mockResolvedValue(undefined),
      };
      const newHandle = {
        name: '1765599371.vault',
        createWritable: vi.fn().mockResolvedValue(writable),
      } as unknown as FileSystemFileHandle;
      const showSaveFilePicker = vi.fn().mockResolvedValue(newHandle);

      await saveVaultFileWithPicker(
        '{"encrypted":true}',
        '1765599371',
        null,
        { showSaveFilePicker } as unknown as FilePickerWindow,
        null,
      );
      await saveVaultFileWithPicker(
        '{"encrypted":true}',
        '1765599372',
        null,
        { showSaveFilePicker } as unknown as FilePickerWindow,
      );

      expect(showSaveFilePicker).toHaveBeenCalledTimes(2);
      expect(Object.prototype.hasOwnProperty.call(showSaveFilePicker.mock.calls[0][0], 'startIn')).toBe(false);
      expect(Object.prototype.hasOwnProperty.call(showSaveFilePicker.mock.calls[1][0], 'startIn')).toBe(false);
    });

    it('retries once without startIn if showSaveFilePicker throws a TypeError', async () => {
      const writable = {
        write: vi.fn().mockResolvedValue(undefined),
        close: vi.fn().mockResolvedValue(undefined),
      };
      const previousHandle = {
        name: '1765599370.vault',
      } as unknown as FileSystemFileHandle;
      const newHandle = {
        name: '1765599371.vault',
        createWritable: vi.fn().mockResolvedValue(writable),
      } as unknown as FileSystemFileHandle;
      const showSaveFilePicker = vi
        .fn()
        .mockRejectedValueOnce(new TypeError('startIn handle is not supported'))
        .mockResolvedValueOnce(newHandle);

      const result = await saveVaultFileWithPicker(
        '{"encrypted":true}',
        '1765599371',
        null,
        { showSaveFilePicker } as unknown as FilePickerWindow,
        previousHandle,
      );

      expect(showSaveFilePicker).toHaveBeenCalledTimes(2);
      expect(showSaveFilePicker.mock.calls[0][0]).toEqual(
        expect.objectContaining({
          suggestedName: '1765599371.vault',
          startIn: previousHandle,
        }),
      );
      expect(Object.prototype.hasOwnProperty.call(showSaveFilePicker.mock.calls[1][0], 'startIn')).toBe(false);
      expect(writable.write).toHaveBeenCalledWith('{"encrypted":true}');
      expect(writable.close).toHaveBeenCalledTimes(1);
      expect(result).toEqual({
        fileName: '1765599371.vault',
        handle: newHandle,
      });
    });

    it('returns null immediately without retrying when AbortError is thrown with startIn supplied', async () => {
      const previousHandle = {
        name: '1765599370.vault',
      } as unknown as FileSystemFileHandle;
      const abortErr = new DOMException('User aborted', 'AbortError');
      const showSaveFilePicker = vi.fn().mockRejectedValue(abortErr);

      const result = await saveVaultFileWithPicker(
        '{"encrypted":true}',
        '1765599371',
        null,
        { showSaveFilePicker } as unknown as FilePickerWindow,
        previousHandle,
      );

      expect(result).toBeNull();
      expect(showSaveFilePicker).toHaveBeenCalledTimes(1);
    });
  });

  describe('saveVaultContent', () => {
    it('forwards startIn to showSaveFilePicker when File System Access API is supported', async () => {
      const writable = {
        write: vi.fn().mockResolvedValue(undefined),
        close: vi.fn().mockResolvedValue(undefined),
      };
      const previousHandle = {
        name: '1765599370.vault',
      } as unknown as FileSystemFileHandle;
      const newHandle = {
        name: '1765599371.vault',
        createWritable: vi.fn().mockResolvedValue(writable),
      } as unknown as FileSystemFileHandle;
      const showSaveFilePicker = vi.fn().mockResolvedValue(newHandle);
      const mockWin = {
        showOpenFilePicker: vi.fn(),
        showSaveFilePicker,
      } as unknown as FilePickerWindow;

      const result = await saveVaultContent(
        '{"encrypted":true}',
        '1765599371.vault',
        null,
        mockWin,
        previousHandle,
      );

      expect(showSaveFilePicker).toHaveBeenCalledWith(
        expect.objectContaining({
          suggestedName: '1765599371.vault',
          startIn: previousHandle,
        }),
      );
      expect(result).toEqual({
        fileName: '1765599371.vault',
        handle: newHandle,
      });
    });

    it('falls back cleanly to downloadVaultFile when File System Access API is unsupported', async () => {
      vi.useFakeTimers();
      const createObjectURL = vi.fn().mockReturnValue('blob:fallback-url');
      const revokeObjectURL = vi.fn();
      const clickSpy = vi
        .spyOn(HTMLAnchorElement.prototype, 'click')
        .mockImplementation(() => {});
      const originalCreateObjectURL = URL.createObjectURL;
      const originalRevokeObjectURL = URL.revokeObjectURL;
      URL.createObjectURL = createObjectURL;
      URL.revokeObjectURL = revokeObjectURL;

      try {
        const previousHandle = {
          name: '1765599370.vault',
        } as unknown as FileSystemFileHandle;
        const result = await saveVaultContent(
          '{"encrypted":true}',
          '1765599371',
          null,
          {} as FilePickerWindow,
          previousHandle,
        );

        expect(createObjectURL).toHaveBeenCalledTimes(1);
        expect(clickSpy).toHaveBeenCalledTimes(1);
        expect(revokeObjectURL).not.toHaveBeenCalled();

        vi.advanceTimersByTime(1_000);
        expect(revokeObjectURL).toHaveBeenCalledWith('blob:fallback-url');
        expect(result).toEqual({
          fileName: '1765599371.vault',
          handle: null,
        });
      } finally {
        vi.useRealTimers();
        URL.createObjectURL = originalCreateObjectURL;
        URL.revokeObjectURL = originalRevokeObjectURL;
        clickSpy.mockRestore();
      }
    });
  });

  describe('fallback upload/download', () => {
    it('readUploadedFile reads a standard File and returns handle: null', async () => {
      const file = new File(['{"format":"browser-vault"}'], 'backup.vault', {
        type: 'application/json',
      });
      const result = await readUploadedFile(file);
      expect(result).toEqual({
        content: '{"format":"browser-vault"}',
        fileName: 'backup.vault',
        handle: null,
      });
    });

    it('downloadVaultFile creates a JSON Blob, triggers anchor download with .vault filename, and defers URL revocation', () => {
      vi.useFakeTimers();
      try {
        const createObjectURL = vi.fn().mockReturnValue('blob:mock-url');
        const revokeObjectURL = vi.fn();
        const click = vi.fn();
        const mockAnchor = {
          href: '',
          download: '',
          style: { display: '' },
          click,
        };
        const appendChild = vi.fn();
        const removeChild = vi.fn();
        const mockDoc = {
          createElement: vi.fn().mockReturnValue(mockAnchor),
          body: { appendChild, removeChild },
        } as unknown as Document;

        downloadVaultFile('{"format":"browser-vault"}', 'my-passwords', {
          doc: mockDoc,
          urlApi: { createObjectURL, revokeObjectURL },
        });

        expect(createObjectURL).toHaveBeenCalledTimes(1);
        const blobArg = createObjectURL.mock.calls[0][0];
        expect(blobArg).toBeInstanceOf(Blob);
        expect(blobArg.type).toBe('application/json');
        expect(mockAnchor.href).toBe('blob:mock-url');
        expect(mockAnchor.download).toBe('my-passwords.vault');
        expect(appendChild).toHaveBeenCalledWith(mockAnchor);
        expect(click).toHaveBeenCalledTimes(1);
        expect(removeChild).toHaveBeenCalledWith(mockAnchor);
        expect(revokeObjectURL).not.toHaveBeenCalled();

        vi.advanceTimersByTime(999);
        expect(revokeObjectURL).not.toHaveBeenCalled();

        vi.advanceTimersByTime(1);
        expect(revokeObjectURL).toHaveBeenCalledTimes(1);
        expect(revokeObjectURL).toHaveBeenCalledWith('blob:mock-url');
      } finally {
        vi.useRealTimers();
      }
    });

    it('downloadVaultFile respects custom revokeDelayMs', () => {
      vi.useFakeTimers();
      try {
        const createObjectURL = vi.fn().mockReturnValue('blob:custom-delay');
        const revokeObjectURL = vi.fn();
        const mockAnchor = {
          href: '',
          download: '',
          style: { display: '' },
          click: vi.fn(),
        };
        const mockDoc = {
          createElement: vi.fn().mockReturnValue(mockAnchor),
          body: { appendChild: vi.fn(), removeChild: vi.fn() },
        } as unknown as Document;

        downloadVaultFile('{"format":"browser-vault"}', 'vault', {
          doc: mockDoc,
          urlApi: { createObjectURL, revokeObjectURL },
          revokeDelayMs: 250,
        });

        vi.advanceTimersByTime(249);
        expect(revokeObjectURL).not.toHaveBeenCalled();
        vi.advanceTimersByTime(1);
        expect(revokeObjectURL).toHaveBeenCalledWith('blob:custom-delay');
      } finally {
        vi.useRealTimers();
      }
    });

    it('downloadVaultFile removes the anchor and still schedules revocation when click throws', () => {
      vi.useFakeTimers();
      try {
        const createObjectURL = vi.fn().mockReturnValue('blob:click-error');
        const revokeObjectURL = vi.fn();
        const click = vi.fn(() => {
          throw new Error('click failed');
        });
        const mockAnchor = {
          href: '',
          download: '',
          style: { display: '' },
          click,
        };
        const removeChild = vi.fn();
        const mockDoc = {
          createElement: vi.fn().mockReturnValue(mockAnchor),
          body: { appendChild: vi.fn(), removeChild },
        } as unknown as Document;

        expect(() =>
          downloadVaultFile('{"format":"browser-vault"}', 'vault', {
            doc: mockDoc,
            urlApi: { createObjectURL, revokeObjectURL },
          }),
        ).toThrow('click failed');

        expect(removeChild).toHaveBeenCalledWith(mockAnchor);
        expect(revokeObjectURL).not.toHaveBeenCalled();
        vi.advanceTimersByTime(1_000);
        expect(revokeObjectURL).toHaveBeenCalledWith('blob:click-error');
      } finally {
        vi.useRealTimers();
      }
    });
  });
});
