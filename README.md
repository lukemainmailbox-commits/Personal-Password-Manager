# SeedVault — Browser-Based Portable Password Manager (PoC)

A **100% client-side, zero-knowledge password manager** that stores encrypted credentials in a single portable `.vault` file unlocked by a **12-word BIP-39 seed phrase**.

- **Zero backend / zero accounts:** No servers, no cloud database, and no network requests (`connect-src 'none'` CSP in production builds).
- **Bring Your Own Cloud:** Save `.vault` files anywhere—Google Drive, iCloud Drive, Dropbox, OneDrive, USB drive, or local disk.
- **Native Web Crypto API:** `PBKDF2-HMAC-SHA256` (600,000 iterations, random 256-bit salt) + `AES-256-GCM` (fresh 96-bit IV on every save, canonical header bound as AAD).
- **BIP-39 Recovery Seed:** 128 bits of CSPRNG entropy with instant 4-bit checksum validation for typos.
- **Zero Web Storage:** Decrypted vault entries and seed phrases live strictly in React memory and are never written to `localStorage`, `sessionStorage`, or `IndexedDB`.
- **Versioned Timestamped Snapshots:** Every save writes a fresh `<unix-timestamp-seconds>.vault` file (with monotonic collision protection when saving within the same second) instead of overwriting in place, preserving cloud-sync version history.
- **Offline-First Installable PWA:** Cache-first Service Worker (`sw.js`) with a content-hashed app-shell cache (`seedvault-shell-<hash>`), landing-screen offline readiness status pill, and a safe update banner that prevents reload while unsaved edits exist.
- **Zero-Permission Browser Extensions (Chrome, Firefox & Safari):** Manifest V3 extensions (`"permissions": []`, `connect-src 'none'`) that open or focus a dedicated single extension tab on toolbar icon click.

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
| `npm run build:ext:chrome` | Build Chrome MV3 extension into `dist-ext/chrome/` |
| `npm run build:ext:firefox` | Build Firefox MV3 extension into `dist-ext/firefox/` |
| `npm run build:ext:safari` | Build Safari MV3 extension into `dist-ext/safari/` |
| `npm run build:ext` | Build Chrome, Firefox, and Safari MV3 extension bundles |
| `npm run ext:package` | Create Chrome, Firefox, and AMO source zip archives in `dist-ext/` |
| `npm run ext:safari:xcode` | Generate Safari Xcode wrapper project in `safari/` (macOS + Xcode) |
| `npm run preview` | Preview the built production bundle locally |
| `npm run pwa` | Build production bundle and serve locally on `http://localhost:4173` for offline PWA install/updates |

### Helper Shell Scripts

Each helper script automatically uses `.tools/node/bin` if present and runs `npm ci` when `node_modules` is missing.

| Script | Description |
| :--- | :--- |
| `./run.sh` | Start Vite development server (`./run.sh --pwa` builds and serves the offline PWA on `http://localhost:4173`) |
| `./test.sh [vitest-args...]` | Run full Vitest test suite (`./test.sh --watch` runs Vitest in watch mode; forwards extra arguments to Vitest) |
| `./build-pwa.sh` | Build production offline PWA bundle into `dist/` (`./build-pwa.sh --serve` builds and serves locally on `http://localhost:4173`) |
| `./build-extension.sh [target]` | Build extensions for `all` (default: Chrome, Firefox, and Safari bundles plus zip archives), `chrome`, `firefox`, `safari`, or `safari-xcode` |

## Browser File Storage Support

- **Chromium browsers (Chrome, Edge, Brave, Arc):** Uses the File System Access API (`showOpenFilePicker` / `showSaveFilePicker`) to write each saved vault state to a new unique `<unix-timestamp-seconds>.vault` file (prompting in the same folder via `startIn`) rather than overwriting the previous file in place, so OS cloud sync clients preserve versioned snapshots automatically.
- **Safari, Firefox, Mobile:** Falls back seamlessly to standard `<input type="file" accept=".vault,.json">` upload and direct Blob download of each new unique `<unix-timestamp-seconds>.vault` file.
- **Collision & WebKit safety:** Saving again within the same second monotonically increments the timestamp filename by 1 second, and Blob URL revocation is deferred (`1000ms`) so WebKit/Safari extension tabs finish reading downloads before cleanup.

