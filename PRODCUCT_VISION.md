# SeedVault — Product Vision & Architecture

## 1. Vision & Core Idea

Build a **zero-knowledge, portable password manager** inspired by KeePass:

- **Users own their data:** Passwords live in a single encrypted vault file (`.vault`) stored wherever the user wants (Google Drive, iCloud Drive, Dropbox, OneDrive, USB, or local disk).
- **Seed phrase access:** Instead of managing keyfiles or complex accounts, a vault is created and unlocked with a simple **12-word BIP-39 seed phrase**.
- **Zero backend:** Everything runs 100% client-side. The app is just static files—no servers, no user accounts, no cloud database.
- **Multi-surface offline distribution:** A single codebase builds a static web app, an installable offline-first PWA, and zero-permission Manifest V3 browser extensions for Chrome, Firefox, and Safari.

---

## 2. Scope

### Implemented Capabilities
- Generate a new 12-word BIP-39 seed phrase and initialize an encrypted `.vault` file.
- Open an existing `.vault` file from local disk or a locally synced cloud folder (Google Drive, iCloud, Dropbox, OneDrive).
- Unlock the vault in memory using the 12-word seed phrase (with instant checksum validation for typos).
- View, search, add, edit, and delete password entries (title, username, password, URL, notes, tags).
- Generate strong random passwords and one-click copy to clipboard.
- Re-encrypt and save each updated vault state to a new unique `<unix-timestamp-seconds>.vault` file (with monotonic collision protection when saving within the same second, prompting in the same folder via `startIn` on Chromium, or downloading directly with deferred Blob URL revocation in fallback browsers) rather than overwriting the previous file in place.
- Manual lock plus client-side hardening guards: 5-minute inactivity auto-lock, 30-second clipboard auto-clear for copied secrets, `beforeunload` unsaved-changes guard, Secure Context (`crypto.subtle`) detection blocking vault actions on insecure HTTP origins, and strict production CSP (`connect-src 'none'`).
- Static hosting & offline-first PWA: relative `./` production bundle, GitHub Pages CI deployment, cache-first Service Worker (`sw.js`) with content-hashed shell cache (`seedvault-shell-<hash>`), dev-mode manifest stripping guard (`pwaDevGuardPlugin`), landing offline readiness status pill, and safe in-app `UpdateBanner` (blocks reload while an unlocked vault has unsaved edits).
- Zero-permission Manifest V3 browser extensions for Chrome, Firefox, and Safari (`"permissions": []`, `connect-src 'none'`), dedicated single-tab focus/reuse via `SEEDVAULT_FOCUS_PING`, store zip packaging (including AMO source archive), Safari Xcode wrapper generator, and GitHub Actions release workflow.

### Out of Scope / Post-PoC Roadmap
- Direct Cloud Storage OAuth APIs (Google Drive / Dropbox / OneDrive direct browser integrations).
- Automatic webpage form autofill (content scripts / host permissions — intentionally omitted to keep browser extensions zero-permission).
- Multi-device conflict merging (e.g., CRDTs or entry-level 3-way merge).
- KeePass `.kdbx` binary format compatibility / import-export.
- TOTP (2FA) codes, file attachments, and passkey storage.
- Optional BIP-39 passphrase ("13th word") and future KDF upgrade to Argon2id.

---

## 3. Architecture Overview

```mermaid
flowchart LR
    Web["Static Web Host (HTTPS / GitHub Pages)"] --> UI
    PWA["Offline-First PWA (sw.js app-shell cache)"] --> UI
    Ext["MV3 Extension Tab (background.ts + tabBridge.ts)"] --> UI
    User["User (12-word Seed Phrase)"] --> UI["SeedVault App (React + TS)"]
    UI --> Crypto["Crypto Engine (Web Crypto API + BIP-39)"]
    Crypto --> FileIO["File Adapter (File System Access API / Fallback)"]
    FileIO <--> Storage["Cloud-Synced Folder / Local Disk (.vault)"]
```

