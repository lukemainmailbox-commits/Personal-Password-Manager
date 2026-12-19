# Browser Extension Packaging Plan (Chrome Web Store, Safari & Firefox)

## Goal

Update SeedVault so it builds from the existing codebase into self-contained, zero-permission Manifest V3 browser extensions ready for local installation and store distribution on the **Chrome Web Store**, **Firefox Add-ons (AMO)**, and **Safari (macOS & iOS App Store)**, without disrupting the existing static web / offline PWA build.

---

## Scope

### In Scope
- **Dedicated extension-tab launcher with single-tab reuse:** Clicking the browser toolbar icon opens SeedVault's full UI (`index.html`) in a dedicated extension tab—or focuses the existing SeedVault tab if one is already open—using **zero manifest permissions** (`"permissions": []`, no `host_permissions`, no `storage`).
- **Per-browser Manifest V3 build targets:** Extend Vite and add small, zero-dependency build utilities to generate isolated, store-compliant MV3 outputs:
  - `dist-ext/chrome/` + `dist-ext/seedvault-chrome-v<version>.zip` (Chrome Web Store)
  - `dist-ext/firefox/` + `dist-ext/seedvault-firefox-v<version>.zip` + reproducible source archive for AMO review (Firefox Add-ons)
  - `dist-ext/safari/` + repeatable `xcrun safari-web-extension-converter` script generating an Xcode wrapper project for macOS/iOS Safari Web Extension signing & App Store submission
- **Preserve existing web / offline PWA build:** `npm run build` continues to emit `dist/` (with `sw.js`, `manifest.webmanifest`, and meta CSP) identically for GitHub Pages and static hosts.
- **Extension-safe runtime guards:**
  - Prevent PWA Service Worker registration (`src/pwa/registerSw.ts`) under extension protocols (`chrome-extension:`, `moz-extension:`, `safari-web-extension:`).
  - Defer `URL.revokeObjectURL` briefly in `src/storage/fileAdapter.ts` (`downloadVaultFile`) so WebKit/Safari extension tabs do not abort Blob `.vault` downloads on the same tick.
- **Extension icons:** Generate crisp PNG icons from `public/favicon.svg` in `extension/icons/` covering all Chrome, Firefox, and Safari sizes (`16`, `32`, `48`, `96`, `128`, `256`, `512`).
- **Unit & component tests:** Add deterministic Vitest coverage for manifest generation, HTML/bundle extension transforms, background launcher behavior, tab-focus bridge, protocol-guarded SW registration, and deferred Blob revocation.
- **Packaging scripts, optional CI artifact workflow, and store-submission documentation:** Add `package.json` scripts, packaging/archiving helper scripts, and step-by-step developer-loading and store-publishing instructions in `docs/BROWSER_EXTENSIONS.md` (linked from `README.md`).

### Out of Scope
- **Web-page autofill & content scripts:** Injecting scripts into websites (`<all_urls>`, `activeTab`, form detection, credential fill overlays). Keeping this out of scope preserves SeedVault's zero-permission, zero-website-access security model and avoids invasive store permission warnings; autofill can be designed as a separate future phase if desired.
- **Persisting unlocked vault state or seed phrases across browser restarts:** Decrypted state remains strictly in tab memory (no `browser.storage.local` or `browser.storage.session`), matching SeedVault's zero-storage security invariant.
- **Automated store uploads via API credentials:** CI builds and attaches unsigned `.zip` artifacts only; store uploads, Apple Developer signing/notarization, and store listing metadata are executed manually by the maintainer.
- **Chrome Side Panel / Firefox Sidebar UI layouts:** SeedVault's workspace is designed for a full tab; compact sidebar layouts can be evaluated separately.

---

## Key Design Decisions (For Review)