## Security Features

- **Inactivity Auto-Lock:** Automatically locks the vault and clears decrypted state from memory after 5 minutes of inactivity.
- **Clipboard Hygiene:** Automatically clears copied passwords from the clipboard after 30 seconds.
- **Unsaved Changes Guard:** Prompts via `beforeunload` if there are unsaved changes while the vault is unlocked.
- **Tamper Detection:** Any modification to either the ciphertext or header metadata (`format`, `version`, `kdf`, `cipher`) fails AES-GCM authentication.
- **Secure Context Guard:** Detects missing Web Crypto APIs on insecure `http://` origins and blocks vault actions with clear HTTPS guidance.

## Publishing to GitHub Pages

SeedVault includes a ready-to-run workflow at [.github/workflows/deploy-pages.yml](.github/workflows/deploy-pages.yml) that typechecks, runs the test suite, builds a portable `dist/` bundle with relative `./` paths, and deploys to GitHub Pages.

1. Push this repository to GitHub (GitHub Pages is free on public repositories; private repositories require GitHub Pro, Team, or Enterprise).
2. In your GitHub repository, open **Settings → Pages** and set **Source** to **GitHub Actions**.
3. Push to `main` (or trigger **Deploy to GitHub Pages** manually from the **Actions** tab via `workflow_dispatch`).
4. Once deployed, open `https://<username>.github.io/<repo>/`.
   - *(Optional)* To use a custom domain, configure it in **Settings → Pages → Custom domain** and enable **Enforce HTTPS** so Web Crypto (`crypto.subtle`) and Service Worker registration remain enabled.

## Publishing to Any Static Host

`npm run build` outputs a self-contained static site into `dist/` using relative `./` URLs (`base: './'`), so the same build works on a root domain or any subpath without rebuilding:

- Upload the contents of `dist/` to **Cloudflare Pages**, **Netlify**, **Vercel**, **Amazon S3 / CloudFront**, or any HTTPS static file server.
- If your host requires an explicit subpath or root base, set `VITE_BASE_PATH` before building (e.g. `VITE_BASE_PATH=/my-vault/ npm run build`).
- Production builds inject a strict Content Security Policy (`connect-src 'none'`, `worker-src 'self'`, `manifest-src 'self'`) and emit a content-hashed `sw.js` app-shell cache (`seedvault-shell-<hash>`).

## Installing as an Offline PWA & Personal Cloud Storage Workflow

Once served over HTTPS (or `http://localhost:4173` via `npm run pwa` / `./run.sh --pwa`), SeedVault can be installed as a standalone offline app that continues to launch even when no local server is running:

### Installing Locally (Offline Without a Running Server)

> **Why `npm run dev` / `./run.sh` cannot be installed offline:** Vite's dev server serves live unbundled modules without a Service Worker, so the manifest link is stripped in dev mode to prevent broken offline installs. If you previously installed SeedVault from `http://localhost:5173`, uninstall it from your browser's apps manager first.

1. Run `./build-pwa.sh --serve` (or `npm run pwa` / `./run.sh --pwa`) to build fresh production assets and serve them strictly on `http://localhost:4173`.
2. Open `http://localhost:4173` and wait until the status pill on the landing screen displays **Offline ready** (meaning `sw.js` has precached the full app shell).
   - Landing status pill states: **Offline ready**, **Preparing offline mode...**, **Dev mode — use npm run pwa for offline install**, and **Offline mode unavailable**.
