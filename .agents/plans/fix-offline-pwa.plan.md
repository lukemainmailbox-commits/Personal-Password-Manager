# Fix Offline PWA When Local Dev Server Is Stopped

## Goal

Make SeedVault work reliably as an offline Progressive Web App (PWA) even when the local server is not running, by preventing broken PWA installation from the Vite dev server, hardening the production Service Worker to serve the app shell cache-first offline, surfacing offline-readiness status in the UI, and providing a deterministic local build-and-preview workflow.

---

## Root Cause Analysis

- **Primary — Dev server (`npm run dev` / `./run.sh`) offers a broken, non-offline PWA install:**
  - `index.html` unconditionally includes `<link rel="manifest" href="./manifest.webmanifest" />`, which allows modern Chromium browsers on `http://localhost:5173` to present the **Install** button even when no Service Worker is registered.
  - Meanwhile, `vite/pwaPlugin.ts` sets `apply: 'build'`, so `sw.js` is never emitted or served during `vite dev`.
  - `src/pwa/registerSw.ts` intentionally skips registration when `!isProd`, and Vite's live ESM/HMR dev pipeline cannot run offline.
  - Once the dev server stops, launching the installed PWA hits a dead `localhost:5173` origin (`ERR_CONNECTION_REFUSED`).
- **Secondary — Production Service Worker (`vite/pwaPlugin.ts` → `dist/sw.js`) offline fragility:**
  - The `fetch` handler serves navigation requests (`request.mode === 'navigate'`) **network-first** (`fetch(request).catch(() => caches.match('./index.html'))`). When the local server is stopped, every launch hits a network failure (or hangs / serves wrong content if another process or proxy later listens on that port). During a pending SW update, network-first navigation can also fetch a newer `index.html` referencing uncached JS/CSS chunks.
  - `caches.match(...)` is unscoped (searches across all caches rather than `caches.open(CACHE_NAME)`), and a missing `./index.html` match resolves to `undefined` inside `event.respondWith(...)`.
  - `install` uses `cache.addAll(PRECACHE_URLS)` with default HTTP caching and does not strip `response.redirected` flags, which breaks navigation responses on clean-URL static hosts that redirect `/index.html` → `/`.
  - `computeCacheVersion` only hashes Rollup `bundle` outputs and ignores `public/` static assets (`manifest.webmanifest`, `favicon.svg`, `icons/*.png`), so manifest or icon updates do not bump `sw.js`.
- **Tertiary — Missing readiness feedback & unstable local preview origin:**
  - The UI gives no indication of when `sw.js` has finished precaching and activating (safe to stop the local server) versus running in non-offline dev mode.
  - `npm run preview` does not build first and omits `--strictPort`, allowing port drift (different origin, orphaning an installed PWA) or serving a stale `dist/` directory.

---

## Scope

### In Scope
- **Dev-mode manifest guard:** Add `pwaDevGuardPlugin()` (`apply: 'serve'`) in `vite/pwaPlugin.ts` and register it in `vite.config.ts` to strip `<link rel="manifest" ...>` during `vite dev` while leaving `index.html` on disk and `src/pwa/__tests__/pwaAssets.test.ts` intact.
- **Hardened cache-first production Service Worker (`vite/pwaPlugin.ts`):**
  - `install`: fetch each `PRECACHE_URLS` entry with `{ cache: 'reload' }`, verify `response.ok`, rebuild a clean `new Response(...)` when `response.redirected` is true, and store entries in `CACHE_NAME`.
  - `fetch`: ignore non-`GET` and cross-origin requests; open `CACHE_NAME` strictly; for `request.mode === 'navigate'`, serve precached `new URL('./index.html', self.registration.scope)` **cache-first** (falling back to `fetch(request)` only on cache miss); for other same-origin `GET` requests, serve `cache.match(request)` cache-first with `fetch(request)` fallback.
  - `computeCacheVersion`: also hash `public/` static PWA assets (`STATIC_PWA_ASSETS`) when present on disk so icon/manifest changes trigger a new cache hash.
- **Offline-readiness status indicator:**
  - Extend `src/pwa/registerSw.ts` and `src/hooks/usePwaUpdate.ts` to report `OfflineStatus = 'ready' | 'installing' | 'dev' | 'unsupported' | 'error'`.
  - Render a subtle `role="status"` indicator on `src/components/Landing.tsx` (wired through `src/App.tsx`), never using `role="alert"`, and hidden when status is `'unsupported'` (e.g., browser extension protocols).
