# Browser Extensions (Chrome, Firefox & Safari)

SeedVault builds from the same codebase into zero-permission **Manifest V3** browser extensions for **Google Chrome**, **Mozilla Firefox**, and **Apple Safari (macOS & iOS)**.

Clicking the toolbar icon opens SeedVault in a dedicated extension tab (or focuses the already-open tab via `SEEDVAULT_FOCUS_PING`) without requesting `"tabs"`, `"storage"`, or any host permissions. All decrypted vault state stays strictly in tab memory and extension pages enforce `connect-src 'none'`.

## Build & Package Commands

```bash
# Build individual extension targets
npm run build:ext:chrome   # -> dist-ext/chrome/
npm run build:ext:firefox  # -> dist-ext/firefox/
npm run build:ext:safari   # -> dist-ext/safari/

# Build all three targets
npm run build:ext

# Create Chrome Web Store, Firefox AMO, and AMO source-review zips
npm run ext:package
# -> dist-ext/seedvault-chrome-v<version>.zip
# -> dist-ext/seedvault-firefox-v<version>.zip
# -> dist-ext/seedvault-source-v<version>.zip

# Generate the Safari Xcode wrapper project (macOS + Xcode required)
npm run ext:safari:xcode   # -> safari/SeedVault
```

The default web/PWA build (`npm run build` → `dist/`) is unaffected.

---

## Local Installation & Testing

### Chrome (Desktop)
1. Run `npm run build:ext:chrome`.
2. Open `chrome://extensions` and enable **Developer mode**.
3. Click **Load unpacked** and select `dist-ext/chrome/`.
4. Click the SeedVault toolbar icon. Confirm:
   - Zero manifest warnings or permission requests.
   - Switching tabs and clicking the toolbar icon again focuses the existing SeedVault tab instead of opening a duplicate.
   - DevTools Console shows zero CSP or Service Worker errors, and Network shows zero outbound requests.
   - Create → Save (File System Access picker) → Lock → Open → Unlock works end-to-end.

### Firefox (Desktop)
1. Run `npm run build:ext:firefox`.
2. Open `about:debugging#/runtime/this-firefox`.
3. Click **Load Temporary Add-on…** and select `dist-ext/firefox/manifest.json`.
4. Click the SeedVault toolbar icon. Confirm zero manifest warnings, single-tab reuse, and the full create → download `.vault` → lock → upload `.vault` → unlock flow.
5. Optionally validate the release archive with Mozilla's linter:
   ```bash
   npx addons-linter dist-ext/seedvault-firefox-v*.zip
   ```

### Safari (macOS)
1. Prerequisites: macOS with full **Xcode** installed and selected via `xcode-select`.
2. Run `npm run ext:safari:xcode` (optionally set `SAFARI_BUNDLE_ID=com.yourcompany.seedvault`).
3. Open `safari/SeedVault/SeedVault.xcodeproj` in Xcode and run the macOS scheme.
4. In Safari, open **Settings → Advanced** and enable **Show features for web developers**.
5. Check **Develop → Allow Unsigned Extensions**.
6. Enable **SeedVault** in **Safari → Settings → Extensions**.
7. Click the SeedVault toolbar icon and confirm it opens/focuses the `safari-web-extension://` tab and that creating, downloading, and re-uploading a `.vault` file succeeds cleanly.

---

## Store Submission Checklists

### Chrome Web Store
- [ ] Register a Chrome Web Store Developer account (one-time \$5 fee).
- [ ] Bump `package.json` `version` using 1–4 numeric dot-separated segments (no prerelease tags such as `-beta.1`).
- [ ] Run `npm run build:ext:chrome && npm run ext:package`.
- [ ] Upload `dist-ext/seedvault-chrome-v<version>.zip` (contains `manifest.json` at archive root).
- [ ] Confirm the Permissions Justification tab lists **zero requested permissions** and **zero host permissions**.
- [ ] Privacy practices: declare **"Does not collect or use user data"** and link a hosted privacy policy URL stating that SeedVault runs 100% locally with `connect-src 'none'`.
- [ ] Upload required store graphics:
  - `128×128` icon (`extension/icons/icon-128.png`)
  - At least one `1280×800` (or `640×400`) screenshot
  - `440×280` small promo tile

### Firefox Add-ons (AMO)
- [ ] Create a free Mozilla Add-ons (AMO) developer account.
- [ ] Set a permanent `FIREFOX_GECKO_ID` before your first release (e.g. `FIREFOX_GECKO_ID=seedvault@yourdomain.com npm run build:ext:firefox`). Gecko IDs **cannot** be changed after publishing.
- [ ] Verify `browser_specific_settings.gecko` in `dist-ext/firefox/manifest.json` declares `strict_min_version: "128.0"` and `data_collection_permissions.required: ["none"]`.
- [ ] Run `npm run ext:package` and upload:
  - Extension package: `dist-ext/seedvault-firefox-v<version>.zip`
  - Source code archive (required for minified/bundled code): `dist-ext/seedvault-source-v<version>.zip`
- [ ] Include reproducible build instructions for AMO reviewers:
  ```text
  Environment: Node.js 22 LTS, npm 10+
  Commands:
    npm ci
    FIREFOX_GECKO_ID=<your-gecko-id> npm run build:ext:firefox
  Output: dist-ext/firefox/
  ```
- [ ] Run `npx addons-linter dist-ext/seedvault-firefox-v<version>.zip` to catch warnings before submitting.

### Safari (macOS & iOS App Store)
- [ ] Prerequisites: macOS, Xcode, and an active **Apple Developer Program** membership (\$99/yr).
- [ ] Generate the Xcode project with your reverse-DNS bundle identifier:
  ```bash
  SAFARI_BUNDLE_ID=com.yourdomain.seedvault npm run ext:safari:xcode
  ```
- [ ] In Xcode, open `safari/SeedVault/SeedVault.xcodeproj` and configure **Signing & Capabilities** (Team, Bundle Identifiers, App Groups if needed) for both the macOS/iOS host app target and the Safari Web Extension target.
- [ ] Customize the host container app screen: Apple App Review requires the host app to clearly explain how users enable SeedVault in Safari Settings (and avoid acting as a blank shell).
- [ ] App Store Connect privacy nutrition label: declare **"Data Not Collected"**.
- [ ] Export compliance: answer encryption questions honestly in App Store Connect (and set `ITSAppUsesNonExemptEncryption` appropriately in `Info.plist`; SeedVault uses only standard OS/Web Crypto `AES-256-GCM` and `PBKDF2-HMAC-SHA256` for user-owned encrypted files).
- [ ] Archive, validate, and upload macOS/iOS builds from Xcode Organizer.