1. **Dedicated extension tab instead of toolbar popup:**
   - **Recommended:** Omit `action.default_popup` and handle `action.onClicked` to open/focus SeedVault in a full extension tab.
   - *Why:* In Chrome, Firefox, and Safari, an extension popup closes and destroys its JavaScript context the instant focus leaves it—meaning opening an OS file picker (`showOpenFilePicker` / `<input type="file">`) or switching tabs to paste a copied password immediately terminates the popup and wipes the in-memory vault. A full tab preserves file pickers, Blob downloads, `beforeunload` unsaved-changes protection, auto-lock, and clipboard clear across all three browsers.
2. **Zero-permission single-tab reuse (no `"tabs"` permission, no background in-memory state):**
   - **Recommended:** On `action.onClicked`, the background script sends `{ type: 'SEEDVAULT_FOCUS_PING' }` via `runtime.sendMessage`. An open SeedVault extension tab replies (via `tabs.getCurrent()`, which does not require `"tabs"` permission) with `{ tabId, windowId }`. The background script focuses it via `tabs.update(tabId, { active: true })` and (where supported, i.e., non-iOS) `windows.update(windowId, { focused: true })`. If no tab responds, it opens `tabs.create({ url: runtime.getURL('index.html') })`.
   - *Why:* Survives MV3 service worker / Safari non-persistent background termination without storing state in `browser.storage.*`, and avoids requesting `"tabs"` (which triggers Chrome/Firefox "Read your browsing history" warnings).
3. **Zero-dependency custom Vite extension build vs. WXT / Plasmo / CRXJS:**
   - **Recommended:** Extend Vite directly with a small, auditable `vite/extensionManifest.ts` + `vite/extensionPlugin.ts` and a thin `src/extension/browserApi.ts` wrapper (matching `vite/pwaPlugin.ts`).
   - *Why:* Keeps a zero-knowledge password manager free of large third-party extension frameworks, makes every line of the extension manifest and background script trivial to audit, and avoids breaking the existing Vitest / Tailwind v4 / PWA Vite setup.
4. **Per-browser `manifest.json` generation from a single typed source:**
   - **Recommended:** Emit tailored MV3 manifests per target (`chrome`, `firefox`, `safari`) instead of shipping one lowest-common-denominator manifest with cross-browser warning keys.
   - *Why:* Chrome warns on `browser_specific_settings` and `background.scripts`; Firefox MV3 requires `background.scripts`, `browser_specific_settings.gecko.id`, and `data_collection_permissions: { required: ["none"] }`; Safari requires non-persistent MV3 background execution and ignores `browser_specific_settings`. Compiling `background.ts` as a self-contained IIFE (`background.js`) works cleanly across all three.
5. **CSP moved from HTML `<meta>` to `manifest.json` in extension builds:**
   - Extension pages do not support `<meta http-equiv="Content-Security-Policy">`; instead, extension builds omit the `<meta>` tag (and `<link rel="manifest">`) and enforce the equivalent strict policy in `manifest.json` under `content_security_policy.extension_pages` (keeping `connect-src 'none'`, `script-src 'self'`, `object-src 'none'`).
6. **Safari Xcode wrapper generated on demand (not committed by default):**
   - **Recommended:** Ignore generated `safari/` Xcode wrapper artifacts in `.gitignore` and provide a repeatable `npm run ext:safari:xcode` script invoking `xcrun safari-web-extension-converter` against `dist-ext/safari/`.
   - *Alternative:* Commit the `safari/` Xcode project once generated if you plan to customize the native macOS/iOS container app SwiftUI views or App Store entitlements long-term.

---

## Browser & Store Compatibility Matrix

