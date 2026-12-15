# TDD Implementation Plan — Web Publishing & Offline PWA

> **Source Product Spec:** [web-publishing-and-pwa.plan.md](./web-publishing-and-pwa.plan.md) (kept intact as the natural-language specification)  
> **Methodology:** Strict Test-Driven Development (**Red → Green → Refactor**)

---

## Goal

Deliver SeedVault's portable static build, offline Progressive Web App (PWA) shell, Secure Context guard, and GitHub Pages CI/CD pipeline using strict vertical-slice TDD.

## Scope

### In Scope
- Portable Vite build with relative asset paths (`base: './'`, overrideable via `VITE_BASE_PATH`).
- Zero-dependency build-time Service Worker generator (`vite/pwaPlugin.ts`) with SHA-256 content-hashed cache versioning and stale cache cleanup.
- Strict `PRODUCTION_CSP` updates adding `worker-src 'self'` and `manifest-src 'self'` while preserving `connect-src 'none'`.
- Static PWA manifest (`public/manifest.webmanifest`), icon set (`public/favicon.svg`, `public/icons/*`), `public/.nojekyll`, and `index.html` security/privacy/PWA `<meta>` and `<link>` tags.
- Production-only Service Worker registration (`src/pwa/registerSw.ts`), React update hook (`src/hooks/usePwaUpdate.ts`), and non-destructive update banner (`src/components/UpdateBanner.tsx`) that prevents reloading over an unlocked/dirty vault.
- Web Crypto / Secure Context guard (`isWebCryptoAvailable`) with clear HTTPS guidance on `Landing`.
- GitHub Pages CI/CD workflow (`.github/workflows/deploy-pages.yml`) and `README.md` publishing/offline-PWA documentation.

### Out of Scope
- Direct cloud-storage OAuth APIs (Google Drive, Dropbox, OneDrive API connectors).
- Backend servers, user accounts, or telemetry/analytics.
- Provider-specific config files for other hosts (`vercel.json`, Netlify/Cloudflare `_headers`, Docker).
- Multi-device `.vault` conflict resolution or merging.

---

## 1. TDD Rules & Testing Strategy

Every vertical slice below follows the same loop:

1. **Red:** Write the smallest failing test(s) specifying one behavior from [web-publishing-and-pwa.plan.md](./web-publishing-and-pwa.plan.md). Confirm the new test fails for the expected reason (tests are executed manually by Luke).
2. **Green:** Write the minimum implementation required to make the test pass.
3. **Refactor:** Clean up duplication, naming, and types while keeping the entire suite green.

### Test Tooling & Conventions
- **Test Runner:** `vitest` (`npm test` / `npm run test:watch`)
- **UI & DOM Testing:** `@testing-library/react`, `@testing-library/user-event`, `@testing-library/jest-dom`, `jsdom`
- **Deterministic, Injectable Dependencies:** Avoid mutating global browser singletons in unit tests:
  - `isWebCryptoAvailable(globalObj = globalThis)` accepts an optional global-like object.
  - `registerServiceWorker(options)` accepts `{ isProd, serviceWorker, reload, onUpdateAvailable }`.
  - `usePwaUpdate(registerFn)` accepts an injectable registration function.
  - `App` accepts optional `isCryptoSupported` and `registerSw` props for deterministic integration testing.
- **Real Cryptography & Zero Web Storage Invariants:** Keep real Web Crypto (`PBKDF2-SHA256` + `AES-256-GCM`) running in `src/__tests__/app.integration.test.tsx` (`pbkdf2Iterations={1_000}`) and continue asserting `localStorage.length === 0` and `sessionStorage.length === 0` across create, save, lock, and unlock.
- **Behaviour Over Implementation:** Assert observable contracts (generated `sw.js` clauses, CSP directives, DOM accessibility roles, disabled button states, callback invocations, reload counts) rather than private internals.

---

## 2. Implementation Slices

