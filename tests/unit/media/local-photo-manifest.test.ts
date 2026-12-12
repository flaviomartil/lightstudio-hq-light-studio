/**
 * W16 S7 P5 示例来源清单与选图校验（ADR-0080 / D-231）。
 *
 * 校验对象是仓内已生成的清单与示例项目（生成动作由 scripts/*.mjs 承担，测试只复核
 * 不变量的成立）：54 张全覆盖、SHA 抽全量复算（对仓内派生文件）、选中 ≥12 且三档长宽比
 * 各 ≥4、未选有状态、绝对路径不落可分发产物、示例内容明确标注生成示例。
 */
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { copyExampleInputs, EXAMPLE_INPUT_COUNT } from './local-photo-fixture.js';

const REPO_ROOT = join(__dirname, '..', '..', '..');
const SOURCE_EXAMPLE_ROOT =
  process.env.PSB_LOCAL_PHOTO_SOURCE ?? join(REPO_ROOT, 'examples', 'local-photo-site');
let EXAMPLE_ROOT = '';
let PROJECT_ROOT = '';
let tempRoot = '';

const nameEndsWith = (path: string, suffix: string): boolean => path.endsWith(suffix);

beforeAll(() => {
  tempRoot = mkdtempSync(join(tmpdir(), 'psb-local-photo-example-'));
  EXAMPLE_ROOT = join(tempRoot, 'local-photo-site');
  PROJECT_ROOT = join(EXAMPLE_ROOT, 'site-project');
  const copied = copyExampleInputs(SOURCE_EXAMPLE_ROOT, EXAMPLE_ROOT);
  expect(copied).toHaveLength(EXAMPLE_INPUT_COUNT);
  const built = spawnSync(
    process.execPath,
    [join(REPO_ROOT, 'scripts', 'build-local-photo-example.mjs'), '--example-root', EXAMPLE_ROOT],
    { cwd: REPO_ROOT, encoding: 'utf8', timeout: 240_000 },
  );
  if (built.status !== 0) {
    throw new Error(
      `示例构建失败（exit ${String(built.status)}）：${built.stderr || built.stdout}`,
    );
  }
  expect(existsSync(join(PROJECT_ROOT, 'dist', 'zh-CN', 'index.html'))).toBe(true);
}, 240_000);

