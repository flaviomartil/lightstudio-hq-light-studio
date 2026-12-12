/**
 * W16 S6 性价比阶段·C 域视觉配置。
 *
 * 继承 playwright.block-editor-cost.config.ts（同一套双 webServer 与 cost 夹具），
 * 只换测试目录与快照规则；阈值沿用既有 maxDiffPixelRatio 0.001，不放宽。
 * 基线只允许新增 s6-cost-* 前缀文件，既有基线一律不触碰。
 */
import { defineConfig } from '@playwright/test';
import base from './playwright.block-editor-cost.config.js';

export default defineConfig({
  ...base,
  testDir: '../visual',
  testMatch: /block-editor-cost\.spec\.ts/,
  snapshotPathTemplate: '{testDir}/baselines/{arg}{ext}',
  expect: {
    ...base.expect,
    toHaveScreenshot: { animations: 'disabled', caret: 'hide', maxDiffPixelRatio: 0.001 },
  },
});
