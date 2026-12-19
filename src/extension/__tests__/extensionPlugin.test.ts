// @vitest-environment node
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  EXTENSION_TARGETS,
  buildExtensionManifest,
} from '../../../vite/extensionManifest';
import {
  PWA_ONLY_OUTPUT_FILES,
  extensionBuildPlugin,
  stripPwaHtmlTags,
} from '../../../vite/extensionPlugin';

const ROOT_DIR = path.resolve(__dirname, '../../..');
const ICONS_DIR = path.join(ROOT_DIR, 'extension/icons');
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const EXPECTED_ICON_SIZES = [16, 32, 48, 96, 128, 256, 512];

function readPngDimensions(filePath: string): { width: number; height: number } {
  const buf = fs.readFileSync(filePath);
  expect(buf.subarray(0, 8).equals(PNG_SIGNATURE)).toBe(true);
  expect(buf.subarray(12, 16).toString('ascii')).toBe('IHDR');
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
  };
}

describe('extension icons', () => {
  it('provides valid PNG icons matching every declared filename dimension', () => {
    for (const size of EXPECTED_ICON_SIZES) {
      const iconPath = path.join(ICONS_DIR, `icon-${size}.png`);
      expect(fs.existsSync(iconPath)).toBe(true);
      expect(readPngDimensions(iconPath)).toEqual({ width: size, height: size });
    }
  });
});

describe('stripPwaHtmlTags', () => {
  it('removes PWA manifest, apple meta/icon, and meta CSP tags while preserving core tags', () => {
    const input = `<!doctype html>
<html lang="en">
  <head>
    <meta http-equiv="Content-Security-Policy" content="default-src 'self'; connect-src 'none'" />
    <meta charset="UTF-8" />
    <title>SeedVault — Portable Offline Password Manager</title>
    <meta name="apple-mobile-web-app-capable" content="yes" />
    <meta
      name="apple-mobile-web-app-title"
      content="SeedVault"
    />
    <link rel="icon" type="image/svg+xml" href="./favicon.svg" />
    <link rel="apple-touch-icon" href="./icons/icon-192.png" />
    <link rel="manifest" href="./manifest.webmanifest" />
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>`;

    const output = stripPwaHtmlTags(input);

    expect(output).not.toContain('rel="manifest"');
    expect(output).not.toContain('rel="apple-touch-icon"');
    expect(output).not.toContain('name="apple-mobile-web-app-capable"');
    expect(output).not.toContain('name="apple-mobile-web-app-title"');
    expect(output).not.toContain('http-equiv="Content-Security-Policy"');

    expect(output).toContain('<title>SeedVault — Portable Offline Password Manager</title>');
    expect(output).toContain('<link rel="icon" type="image/svg+xml" href="./favicon.svg" />');
    expect(output).toContain('<div id="root"></div>');
    expect(output).toContain('<script type="module" src="/src/main.tsx"></script>');
  });
});

