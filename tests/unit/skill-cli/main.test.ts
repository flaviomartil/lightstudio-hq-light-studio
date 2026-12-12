/**
 * `main()` 的契约测试（skill-commands.md §3 与 §4/§5 的命令面）。
 *
 * 每个用例都从**入口**走：`main(argv, deps)` → stdout 一个 JSON 对象 + 退出码。
 * 断言的是「契约说了什么」，例如「只读命令不取锁」「begin 非幂等」「未实现命令必须
 * 以 2 退出而不是 0」——不是内部函数长什么样。
 */

import { execFileSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { chmod, writeFile, mkdir, rename } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { readFrontMatter } from '../../../packages/project-io/src/index.js';
import type { KernelDeps } from '../../../packages/skill-cli/src/index.js';
import { main } from '../../../packages/skill-cli/src/main.js';
import {
  copyMinimalFixture,
  freshDir,
  makeDeps,
  removeDir,
  setupApprovedFamily,
  setupQuarantinedFamily,
  type TestStyleFamily,
} from './helpers.js';

const ISOLATED = '01JD8Q2W3X4Y5Z6A7B8C9D0ZZF';

/**
 * T6 的注入开关（ADR-0086 / D-241 首页写盘中途失败回滚）。
 *
 * `vi.mock` 是文件级的，所以替身必须默认全透传：只有 T6 用例把 `armed` 打开，
 * 其余用例（含既有 30 例）走的都是真实实现，零行为差异。
 */
const homeWrite = vi.hoisted(() => ({ armed: false, foreignFile: false }));

/**
 * 修复 B 的竞态注入：在预检之后、真正取锁之前，让另一个写入者放入文件与 `.lock`。
 * 只有 `armed` 打开的那一次 init 生效；其余用例全部透传真实实现。
 */
const lockRace = vi.hoisted(() => ({ armed: false }));

/**
 * r90 修复 C 的注入开关：首笔提交失败之后的两种外部状态变化。
 *
 * - `late-write`：提交已经失败、init 还没开始清理时，外部写入者改写 `.git`；
 * - `replace-dir`：同一窗口里整个 `.git` 被换掉（旧目录移走、新目录重建）。
 *
 * 只有 armed 的那一次生效；其余用例全部透传真实 `gitCommit`。
 */
const commitInject = vi.hoisted<{
  mode: 'off' | 'late-write' | 'replace-dir' | 'staged-external';
}>(() => ({
  mode: 'off',
}));

/**
 * r91 红证：首笔提交开始**之前**（`gitStatus` 之后）外部写入者已经用真实 Git 暂存了
 * 一份内容。`index` 与 `objects` 里因此混入不属于本次初始化的条目/对象。
 */
const stageInject = vi.hoisted<{ armed: boolean }>(() => ({ armed: false }));

/** `project-io` 替身用到的真实导出最小类型面（先例 `cli-source-write-algorithm.test.ts` 同款）。 */
interface ProjectIoActual {
  readonly writeTextAtomic: (target: string, content: string) => Promise<void>;
}

// 包装式替身：`init.ts` 对 `@psb/project-io` 是静态导入，vitest 按 `@psb/source`
// 条件把包名与这条相对路径解析到同一模块（先例 `cli-source-write-algorithm.test.ts`
// 的 `packages/project-io/src/index.js` 替身即此通道）。armed 时仅让「写首页文件」
// 这一次 `writeTextAtomic` 抛错（`/content/pages/*.md` 路径判定），其余调用透传
// 真实实现；`...original` 展开保留全部其余导出。
vi.mock('../../../packages/project-io/src/index.js', async (importOriginal) => {
  const original = await importOriginal<ProjectIoActual>();
  return {
    ...(original as unknown as Record<string, unknown>),
    writeTextAtomic: async (target: string, content: string): Promise<void> => {
      if (!homeWrite.armed) {
        return original.writeTextAtomic(target, content);
      }
      const normalized = target.replaceAll('\\', '/');
      if (normalized.includes('/content/pages/') && normalized.endsWith('.md')) {
        if (homeWrite.foreignFile) {
          homeWrite.foreignFile = false;
          // 模拟「另一个写入者在失败回滚前放入文件」：回滚必须保留它。
          const root = dirname(dirname(dirname(target)));
          await writeFile(
            join(root, 'user-note.txt'),
            'foreign content written during init\n',
            'utf8',
          );
        }
        const failure = new Error('注入：写首页文件失败') as NodeJS.ErrnoException;
        failure.code = 'EIO';
        throw failure;
      }
      return original.writeTextAtomic(target, content);
    },
  };
});

/**
 * 修复 B 的竞态替身：预检通过后、取锁前放入他人的 `.lock` 与文件。
 *
 * 真实的取锁函数是 `waitForWritable` + `withProjectLock`；这里只在 armed 时先落盘
 * 他人的现场，再调用真实实现——于是「取锁失败 → 零回滚」这条路径能被入口测试覆盖。
 */
vi.mock('../../../packages/skill-cli/src/lock.js', async (importOriginal) => {
  const original = await importOriginal<Record<string, unknown>>();
  const real = original['withWriteLock'] as (
    root: string,
    context: unknown,
    options: unknown,
    fn: () => Promise<unknown>,
  ) => Promise<unknown>;
  return {
    ...original,
    withWriteLock: async (
      root: string,
      context: unknown,
      options: unknown,
      fn: () => Promise<unknown>,
    ) => {
      if (lockRace.armed) {
        lockRace.armed = false;
        await writeFile(
          join(root, '.lock'),
          JSON.stringify({
            pid: 999_999,
            host: 'other-host',
            startedAt: new Date().toISOString(),
            appVersion: '0.0.0',
            mode: 'process',
          }),
          'utf8',
        );
        await writeFile(
          join(root, 'user-note.txt'),
          'foreign content written during init\n',
          'utf8',
        );
      }
      return real(root, context, options, fn);
    },
  };
});

/**
 * r90 修复 C 的替身：让首笔提交在失败前后发生外部写入或目录替换。
 *
 * `gitInit` / `gitStatus` / `gitAdd` 等其余导出全部透传；只有 armed 时 `gitCommit`
 * 才不调用真实实现，直接制造「失败 + 外部现场」，然后抛一个与 `GitServiceError`
 * 同形的错误（`failureForInitError` 按鸭子类型识别）。
 */
vi.mock('../../../packages/git-service/src/index.js', async (importOriginal) => {
  const original = await importOriginal<Record<string, unknown>>();
  const real = original['gitCommit'] as (root: string, input: unknown) => Promise<unknown>;
  const realInitial = original['gitCreateInitialCommit'] as (
    root: string,
    input: unknown,
  ) => Promise<unknown>;
  const realStatus = original['gitStatus'] as (root: string) => Promise<unknown>;
  const realAdd = original['gitAdd'] as (
    root: string,
    paths: readonly string[],
  ) => Promise<unknown>;
  const withInjection = (
    committed: (root: string, input: unknown) => Promise<unknown>,
  ): ((root: string, input: unknown) => Promise<unknown>) => {
    return async (root: string, input: unknown): Promise<unknown> => {
      if (commitInject.mode === 'off') {
        return committed(root, input);
      }
      if (commitInject.mode === 'staged-external') {
        // 与主对话探针同形：提交暂停期间外部进程真实暂存 A，工作区改成 B。
        await writeFile(join(root, 'user-note.txt'), 'version A\n', 'utf8');
        await realAdd(root, ['user-note.txt']);
        await writeFile(join(root, 'user-note.txt'), 'version B\n', 'utf8');
      }
      if (commitInject.mode === 'late-write') {
        await writeFile(join(root, '.git', 'info', 'exclude'), '# external late write\n', 'utf8');
        await writeFile(join(root, '.git', 'late-note.txt'), 'external late write\n', 'utf8');
      } else if (commitInject.mode === 'replace-dir') {
        const gitDir = join(root, '.git');
        await rename(gitDir, join(root, '.git-original'));
        await mkdir(gitDir, { recursive: true });
        await writeFile(join(gitDir, 'config'), '# external replacement\n', 'utf8');
      }
      const failure = new Error('注入：首笔提交失败') as Error & Record<string, unknown>;
      failure['reason'] = 'git-failed';
      failure['exitCode'] = 128;
      failure['command'] = ['commit'];
      failure['stderr'] = 'injected commit failure';
      throw failure;
    };
  };
  return {
    ...original,
    gitStatus: async (root: string): Promise<unknown> => {
      if (stageInject.armed) {
        stageInject.armed = false;
        // 外部写入者在本轮第一次提交之前暂存版本 A，然后把工作区改成版本 B。
        await writeFile(join(root, 'user-note.txt'), 'version A\n', 'utf8');
        await realAdd(root, ['user-note.txt']);
        await writeFile(join(root, 'user-note.txt'), 'version B\n', 'utf8');
      }
      return realStatus(root);
    },
    // r93：首提交改走 `gitCreateInitialCommit`（候选目录 → 核对 → 转正 → 对齐），
    // 注入包装挂在它上面；`gitCommit` 一并包装只是保险。
    gitCommit: withInjection(real),
    gitCreateInitialCommit: withInjection(realInitial),
  };
});

interface Envelope {
  readonly schemaVersion: number;
  readonly cli: { readonly name: string; readonly version: string };
  readonly command: string;
  readonly exitCode: number;
  readonly ok: boolean;
  readonly value?: Record<string, unknown>;
  readonly errorKind?: string;
  readonly diagnostics?: readonly unknown[];
  readonly usage?: { readonly arg: string; readonly expected: string; readonly received: string };
  readonly precondition?: { readonly reason: string; readonly path?: string };
  readonly lock?: Record<string, unknown> | null;
  readonly lockReadable?: boolean;
  readonly state?: Record<string, unknown>;
  readonly params?: Record<string, unknown>;
}

/** `--help` / `--version` 是唯一打纯文本的调用（§3.2 第 1 条），所以原样取 stdout。 */
async function invoke(
  argv: readonly string[],
  cwd: string,
  overrides: Partial<KernelDeps> = {},
): Promise<{ code: number; out: string; err: string }> {
  const { deps, out, err } = makeDeps(cwd, overrides);
  const code = await main([...argv], deps);
  return { code, out: out.join(''), err: err.join('') };
}

async function run(
  argv: readonly string[],
  cwd: string,
  overrides: Partial<KernelDeps> = {},
): Promise<{ code: number; envelope: Envelope; out: string; err: string }> {
  const result = await invoke(argv, cwd, overrides);
  return { ...result, envelope: JSON.parse(result.out) as Envelope };
}

const dirs: string[] = [];
afterEach(async () => {
  vi.unstubAllEnvs();
  homeWrite.armed = false;
  homeWrite.foreignFile = false;
  lockRace.armed = false;
  commitInject.mode = 'off';
  stageInject.armed = false;
  for (const dir of dirs.splice(0)) {
    await removeDir(dir);
  }
});

async function fixtureProject(name: string): Promise<string> {
  const dir = await copyMinimalFixture(name);
  dirs.push(dir);
  return dir;
}

describe('§3.2 stdout 与 §3.3 退出码', () => {
  it('--help 打纯文本并退出 0，不产出 JSON', async () => {
    const dir = await freshDir('help');
    dirs.push(dir);
    const result = await invoke(['--help'], dir);
    expect(result.code).toBe(0);
    expect(() => {
      JSON.parse(result.out);
    }).toThrow();
    expect(result.out).toContain('psb');
  });

  it('裸 --version 打版本号并退出 0', async () => {
    const dir = await freshDir('version');
    dirs.push(dir);
    const result = await invoke(['--version'], dir);
    expect(result.code).toBe(0);
    expect(result.out.trim()).toBe('0.0.0-test');
  });

  it('未知命令是 usage 错误：退出码 2，且 exitCode 字段与进程一致', async () => {
    const dir = await freshDir('unknown');
    dirs.push(dir);
    const result = await run(['frobnicate'], dir);
    expect(result.code).toBe(2);
    expect(result.envelope.ok).toBe(false);
    expect(result.envelope.errorKind).toBe('usage');
    expect(result.envelope.exitCode).toBe(2);
    expect(result.envelope.schemaVersion).toBe(1);
    expect(result.envelope.cli.name).toBe('psb');
  });

  it('信封只有一个 JSON 对象（行内无多余输出）', async () => {
    const dir = await fixtureProject('one-json');
    const result = await run(['check', '--root', dir], dir);
    const lines = result.out.trim().split('\n');
    expect(lines).toHaveLength(1);
    expect(result.envelope.exitCode).toBe(result.code);
  });
});

describe('§2.1 未实现的命令', () => {
  // Wave 5 起publish 已实现（skill-commands.md §5.4），此前的 not-implemented 拒绝随之
  // 退役；命令面仍要求「未实现的命令必须显式拒绝」，由未来新增命令延续这一条。
  it('publish 在非项目目录上显式拒绝（2 / precondition / not-a-project），不许静默成功', async () => {
    const dir = await freshDir('publish-empty');
    dirs.push(dir);
    const result = await run(['publish', '--root', dir], dir);
    expect(result.code).toBe(2);
    expect(result.envelope.errorKind).toBe('precondition');
    expect(result.envelope.precondition?.reason).toBe('not-a-project');
  });
});

describe('§5.1 init', () => {
  let family: TestStyleFamily;
  beforeAll(async () => {
    family = await setupApprovedFamily();
  });
  afterAll(async () => {
    await family.cleanup();
  });

  /** 受控 approved 族，测试不依赖仓库里的生产族状态。 */
  const withFamily = (): Partial<KernelDeps> => ({
    productionStyleFamilyRoots: [family.root],
  });

  it('空目录初始化成功：写 v2 project.json、git init、首次提交', async () => {
    const dir = await freshDir('init');
    dirs.push(dir);
    const result = await run(['init', '--root', dir, '--name', '示例站'], dir, withFamily());
    expect(result.code).toBe(0);
    expect(result.envelope.ok).toBe(true);
    expect(existsSync(join(dir, 'project.json'))).toBe(true);
    expect(existsSync(join(dir, '.git'))).toBe(true);
    expect(result.envelope.value?.['noop']).toBe(false);

    const project = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as {
      schemaVersion: number;
      site: {
        name: string;
        locales: string[];
        styleFamily: null;
        preset?: string;
      };
    };
    expect(project.schemaVersion).toBe(2);
    expect(project.site.name).toBe('示例站');
    expect(project.site.styleFamily).toBeNull();
    expect(project.site.preset).toBeUndefined();
    // §5.1：`--source-locale` 缺省 `zh`，`--locales` 缺省 `[sourceLocale]`。
    expect(project.site.locales).toEqual(['zh']);
  });

  it('显式 --source-locale / --locales 原样落进 project.json', async () => {
    const dir = await freshDir('init-locales');
    dirs.push(dir);
    const result = await invoke(
      ['init', '--root', dir, '--source-locale', 'zh-CN', '--locales', 'zh-CN,en'],
      dir,
      withFamily(),
    );
    expect(result.code).toBe(0);
    const project = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as {
      site: { sourceLocale: string; locales: string[] };
    };
    expect(project.site.sourceLocale).toBe('zh-CN');
    expect(project.site.locales).toEqual(['zh-CN', 'en']);
  });

  it('第二次 init 是幂等空跑：ok、noop、created 为空，且字节不变', async () => {
    const dir = await freshDir('init-twice');
    dirs.push(dir);
    const first = await run(['init', '--root', dir, '--name', '示例站'], dir, withFamily());
    expect(first.code).toBe(0);
    const before = readFileSync(join(dir, 'project.json'), 'utf8');

    const second = await run(['init', '--root', dir, '--name', '别的名字'], dir, withFamily());
    expect(second.code).toBe(0);
    expect(second.envelope.value?.['noop']).toBe(true);
    expect(second.envelope.value?.['created']).toEqual([]);
    expect(readFileSync(join(dir, 'project.json'), 'utf8')).toBe(before);
  });

  it('目标目录非空且没有 project.json → 退出码 2，不覆盖', async () => {
    const dir = await freshDir('init-dirty');
    dirs.push(dir);
    await writeFile(join(dir, 'stranger.txt'), 'x', 'utf8');
    const result = await run(['init', '--root', dir], dir, withFamily());
    expect(result.code).toBe(2);
    expect(result.envelope.precondition?.reason).toBe('target-not-empty');
  });

  it('--locales 不含 --source-locale 是 usage 错误', async () => {
    const dir = await freshDir('init-locale');
    dirs.push(dir);
    const result = await run(
      ['init', '--root', dir, '--source-locale', 'zh-CN', '--locales', 'en'],
      dir,
      withFamily(),
    );
    expect(result.code).toBe(2);
    expect(result.envelope.errorKind).toBe('usage');
    expect(result.envelope.usage?.arg).toBe('--locales');
  });

  it('旧格式 v1 拒写：退出 2 precondition invalid-state，文件不变', async () => {
    const dir = await freshDir('init-legacy');
    dirs.push(dir);
    const path = join(dir, 'project.json');
    await writeFile(path, JSON.stringify({ schemaVersion: 1 }), 'utf8');
    const before = readFileSync(path);

    const result = await run(['init', '--root', dir], dir, withFamily());

    expect(result.code).toBe(2);
    expect(result.envelope.errorKind).toBe('precondition');
    expect(result.envelope.precondition?.reason).toBe('invalid-state');
    expect(result.envelope.precondition?.path).toBe('project.json');
    expect(readFileSync(path)).toEqual(before);
  });

  it('未来版本 v3 拒写：退出 6 version，文件不变', async () => {
    const dir = await freshDir('init-v3');
    dirs.push(dir);
    const path = join(dir, 'project.json');
    await writeFile(path, JSON.stringify({ schemaVersion: 3 }), 'utf8');
    const before = readFileSync(path);

    const result = await run(['init', '--root', dir], dir, withFamily());

    expect(result.code).toBe(6);
    expect(result.envelope.errorKind).toBe('version');
    expect(result.envelope.state).toEqual({ found: 3, supported: 2 });
    expect(readFileSync(path)).toEqual(before);
  });

  it('坏 JSON 拒写：退出 2 schema，文件不变', async () => {
    const dir = await freshDir('init-bad-json');
    dirs.push(dir);
    const path = join(dir, 'project.json');
    await writeFile(path, '{"schemaVersion":', 'utf8');
    const before = readFileSync(path);

    const result = await run(['init', '--root', dir], dir, withFamily());

    expect(result.code).toBe(2);
    expect(result.envelope.errorKind).toBe('schema');
    expect(readFileSync(path)).toEqual(before);
  });

  it('只有隔离（quarantined）风格族：可在不存在的目录新建空白站', async () => {
    const quarantined = await setupQuarantinedFamily();
    try {
      const parent = await freshDir('init-quarantined-missing');
      dirs.push(parent);
      const target = join(parent, 'site');

      const result = await run(['init', '--root', target], parent, {
        productionStyleFamilyRoots: [quarantined.root],
      });

      expect(result.code).toBe(0);
      expect(JSON.parse(readFileSync(join(target, 'project.json'), 'utf8'))).toMatchObject({
        site: { styleFamily: null },
      });
      expect(existsSync(join(target, '.git'))).toBe(true);
      expect(existsSync(join(target, '.lock'))).toBe(false);
    } finally {
      await quarantined.cleanup();
    }
  });

  it('只有隔离风格族：显式作品集在写盘前退出 4', async () => {
    const quarantined = await setupQuarantinedFamily();
    try {
      const dir = await freshDir('init-quarantined-empty');
      dirs.push(dir);

      const result = await run(
        ['init', '--root', dir, '--site-template', 'swiss-editorial-portfolio'],
        dir,
        { productionStyleFamilyRoots: [quarantined.root] },
      );

      expect(result.code).toBe(4);
      expect(result.envelope.errorKind).toBe('env');
      expect(result.err).toContain('整站搭配不可用');
      expect(readdirSync(dir)).toEqual([]);
      expect(existsSync(join(dir, '.git'))).toBe(false);
      expect(existsSync(join(dir, '.lock'))).toBe(false);
    } finally {
      await quarantined.cleanup();
    }
  });

  it('approved 与 quarantined 混合：默认空白站不绑定风格族', async () => {
    const quarantined = await setupQuarantinedFamily();
    try {
      const dir = await freshDir('init-mixed-family');
      dirs.push(dir);

      const result = await run(['init', '--root', dir, '--name', '混合族'], dir, {
        productionStyleFamilyRoots: [quarantined.root, family.root],
      });

      expect(result.code).toBe(0);
      expect(JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8'))).toMatchObject({
        site: { styleFamily: null },
      });
    } finally {
      await quarantined.cleanup();
    }
  });

  it('既有 v2 在没有可用风格族时重跑仍是 noop，字节不变', async () => {
    const dir = await freshDir('init-v2-no-family');
    dirs.push(dir);
    const first = await run(['init', '--root', dir, '--name', '示例站'], dir, withFamily());
    expect(first.code).toBe(0);
    const before = readFileSync(join(dir, 'project.json'), 'utf8');

    const second = await run(['init', '--root', dir], dir, { productionStyleFamilyRoots: [] });

    expect(second.code).toBe(0);
    expect(second.envelope.value?.['noop']).toBe(true);
    expect(second.envelope.value?.['created']).toEqual([]);
    expect(readFileSync(join(dir, 'project.json'), 'utf8')).toBe(before);
  });

  it('既有 v2 保留保存的风格族引用与首页', async () => {
    const dir = await freshDir('init-bound-family');
    dirs.push(dir);
    const args = ['init', '--root', dir, '--name', '示例站'];
    expect((await run(args, dir, withFamily())).code).toBe(0);
    const projectPath = join(dir, 'project.json');
    const project = JSON.parse(readFileSync(projectPath, 'utf8')) as {
      site: { styleFamily: { id: string; version: string; digest: string } | null };
    };
    project.site.styleFamily = { id: family.id, version: family.version, digest: family.digest };
    const before = JSON.stringify(project);
    writeFileSync(projectPath, before);
    const pagesPath = join(dir, 'content', 'pages');
    const pagesBefore = readdirSync(pagesPath);

    const second = await run(args, dir, { productionStyleFamilyRoots: [] });

    expect(second.code).toBe(0);
    expect(second.envelope.value).toMatchObject({ noop: true, created: [] });
    expect(readFileSync(projectPath, 'utf8')).toBe(before);
    expect(readdirSync(pagesPath)).toEqual(pagesBefore);
  });

  // —— 默认首页骨架（ADR-0086 / D-241）——

  it('新站自带可编辑首页骨架：kind=home、地址 index、空内容、不入导航', async () => {
    const dir = await freshDir('init-home');
    dirs.push(dir);
    const result = await run(['init', '--root', dir, '--name', '示例站'], dir, withFamily());
    expect(result.code).toBe(0);

    // content/pages/ 恰一张页面文件（不伪造照片、作者介绍、「敬请期待」——只有一张空骨架）。
    const pagesDir = join(dir, 'content', 'pages');
    const entries = readdirSync(pagesDir).filter((name) => name.endsWith('.md'));
    expect(entries).toHaveLength(1);
    const homeId = entries[0]!.replace(/\.md$/, '');

    // frontmatter：固定角色名标题、空 intro、不入导航、空 blocks、neutral chrome。
    const page = readFrontMatter(readFileSync(join(pagesDir, entries[0]!), 'utf8'));
    expect(page).not.toBeNull();
    const home = page as Record<string, unknown>;
    expect(home['id']).toBe(homeId);
    expect(home['kind']).toBe('home');
    expect(home['title']).toBe('首页');
    expect(home['parentId']).toBeNull();
    expect(home['intro']).toEqual({ zh: '' });
    expect(home['inNavigation']).toBe(false);
    expect(home['order']).toBe(0);
    expect(home['withdrawn']).toBe(false);
    expect(home['layout']).toEqual({
      mode: 'blocks',
      blocks: [],
      chrome: { navigation: 'neutral', footer: 'neutral' },
    });

    // project.json：每声明语言持 index 地址、navigation 仍为空。
    const project = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as {
      addresses: Record<string, Record<string, string>>;
      navigation: unknown[];
    };
    expect(project.addresses).toEqual({ zh: { [homeId]: 'index' } });
    expect(project.navigation).toEqual([]);
  });

  it('双语言站：两个语言地址表各持首页 index，同一张页面实体', async () => {
    const dir = await freshDir('init-home-locales');
    dirs.push(dir);
    const result = await invoke(['init', '--root', dir, '--locales', 'zh,en'], dir, withFamily());
    expect(result.code).toBe(0);

    const entries = readdirSync(join(dir, 'content', 'pages')).filter((name) =>
      name.endsWith('.md'),
    );
    expect(entries).toHaveLength(1);
    const homeId = entries[0]!.replace(/\.md$/, '');

    const project = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as {
      addresses: Record<string, Record<string, string>>;
    };
    expect(project.addresses['zh']).toEqual({ [homeId]: 'index' });
    expect(project.addresses['en']).toEqual({ [homeId]: 'index' });

    // 非中文源语言站的角色名：--source-locale 未传时默认 zh → 仍「首页」；这里顺带
    // 锚定另一分支（en 站给 "Home"）。
    const enDir = await freshDir('init-home-en');
    dirs.push(enDir);
    const enResult = await invoke(
      ['init', '--root', enDir, '--source-locale', 'en', '--locales', 'en'],
      enDir,
      withFamily(),
    );
    expect(enResult.code).toBe(0);
    const enPage = readFrontMatter(
      readFileSync(
        join(enDir, 'content', 'pages', readdirSync(join(enDir, 'content', 'pages'))[0]!),
        'utf8',
      ),
    ) as Record<string, unknown> | null;
    expect(enPage?.['title']).toBe('Home');
  });

  it('首页文件进首笔提交：created 列出它，git 首提交包含它', async () => {
    const dir = await freshDir('init-home-commit');
    dirs.push(dir);
    const result = await run(['init', '--root', dir, '--name', '示例站'], dir, withFamily());
    expect(result.code).toBe(0);

    const created = result.envelope.value?.['created'] as readonly string[];
    const homeEntry = created.find((item) => /^content\/pages\/.+\.md$/u.test(item));
    expect(homeEntry).toBeDefined();

    // 仓库只有首笔提交（HEAD）：--name-only 清单里必须含首页文件。
    const log = execFileSync('git', ['-C', dir, 'show', '--name-only', '--format='], {
      encoding: 'utf8',
    });
    expect(log.split(/\r?\n/u)).toContain(homeEntry);
  });

  it('二次 init 幂等：project.json 与首页文件字节都不变，stderr 不误报参数不同', async () => {
    const dir = await freshDir('init-home-twice');
    dirs.push(dir);
    const first = await run(['init', '--root', dir, '--name', '示例站'], dir, withFamily());
    expect(first.code).toBe(0);
    const beforeProject = readFileSync(join(dir, 'project.json'), 'utf8');
    const pagesDir = join(dir, 'content', 'pages');
    const homeFile = join(
      pagesDir,
      readdirSync(pagesDir).filter((name) => name.endsWith('.md'))[0]!,
    );
    const beforeHome = readFileSync(homeFile, 'utf8');

    const second = await run(['init', '--root', dir, '--name', '示例站'], dir, withFamily());
    expect(second.code).toBe(0);
    expect(second.envelope.value?.['noop']).toBe(true);
    expect(second.envelope.value?.['created']).toEqual([]);
    expect(readFileSync(join(dir, 'project.json'), 'utf8')).toBe(beforeProject);
    expect(readFileSync(homeFile, 'utf8')).toBe(beforeHome);
    // D-241 修订：幂等比较只比 init 拥有的投影（schemaVersion/site/settings），
    // 首页 ULID 每次生成必不同——不得再把它误报成「参数不同」。
    expect(second.err).not.toContain('参数不同');
  });

  it('首页写盘中途失败：回滚清空半站，信封 env/io-error', async () => {
    const dir = await freshDir('init-home-rollback');
    dirs.push(dir);
    homeWrite.armed = true;
    try {
      const result = await run(['init', '--root', dir, '--name', '示例站'], dir, withFamily());

      // `writeTextAtomic` 抛的是带 code 的普通错误 → §3.4 的 env / io-error（退出 4）。
      expect(result.code).toBe(4);
      expect(result.envelope.errorKind).toBe('env');
      expect(result.envelope.params?.['reason']).toBe('io-error');

      // 回滚：目标目录本来是空目录 → 清回空（project.json、首页、目录骨架全不留，
      // `written` 列表覆盖首页文件；`.git` / `.lock` 都不存在）。
      expect(readdirSync(dir)).toEqual([]);
      expect(existsSync(join(dir, '.git'))).toBe(false);
      expect(existsSync(join(dir, '.lock'))).toBe(false);
    } finally {
      homeWrite.armed = false;
    }
  });

  it('失败回滚只删自己写下的文件：回滚前出现的外来文件保留（修复 B）', async () => {
    const dir = await freshDir('init-home-rollback-foreign');
    dirs.push(dir);
    homeWrite.armed = true;
    homeWrite.foreignFile = true;
    try {
      const result = await run(['init', '--root', dir, '--name', '示例站'], dir, withFamily());

      expect(result.code).toBe(4);
      // 外来文件与用户目录保留；本轮写下的 project.json / 首页 / `.git` 都被收回。
      expect(readFileSync(join(dir, 'user-note.txt'), 'utf8')).toBe(
        'foreign content written during init\n',
      );
      expect(existsSync(join(dir, 'project.json'))).toBe(false);
      expect(existsSync(join(dir, '.git'))).toBe(false);
      expect(existsSync(join(dir, '.lock'))).toBe(false);
      expect(readdirSync(dir)).toEqual(['user-note.txt']);
    } finally {
      homeWrite.armed = false;
      homeWrite.foreignFile = false;
    }
  });

  it('预检后取锁失败：零回滚，他人文件与锁字节原样（修复 B）', async () => {
    const dir = await freshDir('init-lock-race');
    dirs.push(dir);
    lockRace.armed = true;

    const result = await run(['init', '--root', dir, '--name', '示例站'], dir, withFamily());

    expect(result.code).toBe(3);
    expect(result.envelope.errorKind).toBe('locked');
    // 取锁失败意味着本轮从未写过任何东西：他人文件与 `.lock` 必须一个字节都不变。
    expect(readFileSync(join(dir, 'user-note.txt'), 'utf8')).toBe(
      'foreign content written during init\n',
    );
    const lock = JSON.parse(readFileSync(join(dir, '.lock'), 'utf8')) as Record<string, unknown>;
    expect(lock['pid']).toBe(999_999);
    expect(lock['host']).toBe('other-host');
    expect(existsSync(join(dir, 'project.json'))).toBe(false);
    expect(existsSync(join(dir, '.git'))).toBe(false);
    expect(readdirSync(dir).sort()).toEqual(['.lock', 'user-note.txt']);
  });

  it('git init 失败：回滚收回 .agents 空目录树（修复 B 收尾）', async () => {
    const dir = await freshDir('init-git-fail-rollback');
    dirs.push(dir);
    // 随包 Git 指向不存在的文件：skill 包已写完，失败点在 git init（独占失败清理路径）。
    vi.stubEnv('PSB_GIT_EXECUTABLE', join(dir, 'missing-git', 'git.exe'));

    const result = await run(['init', '--root', dir, '--name', '示例站'], dir, withFamily());

    expect(result.code).toBe(4);
    expect(result.envelope.errorKind).toBe('env');
    expect(result.envelope.params?.['reason']).toBe('git-nonzero');
    // project.json / 首页 / 说明书文件全收回，`.agents` 目录树也不留空壳。
    expect(existsSync(join(dir, '.git'))).toBe(false);
    expect(existsSync(join(dir, '.lock'))).toBe(false);
    expect(readdirSync(dir)).toEqual([]);
  });

  /**
   * r90 红证 A：首笔提交失败时 `.git` 里已有外部写入。
   *
   * 用一个真实的 `pre-commit` 钩子（`core.hooksPath` 指向临时目录）在 git 判定失败
   * 之前写入 `.git/config`、`.git/info/exclude` 与一个未知文件；修复前 `rollback`
   * 会凭 `gitCreated` 把整个 `.git` 递归删掉，这三份外部内容随之消失。
   */
  it('首笔提交失败但 .git 有外部写入：整个 .git 与外部内容逐字节保留（r90）', async () => {
    const dir = await freshDir('init-commit-foreign-git');
    dirs.push(dir);
    const hooksDir = await freshDir('init-commit-foreign-git-hooks');
    dirs.push(hooksDir);
    const configDir = await freshDir('init-commit-foreign-git-config');
    dirs.push(configDir);
    const configPath = join(configDir, 'gitconfig');
    const hookPath = join(hooksDir, 'pre-commit');
    await writeFile(
      hookPath,
      [
        '#!/bin/sh',
        'git config --local audit.writer extern',
        'echo "# external writer" >> .git/info/exclude',
        'echo "external note" > .git/audit-note.txt',
        'echo "user content" > user-note.txt',
        'exit 1',
        '',
      ].join('\n'),
      { encoding: 'utf8', mode: 0o755 },
    );
    await chmod(hookPath, 0o755);
    await writeFile(
      configPath,
      `[core]\n\thooksPath = "${hooksDir.replaceAll('\\', '/')}"\n`,
      'utf8',
    );
    vi.stubEnv('GIT_CONFIG_GLOBAL', configPath);
    vi.stubEnv('GIT_CONFIG_SYSTEM', configPath);
    vi.stubEnv('GIT_CONFIG_NOSYSTEM', '1');

    const result = await run(['init', '--root', dir, '--name', '示例站'], dir, withFamily());

    expect(result.code).toBe(4);
    expect(result.envelope.errorKind).toBe('env');
    expect(result.envelope.params?.['reason']).toBe('git-nonzero');
    // `.git` 中外部配置、未知文件与工作区用户文件都必须原样保留。
    expect(existsSync(join(dir, '.git'))).toBe(true);
    expect(readFileSync(join(dir, '.git', 'info', 'exclude'), 'utf8')).toContain(
      '# external writer',
    );
    expect(readFileSync(join(dir, '.git', 'audit-note.txt'), 'utf8')).toBe('external note\n');
    expect(readFileSync(join(dir, 'user-note.txt'), 'utf8')).toBe('user content\n');
    // r93（D-261）的边界：钩子看到的是一次性的候选目录，它 `git config --local` 写的那一笔
    // 落在候选目录里并随之删除，不进站点。按相对路径写进 `.git/` 的外部内容照样保留。
    expect(readFileSync(join(dir, '.git', 'config'), 'utf8')).not.toContain('audit');
    // 本轮写下的骨架文件仍然按原契约收回；锁正常释放。
    expect(existsSync(join(dir, 'project.json'))).toBe(false);
    expect(existsSync(join(dir, '.lock'))).toBe(false);
    // 报告里必须说明「保留了现场」。
    expect(result.err).toContain('保留');
    const stderrTail = result.envelope.params?.['stderrTail'];
    expect(typeof stderrTail === 'string' ? stderrTail : '').toContain('保留');
  });

  /**
   * r90 红证 A 的对照：同样的提交失败，但没有任何外部写入 → 仍按原契约收回整个
   * `.git`（独占失败不得因为新规则变成「一律保留」）。
   */
  it('首笔提交失败且无外部写入：依旧收回整个 .git（r90 对照）', async () => {
    const dir = await freshDir('init-commit-clean-git');
    dirs.push(dir);
    const hooksDir = await freshDir('init-commit-clean-git-hooks');
    dirs.push(hooksDir);
    const configDir = await freshDir('init-commit-clean-git-config');
    dirs.push(configDir);
    const configPath = join(configDir, 'gitconfig');
    const cleanHookPath = join(hooksDir, 'pre-commit');
    await writeFile(cleanHookPath, '#!/bin/sh\nexit 1\n', { encoding: 'utf8', mode: 0o755 });
    await chmod(cleanHookPath, 0o755);
    await writeFile(
      configPath,
      `[core]\n\thooksPath = "${hooksDir.replaceAll('\\', '/')}"\n`,
      'utf8',
    );
    vi.stubEnv('GIT_CONFIG_GLOBAL', configPath);
    vi.stubEnv('GIT_CONFIG_SYSTEM', configPath);
    vi.stubEnv('GIT_CONFIG_NOSYSTEM', '1');

    const result = await run(['init', '--root', dir, '--name', '示例站'], dir, withFamily());

    expect(result.code).toBe(4);
    expect(result.envelope.errorKind).toBe('env');
    expect(result.envelope.params?.['reason']).toBe('git-nonzero');
    expect(existsSync(join(dir, '.git'))).toBe(false);
    expect(existsSync(join(dir, '.lock'))).toBe(false);
    expect(readdirSync(dir)).toEqual([]);
  });

  /**
   * r90 红证 B：提交已经失败、`rollback` 还没开始清理的窗口里，外部写入者改写
   * `.git`。清理必须看**清理时**的现场，而不是启动 Git 前的「.git 不存在」。
   */
  it('提交失败后、清理前出现外部写入：保留 .git 与迟到的外部内容（r90）', async () => {
    const dir = await freshDir('init-commit-late-write');
    dirs.push(dir);
    commitInject.mode = 'late-write';

    const result = await run(['init', '--root', dir, '--name', '示例站'], dir, withFamily());

    expect(result.code).toBe(4);
    expect(existsSync(join(dir, '.git'))).toBe(true);
    expect(readFileSync(join(dir, '.git', 'info', 'exclude'), 'utf8')).toBe(
      '# external late write\n',
    );
    expect(readFileSync(join(dir, '.git', 'late-note.txt'), 'utf8')).toBe('external late write\n');
    expect(existsSync(join(dir, '.lock'))).toBe(false);
    expect(result.err).toContain('保留');
  });

  /**
   * r90 红证 C：提交失败后的窗口里 `.git` 被整体替换。目录身份已变，回滚不得把
   * 替换后的目录当成「本轮创建」删掉，也不得覆盖旧目录。
   */
  it('提交失败后 .git 被替换：保留替换后的目录与旧目录（r90）', async () => {
    const dir = await freshDir('init-commit-replaced-git');
    dirs.push(dir);
    commitInject.mode = 'replace-dir';

    const result = await run(['init', '--root', dir, '--name', '示例站'], dir, withFamily());

    expect(result.code).toBe(4);
    expect(readFileSync(join(dir, '.git', 'config'), 'utf8')).toBe('# external replacement\n');
    expect(existsSync(join(dir, '.git-original'))).toBe(true);
    expect(existsSync(join(dir, '.lock'))).toBe(false);
    expect(result.err).toContain('保留');
  });

  /**
   * r91 红证：首笔提交失败时，`.git/index` 与 `.git/objects` 里已有**别人**的暂存内容。
   *
   * 旧实现把 `index` / `COMMIT_EDITMSG` / `objects/**` 这些**路径**当作本轮提交产物，
   * 于是整个 `.git` 被删，版本 A 的索引与对象一并消失。修复后必须按内容/OID 证明
   * 归属：证明不了就保留 `.git`，且工作区的版本 B 一个字节都不动。
   */
  it('首笔提交期间外部真实暂存：失败后 A 可从索引与对象库读回，工作区 B 原样（r91）', async () => {
    const dir = await freshDir('init-commit-staged-external');
    dirs.push(dir);
    commitInject.mode = 'staged-external';

    const result = await run(['init', '--root', dir, '--name', '示例站'], dir, withFamily());

    expect(result.code).toBe(4);
    expect(existsSync(join(dir, '.git'))).toBe(true);
    // 真实索引里仍是版本 A；对象库里按 OID 读回也是 A。
    expect(execFileSync('git', ['-C', dir, 'show', ':user-note.txt'], { encoding: 'utf8' })).toBe(
      'version A\n',
    );
    const oid = execFileSync('git', ['-C', dir, 'rev-parse', ':user-note.txt'], {
      encoding: 'utf8',
    }).trim();
    expect(execFileSync('git', ['-C', dir, 'cat-file', 'blob', oid], { encoding: 'utf8' })).toBe(
      'version A\n',
    );
    // 工作区版本 B 逐字节保留。
    expect(readFileSync(join(dir, 'user-note.txt'), 'utf8')).toBe('version B\n');
    expect(result.err).toContain('保留');
  });

  /**
   * r91 红证（首次提交**之前**的外部写入）：`gitStatus` 之后、本轮 `git add` 之前，
   * 外部写入者已经真实暂存了版本 A。`index` 与对象库不是本轮独有，回滚不得整删。
   */
  it('首笔提交前外部已真实暂存：失败后保留外来索引与对象，工作区 B 原样（r91）', async () => {
    const dir = await freshDir('init-commit-pre-staged-external');
    dirs.push(dir);
    const hooksDir = await freshDir('init-commit-pre-staged-hooks');
    dirs.push(hooksDir);
    const configDir = await freshDir('init-commit-pre-staged-config');
    dirs.push(configDir);
    const configPath = join(configDir, 'gitconfig');
    const preStagedHookPath = join(hooksDir, 'pre-commit');
    await writeFile(preStagedHookPath, '#!/bin/sh\nexit 1\n', { encoding: 'utf8', mode: 0o755 });
    await chmod(preStagedHookPath, 0o755);
    await writeFile(
      configPath,
      `[core]\n\thooksPath = "${hooksDir.replaceAll('\\', '/')}"\n`,
      'utf8',
    );
    vi.stubEnv('GIT_CONFIG_GLOBAL', configPath);
    vi.stubEnv('GIT_CONFIG_SYSTEM', configPath);
    vi.stubEnv('GIT_CONFIG_NOSYSTEM', '1');
    stageInject.armed = true;

    const result = await run(['init', '--root', dir, '--name', '示例站'], dir, withFamily());

    expect(result.code).toBe(4);
    expect(existsSync(join(dir, '.git'))).toBe(true);
    expect(execFileSync('git', ['-C', dir, 'show', ':user-note.txt'], { encoding: 'utf8' })).toBe(
      'version A\n',
    );
    expect(readFileSync(join(dir, 'user-note.txt'), 'utf8')).toBe('version B\n');
    expect(result.err).toContain('保留');
  });

  /**
   * r92 红证（主对话 `first-commit-probe.py`）：初始化期间外部进程用真实 Git 暂存
   * 版本 A，再把工作区改成 B。修复前首提交把整个索引写进 HEAD，A 被带进历史。
   *
   * 修复后首提交是 path-limited commit：HEAD 只含本轮建站写下的文件；A 仍留在
   * 用户索引里、对象库可读；工作区 B 逐字节不变；历史恰一笔。
   */
  it('首笔提交只含本次建站文件：外部暂存 A 留在索引，工作区 B 原样（r92）', async () => {
    const dir = await freshDir('init-commit-isolation');
    dirs.push(dir);
    const configDir = await freshDir('init-commit-isolation-config');
    dirs.push(configDir);
    const configPath = join(configDir, 'gitconfig');
    await writeFile(configPath, '', 'utf8');

    vi.stubEnv('GIT_CONFIG_GLOBAL', configPath);
    vi.stubEnv('GIT_CONFIG_SYSTEM', configPath);
    vi.stubEnv('GIT_CONFIG_NOSYSTEM', '1');
    stageInject.armed = true;

    const result = await run(['init', '--root', dir, '--name', '示例站'], dir, withFamily());

    expect(result.code).toBe(0);
    const headFiles = execFileSync('git', ['-C', dir, 'ls-tree', '-r', '--name-only', 'HEAD'], {
      encoding: 'utf8',
    })
      .split('\n')
      .filter((item) => item !== '');
    expect(headFiles).toContain('project.json');
    expect(headFiles).not.toContain('user-note.txt');
    expect(headFiles).not.toContain('.lock');

    // A 仍由用户掌握：真实索引与对象库都能逐字节读回。
    expect(execFileSync('git', ['-C', dir, 'show', ':user-note.txt'], { encoding: 'utf8' })).toBe(
      'version A\n',
    );
    const oid = execFileSync('git', ['-C', dir, 'rev-parse', ':user-note.txt'], {
      encoding: 'utf8',
    }).trim();
    expect(execFileSync('git', ['-C', dir, 'cat-file', '-p', oid], { encoding: 'utf8' })).toBe(
      'version A\n',
    );

    // 工作区 B 逐字节不变；历史恰一笔。
    expect(readFileSync(join(dir, 'user-note.txt'), 'utf8')).toBe('version B\n');
    expect(
      execFileSync('git', ['-C', dir, 'rev-list', '--count', 'HEAD'], { encoding: 'utf8' }).trim(),
    ).toBe('1');
  });

  /**
   * r92 冲突分支：首提交期间有进程改写了本轮要提交的文件。提交后复核发现 HEAD 内容
   * 与本轮记录不一致 → 明确失败，`.git` 与现场保留（不把未知内容当成功建站）。
   */
  it('首提交内容被外部改写：明确失败并保留 .git（r92）', async () => {
    const dir = await freshDir('init-commit-conflict');
    dirs.push(dir);
    const hooksDir = await freshDir('init-commit-conflict-hooks');
    dirs.push(hooksDir);
    const configDir = await freshDir('init-commit-conflict-config');
    dirs.push(configDir);
    const configPath = join(configDir, 'gitconfig');
    const conflictHookPath = join(hooksDir, 'pre-commit');
    await writeFile(
      conflictHookPath,
      '#!/bin/sh\necho "external content" > project.json\nexit 0\n',
      {
        encoding: 'utf8',
        mode: 0o755,
      },
    );
    await chmod(conflictHookPath, 0o755);
    await writeFile(
      configPath,
      `[core]\n\thooksPath = "${hooksDir.replaceAll('\\', '/')}"\n`,
      'utf8',
    );
    vi.stubEnv('GIT_CONFIG_GLOBAL', configPath);
    vi.stubEnv('GIT_CONFIG_SYSTEM', configPath);
    vi.stubEnv('GIT_CONFIG_NOSYSTEM', '1');

    const result = await run(['init', '--root', dir, '--name', '示例站'], dir, withFamily());

    expect(result.code).toBe(4);
    expect(existsSync(join(dir, '.git'))).toBe(true);
    expect(result.err).toContain('保留');
    expect(readFileSync(join(dir, 'project.json'), 'utf8')).toBe('external content\n');
  });

  it('首笔提交用应用身份：用户没有任何 Git 作者配置也能建站（修复 B / 随包 Git）', async () => {
    const dir = await freshDir('init-app-identity');
    dirs.push(dir);
    const configDir = await freshDir('init-app-identity-config');
    dirs.push(configDir);
    const configPath = join(configDir, 'gitconfig');
    await writeFile(configPath, '', 'utf8');

    vi.stubEnv('GIT_CONFIG_GLOBAL', configPath);
    vi.stubEnv('GIT_CONFIG_SYSTEM', configPath);
    vi.stubEnv('GIT_CONFIG_NOSYSTEM', '1');

    const result = await run(['init', '--root', dir, '--name', '示例站'], dir, withFamily());
    expect(result.code).toBe(0);

    const identity = execFileSync('git', ['-C', dir, 'log', '-1', '--format=%an|%ae'], {
      encoding: 'utf8',
      env: { ...process.env, GIT_CONFIG_GLOBAL: configPath, GIT_CONFIG_NOSYSTEM: '1' },
    }).trim();
    expect(identity).toBe('PSB 摄影建站工具|psb@localhost');

    // `-c` 只作用于首笔提交，不写回任何配置。
    const localConfig = readFileSync(join(dir, '.git', 'config'), 'utf8');
    expect(localConfig).not.toContain('PSB 摄影建站工具');
    expect(readFileSync(configPath, 'utf8')).toBe('');
  });
});

