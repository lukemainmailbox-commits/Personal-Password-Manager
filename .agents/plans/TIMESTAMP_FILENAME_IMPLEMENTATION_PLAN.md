# Implementation Plan: Unique Unix Timestamp Filenames on Vault Save

## Goal

Whenever the password manager saves a new state of the vault, persist it to a **new file** whose filename is a **Unix timestamp in seconds** (e.g., `1765599371.vault`) so every saved snapshot has a unique filename and previous vault states are never overwritten in place.

---

## Current Behavior vs. Target Behavior

| Area | Current Behavior | Target Behavior |
| :--- | :--- | :--- |
| **Save (`handleSaveVault` in `src/App.tsx`)** | Reuses `state.fileRef.fileName` and passes `state.fileRef.handle` to overwrite the existing file in place (Chromium) or re-downloads the same filename (fallback). | Generates a new Unix timestamp filename in seconds (`<seconds>.vault`) and passes `existingHandle = null` so every save creates a distinct file (never overwrites in place). |
| **Create (`handleVaultCreated` in `src/App.tsx`)** | Passes `vaultName` (e.g., `my-passwords.vault`) as the initial filename. | Uses the same `<seconds>.vault` timestamp filename generator while preserving `vaultName` as the logical display name inside the encrypted payload. |
| **Same-second rapid saves** | N/A (same filename reused). | Pure monotonic guard checks the previous saved filename's timestamp stem (`Math.max(nowSeconds, prevSeconds + 1)`) so rapid back-to-back saves within 1 second remain strictly unique. |
| **Save status message (`src/App.tsx`)** | Displays `"Saved in place"` or `"Downloaded updated .vault"`. | Displays `` `Saved as ${savedRef.fileName}` `` (File System Access API) or `` `Downloaded ${savedRef.fileName}` `` (download fallback). |

---

## Key Design Decisions

1. **Keep the `.vault` file extension (`1765599371.vault`) vs. extensionless (`1765599371`):**
   - **Recommended:** `<unix_seconds>.vault` (e.g., `1765599371.vault`). Both `openVaultFileWithPicker` (`accept: { 'application/json': ['.vault', '.json'] }`) and `UnlockVault`'s `<input type="file" accept=".vault,.json">` filter for `.vault` / `.json`. Keeping `.vault` ensures saved files remain immediately selectable when reopening.
   - *Alternative:* If an extensionless filename (e.g., `1765599371`) is preferred, also update `openVaultFileWithPicker` and `UnlockVault.tsx` to allow selecting extensionless files.
2. **Apply timestamp filename on initial vault creation too, or only on subsequent saves:**
   - **Recommended:** Apply to **both** initial creation (`handleVaultCreated`) and subsequent saves (`handleSaveVault`) for consistent versioned snapshots. The `Vault Name` entered during creation remains the display name inside the encrypted vault payload and workspace header.
   - *Alternative:* Keep the user's `vaultName` for initial creation and only use timestamp filenames on subsequent saves.
3. **Chromium Save Picker UX (`showSaveFilePicker`):**
   - Because a browser `FileSystemFileHandle` points to a single file, saving under a new filename requires calling `showSaveFilePicker` with the new `suggestedName`. Passing `startIn: state.fileRef.handle` (with a safe fallback if unsupported) opens the save dialog directly in the same folder as the previous vault file.
   - *(Optional future enhancement: switch to `showDirectoryPicker` so the app holds a folder handle for zero-prompt saves on Chromium.)*

---

## Proposed Changes (TDD: Red → Green → Refactor)

### 1. Storage Layer — Timestamp Filename Generator & Picker Options

#### [MODIFY] [`src/storage/fileAdapter.ts`](./src/storage/fileAdapter.ts)

- Extend `SaveFilePickerOptions` with optional `startIn?: FileSystemHandle | string;`.
- Add and export a pure helper function:
  ```ts
  export function generateTimestampVaultFileName(
    nowMs: number = Date.now(),
    previousFileName?: string | null,
  ): string
  ```
  - Computes `const currentSeconds = Math.floor(nowMs / 1000);`.
  - If `previousFileName` matches `/^(\d+)(?:\.vault)?$/i`, parses `prevSeconds = Number(match[1])` and chooses `Math.max(currentSeconds, prevSeconds + 1)` so two saves within the same second always produce distinct filenames without module-level mutable state.
  - Returns `ensureVaultExtension(String(nextSeconds))` (e.g., `"1765599371.vault"`).
