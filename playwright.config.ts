/**
 * Playwright 的 e2e 配置。
 *
 * 分工：`pnpm test` 跑 vitest 单测（不含浏览器）；`pnpm test:e2e` 跑这里。
 * docs/dev/toolchain.md §11 写明 e2e「改动站点渲染时」才跑，所以不进 `pnpm check`。
 * 首次使用要先装浏览器：`pnpm exec playwright install chromium`。
 *
 * Wave 3 S1（docs/dev/overnight-brief.md）：真起 Studio 两个进程跑一条冒烟。
 * - 夹具：配置加载时把 `tests/fixtures/typical` 拷到 `tests/.tmp/e2e-studio` 并 git init
 *   （Studio 的 state/时间线需要一个仓库；`tests/.tmp/` 已被 .gitignore 忽略）。
 *   为什么在配置顶层做而不是 globalSetup：Playwright 先起 webServer 再跑 globalSetup
 *   （runner 的 createGlobalSetupTasks 把 plugin setup 排在 globalSetup 之前），
 *   而服务启动时就要读到项目根。
 * - 两个服务：本机 API（`serve.mjs`）+ 界面 dev（Vite）。主检出固定 4319 / 4320；
 *   链接工作树按 ADR-0049 / D-188 由 `tests/ports.ts` 派生进保留段 4520-4559
 *   （e2e 占段内 +0/+1），与视觉层 4321/4322、预设台账同段错开，跨工作树门禁
 *   并行不再互撞。
 *   界面反代读 `<项目>/.studio/session.json` 补令牌，所以 `PSB_STUDIO_PROJECT` 必须给。
 * - 主检出 API 端口不用默认 4318：开发机常同时开着别的会话，固定一个不常用的端口，
 *   `reuseExistingServer: false` 让端口被占时直接报错，而不是误连到别的项目。
 */
import { defineConfig, devices } from '@playwright/test';

import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { TEST_PORTS } from './tests/ports.js';

const REPO_ROOT = dirname(fileURLToPath(import.meta.url));
const PROJECT_DIR = join(REPO_ROOT, 'tests', '.tmp', 'e2e-studio');
const API_PORT = TEST_PORTS.e2eApi;
// 4317 是 Studio 的默认开发端口，开发机上可能正跑着别的会话/原型服务；主检出 e2e 用 4320 避开。
const UI_PORT = TEST_PORTS.e2eUi;
const UI_ORIGIN = `http://127.0.0.1:${String(UI_PORT)}`;

export default defineConfig({
  testDir: './tests/e2e',
  // 以下 spec 各自挂在独立配置或历史归档配置下，不进默认 `pnpm test:e2e`：
  // - desktop-* → tests/configs/playwright.desktop.config.ts
  // - block-editor / block-editor-cost → tests/configs/playwright.block-editor*.config.ts
  // - local-photo-example → tests/configs/playwright.local-photo.config.ts
  // - w16-s7-p6/p7/p8-* → 各自阶段七专项配置
  // - block-runtime-batch → 独立静态资产批量浏览器测试（依赖 avif 构建样本）
  testIgnore:
    /(?:desktop-(?:shell|new-site(?:\.packaged|\.installed)?)|block-editor(?:-cost)?|local-photo-example|w16-s7-p[678]-[^/]+|block-runtime-batch)\.spec\.ts/,
  // 多个核心 spec 共享同一个 `tests/.tmp/e2e-studio` 夹具服务，必须单 worker 顺序跑以防抢写。
  workers: 1,
  // 冒烟要起两个进程并等一次构建，单个用例给足时间；整体超时兜住挂死的服务。
  timeout: 180_000,
  expect: { timeout: 15_000 },
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI === undefined ? 0 : 2,
  reporter: process.env.CI === undefined ? 'list' : 'github',
  use: {
    baseURL: UI_ORIGIN,
    locale: 'zh-CN',
    trace: 'on-first-retry',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      // 先准备夹具再起服务：放在命令链里而不是配置顶层，worker 求值配置时不会再删一次。
      command: `node tests/e2e/prepare-project.mjs && node apps/studio/scripts/serve.mjs --project "${PROJECT_DIR}" --port ${String(API_PORT)}`,
      // health 需要令牌，裸请求是 401；Playwright 把 400–403 也当「服务已就绪」。
      url: `http://127.0.0.1:${String(API_PORT)}/api/health`,
      reuseExistingServer: false,
      timeout: 120_000,
      stdout: 'ignore',
      stderr: 'pipe',
    },
    {
      command: `pnpm --filter @psb/studio dev --port ${String(UI_PORT)}`,
      url: UI_ORIGIN,
      env: {
        PSB_STUDIO_PROJECT: PROJECT_DIR,
        PSB_STUDIO_PORT: String(API_PORT),
      },
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
});