### Slice 1: Build-Time Service Worker Generator, Relative Base & CSP
**Goal:** Emit a minimal, auditable, content-hashed `sw.js` during Vite production builds, serve assets via relative `./` paths, and permit same-origin Workers and Manifests under `PRODUCTION_CSP` without relaxing `connect-src 'none'`.  
**Files:** `vite/pwaPlugin.ts`, `vite.config.ts`, `tsconfig.json`, `src/pwa/__tests__/pwaPlugin.test.ts`

- **Red (write failing tests first):**
  1. `buildPrecacheList` always includes `'./'` and `'./index.html'`, normalizes leading `/` or bare relative paths to `./...`, includes default static PWA assets (`./manifest.webmanifest`, `./favicon.svg`, `./icons/icon-192.png`, `./icons/icon-512.png`, `./icons/icon-maskable-512.png`), deduplicates entries, and returns a deterministic sorted list.
  2. `buildPrecacheList` excludes `sw.js` / `./sw.js` and source map files (`*.map`), and handles an empty bundle file list gracefully.
  3. `computeCacheVersion` produces a deterministic `seedvault-shell-<hash>` string for identical inputs and changes whenever any asset filename or content/hash changes.
  4. `generateServiceWorkerSource` embeds the exact cache name and precache URL list, installs and precaches the app shell, prunes stale `seedvault-shell-*` caches and calls `self.clients.claim()` on `activate`, ignores non-`GET` and cross-origin requests in `fetch`, handles `request.mode === 'navigate'` with offline fallback to `./index.html`, serves precached static assets cache-first, and handles `{ type: 'SKIP_WAITING' }` messages without calling unconditional `skipWaiting()` during `install`.
  5. `pwaServiceWorkerPlugin()` specifies `apply: 'build'` and emits a `sw.js` asset in `generateBundle` referencing all emitted Rollup bundle chunks/assets while excluding `sw.js`.
  6. `PRODUCTION_CSP` in `vite.config.ts` preserves `connect-src 'none'`, `default-src 'self'`, and `object-src 'none'`, while adding `worker-src 'self'` and `manifest-src 'self'`.
  7. Vite config `base` defaults to `'./'` and honors `process.env.VITE_BASE_PATH` when provided.
- **Green:**
  - Create `vite/pwaPlugin.ts` exporting `STATIC_PWA_ASSETS`, `buildPrecacheList`, `computeCacheVersion`, `generateServiceWorkerSource`, and `pwaServiceWorkerPlugin`.
  - Update `tsconfig.json` `"include"` to `["src", "vite", "vite.config.ts"]` so `vite/pwaPlugin.ts` is strictly type-checked.
  - Update `vite.config.ts` with `base: process.env.VITE_BASE_PATH ?? './'`, updated `PRODUCTION_CSP` (`worker-src 'self'`, `manifest-src 'self'`), and `pwaServiceWorkerPlugin()` in `plugins`.
- **Refactor:** Keep the generated `sw.js` template concise (~60 lines), readable, and auditable; keep all helper functions pure with zero side effects.

---

### Slice 2: Secure Context / Web Crypto Guard
**Goal:** Detect unavailable Web Crypto (such as insecure plain `http://` origins) upfront and show a clear HTTPS requirement alert on `Landing` with Create/Open actions disabled.  
**Files:** `src/crypto/vaultCrypto.ts`, `src/crypto/__tests__/vaultCrypto.test.ts`, `src/components/Landing.tsx`, `src/components/__tests__/Landing.test.tsx`

- **Red (write failing tests first):**
  1. `isWebCryptoAvailable()` returns `true` when `crypto.subtle.deriveKey` and `crypto.getRandomValues` are functions.
  2. `isWebCryptoAvailable(mockGlobal)` returns `false` when `crypto` is missing, `crypto.subtle` is `undefined` (insecure origin), `deriveKey` is not a function, or `getRandomValues` is not a function.
  3. `Landing` with default props or `isCryptoSupported={true}` preserves existing behavior (both action buttons enabled, callbacks fire on click, no HTTPS warning alert rendered).
  4. `Landing` with `isCryptoSupported={false}` renders an accessible alert (`role="alert"`) explaining that HTTPS (or `localhost`) is required for Web Crypto, disables **Create New Vault** and **Open Existing Vault**, and ensures clicking them does not invoke `onCreate` or `onOpen`.
