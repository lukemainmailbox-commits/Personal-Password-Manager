import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  STATIC_PWA_ASSETS,
  buildPrecacheList,
  computeCacheVersion,
  generateServiceWorkerSource,
  pwaServiceWorkerPlugin,
} from '../../../vite/pwaPlugin';
import { PRODUCTION_CSP } from '../../../vite.config';

describe('pwaPlugin build-time Service Worker generator', () => {
  const originalBasePath = process.env.VITE_BASE_PATH;

  afterEach(() => {
    if (originalBasePath === undefined) {
      delete process.env.VITE_BASE_PATH;
    } else {
      process.env.VITE_BASE_PATH = originalBasePath;
    }
    vi.resetModules();
  });

  it('normalizes bundle and static paths, includes shell root and index.html, deduplicates, and sorts deterministically', () => {
    const result = buildPrecacheList([
      '/assets/index-abc.js',
      'assets/index-abc.css',
      './assets/index-abc.js',
      'index.html',
      '/',
    ]);

    expect(result).toContain('./');
    expect(result).toContain('./index.html');
    expect(result).toContain('./assets/index-abc.js');
    expect(result).toContain('./assets/index-abc.css');
    for (const staticAsset of STATIC_PWA_ASSETS) {
      expect(result).toContain(staticAsset);
    }

    const sortedCopy = [...result].sort();
    expect(result).toEqual(sortedCopy);
    expect(new Set(result).size).toBe(result.length);
  });

  it('excludes sw.js variants and source map files, and handles an empty bundle gracefully', () => {
    const result = buildPrecacheList([
      'sw.js',
      '/sw.js',
      './sw.js',
      'assets/app.js.map',
      '/assets/style.css.map',
    ]);

    expect(result).not.toContain('./sw.js');
    expect(result).not.toContain('sw.js');
    expect(result.some((item) => item.endsWith('.map'))).toBe(false);

    const emptyResult = buildPrecacheList([]);
    expect(emptyResult).toContain('./');
    expect(emptyResult).toContain('./index.html');
    for (const staticAsset of STATIC_PWA_ASSETS) {
      expect(emptyResult).toContain(staticAsset);
    }
  });

  it('computes a deterministic content-hashed cache version independent of entry order', () => {
    const entryA = { fileName: 'index.html', content: '<html>a</html>' };
    const entryB = { fileName: 'assets/app.js', content: 'console.log(1)' };

    const v1 = computeCacheVersion([entryA, entryB]);
    const v2 = computeCacheVersion([entryB, entryA]);
    const vChangedContent = computeCacheVersion([
      entryA,
      { fileName: 'assets/app.js', content: 'console.log(2)' },
    ]);
    const vChangedName = computeCacheVersion([
      entryA,
      { fileName: 'assets/app-new.js', content: 'console.log(1)' },
    ]);

    expect(v1).toMatch(/^seedvault-shell-[0-9a-f]{12}$/);
    expect(v1).toBe(v2);
    expect(vChangedContent).not.toBe(v1);
    expect(vChangedName).not.toBe(v1);
  });

  it('generates auditable sw.js with cache-first assets, navigate fallback, same-origin GET guard, and controlled SKIP_WAITING', () => {
    const precache = ['./', './assets/app.js', './index.html'];
    const sw = generateServiceWorkerSource('seedvault-shell-deadbeef1234', precache);

    expect(sw).toContain("'seedvault-shell-deadbeef1234'".replace(/'/g, '"'));
    expect(sw).toContain('./assets/app.js');
    expect(sw).toContain("addEventListener('install'");
    expect(sw).toContain('cache.addAll(PRECACHE_URLS)');
    expect(sw).toContain("addEventListener('activate'");
    expect(sw).toContain('caches.delete(key)');
    expect(sw).toContain('self.clients.claim()');
    expect(sw).toContain("request.method !== 'GET'");
    expect(sw).toContain('url.origin !== self.location.origin');
    expect(sw).toContain("request.mode === 'navigate'");
    expect(sw).toContain("caches.match('./index.html')");
    expect(sw).toContain('caches.match(request).then((cached) => cached || fetch(request))');
    expect(sw).toContain("event.data.type === 'SKIP_WAITING'");
    expect(sw).toContain('self.skipWaiting()');

    // Ensure skipWaiting is not called inside the install handler
    const installBlockMatch = sw.match(/addEventListener\('install'[\s\S]*?\n\}\);/);
    expect(installBlockMatch).not.toBeNull();
    expect(installBlockMatch![0]).not.toContain('skipWaiting');
  });

  it('configures pwaServiceWorkerPlugin for build-only and emits sw.js in generateBundle', () => {
    const plugin = pwaServiceWorkerPlugin();
    expect(plugin.apply).toBe('build');

    const emitted: Array<{ type: string; fileName: string; source: string }> = [];
    const rawHook = plugin.generateBundle;
    const hook = typeof rawHook === 'function' ? rawHook : rawHook?.handler;
    expect(hook).toBeTypeOf('function');

    Reflect.apply(
      hook!,
      { emitFile: (file: { type: string; fileName: string; source: string }) => emitted.push(file) },
      [
        {},
        {
          'index.html': { type: 'asset', source: '<html></html>' },
          'assets/main-123.js': { type: 'chunk', code: 'console.log("hi")' },
          'assets/main-123.js.map': { type: 'asset', source: '{}' },
          'sw.js': { type: 'asset', source: 'old' },
        },
        false,
      ],
    );

    expect(emitted).toHaveLength(1);
    expect(emitted[0].fileName).toBe('sw.js');
    expect(emitted[0].source).toContain('./assets/main-123.js');
    expect(emitted[0].source).not.toContain('./sw.js');
    expect(emitted[0].source).not.toContain('.js.map');
  });

  it('preserves strict PRODUCTION_CSP while allowing same-origin workers and manifests', () => {
    expect(PRODUCTION_CSP).toContain("default-src 'self'");
    expect(PRODUCTION_CSP).toContain("connect-src 'none'");
    expect(PRODUCTION_CSP).toContain("object-src 'none'");
    expect(PRODUCTION_CSP).toContain("worker-src 'self'");
    expect(PRODUCTION_CSP).toContain("manifest-src 'self'");
  });

  it('defaults Vite base to "./" and honors VITE_BASE_PATH when provided', async () => {
    delete process.env.VITE_BASE_PATH;
    vi.resetModules();
    const defaultConfig = (await import('../../../vite.config')).default;
    expect(defaultConfig.base).toBe('./');

    process.env.VITE_BASE_PATH = '/password-manager-poc/';
    vi.resetModules();
    const customConfig = (await import('../../../vite.config')).default;
    expect(customConfig.base).toBe('/password-manager-poc/');
  });
});
