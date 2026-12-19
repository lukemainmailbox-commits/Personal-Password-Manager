# TDD Implementation Plan — Fix Offline PWA When Local Dev Server Is Stopped

> **Source Product Spec:** [fix-offline-pwa.plan.md](./fix-offline-pwa.plan.md) (kept intact as the natural-language specification)  
> **Methodology:** Strict Test-Driven Development (**Red → Green → Refactor**)

---

## Goal

Deliver SeedVault's offline PWA fix—dev-mode manifest guard, hardened cache-first production Service Worker, offline-readiness status reporting/UI, and deterministic local PWA workflow—using strict vertical-slice TDD while preserving existing web/PWA and MV3 extension invariants.

## Scope

### In Scope
- Serve-only dev manifest guard (`pwaDevGuardPlugin()` in `vite/pwaPlugin.ts`, registered in `vite.config.ts`) stripping `<link rel="manifest" ...>` during `vite dev` without modifying `index.html` on disk.
- Hardened cache-first production Service Worker (`vite/pwaPlugin.ts`): `{ cache: 'reload' }` precaching, `response.ok` enforcement, `response.redirected` response cleanup, cache-scoped (`caches.open(CACHE_NAME)`) cache-first navigation/assets, and `public/` static PWA asset hashing inside `computeCacheVersion`.
- Offline-readiness lifecycle reporting (`OfflineStatus = 'ready' | 'installing' | 'dev' | 'unsupported' | 'error'`) in `src/pwa/registerSw.ts` and `src/hooks/usePwaUpdate.ts`.
- Subtle `role="status"` offline-readiness indicator on `src/components/Landing.tsx`, wired through `src/App.tsx` (hidden for `'unsupported'`, never `role="alert"`).
- Deterministic local PWA workflow: `"pwa": "vite build && vite preview --port 4173 --strictPort"` in `package.json` and `--pwa` flag handling in `run.sh`.
- `README.md` documentation covering why `npm run dev` cannot install offline, uninstalling broken `localhost:5173` PWAs, local install/stop-server/update instructions, and hosting caveats.

### Out of Scope
- Caching Vite dev server (`npm run dev`) modules or HMR connections offline.
- Caching `.vault` files or decrypted vault contents in Cache Storage, IndexedDB, or Web Storage.
- Adding Workbox / `vite-plugin-pwa` or native desktop wrappers (Electron / Tauri).
- Modifying MV3 browser extension builds (`dist-ext/*`), beyond preserving compatibility.

---

## 1. TDD Rules & Testing Strategy

Every vertical slice below follows the same loop:

1. **Red:** Write the smallest failing test(s) specifying one behavior from [fix-offline-pwa.plan.md](./fix-offline-pwa.plan.md). Confirm the new test fails for the expected reason (tests are executed manually by Luke via `npm test` / `npm run test:watch`).
2. **Green:** Write the minimum implementation required to make the test pass.
3. **Refactor:** Clean up duplication, naming, and types while keeping the entire suite green.

### Test Tooling & Conventions
- **Test Runner:** `vitest` (`npm test` / `npm run test:watch`)
- **UI & DOM Testing:** `@testing-library/react`, `@testing-library/user-event`, `@testing-library/jest-dom`, `jsdom`
- **Deterministic, Injectable Dependencies:**
  - `pwaServiceWorkerPlugin({ publicDir })` accepts an optional `publicDir` path so temp-dir tests verify `public/` static asset hashing deterministically without mutating real repository files.
  - Generated `sw.js` is tested behaviorally by evaluating it in a controlled sandbox (`Function`) with mocked `self`, `caches`, and a rejecting `fetch` (simulating a stopped local server / `ERR_CONNECTION_REFUSED`).
  - `registerServiceWorker(options)` accepts `{ isProd, protocol, serviceWorker, reload, onUpdateAvailable, onStatusChange }` using narrow structural interfaces without unsafe casts.
  - `usePwaUpdate(registerFn)` and `<App registerSw={...} />` reuse existing dependency injection seams.
- **Preserved Invariants:**
  - `PRODUCTION_CSP` preserves `connect-src 'none'`, `worker-src 'self'`, and `manifest-src 'self'`.
  - `src/pwa/__tests__/pwaAssets.test.ts` remains green (on-disk `index.html` stays unchanged).
  - MV3 extension builds (`dist-ext/*`) remain unaffected.
  - Real Web Crypto integration tests continue passing with `localStorage.length === 0` and `sessionStorage.length === 0`.
  - `Landing.test.tsx`'s existing `queryByRole('alert')` contract remains intact when `isCryptoSupported={true}`.
