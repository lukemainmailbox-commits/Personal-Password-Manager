# Web Publishing & Offline PWA Implementation Plan

## Goal

Update SeedVault so it builds as a portable, full-offline Progressive Web App (PWA) and deploys automatically to GitHub Pages via GitHub Actions, enabling personal web hosting while keeping encrypted `.vault` files in the user's own cloud storage.

---

## Scope

### In Scope
- **Portable static build:** Configure Vite with relative asset paths (`base: './'`, overrideable via `VITE_BASE_PATH`) so `dist/` works identically on GitHub Pages project subpaths (`https://<user>.github.io/<repo>/`), custom domains, or any static host.
- **Full offline PWA:**
  - Web App Manifest (`public/manifest.webmanifest`) and icon set (`public/favicon.svg`, `public/icons/icon-192.png`, `public/icons/icon-512.png`, `public/icons/icon-maskable-512.png`) with `<link>` and `<meta>` tags in `index.html`.
  - Zero-dependency Vite build plugin (`vite/pwaPlugin.ts`) that emits a minimal, auditable `sw.js` precaching the built app shell with a content-hashed cache version and automatic cleanup of old caches.
  - Client-side Service Worker registration (`src/pwa/registerSw.ts`) and non-destructive update banner (`src/hooks/usePwaUpdate.ts`, `src/components/UpdateBanner.tsx`) that never force-reloads an unlocked/unsaved vault.
- **Web security & hosting hygiene:**
  - Align `PRODUCTION_CSP` in `vite.config.ts` with explicit `worker-src 'self'` and `manifest-src 'self'` while preserving `connect-src 'none'`.
  - Add `<meta name="referrer" content="no-referrer" />`, `<meta name="robots" content="noindex, nofollow" />`, `<meta name="theme-color" content="#020617" />`, and `<meta name="description" ... />` in `index.html`.
  - Add a Secure Context / Web Crypto availability check (`isWebCryptoAvailable`) so opening the app over plain HTTP surfaces a clear HTTPS requirement banner instead of a cryptic crypto runtime error.
- **GitHub Pages CI/CD:** Add `.github/workflows/deploy-pages.yml` (push to `main` + manual `workflow_dispatch`) running `npm ci`, `npm run typecheck`, `npm test`, `npm run build`, and deploying `dist/` via official GitHub Pages actions, plus `public/.nojekyll`.
- **Unit & component tests:** Add deterministic tests for the SW builder/CSP, SW registration & update hook, update banner safety behavior, and Secure Context warning.
- **Documentation:** Update `README.md` with step-by-step GitHub Pages publishing instructions, custom domain notes, manual static hosting steps, and desktop/mobile cloud-storage workflow.

### Out of Scope
- Direct cloud-storage OAuth APIs (Google Drive, Dropbox, OneDrive API connectors) — vault persistence remains "Bring Your Own Cloud" via OS-synced folders and native file pickers.
- Backend servers, user accounts, or telemetry/analytics.
- Provider-specific config files for other hosts (Vercel `vercel.json`, Netlify/Cloudflare `_headers`, Docker) — though `dist/` remains directly uploadable to any static host.
- Multi-device `.vault` conflict resolution / merging.

---

## Key Design Decisions (For Review)

1. **Zero-dependency custom Vite SW plugin vs. `vite-plugin-pwa` (Workbox):**
   - **Recommended:** A small, auditable build-time Vite plugin (`vite/pwaPlugin.ts`) that reads the emitted Rollup bundle in `generateBundle` and generates a ~60-line `sw.js` with a SHA-256 content-hashed cache name. This avoids adding `vite-plugin-pwa` + Workbox (~50+ transitive packages) to a zero-knowledge password manager and keeps the Service Worker trivial to audit.
   - *Alternative:* Install `vite-plugin-pwa` as a devDependency if you prefer Workbox's generated service worker.
