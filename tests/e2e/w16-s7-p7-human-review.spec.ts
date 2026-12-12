/**
 * W16 S7 P7 人工视觉审阅记录离线浏览器实跑（执行令里程碑 M3；review-only）。
 *
 * 「断网」定义与 P5/P6 同构：拦截一切非回环请求（abort + 记录），真实浏览器照常跑完页面；
 * 三帧均加载各自样式并填入本地示例图片；模板占位符未替换会直接失败，不用图片替身。
 * 字体请求单列断言为 0。
 *
 * 覆盖：133 项初始 0/133、85/16/32 边界、筛选与搜索、三帧预览与拒收零预览、记录一项、
 * 导出→清空→导入→应用往返、四类坏输入拒绝、备注 XSS、键盘操作、双视口无横向溢出。
 * 本文件不产生任何人工观察结论——它只证明工具行为。
 *
 * 运行：`PSB_TEST_PORT_BASE=4620 pnpm exec playwright test --config tests/configs/playwright.w16-s7-p7-human-review.config.ts`
 */
import { readFileSync } from 'node:fs';

import { expect, test, type Page } from '@playwright/test';

import { TEST_PORTS } from '../ports.js';

const ORIGIN = `http://127.0.0.1:${String(TEST_PORTS.presetPort(4))}`;
const PAGE_URL = `${ORIGIN}/apps/site-runtime/review-assets/w16-s7-p7-human-review/index.html`;

interface Snapshot {
  total: number;
  counts: Record<string, number>;
  dirty: boolean;
  selection: string | null;
  filters: { kind: string; blockStatus: string; status: string; query: string };
}

interface RecordShape {
  format: string;
  schemaVersion: number;
  baseline: {
    inherited: { files: number; aggregate: string };
    crossIndexSha256: string;
    objectsDigest: string;
    objects: { total: number; blocks: number; adapted: number; rejected: number; images: number };
  };
  observations: {
    objectId: string;
    kind: string;
    status: string;
    note: string;
    observedAt: string | null;
  }[];
  counts: Record<string, number>;
}

declare global {
  interface Window {
    PsbP7Page: {
      snapshot: () => Snapshot;
      data: { objects: { id: string; kind: string; blockStatus?: string }[] };
    };
    __xss?: unknown;
  }
}

interface NetworkAudit {
  external: string[];
  loopback: number;
  fontRequests: string[];
}

const isFontPath = (pathname: string): boolean =>
  /\.(?:woff2?|ttf|otf)(?:$|\?)/i.test(decodeURIComponent(pathname));

async function auditNetwork(page: Page): Promise<NetworkAudit> {
  const audit: NetworkAudit = {
    external: [],
    loopback: 0,
    fontRequests: [],
  };
  page.on('request', (request) => {
    try {
      const url = new URL(request.url());
      if (url.hostname === '127.0.0.1' || url.hostname === 'localhost') {
        audit.loopback += 1;
        if (isFontPath(url.pathname)) audit.fontRequests.push(url.pathname);
      } else {
        audit.external.push(request.url());
      }
    } catch {
      audit.external.push(request.url());
    }
  });
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.hostname !== '127.0.0.1' && url.hostname !== 'localhost') {
      await route.abort();
      return;
    }
    await route.continue();
  });
  return audit;
}

async function openPage(page: Page): Promise<NetworkAudit> {
  const audit = await auditNetwork(page);
  await page.goto(PAGE_URL, { waitUntil: 'load' });
  await expect(page.locator('.row')).toHaveCount(117);
  return audit;
}

async function snapshot(page: Page): Promise<Snapshot> {
  return page.evaluate(() => window.PsbP7Page.snapshot());
}

async function search(page: Page, query: string): Promise<void> {
  await page.locator('#advancedfilters').evaluate((node) => {
    (node as HTMLDetailsElement).open = true;
  });
  await page.locator('#search').fill(query);
  await expect(page.locator('#search')).toHaveValue(query);
}

async function openDetail(page: Page, id: string): Promise<void> {
  const rejected = await page.evaluate(
    (blockId) =>
      window.PsbP7Page.data.objects.some(
        (object) => object.id === `block:${blockId}` && object.blockStatus === 'rejected',
      ),
    id,
  );
  if (rejected) {
    await page.locator('#advancedfilters').evaluate((node) => {
      (node as HTMLDetailsElement).open = true;
    });
    await page.locator('#chiprejected').click();
  }
  await search(page, id);
  await expect(page.locator('.row')).toHaveCount(1);
  await page.locator('.row').first().click();
  await expect(page.locator('#detail')).toBeVisible();
}