| Dimension | Chrome Web Store | Firefox Add-ons (AMO) | Safari (macOS & iOS App Store) |
| :--- | :--- | :--- | :--- |
| **Manifest** | MV3 (`background.service_worker`) | MV3 (`background.scripts` event page) | MV3 (`background.service_worker`, non-persistent) |
| **Permissions** | `[]` (none) | `[]` (none) | `[]` (none) |
| **Browser-specific keys** | None | `browser_specific_settings.gecko` (`id`, `strict_min_version: "128.0"`, `data_collection_permissions.required: ["none"]`) | None (bundle ID configured in Xcode project) |
| **Icons** | `16`, `32`, `48`, `128` PNG | `16`, `32`, `48`, `96`, `128` PNG | `16`, `32`, `48`, `96`, `128`, `256`, `512` PNG |
| **Vault File I/O** | File System Access API (`showOpenFilePicker` / `showSaveFilePicker`) | `<input type="file">` + Blob download | `<input type="file">` + Blob download (`browser.downloads` is unsupported in Safari) |
| **Deliverable** | `seedvault-chrome-v<ver>.zip` | `seedvault-firefox-v<ver>.zip` + source zip | Signed macOS/iOS `.app` / `.ipa` built via Xcode |
| **Store prerequisites** | CWS Developer account (\$5), privacy policy URL & "no data collected" disclosure, screenshots | Free AMO account, source code archive + build instructions for minified bundle | Apple Developer Program (\$99/yr), macOS + Xcode, container app UI, App Store privacy label, encryption export compliance (`ITSAppUsesNonExemptEncryption`) |

---

## Implementation Steps (In Order)

1. **Generate extension PNG icon assets**
   - Render crisp PNG icons from `public/favicon.svg` into `extension/icons/` at `16`, `32`, `48`, `96`, `128`, `256`, and `512` px (`icon-16.png` … `icon-512.png`).
   - Keep them outside `public/` so the web/PWA `dist/` bundle stays unchanged and lean.

2. **Add cross-browser extension API wrapper & tab-focus bridge**
   - Create `src/extension/browserApi.ts`:
     - Detect extension runtime cleanly (`globalThis.browser` vs `globalThis.chrome`) and return `null` on normal web/PWA pages.
     - Normalize `runtime.getURL`, `runtime.sendMessage`, `runtime.onMessage`, `tabs.create`, `tabs.getCurrent`, `tabs.update`, and optional `windows.update` (safe on iOS Safari where `windows` is unavailable).
     - Use the `sendResponse` + `return true` callback convention in `onMessage` listeners so async responses work identically in Chrome, Firefox, and Safari.
   - Create `src/extension/tabBridge.ts`:
     - Export `registerExtensionTabBridge(api?)` (returning a cleanup function) that listens for `{ type: 'SEEDVAULT_FOCUS_PING' }`, resolves `tabs.getCurrent()`, and responds with `{ tabId, windowId }`.
     - Wire it into `src/App.tsx` inside a `useEffect` (no-op when not running inside an extension).

3. **Create the MV3 background launcher script**
   - Create `extension/background.ts`:
     - Export a pure, testable handler `openOrFocusVaultTab(api)` and register `api.action.onClicked.addListener(...)` synchronously at top level (required for MV3 service workers and Safari non-persistent backgrounds).
     - Behavior: send `SEEDVAULT_FOCUS_PING`; if a valid `tabId` is returned, focus the tab (`tabs.update(tabId, { active: true })`) and its window if `windowId` + `windows?.update` exist; otherwise open a new tab at `runtime.getURL('index.html')`.

4. **Guard web/PWA-only runtime APIs & Safari Blob download timing**
   - Update `src/pwa/registerSw.ts`:
     - Guard `registerServiceWorker` so it is a no-op unless `window.location.protocol` is `'http:'` or `'https:'` (in addition to `isProd` and `'serviceWorker' in navigator`), ensuring it never attempts to register `./sw.js` in `chrome-extension:`, `moz-extension:`, or `safari-web-extension:` tabs.
   - Update `src/storage/fileAdapter.ts`:
     - In `downloadVaultFile`, defer `urlApi.revokeObjectURL(objectUrl)` briefly (e.g., `setTimeout` with a default `1000` ms delay, injectable via `DownloadDeps` for deterministic unit tests) so Safari/WebKit extension tabs reliably start reading the Blob before revocation.

