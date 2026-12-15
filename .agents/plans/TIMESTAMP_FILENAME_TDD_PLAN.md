# TDD Implementation Plan — Unique Unix Timestamp Filenames on Vault Save

> **Source Product Spec:** [TIMESTAMP_FILENAME_IMPLEMENTATION_PLAN.md](./TIMESTAMP_FILENAME_IMPLEMENTATION_PLAN.md) (kept intact as the natural-language specification)  
> **Methodology:** Strict Test-Driven Development (**Red → Green → Refactor**)

---

## 1. TDD Rules & Testing Strategy

Every vertical slice below follows the same loop:

1. **Red:** Write the smallest failing test(s) specifying one behavior from [TIMESTAMP_FILENAME_IMPLEMENTATION_PLAN.md](./TIMESTAMP_FILENAME_IMPLEMENTATION_PLAN.md). Run `npm test` and confirm the test fails for the expected reason.
2. **Green:** Write the minimum implementation required to make the test pass.
3. **Refactor:** Clean up duplication, naming, and types while keeping the entire suite green.

### Test Tooling & Conventions
- **Test Runner:** `vitest` (`npm test` / `npm run test:watch`)
- **UI & DOM Testing:** `@testing-library/react`, `@testing-library/user-event`, `@testing-library/jest-dom`, `jsdom`
- **Deterministic Clocks:** Pure helpers accept an explicit `nowMs` argument (defaulting to `Date.now()`) rather than reading hidden global mutable state; integration tests may spy on `Date.now` when asserting exact timestamp values or same-second uniqueness.
- **Real Cryptography in Integration Tests:** Keep real Web Crypto (`PBKDF2-SHA256` + `AES-256-GCM`) running in `app.integration.test.tsx` with `pbkdf2Iterations={1_000}`.
- **No Secrets in Web Storage:** Integration tests continue asserting `localStorage.length === 0` and `sessionStorage.length === 0` across create, save, lock, and unlock.
- **Backwards-Compatible Adapter Signatures:** Preserve existing positional parameters on `saveVaultFileWithPicker` and `saveVaultContent` so existing unit tests remain valid unless behavior intentionally changes.

---

## 2. Implementation Slices

### Slice 1: Pure Timestamp Filename Generator
**Goal:** Deterministic, stateless generator producing unique `<unix-seconds>.vault` filenames.  
**Files:** [`src/storage/fileAdapter.ts`](./src/storage/fileAdapter.ts), [`src/storage/__tests__/fileAdapter.test.ts`](./src/storage/__tests__/fileAdapter.test.ts)

- **Red (write failing tests first):**
  1. `generateTimestampVaultFileName(1_765_599_371_999)` truncates milliseconds via `Math.floor` and returns `'1765599371.vault'`.
  2. When called with `previousFileName = '1765599371.vault'` during the same second (`nowMs = 1_765_599_371_250`), returns `'1765599372.vault'` (strictly greater than the previous filename).
  3. When called with `previousFileName = '1765599375.vault'` and a clock value earlier than the previous timestamp (`nowMs = 1_765_599_371_000`), still bumps monotonically to `'1765599376.vault'`.
  4. Handles case-insensitive `.VAULT` suffix or bare numeric stem in `previousFileName` (e.g., `'1765599371.VAULT'`, `'1765599371'`) identically.
  5. Ignores non-numeric, empty, or nullish `previousFileName` values (e.g., `'my-passwords.vault'`, `''`, `null`, `undefined`) and returns current Unix seconds + `.vault`.
  6. Calling `generateTimestampVaultFileName()` with no arguments uses `Date.now()` and matches `/^\d{10,}\.vault$/`.
- **Green:** Implement and export `generateTimestampVaultFileName(nowMs = Date.now(), previousFileName?: string | null): string` in `src/storage/fileAdapter.ts`, delegating suffix formatting to `ensureVaultExtension`.
- **Refactor:** Extract timestamp-stem parsing into a small private helper if it improves readability; keep the function 100% pure with zero module-level mutable state.

---

### Slice 2: File System Access API `startIn` Directory Hint & Graceful Fallback
**Goal:** Allow new-file saves via `showSaveFilePicker` to default to the previously opened/saved file's directory without breaking browsers that reject `startIn`.  
**Files:** [`src/storage/fileAdapter.ts`](./src/storage/fileAdapter.ts), [`src/storage/__tests__/fileAdapter.test.ts`](./src/storage/__tests__/fileAdapter.test.ts)

- **Red (write failing tests first):**
  1. `saveVaultFileWithPicker(content, '1765599371', null, mockWin, previousHandle)` calls `showSaveFilePicker` with `{ suggestedName: '1765599371.vault', types: [...], startIn: previousHandle }`.
  2. When `startIn` is `null` or omitted, `showSaveFilePicker` options do **not** include a `startIn` property.
  3. If `showSaveFilePicker` throws a `TypeError` when `startIn` is supplied, `saveVaultFileWithPicker` retries once without `startIn`, writes the content, and returns the resulting `VaultFileRef`.
  4. If `showSaveFilePicker` rejects with `AbortError` (user cancels dialog), `saveVaultFileWithPicker` returns `null` immediately without retrying.
  5. `saveVaultContent(content, fileName, null, mockWin, previousHandle)` forwards `startIn` to `saveVaultFileWithPicker` when File System Access API is supported, and falls back cleanly to `downloadVaultFile` when unsupported.
- **Green:** Add `startIn?: FileSystemHandle | string` to `SaveFilePickerOptions` and wire optional `startIn?: FileSystemHandle | null = null` through `saveVaultFileWithPicker` and `saveVaultContent`.
- **Refactor:** Ensure picker invocation and error handling (`AbortError` vs. `TypeError` fallback) stay concise and readable.

