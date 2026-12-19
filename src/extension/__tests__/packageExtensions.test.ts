import { describe, expect, it } from 'vitest';
import {
  buildArchiveFileNames,
  shouldIncludeInSourceArchive,
} from '../../../scripts/package-extensions.mjs';

describe('package-extensions helpers', () => {
  describe('buildArchiveFileNames', () => {
    it('returns versioned archive names for chrome, firefox, and source zips', () => {
      expect(buildArchiveFileNames('0.1.0')).toEqual({
        chrome: 'seedvault-chrome-v0.1.0.zip',
        firefox: 'seedvault-firefox-v0.1.0.zip',
        source: 'seedvault-source-v0.1.0.zip',
      });
    });

    it('rejects invalid extension version strings', () => {
      expect(() => buildArchiveFileNames('')).toThrow(/version/i);
      expect(() => buildArchiveFileNames('1.0.0-beta.1')).toThrow(/version/i);
      expect(() => buildArchiveFileNames('v1.0.0')).toThrow(/version/i);
    });
  });

  describe('shouldIncludeInSourceArchive', () => {
    it('includes application, extension, build config, and public source files', () => {
      const included = [
        'src/App.tsx',
        'src/extension/browserApi.ts',
        'vite/extensionManifest.ts',
        'vite/extensionPlugin.ts',
        'extension/background.ts',
        'extension/icons/icon-128.png',
        'public/favicon.svg',
        'package.json',
        'package-lock.json',
        'vite.config.ts',
        'tsconfig.json',
        'index.html',
      ];

      for (const filePath of included) {
        expect(shouldIncludeInSourceArchive(filePath)).toBe(true);
      }
    });

    it('excludes dependencies, build outputs, git metadata, local tools, macOS metadata, and vault files', () => {
      const excluded = [
        'node_modules/react/index.js',
        'dist/index.html',
        'dist-ext/chrome/manifest.json',
        'safari/SeedVault.xcodeproj/project.pbxproj',
        '.git/HEAD',
        '.tools/node/bin/node',
        '.DS_Store',
        'nested/.DS_Store',
        'backup.vault',
        'nested/1765599371.vault',
        '.env.local',
      ];

      for (const filePath of excluded) {
        expect(shouldIncludeInSourceArchive(filePath)).toBe(false);
      }
    });
  });
});
