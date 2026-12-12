/**
 * W16 S7 P6 全量资产审阅离线浏览器实跑检查（执行令里程碑 M3；review-only）。
 *
 * 「断网」的定义：拦截一切非回环地址的请求（abort 并记录），真实浏览器照常跑完页面。
 * 与 P5 同构的三类分层：源码里的文字 URL（不发起请求）、运行时资源 URL（必须本地/相对）、
 * 实际网络请求（断言只有回环，外网 0、字体请求 0）。绑定占位（`{{…}}`）请求以 1px 透明
 * GIF 应答并单列计数——占位不是资源缺失，也绝不静默当作真实资产 404。
 *
 * 覆盖：审阅页首页/过滤/搜索/详情/拒收态、85 个适配稿与 85 个派生稿入口全量可达、
 * 32 张示例图解码、双语示例站可达；双视口 1366×900 / 390×844；console/pageerror 关键
 * 错误、缺失资源与横向溢出逐项记录。机器测量结果与人工验收分开——本文件不闭合
 * 人工源稿视觉（0/101）。
 *
 * 运行：`pnpm exec playwright test --config tests/configs/playwright.w16-s7-p6-asset-review.config.ts`
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { expect, test, type Page } from '@playwright/test';

import { TEST_PORTS } from '../ports.js';

const ORIGIN = `http://127.0.0.1:${String(TEST_PORTS.presetPort(2))}`;
const REVIEW_PAGE = `${ORIGIN}/apps/site-runtime/review-assets/w16-s7-p6-asset-review/index.html`;
const ZH_SITE = `${ORIGIN}/examples/local-photo-site/site-project/dist/zh-CN`;
const EN_SITE = `${ORIGIN}/examples/local-photo-site/site-project/dist/en`;

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** 已提交的交叉索引（真实清单来源；不用夹具，不用 mock）。 */
const INDEX = JSON.parse(
  readFileSync(
    join(
      REPO_ROOT,
      'apps',
      'site-runtime',
      'review-assets',
      'w16-s7-p6-asset-review',
      'cross-index.json',
    ),
    'utf8',
  ),
) as {
  blocks: {
    blockId: string;
    status: string;
    shas: Record<string, string>;
    derivation?: { icons?: { elementCount?: number } };
  }[];
  totals: Record<string, number>;
};
const ADAPTED_IDS = INDEX.blocks
  .filter((block) => block.status === 'adapted')
  .map((b) => b.blockId);
const REJECTED_IDS = INDEX.blocks
  .filter((block) => block.status === 'rejected')
  .map((b) => b.blockId);

interface NetworkAudit {
  external: string[];
  loopback: number;
  placeholderRequests: string[];
  fontRequests: string[];
}

/**
 * 内容绑定占位（`{{item.N.image}}`）在未注入内容的审阅帧里会在解析期按占位名发请求；
 * 网络层以 1px 透明 GIF 应答并计数（P5 同款口径）。字体请求（woff/ttf/otf）单独记账，
 * 断言为 0——本阶段不加载任何字体。
 */
const PLACEHOLDER_GIF = Buffer.from(
  'R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==',
  'base64',
);
const isBindingPlaceholderPath = (pathname: string): boolean =>
  decodeURIComponent(pathname).includes('{{');
const isFontPath = (pathname: string): boolean =>
  /\.(?:woff2?|ttf|otf)(?:$|\?)/i.test(decodeURIComponent(pathname));

async function auditNetwork(page: Page): Promise<NetworkAudit> {
  const audit: NetworkAudit = {
    external: [],
    loopback: 0,
    placeholderRequests: [],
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
    if (isBindingPlaceholderPath(url.pathname)) {
      audit.placeholderRequests.push(decodeURIComponent(url.pathname));
      await route.fulfill({ status: 200, contentType: 'image/gif', body: PLACEHOLDER_GIF });
      return;
    }
    await route.continue();
  });
  return audit;
}