5. **Implement per-browser MV3 manifest builder & Vite extension build plugin**
   - Create `vite/extensionManifest.ts`:
     - Export `EXTENSION_CSP` (`default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'none'; object-src 'none'; base-uri 'self'; form-action 'self'`).
     - Export `validateExtensionVersion(version)` rejecting non-numeric prerelease suffixes (requiring `^\d+(\.\d+){0,3}$`).
     - Export `buildExtensionManifest(target: 'chrome' | 'firefox' | 'safari', options)` producing strictly valid per-browser MV3 manifests with zero permissions, `action` (no popup), icon maps, `content_security_policy.extension_pages`, target-appropriate `background` block, and Firefox `browser_specific_settings.gecko` (with configurable Gecko extension ID via env/default and `data_collection_permissions: { required: ['none'] }`).
   - Create `vite/extensionPlugin.ts`:
     - Export pure helpers `stripPwaHtmlTags(html)` (removes `<link rel="manifest">`, `apple-mobile-web-app-*` meta tags, and `robots` meta tag if unneeded) and `extensionBuildPlugin(target)`:
       - Emits `manifest.json` from `buildExtensionManifest`.
       - Copies `extension/icons/*.png` into `icons/` in the target bundle.
       - Builds `extension/background.ts` as a standalone IIFE `background.js` (using Vite/esbuild or Rollup output so no external imports remain).
       - Excludes PWA-only public assets (`manifest.webmanifest`, `.nojekyll`, `icons/icon-maskable-512.png`, `icons/icon-192.png`) from extension output directories.
   - Update `vite.config.ts`:
     - Read `VITE_BUILD_TARGET` (`'web'` default | `'chrome'` | `'firefox'` | `'safari'`).
     - When `'web'`: keep current config (`dist/`, `productionCspPlugin()`, `pwaServiceWorkerPlugin()`) 100% unchanged.
     - When an extension target: set `build.outDir = dist-ext/<target>`, disable `productionCspPlugin()` and `pwaServiceWorkerPlugin()`, set `build.emptyOutDir = true`, and register `extensionBuildPlugin(target)`.
   - Update `tsconfig.json` `"include"` to include `"extension"` so `extension/background.ts` is strictly type-checked.

6. **Add packaging scripts, `.gitignore` updates, and optional CI build workflow**
   - Create `scripts/package-extensions.mjs`:
     - Zips `dist-ext/chrome/` → `dist-ext/seedvault-chrome-v<version>.zip` and `dist-ext/firefox/` → `dist-ext/seedvault-firefox-v<version>.zip` with `manifest.json` at archive root (no extra parent folder).
     - Optionally generates `dist-ext/seedvault-source-v<version>.zip` (excluding `node_modules`, `dist`, `dist-ext`, `.git`, `.tools`, `*.vault`) for Firefox AMO source-code review.
   - Create `scripts/build-safari-xcode.sh`:
     - Verifies macOS + `xcrun safari-web-extension-converter` availability, builds `dist-ext/safari/`, and runs `xcrun safari-web-extension-converter dist-ext/safari --project-location safari --app-name SeedVault --bundle-identifier "${SAFARI_BUNDLE_ID:-com.seedvault.app}" --copy-resources --no-open --force` (with clear error output if Xcode is not installed).
   - Update `package.json` scripts:
     - `build:ext:chrome`, `build:ext:firefox`, `build:ext:safari`, `build:ext`, `ext:package`, `ext:safari:xcode`.
   - Update `.gitignore` to ignore `dist-ext/` and `safari/`.
   - *(Optional)* Add `.github/workflows/build-extensions.yml` (`workflow_dispatch` + version tags `v*`) running `npm ci`, `npm run typecheck`, `npm test`, `npm run build:ext`, and `npm run ext:package`, uploading Chrome, Firefox, and AMO source zip artifacts.