- **Deterministic local PWA workflow:** Add `"pwa": "vite build && vite preview --port 4173 --strictPort"` to `package.json` and `--pwa` flag support in `run.sh`.
- **Unit & component tests:** Update and expand deterministic Vitest tests in `src/pwa/__tests__/pwaPlugin.test.ts`, `src/pwa/__tests__/registerSw.test.ts`, `src/hooks/__tests__/usePwaUpdate.test.ts`, and `src/components/__tests__/Landing.test.tsx`.
- **Documentation:** Update `README.md` with why `npm run dev` cannot install offline, how to uninstall a broken `localhost:5173` PWA, how to install/update locally via `npm run pwa` / `./run.sh --pwa` and stop the server once `"Offline ready"` appears, and hosting caveats (HTTPS / GitHub Pages for mobile/iOS & multi-device use, avoiding clearing `localhost:4173` site data).

### Out of Scope
- Caching Vite dev server (`npm run dev`) modules or HMR connections offline.
- Caching `.vault` files or decrypted vault contents in Cache Storage, IndexedDB, or Web Storage.
- Adding Workbox / `vite-plugin-pwa` or native desktop wrappers (Electron / Tauri).
- Modifying MV3 browser extension builds (`dist-ext/*`), beyond preserving compatibility.

---

## Key Design Decisions

1. **Cache-first navigation with `sw.js` byte-diff update checks:**
   - Serving the precached `index.html` and hashed assets strictly cache-first makes offline launches instant and immune to `ERR_CONNECTION_REFUSED`, slow connections, or another process binding the same local port later.
   - Updates still work cleanly because the browser independently checks `sw.js` for byte changes whenever the server is reachable, triggering the existing `UpdateBanner` flow on version bumps without mixing old/new HTML and JS/CSS chunks.
2. **Block PWA installability in `vite dev` via `pwaDevGuardPlugin()` (`apply: 'serve'`):**
   - Keep `pwaServiceWorkerPlugin()` scoped to `apply: 'build'` and add a separate `pwaDevGuardPlugin()` scoped to `apply: 'serve'` that strips `<link rel="manifest" ...>` from the served HTML in dev mode.
   - This prevents users from accidentally installing a dead `localhost:5173` PWA while leaving the on-disk `index.html` untouched for builds and `pwaAssets.test.ts`.
3. **Fixed local origin (`--port 4173 --strictPort`):**
   - A PWA installation is tied to its exact origin (`scheme + host + port`). Building first and failing loudly if port `4173` is already in use guarantees consistent install and update behavior without silently drifting to another port or serving a stale `dist/`.
4. **Non-`alert` status presentation on `Landing.tsx`:**
   - Offline status uses `role="status"` rather than `role="alert"` so it remains non-intrusive, preserves `Landing.test.tsx`'s existing `queryByRole('alert')` assertions, and stays hidden for `'unsupported'` contexts such as MV3 extension tabs.

---

## Implementation Steps (In Order)

1. **Harden `vite/pwaPlugin.ts` and add dev-mode manifest guard**
   - Export `stripManifestLink(html: string): string` and `pwaDevGuardPlugin(): Plugin` (`apply: 'serve'`, using `transformIndexHtml` to remove `<link rel="manifest" ...>` during `vite dev`).
   - Update `generateServiceWorkerSource(cacheName, precacheUrls)`:
     - In `install`, fetch each URL in `PRECACHE_URLS` with `{ cache: 'reload' }`, throw if `!response.ok`, construct a clean `new Response(...)` copy when `response.redirected` is true (preserving headers/status/statusText and body without the redirected flag), and write it into `CACHE_NAME`.
     - In `fetch`, ignore non-`GET` and cross-origin requests; open `CACHE_NAME` explicitly via `caches.open(CACHE_NAME)`; for `request.mode === 'navigate'`, resolve `cache.match(new URL('./index.html', self.registration.scope))` **cache-first** and fall back to `fetch(request)` only if absent; for other same-origin `GET` requests, resolve `cache.match(request)` cache-first and fall back to `fetch(request)`.
   - In `pwaServiceWorkerPlugin()`'s `generateBundle`, include on-disk `public/` files matching `STATIC_PWA_ASSETS` in the `CacheVersionEntry[]` list passed to `computeCacheVersion` so manifest or icon changes bump the cache version.

2. **Register `pwaDevGuardPlugin()` in `vite.config.ts`**
   - For web builds (`!isExtension`), include `pwaDevGuardPlugin()` alongside `productionCspPlugin()` and `pwaServiceWorkerPlugin()` (Vite automatically runs each according to `apply: 'serve'` vs `apply: 'build'`).

