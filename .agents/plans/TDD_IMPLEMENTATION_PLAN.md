# TDD Implementation Plan

> **Source Product Spec:** [PLAN.md](./PLAN.md) (kept intact as the natural-language specification)  
> **Methodology:** Strict Test-Driven Development (**Red → Green → Refactor**)

---

## 1. TDD Rules & Testing Strategy

Every vertical slice below follows the same loop:

1. **Red:** Write the smallest failing test(s) specifying one behavior from [PLAN.md](./PLAN.md). Run `npm test` and confirm the test fails for the expected reason.
2. **Green:** Write the minimum implementation required to make the test pass.
3. **Refactor:** Clean up duplication, naming, and types while keeping the entire suite green.

### Test Tooling & Conventions
- **Test Runner:** `vitest`
- **UI & DOM Testing:** `@testing-library/react`, `@testing-library/user-event`, `@testing-library/jest-dom`, `jsdom`
- **Web Crypto in Tests:** Ensure `src/test/setup.ts` exposes Node's `webcrypto` on `globalThis.crypto` when running under `jsdom` so real `AES-256-GCM` and `PBKDF2` run in all tests (never mock cryptography).
- **PBKDF2 Speed in Unit Tests:** `encryptVault` / `decryptVault` accept an optional `iterations` parameter defaulting to `600_000`. Fast unit tests can inject a lower count (e.g., `1_000`), while one dedicated test verifies the default `600_000` iterations is written to the vault header and round-trips successfully.
- **No Secrets in Web Storage:** Security tests explicitly assert `localStorage` and `sessionStorage` remain empty across the full lifecycle.

---

## 2. Implementation Slices

### Slice 0: Project & Test Harness Setup
**Goal:** Working Vite + React + TypeScript + Tailwind CSS + Vitest environment.

- **Setup tasks:**
  - Initialize `package.json`, Vite + React + TypeScript, Tailwind CSS, and `@scure/bip39`.
  - Install dev dependencies: `vitest`, `jsdom`, `@testing-library/react`, `@testing-library/user-event`, `@testing-library/jest-dom`.
  - Add `src/test/setup.ts` configuring `@testing-library/jest-dom` and ensuring `globalThis.crypto.subtle` uses Node's `webcrypto` under `jsdom`.
  - Add scripts: `"test": "vitest run"`, `"test:watch": "vitest"`, `"typecheck": "tsc --noEmit"`.
- **Verification:** A trivial smoke test verifying `crypto.subtle` is defined passes under `npm test`.

---

### Slice 1: Vault Types & Envelope Validation
**Files:** `src/types/vault.ts`, `src/crypto/envelope.ts`, `src/crypto/__tests__/envelope.test.ts`

- **Red (write failing tests first):**
  1. `createEmptyVault("Personal Vault")` returns a `VaultPayload` with `schemaVersion: 1`, `vaultName`, valid ISO `createdAt`/`updatedAt`, and `entries: []`.
  2. `parseVaultEnvelope(rawJson)` returns a typed `VaultEnvelope` for a valid v1 envelope.
  3. `parseVaultEnvelope` throws `VaultFormatError` for:
     - malformed JSON,
     - wrong `format` (not `"browser-vault"`),
     - unsupported `version` (e.g., `2`),
     - unsupported `kdf.algorithm` or invalid `kdf.iterations` (≤ 0),
     - unsupported `cipher.algorithm`,
     - missing `salt`, `iv`, or `ciphertext`.
  4. `serializeHeaderForAAD(envelope)` produces deterministic canonical bytes from header metadata (`format`, `version`, `kdf`, `cipher`) excluding `ciphertext`.
- **Green:** Define TypeScript interfaces (`VaultEnvelope`, `VaultPayload`, `VaultEntry`, `VaultFormatError`) and implement `createEmptyVault`, `parseVaultEnvelope`, and `serializeHeaderForAAD`.
- **Refactor:** Extract base64 encode/decode helpers (`src/crypto/encoding.ts`) with unit tests for binary round-trips.

---

### Slice 2: BIP-39 Seed Phrase Module
**Files:** `src/crypto/mnemonic.ts`, `src/crypto/__tests__/mnemonic.test.ts`

