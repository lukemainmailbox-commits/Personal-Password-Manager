export type ExtensionTarget = 'chrome' | 'firefox' | 'safari';

export const EXTENSION_TARGETS: readonly ExtensionTarget[] = [
  'chrome',
  'firefox',
  'safari',
];

export const DEFAULT_FIREFOX_GECKO_ID = 'seedvault@seedvault.app';

export const EXTENSION_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

export interface ExtensionManifest {
  manifest_version: 3;
  name: string;
  version: string;
  description: string;
  permissions: string[];
  icons: Record<string, string>;
  action: {
    default_title: string;
    default_icon: Record<string, string>;
    default_popup?: undefined;
  };
  background: { service_worker: string } | { scripts: string[] };
  content_security_policy: {
    extension_pages: string;
  };
  browser_specific_settings?: {
    gecko: {
      id: string;
      strict_min_version: string;
      data_collection_permissions: {
        required: string[];
      };
    };
  };
}

export interface BuildExtensionManifestOptions {
  version: string;
  geckoId?: string;
}

const VERSION_PATTERN = /^\d+(?:\.\d+){0,3}$/;
const GECKO_EMAIL_ID_PATTERN = /^[a-zA-Z0-9._-]+@[a-zA-Z0-9._-]+\.[a-zA-Z0-9._-]+$/;
const GECKO_UUID_ID_PATTERN =
  /^\{[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\}$/;

const TARGET_ICON_SIZES: Record<ExtensionTarget, readonly number[]> = {
  chrome: [16, 32, 48, 128],
  firefox: [16, 32, 48, 96, 128],
  safari: [16, 32, 48, 96, 128, 256, 512],
};

function buildIconMap(sizes: readonly number[]): Record<string, string> {
  const map: Record<string, string> = {};
  for (const size of sizes) {
    map[String(size)] = `icons/icon-${size}.png`;
  }
  return map;
}

export function validateExtensionVersion(version: string): string {
  if (!VERSION_PATTERN.test(version)) {
    throw new Error(
      `Invalid extension version "${version}". Expected 1 to 4 dot-separated numeric segments (e.g. "0.1.0").`,
    );
  }
  return version;
}

export function validateGeckoId(geckoId: string): string {
  if (!GECKO_EMAIL_ID_PATTERN.test(geckoId) && !GECKO_UUID_ID_PATTERN.test(geckoId)) {
    throw new Error(
      `Invalid Firefox gecko ID "${geckoId}". Expected an email-style ID or braced UUID.`,
    );
  }
  return geckoId;
}

export function buildExtensionManifest(
  target: ExtensionTarget,
  options: BuildExtensionManifestOptions,
): ExtensionManifest {
  const version = validateExtensionVersion(options.version);
  const icons = buildIconMap(TARGET_ICON_SIZES[target]);
  const actionIcons = buildIconMap([16, 32, 48]);

  const base: ExtensionManifest = {
    manifest_version: 3,
    name: 'SeedVault — Portable Offline Password Manager',
    version,
    description:
      'Portable, zero-knowledge offline password manager unlocked by a 12-word BIP-39 seed phrase.',
    permissions: [],
    icons,
    action: {
      default_title: 'Open SeedVault',
      default_icon: actionIcons,
    },
    background:
      target === 'firefox'
        ? { scripts: ['background.js'] }
        : { service_worker: 'background.js' },
    content_security_policy: {
      extension_pages: EXTENSION_CSP,
    },
  };

  if (target === 'firefox') {
    const geckoId = validateGeckoId(options.geckoId ?? DEFAULT_FIREFOX_GECKO_ID);
    base.browser_specific_settings = {
      gecko: {
        id: geckoId,
        strict_min_version: '128.0',
        data_collection_permissions: {
          required: ['none'],
        },
      },
    };
  }

  return base;
}