7. **Write deterministic unit & component tests**
   - Create `src/extension/__tests__/extensionManifest.test.ts`:
     - Happy paths: valid Chrome, Firefox, and Safari MV3 manifests; zero permissions; strict `extension_pages` CSP with `connect-src 'none'`; Chrome omits `browser_specific_settings` and `background.scripts`; Firefox includes `gecko.id`, `strict_min_version`, `data_collection_permissions.required: ['none']`, and `background.scripts`; Safari uses non-persistent `background.service_worker` and full icon set.
     - Sad paths: rejects invalid/prerelease version strings (e.g. `1.0.0-beta.1`, empty string) and invalid Firefox Gecko IDs.
   - Create `src/extension/__tests__/extensionPlugin.test.ts`:
     - Verifies `stripPwaHtmlTags` removes PWA manifest/apple-web-app tags while keeping title, favicon, root div, and module script intact.
     - Verifies `extension/icons/*.png` exist and have exact PNG IHDR dimensions matching manifest declarations.
   - Create `src/extension/__tests__/background.test.ts`:
     - Happy paths: focuses existing tab & window when ping succeeds; creates new tab at `index.html` when no tab is open (ping rejects or returns empty).
     - Edge cases: skips `windows.update` safely when `windows` API is absent (iOS Safari) or `windowId` is undefined; falls back to `tabs.create` if `tabs.update` throws (stale/closed tab race).
   - Create `src/extension/__tests__/tabBridge.test.ts`:
     - Responds with `{ tabId, windowId }` on `SEEDVAULT_FOCUS_PING` and returns `true`; ignores unrelated messages; no-ops cleanly outside an extension runtime; removes listener on cleanup.
   - Update `src/pwa/__tests__/registerSw.test.ts`:
     - Verify `registerServiceWorker` is a no-op under `chrome-extension:`, `moz-extension:`, and `safari-web-extension:` protocols.
   - Update `src/storage/__tests__/fileAdapter.test.ts`:
     - Verify `downloadVaultFile` schedules and executes `revokeObjectURL` after the configured delay (using Vitest fake timers) without breaking synchronous test determinism.

8. **Write developer-loading & store-submission documentation**
   - Create `docs/BROWSER_EXTENSIONS.md` covering:
     - **Local installation & testing** in Chrome (`chrome://extensions` → Load unpacked `dist-ext/chrome`), Firefox (`about:debugging#/runtime/this-firefox` → Load Temporary Add-on `dist-ext/firefox/manifest.json`), and Safari (run `npm run ext:safari:xcode`, build in Xcode, enable Safari *Develop → Allow Unsigned Extensions*, enable in *Safari → Settings → Extensions*).
     - **Chrome Web Store submission checklist:** Developer Dashboard setup, uploading `seedvault-chrome-v<version>.zip`, declaring zero permissions & "does not collect or use user data", hosting a privacy policy page, and required store graphic dimensions (`128x128` icon, `1280x800` screenshots, `440x280` promo tile).
     - **Firefox Add-ons (AMO) submission checklist:** Setting a permanent `FIREFOX_GECKO_ID` (cannot be changed after first release), uploading `seedvault-firefox-v<version>.zip` + `seedvault-source-v<version>.zip`, documenting exact Node/npm build steps for AMO reviewers, and verifying `data_collection_permissions`.
     - **Safari (macOS & iOS App Store) submission checklist:** Prerequisites (macOS + Xcode + paid Apple Developer Program membership), configuring Signing & Capabilities / Team ID / Bundle IDs in Xcode, customizing the host container app screen (Apple requires the host app to clearly explain how to enable the extension in Safari Settings), App Store Connect privacy nutrition label ("Data Not Collected"), and encryption export compliance (`ITSAppUsesNonExemptEncryption` / standard cryptography declaration).
   - Update `README.md` with a concise **Browser Extensions (Chrome, Firefox & Safari)** section linking to `docs/BROWSER_EXTENSIONS.md` and listing the new `package.json` scripts.

---

## Files Likely to Be Touched

