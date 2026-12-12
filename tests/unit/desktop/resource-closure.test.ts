/**
 * 桌面资源闭包（W16 S7 交付 5）：打包配置、生产资源定位、本地族/字体发现、
 * 预览落盘路径对账，以及运行时源码里不得回流的机器绑定配置。
 *
 * 这里不跑 electron-builder；真实 `win-unpacked` 闭包由 `pnpm package` 后的人工核验
 * 记录在 `docs/records/2026-11-07-w16-s7-desktop.md`。本文件负责让配置与代码在
 * 改坏时先红：extraResources 与 packagedLayout 是两份手写清单，必须逐项对应。
 */
import type { ChildProcess } from 'node:child_process';
import { EventEmitter, once } from 'node:events';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

import { describe, expect, it } from 'vitest';

import { killTree, packagedLayout, startPackagedApi } from '../../../apps/desktop/src/services.js';
import { resolvePreviewPath } from '../../../apps/studio/src/server/preview.js';
import { readStyleFamilyRoots } from '../../../apps/studio/src/server/style-family-roots.js';
import { sha256Hex } from '../../../packages/media/src/index.js';
import { DIST_DIR, PREVIEW_DIR } from '../../../packages/skill-cli/src/commands/build-shared.js';

const ROOT = process.cwd();
const requireFromProjectIo = createRequire(join(ROOT, 'packages', 'project-io', 'package.json'));
const yaml = requireFromProjectIo('yaml') as { parse: (text: string) => unknown };

interface BuilderExtraResource {
  readonly from?: string;
  readonly to?: string;
  readonly filter?: readonly string[];
}

interface BuilderConfig {
  readonly files?: readonly string[];
  readonly asar?: boolean;
  readonly asarUnpack?: readonly string[];
  readonly extraResources?: readonly BuilderExtraResource[];
  readonly win?: {
    readonly icon?: string;
    readonly target?: readonly { readonly target: string; readonly arch: readonly string[] }[];
  };
  readonly nsis?: { readonly include?: string };
  readonly portable?: { readonly artifactName?: string };
}

const builderConfig = yaml.parse(
  readFileSync(join(ROOT, 'apps', 'desktop', 'electron-builder.yml'), 'utf8'),
) as BuilderConfig;

function extra(to: string): BuilderExtraResource | undefined {
  return builderConfig.extraResources?.find((entry) => entry.to === to);
}

function walkFiles(directory: string, output: string[] = []): string[] {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist') continue;
    const target = join(directory, entry.name);
    if (entry.isDirectory()) walkFiles(target, output);
    else if (entry.isFile()) output.push(target);
  }
  return output;
}

const CHILD_CLOSE_TIMEOUT_MS = 3_000;
const CLEANUP_RETRY_LIMIT = 5;
const CLEANUP_RETRY_DELAY_MS = 50;
const CLEANUP_RETRYABLE_CODES = new Set(['EBUSY', 'EPERM', 'EACCES', 'ENOTEMPTY']);

type RemoveSandbox = (directory: string) => Promise<void>;
type WaitForRetry = (milliseconds: number) => Promise<void>;

interface CleanupOptions {
  readonly closeTimeoutMs?: number;
  readonly stop?: (child: ChildProcess, timeoutMs: number) => Promise<void>;
  readonly remove?: RemoveSandbox;
}

function cleanupErrorCode(error: unknown): string | null {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === 'string') return code;
  }
  return null;
}

function asError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}

function isChildClosed(child: ChildProcess): boolean {
  return (
    (child.exitCode !== null || child.signalCode !== null) &&
    child.stdout?.destroyed !== false &&
    child.stderr?.destroyed !== false
  );
}

async function waitForChildClose(child: ChildProcess, timeoutMs: number): Promise<void> {
  if (isChildClosed(child)) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      once(child, 'close'),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(
            new Error(`等待子进程关闭超时（${String(timeoutMs)}ms，pid=${String(child.pid)}）`),
          );
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

async function stopChildAndWait(child: ChildProcess, timeoutMs: number): Promise<void> {
  if (child.pid === undefined) {
    throw new Error('子进程没有 pid，无法终止并等待关闭');
  }
  if (isChildClosed(child)) return;
  killTree(child.pid);
  await waitForChildClose(child, timeoutMs);
}

const defaultRemoveSandbox: RemoveSandbox = (directory) =>
  rm(directory, { recursive: true, force: true });
const defaultWaitForRetry: WaitForRetry = (milliseconds) => delay(milliseconds);

async function removeSandboxWithRetry(
  directory: string,
  remove: RemoveSandbox = defaultRemoveSandbox,
  wait: WaitForRetry = defaultWaitForRetry,
): Promise<void> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      await remove(directory);
      return;
    } catch (error) {
      const code = cleanupErrorCode(error);
      if (code === null || !CLEANUP_RETRYABLE_CODES.has(code) || attempt >= CLEANUP_RETRY_LIMIT) {
        throw error;
      }
      await wait(CLEANUP_RETRY_DELAY_MS);
    }
  }
}