3. **Report offline-readiness status in `src/pwa/registerSw.ts` and `src/hooks/usePwaUpdate.ts`**
   - Export `OfflineStatus = 'ready' | 'installing' | 'dev' | 'unsupported' | 'error'` from `src/pwa/registerSw.ts`.
   - Add optional `onStatusChange?: (status: OfflineStatus) => void` to `RegisterSwOptions`:
     - Emit `'dev'` when `!isProd`.
     - Emit `'unsupported'` when protocol is not `http:` / `https:` or `serviceWorker` is missing.
     - Emit `'installing'` while registering / waiting for first-time activation.
     - Emit `'ready'` immediately when `serviceWorker.controller` is already set, or once the newly installed worker activates / claims the client (`controllerchange` or `state === 'activated'`).
     - Emit `'error'` when `serviceWorker.register()` rejects (without throwing).
   - Expose `offlineStatus: OfflineStatus` from `usePwaUpdate` (defaulting cleanly and resetting/cleaning up on unmount).

4. **Display subtle offline status on `src/components/Landing.tsx` (wired in `src/App.tsx`)**
   - Add optional `offlineStatus?: OfflineStatus` prop to `Landing`.
   - Render a compact `role="status"` line/badge for `'ready'` (`Offline ready`), `'installing'` (`Preparing offline mode...`), `'dev'` (`Dev mode — use npm run pwa for offline install`), and `'error'` (`Offline mode unavailable`); render nothing for `'unsupported'` or when omitted.
   - Pass `offlineStatus` from `usePwaUpdate` in `src/App.tsx` to `Landing`.

5. **Add deterministic local PWA scripts to `package.json` and `run.sh`**
   - Add `"pwa": "vite build && vite preview --port 4173 --strictPort"` to `package.json` scripts.
   - Support an optional `--pwa` flag in `run.sh` that runs `exec npm run pwa` (forwarding any extra arguments after `--pwa`, while keeping default `./run.sh` behavior running `npm run dev`).

6. **Update & add Vitest unit and component tests**
   - `src/pwa/__tests__/pwaPlugin.test.ts`:
     - Verify `stripManifestLink` and `pwaDevGuardPlugin` (`apply: 'serve'`).
     - Verify `computeCacheVersion` changes when a `public/` static asset changes.
     - Verify generated `sw.js` uses `{ cache: 'reload' }`, checks `response.ok`, strips `response.redirected`, opens `CACHE_NAME` strictly, and serves navigations and assets cache-first.
     - Simulate the generated SW's `fetch` handler with a mocked `caches` API and a rejecting `fetch()` to confirm offline navigations and assets still resolve cleanly from `CACHE_NAME`.
   - `src/pwa/__tests__/registerSw.test.ts`:
     - Verify `onStatusChange` transitions for `'dev'`, `'unsupported'` (missing SW and non-HTTP protocols), `'installing'` → `'ready'` on first activation, immediate `'ready'` when already controlled, and `'error'` on rejected registration.
   - `src/hooks/__tests__/usePwaUpdate.test.ts`:
     - Verify initial `offlineStatus` and updates propagated via `onStatusChange`.
   - `src/components/__tests__/Landing.test.tsx`:
     - Verify each visible `offlineStatus` renders with `role="status"` (without introducing a `role="alert"`), and `'unsupported'` renders no status indicator.

7. **Update `README.md`**
   - Document why `npm run dev` / `./run.sh` cannot be installed as an offline PWA.
   - Add steps to uninstall any previously installed broken `http://localhost:5173` PWA.
   - Document the local offline PWA workflow: run `npm run pwa` (or `./run.sh --pwa`), open `http://localhost:4173`, wait for **Offline ready**, install the app, stop the server (`Ctrl+C`), and launch the installed app offline.
   - Document how to update the locally installed PWA (run `npm run pwa` again, reopen the app, click **Reload to update** in the banner, then stop the server).
   - Note hosting caveats: keep browser site data for `localhost:4173` intact (clearing it removes the precached shell), and use HTTPS hosting (e.g., GitHub Pages) for mobile/iOS and multi-device installs.

---

## Files Likely to Be Touched