- Update `saveVaultFileWithPicker` and `saveVaultContent` to accept an optional `startIn?: FileSystemHandle | null` parameter (preserving backwards compatibility with existing positional arguments):
  - When `existingHandle` is `null`, pass `{ suggestedName: normalizedName, types: VAULT_FILE_TYPES, ...(startIn ? { startIn } : {}) }` to `showSaveFilePicker`.
  - If `showSaveFilePicker` throws a `TypeError` when `startIn` is provided (browser doesn't support `startIn` with that handle), gracefully retry without `startIn`.

---

### 2. Application Save & Create Flows

#### [MODIFY] [`src/App.tsx`](./src/App.tsx)

- Import `generateTimestampVaultFileName` from `./storage/fileAdapter`.
- **`handleVaultCreated`**:
  - Generate the initial filename via `const initialFileName = generateTimestampVaultFileName();`.
  - Call `saveVaultContent(serialized, initialFileName, null)` while still storing `vaultName` inside `createEmptyVault(vaultName)`.
  - Update status toast to `` `Vault created (${savedRef.fileName})` `` (or keep `'Vault created'`).
- **`handleSaveVault`**:
  - Replace:
    ```ts
    const targetName = state.fileRef?.fileName ?? state.vault.vaultName;
    const savedRef = await saveVaultContent(
      serialized,
      targetName,
      state.fileRef?.handle ?? null,
    );
    ```
  - With:
    ```ts
    const targetName = generateTimestampVaultFileName(
      Date.now(),
      state.fileRef?.fileName,
    );
    const savedRef = await saveVaultContent(
      serialized,
      targetName,
      null,
      undefined,
      state.fileRef?.handle ?? null,
    );
    ```
  - Update status feedback:
    ```ts
    setSaveStatus(
      savedRef.handle
        ? `Saved as ${savedRef.fileName}`
        : `Downloaded ${savedRef.fileName}`,
    );
    ```
  - Existing `dispatch({ type: 'MARK_SAVED', fileRef: savedRef })` automatically updates `state.fileRef` so the workspace header subtitle (`fileName` prop in [`src/components/VaultWorkspace.tsx`](./src/components/VaultWorkspace.tsx)) displays the newly saved timestamp filename immediately.

---

### 3. Tests

#### [MODIFY] [`src/storage/__tests__/fileAdapter.test.ts`](./src/storage/__tests__/fileAdapter.test.ts)

- Add a `describe('generateTimestampVaultFileName', ...)` block testing:
  1. Converts milliseconds to integer Unix seconds using `Math.floor` and appends `.vault` (e.g., `1_765_599_371_999` → `'1765599371.vault'`).
  2. Guarantees uniqueness when called within the same second as `previousFileName` (`previousFileName = '1765599371.vault'` at `1_765_599_371_250` → `'1765599372.vault'`).
  3. Ignores non-numeric `previousFileName` values (e.g., `'my-passwords.vault'`) and uses current Unix seconds cleanly.
- Add tests under `saveVaultFileWithPicker` verifying:
  1. `startIn` is forwarded to `showSaveFilePicker` when `existingHandle` is `null`.
  2. Retries cleanly without `startIn` if `showSaveFilePicker` throws a `TypeError`.

#### [MODIFY] [`src/__tests__/app.integration.test.tsx`](./src/__tests__/app.integration.test.tsx)

- Update the `showSaveFilePicker` mock to capture each `suggestedName` and return a fresh handle with `name: options.suggestedName`, storing saved content per filename so `showOpenFilePicker` opens the latest saved file.
- Update assertions in the end-to-end lifecycle test:
  1. Initial Create & Save calls `showSaveFilePicker` with a suggested filename matching `/^\d{10,}\.vault$/`.
  2. Clicking Save after adding an entry calls `showSaveFilePicker` a second time (does **not** overwrite the first handle in place) with a **new, distinct** timestamp filename matching `/^\d{10,}\.vault$/`.
  3. The workspace header reflects the new timestamp filename and clears `"Unsaved changes"`.
  4. Locking and reopening the latest saved timestamped file decrypts and restores the saved entry.
- Add an integration test covering the **fallback download mode** (no `showSaveFilePicker`):
  - Verifies saving triggers a download with `<unix-seconds>.vault`, and saving a second time produces a strictly different `<unix-seconds>.vault` filename.

---

### 4. Documentation

#### [MODIFY] [`README.md`](./README.md) & [`PLAN.md`](./PLAN.md)

- Update the browser file storage notes to describe saving each new vault state as a unique `<unix-timestamp-seconds>.vault` file rather than overwriting in place.

---

## Verification Plan

### Automated Verification
1. `npm test` — Run full Vitest suite (unit, component, hook, and integration tests) and confirm all tests pass.
2. `npm run typecheck` — Run `tsc --noEmit` to confirm strict TypeScript compliance.
3. `npm run build` — Confirm Vite production bundle compiles cleanly.

### Manual Browser Verification
1. **Chromium (File System Access API):**
   - Create a new vault → confirm save dialog pre-fills `<unix_seconds>.vault` → save.
   - Add an entry and click **Save** → confirm a new save dialog opens in the same directory pre-filled with a newer `<unix_seconds>.vault` filename (leaving the earlier file intact).
   - Confirm the header subtitle updates to the new filename and status reads `Saved as <unix_seconds>.vault`.
   - Lock and reopen the newly saved file → confirm entries decrypt and load properly.
2. **Fallback Download Mode (Safari / Firefox):**
   - Save a modified vault → confirm browser downloads `<unix_seconds>.vault`.
   - Modify and save again immediately → confirm a strictly newer unique `<unix_seconds>.vault` is downloaded.
