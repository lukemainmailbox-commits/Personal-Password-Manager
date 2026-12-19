# TDD Implementation Plan — Browser Extension Packaging (Chrome Web Store, Safari & Firefox)

> **Source Product Spec:** [browser-extension-packaging.plan.md](./browser-extension-packaging.plan.md) (kept intact as the natural-language specification)  
> **Methodology:** Strict Test-Driven Development (**Red → Green → Refactor**)

---

## Goal

Deliver SeedVault's zero-permission Manifest V3 browser extension targets for the **Chrome Web Store**, **Firefox Add-ons (AMO)**, and **Safari (macOS & iOS App Store)**—complete with single-tab reuse, extension-safe runtime guards, packaging scripts, and store-submission documentation—using strict vertical-slice TDD while keeping the existing web/PWA build untouched.

## Scope

### In Scope
- Typed per-browser MV3 manifest builder (`vite/extensionManifest.ts`) and version validator for `chrome`, `firefox`, and `safari` targets.
- Extension PNG icon set (`extension/icons/icon-{16,32,48,96,128,256,512}.png`) and custom zero-dependency Vite extension build plugin (`vite/extensionPlugin.ts`) integrated into `vite.config.ts` via `VITE_BUILD_TARGET`.
- Minimal cross-browser `browser`/`chrome` runtime wrapper (`src/extension/browserApi.ts`), extension-page tab-focus bridge (`src/extension/tabBridge.ts`), and MV3 background launcher (`extension/background.ts`) using zero permissions (`"permissions": []`).
- Extension-safe runtime guards: `http:`/`https:` protocol gating in `src/pwa/registerSw.ts`, deferred `URL.revokeObjectURL` in `src/storage/fileAdapter.ts` for WebKit/Safari Blob downloads, and `App.tsx` lifecycle wiring.
- Packaging scripts (`scripts/package-extensions.mjs`, `scripts/build-safari-xcode.sh`), `package.json` scripts, `.gitignore` updates, optional CI artifact workflow (`.github/workflows/build-extensions.yml`), and store-submission documentation (`docs/BROWSER_EXTENSIONS.md`, `README.md`).

### Out of Scope
- Web-page autofill, content scripts, or host permissions (`<all_urls>`, `activeTab`).
- Persisting unlocked vault payloads or seed phrases in `browser.storage.local` or `browser.storage.session`.
- Automated store publishing with store API keys or Apple signing certificates.
- Chrome Side Panel or Firefox Sidebar compact layouts.

---

## 1. TDD Rules & Testing Strategy

Every vertical slice below follows the same loop:

1. **Red:** Write the smallest failing test(s) specifying one behavior from [browser-extension-packaging.plan.md](./browser-extension-packaging.plan.md). Confirm the new test fails for the expected reason (tests are executed manually by Luke).
2. **Green:** Write the minimum implementation required to make the test pass.
3. **Refactor:** Clean up duplication, naming, and types while keeping the entire suite green.

### Test Tooling & Conventions
- **Test Runner:** `vitest` (`npm test` / `npm run test:watch`)
- **UI & DOM Testing:** `@testing-library/react`, `@testing-library/user-event`, `@testing-library/jest-dom`, `jsdom`
- **Deterministic, Injectable Dependencies:** Avoid mutating real browser globals in unit tests:
  - `getExtensionApi(globalObj = globalThis)` accepts an injectable global object.
  - `registerExtensionTabBridge(api)` and `openOrFocusVaultTab(api)` accept a structural `ExtensionApi` interface so mocks need no unsafe casts.
  - `registerServiceWorker(options)` accepts an injectable `protocol` string (defaulting to `window.location.protocol`).
  - `downloadVaultFile(content, fileName, deps)` accepts injectable `revokeDelayMs` / timer behavior and is tested with `vi.useFakeTimers()` for complete determinism.
  - `App` accepts an optional `registerTabBridge` prop alongside existing `isCryptoSupported` and `registerSw` props.