describe('§5.2 check 是只读命令', () => {
  it('不取锁、不写 dist、不提交：盘上只多出 tests/.tmp 里的这个项目', async () => {
    const dir = await fixtureProject('check-readonly');
    const before = readFileSync(join(dir, 'project.json'), 'utf8');
    const result = await run(['check', '--root', dir], dir);

    expect([0, 1]).toContain(result.code);
    expect(result.envelope.exitCode).toBe(result.code);
    expect(existsSync(join(dir, '.lock'))).toBe(false);
    expect(existsSync(join(dir, 'dist'))).toBe(false);
    expect(readFileSync(join(dir, 'project.json'), 'utf8')).toBe(before);

    if (result.envelope.ok) {
      expect(result.envelope.value?.['readonly']).toBe(false);
      expect(Array.isArray(result.envelope.value?.['conclusions'])).toBe(true);
    } else {
      expect(result.envelope.errorKind).toBe('diagnostics');
    }
  });

  it('check 上带 --no-commit 是 usage 错误（不是被静默忽略）', async () => {
    const dir = await fixtureProject('check-nocommit');
    const result = await run(['check', '--root', dir, '--no-commit'], dir);
    expect(result.code).toBe(2);
    expect(result.envelope.errorKind).toBe('usage');
  });

  it('--only 写不存在的规则 → usage 错误', async () => {
    const dir = await fixtureProject('check-only');
    const result = await run(['check', '--root', dir, '--only', 'CHK-99'], dir);
    expect(result.code).toBe(2);
    expect(result.envelope.errorKind).toBe('usage');
    expect(result.envelope.usage?.arg).toBe('--only');
  });
});

