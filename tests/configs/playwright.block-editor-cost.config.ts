/**
 * W16 S6 性价比阶段·C 域（浏览器/视觉）e2e 配置。
 *
 * 参照 playwright.block-editor.config.ts 的显式展开覆盖写法（webServer 数组整体
 * 覆盖，不用 defineConfig 合并——合并会留下两份 webServer），端口段由
 * PSB_TEST_PORT_BASE 错开（运行命令前缀 `PSB_TEST_PORT_BASE=4780`），夹具与
 * 族根都用 cost 专用目录（tests/.tmp/e2e-block-editor-cost /
 * tests/.tmp/e2e-block-families-cost），与既有 e2e-block-editor 互不触碰。
 */
import { defineConfig } from '@playwright/test';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import base from '../../playwright.config.js';
import { TEST_PORTS } from '../ports.js';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const root = join(REPO_ROOT, 'tests/.tmp/e2e-block-editor-cost');
export default defineConfig({
  ...base,
  testDir: '../e2e',
  testMatch: /block-editor-cost\.spec\.ts/,
  testIgnore: /desktop-shell\.spec\.ts/,
  workers: 1,
  use: { ...base.use, actionTimeout: 15_000 },
  webServer: [
    {
      command:
        'node tests/e2e/prepare-block-editor-cost.mjs && node apps/studio/scripts/serve.mjs --project "' +
        root +
        '" --port ' +
        TEST_PORTS.e2eApi,
      cwd: REPO_ROOT,
      env: {
        PSB_PRODUCTION_STYLE_FAMILIES: join(REPO_ROOT, 'tests/.tmp/e2e-block-families-cost'),
      },
      url: 'http://127.0.0.1:' + TEST_PORTS.e2eApi + '/api/health',
      reuseExistingServer: false,
      timeout: 120_000,
    },
    {
      command: 'pnpm --filter @psb/studio dev --port ' + TEST_PORTS.e2eUi,
      cwd: REPO_ROOT,
      env: { PSB_STUDIO_PROJECT: root, PSB_STUDIO_PORT: String(TEST_PORTS.e2eApi) },
      url: 'http://127.0.0.1:' + TEST_PORTS.e2eUi,
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
});
