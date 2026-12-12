/**
 * 本地示例站的构建入口（ADR-0080 / D-231）——由 `scripts/build-local-photo-example.mjs`
 * 经 Vite SSR 加载器执行（内核包开发期按 `@psb/source` 条件解析到 TS 源码，D-060；
 * 与 `tests/visual/prepare-site.entry.ts` 同一套机制）。
 *
 * 做两件事：
 * 1. `deriveOriginals`：按导入链同一口径把 `site-project/assets/originals/` 派生进
 *    `assets/public/<sha>/<w>.<ext>`——不派生则页面 srcset 全 404。
 * 2. `buildSite`：直接调 `runBuild`（Studio 服务构建走的就是这个函数），产出
 *    `dist/<locale>/`。时钟与 ULID 注入固定值：两次构建逐 bytes 可比，无时间噪声。
 *
 * 这是「普通示例站使用已有正式模板」的实跑路径（执行令 §5 B4）；quarantined 导出块的
 * 演示只走既有 review-only 链，不在本入口。
 */
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';

import {
  createWorkerPool,
  planVariants,
  readImageMeta,
  renderVariants,
} from '../../packages/media/src/index.js';
import { runBuild, systemDeps } from '../../packages/skill-cli/src/index.js';
import type { KernelDeps } from '../../packages/skill-cli/src/index.js';

/** 固定时钟：构建产物里的 builtAt/buildId 可复现。 */
const FIXED_NOW = new Date('2026-11-17T00:00:00.000Z');

function fixedDeps(repoRoot: string, projectRoot: string): KernelDeps {
  const counter = { value: 0 };
  // Crockford base32（排除 I/L/O/U），26 位固定前缀 + 计数，构建产物逐 bytes 可比。
  const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  const encode = (value: number, length: number): string => {
    let out = '';
    let rest = value;
    for (let i = 0; i < length; i += 1) {
      out = alphabet[rest % alphabet.length] + out;
      rest = Math.floor(rest / alphabet.length);
    }
    return out;
  };
  return systemDeps({
    builtinTemplatesDir: join(repoRoot, 'tests', 'fixtures', 'legacy-test-templates'),
    now: () => FIXED_NOW,
    newId: () => {
      counter.value += 1;
      return `01P5B${encode(counter.value, 19)}${alphabet[counter.value % 32]}${alphabet[(counter.value + 3) % 32]}`;
    },
    cwd: projectRoot,
    stdout: (text: string) => {
      process.stdout.write(text);
    },
    stderr: (text: string) => {
      process.stderr.write(text);
    },
  });
}

/** 派生 `assets/originals/` 全部原图；返回派生的原图张数。 */
export async function deriveOriginals(projectRoot: string): Promise<number> {
  const originalsDir = join(projectRoot, 'assets', 'originals');
  const names = await readdir(originalsDir);
  const pool = createWorkerPool();
  let count = 0;
  for (const name of names) {
    const dot = name.lastIndexOf('.');
    if (dot <= 0) continue;
    const sha = name.slice(0, dot);
    if (!/^[0-9a-f]{64}$/u.test(sha)) continue;
    const absPath = join(originalsDir, name);
    const meta = await readImageMeta(absPath);
    await renderVariants(
      {
        absPath,
        sha256: sha,
        outDir: join(projectRoot, 'assets', 'public', sha),
        naming: 'public',
      },
      planVariants(meta),
      pool,
    );
    count += 1;
  }
  await pool.drain();
  return count;
}

/** 跑一次正式构建（`dist/<locale>/`），返回 buildId 与语言摘要。 */
export async function buildSite(repoRoot: string, projectRoot: string): Promise<string> {
  const outcome = await runBuild(
    { cwd: projectRoot, deps: fixedDeps(repoRoot, projectRoot), json: true },
    {
      global: { root: projectRoot, waitSeconds: 0, noCommit: true, quiet: true },
      build: { locales: [], preview: false, allowPartial: false },
    },
  );
  if (outcome.kind !== 'none') {
    throw new Error(
      `runBuild 失败（errorKind=${String(outcome.failure?.errorKind)}）：${JSON.stringify(
        outcome.failure ?? null,
      )}`,
    );
  }
  const value = outcome.value as {
    readonly buildId?: unknown;
    readonly locales?: readonly string[];
  };
  return `buildId=${String(value.buildId)} locales=${(value.locales ?? []).join(',')}`;
}

/** 供驱动脚本统计 originals（打印用）。 */
export async function countOriginals(projectRoot: string): Promise<number> {
  const names = await readdir(join(projectRoot, 'assets', 'originals'));
  return names.filter((name) => /^[0-9a-f]{64}\.webp$/u.test(name)).length;
}
