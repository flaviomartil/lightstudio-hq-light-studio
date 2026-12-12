/**
 * W16 S7 P7 人工视觉审阅记录离线检查专用配置（不进 `pnpm test:e2e` 的默认跑法，单独跑）。
 *
 * 只需一个静态文件服务，root 取仓库根：记录页、P6 既有预览帧与 P6 示例图副本都在相对
 * 路径下真实可达。端口取本检出派生段的预设台账第 5 槽（index 4；P5 用 0/1、P6 用 2，
 * 零交集；ADR-0049 / D-188）。第 4 槽（index 3）在本阶段开工时被一个 2026-11-17 起就在
 * 运行的遗留静态服务占用（`serve-site --root …/system-fonts --port 4627`，P5 期残留），
 * 本阶段不终止其他会话的进程，改用 index 4 规避。
 *
 * 运行：`PSB_TEST_PORT_BASE=4620 pnpm exec playwright test --config tests/configs/playwright.w16-s7-p7-human-review.config.ts`
 */
import { defineConfig, devices } from '@playwright/test';

import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { TEST_PORTS } from '../ports.js';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const REVIEW_PAGE = '/apps/site-runtime/review-assets/w16-s7-p7-human-review/index.html';
const REVIEW_PORT = TEST_PORTS.presetPort(4);

export default defineConfig({
  testDir: '../e2e',
  testMatch: 'w16-s7-p7-human-review.spec.ts',
  fullyParallel: true,
  retries: 0,
  workers: 2,
  reporter: [['list']],
  use: {
    viewport: { width: 1366, height: 900 },
    locale: 'zh-CN',
    trace: 'retain-on-failure',
    acceptDownloads: true,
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