function assertNoOverflow(page: Page) {
  return page.evaluate(() => {
    const doc = document.documentElement;
    return { scrollWidth: doc.scrollWidth, innerWidth: window.innerWidth };
  });
}

test('初始态：中文说明清楚任务、进度与交回方式，零外网零字体', async ({ page }) => {
  const audit = await openPage(page);
  const state = await snapshot(page);
  expect(state.total).toBe(133);
  expect(state.counts).toEqual({
    'not-reviewed': 133,
    'looks-consistent': 0,
    'issue-found': 0,
    'cannot-determine': 0,
  });
  expect(state.dirty).toBe(false);

  await expect(page.locator('#progress')).toHaveText(
    '已记录 0 / 117 项；另有 16 项保持拒收，不用审阅',
  );
  await expect(page.locator('#listcount')).toHaveText('当前显示 117 项需要审阅');
  await expect(page.locator('.badge.kind-rejected')).toHaveCount(0);
  await expect(page.locator('#advancedfilters')).not.toHaveAttribute('open', '');

  for (const text of [
    '请帮我检查设计和示例图片是否正常显示',
    '不用懂设计，也不用读英文',
    '85 项设计对比 + 32 张示例图片',
    '16 项已决定保持拒收',
    '从第一项开始',
    '看画面',
    '下载记录文件',
    '作为附件发回这段对话',
    '补充说明（可不看）',
    '不是唯一副本',
  ]) {
    await expect(page.locator('body')).toContainText(text);
  }
  await expect(page.locator('.intro-notes')).not.toHaveAttribute('open', '');
  await expect(page.locator('#btnstart')).toBeVisible();
  await expect(page.locator('#btnexport')).toBeVisible();
  await expect(page.locator('#btnsave')).toBeHidden();

  expect(audit.external).toEqual([]);
  expect(audit.fontRequests).toEqual([]);
  const viewport = await assertNoOverflow(page);
  expect(viewport.scrollWidth).toBeLessThanOrEqual(viewport.innerWidth + 1);
});

test('默认清单只含 117 项；可选查看拒收项但不要求审阅', async ({ page }) => {
  await openPage(page);
  await page.locator('#chipkindblock').click();
  await expect(page.locator('.row')).toHaveCount(85);
  await expect(page.locator('.badge.kind-rejected')).toHaveCount(0);
  await page.locator('#chipkindimage').click();
  await expect(page.locator('.row')).toHaveCount(32);
  await expect(page.locator('.badge.kind-image')).toHaveCount(32);
  await page.locator('#chipkindall').click();
  await expect(page.locator('.row')).toHaveCount(117);
  await page.locator('#advancedfilters > summary').click();
  await page.locator('#chiprejected').click();
  await expect(page.locator('.row')).toHaveCount(16);
  await expect(page.locator('.badge.kind-adapted')).toHaveCount(0);
  await expect(page.locator('#listcount')).toContainText('无需审阅');
  await page.locator('#chipkindimage').click();
  await expect(page.locator('.row')).toHaveCount(32);
  await expect(page.locator('.badge.kind-image')).toHaveCount(32);
  await page.locator('#chipkindall').click();
  await expect(page.locator('.row')).toHaveCount(117);
});

test('搜索：编号可查找但列表显示中文名称、空结果提示、Esc 清空', async ({ page }) => {
  await openPage(page);
  await page.locator('#advancedfilters > summary').click();
  await page.locator('#chiprejected').click();
  await search(page, 'fp-new-01');
  await expect(page.locator('.row')).toHaveCount(1);
  await expect(page.locator('.row').first()).toContainText('作品详情页设计（保持拒收，不用审阅）');
  await expect(page.locator('.row').first()).toContainText('无需审阅');
  await search(page, 'not-a-real-id');
  await expect(page.locator('.row')).toHaveCount(0);
  await expect(page.locator('.empty')).toContainText('没有符合当前筛选条件');
  await page.locator('#search').press('Escape');
  await expect(page.locator('.row')).toHaveCount(16);
  await page.locator('#chipkindall').click();
  await expect(page.locator('.row')).toHaveCount(117);
});

test('开始按钮直接打开第一项，并明确无需读英文或评判好坏', async ({ page }) => {
  await openPage(page);
  await page.locator('#btnstart').click();
  await expect(page.locator('#detail')).toBeVisible();
  await expect(page.locator('#detail h2')).toHaveText('作品详情页设计 01');
  await expect(page.locator('#detail')).toContainText('不要评判设计好不好');
  await expect(page.locator('#detail')).toContainText('不用读懂或检查英文内容');
});