- **Behaviour Over Implementation:** Assert observable contracts (stripped HTML output, emitted `CACHE_NAME` changes, sandboxed SW `install`/`fetch`/`activate` behavior, `onStatusChange` transitions, `role="status"` text, and listener cleanup) rather than private internals.

---

## 2. Implementation Slices

### Slice 1: Dev-Mode Manifest Guard (`pwaDevGuardPlugin`) & Vite Web Config
**Goal:** Prevent `vite dev` from serving `<link rel="manifest" ...>` so Chromium browsers do not offer a broken, non-offline PWA install on `http://localhost:5173`, while leaving `index.html` on disk and extension builds unchanged.  
**Files:** `vite/pwaPlugin.ts`, `vite.config.ts`, `src/pwa/__tests__/pwaPlugin.test.ts`

- **Red (write failing tests first):**
  1. `stripManifestLink(html)` removes `<link rel="manifest" href="./manifest.webmanifest" />` across different attribute orders, single/double quotes, and optional self-closing syntax while preserving `<title>`, `<link rel="icon" ...>`, `<link rel="apple-touch-icon" ...>`, and `<script type="module" ...>`.
  2. `stripManifestLink(html)` is a safe no-op when no manifest link is present.
  3. `pwaDevGuardPlugin()` declares `apply: 'serve'` and strips the manifest link via its `transformIndexHtml` hook.
  4. `createViteConfig({})` (web build) registers both `pwaDevGuardPlugin` and `pwaServiceWorkerPlugin` (keeping `pwaServiceWorkerPlugin().apply === 'build'`), while `createViteConfig({ VITE_BUILD_TARGET: 'chrome' })` omits both so extension builds remain unaffected.
- **Green:**
  - Export `stripManifestLink(html: string): string` and `pwaDevGuardPlugin(): Plugin` (`apply: 'serve'`) from `vite/pwaPlugin.ts`.
  - Register `pwaDevGuardPlugin()` in `vite.config.ts` inside the non-extension (`!isExtension`) plugins array.
- **Refactor:** Ensure regex matching is clean, handles indentation/trailing newlines cleanly without leaving stray blank lines, and has no side effects.

---

### Slice 2: Hardened Cache-First Service Worker & Static Asset Version Hashing
**Goal:** Make the production Service Worker resilient when the local server is stopped or a static host redirects `/index.html`, scope cache lookups strictly to `CACHE_NAME`, and bump the cache version whenever `public/` static PWA assets change.  
**Files:** `vite/pwaPlugin.ts`, `src/pwa/__tests__/pwaPlugin.test.ts`

- **Red (write failing tests first):**
  1. **Static `public/` asset hashing:** `pwaServiceWorkerPlugin({ publicDir })` hashes both Rollup bundle entries and on-disk `STATIC_PWA_ASSETS` into `computeCacheVersion` — modifying a file such as `manifest.webmanifest` or an icon in a temp `publicDir` changes `CACHE_NAME` in the emitted `sw.js`, while missing static files on disk do not throw.
  2. **Hardened `install` precaching (behavioral SW harness):**
     - Opens `CACHE_NAME`, fetches every `PRECACHE_URLS` entry with `{ cache: 'reload' }`, and stores each `200 OK` response in `CACHE_NAME`.
     - **Redirected response cleanup:** When a precached response has `redirected: true` (clean-URL static host redirecting `/index.html` → `/`), stores a rebuilt `Response` with `redirected === false` preserving `status`, `statusText`, `headers`, and body.
     - **Failure propagation (sad path):** When any precache fetch resolves to `!response.ok` (e.g. `404`/`500`) or rejects, `install`'s `waitUntil` promise rejects so an incomplete cache cannot activate.
  3. **Cache-first offline `fetch` (behavioral SW harness with rejecting `fetch` simulating stopped server):**
     - Same-origin `GET` navigations (`request.mode === 'navigate'`, including `./` and query-string URLs like `./?source=pwa`) resolve immediately from `CACHE_NAME`'s `new URL('./index.html', self.registration.scope)` without calling network `fetch`.
     - Same-origin `GET` static assets (`./assets/app.js`, `./manifest.webmanifest`, icons) resolve immediately from `CACHE_NAME` without calling network `fetch`.
     - **Cache scoping:** Entries present only in an older or unrelated cache are ignored; only `CACHE_NAME` is consulted before falling back to `fetch(request)` on cache miss.
     - Cache miss while online falls back cleanly to `fetch(request)`.
     - Non-`GET` requests and cross-origin requests are not intercepted (`event.respondWith` is not called).
  4. **Activation & controlled update preserved:** `activate` deletes stale `seedvault-shell-*` caches (leaving `CACHE_NAME` and non-`seedvault-shell-*` caches untouched) and calls `self.clients.claim()`; `install` never calls `skipWaiting()`; `{ type: 'SKIP_WAITING' }` triggers `self.skipWaiting()`.