describe('extensionBuildPlugin', () => {
  it.each(EXTENSION_TARGETS)(
    'emits manifest.json, target icons, and standalone IIFE background.js while removing PWA assets for %s',
    async (target) => {
      const plugin = extensionBuildPlugin(target, {
        version: '0.1.0',
        geckoId: 'seedvault@seedvault.app',
      });
      expect(plugin.apply).toBe('build');

      const rawTransform = plugin.transformIndexHtml;
      const transform =
        typeof rawTransform === 'function'
          ? rawTransform
          : rawTransform && 'handler' in rawTransform
            ? rawTransform.handler
            : rawTransform?.transform;
      expect(transform).toBeTypeOf('function');
      const transformedHtml = Reflect.apply(transform!, {}, [
        '<head><meta http-equiv="Content-Security-Policy" content="default-src \'self\'" /><link rel="manifest" href="./manifest.webmanifest" /><title>SeedVault</title></head>',
        { path: '/index.html', filename: 'index.html' },
      ]);
      expect(transformedHtml).not.toContain('Content-Security-Policy');
      expect(transformedHtml).not.toContain('rel="manifest"');
      expect(transformedHtml).toContain('<title>SeedVault</title>');

      const bundle: Record<string, { type: 'asset'; source: string }> = {
        'manifest.webmanifest': { type: 'asset', source: '{}' },
        '.nojekyll': { type: 'asset', source: '' },
        'sw.js': { type: 'asset', source: 'self' },
        'icons/icon-maskable-512.png': { type: 'asset', source: 'png' },
        'icons/icon-192.png': { type: 'asset', source: 'png' },
      };

      const emitted: Array<{ type: string; fileName: string; source: string | Uint8Array }> = [];
      const rawGenerate = plugin.generateBundle;
      const generate = typeof rawGenerate === 'function' ? rawGenerate : rawGenerate?.handler;
      expect(generate).toBeTypeOf('function');

      await Reflect.apply(
        generate!,
        {
          emitFile: (file: { type: string; fileName: string; source: string | Uint8Array }) => {
            emitted.push(file);
          },
        },
        [{}, bundle, false],
      );

      for (const pwaFile of PWA_ONLY_OUTPUT_FILES) {
        expect(pwaFile in bundle).toBe(false);
      }

      const manifestAsset = emitted.find((file) => file.fileName === 'manifest.json');
      expect(manifestAsset).toBeDefined();
      const expectedManifest = buildExtensionManifest(target, {
        version: '0.1.0',
        geckoId: 'seedvault@seedvault.app',
      });
      expect(JSON.parse(String(manifestAsset!.source))).toEqual(expectedManifest);

      const emittedNames = new Set(emitted.map((file) => file.fileName));
      for (const iconPath of Object.values(expectedManifest.icons)) {
        expect(emittedNames.has(iconPath)).toBe(true);
      }

      const bgAsset = emitted.find((file) => file.fileName === 'background.js');
      expect(bgAsset).toBeDefined();
      const bgSource = String(bgAsset!.source);
      expect(bgSource.length).toBeGreaterThan(0);
      expect(bgSource).not.toMatch(/^\s*(?:import|export)\s/m);
    },
  );
});

describe('vite.config.ts build target routing', () => {
  const originalTarget = process.env.VITE_BUILD_TARGET;

  afterEach(() => {
    if (originalTarget === undefined) {
      delete process.env.VITE_BUILD_TARGET;
    } else {
      process.env.VITE_BUILD_TARGET = originalTarget;
    }
    vi.resetModules();
  });

  function getPluginNames(plugins: unknown): string[] {
    const list = Array.isArray(plugins) ? plugins : [];
    return list
      .flatMap((item) => (Array.isArray(item) ? item : [item]))
      .map((item) => (item && typeof item === 'object' && 'name' in item ? String(item.name) : ''))
      .filter(Boolean);
  }

  it('keeps default dist output and PWA plugins when VITE_BUILD_TARGET is unset or "web"', async () => {
    delete process.env.VITE_BUILD_TARGET;
    const { createViteConfig } = await import('../../../vite.config');

    const unsetConfig = createViteConfig({});
    expect(unsetConfig.build?.outDir).toBe('dist');
    const unsetPlugins = getPluginNames(unsetConfig.plugins);
    expect(unsetPlugins).toContain('inject-production-csp');
    expect(unsetPlugins).toContain('seedvault-pwa-sw');
    expect(unsetPlugins).not.toContain('seedvault-extension-build');

    const webConfig = createViteConfig({ VITE_BUILD_TARGET: 'web' });
    expect(webConfig.build?.outDir).toBe('dist');
    const webPlugins = getPluginNames(webConfig.plugins);
    expect(webPlugins).toContain('inject-production-csp');
    expect(webPlugins).toContain('seedvault-pwa-sw');
    expect(webPlugins).not.toContain('seedvault-extension-build');
  });

  it.each(EXTENSION_TARGETS)(
    'routes VITE_BUILD_TARGET=%s to dist-ext/%s with extensionBuildPlugin and no PWA plugins',
    async (target) => {
      const { createViteConfig } = await import('../../../vite.config');
      const config = createViteConfig({ VITE_BUILD_TARGET: target });

      expect(config.build?.outDir).toBe(`dist-ext/${target}`);
      expect(config.build?.emptyOutDir).toBe(true);
      const pluginNames = getPluginNames(config.plugins);
      expect(pluginNames).toContain('seedvault-extension-build');
      expect(pluginNames).not.toContain('inject-production-csp');
      expect(pluginNames).not.toContain('seedvault-pwa-sw');
    },
  );

  it('throws on an unrecognized VITE_BUILD_TARGET', async () => {
    const { createViteConfig } = await import('../../../vite.config');
    expect(() => createViteConfig({ VITE_BUILD_TARGET: 'opera' })).toThrow(
      /VITE_BUILD_TARGET/i,
    );
  });
});