### Tech Stack
| Layer | Choice | Rationale |
| :--- | :--- | :--- |
| **Framework** | Vite 6 + React 19 + TypeScript (strict) | Fast builds and strict typing for vault schemas, crypto, PWA, and extension surfaces. |
| **Styling & Icons** | Tailwind CSS v4 + `lucide-react` | Clean, responsive UI with minimal boilerplate. |
| **Seed Phrase** | `@scure/bip39` | Audited, lightweight, zero-dependency BIP-39 mnemonic generation & validation. |
| **Cryptography** | Native Web Crypto API (`crypto.subtle`) | Built into all modern browsers; zero WASM dependency. |
| **File Storage** | File System Access API (`startIn`) + `<input type="file">` / deferred-revoke Blob fallback | Saves each version to a monotonic `<unix-timestamp-seconds>.vault` file; universal download compatibility across Safari, Firefox, and extension tabs. |
| **Offline PWA** | Custom Vite plugins (`vite/pwaPlugin.ts`) + `src/pwa/registerSw.ts` + `usePwaUpdate` + `UpdateBanner` | Content-hashed cache-first `sw.js`, dev-mode manifest guard, live offline readiness status, and safe update prompts. |
| **Browser Extensions** | Custom Vite MV3 plugins (`vite/extensionPlugin.ts`, `vite/extensionManifest.ts`) + `scripts/package-extensions.mjs` + `scripts/build-safari-xcode.sh` | Zero-permission Chrome, Firefox, and Safari MV3 builds, store/AMO source zips, and macOS/iOS Xcode wrapper generation. |
| **Testing & CI** | Vitest + Testing Library (`jsdom`) + GitHub Actions (`deploy-pages.yml`, `build-extensions.yml`) | Automated typecheck, unit/hook/component/integration tests, GitHub Pages deploys, and tagged extension artifact builds. |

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

## 5. Cloud Storage, File Persistence & Offline Distribution Strategy

### "Bring Your Own Cloud" via OS Sync Folders
Most cloud storage providers (Google Drive, iCloud Drive, Dropbox, OneDrive) mount as normal folders on desktop and mobile OSes.

- **Primary Path (Chromium — Chrome, Edge, Brave, Arc):**
  - Use the **File System Access API** (`window.showOpenFilePicker`, `window.showSaveFilePicker`).
  - Every save writes a new unique `<unix-timestamp-seconds>.vault` file rather than overwriting the previous file in place, passing the previous `FileSystemFileHandle` as `startIn` so the save dialog opens in the same folder and the OS cloud client syncs each snapshot automatically.
- **Fallback Path (Safari, Firefox, Mobile):**
  - Open via standard `<input type="file" accept=".vault,.json">`.
  - Save by triggering a direct Blob download of a new unique `<unix-timestamp-seconds>.vault` file (preserving earlier snapshots).
- **Collision & WebKit Safety:**
  - If a save occurs within the same second as the currently loaded timestamped file, the filename increments monotonically by 1 second so snapshots never collide.
  - Blob object URL revocation is deferred (`1000ms`) so WebKit/Safari extension tabs finish reading downloads before cleanup.

### Offline PWA Distribution
- Production builds (`npm run build` / `./build-pwa.sh`) emit a self-contained static bundle using relative `./` URLs (`base: './'`) for HTTPS hosts such as GitHub Pages, Cloudflare Pages, Netlify, Vercel, or S3.
- For local offline installation without a running server, `npm run pwa` / `./build-pwa.sh --serve` / `./run.sh --pwa` build and serve strictly on `http://localhost:4173`.
- The generated Service Worker (`sw.js`) precaches only the static app shell (`seedvault-shell-<hash>`) and **never** caches `.vault` files. In dev mode, `pwaDevGuardPlugin` strips the manifest link so browsers do not install a broken dev-server PWA.
- Updates are surfaced through `UpdateBanner`, which blocks immediate reload while an unlocked vault has unsaved edits.

### Browser Extension Distribution
- The same app builds into zero-permission **Manifest V3** extensions for Chrome, Firefox, and Safari (`"permissions": []`, `connect-src 'none'`), avoiding popup dismissal and eliminating host/storage permissions.
- Clicking the toolbar icon opens or focuses a dedicated single extension tab via `SEEDVAULT_FOCUS_PING`.
- `./build-extension.sh` (or `npm run build:ext && npm run ext:package`) produces Chrome, Firefox, and Safari bundles plus store zip archives (including an AMO source archive), while `npm run ext:safari:xcode` generates the Safari Xcode wrapper project.

### Post-PoC Upgrade Path
Add optional, client-side **OAuth PKCE connectors** directly from the browser to Google Drive API, Dropbox API, or OneDrive Graph API so users on devices without desktop sync apps can open/save straight from the cloud.

