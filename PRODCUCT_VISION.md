# Browser-Based Portable Password Manager — Proof of Concept Plan

## 1. Vision & Core Idea

Build a **zero-knowledge, browser-based password manager** inspired by KeePass:

- **Users own their data:** Passwords live in a single encrypted vault file (`.vault`) stored wherever the user wants (Google Drive, iCloud Drive, Dropbox, OneDrive, USB, or local disk).
- **Seed phrase access:** Instead of managing keyfiles or complex accounts, a vault is created and unlocked with a simple **12-word BIP-39 seed phrase**.
- **Zero backend:** Everything runs 100% client-side in the browser. The app is just static files—no servers, no user accounts, no cloud database.

---

## 2. Scope of the Proof of Concept (PoC)

### In Scope (MVP)
- Generate a new 12-word BIP-39 seed phrase and initialize an encrypted `.vault` file.
- Open an existing `.vault` file from local disk or a locally synced cloud folder (Google Drive, iCloud, Dropbox, OneDrive).
- Unlock the vault in memory using the 12-word seed phrase (with instant checksum validation for typos).
- View, search, add, edit, and delete password entries (title, username, password, URL, notes).
- Generate strong random passwords and one-click copy to clipboard.
- Re-encrypt and save each updated vault state to a new unique `<unix-timestamp-seconds>.vault` file (prompting in the same folder via `startIn` on Chromium, or downloading directly in fallback browsers) rather than overwriting the previous file in place.
- Manual lock + inactivity auto-lock that clears decrypted state from memory.

### Explicitly Out of Scope (Post-PoC)
- Direct Cloud Storage OAuth APIs (Google Drive / Dropbox / OneDrive direct browser integrations).
- Browser extension & automatic form autofill.
- Multi-device conflict merging (e.g., CRDTs or entry-level 3-way merge).
- KeePass `.kdbx` binary format compatibility / import-export.
- TOTP (2FA) codes, file attachments, and passkey storage.

---

## 3. Architecture Overview

```mermaid
flowchart LR
    User["User (12-word Seed Phrase)"] --> UI["Browser App (React + TS)"]
    UI --> Crypto["Crypto Engine (Web Crypto API + BIP-39)"]
    Crypto --> FileIO["File Adapter (File System Access API / Fallback)"]
    FileIO <--> Storage["User's Cloud-Synced Folder (Drive / iCloud / Dropbox / Local)"]
```

### Tech Stack
| Layer | Choice | Rationale |
| :--- | :--- | :--- |
| **Framework** | Vite + React + TypeScript | Fast setup, strict typing for vault schemas and crypto interfaces. |
| **Styling** | Tailwind CSS | Rapid, clean UI with minimal boilerplate. |
| **Seed Phrase** | `@scure/bip39` | Audited, lightweight, zero-dependency BIP-39 mnemonic generation & validation. |
| **Cryptography** | Native Web Crypto API (`crypto.subtle`) | Built into all modern browsers; no WASM setup needed for the PoC. |
| **File Storage** | File System Access API + `<input type="file">` / Blob fallback | Saves each version to a new unique `<unix-timestamp-seconds>.vault` file (with `startIn` directory hints in Chromium); universal download compatibility in Safari & Firefox. |
| **Testing** | Vitest | Unit tests for crypto round-trips, tamper detection, and vault serialization. |

---

## 4. Cryptography & Vault Format Design

### 4.1 Seed Phrase (Key Input)
- Standard **12-word BIP-39 English mnemonic** generated from 128 bits of CSPRNG entropy (`crypto.getRandomValues`).
- **Why BIP-39?**
  - 128 bits of entropy is cryptographically strong on its own.
  - Built-in 4-bit checksum immediately flags typos before attempting decryption.
  - Easy to write down on paper as a recovery backup and type on any device.
- *(Optional future enhancement)*: Support an optional user passphrase ("13th word" / BIP-39 passphrase) for plausible deniability or extra defense-in-depth.