- **Red (write failing tests first):**
  1. `generateSeedPhrase()` returns exactly 12 space-separated lowercase English BIP-39 words.
  2. Calling `generateSeedPhrase()` twice produces two different phrases.
  3. `normalizeSeedPhrase("  Word1   WORD2\nWord3\t")` trims, lowercases, and collapses all whitespace to single spaces.
  4. `validateSeedPhrase(phrase)` returns `{ valid: true }` for a valid 12-word phrase (including messy whitespace/casing).
  5. `validateSeedPhrase` returns `{ valid: false, reason }` for:
     - wrong word count (e.g., 11 or 13 words),
     - unknown word not in BIP-39 wordlist (reports which word/index is invalid),
     - valid wordlist words with an invalid BIP-39 checksum.
  6. `pickVerificationIndices(12, 2)` returns 2 distinct 0-based indices within `[0, 11]` for the create-vault confirmation step.
- **Green:** Implement using `@scure/bip39` (`generateMnemonic`, `validateMnemonic`) and `wordlist` from `@scure/bip39/wordlists/english`.
- **Refactor:** Keep error reason codes strongly typed (`"word_count" | "unknown_words" | "invalid_checksum"`) for clean UI messaging.

---

### Slice 3: Vault Cryptography Engine (Web Crypto API)
**Files:** `src/crypto/vaultCrypto.ts`, `src/crypto/__tests__/vaultCrypto.test.ts`

- **Red (write failing tests first):**
  1. **Round-trip:** `encryptVault(payload, seed)` → `decryptVault(envelope, seed)` returns an identical `VaultPayload`, including Unicode characters (emoji, accented text, symbols).
  2. **Normalization:** Encrypting with lowercase seed and decrypting with uppercase/extra-whitespace seed succeeds.
  3. **Wrong seed:** Decrypting with a different valid 12-word seed throws `VaultDecryptionError`.
  4. **Fresh IV on every save:** Encrypting the same payload twice with the same seed produces distinct 12-byte IVs and distinct ciphertexts.
  5. **Fresh Salt on creation:** New vault encryption generates a random 32-byte salt; passing an existing salt (or rotating salt) works cleanly.
  6. **Tamper detection (ciphertext):** Flipping a single byte in `ciphertext` causes `decryptVault` to throw `VaultDecryptionError`.
  7. **Tamper detection (AAD header):** Modifying `version`, `format`, or `kdf.iterations` in the envelope without re-encrypting causes `decryptVault` to throw `VaultDecryptionError`.
  8. **Default KDF strength:** Encrypting with default options writes `kdf.algorithm = "PBKDF2-SHA256"` and `kdf.iterations = 600000`, and successfully decrypts back.
- **Green:** Implement `deriveKey(seed, salt, iterations)`, `encryptVault(payload, seed, options?)`, and `decryptVault(envelope, seed)` using `crypto.subtle` (`importKey`, `deriveKey`, `encrypt`, `decrypt` with `AES-GCM` and `additionalData`).
- **Refactor:** Ensure zero secret logging and clean separation between `VaultFormatError` and `VaultDecryptionError`.

---

### Slice 4: CSPRNG Password Generator
**Files:** `src/crypto/passwordGen.ts`, `src/crypto/__tests__/passwordGen.test.ts`

- **Red (write failing tests first):**
  1. Generates a string of the exact requested `length` (e.g., 8, 16, 32, 64).
  2. Respects enabled character sets (`lowercase`, `uppercase`, `digits`, `symbols`) — disabled sets never appear in the output.
  3. Guarantees at least one character from each enabled set when `length >= enabledSetCount`.
  4. Throws an error when `length < 1` or all character sets are disabled.
  5. Uses `crypto.getRandomValues` (verified via spy) and never calls `Math.random` (verified via spy).
  6. Repeated calls produce distinct passwords.
- **Green:** Implement rejection-sampled CSPRNG character selection + Fisher-Yates shuffle (using CSPRNG) so guaranteed characters are uniformly positioned.
- **Refactor:** Export default generator options (`length: 20`, all sets enabled) for UI reuse.

---