- **Green:**
  - Add optional `PwaServiceWorkerPluginOptions { publicDir?: string }` to `pwaServiceWorkerPlugin` and read existing `STATIC_PWA_ASSETS` from `publicDir` (defaulting to `path.resolve(process.cwd(), 'public')` or repo `public/`) into `CacheVersionEntry[]` before calling `computeCacheVersion`.
  - Update `generateServiceWorkerSource` in `vite/pwaPlugin.ts`:
    - `install`: fetch each URL with `{ cache: 'reload' }`, throw when `!response.ok`, rebuild redirected responses with `new Response(await response.arrayBuffer(), { status, statusText, headers })`, and store via `cache.put(url, cleanResponse)`.
    - `fetch`: guard non-`GET` and cross-origin; open `caches.open(CACHE_NAME)`; serve `request.mode === 'navigate'` from `cache.match(new URL('./index.html', self.registration.scope))` falling back to `fetch(request)` only on miss; serve other same-origin `GET` requests from `cache.match(request)` falling back to `fetch(request)`.
- **Refactor:** Keep the generated `sw.js` concise, readable, and dependency-free; avoid leaking helper logic outside the SW string or mutating global test state.

---

### Slice 3: Offline-Readiness Lifecycle Reporting in `registerSw.ts`
**Goal:** Report accurate offline-readiness status transitions so the UI tells the user when precaching/activation completes (safe to stop the server) versus dev, unsupported, or error states.  
**Files:** `src/pwa/registerSw.ts`, `src/pwa/__tests__/registerSw.test.ts`

- **Red (write failing tests first):**
  1. Emits `onStatusChange('dev')` and skips registration when `isProd: false`.
  2. Emits `onStatusChange('unsupported')` and skips registration when `serviceWorker` is `undefined` or `protocol` is non-HTTP (`chrome-extension:`, `moz-extension:`, `safari-web-extension:`, `file:`).
  3. Immediately emits `onStatusChange('ready')` when `isProd: true` on `http:`/`https:` and `serviceWorker.controller` is already non-null.
  4. **First-time install lifecycle (`serviceWorker.controller === null`):** emits `'installing'`, then transitions to `'ready'` once `registration.installing` reaches `'activated'`, `registration.active` is already `'activated'`, or `controllerchange` fires after `clients.claim()` — without reloading and without invoking `onUpdateAvailable`.
  5. **Registration rejection (sad path):** catches rejected `serviceWorker.register()` gracefully and emits `onStatusChange('error')`.
  6. **Cleanup/disposal guard:** calling cleanup before registration resolves or before activation events fire prevents stale `onStatusChange` calls and detaches all listeners (`updatefound`, `statechange`, `controllerchange`).
  7. Existing update-detection, `SKIP_WAITING`, double-trigger guard, and listener cleanup tests remain green.
- **Green:**
  - Export `OfflineStatus = 'ready' | 'installing' | 'dev' | 'unsupported' | 'error'` from `src/pwa/registerSw.ts`.
  - Extend `ServiceWorkerRegistrationLike` with optional `active?: ServiceWorkerLike | null` (preserving compatibility with existing test fakes).
  - Add optional `onStatusChange?: (status: OfflineStatus) => void` to `RegisterSwOptions` and emit status transitions cleanly across all branches (deduplicating redundant `'ready'` emissions once settled).
- **Refactor:** Extract a small `emitStatus` helper inside `registerServiceWorker` to guard against disposed calls and keep control flow readable.

---

### Slice 4: `usePwaUpdate` Hook, `Landing` Offline Status UI & `App` Integration
**Goal:** Surface `offlineStatus` subtly on `Landing` using `role="status"` so users know when it is safe to stop the local server, while leaving extension tabs clean and preserving all existing alerts and zero-storage invariants.  
**Files:** `src/hooks/usePwaUpdate.ts`, `src/hooks/__tests__/usePwaUpdate.test.ts`, `src/components/Landing.tsx`, `src/components/__tests__/Landing.test.tsx`, `src/App.tsx`, `src/__tests__/app.integration.test.tsx`