- **Preserved Security & PWA Invariants:** Keep `PRODUCTION_CSP`, `dist/` PWA tests (`src/pwa/__tests__/*`), real Web Crypto integration tests (`pbkdf2Iterations={1_000}`), and `localStorage.length === 0` / `sessionStorage.length === 0` assertions green throughout.
- **Behaviour Over Implementation:** Assert observable contracts (manifest JSON structure, CSP directives, PNG IHDR dimensions, tab focus/create calls, listener cleanup, protocol no-ops, timed Blob revocation) rather than internal implementation details.

---

## 2. Implementation Slices

### Slice 1: Per-Browser MV3 Manifest Builder & Version Validator
**Goal:** Generate strictly valid, zero-permission Manifest V3 `manifest.json` objects tailored to Chrome, Firefox, and Safari from a single typed source of truth, failing early on store-incompatible version strings or Gecko IDs.  
**Files:** `vite/extensionManifest.ts`, `src/extension/__tests__/extensionManifest.test.ts`

- **Red (write failing tests first):**
  1. `validateExtensionVersion` accepts valid 1-to-4 segment numeric versions (`"0.1.0"`, `"1.0"`, `"1.2.3.4"`) and rejects empty strings, prerelease tags (`"1.0.0-beta.1"`), leading/trailing whitespace or letters (`"v1.0.0"`), and more than 4 numeric segments.
  2. `EXTENSION_CSP` enforces `default-src 'self'`, `script-src 'self'`, `style-src 'self' 'unsafe-inline'`, `img-src 'self' data:`, `font-src 'self'`, `connect-src 'none'`, `object-src 'none'`, `base-uri 'self'`, and `form-action 'self'`.
  3. **Chrome manifest (`target: 'chrome'`):** Emits `manifest_version: 3`, `permissions: []`, `action` with `default_title` and `default_icon` (and **no** `default_popup`), `background: { service_worker: 'background.js' }` (and **no** `scripts` key), `icons` for `16`/`32`/`48`/`128`, `content_security_policy.extension_pages === EXTENSION_CSP`, and omits `browser_specific_settings`.
  4. **Firefox manifest (`target: 'firefox'`):** Emits `manifest_version: 3`, `permissions: []`, `action` without `default_popup`, `background: { scripts: ['background.js'] }` (and **no** `service_worker` key), `icons` for `16`/`32`/`48`/`96`/`128`, `content_security_policy.extension_pages === EXTENSION_CSP`, and `browser_specific_settings.gecko` containing `id`, `strict_min_version: '128.0'`, and `data_collection_permissions: { required: ['none'] }`.
  5. **Safari manifest (`target: 'safari'`):** Emits `manifest_version: 3`, `permissions: []`, `action` without `default_popup`, `background: { service_worker: 'background.js' }`, `icons` covering `16`/`32`/`48`/`96`/`128`/`256`/`512`, `content_security_policy.extension_pages === EXTENSION_CSP`, and omits `browser_specific_settings`.
  6. **Sad paths:** Throws a clear error when `version` fails validation or when `target: 'firefox'` is given an empty/malformed `geckoId`.
- **Green:** Create `vite/extensionManifest.ts` exporting `ExtensionTarget`, `EXTENSION_CSP`, `validateExtensionVersion`, and `buildExtensionManifest`.
- **Refactor:** Share common MV3 base fields cleanly across targets while keeping target-specific branches concise and strictly typed.

---

### Slice 2: Extension PNG Icon Assets & Vite Extension Build Plugin
**Goal:** Provide crisp extension PNG icons and extend Vite so `VITE_BUILD_TARGET=chrome|firefox|safari` outputs clean MV3 bundles into `dist-ext/<target>` while leaving the default `npm run build` (`dist/` PWA) untouched.  
**Files:** `extension/icons/icon-{16,32,48,96,128,256,512}.png`, `vite/extensionPlugin.ts`, `vite.config.ts`, `tsconfig.json`, `src/extension/__tests__/extensionPlugin.test.ts`

