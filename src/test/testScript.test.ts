import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const REPO_SCRIPT_PATH = path.resolve(process.cwd(), 'test.sh');
const ESSENTIAL_TOOLS = ['bash', 'dirname', 'cat'] as const;

interface RecordedNpmCall {
  source: string;
  pwd: string;
  args: string[];
}

interface SandboxOptions {
  hasNodeModules?: boolean;
  hasSystemNpm?: boolean;
  hasLocalNpm?: boolean;
  npmExitCode?: number;
  npmCiExitCode?: number;
}

const tempDirs: string[] = [];

function findExecutable(name: string): string {
  const pathDirs = (process.env.PATH ?? '/usr/bin:/bin').split(path.delimiter);
  for (const dir of pathDirs) {
    if (!dir) continue;
    const candidate = path.join(dir, name);
    try {
      fs.accessSync(candidate, fs.constants.X_OK);
      return candidate;
    } catch {
      continue;
    }
  }
  throw new Error(`Required executable "${name}" not found on PATH.`);
}

function writeMockNpm(binDir: string, sourceLabel: string): void {
  fs.mkdirSync(binDir, { recursive: true });
  const npmPath = path.join(binDir, 'npm');
  const script = `#!/bin/sh
printf 'SOURCE=%s\\n' "${sourceLabel}" >> "$MOCK_NPM_LOG"
printf 'PWD=%s\\n' "$PWD" >> "$MOCK_NPM_LOG"
for arg in "$@"; do
  printf 'ARG=%s\\n' "$arg" >> "$MOCK_NPM_LOG"
done
printf -- '---\\n' >> "$MOCK_NPM_LOG"
if [ "\${1:-}" = "ci" ] && [ -n "\${MOCK_NPM_CI_EXIT_CODE:-}" ]; then
  exit "$MOCK_NPM_CI_EXIT_CODE"
fi
exit "\${MOCK_NPM_EXIT_CODE:-0}"
`;
  fs.writeFileSync(npmPath, script, { mode: 0o755 });
}

function readNpmCalls(logPath: string): RecordedNpmCall[] {
  if (!fs.existsSync(logPath)) {
    return [];
  }
  const content = fs.readFileSync(logPath, 'utf8');
  return content
    .split('---\n')
    .filter((block) => block.trim().length > 0)
    .map((block) => {
      let source = '';
      let pwd = '';
      const args: string[] = [];
      for (const line of block.split('\n')) {
        if (line.startsWith('SOURCE=')) {
          source = line.slice('SOURCE='.length);
        } else if (line.startsWith('PWD=')) {
          pwd = fs.realpathSync(line.slice('PWD='.length));
        } else if (line.startsWith('ARG=')) {
          args.push(line.slice('ARG='.length));
        }
      }
      return { source, pwd, args };
    });
}