describe('§4.3 / §5.5 session 锁语义', () => {
  it('status 是只读的：退出 0、不建锁', async () => {
    const dir = await fixtureProject('session-status');
    const result = await run(['session', 'status', '--root', dir], dir);
    expect(result.code).toBe(0);
    expect(result.envelope.value?.['writable']).toBe(true);
    expect(result.envelope.value?.['lock']).toBeNull();
    expect(existsSync(join(dir, '.lock'))).toBe(false);
  });

  it('begin 写 mode=session 的锁并返回 sessionId；第二次 begin 必须失败（3）', async () => {
    const dir = await fixtureProject('session-begin');
    const first = await run(['session', 'begin', '--root', dir, '--task', '示例任务'], dir);
    expect(first.code).toBe(0);
    const sessionId = first.envelope.value?.['sessionId'];
    expect(typeof sessionId).toBe('string');

    const lock = JSON.parse(readFileSync(join(dir, '.lock'), 'utf8')) as {
      mode: string;
      sessionId: string;
      task?: string;
    };
    expect(lock.mode).toBe('session');
    expect(lock.sessionId).toBe(sessionId);
    expect(lock.task).toBe('示例任务');

    const second = await run(['session', 'begin', '--root', dir], dir);
    expect(second.code).toBe(3);
    expect(second.envelope.errorKind).toBe('locked');
    // `task` 只进锁记录，不进 locked 快照（ADR-0003 §3）。
    expect(second.envelope.lock?.['task']).toBeUndefined();
    expect(second.envelope.lock?.['mode']).toBe('session');
  });

  it('end 的 sessionId 不匹配 → 退出 3，锁一个字节都不动', async () => {
    const dir = await fixtureProject('session-end-mismatch');
    const begun = await run(['session', 'begin', '--root', dir], dir);
    const sessionId = begun.envelope.value?.['sessionId'];
    const before = readFileSync(join(dir, '.lock'), 'utf8');

    const wrong = await run(['session', 'end', '--root', dir, '--session', ISOLATED], dir);
    expect(wrong.code).toBe(3);
    expect(readFileSync(join(dir, '.lock'), 'utf8')).toBe(before);

    const right = await run(['session', 'end', '--root', dir, '--session', String(sessionId)], dir);
    expect(right.code).toBe(0);
    expect(right.envelope.value?.['removed']).toBe(true);
    expect(existsSync(join(dir, '.lock'))).toBe(false);

    const again = await run(['session', 'end', '--root', dir, '--session', String(sessionId)], dir);
    expect(again.code).toBe(0);
    expect(again.envelope.value?.['removed']).toBe(false);
  });

  it('`.lock` 读不出来：退出 3、lock 为 null，文件一个字节都不动', async () => {
    const dir = await fixtureProject('session-end-unparsable');
    const broken = '{ this is not a lock record';
    await writeFile(join(dir, '.lock'), broken, 'utf8');

    const ended = await run(['session', 'end', '--root', dir, '--session', ISOLATED], dir);
    // §4.2 第 4 步：不可解析也按「被占用」处理，退出码 3。
    expect(ended.code).toBe(3);
    expect(ended.envelope.errorKind).toBe('locked');
    // 不伪造 pid/host：载荷明说「读不出来」，文件不动。
    expect(ended.envelope.lock).toBeNull();
    expect(ended.envelope.lockReadable).toBe(false);
    expect(readFileSync(join(dir, '.lock'), 'utf8')).toBe(broken);

    const build = await run(['build', '--root', dir], dir);
    expect(build.code).toBe(3);
    expect(build.envelope.lockReadable).toBe(false);
    expect(readFileSync(join(dir, '.lock'), 'utf8')).toBe(broken);
  });

  it('force-unlock 必须带 --ack-i-checked，且把删掉的锁内容交还', async () => {
    const dir = await fixtureProject('session-force');
    await run(['session', 'begin', '--root', dir], dir);

    const missing = await run(['session', 'force-unlock', '--root', dir], dir);
    expect(missing.code).toBe(2);
    expect(missing.envelope.usage?.arg).toBe('--ack-i-checked');

    const done = await run(['session', 'force-unlock', '--root', dir, '--ack-i-checked'], dir);
    expect(done.code).toBe(0);
    expect(done.envelope.value?.['removed']).toBe(true);
    expect(typeof done.envelope.value?.['contents']).toBe('string');
    // §4.3 约定 4：CLI 不留副本，原内容必须回显到 stderr（让 agent 的日志成为证据）。
    expect(done.err).toContain('"mode": "session"');
    expect(existsSync(join(dir, '.lock'))).toBe(false);
  });

  it('session end 缺 --session 是 usage 错误（2），不是 precondition', async () => {
    const dir = await fixtureProject('session-end-missing');
    const result = await run(['session', 'end', '--root', dir], dir);
    expect(result.code).toBe(2);
    expect(result.envelope.errorKind).toBe('usage');
    expect(result.envelope.usage?.arg).toBe('--session');
  });
});

