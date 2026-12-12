/**
 * W16 S7 P5 离线浏览器实跑检查（ADR-0080 / D-230、D-231；执行令 §6 C1）。
 *
 * 「断网」的定义：拦截一切非回环地址的请求（abort 并记录），真实浏览器照常跑完页面。
 * 区分三类 URL——源码里的文字 URL（不发起请求，不算）、运行时资源 URL（必须本地/相对）、
 * 实际网络请求（本用例断言只有回环）。三类清单都写进结果输出供证据留存。
 *
 * 覆盖：示例站首页/展列/详情/英文态（图片全解码、无横向溢出、导航可用、无关键
 * console/pageerror）；派生块预览页（图标是本地 SVG、无裸英文 token、无横向溢出）。
 *
 * 运行：`pnpm exec playwright test --config tests/configs/playwright.local-photo.config.ts`
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { expect, test, type Page } from '@playwright/test';

import { TEST_PORTS } from '../ports.js';

const SITE_ORIGIN = `http://127.0.0.1:${String(TEST_PORTS.presetPort(0))}`;
const REVIEW_ORIGIN = `http://127.0.0.1:${String(TEST_PORTS.presetPort(1))}`;
const ZH = `${SITE_ORIGIN}/zh-CN`;
const EN = `${SITE_ORIGIN}/en`;

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** 六个代表块的图标 token 期望数（来自派生 manifest，断言用）。 */
const REVIEW_MANIFEST = JSON.parse(
  readFileSync(
    join(REPO_ROOT, 'apps', 'site-runtime', 'review-assets', 'system-fonts', 'manifest.json'),
    'utf8',
  ),
) as {
  blocks: {
    blockId: string;
    icons: { elementCount: number; tokens: Record<string, number> };
  }[];
};

interface NetworkAudit {
  external: string[];
  loopback: number;
  placeholderRequests: string[];
}

/**
 * 内容绑定占位（`{{item.N.image}}`）在 review 预览里未注入内容，浏览器解析期就会按占位名
 * 发请求。这里在网络层以 1px 透明 GIF 应答并计数——占位不是资源缺失，也绝不静默当作真实
 * 资产 404；计数写入 network-audit 附件。
 */
const PLACEHOLDER_GIF = Buffer.from(
  'R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==',
  'base64',
);
const isBindingPlaceholderPath = (pathname: string): boolean =>
  decodeURIComponent(pathname).includes('{{');