3. Install SeedVault from the browser's **Install** button (or menu → *Install SeedVault*).
4. Stop the local server (`Ctrl+C`). The installed SeedVault app will continue to launch and work fully offline from its cache-first Service Worker.

### Updating a Locally Installed PWA

1. Pull or make your changes and run `./build-pwa.sh --serve` (or `npm run pwa` / `./run.sh --pwa`).
2. Reopen the installed SeedVault app. Once the new Service Worker finishes installing, click **Reload to update** in the update banner (blocked while an unlocked vault has unsaved edits).
3. Wait for **Offline ready** and stop the server (`Ctrl+C`).

For a full step-by-step local setup guide covering both the offline PWA and browser extensions, see [install.md](./install.md).

### Storage & Hosting Caveats

- **Keep site data for `http://localhost:4173`:** Clearing cookies/site data for that origin wipes the browser's precached app shell, requiring `npm run pwa` to re-cache it.
- **Mobile/iOS & multi-device installs:** Local `http://localhost:4173` installs are scoped to that machine and browser profile. For mobile, iOS/iPadOS, or multi-device access, deploy `dist/` over HTTPS (for example via GitHub Pages above).

### Platform Notes & Cloud-Synced `.vault` Workflow

- **Desktop (Chrome, Edge, Brave, Arc):** Click the **Install** icon in the address bar (or browser menu → *Install SeedVault*). Store your `.vault` file inside an OS-synced cloud folder (iCloud Drive, Google Drive, Dropbox, or OneDrive) and open/save it directly with the File System Access picker. Every save writes a new timestamped `<unix-seconds>.vault` snapshot so cloud sync keeps automatic version history.
- **Mobile & Safari (iOS / iPadOS / Android):**
  - On iOS/iPadOS Safari: tap **Share → Add to Home Screen**.
  - On Android Chrome/Edge: tap **Menu → Install app**.
  - Use the native **Files** picker to load your `.vault` file from iCloud Drive, Google Drive, Dropbox, or OneDrive, and save exported `<unix-seconds>.vault` snapshots back to that synced folder.
- **Safe Updates & Zero Vault Caching:** The Service Worker only caches the static app shell (`index.html`, JS/CSS, manifest, icons) and never caches `.vault` contents. When a new version is deployed, an update banner lets you reload cleanly—and blocks immediate reload whenever an unlocked vault has unsaved edits.

## Browser Extensions (Chrome, Firefox & Safari)

SeedVault also builds into zero-permission **Manifest V3** browser extensions (`"permissions": []`, `connect-src 'none'`) that open or focus a dedicated single extension tab via `SEEDVAULT_FOCUS_PING` on toolbar icon click—requiring no `"tabs"`, `"storage"`, or host permissions while keeping file pickers, Blob downloads, auto-lock, and clipboard hygiene working across Chrome, Firefox, and Safari without popup dismissal.

```bash
# Using the helper script (builds all targets and creates zip archives)
./build-extension.sh

# Or using npm scripts directly
npm run build:ext
npm run ext:package
```

A GitHub Actions workflow at [.github/workflows/build-extensions.yml](.github/workflows/build-extensions.yml) runs typecheck, tests, extension builds, and archive packaging on `v*` tags or manual `workflow_dispatch`, uploading the Chrome, Firefox, and AMO source zip archives as artifacts.

See [docs/BROWSER_EXTENSIONS.md](./docs/BROWSER_EXTENSIONS.md) for local installation steps and Chrome Web Store, Firefox Add-ons (AMO), and Safari App Store submission checklists.

## Documentation

- [PRODCUCT_VISION.md](./PRODCUCT_VISION.md) — Product vision, architecture, cryptography, and vault format specification
- [install.md](./install.md) — Local build & installation guide for the offline PWA and browser extensions
- [docs/BROWSER_EXTENSIONS.md](./docs/BROWSER_EXTENSIONS.md) — Extension packaging and Chrome Web Store, Firefox AMO, and Safari App Store submission checklists