- **Green:**
  - Export `isWebCryptoAvailable(globalObj = globalThis): boolean` from `src/crypto/vaultCrypto.ts`.
  - Add optional `isCryptoSupported?: boolean` (default `true`) to `LandingProps` in `src/components/Landing.tsx`, rendering the warning banner and disabling the two primary action buttons when `false`.
- **Refactor:** Align warning banner styling and button disabled states with existing Tailwind patterns in `Landing.tsx`.

---

### Slice 3: Client-Side Service Worker Registration & Controlled Update Lifecycle
**Goal:** Register `./sw.js` in production builds with `{ scope: './' }`, detect waiting/newly-installed updates safely, and trigger a single controlled reload when requested.  
**Files:** `src/pwa/registerSw.ts`, `src/pwa/__tests__/registerSw.test.ts`

- **Red (write failing tests first):**
  1. **Happy path:** When `isProd: true` and `serviceWorker` is present, calls `serviceWorker.register('./sw.js', { scope: './' })`.
  2. **Already-waiting worker:** If `registration.waiting` is already present after registration resolves, invokes `onUpdateAvailable(applyUpdate)`.
  3. **Newly installed update:** When `updatefound` fires on the registration and `registration.installing` reaches `state === 'installed'` while `serviceWorker.controller` is non-null, invokes `onUpdateAvailable(applyUpdate)`.
  4. **First-time install guard:** When `registration.installing` reaches `state === 'installed'` and `serviceWorker.controller` is `null`, does **not** invoke `onUpdateAvailable`.
  5. **Controlled update:** Calling `applyUpdate()` posts `{ type: 'SKIP_WAITING' }` to the waiting worker, and when `controllerchange` fires, invokes `reload()` once.
  6. **Double-trigger guard:** Rapid repeated calls to `applyUpdate()` or duplicate `controllerchange` events invoke `reload()` at most once.
  7. **Dev-mode no-op:** When `isProd: false`, does not call `register()` and returns a no-op cleanup function.
  8. **Unsupported browser no-op:** When `serviceWorker` is `undefined`, does not throw and returns a no-op cleanup function.
  9. **Registration rejection resilience:** When `serviceWorker.register()` rejects (e.g., Firefox Private Browsing or disabled storage), catches and ignores the error without throwing or producing an unhandled rejection.
  10. **Cleanup:** Invoking the returned cleanup function detaches `updatefound` and `controllerchange` listeners.
- **Green:** Implement `registerServiceWorker(options)` in `src/pwa/registerSw.ts` with injectable `isProd`, `serviceWorker`, `reload`, and `onUpdateAvailable`.
- **Refactor:** Define narrow structural TypeScript interfaces (`ServiceWorkerContainerLike`, `ServiceWorkerRegistrationLike`, `RegisterSwOptions`) so unit test mocks require no unsafe casts.

---

### Slice 4: React PWA Update Hook & Non-Destructive Update Banner
**Goal:** Expose waiting-update state to React and present a non-destructive update banner that blocks immediate reload when an unlocked vault has unsaved edits.  
**Files:** `src/hooks/usePwaUpdate.ts`, `src/hooks/__tests__/usePwaUpdate.test.ts`, `src/components/UpdateBanner.tsx`, `src/components/__tests__/UpdateBanner.test.tsx`

- **Red (write failing tests first):**
  - `src/hooks/__tests__/usePwaUpdate.test.ts`:
    1. Initializes with `updateAvailable === false`.
    2. Invokes `registerFn` on mount and sets `updateAvailable = true` when `onUpdateAvailable` is triggered.
    3. Calling `applyUpdate()` calls the stored worker update callback (and is a safe no-op if called when no update is waiting).
    4. Calling `dismissUpdate()` sets `updateAvailable = false`.
    5. Unmounting invokes the cleanup function returned by `registerFn`.
  - `src/components/__tests__/UpdateBanner.test.tsx`:
    6. When `canReloadNow={true}`, renders the update-available notice, enables **Reload to update**, and calls `onReload` on click.
    7. When `canReloadNow={false}`, instructs the user to save and lock before updating, disables immediate reload, and never invokes `onReload`.
    8. Clicking **Dismiss** calls `onDismiss`.
    9. Uses accessible `role="status"` (`aria-live="polite"`) semantics.
