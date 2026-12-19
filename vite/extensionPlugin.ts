import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { build as esbuild } from 'esbuild';
import type { Plugin } from 'vite';
import {
  buildExtensionManifest,
  type ExtensionTarget,
} from './extensionManifest';

export const PWA_ONLY_OUTPUT_FILES: readonly string[] = [
  'manifest.webmanifest',
  '.nojekyll',
  'sw.js',
  'icons/icon-maskable-512.png',
  'icons/icon-192.png',
];

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EXTENSION_ICONS_DIR = path.join(ROOT_DIR, 'extension', 'icons');
const BACKGROUND_ENTRY = path.join(ROOT_DIR, 'extension', 'background.ts');

export interface ExtensionBuildPluginOptions {
  version?: string;
  geckoId?: string;
}

const PWA_TAG_PATTERNS: readonly RegExp[] = [
  /[ \t]*<meta\b[^>]*\bhttp-equiv\s*=\s*["']Content-Security-Policy["'][^>]*\/?>\r?\n?/gi,
  /[ \t]*<meta\b[^>]*\bname\s*=\s*["']apple-mobile-web-app-capable["'][^>]*\/?>\r?\n?/gi,
  /[ \t]*<meta\b[^>]*\bname\s*=\s*["']apple-mobile-web-app-title["'][^>]*\/?>\r?\n?/gi,
  /[ \t]*<link\b[^>]*\brel\s*=\s*["']apple-touch-icon["'][^>]*\/?>\r?\n?/gi,
  /[ \t]*<link\b[^>]*\brel\s*=\s*["']manifest["'][^>]*\/?>\r?\n?/gi,
];

export function stripPwaHtmlTags(html: string): string {
  let result = html;
  for (const pattern of PWA_TAG_PATTERNS) {
    result = result.replace(pattern, '');
  }
  return result;
}

function readPackageVersion(): string {
  const pkgPath = path.join(ROOT_DIR, 'package.json');
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as { version?: string };
  if (!pkg.version) {
    throw new Error('package.json is missing a "version" field.');
  }
  return pkg.version;
}

export function extensionBuildPlugin(
  target: ExtensionTarget,
  options: ExtensionBuildPluginOptions = {},
): Plugin {
  let declaredIcons = new Set<string>();

  return {
    name: 'seedvault-extension-build',
    apply: 'build',
    transformIndexHtml(html) {
      return stripPwaHtmlTags(html);
    },
    async generateBundle(_outputOptions, bundle) {
      for (const pwaFile of PWA_ONLY_OUTPUT_FILES) {
        if (pwaFile in bundle) {
          delete bundle[pwaFile];
        }
      }

      const version = options.version ?? readPackageVersion();
      const geckoId = options.geckoId ?? process.env.FIREFOX_GECKO_ID;
      const manifest = buildExtensionManifest(target, { version, geckoId });

      this.emitFile({
        type: 'asset',
        fileName: 'manifest.json',
        source: `${JSON.stringify(manifest, null, 2)}\n`,
      });

      declaredIcons = new Set<string>([
        ...Object.values(manifest.icons),
        ...Object.values(manifest.action.default_icon),
      ]);

      for (const iconRelPath of declaredIcons) {
        const iconSourcePath = path.join(EXTENSION_ICONS_DIR, path.basename(iconRelPath));
        const bytes = fs.readFileSync(iconSourcePath);
        this.emitFile({
          type: 'asset',
          fileName: iconRelPath,
          source: bytes,
        });
      }

      const bundled = await esbuild({
        entryPoints: [BACKGROUND_ENTRY],
        bundle: true,
        format: 'iife',
        platform: 'browser',
        target: 'es2022',
        write: false,
      });

      const bgOutput = bundled.outputFiles[0];
      if (!bgOutput) {
        throw new Error('Failed to bundle extension/background.ts');
      }

      this.emitFile({
        type: 'asset',
        fileName: 'background.js',
        source: bgOutput.text,
      });
    },
    writeBundle(outputOptions) {
      // Vite copies public/ directly into outDir outside Rollup's bundle.
      const outDir = outputOptions.dir;
      if (!outDir) {
        return;
      }

      const filesToRemove = [...PWA_ONLY_OUTPUT_FILES];
      if (!declaredIcons.has('icons/icon-512.png')) {
        filesToRemove.push('icons/icon-512.png');
      }

      for (const relPath of filesToRemove) {
        const fullPath = path.join(outDir, relPath);
        if (fs.existsSync(fullPath)) {
          fs.rmSync(fullPath, { force: true });
        }
      }
    },
  };
}
