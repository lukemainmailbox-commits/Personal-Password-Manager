// @vitest-environment node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  STATIC_PWA_ASSETS,
  buildPrecacheList,
  computeCacheVersion,
  generateServiceWorkerSource,
  pwaDevGuardPlugin,
  pwaServiceWorkerPlugin,
  stripManifestLink,
} from '../../../vite/pwaPlugin';
import { PRODUCTION_CSP } from '../../../vite.config';

const SW_ORIGIN = 'http://localhost:4173';
const SW_SCOPE = `${SW_ORIGIN}/`;

interface MockCacheStore {
  entries: Map<string, Response>;
  match: ReturnType<typeof vi.fn>;
  put: ReturnType<typeof vi.fn>;
}

function createSwHarness(
  source: string,
  options: {
    fetchImpl?: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
    initialCaches?: Record<string, Record<string, Response>>;
  } = {},
) {
  const listeners = new Map<string, Array<(event: unknown) => void>>();
  const cacheMap = new Map<string, MockCacheStore>();

  const getOrCreateCache = (name: string): MockCacheStore => {
    let store = cacheMap.get(name);
    if (!store) {
      const entries = new Map<string, Response>();
      store = {
        entries,
        match: vi.fn(async (req: RequestInfo | URL) => {
          const key = typeof req === 'string' ? req : req instanceof URL ? req.href : req.url;
          return entries.get(key)?.clone();
        }),
        put: vi.fn(async (req: RequestInfo | URL, response: Response) => {
          const key = typeof req === 'string' ? req : req instanceof URL ? req.href : req.url;
          entries.set(key, response);
        }),
      };
      cacheMap.set(name, store);
    }
    return store;
  };

  for (const [name, seed] of Object.entries(options.initialCaches ?? {})) {
    const store = getOrCreateCache(name);
    for (const [url, response] of Object.entries(seed)) {
      store.entries.set(url, response);
    }
  }

  const cachesMock = {
    open: vi.fn(async (name: string) => getOrCreateCache(name)),
    keys: vi.fn(async () => Array.from(cacheMap.keys())),
    delete: vi.fn(async (name: string) => cacheMap.delete(name)),
  };

  const fetchMock = vi.fn(
    options.fetchImpl ?? (async () => Promise.reject(new TypeError('Failed to fetch'))),
  );

  const selfMock = {
    location: { origin: SW_ORIGIN },
    registration: { scope: SW_SCOPE },
    clients: { claim: vi.fn(async () => undefined) },
    skipWaiting: vi.fn(),
    addEventListener: vi.fn((type: string, listener: (event: unknown) => void) => {
      const list = listeners.get(type) ?? [];
      list.push(listener);
      listeners.set(type, list);
    }),
  };

  const evaluate = new Function(
    'self',
    'caches',
    'fetch',
    'Response',
    'Headers',
    'URL',
    source,
  );
  evaluate(selfMock, cachesMock, fetchMock, Response, Headers, URL);

  const dispatchExtendable = async (type: string) => {
    const promises: Promise<unknown>[] = [];
    const event = {
      waitUntil: (promise: Promise<unknown>) => {
        promises.push(promise);
      },
    };
    for (const listener of listeners.get(type) ?? []) {
      listener(event);
    }
    await Promise.all(promises);
  };

  const dispatchFetch = (request: {
    url: string;
    method?: string;
    mode?: string;
  }): Promise<Response | undefined> | null => {
    let respondedWith: Promise<Response | undefined> | null = null;
    const event = {
      request: {
        url: request.url,
        method: request.method ?? 'GET',
        mode: request.mode ?? 'cors',
      },
      respondWith: (promise: Promise<Response | undefined>) => {
        respondedWith = promise;
      },
    };
    for (const listener of listeners.get('fetch') ?? []) {
      listener(event);
    }
    return respondedWith;
  };

  const dispatchMessage = (data: unknown) => {
    for (const listener of listeners.get('message') ?? []) {
      listener({ data });
    }
  };

  return {
    selfMock,
    cachesMock,
    cacheMap,
    fetchMock,
    dispatchExtendable,
    dispatchFetch,
    dispatchMessage,
  };
}

function makeRedirectedResponse(body: string, status = 200, contentType = 'text/html'): Response {
  const response = new Response(body, {
    status,
    statusText: 'OK',
    headers: { 'content-type': contentType },
  });
  Object.defineProperty(response, 'redirected', { value: true });
  return response;
}

function getPluginNames(plugins: unknown): string[] {
  const list = Array.isArray(plugins) ? plugins : [];
  return list
    .flatMap((item) => (Array.isArray(item) ? item : [item]))
    .map((item) => (item && typeof item === 'object' && 'name' in item ? String(item.name) : ''))
    .filter(Boolean);
}