- **Red (write failing tests first):**
  1. **Icon asset contract:** Every icon file `extension/icons/icon-{16,32,48,96,128,256,512}.png` exists on disk, begins with the 8-byte PNG signature, and has exact IHDR width/height matching its filename (`16×16` through `512×512`).
  2. **`stripPwaHtmlTags`:** Removes `<link rel="manifest" ...>`, `<meta name="apple-mobile-web-app-capable" ...>`, `<meta name="apple-mobile-web-app-title" ...>`, and `<meta http-equiv="Content-Security-Policy" ...>` while preserving `<title>`, `<link rel="icon" ...>`, `<div id="root">`, and Vite's `<script type="module" ...>` tag.
  3. **`extensionBuildPlugin(target)`:** Sets `apply: 'build'`, transforms `index.html` via `stripPwaHtmlTags`, emits `manifest.json` matching `buildExtensionManifest(target, ...)`, emits `icons/icon-*.png` for every icon declared in the target manifest, emits a standalone `background.js` asset, and excludes PWA-only files (`manifest.webmanifest`, `.nojekyll`, `sw.js`, `icons/icon-maskable-512.png`, `icons/icon-192.png`) from the output.
  4. **`vite.config.ts` target routing:**
     - With `VITE_BUILD_TARGET` unset or `'web'`: preserves `dist` output directory, `productionCspPlugin`, and `pwaServiceWorkerPlugin`.
     - With `VITE_BUILD_TARGET=chrome`, `firefox`, or `safari`: sets `build.outDir` to `dist-ext/<target>`, sets `build.emptyOutDir: true`, registers `extensionBuildPlugin`, and omits `productionCspPlugin` and `pwaServiceWorkerPlugin`.
     - Throws a clear error on an unrecognized `VITE_BUILD_TARGET` value (e.g., `'opera'`).
- **Green:**
  - Generate `extension/icons/icon-{16,32,48,96,128,256,512}.png` from `public/favicon.svg`.
  - Create `vite/extensionPlugin.ts` exporting `stripPwaHtmlTags`, `PWA_ONLY_OUTPUT_FILES`, and `extensionBuildPlugin`.
  - Update `vite.config.ts` to select web vs. extension plugins and output directory from `VITE_BUILD_TARGET`.
  - Update `tsconfig.json` `"include"` to `["src", "vite", "extension", "vite.config.ts"]`.
- **Refactor:** Ensure `background.ts` compiles to a self-contained IIFE `background.js` with zero external ESM imports so Chrome SW, Firefox MV3 event page, and Safari MV3 SW all execute it identically.

---

### Slice 3: Cross-Browser Extension API Wrapper & Tab-Focus Bridge
**Goal:** Normalize `browser` (Firefox/Safari) and `chrome` (Chromium) WebExtension APIs with zero external dependencies and enable an open SeedVault extension tab to report its `{ tabId, windowId }` on focus pings without requiring the `"tabs"` permission.  
**Files:** `src/extension/browserApi.ts`, `src/extension/tabBridge.ts`, `src/extension/__tests__/browserApi.test.ts`, `src/extension/__tests__/tabBridge.test.ts`

- **Red (write failing tests first):**
  - `src/extension/__tests__/browserApi.test.ts`:
    1. Returns `null` when neither `browser.runtime?.id` nor `chrome.runtime?.id` exists (normal web/PWA context).
    2. Prefers `globalObj.browser` over `globalObj.chrome` when both are defined.
    3. Normalizes promise-returning (`browser.*`) and callback-style (`chrome.*` with `runtime.lastError`) calls for `runtime.sendMessage`, `tabs.create`, `tabs.getCurrent`, `tabs.update`, and `windows.update`.
    4. Leaves `windows` undefined/optional cleanly when `windows` API is absent (iOS Safari).
  - `src/extension/__tests__/tabBridge.test.ts`:
    5. When `api` is `null` (web/PWA context), `registerExtensionTabBridge(null)` is a safe no-op returning a cleanup function.
    6. Registers a `runtime.onMessage` listener; when receiving `{ type: 'SEEDVAULT_FOCUS_PING' }`, returns `true` synchronously (required by Chrome for async `sendResponse`), resolves `api.tabs.getCurrent()`, and invokes `sendResponse({ tabId, windowId })`.
    7. Ignores unrelated message payloads (returns `undefined`, does not call `tabs.getCurrent` or `sendResponse`).
    8. Handles `tabs.getCurrent()` returning `undefined` or rejecting without unhandled promise rejections (responds `{ tabId: null, windowId: null }` or cleanly resolves).
    9. Invoking the returned cleanup function detaches the `runtime.onMessage` listener.