async function cleanupAfterChild(
  child: ChildProcess | undefined,
  sandbox: string,
  previousBootRecord: string | undefined,
  options: CleanupOptions = {},
): Promise<unknown> {
  const {
    closeTimeoutMs = CHILD_CLOSE_TIMEOUT_MS,
    stop = stopChildAndWait,
    remove = removeSandboxWithRetry,
  } = options;
  let stopError: unknown;
  try {
    if (child?.pid !== undefined) await stop(child, closeTimeoutMs);
  } catch (error) {
    stopError = error;
  } finally {
    if (previousBootRecord === undefined) delete process.env.PSB_TEST_BOOT_RECORD;
    else process.env.PSB_TEST_BOOT_RECORD = previousBootRecord;
  }
  let removeError: unknown;
  try {
    await remove(sandbox);
  } catch (error) {
    removeError = error;
  }
  if (stopError !== undefined && removeError !== undefined) {
    return new AggregateError(
      [stopError, removeError],
      `资源闭包测试清理失败：子进程未确认关闭且沙箱删除失败（${sandbox}）`,
    );
  }
  return stopError ?? removeError;
}

describe('桌面打包资源闭包', () => {
  it('build-kernel 与 package-app 把单块实时预览 8 张内置样本图放进 resources/kernel/images', () => {
    const sampleImages = readdirSync(
      join(ROOT, 'apps', 'studio', 'src', 'server', 'preview-samples', 'images'),
    )
      .filter((name) => name.endsWith('.webp'))
      .sort();
    expect(sampleImages).toHaveLength(8);

    const buildKernelSrc = readFileSync(
      join(ROOT, 'apps', 'desktop', 'scripts', 'build-kernel.mjs'),
      'utf8',
    );
    expect(buildKernelSrc).toContain('preview-samples');
    expect(buildKernelSrc).toContain("join(outDir, 'images')");

    const packageAppSrc = readFileSync(
      join(ROOT, 'apps', 'desktop', 'scripts', 'package-app.mjs'),
      'utf8',
    );
    for (const fileName of sampleImages) {
      expect(packageAppSrc).toContain(fileName);
    }
    expect(packageAppSrc).toContain("'kernel', 'images'");
  });

  it('extraResources 覆盖内核/界面/生产风格族/随包 Git/正式入口/图标，且内核不进 asar', () => {
    expect(extra('.')?.from).toBe('dist');
    expect(extra('.')?.filter).toEqual(
      expect.arrayContaining(['kernel', 'kernel/**/*', 'package.json']),
    );
    expect(extra('ui')?.from).toBe('../../apps/studio/dist');
    expect(extra('templates')).toBeUndefined();
    expect(extra('style-families')?.from).toBe('../../apps/site-runtime/style-families');
    expect(extra('runtime-vendors')?.from).toBe('../../apps/site-runtime/runtime-vendors');
    expect(extra('git')?.from).toBe('build/git');
    expect(extra('bin')?.from).toBe('resources/bin');
    expect(extra('icon.png')?.from).toBe('build/icon.png');
    expect(extra('LICENSE')?.from).toBe('../../LICENSE');
    expect(extra('THIRD-PARTY-NOTICES.md')?.from).toBe('../../THIRD-PARTY-NOTICES.md');

    expect(builderConfig.files).toEqual(
      expect.arrayContaining(['dist/**/*', '!dist/kernel/**', '!dist/package.json']),
    );
    expect(builderConfig.asar).toBe(true);
    expect(builderConfig.asarUnpack).toEqual(expect.arrayContaining(['**/*.node']));
  });

  it('packagedLayout 的六个入口与 extraResources 的终点一一对应', () => {
    const resources = join('C:', 'fake', 'resources');
    expect(packagedLayout(resources)).toEqual({
      kernelEntry: join(resources, 'kernel', 'server.mjs'),
      uiDir: join(resources, 'ui'),
      styleFamiliesDir: join(resources, 'style-families'),
      runtimeVendorsDir: join(resources, 'runtime-vendors'),
      gitExecutable: join(resources, 'git', 'cmd', 'git.exe'),
      binDir: join(resources, 'bin'),
    });
  });

  it('生产启动把内核/UI/风格族/运行时厂商脚本从 resourcesPath 注入，而不是仓库路径', async () => {
    const sandbox = await mkdtemp(join(tmpdir(), 'psb-resource-closure-'));
    const resources = join(sandbox, 'resources');
    const project = join(sandbox, 'project');
    const bootRecord = join(sandbox, 'boot.json');
    await mkdir(join(resources, 'kernel'), { recursive: true });
    await mkdir(join(resources, 'ui'), { recursive: true });
    await mkdir(join(resources, 'style-families'), { recursive: true });
    await mkdir(join(resources, 'runtime-vendors'), { recursive: true });
    await mkdir(project, { recursive: true });
    // 假内核：按真实内核的握手契约写出 session.json，并把 argv/env 留证。
    await writeFile(
      join(resources, 'kernel', 'server.mjs'),
      [
        "import { mkdirSync, writeFileSync } from 'node:fs';",
        "import { join } from 'node:path';",
        "const at = process.argv.indexOf('--project');",
        'const project = at === -1 ? process.cwd() : process.argv[at + 1];',
        "mkdirSync(join(project, '.studio'), { recursive: true });",
        'writeFileSync(process.env.PSB_TEST_BOOT_RECORD, JSON.stringify({',
        '  argv: process.argv.slice(2),',
        '  env: {',
        '    families: process.env.PSB_PRODUCTION_STYLE_FAMILIES,',
        '    runtimeVendors: process.env.PSB_RUNTIME_VENDORS,',
        '    initCwd: process.env.INIT_CWD,',
        '    runAsNode: process.env.ELECTRON_RUN_AS_NODE,',
        '  },',
        '}));',
        "writeFileSync(join(project, '.studio', 'session.json'), JSON.stringify({",
        '  port: 4317,',
        "  token: 'test-token',",
        '  pid: process.pid,',
        '  startedAt: new Date().toISOString(),',
        '}));',
        'setInterval(() => {}, 1000);',
        '',
      ].join('\n'),
      'utf8',
    );

    const previous = process.env.PSB_TEST_BOOT_RECORD;
    process.env.PSB_TEST_BOOT_RECORD = bootRecord;
    let child: ChildProcess | undefined;
    let bodyError: unknown;
    try {
      const started = await startPackagedApi(project, resources, 15_000);
      child = started.child;
      expect(started.session.port).toBe(4317);
      const record = JSON.parse(await readFile(bootRecord, 'utf8')) as {
        argv: string[];
        env: Record<string, string | undefined>;
      };
      expect(record.argv).toEqual(['--project', project, '--ui-dir', join(resources, 'ui')]);
      expect(record.env.families).toBe(join(resources, 'style-families'));
      expect(record.env.runtimeVendors).toBe(join(resources, 'runtime-vendors'));
      expect(record.env.initCwd).toBe(project);
      expect(record.env.runAsNode).toBe('1');
    } catch (error) {
      bodyError = error;
    }
    const cleanupError = await cleanupAfterChild(child, sandbox, previous);
    if (bodyError !== undefined && cleanupError !== undefined) {
      throw new AggregateError([bodyError, cleanupError], '资源闭包用例失败且清理失败');
    }
    if (bodyError !== undefined) throw asError(bodyError);
    if (cleanupError !== undefined) throw asError(cleanupError);
  });

  it('本地生产族可被发现，black-gold 保持 quarantined 且 0 板块/0 组合/0 字体', async () => {
    const familiesRoot = join(ROOT, 'apps', 'site-runtime', 'style-families');
    expect(await readStyleFamilyRoots(familiesRoot)).toEqual(
      ['black-gold', 'soft-minimal', 'swiss-editorial'].map((id) => join(familiesRoot, id)),
    );

    const manifestPath = join(familiesRoot, 'black-gold', 'family.json');
    expect(sha256Hex(readFileSync(manifestPath))).toBe(
      'cc5d0e813c0ef7c398717318abed9d7fd178930588dd56e7c34fcab9a6f3a6f6',
    );
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
      blocks: unknown[];
      compositions: unknown[];
      fonts: unknown[];
      provenance: { status: string };
    };
    expect(manifest.blocks).toEqual([]);
    expect(manifest.compositions).toEqual([]);
    expect(manifest.fonts).toEqual([]);
    expect(manifest.provenance.status).toBe('quarantined');

    // fonts 目录随包布局存在但没有字体文件：字形闭包不因空目录被误判为已满足。
    const fontsDir = join(familiesRoot, 'black-gold', 'fonts');
    expect(existsSync(fontsDir)).toBe(true);
    expect(readdirSync(fontsDir)).toEqual(['.gitkeep']);
  });

  it('预览落盘路径与构建常量同源：dist/.preview/<locale>/…，且拒绝逃逸', () => {
    const root = process.platform === 'win32' ? join('C:', 'project') : '/project';
    expect(resolvePreviewPath(root, 'zh-CN', ['index.html'])).toBe(
      join(root, DIST_DIR, PREVIEW_DIR, 'zh-CN', 'index.html'),
    );
    expect(resolvePreviewPath(root, 'zh-CN', [])).toBe(join(root, DIST_DIR, PREVIEW_DIR, 'zh-CN'));
    expect(resolvePreviewPath(root, '..', ['index.html'])).toBeNull();
    expect(resolvePreviewPath(root, 'zh-CN', ['..', 'project.json'])).toBeNull();
    expect(resolvePreviewPath(root, 'zh-CN', ['a\\b.html'])).toBeNull();
    expect(resolvePreviewPath(root, 'zh-CN', ['C:secret.txt'])).toBeNull();
    expect(resolvePreviewPath(root, 'zh-CN', ['.hidden'])).toBeNull();
  });

  it('运行时源码与打包配置没有沉淀旧用户名/绝对用户路径/MCP/密钥', () => {
    const scanRoots = [
      join(ROOT, 'apps', 'desktop', 'src'),
      join(ROOT, 'apps', 'desktop', 'scripts'),
      join(ROOT, 'apps', 'studio', 'src'),
      join(ROOT, 'packages'),
      join(ROOT, '.agents'),
    ];
    const extensions = new Set(['.ts', '.tsx', '.mjs', '.cjs', '.json', '.md', '.yml', '.yaml']);
    const patterns: readonly { readonly name: string; readonly pattern: RegExp }[] = [
      { name: 'Windows 用户绝对路径', pattern: /[A-Za-z]:\\Users\\/iu },
      { name: 'Unix 用户绝对路径', pattern: /\/home\/[A-Za-z0-9._-]+\//u },
      { name: 'MCP 配置', pattern: /mcpServers|\.mcp\.json/iu },
      { name: '私钥', pattern: /BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY/u },
      { name: 'API 密钥', pattern: /sk-[A-Za-z0-9]{16,}/u },
    ];
    const hits: string[] = [];
    for (const directory of scanRoots) {
      if (!existsSync(directory)) continue;
      for (const file of walkFiles(directory)) {
        if (!extensions.has(extname(file).toLowerCase())) continue;
        const text = readFileSync(file, 'utf8');
        for (const { name, pattern } of patterns) {
          if (pattern.test(text)) hits.push(`${name}: ${file}`);
        }
      }
    }
    const configText = readFileSync(join(ROOT, 'apps', 'desktop', 'electron-builder.yml'), 'utf8');
    for (const { name, pattern } of patterns) {
      if (pattern.test(configText)) hits.push(`${name}: apps/desktop/electron-builder.yml`);
    }
    expect(hits).toEqual([]);
  });
});