function emitSwWithPlugin(
  plugin: ReturnType<typeof pwaServiceWorkerPlugin>,
  bundle: Record<string, { type: 'asset'; source: string } | { type: 'chunk'; code: string }>,
): string {
  const emitted: Array<{ type: string; fileName: string; source: string }> = [];
  const rawHook = plugin.generateBundle;
  const hook = typeof rawHook === 'function' ? rawHook : rawHook?.handler;
  expect(hook).toBeTypeOf('function');

  Reflect.apply(
    hook!,
    { emitFile: (file: { type: string; fileName: string; source: string }) => emitted.push(file) },
    [{}, bundle, false],
  );

  expect(emitted).toHaveLength(1);
  expect(emitted[0].fileName).toBe('sw.js');
  return emitted[0].source;
}

function extractCacheName(swSource: string): string {
  const match = swSource.match(/const CACHE_NAME = "([^"]+)";/);
  expect(match).not.toBeNull();
  return match![1];
}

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

  it('generates auditable sw.js with reload precaching, redirect cleanup, scoped cache-first fetch, and controlled SKIP_WAITING', () => {
    const precache = ['./', './assets/app.js', './index.html'];
    const sw = generateServiceWorkerSource('seedvault-shell-deadbeef1234', precache);

    expect(sw).toContain('"seedvault-shell-deadbeef1234"');
    expect(sw).toContain('./assets/app.js');
    expect(sw).toContain("addEventListener('install'");
    expect(sw).toContain("cache: 'reload'");
    expect(sw).toContain('!response.ok');
    expect(sw).toContain('response.redirected');
    expect(sw).toContain('caches.open(CACHE_NAME)');
    expect(sw).toContain('self.registration.scope');
    expect(sw).toContain("addEventListener('activate'");
    expect(sw).toContain('caches.delete(key)');
    expect(sw).toContain('self.clients.claim()');
    expect(sw).toContain("request.method !== 'GET'");
    expect(sw).toContain('url.origin !== self.location.origin');
    expect(sw).toContain("request.mode === 'navigate'");
    expect(sw).toContain("event.data.type === 'SKIP_WAITING'");
    expect(sw).toContain('self.skipWaiting()');

    // Ensure skipWaiting is not called inside the install handler
    const installBlockMatch = sw.match(/addEventListener\('install'[\s\S]*?\n\}\);/);
    expect(installBlockMatch).not.toBeNull();
    expect(installBlockMatch![0]).not.toContain('skipWaiting');
  });

  it('install fetches all precache URLs with cache: reload and cleans redirected responses', async () => {
    const precache = ['./', './index.html', './assets/app.js'];
    const cacheName = 'seedvault-shell-aabbccddeeff';
    const sw = generateServiceWorkerSource(cacheName, precache);

    const harness = createSwHarness(sw, {
      fetchImpl: async (url) => {
        if (String(url).endsWith('/index.html')) {
          return makeRedirectedResponse('<html>shell</html>');
        }
        return new Response(`body:${String(url)}`, {
          status: 200,
          statusText: 'OK',
          headers: { 'content-type': 'text/plain' },
        });
      },
    });

    await harness.dispatchExtendable('install');

    expect(harness.fetchMock).toHaveBeenCalledTimes(precache.length);
    for (const url of precache) {
      const resolved = new URL(url, SW_SCOPE).href;
      expect(harness.fetchMock).toHaveBeenCalledWith(resolved, { cache: 'reload' });
    }

    const store = harness.cacheMap.get(cacheName);
    expect(store).toBeDefined();
    const cachedIndex = store!.entries.get(`${SW_ORIGIN}/index.html`);
    expect(cachedIndex).toBeDefined();
    expect(cachedIndex!.redirected).toBe(false);
    expect(cachedIndex!.headers.get('content-type')).toBe('text/html');
    expect(await cachedIndex!.text()).toBe('<html>shell</html>');
    expect(harness.selfMock.skipWaiting).not.toHaveBeenCalled();
  });

  it('install rejects when any precache fetch returns a non-OK response or rejects', async () => {
    const sw = generateServiceWorkerSource('seedvault-shell-failcheck123', [
      './',
      './index.html',
    ]);

    const nonOkHarness = createSwHarness(sw, {
      fetchImpl: async (url) => {
        if (String(url).endsWith('/index.html')) {
          return new Response('Not Found', { status: 404, statusText: 'Not Found' });
        }
        return new Response('ok', { status: 200 });
      },
    });
    await expect(nonOkHarness.dispatchExtendable('install')).rejects.toThrow(/404/);

    const rejectedHarness = createSwHarness(sw, {
      fetchImpl: async () => Promise.reject(new TypeError('Network down')),
    });
    await expect(rejectedHarness.dispatchExtendable('install')).rejects.toThrow(/Network down/);
  });

  it('serves navigations and assets cache-first offline from CACHE_NAME and respects request guards', async () => {
    const cacheName = 'seedvault-shell-current12345';
    const sw = generateServiceWorkerSource(cacheName, [
      './',
      './index.html',
      './assets/app.js',
    ]);

    const cachedShell = new Response('<html>offline-shell</html>', {
      status: 200,
      headers: { 'content-type': 'text/html' },
    });
    const cachedAsset = new Response('console.log("offline");', {
      status: 200,
      headers: { 'content-type': 'text/javascript' },
    });
    const staleAsset = new Response('stale', { status: 200 });

    const harness = createSwHarness(sw, {
      initialCaches: {
        [cacheName]: {
          [`${SW_ORIGIN}/index.html`]: cachedShell,
          [`${SW_ORIGIN}/assets/app.js`]: cachedAsset,
        },
        'seedvault-shell-old000000000': {
          [`${SW_ORIGIN}/assets/stale-only.js`]: staleAsset,
        },
      },
    });

    // Offline navigation at root and with query string hits cached index.html without fetch
    const rootNav = harness.dispatchFetch({ url: `${SW_ORIGIN}/`, mode: 'navigate' });
    expect(rootNav).not.toBeNull();
    expect(await (await rootNav!)!.text()).toBe('<html>offline-shell</html>');

    const queryNav = harness.dispatchFetch({
      url: `${SW_ORIGIN}/?source=pwa`,
      mode: 'navigate',
    });
    expect(queryNav).not.toBeNull();
    expect(await (await queryNav!)!.text()).toBe('<html>offline-shell</html>');

    // Offline static asset hits cached asset without fetch
    const assetRes = harness.dispatchFetch({
      url: `${SW_ORIGIN}/assets/app.js`,
      mode: 'no-cors',
    });
    expect(assetRes).not.toBeNull();
    expect(await (await assetRes!)!.text()).toBe('console.log("offline");');
    expect(harness.fetchMock).not.toHaveBeenCalled();

    // Non-GET and cross-origin requests are ignored completely
    expect(harness.dispatchFetch({ url: `${SW_ORIGIN}/api`, method: 'POST' })).toBeNull();
    expect(
      harness.dispatchFetch({ url: 'https://example.com/assets/app.js', mode: 'cors' }),
    ).toBeNull();

    // Cache scoping: entry only in an old cache is ignored and falls through to network fetch
    const staleOnlyRes = harness.dispatchFetch({
      url: `${SW_ORIGIN}/assets/stale-only.js`,
    });
    expect(staleOnlyRes).not.toBeNull();
    await expect(staleOnlyRes!).rejects.toThrow(/Failed to fetch/);
    expect(harness.fetchMock).toHaveBeenCalledTimes(1);
  });

  it('falls back to network fetch on cache miss when online', async () => {
    const cacheName = 'seedvault-shell-online123456';
    const sw = generateServiceWorkerSource(cacheName, ['./', './index.html']);
    const harness = createSwHarness(sw, {
      initialCaches: { [cacheName]: {} },
      fetchImpl: async () => new Response('from-network', { status: 200 }),
    });

    const responsePromise = harness.dispatchFetch({ url: `${SW_ORIGIN}/extra.js` });
    expect(responsePromise).not.toBeNull();
    expect(await (await responsePromise!)!.text()).toBe('from-network');
    expect(harness.fetchMock).toHaveBeenCalledTimes(1);
  });

  it('activate deletes only stale seedvault-shell-* caches, claims clients, and message triggers SKIP_WAITING', async () => {
    const cacheName = 'seedvault-shell-active123456';
    const sw = generateServiceWorkerSource(cacheName, ['./', './index.html']);
    const harness = createSwHarness(sw, {
      initialCaches: {
        [cacheName]: {},
        'seedvault-shell-stale0000001': {},
        'unrelated-cache': {},
      },
    });

    await harness.dispatchExtendable('activate');

    expect(harness.cacheMap.has(cacheName)).toBe(true);
    expect(harness.cacheMap.has('seedvault-shell-stale0000001')).toBe(false);
    expect(harness.cacheMap.has('unrelated-cache')).toBe(true);
    expect(harness.selfMock.clients.claim).toHaveBeenCalledTimes(1);

    harness.dispatchMessage({ type: 'OTHER' });
    expect(harness.selfMock.skipWaiting).not.toHaveBeenCalled();

    harness.dispatchMessage({ type: 'SKIP_WAITING' });
    expect(harness.selfMock.skipWaiting).toHaveBeenCalledTimes(1);
  });

  it('configures pwaServiceWorkerPlugin for build-only and emits sw.js in generateBundle', () => {
    const plugin = pwaServiceWorkerPlugin();
    expect(plugin.apply).toBe('build');

    const source = emitSwWithPlugin(plugin, {
      'index.html': { type: 'asset', source: '<html></html>' },
      'assets/main-123.js': { type: 'chunk', code: 'console.log("hi")' },
      'assets/main-123.js.map': { type: 'asset', source: '{}' },
      'sw.js': { type: 'asset', source: 'old' },
    });

    expect(source).toContain('./assets/main-123.js');
    expect(source).not.toContain('./sw.js');
    expect(source).not.toContain('.js.map');
  });

  it('hashes public static PWA assets into CACHE_NAME and ignores missing static files', () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'seedvault-pwa-test-'));
    try {
      const iconsDir = path.join(tempDir, 'icons');
      fs.mkdirSync(iconsDir, { recursive: true });
      const manifestPath = path.join(tempDir, 'manifest.webmanifest');
      const iconPath = path.join(iconsDir, 'icon-192.png');

      fs.writeFileSync(manifestPath, '{"name":"SeedVault v1"}');
      fs.writeFileSync(iconPath, Buffer.from([1, 2, 3, 4]));

      const bundle = {
        'index.html': { type: 'asset' as const, source: '<html></html>' },
        'assets/main.js': { type: 'chunk' as const, code: 'console.log("same")' },
      };

      const plugin = pwaServiceWorkerPlugin({ publicDir: tempDir });
      const swV1 = emitSwWithPlugin(plugin, bundle);

      fs.writeFileSync(manifestPath, '{"name":"SeedVault v2"}');
      const swV2 = emitSwWithPlugin(plugin, bundle);

      fs.writeFileSync(iconPath, Buffer.from([5, 6, 7, 8]));
      const swV3 = emitSwWithPlugin(plugin, bundle);

      const v1 = extractCacheName(swV1);
      const v2 = extractCacheName(swV2);
      const v3 = extractCacheName(swV3);

      expect(v1).not.toBe(v2);
      expect(v2).not.toBe(v3);
      expect(v1).not.toBe(v3);
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('strips manifest link tags across formats in dev guard without touching other head tags', () => {
    const html = `<!doctype html>
<html>
  <head>
    <title>SeedVault</title>
    <link rel="icon" type="image/svg+xml" href="./favicon.svg" />
    <link rel="apple-touch-icon" href="./icons/icon-192.png" />
    <link rel="manifest" href="./manifest.webmanifest" />
    <link href='./custom.webmanifest' rel='manifest'>
  </head>
  <body>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>`;

    const stripped = stripManifestLink(html);
    expect(stripped).not.toMatch(/rel\s*=\s*["']manifest["']/i);
    expect(stripped).toContain('<title>SeedVault</title>');
    expect(stripped).toContain('href="./favicon.svg"');
    expect(stripped).toContain('href="./icons/icon-192.png"');
    expect(stripped).toContain('src="/src/main.tsx"');

    const noManifestHtml = '<head><title>Only Title</title></head>';
    expect(stripManifestLink(noManifestHtml)).toBe(noManifestHtml);

    const guardPlugin = pwaDevGuardPlugin();
    expect(guardPlugin.apply).toBe('serve');
    const transform = guardPlugin.transformIndexHtml;
    const handler =
      typeof transform === 'function'
        ? transform
        : transform && 'handler' in transform
          ? transform.handler
          : transform?.transform;
    expect(handler).toBeTypeOf('function');
    const transformed = Reflect.apply(handler!, {}, [html, { path: '/index.html', filename: 'index.html' }]);
    expect(String(transformed)).not.toMatch(/rel\s*=\s*["']manifest["']/i);
  });

  it('registers pwaDevGuardPlugin and pwaServiceWorkerPlugin only for web builds', async () => {
    const { createViteConfig } = await import('../../../vite.config');

    const webPlugins = getPluginNames(createViteConfig({}).plugins);
    expect(webPlugins).toContain('seedvault-pwa-dev-guard');
    expect(webPlugins).toContain('seedvault-pwa-sw');

    const extPlugins = getPluginNames(createViteConfig({ VITE_BUILD_TARGET: 'chrome' }).plugins);
    expect(extPlugins).not.toContain('seedvault-pwa-dev-guard');
    expect(extPlugins).not.toContain('seedvault-pwa-sw');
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
