import { createHash } from 'node:crypto';
import type { Plugin } from 'vite';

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

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_URLS)),
  );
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
      fetch(request).catch(() => caches.match('./index.html')),
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((cached) => cached || fetch(request)),
  );
});
`;
}

export function pwaServiceWorkerPlugin(): Plugin {
  return {
    name: 'seedvault-pwa-sw',
    apply: 'build',
    generateBundle(_options, bundle) {
      const entries: CacheVersionEntry[] = [];
      const bundleFiles: string[] = [];

      for (const [fileName, output] of Object.entries(bundle)) {
        const normalized = normalizePrecachePath(fileName);
        if (!normalized || isExcludedAsset(normalized)) {
          continue;
        }
        bundleFiles.push(fileName);
        entries.push({
          fileName,
          content: output.type === 'chunk' ? output.code : output.source,
        });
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
