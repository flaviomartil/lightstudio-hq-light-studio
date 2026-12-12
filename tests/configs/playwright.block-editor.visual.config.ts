import { defineConfig } from '@playwright/test';
import base from './playwright.block-editor.config.js';

export default defineConfig({
  ...base,
  testDir: '../visual',
  testMatch: /block-editor\.spec\.ts/,
  snapshotPathTemplate: '{testDir}/baselines/{arg}{ext}',
  expect: {
    ...base.expect,
    toHaveScreenshot: { animations: 'disabled', caret: 'hide', maxDiffPixelRatio: 0.001 },
  },
});