- **Red (write failing tests first):**
  - `src/hooks/__tests__/usePwaUpdate.test.ts`:
    1. Exposes `offlineStatus` (initialized safely before `onStatusChange` fires) and updates it as `onStatusChange` emits `'installing'` → `'ready'`, `'dev'`, `'error'`, and `'unsupported'`.
    2. Existing tests for `updateAvailable`, `applyUpdate`, `dismissUpdate`, and unmount cleanup remain green.
  - `src/components/__tests__/Landing.test.tsx`:
    3. Renders compact `role="status"` indicators for `'ready'` (`Offline ready`), `'installing'` (`Preparing offline mode...`), `'dev'` (`Dev mode — use npm run pwa for offline install`), and `'error'` (`Offline mode unavailable`).
    4. Renders no status indicator when `offlineStatus` is `'unsupported'` or omitted.
    5. Never renders `role="alert"` when `isCryptoSupported={true}`.
  - `src/__tests__/app.integration.test.tsx`:
    6. Wires `offlineStatus` from `usePwaUpdate(registerSw)` in `App` to `Landing` (verifying `'installing'` → `'ready'` transition in the rendered UI) while preserving zero-storage invariants (`localStorage.length === 0`, `sessionStorage.length === 0`).
- **Green:**
  - Extend `UsePwaUpdateResult` in `src/hooks/usePwaUpdate.ts` with `offlineStatus: OfflineStatus`, wired through `onStatusChange` in `registerFn`.
  - Add optional `offlineStatus?: OfflineStatus` prop to `LandingProps` in `src/components/Landing.tsx` and render a compact `role="status"` status line/badge mapped cleanly from the four visible states (returning `null` for `'unsupported'` / `undefined`).
  - Destructure and pass `offlineStatus` from `usePwaUpdate(registerSw)` to `<Landing />` in `src/App.tsx`.
- **Refactor:** Match `Landing.tsx`'s existing slate/emerald/amber Tailwind styling concisely without adding visual clutter.

---

### Slice 5: Deterministic Local PWA Workflow (`package.json`, `run.sh`) & Documentation (`README.md`)
**Goal:** Give users a single command that always builds fresh production assets on a pinned local origin (`http://localhost:4173`) and clear documentation for installing, stopping the server, and updating the offline PWA.  
**Files:** `package.json`, `run.sh`, `README.md`

- **Tasks:**
  1. Add `"pwa": "vite build && vite preview --port 4173 --strictPort"` to `package.json` `scripts`.
  2. Update `run.sh` to support an optional `--pwa` flag that runs `exec npm run pwa -- "$@"` (forwarding extra arguments after `--pwa`, while keeping default `./run.sh` behavior running `npm run dev -- "$@"`).
  3. Update `README.md`:
     - Add `npm run pwa` to the Scripts table.
     - Explain why `npm run dev` / `./run.sh` cannot install as an offline PWA (no `sw.js`, manifest link stripped in dev).
     - Add steps to uninstall any previously installed broken `http://localhost:5173` PWA.
     - Document the local offline PWA workflow: run `npm run pwa` (or `./run.sh --pwa`), open `http://localhost:4173`, wait for **Offline ready**, install SeedVault, stop the server with `Ctrl+C`, and launch offline.
     - Document the update cycle (rebuild/run `npm run pwa`, reopen the installed app, click **Reload to update** in the banner, wait for **Offline ready**, stop the server).
     - Note hosting/storage caveats: avoid clearing browser site data for `localhost:4173` (which wipes the precached shell), and use HTTPS hosting (e.g., GitHub Pages) for mobile/iOS and multi-device installs.

---

## 3. Files Likely to Be Touched