---

### Slice 3: App Create & Save Flows — Unique Timestamp Files (File System Access API)
**Goal:** Both initial vault creation and every subsequent Save in `App.tsx` persist to a new unique `<unix-seconds>.vault` file instead of overwriting an existing file handle in place.  
**Files:** [`src/App.tsx`](./src/App.tsx), [`src/__tests__/app.integration.test.tsx`](./src/__tests__/app.integration.test.tsx)

- **Red (write failing tests first):**
  1. Update the end-to-end mock in `app.integration.test.tsx` so `showSaveFilePicker` records each call's options, mints a fresh handle whose `name` equals `options.suggestedName`, and stores saved content keyed by filename (with `showOpenFilePicker` returning the latest saved handle).
  2. **Create Vault:** Completing Create & Save calls `showSaveFilePicker` once with `suggestedName` matching `/^\d{10,}\.vault$/`, keeps the user's `vaultName` as the workspace heading (`<h1>`), and displays the timestamped filename in the workspace header subtitle.
  3. **Save New State (No In-Place Overwrite):** After adding an entry ("GitHub") and clicking **Save**:
     - `showSaveFilePicker` is called a **second** time (the first file handle's `createWritable` is **not** called again).
     - The second call passes `startIn` set to the first saved file handle and a `suggestedName` matching `/^\d{10,}\.vault$/` that is **strictly different** from the first saved filename (even when both saves occur within the same wall-clock second).
     - The workspace subtitle updates to the new timestamp filename, status displays `Saved as <newFileName>` (not `"Saved in place"`), `"Unsaved changes"` clears, and the `beforeunload` guard disables.
  4. **Cancelled Save Picker:** When `showSaveFilePicker` rejects with `AbortError` during Save, the vault remains marked dirty (`"Unsaved changes"` still shown) and the previous filename stays intact.
  5. **Round-Trip Reopen & Security Invariants:** Locking, reopening the latest saved timestamped file, failing with a wrong seed, and unlocking with the original seed restores the "GitHub" entry with zero `localStorage`/`sessionStorage` usage.
- **Green:**
  - In `src/App.tsx`, import `generateTimestampVaultFileName`.
  - In `handleVaultCreated`, generate `initialFileName = generateTimestampVaultFileName()` and pass it to `saveVaultContent(serialized, initialFileName, null)` while keeping `createEmptyVault(vaultName)`.
  - In `handleSaveVault`, compute `targetName = generateTimestampVaultFileName(Date.now(), state.fileRef?.fileName)`, call `saveVaultContent(serialized, targetName, null, undefined, state.fileRef?.handle ?? null)`, and set status to ``savedRef.handle ? `Saved as ${savedRef.fileName}` : `Downloaded ${savedRef.fileName}` ``.
- **Refactor:** Review `App.tsx` save/create error handling and status timeout cleanup for clarity and consistency.

---

### Slice 4: Fallback Download Flow Integration (Safari / Firefox / Mobile)
**Goal:** Verify browsers without File System Access API download a unique `<unix-seconds>.vault` file on creation and on every subsequent save.  
**Files:** [`src/__tests__/app.integration.test.tsx`](./src/__tests__/app.integration.test.tsx) (and [`src/App.tsx`](./src/App.tsx) if adjustments are needed)

- **Red (write failing tests first):**
  1. With `window.showOpenFilePicker` and `window.showSaveFilePicker` undefined and `URL.createObjectURL` / `URL.revokeObjectURL` + anchor click spied:
     - Creating a vault triggers a Blob download whose `anchor.download` matches `/^\d{10,}\.vault$/`.
     - Adding an entry and clicking **Save** triggers a second download with a strictly unique `<unix-seconds>.vault` filename (different from the creation filename even within the same second), updates the workspace filename subtitle, and shows `Downloaded <secondFileName>`.
     - Editing the entry and clicking **Save** again triggers a third strictly unique `<unix-seconds>.vault` download.
- **Green:** Verify `App.tsx` and `fileAdapter.ts` pass all fallback integration assertions cleanly (making minimal fixes if any edge case surfaces).
- **Refactor:** Deduplicate test helper setup in `app.integration.test.tsx` (e.g., helper for completing Create Vault seed confirmation).

---

### Slice 5: Documentation Sync
**Goal:** Keep project documentation aligned with the new snapshot-per-save filename behavior.  
**Files:** [`README.md`](./README.md), [`PLAN.md`](./PLAN.md)

- Update the Browser File Storage sections in `README.md` and `PLAN.md` to state that each save writes a new unique `<unix-timestamp-seconds>.vault` file (prompting in the same folder via `startIn` on Chromium, or downloading directly in fallback browsers) rather than overwriting the previous file in place.

---

## 3. Definition of Done (Traceability to `TIMESTAMP_FILENAME_IMPLEMENTATION_PLAN.md`)

- [ ] `npm test` passes all unit, adapter, component, hook, and integration tests (including new timestamp filename, `startIn`, File System Access API, and fallback download tests).
- [ ] `npm run typecheck` (`tsc --noEmit`) passes with zero errors.
- [ ] `npm run build` produces a clean production bundle in `dist/`.
- [ ] Every save produces a unique Unix-seconds `.vault` filename (`<seconds>.vault`) and never overwrites a previously opened/saved file handle in place.
- [ ] Rapid back-to-back saves within the same second still yield strictly unique timestamp filenames without mutable global state.
- [ ] Manual browser check confirms both Chromium (`showSaveFilePicker` with `suggestedName` + `startIn`) and fallback Blob download produce unique `<seconds>.vault` files that lock and reopen cleanly.
