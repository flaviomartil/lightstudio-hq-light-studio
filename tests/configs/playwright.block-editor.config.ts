import { defineConfig } from '@playwright/test';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import base from '../../playwright.config.js';
import { TEST_PORTS } from '../ports.js';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const root = join(REPO_ROOT, 'tests/.tmp/e2e-block-editor');
export default defineConfig({
  ...base,
  testDir: '../e2e',
  testMatch: /block-editor\.spec\.ts/,
  testIgnore: /desktop-shell\.spec\.ts/,
  workers: 1,
  use: { ...base.use, actionTimeout: 15_000 },
  webServer: [
    {
      command:
        'node tests/e2e/prepare-block-editor.mjs && node apps/studio/scripts/serve.mjs --project "' +
        root +
        '" --port ' +
        TEST_PORTS.e2eApi,
      cwd: REPO_ROOT,
      env: { PSB_PRODUCTION_STYLE_FAMILIES: join(REPO_ROOT, 'tests/.tmp/e2e-block-families') },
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
