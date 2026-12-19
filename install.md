# Local Build & Installation Guide

This guide covers building and installing SeedVault locally as both an **offline Progressive Web App (PWA)** and a zero-permission **Manifest V3 browser extension**.

## Prerequisites

- **Node.js & npm:** Required for all builds. The helper scripts (`./build-pwa.sh`, `./build-extension.sh`, and `./run.sh`) automatically use `.tools/node/bin` if present and run `npm ci` when `node_modules` is missing.
- **Xcode (macOS only):** Required only for building and running the Safari extension wrapper project.

---

## Offline PWA (Local Build & Install)

### Build Only

```bash
./build-pwa.sh        # or: npm run build
```

This emits the self-contained static offline bundle into `dist/`, including `dist/sw.js` and `dist/manifest.webmanifest`.

### Build & Install Locally (Works After Stopping the Server)

> **Why `npm run dev` / `./run.sh` cannot be installed offline:** Vite's dev server serves live unbundled modules without a Service Worker, and the manifest link is stripped in dev mode to prevent broken offline installs. If you previously installed SeedVault from `http://localhost:5173`, uninstall it from your browser's apps manager first.

1. Build fresh production assets and serve them strictly on `http://localhost:4173`:
   ```bash
   ./build-pwa.sh --serve    # or: ./run.sh --pwa  /  npm run pwa
   ```
2. Open `http://localhost:4173` in a Chromium browser (Chrome, Edge, Brave, or Arc).
3. Wait until the status pill on the landing screen displays **Offline ready** (meaning `sw.js` has finished precaching the app shell).
4. Click the **Install** button in the address bar (or browser menu → *Install SeedVault*).
5. Stop the local server with `Ctrl+C`.
6. Launch the installed SeedVault app—it will open and work fully offline from its cache-first Service Worker.

### Updating a Locally Installed PWA

1. Run `./build-pwa.sh --serve` (or `npm run pwa`).
2. Reopen the installed SeedVault app.
3. When the update banner appears, click **Reload to update** (immediate reload is disabled while an unlocked vault has unsaved edits).
4. Wait until **Offline ready** reappears, then stop the server with `Ctrl+C`.

### Caveats

- **Keep site data for `http://localhost:4173`:** Clearing cookies/site data for that origin deletes the precached app shell; re-run `./build-pwa.sh --serve` to re-cache it.
- **Mobile/iOS & multi-device installs:** Local `http://localhost:4173` installs apply only to that machine and browser profile. For mobile, iOS/iPadOS, or multi-device access, host `dist/` over HTTPS (for example via GitHub Pages).

---

## Browser Extension (Local Build & Install)

### Build Commands

| Command | Equivalent npm script | Output |
| :--- | :--- | :--- |
| `./build-extension.sh` (or `all`) | `npm run build:ext && npm run ext:package` | `dist-ext/{chrome,firefox,safari}/` + zip archives |
| `./build-extension.sh chrome` | `npm run build:ext:chrome` | `dist-ext/chrome/` |
| `./build-extension.sh firefox` | `npm run build:ext:firefox` | `dist-ext/firefox/` |
| `./build-extension.sh safari` | `npm run build:ext:safari` | `dist-ext/safari/` |
| `./build-extension.sh safari-xcode` | `npm run ext:safari:xcode` | `safari/SeedVault/` Xcode project |

### Chrome / Edge / Brave / Arc

1. Build the Chrome target:
   ```bash
   ./build-extension.sh chrome
   ```
2. Open `chrome://extensions` (or `edge://extensions` / `brave://extensions`).
3. Enable **Developer mode**.
4. Click **Load unpacked** and select `dist-ext/chrome/`.
5. Click the SeedVault toolbar icon to open (or focus) the dedicated extension tab.

### Firefox

1. Build the Firefox target:
   ```bash
   ./build-extension.sh firefox
   ```
2. Open `about:debugging#/runtime/this-firefox`.
3. Click **Load Temporary Add-on…** and select `dist-ext/firefox/manifest.json`.
4. Click the SeedVault toolbar icon to open (or focus) the dedicated extension tab.

### Safari (macOS)

1. Generate the Xcode wrapper project (requires macOS + Xcode; optionally set `SAFARI_BUNDLE_ID=com.yourcompany.seedvault`):
   ```bash
   ./build-extension.sh safari-xcode
   ```
2. Open `safari/SeedVault/SeedVault.xcodeproj` in Xcode and run the macOS scheme.
3. In Safari, open **Settings → Advanced** and enable **Show features for web developers**.
4. Check **Develop → Allow Unsigned Extensions**.
5. Open **Safari → Settings → Extensions** and enable **SeedVault**.
6. Click the SeedVault toolbar icon to open (or focus) the `safari-web-extension://` tab.

### Updating a Local Extension

Rebuild with `./build-extension.sh <target>`, then:
- **Chrome / Edge / Brave / Arc:** Click **Reload** on the SeedVault card in `chrome://extensions`.
- **Firefox:** Click **Reload** on the temporary add-on in `about:debugging#/runtime/this-firefox`.
- **Safari:** Re-run the macOS scheme from Xcode.

For store packaging and Chrome Web Store, Firefox Add-ons (AMO), and Safari App Store submission checklists, see [docs/BROWSER_EXTENSIONS.md](./docs/BROWSER_EXTENSIONS.md).