describe('测试沙箱清理（确定性回归）', () => {
  function fakeChild(
    options: {
      pid?: number;
      exitCode?: number | null;
      stdoutDestroyed?: boolean;
      stderrDestroyed?: boolean;
    } = {},
  ): ChildProcess {
    return Object.assign(new EventEmitter(), {
      pid: options.pid ?? 4242,
      exitCode: options.exitCode ?? null,
      signalCode: null,
      stdout: { destroyed: options.stdoutDestroyed ?? false },
      stderr: { destroyed: options.stderrDestroyed ?? false },
    }) as unknown as ChildProcess;
  }

  it('close 之前不返回，close 之后完成', async () => {
    const child = fakeChild();
    let settled = false;
    const waited = waitForChildClose(child, 1_000).then(() => {
      settled = true;
    });

    await Promise.resolve();
    expect(settled).toBe(false);

    child.emit('close', 0, null);
    await waited;
    expect(settled).toBe(true);
  });

  it('等待超时明确抛错，不把超时当作已退出', async () => {
    const child = fakeChild({ pid: 5150 });
    await expect(waitForChildClose(child, 25)).rejects.toThrow(/等待子进程关闭超时.*pid=5150/u);
  });

  it('已退出且 stdio 已关闭时立即完成', async () => {
    const child = fakeChild({ exitCode: 0, stdoutDestroyed: true, stderrDestroyed: true });
    await expect(waitForChildClose(child, 25)).resolves.toBeUndefined();
  });

  it('瞬时 EBUSY 有界重试后成功', async () => {
    let calls = 0;
    let remaining = 2;
    const waits: number[] = [];
    const remove: RemoveSandbox = () => {
      calls += 1;
      if (remaining > 0) {
        remaining -= 1;
        throw Object.assign(new Error('injected EBUSY'), { code: 'EBUSY' });
      }
      return Promise.resolve();
    };

    await removeSandboxWithRetry('sandbox', remove, (milliseconds) => {
      waits.push(milliseconds);
      return Promise.resolve();
    });

    expect(calls).toBe(3);
    expect(waits).toEqual([50, 50]);
  });

  it('持续 EBUSY 到上限后原样抛错', async () => {
    let calls = 0;
    const waits: number[] = [];
    const remove: RemoveSandbox = () => {
      calls += 1;
      throw Object.assign(new Error('injected persistent EBUSY'), { code: 'EBUSY' });
    };

    await expect(
      removeSandboxWithRetry('sandbox', remove, (milliseconds) => {
        waits.push(milliseconds);
        return Promise.resolve();
      }),
    ).rejects.toThrow(/persistent EBUSY/u);

    expect(calls).toBe(5);
    expect(waits).toEqual([50, 50, 50, 50]);
  });

  it('不可重试错误只尝试一次', async () => {
    let calls = 0;
    const remove: RemoveSandbox = () => {
      calls += 1;
      throw Object.assign(new Error('injected ENOENT'), { code: 'ENOENT' });
    };

    await expect(
      removeSandboxWithRetry('sandbox', remove, () => Promise.resolve()),
    ).rejects.toThrow(/ENOENT/u);
    expect(calls).toBe(1);
  });

  it('停止失败也恢复环境变量并尝试删除，原错误明确返回', async () => {
    const previous = process.env.PSB_TEST_BOOT_RECORD;
    process.env.PSB_TEST_BOOT_RECORD = 'boot-record-during-test.json';
    try {
      const removed: string[] = [];
      const error = await cleanupAfterChild(fakeChild({ pid: 6060 }), 'sandbox-path', previous, {
        stop: () => {
          throw new Error('injected stop failure');
        },
        remove: (directory) => {
          removed.push(directory);
          return Promise.resolve();
        },
      });

      expect(process.env.PSB_TEST_BOOT_RECORD).toBe(previous);
      expect(removed).toEqual(['sandbox-path']);
      expect(error).toBeInstanceOf(Error);
      expect((error as Error).message).toBe('injected stop failure');
    } finally {
      if (previous === undefined) delete process.env.PSB_TEST_BOOT_RECORD;
      else process.env.PSB_TEST_BOOT_RECORD = previous;
    }
  });

  it('停止与删除都失败时返回 AggregateError，不互相掩盖', async () => {
    const previous = process.env.PSB_TEST_BOOT_RECORD;
    process.env.PSB_TEST_BOOT_RECORD = 'boot-record-during-test.json';
    try {
      const error = await cleanupAfterChild(fakeChild({ pid: 7070 }), 'sandbox-path', previous, {
        stop: () => {
          throw new Error('injected stop failure');
        },
        remove: () => {
          throw new Error('injected remove failure');
        },
      });

      expect(error).toBeInstanceOf(AggregateError);
      const errors = (error as AggregateError).errors;
      expect(errors).toHaveLength(2);
      expect((errors[0] as Error).message).toBe('injected stop failure');
      expect((errors[1] as Error).message).toBe('injected remove failure');
    } finally {
      if (previous === undefined) delete process.env.PSB_TEST_BOOT_RECORD;
      else process.env.PSB_TEST_BOOT_RECORD = previous;
    }
  });
});