- **Green:** Implement `usePwaUpdate` in `src/hooks/usePwaUpdate.ts` and `UpdateBanner` in `src/components/UpdateBanner.tsx`.
- **Refactor:** Ensure banner styling fits cleanly above both locked screens and `VaultWorkspace`.

---

### Slice 5: App Integration — Secure Context Guard & Safe Update Banner
**Goal:** Wire `usePwaUpdate`, `UpdateBanner`, and `isWebCryptoAvailable` into `App.tsx` so updates never interrupt unsaved vault sessions and insecure origins are blocked cleanly.  
**Files:** `src/App.tsx`, `src/__tests__/app.integration.test.tsx`

- **Red (write failing tests first):**
  1. Rendering `<App isCryptoSupported={false} />` displays the HTTPS / Secure Context alert on `Landing` and keeps **Create New Vault** and **Open Existing Vault** disabled.
  2. When a PWA update becomes available while locked on `Landing`, `UpdateBanner` appears with **Reload to update** enabled, and clicking it invokes the update trigger.
  3. While unlocked with unsaved changes (`isDirty === true`), `UpdateBanner` warns to save and lock before updating and disables immediate reload; after saving (`isDirty === false`) or locking, **Reload to update** becomes enabled.
  4. All existing end-to-end lifecycle and zero-storage tests (`localStorage.length === 0`, `sessionStorage.length === 0`) remain green.
- **Green:**
  - Extend `AppProps` in `src/App.tsx` with optional `isCryptoSupported?: boolean` (defaulting to `isWebCryptoAvailable()`) and optional `registerSw?: typeof registerServiceWorker`.
  - Wire `usePwaUpdate(registerSw)` and render `<UpdateBanner>` with `canReloadNow={state.status !== 'unlocked' || !state.isDirty}`.
  - Pass `isCryptoSupported` to `Landing` and guard `handleOpenFromLanding` / `screen === 'create'` when `!isCryptoSupported`.
- **Refactor:** Wrap the active screen in a clean top-level container so `UpdateBanner` renders consistently across locked and unlocked views without duplicating JSX.

---

### Slice 6: Static PWA Assets & `index.html` Metadata
**Goal:** Provide the Web App Manifest, vector/raster icon set, `.nojekyll` marker, and relative-linked `index.html` metadata required for standalone installability and GitHub Pages subpath hosting.  
**Files:** `public/favicon.svg`, `public/icons/icon-192.png`, `public/icons/icon-512.png`, `public/icons/icon-maskable-512.png`, `public/manifest.webmanifest`, `public/.nojekyll`, `index.html`, `src/pwa/__tests__/pwaAssets.test.ts`

- **Red (write failing tests first):**
  1. `public/manifest.webmanifest` parses as valid JSON with `id: "./"`, `start_url: "./"`, `scope: "./"`, `display: "standalone"`, `background_color: "#020617"`, `theme_color: "#020617"`, and icon entries for `./icons/icon-192.png`, `./icons/icon-512.png`, and `./icons/icon-maskable-512.png` (with `purpose: "maskable"`).
  2. `public/favicon.svg`, `public/.nojekyll`, and every icon referenced in `manifest.webmanifest` exist on disk; each PNG has a valid 8-byte PNG signature and IHDR dimensions matching its declared `sizes` (`192×192`, `512×512`).
  3. `index.html` references `./manifest.webmanifest`, `./favicon.svg`, and `./icons/icon-192.png` using relative paths (no root-absolute `/manifest.webmanifest` or `/icons/...` URLs), and includes `<meta name="referrer" content="no-referrer" />`, `<meta name="robots" content="noindex, nofollow" />`, `<meta name="theme-color" content="#020617" />`, `<meta name="description" ... />`, `<meta name="apple-mobile-web-app-capable" content="yes" />`, and `<meta name="apple-mobile-web-app-title" ... />`.