| Action | Path | Purpose |
| :--- | :--- | :--- |
| Modify | `vite/pwaPlugin.ts` | Add `stripManifestLink` / `pwaDevGuardPlugin`, harden `install` & cache-first scoped `fetch`, hash `public/` static assets |
| Modify | `vite.config.ts` | Register `pwaDevGuardPlugin()` for web builds |
| Modify | `src/pwa/registerSw.ts` | Add `OfflineStatus` type and `onStatusChange` lifecycle reporting |
| Modify | `src/hooks/usePwaUpdate.ts` | Expose `offlineStatus` from `registerSw` |
| Modify | `src/components/Landing.tsx` | Render subtle `role="status"` offline-readiness indicator |
| Modify | `src/App.tsx` | Pass `offlineStatus` from `usePwaUpdate` to `Landing` |
| Modify | `package.json` | Add `"pwa": "vite build && vite preview --port 4173 --strictPort"` script |
| Modify | `run.sh` | Support `--pwa` flag to invoke `npm run pwa` |
| Modify | `src/pwa/__tests__/pwaPlugin.test.ts` | Tests for dev guard, static-asset hashing, hardened SW source, and simulated offline `fetch` |
| Modify | `src/pwa/__tests__/registerSw.test.ts` | Tests for `onStatusChange` lifecycle transitions |
| Modify | `src/hooks/__tests__/usePwaUpdate.test.ts` | Tests for `offlineStatus` state exposure |
| Modify | `src/components/__tests__/Landing.test.tsx` | Tests for `role="status"` offline indicators and `'unsupported'` omission |
| Modify | `README.md` | Document offline PWA install/update workflow, uninstalling old `localhost:5173` PWAs, and hosting caveats |

---

## Edge Cases Considered

- **Dev-server install trap:** Stripping `<link rel="manifest" ...>` in `vite dev` prevents browsers from offering a broken install on `http://localhost:5173`.
- **First-visit activation race:** Users who install and immediately stop the server before precaching/activation completes would miss assets; surfacing `'installing'` → `'ready'` makes it clear when it is safe to stop the server.
- **Stopped server / `ERR_CONNECTION_REFUSED`:** Cache-first navigation returns the precached `index.html` immediately without waiting on or failing due to a dead origin.
- **Another server later binding port `4173`:** Cache-first navigation prevents another local app on `http://localhost:4173` from hijacking the installed SeedVault launch.
- **Redirected `/index.html` responses:** Rebuilding redirected responses during `install` prevents browser errors when navigating under clean-URL static hosts.
- **Port collision under `--strictPort`:** If port `4173` is already occupied, `npm run pwa` exits clearly instead of silently drifting to `4174` and splitting origins.
- **Query strings on navigation URLs:** Matching `new URL('./index.html', self.registration.scope)` instead of the raw navigation `request` ensures launches with query params (e.g., `?source=pwa`) still hit the cached shell.
- **Extension protocols & private browsing:** Non-HTTP protocols emit `'unsupported'` (hidden indicator); rejected SW registration in private/restricted browsing emits `'error'` without breaking core vault functionality.
- **`public/` icon or manifest updates:** Hashing `STATIC_PWA_ASSETS` from disk in `generateBundle` ensures `sw.js` changes and triggers updates even when JS/CSS bundles are unchanged.

---

## Verification Plan

### Automated Checks (to be run manually by Luke)
1. Type-checking: `npm run typecheck`
2. Full test suite: `npm test` (confirming updated/new tests in `src/pwa/__tests__/pwaPlugin.test.ts`, `src/pwa/__tests__/registerSw.test.ts`, `src/hooks/__tests__/usePwaUpdate.test.ts`, and `src/components/__tests__/Landing.test.tsx`)
3. Production web build: `npm run build` — verify `dist/sw.js` contains cache-first navigation, `{ cache: 'reload' }`, redirect cleanup, and scoped `caches.open(CACHE_NAME)`.
4. Extension builds: `npm run build:ext` — confirm MV3 extension outputs remain unaffected.

### Manual Browser Checks
1. **Dev mode (`npm run dev`):**
   - Open `http://localhost:5173`.
   - Confirm page HTML omits `<link rel="manifest">`, the browser does not offer a PWA Install button, and Landing shows the dev-mode status hint.
   - If a broken `localhost:5173` PWA was previously installed, uninstall it from the browser's apps manager.
2. **Local offline PWA (`npm run pwa` or `./run.sh --pwa`):**
   - Open `http://localhost:4173`.
   - Confirm Landing transitions to **Offline ready** and DevTools → Application → Service Workers shows `sw.js` active and controlling the page.
   - Install SeedVault as a PWA.
   - Stop the local server with `Ctrl+C`.
   - Launch the installed SeedVault app: confirm it opens cleanly with zero shell network failures (`ERR_CONNECTION_REFUSED`) and creating/unlocking/saving a `.vault` file works fully offline.
3. **Update cycle:**
   - Rebuild and restart with `npm run pwa`.
   - Reopen the installed SeedVault app: confirm `UpdateBanner` appears, click **Reload to update**, wait for **Offline ready**, stop the server again, and confirm the updated version still launches offline.