2. **CSP (`connect-src 'none'`) + Service Worker compatibility:**
   - Keep `connect-src 'none'` in `index.html`'s `<meta http-equiv="Content-Security-Policy">` so page scripts remain strictly unable to make network calls.
   - Add explicit `worker-src 'self'` and `manifest-src 'self'` directives.
   - The Service Worker runs in `ServiceWorkerGlobalScope` (separate from the document's meta CSP) and strictly intercepts only same-origin `GET` requests for app-shell assets and navigations — never cross-origin requests and never `.vault` file data.
3. **Safe PWA updates (never interrupt an unlocked vault):**
   - Newly deployed Service Workers install and enter the `waiting` state instead of calling unconditional `skipWaiting()` + automatic page reload.
   - When an update is waiting, a subtle banner appears:
     - While locked: offers a **Reload to update** button (posts `SKIP_WAITING` and reloads once the new worker activates).
     - While unlocked with unsaved changes: informs the user to save and lock before updating rather than risking data loss.
4. **Relative `base: './'`:**
   - Defaults to `'./'` (overrideable with `VITE_BASE_PATH`) so the same built artifact works on `https://<user>.github.io/password-manager-poc/`, a root custom domain, or any static directory.
5. **Private by default (`noindex, nofollow`):**
   - Because this is hosted as a personal password manager, include `<meta name="robots" content="noindex, nofollow" />` to discourage search engine indexing.

---

## Implementation Steps (In Order)

1. **Build-time PWA Service Worker generator & Vite config**
   - Create `vite/pwaPlugin.ts` exporting pure helpers (`buildPrecacheList`, `computeCacheVersion`, `generateServiceWorkerSource`) and the `pwaServiceWorkerPlugin()` Vite plugin (`apply: 'build'`).
   - Update `tsconfig.json` `"include"` to `["src", "vite", "vite.config.ts"]` so `vite/pwaPlugin.ts` is strictly type-checked.
   - Update `vite.config.ts`:
     - Set `base: process.env.VITE_BASE_PATH ?? './'`.
     - Add `worker-src 'self'` and `manifest-src 'self'` to `PRODUCTION_CSP` while keeping `connect-src 'none'`.
     - Register `pwaServiceWorkerPlugin()` in `plugins`.
   - Service Worker behavior in generated `sw.js`:
     - `install`: opens `seedvault-shell-<hash>` cache and precaches `./`, `./index.html`, all emitted bundle assets (`assets/*.js`, `assets/*.css`), `./manifest.webmanifest`, `./favicon.svg`, and `./icons/*.png`.
     - `activate`: deletes all caches whose name starts with `seedvault-shell-` other than the active version, then calls `self.clients.claim()`.
     - `fetch`: ignores non-`GET` and cross-origin requests; serves navigation requests (`request.mode === 'navigate'`) network-first with cached `./index.html` fallback (or cache-first with background freshness, ensuring instant offline launch); serves precached static assets cache-first.
     - `message`: listens for `{ type: 'SKIP_WAITING' }` and calls `self.skipWaiting()`.

2. **Static PWA assets & `index.html` metadata**
   - Create `public/favicon.svg` (emerald shield icon matching the app's slate/emerald branding).
   - Generate crisp static PNG icons in `public/icons/`: `icon-192.png`, `icon-512.png`, and `icon-maskable-512.png` (required for Chrome/Android PWA installability and iOS `apple-touch-icon`).
   - Create `public/manifest.webmanifest` with relative `id: "./"`, `start_url: "./"`, `scope: "./"`, `display: "standalone"`, `background_color: "#020617"`, `theme_color: "#020617"`, and icon declarations.
   - Create empty `public/.nojekyll` so GitHub Pages never runs Jekyll processing on published assets.
   - Update `index.html` with relative links (`./favicon.svg`, `./icons/icon-192.png`, `./manifest.webmanifest`) and `<meta>` tags (`description`, `theme-color`, `referrer`, `robots`, `apple-mobile-web-app-capable`, `apple-mobile-web-app-title`).

3. **Client-side Service Worker registration & safe update UI**
   - Create `src/pwa/registerSw.ts`:
     - Registers `./sw.js` with `{ scope: './' }` only in production builds (`import.meta.env.PROD`) and only when `'serviceWorker' in navigator`.
     - Detects already-waiting workers and newly installed workers (`updatefound` → `statechange` to `'installed'` when `navigator.serviceWorker.controller` is present).
     - Exposes an `applyUpdate()` callback that sends `{ type: 'SKIP_WAITING' }` to the waiting worker and reloads once on `controllerchange` (guarded against double-reload).
     - Catches and ignores registration errors gracefully (e.g., Firefox Private Browsing or disabled storage).
   - Create `src/hooks/usePwaUpdate.ts` wrapping `registerSw` for React state (`updateAvailable`, `applyUpdate`, `dismissUpdate`).
   - Create `src/components/UpdateBanner.tsx` and wire it into `src/App.tsx`, passing `canReloadNow={state.status !== 'unlocked' || !state.isDirty}` so unsaved edits cannot be lost by an accidental reload.

4. **Secure Context / Web Crypto guard**
   - Add `isWebCryptoAvailable()` helper in `src/crypto/vaultCrypto.ts` (checks `typeof globalThis.crypto?.subtle?.deriveKey === 'function'` and `typeof globalThis.crypto?.getRandomValues === 'function'`).
   - Pass `isCryptoSupported` (defaulting to `isWebCryptoAvailable()`) into `Landing` (or guard in `App.tsx`) so if opened on an insecure `http://` origin, the UI shows a clear warning banner explaining that HTTPS (or `localhost`) is required and disables Create/Open actions instead of failing mid-flow.

5. **GitHub Actions workflow for GitHub Pages**
   - Create `.github/workflows/deploy-pages.yml`:
     - Triggers: `push` to `main` and `workflow_dispatch`.
     - Permissions: `contents: read`, `pages: write`, `id-token: write`.
     - Concurrency: `group: pages`, `cancel-in-progress: false`.
     - `build` job on `ubuntu-latest` with Node 22 (`actions/setup-node@v4`, `cache: npm`): runs `npm ci`, `npm run typecheck`, `npm test`, `npm run build`, configures Pages, and uploads `./dist`.
     - `deploy` job using `actions/deploy-pages@v4` targeting the `github-pages` environment.

6. **Unit & component tests**
   - Create `src/pwa/__tests__/pwaPlugin.test.ts`:
     - Verifies `buildPrecacheList` normalizes asset paths with `./`, includes `./` and `./index.html`, deduplicates, and excludes `sw.js` itself.
     - Verifies `computeCacheVersion` is deterministic and changes when any asset filename or hash changes.
     - Verifies `generateServiceWorkerSource` embeds the cache name, precache list, same-origin GET guard, and `SKIP_WAITING` handler.
     - Verifies `PRODUCTION_CSP` includes `connect-src 'none'`, `worker-src 'self'`, and `manifest-src 'self'`.
   - Create `src/pwa/__tests__/registerSw.test.ts`:
     - Happy path: registers `./sw.js` with `{ scope: './' }`, notifies when a worker is waiting or finishes installing, posts `SKIP_WAITING` and reloads once on `controllerchange`.
     - Sad/edge paths: no-op when not in production, no-op when `navigator.serviceWorker` is missing, handles rejected registration without throwing, handles rapid double-click on `applyUpdate`.
   - Create `src/components/__tests__/UpdateBanner.test.tsx`:
     - Shows reload action when safe; prompts to save/lock and disables immediate reload when `canReloadNow` is `false`; supports dismiss.
   - Update `src/components/__tests__/Landing.test.tsx`:
     - Verifies the HTTPS / Secure Context warning renders and disables Create/Open buttons when Web Crypto is unavailable, while keeping existing happy-path behavior unchanged.

7. **Publishing & Cloud Storage Documentation**
   - Update `README.md` with:
     - **Publishing to GitHub Pages** (enable Settings → Pages → Source: GitHub Actions; push to `main` or trigger workflow manually; note public repo free tier vs private repo requirement; optional custom domain setup with HTTPS enforced).
     - **Publishing to Any Static Host** (`npm run build` produces a portable `./dist` folder usable on Cloudflare Pages, Netlify, Vercel, S3, or local static server).
     - **Installing as an Offline PWA & Personal Cloud Storage Workflow** (desktop Chrome/Edge/Brave/Arc with OS-synced cloud folder; iOS/Android/Safari with Files app + iCloud Drive / Google Drive / Dropbox / OneDrive).

---

## Files Likely to Be Touched

| Action | Path | Purpose |
| :--- | :--- | :--- |
| Create | `vite/pwaPlugin.ts` | Build-time Service Worker generator & Vite plugin |
| Modify | `vite.config.ts` | Relative `base: './'`, CSP updates, register PWA plugin |
| Modify | `tsconfig.json` | Include `vite` folder in TypeScript typechecking |
| Create | `public/manifest.webmanifest` | PWA manifest with relative URLs and icon entries |
| Create | `public/favicon.svg` | Browser tab vector icon |
| Create | `public/icons/icon-192.png` | 192×192 PWA & Apple touch icon |
| Create | `public/icons/icon-512.png` | 512×512 PWA icon |
| Create | `public/icons/icon-maskable-512.png` | 512×512 maskable icon for Android adaptive launchers |
| Create | `public/.nojekyll` | Disable Jekyll processing on GitHub Pages |
| Modify | `index.html` | Link manifest/icons and add security/privacy meta tags |
| Create | `src/pwa/registerSw.ts` | Production-only SW registration and controlled update trigger |
| Create | `src/hooks/usePwaUpdate.ts` | React hook exposing PWA update state and actions |
| Create | `src/components/UpdateBanner.tsx` | Non-destructive update banner component |
| Modify | `src/crypto/vaultCrypto.ts` | Export `isWebCryptoAvailable()` helper |
| Modify | `src/components/Landing.tsx` | Display Secure Context / HTTPS warning when Web Crypto is unavailable |
| Modify | `src/App.tsx` | Wire `usePwaUpdate`, `UpdateBanner`, and `isCryptoSupported` |
| Create | `.github/workflows/deploy-pages.yml` | CI typecheck/test/build + GitHub Pages deployment |
| Create | `src/pwa/__tests__/pwaPlugin.test.ts` | Unit tests for SW generator and `PRODUCTION_CSP` |
| Create | `src/pwa/__tests__/registerSw.test.ts` | Unit tests for SW registration and update lifecycle |
| Create | `src/components/__tests__/UpdateBanner.test.tsx` | Component tests for update banner safety states |
| Modify | `src/components/__tests__/Landing.test.tsx` | Add tests for insecure-context warning state |
| Modify | `README.md` | Add GitHub Pages publishing, PWA offline install, and cloud-storage guide |

---

## Edge Cases Considered

- **Subpath vs. root hosting:** Relative `./` asset URLs, `./manifest.webmanifest`, `./sw.js`, and `scope: './'` prevent 404s on `https://<user>.github.io/password-manager-poc/`.
- **Insecure HTTP origin:** Missing `crypto.subtle` is detected upfront on Landing with clear HTTPS guidance rather than failing during vault creation/decryption.
- **Update while vault is unlocked/dirty:** Waiting Service Worker does not auto-reload active sessions; reload button is guarded when unsaved changes exist.
- **Private browsing / unsupported SW:** `navigator.serviceWorker` absence or registration rejection fails silently so the core password manager still works normally.
- **Vite dev mode:** SW registration is disabled when `import.meta.env.DEV` is true so HMR is never broken by stale cached modules.
- **Cold offline start:** Precaching `./`, `./index.html`, and hashed JS/CSS assets allows reloading or launching the installed PWA with airplane mode / offline enabled.
- **No vault data in caches:** The SW only caches static app-shell assets from same-origin `GET` requests; `.vault` files are read locally via browser file APIs and never enter Cache Storage.

---

## Verification Plan

### Automated Checks (to be run manually by Luke)
1. Type-checking: `npm run typecheck`
2. Full test suite: `npm test` (specifically verifying new/updated tests in `src/pwa/__tests__/pwaPlugin.test.ts`, `src/pwa/__tests__/registerSw.test.ts`, `src/components/__tests__/UpdateBanner.test.tsx`, and `src/components/__tests__/Landing.test.tsx`)
3. Production build: `npm run build` — verify `dist/index.html` uses relative `./` paths, contains updated CSP (`connect-src 'none'`, `worker-src 'self'`, `manifest-src 'self'`), and `dist/sw.js` + `dist/manifest.webmanifest` + `dist/icons/*` are emitted.

### Manual Browser & Deployment Checks
1. Run `npm run preview` and open `http://localhost:4173`:
   - DevTools Console: zero CSP errors and zero 404s (including favicon/manifest/icons).
   - DevTools → Application → Manifest: valid manifest with icons and installability check passing.
   - DevTools → Application → Service Workers: `sw.js` active and controlling the page; Cache Storage contains `seedvault-shell-<hash>` with the app shell assets.
   - DevTools → Network → check **Offline** and reload: app loads completely offline; creating/unlocking/saving a `.vault` file works with zero network requests.
2. Merge to `main` and enable **Settings → Pages → Source: GitHub Actions** on GitHub:
   - Confirm the `Deploy to GitHub Pages` workflow passes (`typecheck` → `test` → `build` → `deploy`).
   - Open the published `https://<user>.github.io/password-manager-poc/` URL on desktop and mobile, install as a PWA, toggle airplane mode, and confirm offline launch + `.vault` open/edit/save flow.