- **Green:** Implement `src/extension/browserApi.ts` and `src/extension/tabBridge.ts` exporting `FOCUS_PING_MESSAGE_TYPE`, `getExtensionApi`, and `registerExtensionTabBridge`.
- **Refactor:** Keep `ExtensionApi` interfaces minimal so both `tabBridge.ts` and `extension/background.ts` share the exact same typed contract.

---

### Slice 4: MV3 Background Launcher (`extension/background.ts`)
**Goal:** Open SeedVault in a dedicated extension tab on toolbar icon click, or focus the already-open SeedVault tab without storing in-memory background state or requesting `"tabs"` permission.  
**Files:** `extension/background.ts`, `src/extension/__tests__/background.test.ts`

- **Red (write failing tests first):**
  1. **Focus existing tab (desktop):** When `runtime.sendMessage({ type: 'SEEDVAULT_FOCUS_PING' })` resolves with `{ tabId: 42, windowId: 7 }`, calls `tabs.update(42, { active: true })` and `windows.update(7, { focused: true })`, and does **not** call `tabs.create`.
  2. **Focus existing tab (iOS Safari / missing `windows` API):** When `api.windows` is `undefined` or `windowId` is `undefined`, calls `tabs.update(42, { active: true })` and succeeds without throwing.
  3. **Open new tab when none exists:** When `runtime.sendMessage` rejects (e.g., `"Receiving end does not exist"`) or resolves with `undefined` / missing `tabId`, calls `tabs.create({ url: api.runtime.getURL('index.html') })`.
  4. **Stale tab race fallback:** When `runtime.sendMessage` returns `{ tabId: 42, windowId: 7 }` but `tabs.update(42, ...)` rejects (tab closed mid-flight), catches the error and falls back to `tabs.create({ url: api.runtime.getURL('index.html') })`.
  5. **Top-level listener registration:** `registerBackgroundLauncher(api)` registers an `action.onClicked` listener synchronously and invokes `openOrFocusVaultTab(api)` when clicked.
- **Green:** Implement `extension/background.ts` exporting `openOrFocusVaultTab` and `registerBackgroundLauncher`, invoking `registerBackgroundLauncher(getExtensionApi())` at module top level (guarded so importing in unit tests with no extension global is a safe no-op).
- **Refactor:** Ensure zero module-level mutable tab state exists so MV3 service worker / Safari non-persistent background unload cannot break behavior.

---

### Slice 5: Extension-Safe Runtime Guards & App Integration
**Goal:** Prevent PWA Service Worker registration under extension origins, make Safari/WebKit Blob `.vault` downloads reliable via deferred object URL revocation, and wire the tab-focus bridge into `App.tsx`.  
**Files:** `src/pwa/registerSw.ts`, `src/pwa/__tests__/registerSw.test.ts`, `src/storage/fileAdapter.ts`, `src/storage/__tests__/fileAdapter.test.ts`, `src/App.tsx`, `src/__tests__/app.integration.test.tsx`