### 4.2 Key Derivation & Encryption
1. **Normalize** the 12-word seed phrase (lowercase, single spaces, trimmed) and validate its BIP-39 checksum.
2. **Derive a 256-bit AES key** using `PBKDF2-HMAC-SHA256` (600,000 iterations) with a per-vault random 256-bit `salt` stored in the file header.
   - *Note:* Storing KDF parameters in the vault header makes it straightforward to upgrade to **Argon2id** later without breaking older vaults.
3. **Encrypt** the UTF-8 JSON vault payload using **AES-256-GCM**:
   - Generate a **fresh random 96-bit (12-byte) IV** on every single save (never reuse an IV with the same key).
   - Pass the serialized vault header (version, KDF metadata, cipher metadata) as **AAD (Additional Authenticated Data)** so any tampering with the header fails authentication.

### 4.3 Encrypted `.vault` File Format (Outer Envelope)
Human-inspectable JSON wrapper so the file format is transparent, versionable, and easy to debug during the PoC:

```json
{
  "format": "browser-vault",
  "version": 1,
  "kdf": {
    "algorithm": "PBKDF2-SHA256",
    "iterations": 600000,
    "salt": "<base64-32-bytes>"
  },
  "cipher": {
    "algorithm": "AES-256-GCM",
    "iv": "<base64-12-bytes>"
  },
  "ciphertext": "<base64-encrypted-payload-plus-auth-tag>"
}
```

### 4.4 Decrypted Vault Payload (Inner Schema)

```json
{
  "schemaVersion": 1,
  "vaultName": "Personal Vault",
  "createdAt": "2026-12-13T00:00:00.000Z",
  "updatedAt": "2026-12-13T00:00:00.000Z",
  "entries": [
    {
      "id": "uuid-v4",
      "title": "GitHub",
      "username": "user@example.com",
      "password": "generated-strong-password",
      "url": "https://github.com",
      "notes": "Recovery codes stored elsewhere",
      "tags": ["dev"],
      "createdAt": "2026-12-13T00:00:00.000Z",
      "updatedAt": "2026-12-13T00:00:00.000Z"
    }
  ]
}
```

---

## 5. Cloud Storage & File Persistence Strategy

### PoC Approach: "Bring Your Own Cloud" via OS Sync Folders
Most cloud storage providers (Google Drive, iCloud Drive, Dropbox, OneDrive) mount as normal folders on desktop and mobile OSes.

- **Primary Path (Chromium — Chrome, Edge, Brave, Arc):**
  - Use the **File System Access API** (`window.showOpenFilePicker`, `window.showSaveFilePicker`).
  - Every save writes a new unique `<unix-timestamp-seconds>.vault` file rather than overwriting the previous file in place, passing the previous `FileSystemFileHandle` as `startIn` so the save dialog opens in the same folder and the OS cloud client syncs each snapshot automatically.
- **Fallback Path (Safari, Firefox, Mobile):**
  - Open via standard `<input type="file" accept=".vault,.json">`.
  - Save by triggering a direct Blob download of a new unique `<unix-timestamp-seconds>.vault` file (preserving earlier snapshots).

### Post-PoC Upgrade Path
Add optional, client-side **OAuth PKCE connectors** directly from the browser to Google Drive API, Dropbox API, or OneDrive Graph API so users on devices without desktop sync apps can open/save straight from the cloud.

---

## 6. Core User Flows & UI Screens

1. **Landing Screen**
   - Two primary actions: **Create New Vault** or **Open Existing Vault**.
   - Clear indicator: *"100% offline in your browser. Your seed phrase and passwords never leave this device."*

2. **Create Vault Flow**
   - Enter a vault name (e.g., `my-passwords.vault`).
   - Display a newly generated 12-word seed phrase with a copy button and a warning to write it down safely.
   - Simple confirmation step (e.g., ask the user to re-enter 2 random words from the phrase) before saving the initial encrypted file.