| Action | Path | Slice | Purpose |
| :--- | :--- | :--- | :--- |
| Modify | `vite/pwaPlugin.ts` | 1, 2 | Add `stripManifestLink` / `pwaDevGuardPlugin`, hash `public/` static assets, harden `install` & cache-first scoped `fetch` |
| Modify | `vite.config.ts` | 1 | Register `pwaDevGuardPlugin()` for web builds (`!isExtension`) |
| Modify | `src/pwa/__tests__/pwaPlugin.test.ts` | 1, 2 | Unit & sandboxed SW behavioral tests for dev guard, static-asset hashing, `install` reload/redirect cleanup, and offline cache-first `fetch` |
| Modify | `src/pwa/registerSw.ts` | 3 | Export `OfflineStatus` and report lifecycle transitions via `onStatusChange` |
| Modify | `src/pwa/__tests__/registerSw.test.ts` | 3 | Unit tests for `'dev'`, `'unsupported'`, `'installing'` → `'ready'`, `'error'`, and cleanup guards |
| Modify | `src/hooks/usePwaUpdate.ts` | 4 | Expose `offlineStatus` from `registerFn` |
| Modify | `src/hooks/__tests__/usePwaUpdate.test.ts` | 4 | Hook tests for `offlineStatus` initialization and updates |
| Modify | `src/components/Landing.tsx` | 4 | Render subtle `role="status"` offline-readiness indicator |
| Modify | `src/components/__tests__/Landing.test.tsx` | 4 | Component tests for visible status states, `'unsupported'` omission, and no `role="alert"` |
| Modify | `src/App.tsx` | 4 | Pass `offlineStatus` from `usePwaUpdate` to `Landing` |
| Modify | `src/__tests__/app.integration.test.tsx` | 4 | Integration test verifying `offlineStatus` wiring and zero-storage invariants |
| Modify | `package.json` | 5 | Add `"pwa": "vite build && vite preview --port 4173 --strictPort"` script |
| Modify | `run.sh` | 5 | Add `--pwa` flag handling to run `npm run pwa` |
| Modify | `README.md` | 5 | Document offline PWA workflow, uninstalling old `localhost:5173` PWAs, updates, and caveats |

---

## 4. Verification Plan & Definition of Done

### Automated Checks (to be run manually by Luke)
1. **Type-checking:** `npm run typecheck` passes with zero errors.
2. **Full test suite:** `npm test` passes all existing and updated/new tests (`src/pwa/__tests__/pwaPlugin.test.ts`, `src/pwa/__tests__/registerSw.test.ts`, `src/pwa/__tests__/pwaAssets.test.ts`, `src/hooks/__tests__/usePwaUpdate.test.ts`, `src/components/__tests__/Landing.test.tsx`, and `src/__tests__/app.integration.test.tsx`).
3. **Production web build:** `npm run build` outputs `dist/sw.js` containing `{ cache: 'reload' }`, `response.ok` check, redirect cleanup, `caches.open(CACHE_NAME)`, and cache-first navigation/assets.
4. **Extension builds:** `npm run build:ext` completes cleanly and omits `pwaDevGuardPlugin` / `pwaServiceWorkerPlugin` artifacts.

### Manual Browser Checks
1. **Dev mode (`npm run dev`):**
   - Open `http://localhost:5173`.
   - Confirm served HTML omits `<link rel="manifest">`, the browser does not show a PWA Install button, and `Landing` shows `Dev mode — use npm run pwa for offline install`.
   - Uninstall any previously installed broken `localhost:5173` PWA if present.
2. **Local offline PWA (`npm run pwa` or `./run.sh --pwa`):**
   - Open `http://localhost:4173`.
   - Confirm `Landing` transitions to **Offline ready** and DevTools → Application → Service Workers shows `sw.js` active and controlling the page.
   - Install SeedVault as a PWA, stop the server with `Ctrl+C`, and launch the installed app.
   - Confirm zero shell network failures (`ERR_CONNECTION_REFUSED`) and working vault create/unlock/save offline.
3. **Update cycle:**
   - Rebuild and start again with `npm run pwa`.
   - Reopen the installed SeedVault app, confirm `UpdateBanner` appears, click **Reload to update**, wait for **Offline ready**, stop the server again, and confirm the updated version launches offline.

### Definition of Done (Traceability to `fix-offline-pwa.plan.md`)
- [ ] Every slice implemented via Red → Green → Refactor with deterministic, passing tests in `npm test`.
- [ ] `vite dev` strips `<link rel="manifest" ...>` and never offers a broken offline install.
- [ ] On-disk `index.html` and `src/pwa/__tests__/pwaAssets.test.ts` remain intact.
- [ ] Production `sw.js` uses `{ cache: 'reload' }`, rejects failed precaches, strips `response.redirected`, scopes lookups to `CACHE_NAME`, hashes `public/` static assets, and serves navigations/assets cache-first offline.
- [ ] `Landing` displays subtle `role="status"` offline-readiness states (`'ready'`, `'installing'`, `'dev'`, `'error'`), hides `'unsupported'`, and never introduces `role="alert"` when Web Crypto is available.
- [ ] `npm run pwa` and `./run.sh --pwa` build fresh assets and serve strictly on `http://localhost:4173`.
- [ ] `README.md` documents the full local offline PWA install, server-stop, uninstall, and update workflow.
- [ ] `npm run typecheck`, `npm test`, `npm run build`, and `npm run build:ext` all succeed cleanly.