| Action | Path | Purpose |
| :--- | :--- | :--- |
| Create | `extension/icons/icon-{16,32,48,96,128,256,512}.png` | PNG icons for Chrome, Firefox, and Safari extension manifests & toolbar |
| Create | `extension/background.ts` | Zero-permission MV3 background launcher (focus existing tab or open new tab) |
| Create | `src/extension/browserApi.ts` | Minimal typed cross-browser `browser`/`chrome` runtime wrapper |
| Create | `src/extension/tabBridge.ts` | Extension-page listener replying with current `tabId`/`windowId` to focus pings |
| Create | `vite/extensionManifest.ts` | Typed per-browser MV3 `manifest.json` builder & version validator |
| Create | `vite/extensionPlugin.ts` | Vite plugin emitting extension manifest, icons, IIFE `background.js`, and clean HTML |
| Modify | `vite.config.ts` | Support `VITE_BUILD_TARGET` (`web` \| `chrome` \| `firefox` \| `safari`) while keeping web/PWA default unchanged |
| Modify | `tsconfig.json` | Include `extension` directory in strict TypeScript checking |
| Modify | `src/App.tsx` | Wire `registerExtensionTabBridge()` in `useEffect` (no-op outside extensions) |
| Modify | `src/pwa/registerSw.ts` | Guard SW registration to `http:`/`https:` protocols only |
| Modify | `src/storage/fileAdapter.ts` | Defer `URL.revokeObjectURL` briefly for WebKit/Safari Blob download reliability |
| Create | `scripts/package-extensions.mjs` | Zip Chrome, Firefox, and AMO source archives from `dist-ext/` |
| Create | `scripts/build-safari-xcode.sh` | Run `xcrun safari-web-extension-converter` on macOS to build the Safari Xcode wrapper |
| Modify | `package.json` | Add `build:ext:*`, `build:ext`, `ext:package`, and `ext:safari:xcode` scripts |
| Modify | `.gitignore` | Ignore `dist-ext/` and generated `safari/` output |
| Create | `.github/workflows/build-extensions.yml` | *(Optional)* CI workflow to verify and package Chrome/Firefox extension zips |
| Create | `src/extension/__tests__/extensionManifest.test.ts` | Unit tests for Chrome/Firefox/Safari MV3 manifests and validation |
| Create | `src/extension/__tests__/extensionPlugin.test.ts` | Unit tests for HTML PWA-tag stripping and extension icon dimensions |
| Create | `src/extension/__tests__/background.test.ts` | Unit tests for single-tab focus/open logic and iOS/stale-tab edge cases |
| Create | `src/extension/__tests__/tabBridge.test.ts` | Unit tests for `SEEDVAULT_FOCUS_PING` listener and cleanup |
| Modify | `src/pwa/__tests__/registerSw.test.ts` | Add tests confirming SW registration is skipped on extension protocols |
| Modify | `src/storage/__tests__/fileAdapter.test.ts` | Update/add fake-timer tests for deferred `revokeObjectURL` |
| Create | `docs/BROWSER_EXTENSIONS.md` | Local install and Chrome Web Store / Firefox AMO / Safari App Store publishing guide |
| Modify | `README.md` | Document extension build scripts and link to `docs/BROWSER_EXTENSIONS.md` |

---

## Edge Cases Considered

