import process from 'node:process';
import { defineConfig } from 'vitest/config';
import type { Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { pwaDevGuardPlugin, pwaServiceWorkerPlugin } from './vite/pwaPlugin';
import { extensionBuildPlugin } from './vite/extensionPlugin';
import {
  EXTENSION_TARGETS,
  type ExtensionTarget,
} from './vite/extensionManifest';

export type BuildTarget = 'web' | ExtensionTarget;

export const PRODUCTION_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  "worker-src 'self'",
  "manifest-src 'self'",
  "connect-src 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

function productionCspPlugin(): Plugin {
  return {
    name: 'inject-production-csp',
    apply: 'build',
    transformIndexHtml(html) {
      const metaTag = `    <meta http-equiv="Content-Security-Policy" content="${PRODUCTION_CSP}" />`;
      return html.replace('<head>', `<head>\n${metaTag}`);
    },
  };
}

export function resolveBuildTarget(rawTarget?: string): BuildTarget {
  const normalized = rawTarget?.trim();
  if (!normalized || normalized === 'web') {
    return 'web';
  }
  if ((EXTENSION_TARGETS as readonly string[]).includes(normalized)) {
    return normalized as ExtensionTarget;
  }
  throw new Error(
    `Invalid VITE_BUILD_TARGET "${normalized}". Expected "web", "chrome", "firefox", or "safari".`,
  );
}

export function createViteConfig(env: NodeJS.ProcessEnv = process.env) {
  const target = resolveBuildTarget(env.VITE_BUILD_TARGET);
  const isExtension = target !== 'web';

  return defineConfig({
    base: isExtension ? './' : env.VITE_BASE_PATH || './',
    build: isExtension
      ? {
          outDir: `dist-ext/${target}`,
          emptyOutDir: true,
        }
      : {
          outDir: 'dist',
        },
    plugins: isExtension
      ? [react(), tailwindcss(), extensionBuildPlugin(target)]
      : [
          react(),
          tailwindcss(),
          productionCspPlugin(),
          pwaDevGuardPlugin(),
          pwaServiceWorkerPlugin(),
        ],
    test: {
      environment: 'jsdom',
      globals: true,
      setupFiles: ['./src/test/setup.ts'],
      css: false,
    },
  });
}

export default createViteConfig(process.env);