---

## 6. Core User Flows & UI Screens

1. **Landing Screen**
   - Two primary actions: **Create New Vault** or **Open Existing Vault** (disabled with a clear alert if Web Crypto is unavailable outside a Secure Context / HTTPS).
   - Clear indicator: *"100% offline in your browser. Your seed phrase and passwords never leave this device."*
   - Offline readiness status pill reflecting Service Worker state (**Offline ready**, **Preparing offline mode...**, dev-mode notice, or **Offline mode unavailable**).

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

5. **In-App Update Flow (`UpdateBanner`)**
   - Displays when a new Service Worker version finishes installing and waits to activate.
   - Allows immediate reload when locked or clean; disables **Reload to update** while an unlocked vault has unsaved edits to prevent data loss.

6. **Browser Extension Launch Flow**
   - Clicking the toolbar icon sends `SEEDVAULT_FOCUS_PING` to locate and focus an existing SeedVault extension tab/window, or opens a new extension tab if none exists.
   - Service Worker registration is skipped automatically on non-HTTP extension protocols (`chrome-extension://`, `moz-extension://`, `safari-web-extension://`).

---

## 7. Project Structure

```text
password-manager-poc/
├── .github/workflows/
│   ├── deploy-pages.yml      # Typecheck, test, build, and deploy dist/ to GitHub Pages
│   └── build-extensions.yml  # Build and upload MV3 extension zip archives on v* tags
├── docs/
│   └── BROWSER_EXTENSIONS.md # Extension install & store submission checklists
├── extension/
│   ├── background.ts         # MV3 toolbar icon launcher (open/focus tab)
│   └── icons/                # Extension PNG icons (16–512px)
├── public/
│   ├── .nojekyll
│   ├── favicon.svg
│   ├── manifest.webmanifest
│   └── icons/                # PWA icons (192, 512, maskable-512)
├── scripts/
│   ├── package-extensions.mjs    # Creates Chrome, Firefox, and AMO source zip archives
│   ├── package-extensions.d.mts
│   └── build-safari-xcode.sh     # Generates Safari Xcode wrapper project
├── vite/
│   ├── pwaPlugin.ts          # Dev manifest guard + content-hashed sw.js emitter
│   ├── extensionManifest.ts  # Target-specific zero-permission MV3 manifest builder
│   └── extensionPlugin.ts    # Bundles extension pages, background worker, and icons
├── build-pwa.sh              # Helper script to build or build+serve the offline PWA
├── build-extension.sh        # Helper script to build/package extension targets
├── run.sh                    # Helper script for dev server (--pwa for offline preview)
├── install.md                # Local build & install guide (PWA + extensions)
├── index.html
├── package.json
├── tsconfig.json
├── vite.config.ts
└── src/
    ├── main.tsx
    ├── App.tsx
    ├── types/
    │   └── vault.ts          # Envelope, VaultPayload, VaultEntry types & error classes
    ├── crypto/
    │   ├── encoding.ts       # Base64 encoding/decoding helpers
    │   ├── envelope.ts       # Vault creation, envelope parsing, canonical AAD serialization
    │   ├── mnemonic.ts       # BIP-39 generate, normalize, validate, verification indices
    │   ├── vaultCrypto.ts    # Web Crypto guard, PBKDF2 derivation, AES-256-GCM encrypt/decrypt
    │   ├── passwordGen.ts    # CSPRNG password generator
    │   └── __tests__/
    ├── storage/
    │   ├── fileAdapter.ts    # File System Access API, timestamp naming, deferred-revoke fallback
    │   └── __tests__/
    ├── state/
    │   ├── vaultReducer.ts   # In-memory vault state machine
    │   ├── searchEntries.ts  # Client-side entry search filter
    │   └── __tests__/
    ├── hooks/
    │   ├── useAutoLock.ts            # 5-minute inactivity auto-lock timer
    │   ├── useClipboard.ts           # Clipboard copy with 30-second secret auto-clear
    │   ├── useUnsavedChangesGuard.ts # beforeunload guard for dirty vaults
    │   ├── usePwaUpdate.ts           # Offline status & Service Worker update state
    │   └── __tests__/
    ├── pwa/
    │   ├── registerSw.ts     # HTTP/HTTPS-scoped SW registration & lifecycle events
    │   └── __tests__/
    ├── extension/
    │   ├── browserApi.ts     # Minimal cross-browser MV3 runtime/tabs/windows wrapper
    │   ├── tabBridge.ts      # SEEDVAULT_FOCUS_PING responder inside extension tab
    │   └── __tests__/
    ├── components/
    │   ├── Landing.tsx
    │   ├── CreateVault.tsx
    │   ├── UnlockVault.tsx
    │   ├── VaultWorkspace.tsx
    │   ├── EntryEditor.tsx
    │   ├── PasswordGenerator.tsx
    │   ├── UpdateBanner.tsx
    │   └── __tests__/
    └── __tests__/
        └── app.integration.test.tsx
```

