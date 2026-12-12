/**
 * 桌面壳 e2e 配置（Wave 8 S2）。
 *
 * 与 `playwright.config.ts` 分开：默认 e2e 起 Studio 的 API + Vite 两个 webServer，
 * 这里由测试自己用 `_electron.launch` 拉起已构建的 `apps/desktop`，不占 4319/4320，
 * 也不进 CI（CI 不跑 Electron）。跑法：`pnpm test:desktop`（会先 build 壳）。
 */
import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: '../e2e',
  testMatch: /desktop-(shell|new-site(\.packaged|\.installed)?)\.spec\.ts/,
  // 起窗 + Vite + 构建任务都可能慢；单个用例留足时间，串行避免抢项目目录。
  timeout: 240_000,
  expect: { timeout: 30_000 },
  workers: 1,
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  reporter: 'list',
  use: {
    trace: 'retain-on-failure',
  },
});