- **Red (write failing tests first):**
  - `src/pwa/__tests__/registerSw.test.ts`:
    1. When `protocol` is `'chrome-extension:'`, `'moz-extension:'`, `'safari-web-extension:'`, or `'file:'`, `registerServiceWorker` does **not** call `serviceWorker.register(...)`, attaches no listeners, and returns a no-op cleanup function.
    2. When `protocol` is `'http:'` or `'https:'` (and `isProd: true`), existing SW registration and update behavior continues unchanged.
  - `src/storage/__tests__/fileAdapter.test.ts`:
    3. Using `vi.useFakeTimers()`, `downloadVaultFile` creates the Blob URL, triggers `anchor.click()`, removes the anchor, does **not** revoke the URL synchronously on the same tick, and calls `urlApi.revokeObjectURL(objectUrl)` after the delay (`1000` ms default, or custom `revokeDelayMs`).
    4. Still schedules `revokeObjectURL` cleanup even if `anchor.click()` throws (no leaked object URL).
  - `src/__tests__/app.integration.test.tsx`:
    5. Mounting `<App registerTabBridge={mockRegisterTabBridge} />` calls `mockRegisterTabBridge()` once on mount and invokes its returned cleanup function on unmount.
    6. All existing end-to-end vault lifecycle, Secure Context, UpdateBanner, and zero-storage (`localStorage.length === 0`, `sessionStorage.length === 0`) tests remain green.
- **Green:**
  - Update `src/pwa/registerSw.ts` to accept optional `protocol?: string` (defaulting to `typeof window !== 'undefined' ? window.location.protocol : undefined`) and return early unless `protocol === 'http:' || protocol === 'https:'`.
  - Update `src/storage/fileAdapter.ts` (`DownloadDeps` + `downloadVaultFile`) to schedule `urlApi.revokeObjectURL(objectUrl)` via `setTimeout` (`revokeDelayMs = 1_000`) in a `finally` block.
  - Update `src/App.tsx` (`AppProps`) to accept optional `registerTabBridge = registerExtensionTabBridge` and invoke it in a `useEffect`.
- **Refactor:** Keep existing `fileAdapter.test.ts` assertions clean by wrapping timed download assertions in `vi.useFakeTimers()` / `vi.advanceTimersByTime(1_000)` / `vi.useRealTimers()` in `try/finally`.

---

### Slice 6: Packaging Scripts, Safari Xcode Wrapper, CI & Store Documentation
**Goal:** Provide repeatable npm scripts to build and zip Chrome, Firefox, and AMO-source archives, generate the Safari Xcode wrapper project on macOS, and document local testing plus Chrome Web Store, Firefox AMO, and Safari App Store submissions.  
**Files:** `scripts/package-extensions.mjs`, `scripts/build-safari-xcode.sh`, `src/extension/__tests__/packageExtensions.test.ts`, `package.json`, `.gitignore`, `.github/workflows/build-extensions.yml`, `docs/BROWSER_EXTENSIONS.md`, `README.md`

- **Red (write failing tests first):**
  - `src/extension/__tests__/packageExtensions.test.ts`:
    1. Pure helper `buildArchiveFileNames(version)` returns `seedvault-chrome-v<version>.zip`, `seedvault-firefox-v<version>.zip`, and `seedvault-source-v<version>.zip` and rejects invalid extension versions.
    2. Pure helper `shouldIncludeInSourceArchive(relativePath)` includes source files (`src/...`, `vite/...`, `extension/...`, `public/...`, `package.json`, `package-lock.json`, `vite.config.ts`, `tsconfig.json`, `index.html`) and excludes `node_modules/`, `dist/`, `dist-ext/`, `safari/`, `.git/`, `.tools/`, `.DS_Store`, and `*.vault`.
- **Green:**
  - Create `scripts/package-extensions.mjs` exporting `buildArchiveFileNames` and `shouldIncludeInSourceArchive`, plus CLI entry point creating root-level `manifest.json` zips for Chrome & Firefox and the AMO source zip.
  - Create `scripts/build-safari-xcode.sh` (executable) verifying macOS + `xcrun safari-web-extension-converter`, running `npm run build:ext:safari`, and converting `dist-ext/safari` into `safari/` (`--copy-resources --no-open --force`, configurable `SAFARI_BUNDLE_ID`).
  - Update `package.json` with `build:ext:chrome`, `build:ext:firefox`, `build:ext:safari`, `build:ext`, `ext:package`, and `ext:safari:xcode`.
  - Update `.gitignore` with `dist-ext/` and `safari/`.
  - *(Optional)* Create `.github/workflows/build-extensions.yml` (`workflow_dispatch` + `v*` tags) running `npm ci`, `npm run typecheck`, `npm test`, `npm run build:ext`, and `npm run ext:package`, and uploading the zip artifacts.
  - Create `docs/BROWSER_EXTENSIONS.md` (local loading + Chrome Web Store, Firefox AMO, and Safari App Store submission checklists, including AMO reproducible-build source upload and Apple encryption export compliance `ITSAppUsesNonExemptEncryption`) and link it from `README.md`.
