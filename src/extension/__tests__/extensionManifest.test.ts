import { describe, expect, it } from 'vitest';
import {
  DEFAULT_FIREFOX_GECKO_ID,
  EXTENSION_CSP,
  buildExtensionManifest,
  validateExtensionVersion,
} from '../../../vite/extensionManifest';

describe('extensionManifest', () => {
  describe('validateExtensionVersion', () => {
    it('accepts valid 1-to-4 segment numeric versions', () => {
      expect(validateExtensionVersion('0.1.0')).toBe('0.1.0');
      expect(validateExtensionVersion('1.0')).toBe('1.0');
      expect(validateExtensionVersion('1')).toBe('1');
      expect(validateExtensionVersion('1.2.3.4')).toBe('1.2.3.4');
    });

    it('rejects empty, prerelease, prefixed, whitespace-padded, or 5+ segment versions', () => {
      expect(() => validateExtensionVersion('')).toThrow(/version/i);
      expect(() => validateExtensionVersion('1.0.0-beta.1')).toThrow(/version/i);
      expect(() => validateExtensionVersion('v1.0.0')).toThrow(/version/i);
      expect(() => validateExtensionVersion(' 1.0.0')).toThrow(/version/i);
      expect(() => validateExtensionVersion('1.0.0 ')).toThrow(/version/i);
      expect(() => validateExtensionVersion('1.2.3.4.5')).toThrow(/version/i);
    });
  });

  describe('EXTENSION_CSP', () => {
    it('enforces strict zero-network extension_pages directives', () => {
      const directives = EXTENSION_CSP.split(';').map((d) => d.trim());
      expect(directives).toContain("default-src 'self'");
      expect(directives).toContain("script-src 'self'");
      expect(directives).toContain("style-src 'self' 'unsafe-inline'");
      expect(directives).toContain("img-src 'self' data:");
      expect(directives).toContain("font-src 'self'");
      expect(directives).toContain("connect-src 'none'");
      expect(directives).toContain("object-src 'none'");
      expect(directives).toContain("base-uri 'self'");
      expect(directives).toContain("form-action 'self'");
    });
  });

  describe('buildExtensionManifest', () => {
    it('builds a zero-permission Chrome MV3 manifest', () => {
      const manifest = buildExtensionManifest('chrome', { version: '0.1.0' });

      expect(manifest.manifest_version).toBe(3);
      expect(manifest.version).toBe('0.1.0');
      expect(manifest.permissions).toEqual([]);
      expect(manifest.action.default_title).toBeTruthy();
      expect(manifest.action.default_icon).toBeDefined();
      expect(manifest.action.default_popup).toBeUndefined();
      expect(manifest.background).toEqual({ service_worker: 'background.js' });
      expect('scripts' in manifest.background).toBe(false);
      expect(Object.keys(manifest.icons)).toEqual(['16', '32', '48', '128']);
      expect(manifest.content_security_policy.extension_pages).toBe(EXTENSION_CSP);
      expect(manifest.browser_specific_settings).toBeUndefined();
    });

    it('builds a zero-permission Firefox MV3 manifest with gecko settings', () => {
      const manifest = buildExtensionManifest('firefox', {
        version: '1.2.0',
        geckoId: 'custom@example.org',
      });

      expect(manifest.manifest_version).toBe(3);
      expect(manifest.version).toBe('1.2.0');
      expect(manifest.permissions).toEqual([]);
      expect(manifest.action.default_popup).toBeUndefined();
      expect(manifest.background).toEqual({ scripts: ['background.js'] });
      expect('service_worker' in manifest.background).toBe(false);
      expect(Object.keys(manifest.icons)).toEqual(['16', '32', '48', '96', '128']);
      expect(manifest.content_security_policy.extension_pages).toBe(EXTENSION_CSP);
      expect(manifest.browser_specific_settings).toEqual({
        gecko: {
          id: 'custom@example.org',
          strict_min_version: '128.0',
          data_collection_permissions: {
            required: ['none'],
          },
        },
      });
    });

    it('uses the default Firefox gecko ID when geckoId is omitted', () => {
      const manifest = buildExtensionManifest('firefox', { version: '0.1.0' });
      expect(manifest.browser_specific_settings?.gecko.id).toBe(DEFAULT_FIREFOX_GECKO_ID);
    });

    it('builds a zero-permission Safari MV3 manifest with full icon set', () => {
      const manifest = buildExtensionManifest('safari', { version: '0.1.0' });

      expect(manifest.manifest_version).toBe(3);
      expect(manifest.version).toBe('0.1.0');
      expect(manifest.permissions).toEqual([]);
      expect(manifest.action.default_popup).toBeUndefined();
      expect(manifest.background).toEqual({ service_worker: 'background.js' });
      expect(Object.keys(manifest.icons)).toEqual([
        '16',
        '32',
        '48',
        '96',
        '128',
        '256',
        '512',
      ]);
      expect(manifest.content_security_policy.extension_pages).toBe(EXTENSION_CSP);
      expect(manifest.browser_specific_settings).toBeUndefined();
    });

    it('throws on invalid version strings or malformed Firefox gecko IDs', () => {
      expect(() => buildExtensionManifest('chrome', { version: '1.0.0-alpha.1' })).toThrow(
        /version/i,
      );
      expect(() => buildExtensionManifest('safari', { version: '' })).toThrow(/version/i);
      expect(() =>
        buildExtensionManifest('firefox', { version: '0.1.0', geckoId: '' }),
      ).toThrow(/gecko/i);
      expect(() =>
        buildExtensionManifest('firefox', { version: '0.1.0', geckoId: 'not-a-valid-id' }),
      ).toThrow(/gecko/i);
      expect(() =>
        buildExtensionManifest('firefox', {
          version: '0.1.0',
          geckoId: 'seedvault@seedvault.app ',
        }),
      ).toThrow(/gecko/i);
    });
  });
});
