/**
 * W16 S7 P6 全量资产审阅离线检查专用配置（不进 `pnpm test:e2e` 的默认跑法，单独跑）。
 *
 * 与 P5 配置分离的原因：本配置只需要一个静态文件服务，root 取仓库根——审阅页、
 * 归档/适配/派生 iframe 目标与双语示例站 dist 都在相对路径下真实可达（审阅页上的
 * 示例站相对链接也因此与服务语境一致）。端口取本检出派生段的预设台账第 3 槽
 * （P5 用 0/1 槽，零交集；ADR-0049 / D-188）。
 *
 * 运行：`pnpm exec playwright test --config tests/configs/playwright.w16-s7-p6-asset-review.config.ts`
 */
import { defineConfig, devices } from '@playwright/test';

import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { TEST_PORTS } from '../ports.js';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const REVIEW_PAGE = '/apps/site-runtime/review-assets/w16-s7-p6-asset-review/index.html';
const REVIEW_PORT = TEST_PORTS.presetPort(2);

export default defineConfig({
  testDir: '../e2e',
  testMatch: 'w16-s7-p6-asset-review.spec.ts',
  fullyParallel: true,
  retries: 0,
  workers: 2,
  reporter: [['list']],
  use: {
    viewport: { width: 1366, height: 900 },
    locale: 'zh-CN',
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'desktop', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      command: `node tests/visual/serve-site.mjs --root "${resolve(REPO_ROOT)}" --port ${String(REVIEW_PORT)}`,
      cwd: REPO_ROOT,
      url: `http://127.0.0.1:${String(REVIEW_PORT)}${REVIEW_PAGE}`,
      reuseExistingServer: false,
      timeout: 30_000,
    },
  ],
});