- **Refactor:** Verify `scripts/package-extensions.mjs` uses clean cross-platform Node paths and exits non-zero with actionable error messages if `dist-ext/<target>/manifest.json` is missing.

---

## 3. Files Likely to Be Touched

| Action | Path | Slice | Purpose |
| :--- | :--- | :--- | :--- |
| Create | `vite/extensionManifest.ts` | 1 | Per-browser MV3 manifest builder, CSP constant, and version validator |
| Create | `src/extension/__tests__/extensionManifest.test.ts` | 1 | Unit tests for Chrome, Firefox, and Safari MV3 manifests |
| Create | `extension/icons/icon-{16,32,48,96,128,256,512}.png` | 2 | PNG extension icons rendered from `public/favicon.svg` |
| Create | `vite/extensionPlugin.ts` | 2 | Vite plugin emitting `manifest.json`, icons, IIFE `background.js`, and cleaned HTML |
| Modify | `vite.config.ts` | 2 | Target switching via `VITE_BUILD_TARGET` (`web` default untouched) |
| Modify | `tsconfig.json` | 2 | Include `extension` directory in strict TypeScript typechecking |
| Create | `src/extension/__tests__/extensionPlugin.test.ts` | 2 | Tests for HTML stripping, plugin outputs, config routing, and icon dimensions |
| Create | `src/extension/browserApi.ts` | 3 | Minimal typed cross-browser `browser`/`chrome` API wrapper |
| Create | `src/extension/tabBridge.ts` | 3 | Extension-page listener replying to `SEEDVAULT_FOCUS_PING` |
| Create | `src/extension/__tests__/browserApi.test.ts` | 3 | Unit tests for runtime detection, promise/callback normalization, optional `windows` |
| Create | `src/extension/__tests__/tabBridge.test.ts` | 3 | Unit tests for ping responses, message filtering, and cleanup |
| Create | `extension/background.ts` | 4 | Zero-permission MV3 background launcher (focus existing tab or open new tab) |
| Create | `src/extension/__tests__/background.test.ts` | 4 | Unit tests for focus/open flows, iOS Safari without `windows`, and stale-tab race |
| Modify | `src/pwa/registerSw.ts` | 5 | Restrict SW registration to `http:`/`https:` protocols only |
| Modify | `src/pwa/__tests__/registerSw.test.ts` | 5 | Tests verifying no-op on extension and `file:` protocols |
| Modify | `src/storage/fileAdapter.ts` | 5 | Defer `URL.revokeObjectURL` briefly for WebKit/Safari Blob download reliability |
| Modify | `src/storage/__tests__/fileAdapter.test.ts` | 5 | Fake-timer unit tests for deferred Blob URL revocation |
| Modify | `src/App.tsx` | 5 | Wire `registerExtensionTabBridge` in `useEffect` |
| Modify | `src/__tests__/app.integration.test.tsx` | 5 | Integration tests for extension tab-bridge mount/cleanup and zero-storage invariants |
| Create | `scripts/package-extensions.mjs` | 6 | Zip Chrome, Firefox, and AMO source archives |
| Create | `scripts/build-safari-xcode.sh` | 6 | macOS helper wrapping `xcrun safari-web-extension-converter` |
| Create | `src/extension/__tests__/packageExtensions.test.ts` | 6 | Unit tests for archive naming and AMO source exclusion rules |
| Modify | `package.json` | 6 | Add `build:ext:*`, `build:ext`, `ext:package`, `ext:safari:xcode` scripts |
| Modify | `.gitignore` | 6 | Ignore `dist-ext/` and generated `safari/` output |
| Create | `.github/workflows/build-extensions.yml` | 6 | *(Optional)* CI workflow verifying and packaging Chrome/Firefox zips |
| Create | `docs/BROWSER_EXTENSIONS.md` | 6 | Local install and Chrome Web Store / Firefox AMO / Safari App Store guide |
| Modify | `README.md` | 6 | Add browser extension scripts and link to `docs/BROWSER_EXTENSIONS.md` |

