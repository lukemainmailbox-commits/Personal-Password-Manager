#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const VERSION_PATTERN = /^\d+(?:\.\d+){0,3}$/;
const EXCLUDED_TOP_OR_SEGMENT_DIRS = new Set([
  'node_modules',
  'dist',
  'dist-ext',
  'safari',
  '.git',
  '.tools',
]);

export function buildArchiveFileNames(version) {
  if (!VERSION_PATTERN.test(version)) {
    throw new Error(
      `Invalid extension version "${version}". Expected 1 to 4 dot-separated numeric segments (e.g. "0.1.0").`,
    );
  }
  return {
    chrome: `seedvault-chrome-v${version}.zip`,
    firefox: `seedvault-firefox-v${version}.zip`,
    source: `seedvault-source-v${version}.zip`,
  };
}

export function shouldIncludeInSourceArchive(relativePath) {
  const normalized = relativePath.replace(/\\/g, '/').replace(/^\.\//, '');
  if (!normalized) {
    return false;
  }

  const segments = normalized.split('/');
  const baseName = segments[segments.length - 1];

  if (segments.some((segment) => EXCLUDED_TOP_OR_SEGMENT_DIRS.has(segment))) {
    return false;
  }
  if (baseName === '.DS_Store') {
    return false;
  }
  if (/\.vault$/i.test(baseName) || /\.local$/i.test(baseName)) {
    return false;
  }
  return true;
}

function collectSourceFiles(rootDir, currentDir = rootDir, result = []) {
  const entries = fs.readdirSync(currentDir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(currentDir, entry.name);
    const relPath = path.relative(rootDir, fullPath).replace(/\\/g, '/');
    if (!shouldIncludeInSourceArchive(relPath)) {
      continue;
    }
    if (entry.isDirectory()) {
      collectSourceFiles(rootDir, fullPath, result);
    } else if (entry.isFile()) {
      result.push(relPath);
    }
  }
  return result;
}

function runZip(args, options) {
  const result = spawnSync('zip', args, {
    stdio: ['pipe', 'inherit', 'inherit'],
    ...options,
  });
  if (result.error) {
    throw new Error(`Failed to execute "zip": ${result.error.message}`);
  }
  if (result.status !== 0) {
    throw new Error(`zip exited with status ${result.status}`);
  }
}

function packageExtensions() {
  const scriptDir = path.dirname(fileURLToPath(import.meta.url));
  const rootDir = path.resolve(scriptDir, '..');
  const distExtDir = path.join(rootDir, 'dist-ext');
  const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
  const archives = buildArchiveFileNames(pkg.version);

  const targets = [
    { name: 'chrome', zipName: archives.chrome },
    { name: 'firefox', zipName: archives.firefox },
  ];

  for (const target of targets) {
    const targetDir = path.join(distExtDir, target.name);
    const manifestPath = path.join(targetDir, 'manifest.json');
    if (!fs.existsSync(manifestPath)) {
      throw new Error(
        `Missing ${path.relative(rootDir, manifestPath)}. Run "npm run build:ext" first.`,
      );
    }

    const zipPath = path.join(distExtDir, target.zipName);
    if (fs.existsSync(zipPath)) {
      fs.rmSync(zipPath, { force: true });
    }
    runZip(['-r', '-q', zipPath, '.'], { cwd: targetDir });
    console.log(`Created ${path.relative(rootDir, zipPath)}`);
  }

  const sourceZipPath = path.join(distExtDir, archives.source);
  if (fs.existsSync(sourceZipPath)) {
    fs.rmSync(sourceZipPath, { force: true });
  }
  const sourceFiles = collectSourceFiles(rootDir).sort();
  runZip(['-q', sourceZipPath, '-@'], {
    cwd: rootDir,
    input: `${sourceFiles.join('\n')}\n`,
  });
  console.log(`Created ${path.relative(rootDir, sourceZipPath)}`);
}

const isMainModule =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMainModule) {
  try {
    packageExtensions();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}