/**
 * 沙箱帧的「Blocked script execution …」消息单列不当作错误：审阅页的详情帧全部
 * sandbox（无 allow-scripts），Playwright 的定位器辅助脚本注入被沙箱拒绝时会留下这条
 * 浏览器消息——它恰恰证明「沙箱禁脚本」在生效（人工打开页面不会出现，因为没有脚本
 * 可执行）。此消息只允许指向本地回环的审阅帧 URL；其余 console error 一律为失败。
 */
const SANDBOX_BLOCKED_PREFIX = 'Blocked script execution in ';

function captureErrors(page: Page): {
  consoleErrors: string[];
  pageErrors: string[];
  sandboxBlocked: string[];
} {
  const errors = {
    consoleErrors: [] as string[],
    pageErrors: [] as string[],
    sandboxBlocked: [] as string[],
  };
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    const text = message.text();
    if (text.startsWith(SANDBOX_BLOCKED_PREFIX)) {
      errors.sandboxBlocked.push(text);
      return;
    }
    errors.consoleErrors.push(text);
  });
  page.on('pageerror', (error) => errors.pageErrors.push(String(error)));
  return errors;
}

function expectSandboxBlockedAllLocal(errors: { sandboxBlocked: string[] }, label: string): void {
  for (const message of errors.sandboxBlocked) {
    const url = message.slice(SANDBOX_BLOCKED_PREFIX.length).split("'")[1] ?? '';
    const hostname = URL.parse(url)?.hostname ?? '';
    expect(
      hostname === '127.0.0.1' || hostname === 'localhost',
      `${label} 沙箱拦截只应指向本地帧：${message}`,
    ).toBe(true);
  }
}

async function expectNoHorizontalOverflow(page: Page, label: string): Promise<void> {
  const overflow = await page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const offenders: string[] = [];
    for (const element of document.querySelectorAll<HTMLElement>('body *')) {
      const box = element.getBoundingClientRect();
      if (
        box.width > 0 &&
        box.right > width + 1 &&
        getComputedStyle(element).position !== 'fixed'
      ) {
        // 显式横向滚动容器（data-hscroll）内部允许超出视口——那是容器内滚动，不是页面溢出。
        if (element.closest('[data-hscroll]')) continue;
        offenders.push(`${element.tagName}.${String(element.className).slice(0, 60)}`);
      }
    }
    return {
      scrollOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      offenders: offenders.slice(0, 5),
    };
  });
  expect(overflow.scrollOverflow, `${label} 横向溢出像素`).toBeLessThanOrEqual(0);
  expect(overflow.offenders, `${label} 越界元素`).toEqual([]);
}

async function expectImagesDecoded(page: Page, label: string): Promise<number> {
  await page.evaluate(async () => {
    const step = Math.max(window.innerHeight, 300);
    for (let y = 0; y <= document.body.scrollHeight; y += step) {
      window.scrollTo(0, y);
      await new Promise((resolve) => setTimeout(resolve, 60));
    }
    window.scrollTo(0, 0);
  });
  const images = await page.evaluate(async () => {
    const list = [...document.querySelectorAll('img')];
    await Promise.all(
      list.map((image) =>
        image.complete
          ? Promise.resolve()
          : new Promise<void>((resolve) => {
              image.addEventListener('load', () => resolve(), { once: true });
              image.addEventListener('error', () => resolve(), { once: true });
            }),
      ),
    );
    const results = await Promise.all(
      list.map(async (image) => {
        try {
          await image.decode();
          return { src: image.currentSrc, ok: image.naturalWidth > 0 };
        } catch {
          return { src: image.currentSrc, ok: false };
        }
      }),
    );
    return {
      total: list.length,
      broken: results.filter((item) => !item.ok).map((item) => item.src),
    };
  });
  expect(images.broken, `${label} 解码失败图`).toEqual([]);
  return images.total;
}