function createSandbox(options: SandboxOptions = {}) {
  const {
    hasNodeModules = true,
    hasSystemNpm = true,
    hasLocalNpm = false,
    npmExitCode = 0,
    npmCiExitCode,
  } = options;

  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'seedvault-test-sh-'));
  tempDirs.push(rootDir);

  const realRootDir = fs.realpathSync(rootDir);
  const scriptPath = path.join(rootDir, 'test.sh');
  fs.copyFileSync(REPO_SCRIPT_PATH, scriptPath);
  fs.chmodSync(scriptPath, 0o755);

  if (hasNodeModules) {
    fs.mkdirSync(path.join(rootDir, 'node_modules'));
  }

  const baseBinDir = path.join(rootDir, 'base-bin');
  fs.mkdirSync(baseBinDir);
  for (const tool of ESSENTIAL_TOOLS) {
    fs.symlinkSync(findExecutable(tool), path.join(baseBinDir, tool));
  }

  const pathEntries = [baseBinDir];
  if (hasSystemNpm) {
    const sysNpmDir = path.join(rootDir, 'sys-npm-bin');
    writeMockNpm(sysNpmDir, 'system');
    pathEntries.push(sysNpmDir);
  }
  if (hasLocalNpm) {
    writeMockNpm(path.join(rootDir, '.tools', 'node', 'bin'), 'local');
  }

  const callerDir = path.join(rootDir, 'caller');
  fs.mkdirSync(callerDir);

  const logPath = path.join(rootDir, 'npm.log');

  const run = (args: string[] = [], cwd: string = callerDir) => {
    const env: NodeJS.ProcessEnv = {
      PATH: pathEntries.join(path.delimiter),
      MOCK_NPM_LOG: logPath,
      MOCK_NPM_EXIT_CODE: String(npmExitCode),
    };
    if (npmCiExitCode !== undefined) {
      env.MOCK_NPM_CI_EXIT_CODE = String(npmCiExitCode);
    }
    const result = spawnSync(scriptPath, args, {
      cwd,
      env,
      encoding: 'utf8',
    });
    return {
      status: result.status,
      stdout: result.stdout,
      stderr: result.stderr,
      calls: readNpmCalls(logPath),
    };
  };

  return { rootDir, realRootDir, scriptPath, run };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('test.sh', () => {
  it('is executable', () => {
    const stats = fs.statSync(REPO_SCRIPT_PATH);
    expect(stats.mode & 0o111).not.toBe(0);
  });

  it('runs npm test from the repository root when invoked with no args from another directory', () => {
    const sandbox = createSandbox();
    const result = sandbox.run();

    expect(result.status).toBe(0);
    expect(result.calls).toEqual([
      {
        source: 'system',
        pwd: sandbox.realRootDir,
        args: ['test'],
      },
    ]);
  });

  it('forwards extra Vitest arguments including arguments with spaces', () => {
    const sandbox = createSandbox();
    const result = sandbox.run(['src/test/smoke.test.ts', '-t', 'runs smoke test']);

    expect(result.status).toBe(0);
    expect(result.calls).toEqual([
      {
        source: 'system',
        pwd: sandbox.realRootDir,
        args: ['test', '--', 'src/test/smoke.test.ts', '-t', 'runs smoke test'],
      },
    ]);
  });

  it('runs npm run test:watch with no trailing separator for --watch', () => {
    const sandbox = createSandbox();
    const result = sandbox.run(['--watch']);

    expect(result.status).toBe(0);
    expect(result.calls).toEqual([
      {
        source: 'system',
        pwd: sandbox.realRootDir,
        args: ['run', 'test:watch'],
      },
    ]);
  });

  it('forwards extra arguments in --watch mode including after --', () => {
    const sandbox = createSandbox();
    const resultWithFile = sandbox.run(['--watch', 'src/test/smoke.test.ts']);

    expect(resultWithFile.status).toBe(0);
    expect(resultWithFile.calls).toEqual([
      {
        source: 'system',
        pwd: sandbox.realRootDir,
        args: ['run', 'test:watch', '--', 'src/test/smoke.test.ts'],
      },
    ]);

    const secondSandbox = createSandbox();
    const resultWithHelp = secondSandbox.run(['--watch', '--', '--help']);

    expect(resultWithHelp.status).toBe(0);
    expect(resultWithHelp.calls).toEqual([
      {
        source: 'system',
        pwd: secondSandbox.realRootDir,
        args: ['run', 'test:watch', '--', '--help'],
      },
    ]);
  });

  it.each(['-h', '--help'])('prints usage and exits 0 for %s without requiring npm or node_modules', (flag) => {
    const sandbox = createSandbox({ hasNodeModules: false, hasSystemNpm: false });
    const result = sandbox.run([flag]);

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('Usage: ./test.sh [--watch] [vitest-args...]');
    expect(result.calls).toEqual([]);
  });

  it('forwards --help to Vitest when preceded by --', () => {
    const sandbox = createSandbox();
    const result = sandbox.run(['--', '--help']);

    expect(result.status).toBe(0);
    expect(result.stdout).toBe('');
    expect(result.calls).toEqual([
      {
        source: 'system',
        pwd: sandbox.realRootDir,
        args: ['test', '--', '--help'],
      },
    ]);
  });

  it('prefers .tools/node/bin/npm over system npm when present', () => {
    const sandbox = createSandbox({ hasSystemNpm: true, hasLocalNpm: true });
    const result = sandbox.run();

    expect(result.status).toBe(0);
    expect(result.calls).toEqual([
      {
        source: 'local',
        pwd: sandbox.realRootDir,
        args: ['test'],
      },
    ]);
  });

  it('runs npm ci before npm test when node_modules is missing', () => {
    const sandbox = createSandbox({ hasNodeModules: false });
    const result = sandbox.run();

    expect(result.status).toBe(0);
    expect(result.calls).toEqual([
      {
        source: 'system',
        pwd: sandbox.realRootDir,
        args: ['ci'],
      },
      {
        source: 'system',
        pwd: sandbox.realRootDir,
        args: ['test'],
      },
    ]);
  });

  it('exits 1 with a clear error when npm is missing and .tools/node/bin does not exist', () => {
    const sandbox = createSandbox({ hasSystemNpm: false, hasLocalNpm: false });
    const result = sandbox.run();

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('npm');
    expect(result.stderr).toContain('.tools/node/bin');
    expect(result.calls).toEqual([]);
  });

  it('propagates a non-zero exit code from npm test', () => {
    const sandbox = createSandbox({ npmExitCode: 2 });
    const result = sandbox.run();

    expect(result.status).toBe(2);
    expect(result.calls).toHaveLength(1);
  });

  it('stops without running npm test when npm ci fails', () => {
    const sandbox = createSandbox({ hasNodeModules: false, npmCiExitCode: 3 });
    const result = sandbox.run();

    expect(result.status).toBe(3);
    expect(result.calls).toEqual([
      {
        source: 'system',
        pwd: sandbox.realRootDir,
        args: ['ci'],
      },
    ]);
  });
});