afterAll(() => {
  if (tempRoot !== '') {
    rmSync(tempRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  }
});

describe('W16 S7 P5 示例清单与选图', () => {
  it('54 张源图全量清单存在且字段齐全（缺字段记 unknown）', () => {
    const inventory = JSON.parse(
      readFileSync(join(EXAMPLE_ROOT, 'manifest', 'source-inventory.json'), 'utf8'),
    ) as {
      pngCount: number;
      sidecarCount: number;
      entries: { name: string; pngSha256: string; pngBytes: number; sidecarSha256: string }[];
    };
    expect(inventory.pngCount).toBe(54);
    expect(inventory.sidecarCount).toBe(54);
    expect(inventory.entries).toHaveLength(54);
    const names = new Set(inventory.entries.map((entry) => entry.name));
    expect(names.size).toBe(54);
    for (const entry of inventory.entries) {
      expect(entry.pngSha256).toMatch(/^[0-9a-f]{64}$/u);
      expect(entry.sidecarSha256).toMatch(/^[0-9a-f]{64}$/u);
      expect(entry.pngBytes).toBeGreaterThan(0);
    }
  });

  it('清单与派生参数不嵌入机器绝对路径（E:/ 或 C:/ 与用户名都不出现）', () => {
    const files = [
      join(EXAMPLE_ROOT, 'manifest', 'source-inventory.json'),
      join(EXAMPLE_ROOT, 'manifest', 'selection.json'),
      join(EXAMPLE_ROOT, 'README.md'),
      join(PROJECT_ROOT, 'project.json'),
      join(PROJECT_ROOT, 'content', 'assets.json'),
      join(PROJECT_ROOT, 'content', 'collections.json'),
    ];
    for (const file of files) {
      const text = readFileSync(file, 'utf8');
      expect(text, file).not.toMatch(/[A-Za-z]:[\\\\/]/u);
      expect(text, file).not.toMatch(/fzpfile/u);
      expect(text, file).not.toMatch(/Qwen Image Local/u);
    }
  });

  it('选图 32 张且三档长宽比各 ≥10；未选 22 张有明确状态', () => {
    const selection = JSON.parse(
      readFileSync(join(EXAMPLE_ROOT, 'manifest', 'selection.json'), 'utf8'),
    ) as {
      selected: { name: string; aspect: string; derivedSha256: string }[];
      notSelected: { name: string; status: string }[];
    };
    expect(selection.selected.length).toBe(32);
    const aspects = new Map<string, number>();
    for (const item of selection.selected) {
      aspects.set(item.aspect, (aspects.get(item.aspect) ?? 0) + 1);
    }
    for (const aspect of ['1:1', '2:3', '3:2']) {
      expect(aspects.get(aspect) ?? 0).toBeGreaterThanOrEqual(10);
    }
    expect(selection.notSelected).toHaveLength(22);
    for (const item of selection.notSelected) {
      expect(item.status).toMatch(/^not-selected:/u);
    }
    const selectedNames = new Set(selection.selected.map((item) => item.name));
    expect(selection.notSelected.every((item) => !selectedNames.has(item.name))).toBe(true);
  });

  it('示例项目可构建形状：project/assets/works/pages/collections 与 32 张派生原图都在', () => {
    const project = JSON.parse(readFileSync(join(PROJECT_ROOT, 'project.json'), 'utf8')) as {
      schemaVersion: number;
      site: { preset: string; locales: string[] };
      navigation: unknown[];
      addresses: Record<string, Record<string, string>>;
    };
    expect(project.schemaVersion).toBe(1);
    expect(project.site.preset).toBe('editorial-black');
    expect(project.site.locales).toEqual(['zh-CN', 'en']);
    expect(project.navigation).toHaveLength(3);

    const assets = JSON.parse(
      readFileSync(join(PROJECT_ROOT, 'content', 'assets.json'), 'utf8'),
    ) as {
      id: string;
      sha256: string;
      bytes: number;
      mime: string;
      width: number;
      height: number;
      originalPath: string;
    }[];
    expect(assets).toHaveLength(32);

    // 派生原图逐张复算 SHA 并与 assets.json 对账。
    for (const asset of assets) {
      const file = join(PROJECT_ROOT, asset.originalPath);
      expect(existsSync(file), asset.originalPath).toBe(true);
      const bytes = readFileSync(file);
      expect(createHash('sha256').update(bytes).digest('hex')).toBe(asset.sha256);
      expect(bytes.byteLength).toBe(asset.bytes);
      expect(asset.mime).toBe('image/webp');
    }

    const worksDir = join(PROJECT_ROOT, 'content', 'works');
    const pagesDir = join(PROJECT_ROOT, 'content', 'pages');
    expect(readdirSync(worksDir).filter((name) => name.endsWith('.md'))).toHaveLength(6);
    expect(readdirSync(pagesDir).filter((name) => name.endsWith('.md'))).toHaveLength(4);
    const collections = JSON.parse(
      readFileSync(join(PROJECT_ROOT, 'content', 'collections.json'), 'utf8'),
    ) as { id: string; workIds: string[] }[];
    expect(collections).toHaveLength(2);
  });

  it('构建产物存在且三页面角色可寻址；示例声明「生成示例」', () => {
    const dist = join(PROJECT_ROOT, 'dist', 'zh-CN');
    expect(existsSync(join(dist, 'index.html'))).toBe(true);
    expect(existsSync(join(dist, 'gallery', 'index.html'))).toBe(true);
    expect(existsSync(join(dist, 'studio', 'index.html'))).toBe(true);
    expect(existsSync(join(dist, 'site-manifest.json'))).toBe(true);
    const home = readFileSync(join(dist, 'index.html'), 'utf8');
    expect(home).toContain('生成示例');
    // 页面引用全部是相对资源（不打外网主机）。
    for (const match of home.matchAll(/(?:src|href)="(https?:)?\/\/[^"]+"/gu)) {
      expect.fail(`外链资源：${match[0]}`);
    }
    // 原始 PNG 不进仓：originals 全部是 webp。
    const originals = readdirSync(join(PROJECT_ROOT, 'assets', 'originals'));
    expect(originals.length).toBeGreaterThan(0);
    expect(originals.every((name) => name.endsWith('.webp'))).toBe(true);
  });

  it('示例项目总规模受控（预览级派生，不含原始 PNG 量级）', () => {
    const totalBytes = (dir: string, skip?: string): number => {
      let n = 0;
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (skip !== undefined && entry.name === skip && entry.isDirectory()) continue;
        const path = join(dir, entry.name);
        if (entry.isDirectory()) n += totalBytes(path, skip);
        else n += statSync(path).size;
      }
      return n;
    };
    // dist/.trash 是构建系统对上一版产物的残隔区，重复构建会累积，不计入口径。
    // 原图 + 派生档 + dist < 40MB（原始 54 张 PNG 约 135MB，不允许进仓）。
    // 32 张预览级派生 + public 档 + dist ≈ 57MB（原始 54 张 PNG 约 135MB 仍不入仓）。
    expect(totalBytes(PROJECT_ROOT, '.trash')).toBeLessThan(80 * 1024 * 1024);
    // 树内不允许出现任何 PNG（原始生成图全是 PNG，出现即视为原图入库）。
    const pngs: string[] = [];
    const walk = (dir: string): void => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) walk(path);
        else if (nameEndsWith(path, '.png')) pngs.push(path);
      }
    };
    walk(PROJECT_ROOT);
    expect(pngs).toEqual([]);
  });

  it('缺少一个必要输入时准备阶段明确报出相对路径', () => {
    const missingRoot = mkdtempSync(join(tmpdir(), 'psb-local-photo-missing-'));
    try {
      copyExampleInputs(EXAMPLE_ROOT, missingRoot);
      const missing = 'site-project/content/pages/01P5P00000000000000000177A.md';
      rmSync(join(missingRoot, missing), { force: true });
      expect(() => copyExampleInputs(missingRoot, join(missingRoot, 'out'))).toThrow(
        `示例准备缺少输入：${missing}`,
      );
    } finally {
      rmSync(missingRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
    }
  });
});