---

## 8. Delivery Status & Roadmap

| Phase | Deliverable | Status & Verification |
| :--- | :--- | :--- |
| **Phase 1: Scaffold & Crypto Core** | Vite + React + TS project; `encoding.ts`, `envelope.ts`, `mnemonic.ts`, `vaultCrypto.ts`, `passwordGen.ts`. | **Completed** — unit tests cover round-trips, wrong seed, tampered ciphertext/header, and unique IVs. |
| **Phase 2: File Adapter** | `fileAdapter.ts` supporting File System Access API and fallback file upload/download. | **Completed** — tested for picker, cancel/error paths, and upload/download fallback. |
| **Phase 3: Vault UI** | Landing, Create Vault, Unlock Vault, Workspace, Entry Editor, and Password Generator screens. | **Completed** — component and integration tests cover full vault lifecycle. |
| **Phase 4: Hardening & Polish** | `beforeunload` guard, 5-minute auto-lock, 30-second clipboard clear, Secure Context guard, strict CSP (`connect-src 'none'`). | **Completed** — hook tests and production CSP injection verified. |
| **Phase 5: Timestamped Snapshot Versioning** | Monotonic `<unix-timestamp-seconds>.vault` saves with `startIn` folder hint and Safari-safe deferred Blob revocation. | **Completed** — prevents overwrites and same-second collisions while preserving cloud-sync history. |
| **Phase 6: Static Publishing & Offline-First PWA** | Relative `./` builds, GitHub Pages workflow, content-hashed `sw.js`, dev-mode manifest guard, offline status pill, safe `UpdateBanner`, local `npm run pwa` / `./build-pwa.sh`. | **Completed** — caches only the app shell and blocks reload while unsaved edits exist. |
| **Phase 7: Zero-Permission MV3 Browser Extensions** | Chrome, Firefox, and Safari targets, single-tab focus bridge (`SEEDVAULT_FOCUS_PING`), store zip & AMO source packaging, Safari Xcode wrapper script, `./build-extension.sh`, CI release workflow, and store checklists. | **Completed** — zero requested permissions across all three browsers with `connect-src 'none'`. |

---

## 9. Security Considerations & Known Tradeoffs

- **Strict Content Security Policy (CSP):** Both production web builds (`worker-src 'self'`, `manifest-src 'self'`, `connect-src 'none'`) and extension pages (`connect-src 'none'`) block outbound network requests at the browser level.
- **Zero Extension Permissions:** Chrome, Firefox, and Safari MV3 manifests declare `"permissions": []` and no host permissions, and Firefox declares `data_collection_permissions.required: ["none"]`.
- **Zero Web Storage & Zero `.vault` Caching:** Decrypted entries and seed phrases stay strictly in React/JS memory and are discarded on lock or tab close. The Service Worker only caches the static app shell and never caches `.vault` contents.
- **Secure Context Guard & Safe Updates:** Vault creation/unlock is blocked when `crypto.subtle` is unavailable (insecure HTTP origins), and `UpdateBanner` disables immediate reload whenever an unlocked vault has unsaved edits.
- **Clipboard Hygiene:** Copied passwords are automatically cleared from the clipboard after 30 seconds (best-effort while focused).
- **Known Limitations (to address before production):**
  - *Cloud sync conflicts:* Editing the same `.vault` file on two devices while offline creates separate timestamped snapshots rather than merging entries. Future versions can support entry-level diff/merge.
  - *JavaScript memory:* JS cannot reliably zero out strings in RAM; lock/close relies on garbage collection.
  - *Distribution trust:* Mitigated today by offline PWA app-shell caching, zero-permission MV3 extensions, and reproducible AMO source archives; future enhancements include cryptographic release attestation and a downloadable single-file HTML build.