- **Green:**
  - Create `public/favicon.svg` (emerald shield branding).
  - Generate crisp static PNG icons `public/icons/icon-192.png`, `public/icons/icon-512.png`, and `public/icons/icon-maskable-512.png`.
  - Create `public/manifest.webmanifest` and empty `public/.nojekyll`.
  - Update `index.html` with relative icon/manifest links and security/privacy/PWA meta tags.
- **Refactor:** Confirm maskable icon respects safe-zone padding and `index.html` keeps clean head tag ordering.

---

### Slice 7: GitHub Pages CI/CD Workflow & Publishing Documentation
**Goal:** Automate typecheck, test, build, and GitHub Pages deployment on pushes to `main` (and manual dispatch) and document personal web hosting and offline cloud-storage workflows.  
**Files:** `.github/workflows/deploy-pages.yml`, `README.md`

- **Tasks:**
  1. Create `.github/workflows/deploy-pages.yml`:
     - Triggers: `push` to `main` and `workflow_dispatch`.
     - Permissions: `contents: read`, `pages: write`, `id-token: write`.
     - Concurrency: `group: pages`, `cancel-in-progress: false`.
     - `build` job (`ubuntu-latest`, Node 22 via `actions/setup-node@v4` with `cache: npm`): runs `npm ci`, `npm run typecheck`, `npm test`, `npm run build`, `actions/configure-pages@v5`, and `actions/upload-pages-artifact@v3` (`path: ./dist`).
     - `deploy` job (`needs: build`, `environment: github-pages`): runs `actions/deploy-pages@v4`.
  2. Update `README.md` with:
     - **Publishing to GitHub Pages** (Settings → Pages → Source: GitHub Actions; `main` / manual dispatch; public free-tier vs private repo requirement; optional custom domain + HTTPS).
     - **Publishing to Any Static Host** (uploading portable `./dist` to Cloudflare Pages, Netlify, Vercel, S3, or any static server).
     - **Installing as an Offline PWA & Personal Cloud Storage Workflow** (desktop Chromium browsers with OS-synced cloud folder; iOS/Android with Files app + iCloud Drive / Google Drive / Dropbox / OneDrive).

---

## 3. Files Likely to Be Touched

| Action | Path | Slice | Purpose |
| :--- | :--- | :--- | :--- |
| Create | `vite/pwaPlugin.ts` | 1 | Build-time Service Worker generator & Vite plugin |
| Modify | `vite.config.ts` | 1 | Relative `base: './'`, CSP updates, register PWA plugin |
| Modify | `tsconfig.json` | 1 | Include `vite` folder in TypeScript typechecking |
| Create | `src/pwa/__tests__/pwaPlugin.test.ts` | 1 | Unit tests for SW generator, base path, and `PRODUCTION_CSP` |
| Modify | `src/crypto/vaultCrypto.ts` | 2 | Export `isWebCryptoAvailable()` helper |
| Modify | `src/crypto/__tests__/vaultCrypto.test.ts` | 2 | Unit tests for `isWebCryptoAvailable()` |
| Modify | `src/components/Landing.tsx` | 2 | Display Secure Context / HTTPS warning when Web Crypto is unavailable |
| Modify | `src/components/__tests__/Landing.test.tsx` | 2 | Component tests for insecure-context warning and disabled buttons |
| Create | `src/pwa/registerSw.ts` | 3 | Production-only SW registration and controlled update trigger |
| Create | `src/pwa/__tests__/registerSw.test.ts` | 3 | Unit tests for SW registration and update lifecycle |
| Create | `src/hooks/usePwaUpdate.ts` | 4 | React hook exposing PWA update state and actions |
| Create | `src/hooks/__tests__/usePwaUpdate.test.ts` | 4 | Hook tests for mount/update/apply/dismiss/unmount |
| Create | `src/components/UpdateBanner.tsx` | 4 | Non-destructive update banner component |
| Create | `src/components/__tests__/UpdateBanner.test.tsx` | 4 | Component tests for update banner safety states |
| Modify | `src/App.tsx` | 5 | Wire `usePwaUpdate`, `UpdateBanner`, and `isCryptoSupported` |
| Modify | `src/__tests__/app.integration.test.tsx` | 5 | Integration tests for Secure Context guard and dirty-vault update guard |
| Create | `public/favicon.svg` | 6 | Browser tab vector icon |
| Create | `public/icons/icon-192.png` | 6 | 192×192 PWA & Apple touch icon |
| Create | `public/icons/icon-512.png` | 6 | 512×512 PWA icon |
| Create | `public/icons/icon-maskable-512.png` | 6 | 512×512 maskable icon for Android adaptive launchers |
| Create | `public/manifest.webmanifest` | 6 | PWA manifest with relative URLs and icon entries |
| Create | `public/.nojekyll` | 6 | Disable Jekyll processing on GitHub Pages |
| Modify | `index.html` | 6 | Link manifest/icons and add security/privacy/PWA meta tags |
| Create | `src/pwa/__tests__/pwaAssets.test.ts` | 6 | Static asset, PNG dimension, manifest, and `index.html` contract tests |
| Create | `.github/workflows/deploy-pages.yml` | 7 | CI typecheck/test/build + GitHub Pages deployment |
| Modify | `README.md` | 7 | Add GitHub Pages publishing, PWA offline install, and cloud-storage guide |