---

## 4. Verification Plan & Definition of Done

### Automated Checks (to be run manually by Luke)
1. **Type-checking:** `npm run typecheck` passes with zero errors (covering `src`, `vite`, `extension`, and `vite.config.ts`).
2. **Full test suite:** `npm test` passes all existing and new tests:
   - `src/extension/__tests__/extensionManifest.test.ts`
   - `src/extension/__tests__/extensionPlugin.test.ts`
   - `src/extension/__tests__/browserApi.test.ts`
   - `src/extension/__tests__/tabBridge.test.ts`
   - `src/extension/__tests__/background.test.ts`
   - `src/extension/__tests__/packageExtensions.test.ts`
   - `src/pwa/__tests__/registerSw.test.ts`
   - `src/storage/__tests__/fileAdapter.test.ts`
   - `src/__tests__/app.integration.test.tsx`
   - All existing crypto, state, component, hook, and PWA suites.
3. **Web/PWA regression build:** `npm run build` still emits `dist/` with `sw.js`, `manifest.webmanifest`, `.nojekyll`, and `<meta http-equiv="Content-Security-Policy">`.
4. **Extension builds & packaging:** `npm run build:ext && npm run ext:package` emits `dist-ext/chrome/`, `dist-ext/firefox/`, `dist-ext/safari/`, and root-level `manifest.json` zips with no `sw.js` or `<meta http-equiv="Content-Security-Policy">` in `index.html`.

### Manual Browser Checks
1. **Chrome (`dist-ext/chrome`):** Load unpacked at `chrome://extensions`; confirm zero manifest warnings and zero requested permissions; verify toolbar click opens/focuses a single tab, DevTools shows zero CSP/SW/network activity, and create → save (File System Access) → lock → open → unlock works end-to-end.
2. **Firefox (`dist-ext/firefox`):** Load `dist-ext/firefox/manifest.json` in `about:debugging#/runtime/this-firefox`; verify zero manifest warnings, single-tab open/focus, create → download `.vault` → lock → upload `.vault` → unlock flow, and optional `npx addons-linter dist-ext/seedvault-firefox-v*.zip` pass.
3. **Safari (`dist-ext/safari` via macOS + Xcode):** Run `npm run ext:safari:xcode`, build/run in Xcode, enable *Develop → Allow Unsigned Extensions* and activate SeedVault in *Safari → Settings → Extensions*; verify toolbar click opens/focuses the `safari-web-extension://` tab and creating/downloading/re-uploading a `.vault` file succeeds cleanly.

### Definition of Done (Traceability to `browser-extension-packaging.plan.md`)
- [ ] Every slice implemented via Red → Green → Refactor with deterministic, passing tests in `npm test`.
- [ ] `npm run typecheck`, `npm run build`, `npm run build:ext`, and `npm run ext:package` succeed cleanly.
- [ ] Chrome, Firefox, and Safari MV3 manifests declare zero permissions (`"permissions": []`) and enforce `connect-src 'none'` in `content_security_policy.extension_pages`.
- [ ] Clicking the toolbar icon opens or focuses a single SeedVault extension tab without in-memory background state or `"tabs"` permission.
- [ ] PWA Service Worker registration never executes under extension protocols, while the default web/PWA build remains unchanged.
- [ ] Safari Blob `.vault` downloads defer `URL.revokeObjectURL` reliably without breaking deterministic unit tests.
- [ ] Packaging scripts, Safari Xcode conversion script, and Chrome Web Store / Firefox AMO / Safari App Store documentation are complete.