test('设计详情：三张预览可达、说明易懂、技术信息默认收起', async ({ page }) => {
  await openPage(page);
  await openDetail(page, 'fp-new-03');
  await expect(page.locator('#detail iframe')).toHaveCount(3);
  for (let index = 0; index < 3; index += 1) {
    await expect(page.locator('#detail iframe').nth(index)).toHaveAttribute(
      'sandbox',
      'allow-same-origin',
    );
  }
  for (const text of ['原始设计', '调整后的设计', '替换字体和图标后', '不要评判设计好不好']) {
    await expect(page.locator('#detail')).toContainText(text);
  }
  await expect(page.locator('#detail .technical')).not.toHaveAttribute('open', '');
  await expect(page.getByText('declared-only')).toBeHidden();
  await expect(page.locator('#detail .technical table')).toBeHidden();
  await expect(page.locator('input[name="p7-status"]')).toHaveCount(4);
  await expect(page.locator('#detail textarea')).toBeVisible();

  const firstFrame = page.frameLocator('#detail iframe').first();
  await expect(firstFrame.locator('body')).toContainText('OPTIC_GRID_02');
  for (let index = 0; index < 3; index += 1) {
    const frame = page.frameLocator('#detail iframe').nth(index);
    await expect(frame.locator('.sample-notice')).toContainText('不是原设计图片');
    await expect(frame.locator('body')).not.toContainText('{{');
    const appearance = await frame.locator('body').evaluate(async (node) => {
      const background = getComputedStyle(node.querySelector('main') ?? node).backgroundColor;
      const styleLinks = [
        ...document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]'),
      ].map((link) => ({ href: link.href, loaded: link.sheet !== null }));
      const urls = [...node.querySelectorAll<HTMLElement>('[style*="background-image"]')]
        .map(
          (element) =>
            getComputedStyle(element).backgroundImage.match(/url\(["']?(.*?)["']?\)/)?.[1],
        )
        .filter((url): url is string => Boolean(url));
      const decoded = await Promise.all(
        urls.map(async (url) => {
          const image = new Image();
          image.src = url;
          try {
            await image.decode();
            return image.naturalWidth > 0;
          } catch {
            return false;
          }
        }),
      );
      return { background, styleLinks, urls, decoded };
    });
    expect(
      appearance.styleLinks.filter((link) => link.href.includes('/style.css') && link.loaded),
      JSON.stringify(appearance.styleLinks),
    ).toHaveLength(1);
    expect(appearance.urls.length).toBeGreaterThan(0);
    expect(appearance.decoded).toEqual(appearance.urls.map(() => true));
    expect(
      appearance.urls.every((url) => url.includes('w16-s7-p6-asset-review/sample-images/')),
    ).toBe(true);
    expect(appearance.background).not.toBe('rgba(0, 0, 0, 0)');
  }

  await page.keyboard.press('Escape');
  await expect(page.locator('#detail')).toBeHidden();
  await openDetail(page, 'fp-new-04');
  for (let index = 0; index < 3; index += 1) {
    const frame = page.frameLocator('#detail iframe').nth(index);
    const loopImages = await frame.locator('body').evaluate(async (node) => {
      const elements = [...node.querySelectorAll<HTMLElement>('[style*="background-image"]')];
      const backgroundUrls = elements
        .map(
          (element) =>
            getComputedStyle(element).backgroundImage.match(/url\(["']?(.*?)["']?\)/)?.[1],
        )
        .filter((url): url is string => Boolean(url));
      const urls = [
        ...backgroundUrls,
        ...[...node.querySelectorAll<HTMLImageElement>('img')].map((image) => image.src),
      ];
      return Promise.all(
        urls.map(async (url) => {
          const image = new Image();
          image.src = url;
          try {
            await image.decode();
            return image.naturalWidth > 0 && url.includes('w16-s7-p6-asset-review/sample-images/');
          } catch {
            return false;
          }
        }),
      );
    });
    expect(loopImages).toHaveLength(5);
    expect(loopImages).toEqual([true, true, true, true, true]);
  }
});

test('拒收详情：零预览、明确不用判断且不能重试', async ({ page }) => {
  await openPage(page);
  await openDetail(page, 'fp-new-01');
  await expect(page.locator('#detail iframe')).toHaveCount(0);
  await expect(page.locator('#detail')).toContainText('保持拒收');
  await expect(page.locator('#detail')).toContainText('这项不用你判断');
  await expect(page.locator('#detail')).toContainText('不需要重试或处理');
  await expect(page.locator('input[name="p7-status"]')).toHaveCount(0);
  await expect(page.locator('#detail .technical')).not.toHaveAttribute('open', '');
});

test('示例图详情：本地副本可解码，来源字段完整', async ({ page }) => {
  await openPage(page);
  await openDetail(page, 'image:01P5D000000000000000000114');
  const image = page.locator('#detail img');
  await expect(image).toBeVisible();
  const width = await image.evaluate((node) => (node as HTMLImageElement).naturalWidth);
  expect(width).toBeGreaterThan(0);
  await expect(page.getByText('Qwen-Image-2.1')).toBeHidden();
  await expect(page.locator('#detail .technical table')).toBeHidden();
});

test('记录一项：选项有白话解释，进度更新并提示下载', async ({ page }) => {
  await openPage(page);
  await openDetail(page, 'fp-new-05');
  await page.locator('input[name="p7-status"][value="looks-consistent"]').check();
  await page.locator('#detail textarea').fill('标题层级看起来一致。');
  await expect(page.locator('#progress')).toHaveText(
    '已记录 1 / 117 项；另有 16 项保持拒收，不用审阅',
  );
  const state = await snapshot(page);
  expect(state.counts['looks-consistent']).toBe(1);
  expect(state.dirty).toBe(true);
  await expect(page.locator('#detail')).toContainText('整体看着正常，没有明显问题');
  await expect(page.locator('#savestate')).toContainText('还没有下载');
});

test('本机草稿：保存后刷新只提示不自动加载，点加载才恢复', async ({ page }) => {
  await openPage(page);
  await openDetail(page, 'fp-new-05');
  await page.locator('input[name="p7-status"][value="issue-found"]').check();
  await page.locator('#detail textarea').fill('卡片间距明显不同。');
  await page.locator('.more-actions summary').click();
  await page.locator('#btnsave').click();
  await expect(page.locator('#statusline')).toContainText('我收不到');

  await page.reload({ waitUntil: 'load' });
  await expect(page.locator('.row')).toHaveCount(117);
  await expect(page.locator('#draftbanner')).toBeVisible();
  expect((await snapshot(page)).counts['not-reviewed']).toBe(133);

  await page.locator('#draftbanner button', { hasText: '加载这份草稿' }).click();
  await expect(page.locator('#progress')).toHaveText(
    '已记录 1 / 117 项；另有 16 项保持拒收，不用审阅',
  );
  await openDetail(page, 'fp-new-05');
  await expect(page.locator('#detail textarea')).toHaveValue('卡片间距明显不同。');
});

test('导出 → 清空 → 导入 → 应用：133 项观察往返一致', async ({ page }) => {
  await openPage(page);
  await openDetail(page, 'fp-new-05');
  await page.locator('input[name="p7-status"][value="cannot-determine"]').check();
  await page.locator('#detail textarea').fill('派生稿的图标看不清，无法判断。');
  await page.keyboard.press('Escape');

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('#btnexport').click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^w16-s7-p7-review-record-\d{8}-\d{4}\.json$/);
  const filePath = await download.path();
  if (filePath === null) throw new Error('下载文件没有落盘路径');
  const exported = JSON.parse(readFileSync(filePath, 'utf8')) as RecordShape;
  expect(exported.observations).toHaveLength(133);
  expect(exported.counts['cannot-determine']).toBe(1);
  expect(exported.baseline.inherited.files).toBe(3159);
  expect(exported.baseline.objects.total).toBe(133);

  page.on('dialog', (dialog) => dialog.accept());
  await page.locator('.more-actions summary').click();
  await page.locator('#btnclear').click();
  await expect(page.locator('#progress')).toHaveText(
    '已记录 0 / 117 项；另有 16 项保持拒收，不用审阅',
  );

  await page.locator('#fileinput').setInputFiles({
    name: 'record.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(exported)),
  });
  await expect(page.locator('#importpanel')).toContainText('记录文件可以读取');
  await expect(page.locator('#importpanel')).toContainText('替换本页当前记录');
  await page.locator('#importpanel button', { hasText: '确认替换当前记录' }).click();
  await expect(page.locator('#progress')).toHaveText(
    '已记录 1 / 117 项；另有 16 项保持拒收，不用审阅',
  );
  await openDetail(page, 'fp-new-05');
  await expect(page.locator('#detail textarea')).toHaveValue('派生稿的图标看不清，无法判断。');
});

test('导入拒绝：坏 JSON / 错指纹 / 缺项 / 重复 ID 都不改动现场', async ({ page }) => {
  await openPage(page);
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('#btnexport').click(),
  ]);
  const filePath = await download.path();
  if (filePath === null) throw new Error('下载文件没有落盘路径');
  const base = JSON.parse(readFileSync(filePath, 'utf8')) as RecordShape;

  const wrongFingerprint = structuredClone(base);
  wrongFingerprint.baseline.inherited.aggregate = 'f'.repeat(64);

  const missing = structuredClone(base);
  missing.observations.pop();
  missing.counts = {
    'not-reviewed': missing.observations.length,
    'looks-consistent': 0,
    'issue-found': 0,
    'cannot-determine': 0,
  };

  const duplicate = structuredClone(base);
  const firstObservation = duplicate.observations[0];
  if (!firstObservation) throw new Error('导出记录缺少观测项');
  duplicate.observations.push(structuredClone(firstObservation));
  duplicate.counts = {
    'not-reviewed': duplicate.observations.length,
    'looks-consistent': 0,
    'issue-found': 0,
    'cannot-determine': 0,
  };

  const cases: { name: string; text: string; code: string }[] = [
    { name: 'broken.json', text: '{ not json', code: 'record.json-invalid' },
    {
      name: 'fingerprint.json',
      text: JSON.stringify(wrongFingerprint),
      code: 'record.baseline-mismatch',
    },
    { name: 'missing.json', text: JSON.stringify(missing), code: 'record.object-missing' },
    { name: 'duplicate.json', text: JSON.stringify(duplicate), code: 'record.object-duplicate' },
  ];

  for (const item of cases) {
    await page.locator('#fileinput').setInputFiles({
      name: item.name,
      mimeType: 'application/json',
      buffer: Buffer.from(item.text),
    });
    await expect(page.locator('#importpanel')).toContainText('导入被拒绝');
    await expect(page.locator('#importpanel')).toContainText(item.code);
    await expect(page.locator('#progress')).toHaveText(
      '已记录 0 / 117 项；另有 16 项保持拒收，不用审阅',
    );
    expect((await snapshot(page)).counts['not-reviewed']).toBe(133);
  }
});

test('备注 XSS：脚本与图片标签只作为文本显示，不执行', async ({ page }) => {
  await openPage(page);
  await openDetail(page, 'fp-new-07');
  const payload = '<img src=x onerror=window.__xss=1> & <script>window.__xss=2</script>';
  await page.locator('input[name="p7-status"][value="issue-found"]').check();
  await page.locator('#detail textarea').fill(payload);
  await page.keyboard.press('Escape');
  await expect(page.locator('.cell-note img')).toHaveCount(0);
  await expect(page.locator('.row').first()).toContainText('<img src=x onerror=');
  expect(await page.evaluate(() => window.__xss)).toBeUndefined();
});

test('键盘：/ 聚焦搜索、Enter 打开详情、Esc 关闭、空格选中状态', async ({ page }) => {
  await openPage(page);
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('/');
  await expect(page.locator('#search')).toBeFocused();
  await page.keyboard.type('fp-new-09');
  await expect(page.locator('.row')).toHaveCount(1);
  await page.locator('.row').first().focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#detail')).toBeVisible();
  await page.locator('input[name="p7-status"][value="looks-consistent"]').focus();
  await page.keyboard.press(' ');
  await expect(page.locator('input[name="p7-status"][value="looks-consistent"]')).toBeChecked();
  expect((await snapshot(page)).counts['looks-consistent']).toBe(1);
  await page.keyboard.press('Escape');
  await expect(page.locator('#detail')).toBeHidden();
});

test('窄屏 390×844：无页面级横向溢出，筛选与详情可用', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openPage(page);
  const viewport = await assertNoOverflow(page);
  expect(viewport.scrollWidth).toBeLessThanOrEqual(viewport.innerWidth + 1);
  await expect(page.locator('#chipkindimage')).toBeVisible();
  await openDetail(page, 'fp-new-01');
  const box = await page.locator('#detail').boundingBox();
  expect(box?.width ?? 0).toBeLessThanOrEqual(390);
  await expect(page.locator('#detail')).toContainText('保持拒收');
  const narrow = await assertNoOverflow(page);
  expect(narrow.scrollWidth).toBeLessThanOrEqual(narrow.innerWidth + 1);
});