test.describe('W16 S7 P6 审阅页离线实跑', () => {
  test('首页（1366×900）：101 行全渲染、声明与统计齐备、断网零外网、零字体请求、无溢出', async ({
    page,
  }) => {
    const audit = await auditNetwork(page);
    const errors = captureErrors(page);
    await page.goto(REVIEW_PAGE, { waitUntil: 'networkidle' });
    await expect(page.locator('.banner')).toContainText('REVIEW ONLY');
    await expect(page.locator('.notice').first()).toContainText('用户声明');
    await expect(page.locator('.notice').first()).toContainText('license = unknown');
    const rows = await page.locator('.row').count();
    expect(rows, '列表行数').toBe(101);
    await expect(page.locator('#count')).toHaveText('显示 101 / 101 项');
    await expectNoHorizontalOverflow(page, '审阅页首页 1366');
    expect(errors.consoleErrors, 'console error').toEqual([]);
    expect(errors.pageErrors, 'pageerror').toEqual([]);
    expectSandboxBlockedAllLocal(errors, '首页');
    expect(audit.external, '外网请求').toEqual([]);
    expect(audit.fontRequests, '字体请求').toEqual([]);
    await test.info().attach('network-audit.json', {
      body: JSON.stringify(
        { rows, sandboxBlocked: errors.sandboxBlocked.length, ...audit },
        null,
        2,
      ),
      contentType: 'application/json',
    });
  });

  test('窄屏（390×844）：过滤与搜索可用、无横向溢出', async ({ page }) => {
    const audit = await auditNetwork(page);
    const errors = captureErrors(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(REVIEW_PAGE, { waitUntil: 'networkidle' });
    await expectNoHorizontalOverflow(page, '审阅页首页 390');
    await page.locator('input[name="filter"][value="rejected"]').check();
    expect(await page.locator('.row').count()).toBe(16);
    await expectNoHorizontalOverflow(page, '拒收过滤 390');
    await page.locator('#search').fill('fp-new-01');
    expect(await page.locator('.row').count()).toBe(1);
    await page.locator('#search').press('Escape');
    expect(await page.locator('.row').count()).toBe(16);
    expect(errors.consoleErrors, 'console error').toEqual([]);
    expect(errors.pageErrors, 'pageerror').toEqual([]);
    expectSandboxBlockedAllLocal(errors, '窄屏');
    expect(audit.external, '外网请求').toEqual([]);
  });

  test('过滤：已适配 85 行、已拒收 16 行，行徽标与状态一致', async ({ page }) => {
    await auditNetwork(page);
    await page.goto(REVIEW_PAGE, { waitUntil: 'networkidle' });
    await page.locator('input[name="filter"][value="adapted"]').check();
    const adaptedRows = page.locator('.row');
    expect(await adaptedRows.count()).toBe(85);
    for (let i = 0; i < (await adaptedRows.count()); i += 1) {
      expect(await adaptedRows.nth(i).getAttribute('data-status')).toBe('adapted');
    }
    await page.locator('input[name="filter"][value="rejected"]').check();
    const rejectedRows = page.locator('.row');
    expect(await rejectedRows.count()).toBe(16);
    for (const id of REJECTED_IDS.slice(0, 3)) {
      expect(await page.locator(`.row[data-block-id="${id}"]`).count(), id).toBe(1);
    }
  });

  test('搜索：命中唯一 ID、空结果有反馈、Esc 清空恢复', async ({ page }) => {
    await auditNetwork(page);
    await page.goto(REVIEW_PAGE, { waitUntil: 'networkidle' });
    await page.locator('#search').fill('fp-new-03');
    expect(await page.locator('.row').count()).toBe(1);
    await page.locator('#search').fill('hl-new-51');
    expect(await page.locator('.row').count()).toBe(1);
    await page.locator('#search').fill('no-such-block-zzz');
    expect(await page.locator('.row').count()).toBe(0);
    await expect(page.locator('#count')).toHaveText('显示 0 / 101 项');
    await page.locator('#search').press('Escape');
    expect(await page.locator('.row').count()).toBe(101);
  });

  test(`适配详情（fp-new-03）：原稿/适配稿/派生稿三帧并列、指纹与边界文案齐备、Esc 关闭`, async ({
    page,
  }) => {
    const audit = await auditNetwork(page);
    const errors = captureErrors(page);
    await page.goto(REVIEW_PAGE, { waitUntil: 'networkidle' });
    await page.locator('.row[data-block-id="fp-new-03"]').click();
    const detail = page.locator('#detail');
    await expect(detail).toBeVisible();
    expect(await detail.locator('iframe').count()).toBe(3);
    for (let i = 0; i < 3; i += 1) {
      await expect(page.frameLocator('#detail iframe').nth(i).locator('body')).toContainText(/./);
    }
    const entry = INDEX.blocks.find((block) => block.blockId === 'fp-new-03')!;
    const text = await detail.textContent();
    for (const sha of [entry.shas.archiveHtml, entry.shas.adaptedCss, entry.shas.derivedCss]) {
      expect(text).toContain(sha);
    }
    expect(text).toContain('declared-only');
    expect(text).toContain('unknown');
    expect(text).toContain('不注入内容、不伪造预览');
    await page.keyboard.press('Escape');
    await expect(detail).toBeHidden();
    expect(errors.consoleErrors, 'console error').toEqual([]);
    expect(errors.pageErrors, 'pageerror').toEqual([]);
    // 沙箱禁脚本的工具痕迹如实记账（全部指向本地帧 = 沙箱在生效）
    expect(errors.sandboxBlocked.length, '沙箱拦截到的注入尝试次数').toBeGreaterThan(0);
    expectSandboxBlockedAllLocal(errors, '适配详情');
    await test.info().attach('sandbox-audit.json', {
      body: JSON.stringify({ sandboxBlocked: errors.sandboxBlocked }, null, 2),
      contentType: 'application/json',
    });
    expect(audit.external, '外网请求').toEqual([]);
    expect(audit.fontRequests, '字体请求').toEqual([]);
  });

  test('拒收详情（fp-new-01）：只有原因与证据，零 iframe，零伪造预览', async ({ page }) => {
    await auditNetwork(page);
    const errors = captureErrors(page);
    await page.goto(REVIEW_PAGE, { waitUntil: 'networkidle' });
    await page.locator('input[name="filter"][value="rejected"]').check();
    await page.locator('.row[data-block-id="fp-new-01"]').click();
    const detail = page.locator('#detail');
    await expect(detail).toBeVisible();
    expect(await detail.locator('iframe').count()).toBe(0);
    const text = await detail.textContent();
    expect(text).toContain('html-reference');
    expect(text).toContain('不提供任何伪造的适配或派生预览');
    expect(text).toContain('rejection.json');
    expect(text).toContain('保持拒收');
    expect(text).toContain('站长裁定');
    await page.keyboard.press('Escape');
    expect(errors.consoleErrors, 'console error').toEqual([]);
    expect(errors.pageErrors, 'pageerror').toEqual([]);
  });

  test('32 张示例图全部解码；示例站相对链接指向双语 dist', async ({ page }) => {
    const audit = await auditNetwork(page);
    const errors = captureErrors(page);
    await page.goto(REVIEW_PAGE, { waitUntil: 'networkidle' });
    const decoded = await expectImagesDecoded(page, '示例图');
    expect(decoded, '页内图片总数（32 缩略图）').toBe(32);
    const zhHref = await page.locator('a', { hasText: 'zh-CN 示例站' }).getAttribute('href');
    const enHref = await page.locator('a', { hasText: 'en 示例站' }).getAttribute('href');
    expect(zhHref).toBe('../../../../examples/local-photo-site/site-project/dist/zh-CN/index.html');
    expect(enHref).toBe('../../../../examples/local-photo-site/site-project/dist/en/index.html');
    expect(errors.consoleErrors, 'console error').toEqual([]);
    expect(errors.pageErrors, 'pageerror').toEqual([]);
    expect(audit.external, '外网请求').toEqual([]);
    expect(audit.fontRequests, '字体请求').toEqual([]);
    await test.info().attach('network-audit.json', {
      body: JSON.stringify({ decodedImages: decoded, ...audit }, null, 2),
      contentType: 'application/json',
    });
  });

  test(`85 个适配稿入口全量可达（断网、逐个 HTTP 200、无 pageerror）`, async ({ page }) => {
    const audit = await auditNetwork(page);
    const errors = captureErrors(page);
    const bad: string[] = [];
    for (const id of ADAPTED_IDS) {
      const response = await page.goto(
        `${ORIGIN}/apps/site-runtime/block-adapted/${id}/index.html`,
        {
          waitUntil: 'load',
        },
      );
      if (response?.status() !== 200) bad.push(`${id}:${String(response?.status())}`);
    }
    expect(bad, '非 200 的适配稿入口').toEqual([]);
    expect(errors.pageErrors, 'pageerror').toEqual([]);
    expect(audit.external, '外网请求').toEqual([]);
    expect(audit.fontRequests, '字体请求').toEqual([]);
    await test.info().attach('network-audit.json', {
      body: JSON.stringify({ visited: ADAPTED_IDS.length, ...audit }, null, 2),
      contentType: 'application/json',
    });
  });

  test('85 个派生稿入口（REVIEW 横幅预览页）全量可达且图标为本地 SVG', async ({ page }) => {
    const audit = await auditNetwork(page);
    const errors = captureErrors(page);
    const bad: string[] = [];
    for (const id of ADAPTED_IDS) {
      const response = await page.goto(
        `${ORIGIN}/apps/site-runtime/review-assets/system-fonts/preview/${id}.html`,
        { waitUntil: 'load' },
      );
      if (response?.status() !== 200) bad.push(`${id}:${String(response?.status())}`);
      const banner = await page.locator('.p5-review-banner').count();
      if (banner !== 1) bad.push(`${id}:banner=${String(banner)}`);
    }
    expect(bad, '异常的派生稿入口').toEqual([]);
    // 抽查三个代表块的本地 SVG 图标数 = 派生清单登记值（P5 派生行为保持原样）
    for (const id of ['fp-new-03', 'wf-old-03', 'hl-new-51']) {
      const expectedIcons = INDEX.blocks.find((block) => block.blockId === id)?.derivation?.icons
        ?.elementCount;
      await page.goto(`${ORIGIN}/apps/site-runtime/review-assets/system-fonts/preview/${id}.html`, {
        waitUntil: 'load',
      });
      expect(await page.locator('svg[data-psb-icon]').count(), `${id} 本地 SVG 图标数`).toBe(
        expectedIcons,
      );
    }
    expect(errors.pageErrors, 'pageerror').toEqual([]);
    expect(audit.external, '外网请求').toEqual([]);
    expect(audit.fontRequests, '字体请求').toEqual([]);
  });

  test('双语示例站可达：中文与英文入口均 200、图片解码、零外网', async ({ page }) => {
    const audit = await auditNetwork(page);
    const errors = captureErrors(page);
    await page.goto(`${ZH_SITE}/index.html`, { waitUntil: 'networkidle' });
    await expect(page.getByText('生成示例').first()).toBeVisible();
    await expectImagesDecoded(page, '示例站 zh-CN');
    await expectNoHorizontalOverflow(page, '示例站 zh-CN 1366');
    await page.goto(`${EN_SITE}/index.html`, { waitUntil: 'networkidle' });
    await expect(page.getByText('demo only').first()).toBeVisible();
    await expectImagesDecoded(page, '示例站 en');
    expect(errors.consoleErrors, 'console error').toEqual([]);
    expect(errors.pageErrors, 'pageerror').toEqual([]);
    expect(audit.external, '外网请求').toEqual([]);
    expect(audit.fontRequests, '字体请求').toEqual([]);
    await test.info().attach('network-audit.json', {
      body: JSON.stringify({ ...audit }, null, 2),
      contentType: 'application/json',
    });
  });
});