### Slice 5: Pure Vault State & Search Logic
**Files:** `src/state/vaultReducer.ts`, `src/state/searchEntries.ts`, `src/state/__tests__/vaultReducer.test.ts`, `src/state/__tests__/searchEntries.test.ts`

- **Red (write failing tests first):**
  1. `UNLOCK_VAULT`: stores decrypted `vault`, `seedPhrase`, `fileRef`, sets `status = "unlocked"`, `isDirty = false`.
  2. `ADD_ENTRY`: appends new entry with unique `id`, `createdAt`, `updatedAt`, updates `vault.updatedAt`, sets `isDirty = true`.
  3. `UPDATE_ENTRY`: updates target entry fields and `updatedAt`, preserves `createdAt`, sets `isDirty = true`.
  4. `DELETE_ENTRY`: removes entry by `id`, sets `isDirty = true`.
  5. `MARK_SAVED`: sets `isDirty = false` and optionally updates `fileRef`.
  6. `LOCK_VAULT`: resets `status = "locked"`, clears `vault = null`, `seedPhrase = null`, `fileRef = null`, `selectedEntryId = null`, `isDirty = false`.
  7. `searchEntries(entries, query)`:
     - empty/whitespace query returns all entries;
     - case-insensitive match across `title`, `username`, `url`, and `tags`;
     - does **not** accidentally leak/match on `password` field.
- **Green:** Implement pure reducer and search helper.
- **Refactor:** Extract immutable timestamp/ID injector parameters if helpful for deterministic tests.

---

### Slice 6: File I/O Adapter (File System Access API + Fallback)
**Files:** `src/storage/fileAdapter.ts`, `src/storage/__tests__/fileAdapter.test.ts`

- **Red (write failing tests first):**
  1. `supportsFileSystemAccess(win)` returns `true` when `showOpenFilePicker` and `showSaveFilePicker` exist, `false` otherwise.
  2. **Open (FS Access API):** Calls `showOpenFilePicker` with `.vault`/`.json` filter, reads file text, and returns `{ content, fileName, handle }`.
  3. **Open cancelled:** When picker rejects with `AbortError`, returns `null` cleanly instead of throwing.
  4. **Save in-place (FS Access API):** Given an existing `handle`, calls `createWritable()`, writes serialized content, and closes stream without opening a save picker.
  5. **Save as new file (FS Access API):** Without an existing `handle`, calls `showSaveFilePicker` with suggested `.vault` filename, writes content, and returns the new `handle`.
  6. **Fallback Open:** `readUploadedFile(file)` reads a standard `File` object and returns `{ content, fileName, handle: null }`.
  7. **Fallback Save:** `downloadVaultFile(content, fileName)` creates a `Blob` (`application/json`), triggers an anchor download with `.vault` filename, and revokes the object URL.
- **Green:** Implement `fileAdapter.ts` with dependency-injectable `window` / `document` references for clean unit testing.
- **Refactor:** Normalize `.vault` file extension enforcement on save.

---

### Slice 7: React UI Components (Component TDD)
Each component is built test-first with React Testing Library + `userEvent`.

#### 7a. Landing Screen (`Landing.tsx` + `Landing.test.tsx`)
- **Tests:** Renders "Create New Vault" and "Open Existing Vault" buttons; displays client-side/offline privacy notice; invokes `onCreate` and `onOpen` callbacks on click.

