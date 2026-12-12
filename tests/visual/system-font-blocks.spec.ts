/**
 * W16 S7 P5 派生块视觉检查（ADR-0080 / D-230；执行令 §6 C2）。
 *
 * 六个代表块（覆盖三类板块 × 图标/mono/中文/长标题风险，名单与理由见 SYSTEM_FONT_BLOCKS），
 * 双视口（1366×900 / 390×844）截图为**本版派生专属基线**（`system-font-<id>-<w>.png`，
 * 旧基线只读不触碰）。新字体不可能天然满足旧字体像素零差——不与旧基线比，也不放宽旧阈值；
 * 本 spec 的通过判据是结构性断言，基线供主对话看图复验与后续回归比对。
 *
 * 人工源稿视觉验收仍未做（101 项开放项之一），本 spec 的绿色不闭合那一项。
 *
 * 运行：
 *   pnpm exec playwright test --config tests/configs/playwright.system-font.visual.config.ts
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { expect, test } from '@playwright/test';

import { TEST_PORTS } from '../ports.js';

const REVIEW_ORIGIN = `http://127.0.0.1:${String(TEST_PORTS.presetPort(2))}`;
const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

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

/**
 * 六个代表块与挑选理由：
 * - fp-new-47 / fp-new-11：detail-preset 类，图标 + 长标题（37 字）/常规标题；
 * - hl-new-51：custom 类，块内含中文文本（中英文混排）；
 * - hl-new-64：custom 类，图标 + 长标题（42 字）；
 * - wf-old-03：gallery 类，图标最多（5 处）；
 * - wf-old-06：gallery 类，mono 回落声明（Space Grotesk→mono 栈的字体风险代表）。
 */
const SYSTEM_FONT_BLOCKS: readonly { readonly id: string; readonly risk: string }[] = [
  { id: 'fp-new-47', risk: 'detail-preset · 图标 + 长标题' },
  { id: 'fp-new-11', risk: 'detail-preset · 图标' },
  { id: 'hl-new-51', risk: 'custom · 中英文混排' },
  { id: 'hl-new-64', risk: 'custom · 图标 + 长标题' },
  { id: 'wf-old-03', risk: 'gallery · 图标最多' },
  { id: 'wf-old-06', risk: 'gallery · mono 回落' },
];

const VIEWPORT_TAGS: Record<string, string> = {
  'desktop-1366': '1366',
  'narrow-390': '390',
};

/**
 * 窄屏（390）横向溢出的**源块固有基线**（未派生源块实测，2026-11-17 探针记录）：
 * 原设计是桌面设计，个别块在 390px 下本就溢出；派生层不改布局语义，判据是
 * 「派生后不得劣于源块」——超过该值才算失败。不在表内的块窄屏必须零溢出。
 */
const NARROW_SOURCE_OVERFLOW_PX: Readonly<Record<string, number>> = {
  'fp-new-11': 116,
};

test.describe('W16 S7 P5 派生块视觉', () => {
  for (const block of SYSTEM_FONT_BLOCKS) {
    for (const projectName of ['desktop-1366', 'narrow-390']) {
      test(`${block.id}（${block.risk}）@ ${projectName}`, async ({ page }, testInfo) => {
        if (testInfo.project.name !== projectName) test.skip();
        const expected = REVIEW_MANIFEST.blocks.find((item) => item.blockId === block.id);
        expect(expected, 'manifest 里有该块').toBeTruthy();
        await page.goto(`${REVIEW_ORIGIN}/preview/${block.id}.html`, { waitUntil: 'networkidle' });

        // 结构性断言（通过判据，与像素无关）。
        const state = await page.evaluate(() => {
          const spans = [...document.querySelectorAll('[class*="material-symbols"]')];
          return {
            spans: spans.length,
            svgs: document.querySelectorAll('svg[data-psb-icon]').length,
            rawTokens: spans
              .filter((span) => (span.textContent ?? '').trim() !== '')
              .map((span) => (span.textContent ?? '').trim().slice(0, 40)),
            overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
            spaceGroteskElements: [...document.querySelectorAll('body *')].filter((element) =>
              getComputedStyle(element).fontFamily.includes('Space Grotesk'),
            ).length,
          };
        });
        expect(state.spans).toBe(expected?.icons.elementCount ?? 0);
        expect(state.svgs, '本地 SVG 图标数').toBe(expected?.icons.elementCount ?? 0);
        expect(state.rawTokens, '裸 token 文本').toEqual([]);
        const overflowLimit =
          projectName === 'narrow-390' ? (NARROW_SOURCE_OVERFLOW_PX[block.id] ?? 0) : 0;
        expect(
          state.overflow,
          `横向溢出像素（上限=源块固有基线 ${String(overflowLimit)}）`,
        ).toBeLessThanOrEqual(overflowLimit);
        expect(state.spaceGroteskElements, '仍解析到 Space Grotesk 的元素').toBe(0);

        // 专属基线截图（新旧基线互不可比；baseline 只服务本版回归与主对话看图）。
        const screenshotName = `system-font-${block.id}-${VIEWPORT_TAGS[testInfo.project.name]}.png`;
        await expect(page).toHaveScreenshot(screenshotName, { fullPage: true });
      });
    }
  }
});