3. **Unlock Vault Flow**
   - Select/drop a `.vault` file (displays filename and format status).
   - Enter the 12-word seed phrase (single textarea or 12 inputs with word validation).
   - Decrypt in memory; show clear error on wrong seed or corrupted file.

4. **Vault Workspace**
   - **Top bar:** Vault name, unsaved changes badge, **Save** button, **Lock** button.
   - **Sidebar / List:** Real-time search bar (matches title, username, URL, tags) + "+ New Entry" button.
   - **Detail / Editor panel:**
     - View mode with masked password, toggle visibility, and copy buttons (username, password).
     - Built-in password generator (length slider + character set toggles using `crypto.getRandomValues`).
     - Edit / Delete actions.

---

## 7. Proposed Project Structure

```text
password-manager-poc/
├── index.html
├── package.json
├── tsconfig.json
├── vite.config.ts
└── src/
    ├── main.tsx
    ├── App.tsx
    ├── types/
    │   └── vault.ts          # Envelope, VaultPayload, VaultEntry TypeScript types
    ├── crypto/
    │   ├── mnemonic.ts       # BIP-39 generate, normalize, validate
    │   ├── vaultCrypto.ts    # PBKDF2 key derivation + AES-256-GCM encrypt/decrypt
    │   └── passwordGen.ts    # CSPRNG password generator
    ├── storage/
    │   └── fileAdapter.ts    # File System Access API + upload/download fallback
    ├── components/
    │   ├── Landing.tsx
    │   ├── CreateVault.tsx
    │   ├── UnlockVault.tsx
    │   ├── VaultWorkspace.tsx
    │   ├── EntryEditor.tsx
    │   └── PasswordGenerator.tsx
    └── crypto/__tests__/
        └── vaultCrypto.test.ts
```

---

## 8. Implementation Milestones

| Phase | Deliverable | Key Verification |
| :--- | :--- | :--- |
| **Phase 1: Scaffold & Crypto Core** | Initialize Vite + React + TS project; implement `mnemonic.ts`, `vaultCrypto.ts`, and `passwordGen.ts`. | Unit tests pass: encrypt/decrypt round-trip, wrong seed fails, tampered ciphertext/header fails, IV changes on every save. |
| **Phase 2: File Adapter** | Implement `fileAdapter.ts` supporting both File System Access API and fallback file upload/download. | Can save a `.vault` file to disk, reload the browser, reopen it, edit, and save back cleanly. |
| **Phase 3: Vault UI** | Build Landing, Create Vault, Unlock Vault, Workspace, Entry Editor, and Password Generator screens. | End-to-end manual walkthrough of creating, populating, locking, reopening, and modifying a vault. |
| **Phase 4: Hardening & Polish** | Add unsaved-changes `beforeunload` warning, inactivity auto-lock timer, strict CSP meta tag, and README. | App works completely offline (airplane mode / network disabled in DevTools) with zero network requests. |

---

## 9. Security Considerations & Known PoC Tradeoffs

- **Strict Content Security Policy (CSP):** Set `connect-src 'none'` in production builds so the browser guarantees the app cannot exfiltrate data over the network.
- **No `localStorage` / `sessionStorage` for secrets:** Decrypted entries and derived `CryptoKey`s stay strictly in React/JS memory and are discarded on lock or tab close.
- **Clipboard hygiene:** Optionally clear copied passwords after 30 seconds while the tab remains focused.
- **Known PoC Limitations (to address before production):**
  - *Cloud sync conflicts:* Editing the same `.vault` file on two devices while offline can cause a cloud provider to create a conflicted copy. Future versions should detect file modification timestamps/hashes before overwriting and support entry-level merging.
  - *JavaScript memory:* JS cannot reliably zero out strings in RAM; lock/close relies on garbage collection.
  - *Distribution trust:* Hosting on a web domain requires users to trust the served JS bundle. Long-term mitigation: open-source reproducible builds, PWA offline caching, or a downloadable single-file HTML build.