#### 7b. Create Vault Flow (`CreateVault.tsx` + `CreateVault.test.tsx`)
- **Tests:**
  - Displays a 12-word generated seed phrase and a vault name input (defaulting to `my-passwords.vault`).
  - Copy seed phrase button calls `navigator.clipboard.writeText`.
  - Confirmation step prompts for 2 specific word positions (e.g., Word #3 and Word #9).
  - Submit button stays disabled (or shows validation error) when confirmation words don't match.
  - Entering the matching words and submitting invokes `onVaultCreated` with the vault name and seed phrase.

#### 7c. Unlock Vault Flow (`UnlockVault.tsx` + `UnlockVault.test.tsx`)
- **Tests:**
  - Displays chosen `.vault` filename (or lets user select a file).
  - Shows inline checksum/word validation feedback as the user enters the seed phrase.
  - Disables Unlock until both a file and a syntactically valid 12-word phrase are provided.
  - Displays a clear error banner when decryption fails (wrong seed or corrupted file) without crashing.
  - Calls `onUnlocked` with decrypted vault payload on success.

#### 7d. Password Generator (`PasswordGenerator.tsx` + `PasswordGenerator.test.tsx`)
- **Tests:**
  - Displays a generated password on mount.
  - Changing length slider or toggling character sets regenerates a password matching the new constraints.
  - Clicking "Regenerate" generates a new password.
  - Clicking "Use Password" invokes `onSelect(password)`.

#### 7e. Entry Editor & Vault Workspace (`EntryEditor.tsx`, `VaultWorkspace.tsx` + tests)
- **Tests:**
  - Renders empty state when vault has no entries.
  - Adding an entry via form appends it to the list and shows the "Unsaved changes" badge.
  - Search input filters visible entries in real time by title/username/URL/tags.
  - Password field is masked (`type="password"` or bullets) by default; clicking "Show" reveals it and clicking "Hide" masks it again.
  - Copy username / copy password buttons write the respective values to `navigator.clipboard`.
  - Editing and deleting an entry updates the list and marks the vault dirty.
  - Clicking **Save** calls `onSave` and clears the unsaved badge once resolved.
  - Clicking **Lock** invokes `onLock`.

---

### Slice 8: End-to-End Integration & Security Hardening
**Files:** `src/__tests__/app.integration.test.tsx`, `src/hooks/useAutoLock.ts`, `src/hooks/__tests__/useAutoLock.test.ts`, `src/hooks/useClipboard.ts`, `src/hooks/__tests__/useClipboard.test.ts`, `index.html`

- **Red (write failing tests first):**
  1. **Full Lifecycle Integration Test (`app.integration.test.tsx`):**
     - Start on Landing → Create New Vault → confirm 2 seed words → save to mocked file handle → add an entry ("GitHub") → click Save → click Lock → verify Landing is shown → click Open Existing Vault (loading the saved `.vault` JSON) → try wrong seed (fails with error) → enter original seed (unlocks!) → verify "GitHub" entry and password are intact.
     - Assert `localStorage.length === 0` and `sessionStorage.length === 0` after unlock, save, and lock.
  2. **Auto-Lock Hook (`useAutoLock.test.ts` with `vi.useFakeTimers()`):**
     - Fires `onLock` after configured inactivity duration (e.g., 5 minutes).
     - User activity events (`mousemove`, `keydown`, `click`) reset the timer.
     - Does not fire when disabled (vault already locked).
  3. **Clipboard Auto-Clear Hook (`useClipboard.test.ts` with `vi.useFakeTimers()`):**
     - Writes secret to clipboard and clears it (`writeText("")`) after 30 seconds.
     - Cancels pending clear timer cleanly on unmount or subsequent copy.
  4. **Unsaved Changes Guard (`beforeunload` test):**
     - Registers `beforeunload` warning when `isDirty === true`; removes it when `isDirty === false` or vault is locked.
  5. **Strict CSP Check:**
     - Add `<meta http-equiv="Content-Security-Policy" content="default-src 'self'; connect-src 'none'; ...">` for production builds (via Vite plugin or `index.html` build transform so Vite HMR still works in dev).
- **Green:** Implement hooks, wire `App.tsx`, configure production CSP, and add `README.md`.
- **Refactor:** Audit `App.tsx` for clean state boundaries and verify zero console warnings during tests.

---

## 3. Definition of Done (Traceability to `PLAN.md`)

- [ ] `npm test` passes all unit, adapter, component, hook, and end-to-end integration tests.
- [ ] `npm run typecheck` (`tsc --noEmit`) passes with zero errors.
- [ ] `npm run build` produces a clean static bundle in `dist/`.
- [ ] All cryptographic invariants verified by tests (BIP-39 checksum, PBKDF2-SHA256 600k default, AES-256-GCM, unique IV per save, AAD tamper detection).
- [ ] Manual smoke check in browser with DevTools Network set to **Offline**: create vault, add entry, save `.vault` file, refresh page, reopen `.vault` with seed phrase, verify zero network requests.