/**
 * r93（ADR-0089 D-261、D-262）：首提交改为「候选目录提交 → 核对 → 转正 → 对齐」。
 *
 * 局部注入范围（诚实清单）：每个用例都从入口走真实的 `main()`，Git 全是真跑；钩子是通过
 * 测试自己的全局配置（`core.hooksPath`）挂上的真实 `pre-commit`。站点目录建在系统临时
 * 目录下（开发仓之外），不读也不改开发者的真实 Git 配置。「外部暂存 A、工作区 B」沿用本
 * 文件已有的 `stageInject`（在本轮第一次 `gitStatus` 时发生，与主对话探针同形）。
 */
describe('§5.1 init 首提交：候选 → 核对 → 转正 → 对齐（r93）', () => {
  let family: TestStyleFamily;
  beforeAll(async () => {
    family = await setupApprovedFamily();
  });
  afterAll(async () => {
    await family.cleanup();
  });
  const withFamily = (): Partial<KernelDeps> => ({
    productionStyleFamilyRoots: [family.root],
  });

  /** 开发仓之外的一次性站点目录（git 不会向上发现开发仓）。 */
  function outsideDir(label: string): string {
    const dir = mkdtempSync(join(tmpdir(), `psb-r93-${label}-`));
    dirs.push(dir);
    return dir;
  }

  /** 挂一个真实的 pre-commit 钩子；全局与系统 Git 配置都指向测试自己的文件。 */
  function usePreCommitHook(hook: string): void {
    const hooksDir = outsideDir('hooks');
    const hookPath = join(hooksDir, 'pre-commit');
    writeFileSync(hookPath, ['#!/bin/sh', ...hook.split('\n'), ''].join('\n'), {
      encoding: 'utf8',
      mode: 0o755,
    });
    chmodSync(hookPath, 0o755);
    const configPath = join(hooksDir, 'gitconfig');
    writeFileSync(
      configPath,
      `[core]\n\thooksPath = "${hooksDir.replaceAll('\\', '/')}"\n`,
      'utf8',
    );
    vi.stubEnv('GIT_CONFIG_GLOBAL', configPath);
    vi.stubEnv('GIT_CONFIG_SYSTEM', configPath);
    vi.stubEnv('GIT_CONFIG_NOSYSTEM', '1');
  }

  function gitIn(dir: string, args: readonly string[]): string {
    return execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' });
  }

  /** 失败信封带出的说明尾部（env 失败才有，且契约上是字符串）。 */
  function stderrTailOf(result: Awaited<ReturnType<typeof run>>): string {
    const tail = result.envelope.params?.['stderrTail'];
    return typeof tail === 'string' ? tail : '';
  }

  const candidateDirs = (dir: string): string[] =>
    readdirSync(join(dir, '.git')).filter((name) => name.startsWith('psb-init-'));

  /** 钩子里「回到真实仓库」：清掉候选目录带来的定位变量（只用 shell 内建，不依赖外部工具）。 */
  const LEAVE_CANDIDATE =
    'unset GIT_DIR GIT_WORK_TREE GIT_OBJECT_DIRECTORY GIT_INDEX_FILE GIT_PREFIX GIT_COMMON_DIR';

  it('钩子把外部文件加进候选索引：转正之前被否决，站点没有首提交，A 与 B 原样（主对话 r92 红证）', async () => {
    const dir = outsideDir('hook-mix');
    usePreCommitHook('git add -- user-note.txt || exit 3\nexit 0');
    stageInject.armed = true;

    const result = await run(['init', '--root', dir, '--name', '示例站'], dir, withFamily());

    expect(result.code).toBe(4);
    expect(result.envelope.errorKind).toBe('env');
    expect(result.envelope.params?.['reason']).toBe('git-nonzero');
    // 站点仍然没有首提交：HEAD 未出生，任何分支都不存在，外部文件从 HEAD 读不回来。
    expect(() => gitIn(dir, ['rev-parse', '--verify', '--quiet', 'HEAD'])).toThrow();
    expect(gitIn(dir, ['for-each-ref', 'refs/heads']).trim()).toBe('');
    expect(() => gitIn(dir, ['show', 'HEAD:user-note.txt'])).toThrow();
    // 用户的真实索引里仍是 A；工作区是 B；两者逐字节保留。
    expect(gitIn(dir, ['show', ':user-note.txt'])).toBe('version A\n');
    expect(readFileSync(join(dir, 'user-note.txt'), 'utf8')).toBe('version B\n');
    // 如实报告是被否决的，并说明保留了现场；候选目录已清理；本轮的锁已释放。
    const tail = stderrTailOf(result);
    expect(tail).toContain('首提交被否决');
    expect(tail).toContain('user-note.txt');
    expect(result.err).toContain('首提交被否决');
    expect(existsSync(join(dir, '.git'))).toBe(true);
    expect(existsSync(join(dir, '.lock'))).toBe(false);
    expect(candidateDirs(dir)).toEqual([]);
  });

  it('钩子改写了本轮文件并重新暂存：候选内容与本轮写入不一致，否决；盘上被改的文件保留（r93）', async () => {
    const dir = outsideDir('hook-rewrite');
    usePreCommitHook(
      'printf "{\\"schemaVersion\\":2}\\n" > project.json\ngit add -- project.json\nexit 0',
    );

    const result = await run(['init', '--root', dir, '--name', '示例站'], dir, withFamily());

    expect(result.code).toBe(4);
    expect(() => gitIn(dir, ['rev-parse', '--verify', '--quiet', 'HEAD'])).toThrow();
    expect(stderrTailOf(result)).toContain('首提交被否决');
    expect(stderrTailOf(result)).toContain('与本轮写入不一致');
    // 盘上的文件已是别人改过的字节：回滚只删哈希仍匹配的，这一份保留。
    expect(readFileSync(join(dir, 'project.json'), 'utf8')).toBe('{"schemaVersion":2}\n');
    expect(existsSync(join(dir, '.git'))).toBe(true);
    expect(existsSync(join(dir, '.lock'))).toBe(false);
    expect(candidateDirs(dir)).toEqual([]);
  });

  it('候选提交期间外部在目标分支上产生了提交：不转正、整体保留，外部历史原样（r93）', async () => {
    const dir = outsideDir('external-history');
    usePreCommitHook(
      // 「只做一次」：这笔外部提交自己也会触发同一个钩子，靠标记文件挡住递归。
      // 作者用环境变量指定：外层命令用 -c 带进来的应用身份会被 Git 传给钩子里的命令。
      `${LEAVE_CANDIDATE}\ntest -e .git/external-done && exit 0\n: > .git/external-done\nGIT_AUTHOR_NAME=outsider GIT_AUTHOR_EMAIL=outsider@example.invalid GIT_COMMITTER_NAME=outsider GIT_COMMITTER_EMAIL=outsider@example.invalid git commit --allow-empty -m "external commit" >/dev/null 2>&1\nexit 0`,
    );

    const result = await run(['init', '--root', dir, '--name', '示例站'], dir, withFamily());

    expect(result.code).toBe(4);
    expect(stderrTailOf(result)).toContain('目标文件夹里出现了外部 Git 历史');
    // HEAD 是外部那笔提交，不是本轮的；历史恰一笔且作者是外部身份。
    expect(gitIn(dir, ['log', '-1', '--format=%an|%s']).trim()).toBe('outsider|external commit');
    expect(gitIn(dir, ['ls-tree', '-r', '--name-only', 'HEAD']).trim()).toBe('');
    // 整体保留：本轮写下的站点文件一个都没删（按「未提交」清理会留下历史对不上文件的残缺站点）。
    expect(existsSync(join(dir, 'project.json'))).toBe(true);
    expect(existsSync(join(dir, '.git'))).toBe(true);
    // keepAll：首提交已写入/索引未对齐，锁与现场一起保留。
    expect(existsSync(join(dir, '.lock'))).toBe(true);
    expect(candidateDirs(dir)).toEqual([]);
  });

  it('初始化期间别人暂存了同一路径的不同内容：首提交只含本轮内容，他的暂存保留并如实提示（r93）', async () => {
    const dir = outsideDir('same-path-staged');
    // 「别人」：不碰工作区，直接往真实索引里放进 project.json 的另一个版本（对象也写进真实对象库）。
    usePreCommitHook(
      [
        LEAVE_CANDIDATE,
        'blob=$(printf \'{\\n  "schemaVersion": 2,\\n  "theirs": true\\n}\\n\' | git hash-object -w --stdin) || exit 3',
        'git update-index --add --cacheinfo "100644,$blob,project.json" || exit 4',
        'exit 0',
      ].join('\n'),
    );

    const result = await run(['init', '--root', dir, '--name', '示例站'], dir, withFamily());

    expect(result.code).toBe(0);
    expect(result.envelope.ok).toBe(true);
    // HEAD 恰一笔，里面的 project.json 就是本轮写下的字节。
    const onDisk = readFileSync(join(dir, 'project.json'), 'utf8');
    expect(gitIn(dir, ['rev-list', '--count', 'HEAD']).trim()).toBe('1');
    expect(gitIn(dir, ['show', 'HEAD:project.json'])).toBe(onDisk);
    // 别人的暂存条目原样保留、可读回；工作区没有被覆盖。
    expect(gitIn(dir, ['show', ':project.json'])).toBe(
      '{\n  "schemaVersion": 2,\n  "theirs": true\n}\n',
    );
    expect(readFileSync(join(dir, 'project.json'), 'utf8')).toBe(onDisk);
    // 如实提示保留了什么。
    expect(result.err).toContain('注意：project.json');
    expect(existsSync(join(dir, '.git', 'index.lock'))).toBe(false);
    expect(candidateDirs(dir)).toEqual([]);
  });

  it('首笔历史已生成但暂存区被别人占着：如实报失败并整体保留，不按「未提交」清理（r93）', async () => {
    const dir = outsideDir('index-busy');
    // 别人的索引锁在候选提交期间出现并一直占着。
    usePreCommitHook(': > .git/index.lock\nexit 0');

    const result = await run(['init', '--root', dir, '--name', '示例站'], dir, withFamily());

    expect(result.code).toBe(4);
    expect(stderrTailOf(result)).toContain('首笔历史已生成，但暂存区未能同步');
    // 首提交确实在 HEAD；站点文件都还在；别人的锁一个字节没动。
    const onDisk = readFileSync(join(dir, 'project.json'), 'utf8');
    expect(gitIn(dir, ['show', 'HEAD:project.json'])).toBe(onDisk);
    expect(readFileSync(join(dir, 'project.json'), 'utf8')).toBe(onDisk);
    expect(existsSync(join(dir, 'content', 'pages'))).toBe(true);
    expect(existsSync(join(dir, '.git', 'index.lock'))).toBe(true);
    expect(readFileSync(join(dir, '.git', 'index.lock'))).toEqual(Buffer.alloc(0));
    // keepAll：首提交已写入/索引未对齐，锁与现场一起保留。
    expect(existsSync(join(dir, '.lock'))).toBe(true);
    expect(candidateDirs(dir)).toEqual([]);
  });
});
