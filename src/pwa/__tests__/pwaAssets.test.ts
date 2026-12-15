import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT_DIR = path.resolve(__dirname, '../../..');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

interface ManifestIcon {
  src: string;
  sizes: string;
  type: string;
  purpose?: string;
}

interface WebManifest {
  id: string;
  name: string;
  short_name: string;
  start_url: string;
  scope: string;
  display: string;
  background_color: string;
  theme_color: string;
  icons: ManifestIcon[];
}

function readPngDimensions(filePath: string): { width: number; height: number } {
  const buf = fs.readFileSync(filePath);
  expect(buf.subarray(0, 8).equals(PNG_SIGNATURE)).toBe(true);
  expect(buf.subarray(12, 16).toString('ascii')).toBe('IHDR');
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
  };
}

describe('Static PWA assets & index.html metadata', () => {
  it('provides a valid manifest.webmanifest with relative URLs and required icon entries', () => {
    const manifestPath = path.join(PUBLIC_DIR, 'manifest.webmanifest');
    expect(fs.existsSync(manifestPath)).toBe(true);

    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as WebManifest;
    expect(manifest.id).toBe('./');
    expect(manifest.start_url).toBe('./');
    expect(manifest.scope).toBe('./');
    expect(manifest.display).toBe('standalone');
    expect(manifest.background_color).toBe('#020617');
    expect(manifest.theme_color).toBe('#020617');

    expect(manifest.icons).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          src: './icons/icon-192.png',
          sizes: '192x192',
          type: 'image/png',
        }),
        expect.objectContaining({
          src: './icons/icon-512.png',
          sizes: '512x512',
          type: 'image/png',
        }),
        expect.objectContaining({
          src: './icons/icon-maskable-512.png',
          sizes: '512x512',
          type: 'image/png',
          purpose: 'maskable',
        }),
      ]),
    );
  });

  it('includes favicon.svg, .nojekyll, and valid PNG icons matching manifest sizes', () => {
    expect(fs.existsSync(path.join(PUBLIC_DIR, 'favicon.svg'))).toBe(true);
    expect(fs.existsSync(path.join(PUBLIC_DIR, '.nojekyll'))).toBe(true);

    const manifest = JSON.parse(
      fs.readFileSync(path.join(PUBLIC_DIR, 'manifest.webmanifest'), 'utf8'),
    ) as WebManifest;

    for (const icon of manifest.icons) {
      const iconPath = path.join(PUBLIC_DIR, icon.src.replace(/^\.\//, ''));
      expect(fs.existsSync(iconPath)).toBe(true);
      const [expectedW, expectedH] = icon.sizes.split('x').map(Number);
      const dims = readPngDimensions(iconPath);
      expect(dims).toEqual({ width: expectedW, height: expectedH });
    }
  });

  it('links relative manifest/icons and includes security, privacy, and PWA meta tags in index.html', () => {
    const html = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8');

    expect(html).toContain('href="./manifest.webmanifest"');
    expect(html).toContain('href="./favicon.svg"');
    expect(html).toContain('href="./icons/icon-192.png"');

    expect(html).not.toContain('href="/manifest.webmanifest"');
    expect(html).not.toContain('href="/favicon.svg"');
    expect(html).not.toContain('href="/icons/');

    expect(html).toMatch(/<meta\s+name="referrer"\s+content="no-referrer"\s*\/?>/);
    expect(html).toMatch(/<meta\s+name="robots"\s+content="noindex, nofollow"\s*\/?>/);
    expect(html).toMatch(/<meta\s+name="theme-color"\s+content="#020617"\s*\/?>/);
    expect(html).toMatch(/<meta[\s\S]*?name="description"/);
    expect(html).toMatch(/<meta\s+name="apple-mobile-web-app-capable"\s+content="yes"\s*\/?>/);
    expect(html).toMatch(/<meta\s+name="apple-mobile-web-app-title"\s+content="SeedVault"\s*\/?>/);
  });
});