- **Popup dismissal on file picker / tab switch:** Eliminated by launching SeedVault in a dedicated extension tab instead of an `action.default_popup`.
- **Service worker / event page unload:** Zero state is kept in `background.ts`; tab discovery uses a live `SEEDVAULT_FOCUS_PING` message rather than an in-memory `tabId` variable.
- **Stale tab ID race:** If the previously responding tab closes before `tabs.update` runs, `openOrFocusVaultTab` catches the error and falls back to `tabs.create`.
- **iOS Safari missing `windows` API:** `windows.update` is feature-detected and skipped cleanly when unavailable.
- **Firefox MV3 `background` & AMO disclosures:** Uses `background.scripts` (not `service_worker`), explicit `gecko.id`, `strict_min_version: "128.0"`, and `data_collection_permissions.required: ["none"]`, plus a clean source zip for AMO reviewers.
- **Safari `browser.downloads` absence & Blob timing:** Never relies on `browser.downloads`; uses standard `<input type="file">` and `<a download>` in a full `safari-web-extension://` tab with deferred `URL.revokeObjectURL`.
- **PWA vs. extension isolation:** Extension builds omit `sw.js`, `manifest.webmanifest`, `.nojekyll`, and `<meta http-equiv="Content-Security-Policy">`, while `registerServiceWorker` refuses to run on non-`http(s):` origins. The default `npm run build` PWA pipeline remains untouched.
- **Store version validation:** `validateExtensionVersion` fails the build early if `package.json` contains a prerelease suffix (e.g. `-rc.1`) rejected by Chrome/Safari manifests.
- **Zero-network guarantee preserved:** Extension manifests enforce `connect-src 'none'` in `content_security_policy.extension_pages` and request zero `host_permissions`.

---

## Verification Plan

### Automated Checks (to be run manually by Luke)
1. Type-checking: `npm run typecheck`
2. Full test suite: `npm test` — specifically verifying:
   - `src/extension/__tests__/extensionManifest.test.ts`
   - `src/extension/__tests__/extensionPlugin.test.ts`
   - `src/extension/__tests__/background.test.ts`
   - `src/extension/__tests__/tabBridge.test.ts`
   - `src/pwa/__tests__/registerSw.test.ts`
   - `src/storage/__tests__/fileAdapter.test.ts`
   - All existing crypto, state, component, PWA, and integration tests remain green.
3. Build & package checks:
   - `npm run build` — verify web/PWA `dist/` still emits `sw.js`, `manifest.webmanifest`, and `<meta http-equiv="Content-Security-Policy">`.
   - `npm run build:ext && npm run ext:package` — verify `dist-ext/chrome/`, `dist-ext/firefox/`, `dist-ext/safari/`, and the Chrome/Firefox release zips contain `manifest.json`, `background.js`, `index.html` (no meta CSP, no manifest link), `assets/*`, and `icons/*`, with no `sw.js`.

### Manual Browser Checks
1. **Chrome (`dist-ext/chrome`):**
   - Load unpacked at `chrome://extensions` (zero manifest warnings or errors).
   - Confirm permission prompt lists zero special permissions.
   - Click toolbar icon → opens SeedVault tab; switch tabs and click icon again → focuses the existing tab without opening a duplicate.
   - Verify DevTools Console has zero CSP/SW errors and Network tab shows zero outbound requests.
   - Create a vault, add/edit an entry, save via File System Access picker (timestamped `.vault`), copy password, lock, and re-open/unlock the saved `.vault` file.
2. **Firefox (`dist-ext/firefox`):**
   - Load `dist-ext/firefox/manifest.json` via `about:debugging#/runtime/this-firefox` (zero manifest warnings).
   - Verify toolbar click opens/focuses single tab, zero console/CSP errors, and full create → download `.vault` → lock → upload `.vault` → unlock flow.
   - Optionally validate the packaged `.zip` with Mozilla's `addons-linter` (`npx addons-linter dist-ext/seedvault-firefox-v*.zip`).
3. **Safari (`dist-ext/safari` via macOS + Xcode):**
   - Run `npm run ext:safari:xcode` to generate the Xcode wrapper project, open it in Xcode, and run the macOS scheme.
   - Enable *Safari → Settings → Advanced → Show features for web developers*, check *Develop → Allow Unsigned Extensions*, and enable SeedVault in *Safari → Settings → Extensions*.
   - Confirm toolbar icon opens/focuses the `safari-web-extension://` tab, creating/downloading a `.vault` file succeeds cleanly without empty/aborted Blob downloads, and uploading/unlocking that `.vault` file works end-to-end.
