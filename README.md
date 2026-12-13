# SeedVault — Browser-Based Portable Password Manager (PoC)

A **100% client-side, zero-knowledge password manager** that stores encrypted credentials in a single portable `.vault` file unlocked by a **12-word BIP-39 seed phrase**.

- **Zero backend / zero accounts:** No servers, no cloud database, and no network requests (`connect-src 'none'` CSP in production builds).
- **Bring Your Own Cloud:** Save `.vault` files anywhere—Google Drive, iCloud Drive, Dropbox, OneDrive, USB drive, or local disk.
- **Native Web Crypto API:** `PBKDF2-HMAC-SHA256` (600,000 iterations, random 256-bit salt) + `AES-256-GCM` (fresh 96-bit IV on every save, canonical header bound as AAD).
- **BIP-39 Recovery Seed:** 128 bits of CSPRNG entropy with instant 4-bit checksum validation for typos.
- **Zero Web Storage:** Decrypted vault entries and seed phrases live strictly in React memory and are never written to `localStorage`, `sessionStorage`, or `IndexedDB`.

## Getting Started

```bash
npm install
npm run dev
```

## Scripts

| Command | Description |
| :--- | :--- |
| `npm run dev` | Start Vite development server |
| `npm test` | Run full Vitest unit, component, hook, and integration test suite |
| `npm run test:watch` | Run Vitest in watch mode |
| `npm run typecheck` | Run TypeScript strict type checking (`tsc --noEmit`) |
| `npm run build` | Build production static bundle into `dist/` (with strict CSP meta tag) |
| `npm run preview` | Preview the built production bundle locally |

## Browser File Storage Support

- **Chromium browsers (Chrome, Edge, Brave, Arc):** Uses the File System Access API (`showOpenFilePicker` / `showSaveFilePicker`) to write each saved vault state to a new unique `<unix-timestamp-seconds>.vault` file (prompting in the same folder via `startIn`) rather than overwriting the previous file in place, so OS cloud sync clients preserve versioned snapshots automatically.
- **Safari, Firefox, Mobile:** Falls back seamlessly to standard `<input type="file" accept=".vault,.json">` upload and direct Blob download of each new unique `<unix-timestamp-seconds>.vault` file.

## Security Features

- **Inactivity Auto-Lock:** Automatically locks the vault and clears decrypted state from memory after 5 minutes of inactivity.
- **Clipboard Hygiene:** Automatically clears copied passwords from the clipboard after 30 seconds.
- **Unsaved Changes Guard:** Prompts via `beforeunload` if there are unsaved changes while the vault is unlocked.
- **Tamper Detection:** Any modification to either the ciphertext or header metadata (`format`, `version`, `kdf`, `cipher`) fails AES-GCM authentication.

See [PLAN.md](./PLAN.md) and [TDD_IMPLEMENTATION_PLAN.md](./TDD_IMPLEMENTATION_PLAN.md) for the full design specification and TDD slice plan.