---

## 4. Verification Plan & Definition of Done

### Automated Checks (to be run manually by Luke)
1. **Type-checking:** `npm run typecheck` passes with zero errors (including `vite/pwaPlugin.ts`).
2. **Full test suite:** `npm test` passes all existing and new tests (`src/pwa/__tests__/pwaPlugin.test.ts`, `src/pwa/__tests__/registerSw.test.ts`, `src/pwa/__tests__/pwaAssets.test.ts`, `src/hooks/__tests__/usePwaUpdate.test.ts`, `src/components/__tests__/UpdateBanner.test.tsx`, `src/components/__tests__/Landing.test.tsx`, `src/crypto/__tests__/vaultCrypto.test.ts`, and `src/__tests__/app.integration.test.tsx`).
3. **Production build:** `npm run build` outputs a portable `dist/` containing `dist/index.html` (with relative `./` paths and updated CSP), `dist/sw.js`, `dist/manifest.webmanifest`, `dist/.nojekyll`, and `dist/icons/*`.

### Manual Browser & Deployment Checks
1. Run `npm run preview` and open `http://localhost:4173`:
   - DevTools Console: zero CSP errors and zero 404s.
   - DevTools → Application → Manifest: valid manifest and installability checks pass.
   - DevTools → Application → Service Workers & Cache Storage: `sw.js` active and controlling; `seedvault-shell-<hash>` caches app shell assets (never `.vault` files).
   - DevTools → Network → **Offline**: reload succeeds completely offline; create/unlock/save `.vault` flow succeeds with zero network requests.
2. Push to `main` with **Settings → Pages → Source: GitHub Actions** enabled:
   - `Deploy to GitHub Pages` workflow passes (`typecheck` → `test` → `build` → `deploy`).
   - Published `https://<user>.github.io/password-manager-poc/` installs as an offline PWA on desktop/mobile and opens/saves `.vault` files in airplane mode.

### Definition of Done (Traceability to `web-publishing-and-pwa.plan.md`)
- [ ] Every slice implemented via Red → Green → Refactor with deterministic, passing tests in `npm test`.
- [ ] `npm run typecheck` and `npm run build` succeed cleanly.
- [ ] `dist/` works identically under a project subpath (`/password-manager-poc/`) and root domain via relative `./` URLs.
- [ ] `PRODUCTION_CSP` keeps `connect-src 'none'` while explicitly allowing `worker-src 'self'` and `manifest-src 'self'`.
- [ ] Service Worker never interrupts or reloads an unlocked vault with unsaved edits and never caches `.vault` file contents.
- [ ] Insecure `http://` origins without Web Crypto show a clear HTTPS requirement alert and disable vault creation/opening.
- [ ] GitHub Pages workflow and `README.md` publishing/offline-PWA documentation are complete.
