import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';

const DEFAULT_PUBLIC_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'public',
);

const MANIFEST_LINK_PATTERN =
  /[ \t]*<link\b[^>]*\brel\s*=\s*["']manifest["'][^>]*\/?>\r?\n?/gi;

export const STATIC_PWA_ASSETS: readonly string[] = [
  './manifest.webmanifest',
  './favicon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
];

export interface CacheVersionEntry {
  fileName: string;
  content: string | Uint8Array;
}

export interface PwaServiceWorkerPluginOptions {
  publicDir?: string;
}

export function stripManifestLink(html: string): string {
  return html.replace(MANIFEST_LINK_PATTERN, '');
}

export function pwaDevGuardPlugin(): Plugin {
  return {
    name: 'seedvault-pwa-dev-guard',
    apply: 'serve',
    transformIndexHtml(html) {
      return stripManifestLink(html);
    },
  };
}

function readStaticAssetEntries(
  publicDir: string,
  staticAssets: Iterable<string> = STATIC_PWA_ASSETS,
): CacheVersionEntry[] {
  const entries: CacheVersionEntry[] = [];
  for (const raw of staticAssets) {
    const normalized = normalizePrecachePath(raw);
    if (!normalized || normalized === './' || isExcludedAsset(normalized)) {
      continue;
    }
    const relPath = normalized.slice(2);
    const fullPath = path.join(publicDir, relPath);
    if (fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) {
      entries.push({
        fileName: relPath,
        content: fs.readFileSync(fullPath),
      });
    }
  }
  return entries;
}

function normalizePrecachePath(rawPath: string): string | null {
  const trimmed = rawPath.trim();
  if (!trimmed) {
    return null;
  }
  if (trimmed === '/' || trimmed === '.' || trimmed === './') {
    return './';
  }
  const stripped = trimmed.replace(/^(?:\.\/|\/)+/, '');
  if (!stripped) {
    return './';
  }
  return `./${stripped}`;
}

function isExcludedAsset(normalizedPath: string): boolean {
  return normalizedPath === './sw.js' || normalizedPath.endsWith('.map');
}

export function buildPrecacheList(
  bundleFiles: Iterable<string>,
  staticAssets: Iterable<string> = STATIC_PWA_ASSETS,
): string[] {
  const urls = new Set<string>(['./', './index.html']);

  for (const raw of bundleFiles) {
    const normalized = normalizePrecachePath(raw);
    if (normalized && !isExcludedAsset(normalized)) {
      urls.add(normalized);
    }
  }

  for (const raw of staticAssets) {
    const normalized = normalizePrecachePath(raw);
    if (normalized && !isExcludedAsset(normalized)) {
      urls.add(normalized);
    }
  }

  return Array.from(urls).sort();
}

export function computeCacheVersion(entries: ReadonlyArray<CacheVersionEntry>): string {
  const sorted = [...entries].sort((a, b) =>
    a.fileName < b.fileName ? -1 : a.fileName > b.fileName ? 1 : 0,
  );
  const hash = createHash('sha256');
  for (const entry of sorted) {
    hash.update(entry.fileName);
    hash.update('\0');
    hash.update(entry.content);
    hash.update('\0');
  }
  return `seedvault-shell-${hash.digest('hex').slice(0, 12)}`;
}

export function generateServiceWorkerSource(
  cacheName: string,
  precacheUrls: readonly string[],
): string {
  return `const CACHE_NAME = ${JSON.stringify(cacheName)};
const CACHE_PREFIX = 'seedvault-shell-';
const PRECACHE_URLS = ${JSON.stringify(precacheUrls, null, 2)};

async function cleanRedirectedResponse(response) {
  if (!response.redirected) {
    return response;
  }
  const body = await response.arrayBuffer();
  return new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers: new Headers(response.headers),
  });
}

async function precacheShell() {
  const cache = await caches.open(CACHE_NAME);
  await Promise.all(
    PRECACHE_URLS.map(async (url) => {
      const resolvedUrl = new URL(url, self.registration.scope).href;
      const response = await fetch(resolvedUrl, { cache: 'reload' });
      if (!response.ok) {
        throw new Error(\`Failed to precache \${url}: HTTP \${response.status}\`);
      }
      const clean = await cleanRedirectedResponse(response);
      await cache.put(resolvedUrl, clean);
    }),
  );
}

self.addEventListener('install', (event) => {
  event.waitUntil(precacheShell());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') {
    return;
  }

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) {
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const shellUrl = new URL('./index.html', self.registration.scope).href;
        const cached = await cache.match(shellUrl);
        return cached || fetch(request);
      }),
    );
    return;
  }

  event.respondWith(
    caches.open(CACHE_NAME).then(async (cache) => {
      const cached = await cache.match(request);
      return cached || fetch(request);
    }),
  );
});
`;
}

export function pwaServiceWorkerPlugin(
  options: PwaServiceWorkerPluginOptions = {},
): Plugin {
  const publicDir = options.publicDir ?? DEFAULT_PUBLIC_DIR;

  return {
    name: 'seedvault-pwa-sw',
    apply: 'build',
    generateBundle(_options, bundle) {
      const entries: CacheVersionEntry[] = [];
      const seenFiles = new Set<string>();
      const bundleFiles: string[] = [];

      for (const [fileName, output] of Object.entries(bundle)) {
        const normalized = normalizePrecachePath(fileName);
        if (!normalized || isExcludedAsset(normalized)) {
          continue;
        }
        bundleFiles.push(fileName);
        seenFiles.add(fileName);
        entries.push({
          fileName,
          content: output.type === 'chunk' ? output.code : output.source,
        });
      }

      for (const staticEntry of readStaticAssetEntries(publicDir)) {
        if (!seenFiles.has(staticEntry.fileName)) {
          entries.push(staticEntry);
        }
      }

      const precacheUrls = buildPrecacheList(bundleFiles);
      const cacheName = computeCacheVersion(entries);
      const source = generateServiceWorkerSource(cacheName, precacheUrls);

      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source,
      });
    },
  };
}
