/**
 * W16 S7 P5 派生块视觉检查专用配置（ADR-0080 / D-230；不进 `pnpm test:visual`，单独跑）。
 *
 * 只起一个静态服务（派生块 review 预览根），双视口项目（1366×900 / 390×844）；
 * 基线落既有 `tests/visual/baselines/` 目录但全部是本阶段新名字（`system-font-*`），
 * 旧基线只读不触碰。基线是本版派生的专属参照，供主对话看图复验；用例内的结构性断言
 * （无裸 token、图标 SVG 数、无横向溢出、计算字体栈）才是通过判据。
 *
 * 运行：
 *   pnpm exec playwright test --config tests/configs/playwright.system-font.visual.config.ts            # 比对
 *   pnpm exec playwright test --config tests/configs/playwright.system-font.visual.config.ts --update-snapshots  # 首次建基线
 */
import { defineConfig, devices } from '@playwright/test';

import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { TEST_PORTS } from '../ports.js';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const REVIEW_ROOT = join(REPO_ROOT, 'apps', 'site-runtime', 'review-assets', 'system-fonts');
const REVIEW_PORT = TEST_PORTS.presetPort(2);

export default defineConfig({
  testDir: '../visual',
  testMatch: 'system-font-blocks.spec.ts',
  fullyParallel: false,
  retries: 0,
  workers: 1,
  reporter: [['list']],
  snapshotPathTemplate: '{testDir}/baselines/{arg}{ext}',
  expect: { toHaveScreenshot: { maxDiffPixels: 0 } },
  use: {
    viewport: { width: 1366, height: 900 },
    locale: 'zh-CN',
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'desktop-1366',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1366, height: 900 } },
    },
    {
      name: 'narrow-390',
      use: { ...devices['Desktop Chrome'], viewport: { width: 390, height: 844 } },
    },
  ],
  webServer: [
    {
      command: `node tests/visual/serve-site.mjs --root "${REVIEW_ROOT}" --port ${String(REVIEW_PORT)}`,
      cwd: REPO_ROOT,
      url: `http://127.0.0.1:${String(REVIEW_PORT)}/review-index.html`,
      reuseExistingServer: false,
      timeout: 30_000,
    },
  ],
});
