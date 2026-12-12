/**
 * W16 S7 P5 本地示例/派生块离线检查专用配置（ADR-0080；不进 `pnpm test:e2e`，单独跑）。
 *
 * 与主 e2e 配置分离的原因：本配置只需两个静态文件服务（示例站 dist + 派生块 review 预览），
 * 不需要 Studio 服务/夹具；端口取本检出派生段的预设台账前两槽（+4/+5，ADR-0049 / D-188），
 * 与 e2e（+0/+1）、视觉（+2/+3）零交集。
 *
 * 运行：
 *   pnpm exec playwright test --config tests/configs/playwright.local-photo.config.ts
 */
import { defineConfig, devices } from '@playwright/test';

import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { TEST_PORTS } from '../ports.js';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SITE_DIST = join(REPO_ROOT, 'examples', 'local-photo-site', 'site-project', 'dist');
const REVIEW_ROOT = join(REPO_ROOT, 'apps', 'site-runtime', 'review-assets', 'system-fonts');
const SITE_PORT = TEST_PORTS.presetPort(0);
const REVIEW_PORT = TEST_PORTS.presetPort(1);

const staticServer = (root: string, port: number, probe: string) => ({
  command: `node tests/visual/serve-site.mjs --root "${root}" --port ${String(port)}`,
  cwd: REPO_ROOT,
  url: `http://127.0.0.1:${String(port)}${probe}`,
  reuseExistingServer: false,
  timeout: 30_000,
});

export default defineConfig({
  testDir: '../e2e',
  testMatch: 'local-photo-example.spec.ts',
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
    staticServer(SITE_DIST, SITE_PORT, '/zh-CN/'),
    staticServer(REVIEW_ROOT, REVIEW_PORT, '/review-index.html'),
  ],
});