/** 拦截一切非回环请求并统计；返回审计钩子安装函数。 */
async function auditNetwork(page: Page): Promise<NetworkAudit> {
  const audit: NetworkAudit = { external: [], loopback: 0, placeholderRequests: [] };
  page.on('request', (request) => {
    try {
      const url = new URL(request.url());
      if (url.hostname === '127.0.0.1' || url.hostname === 'localhost') {
        audit.loopback += 1;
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
      await route.fulfill({
        status: 200,
        contentType: 'image/gif',
        body: PLACEHOLDER_GIF,
      });
      return;
    }
    await route.continue();
  });
  return audit;
}

/** 收集 console error 与 pageerror（不过滤——出现即证据，断言为 0）。 */
function captureErrors(page: Page): { consoleErrors: string[]; pageErrors: string[] } {
  const errors: { consoleErrors: string[]; pageErrors: string[] } = {
    consoleErrors: [],
    pageErrors: [],
  };
  page.on('console', (message) => {
    if (message.type() === 'error') errors.consoleErrors.push(message.text());
  });
  page.on('pageerror', (error) => errors.pageErrors.push(String(error)));
  return errors;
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
  // 长页折叠线以下的 `loading="lazy"` 图不滚动就永不加载——先逐屏滚动触发，再判解码。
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
    // 先等加载终态（load/error），再用 decode() 等完整解码——只看 complete 时
    // 可能撞上「已取到字节、还在解码」的窗口（naturalWidth 尚为 0）。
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
        if (image.hasAttribute('data-psb-binding'))
          return { src: image.getAttribute('src') ?? '', ok: true };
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
  expect(images.total, `${label} 图片数`).toBeGreaterThan(0);
  expect(images.broken, `${label} 解码失败图`).toEqual([]);
  return images.total;
}

test.describe('W16 S7 P5 离线实跑', () => {
  test('示例站首页（1366）：断网全解码、无外网请求、无关键报错、无横向溢出', async ({ page }) => {
    const audit = await auditNetwork(page);
    const errors = captureErrors(page);
    await page.goto(`${ZH}/`, { waitUntil: 'networkidle' });
    const decoded = await expectImagesDecoded(page, '首页');
    await expectNoHorizontalOverflow(page, '首页 1366');
    expect(errors.consoleErrors, 'console error').toEqual([]);
    expect(errors.pageErrors, 'pageerror').toEqual([]);
    expect(audit.external, '外网请求').toEqual([]);
    expect(audit.loopback).toBeGreaterThan(0);
    // 近作三组照与合集模块都在页面上。
    for (const text of ['近作', '静物暗调', '山水行旅', '几何光影', '山野与城']) {
      await expect(page.getByText(text).first()).toBeVisible();
    }
    await test.info().attach('network-audit.json', {
      body: JSON.stringify({ decodedImages: decoded, ...audit }, null, 2),
      contentType: 'application/json',
    });
  });

  test('示例站窄屏（390）：无横向溢出、图片仍全解码', async ({ page }) => {
    const audit = await auditNetwork(page);
    const errors = captureErrors(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${ZH}/`, { waitUntil: 'networkidle' });
    await expectImagesDecoded(page, '首页 390');
    await expectNoHorizontalOverflow(page, '首页 390');
    // 页内相对资源（../assets/…）依赖目录页 URL 的尾斜杠，直接导航必须带斜杠。
    await page.goto(`${ZH}/gallery/`, { waitUntil: 'networkidle' });
    await expectImagesDecoded(page, '展列 390');
    await expectNoHorizontalOverflow(page, '展列 390');
    expect(errors.consoleErrors, 'console error').toEqual([]);
    expect(errors.pageErrors, 'pageerror').toEqual([]);
    expect(audit.external, '外网请求').toEqual([]);
  });

  test('示例站导航：首页 → 展列 → 作品详情可达', async ({ page }) => {
    const audit = await auditNetwork(page);
    await page.goto(`${ZH}/`, { waitUntil: 'networkidle' });
    await page
      .getByRole('link', { name: /展列|Gallery/ })
      .first()
      .click();
    await page.waitForURL(/\/zh-CN\/gallery\//);
    await expect(page.getByText('静物与人').first()).toBeVisible();
    // 展列页跟随「静物与人」合集：作品卡是「标题在 figure、链接包着图片」的结构，
    // 可访问名来自图片 alt——按 slug 定位链接（进「静物暗调」详情）。
    await page.locator('a[href*="/still/"]').first().click();
    await page.waitForURL(/\/zh-CN\/still\//);
    await expect(page.getByText('生成示例').first()).toBeVisible();
    await expectImagesDecoded(page, '作品详情');
    expect(audit.external, '外网请求').toEqual([]);
  });

  test('示例站英文态：断网可打开、图片全解码、声明生成示例', async ({ page }) => {
    const audit = await auditNetwork(page);
    const errors = captureErrors(page);
    await page.goto(`${EN}/`, { waitUntil: 'networkidle' });
    await expectImagesDecoded(page, '英文态首页');
    await expectNoHorizontalOverflow(page, '英文态 1366');
    await expect(page.getByText('demo only').first()).toBeVisible();
    expect(errors.consoleErrors, 'console error').toEqual([]);
    expect(errors.pageErrors, 'pageerror').toEqual([]);
    expect(audit.external, '外网请求').toEqual([]);
  });

  for (const blockId of ['fp-new-03', 'wf-old-03', 'hl-new-51']) {
    test(`派生块预览 ${blockId}：图标本地 SVG、无裸 token、无横向溢出`, async ({ page }) => {
      const audit = await auditNetwork(page);
      const errors = captureErrors(page);
      await page.goto(`${REVIEW_ORIGIN}/preview/${blockId}.html`, { waitUntil: 'networkidle' });
      const expected = REVIEW_MANIFEST.blocks.find((block) => block.blockId === blockId);
      expect(expected, 'manifest 里有该块').toBeTruthy();
      const iconState = await page.evaluate(() => {
        const spans = [...document.querySelectorAll('[class*="material-symbols"]')];
        return {
          spans: spans.length,
          svgs: document.querySelectorAll('svg[data-psb-icon]').length,
          rawTokens: spans
            .filter((span) => (span.textContent ?? '').trim() !== '')
            .map((span) => (span.textContent ?? '').trim().slice(0, 40)),
        };
      });
      expect(iconState.spans).toBe(expected?.icons.elementCount ?? 0);
      expect(iconState.svgs, '本地 SVG 图标数').toBe(expected?.icons.elementCount ?? 0);
      expect(iconState.rawTokens, '裸 token 文本').toEqual([]);
      await expectNoHorizontalOverflow(page, `派生块 ${blockId}`);
      expect(errors.consoleErrors, 'console error').toEqual([]);
      expect(errors.pageErrors, 'pageerror').toEqual([]);
      expect(audit.external, '外网请求').toEqual([]);
    });
  }

  test('系统字体生效：Space Grotesk 不出现在派生 CSS 计算样式', async ({ page }) => {
    await page.goto(`${REVIEW_ORIGIN}/preview/wf-old-06.html`, { waitUntil: 'networkidle' });
    const fonts = await page.evaluate(() => {
      const families = [...document.querySelectorAll('body *')].map(
        (element) => getComputedStyle(element).fontFamily,
      );
      return {
        withSpaceGrotesk: families.filter((family) => family.includes('Space Grotesk')).length,
        withMono: families.filter((family) => family.includes('ui-monospace')).length,
        withSansStack: families.filter((family) => family.includes('ui-sans-serif')).length,
        total: families.length,
      };
    });
    expect(fonts.withSpaceGrotesk, '含 Space Grotesk 的计算字体元素数').toBe(0);
    // wf-old-06 是 mono 回落代表块：页面里应有元素解析到系统 mono 栈。
    expect(fonts.withMono).toBeGreaterThan(0);
    expect(fonts.withSansStack).toBeGreaterThan(0);
  });
});
