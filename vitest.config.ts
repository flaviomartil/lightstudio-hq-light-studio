/**
 * vitest 只跑单测。e2e 用例放在 `tests/e2e/`，由 playwright 跑（`pnpm test:e2e`），
 * 否则 `pnpm test` 会把浏览器用例一起捞进来——两者的失败含义完全不同。
 */
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // 开发期跨包引用走 `@psb/source` 条件解析到源码，阶段 1 没有构建步骤（D-060）。
  resolve: {
    conditions: ['@psb/source', 'node', 'import'],
  },
  // 单测在 Node/SSR 侧执行，Vite 8 的 SSR 解析用 ssr.resolve.conditions，需单独配。
  // 特意不列 'import'：vitest 的 require 互操作会因此把 CJS 依赖解析到 ESM 分支
  // （sharp 的 exports 先列 import，实测 `require('sharp')` 会拿到命名空间而不是函数）。
  ssr: {
    resolve: {
      conditions: ['@psb/source', 'node'],
    },
  },
  test: {
    include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx'],
    // 单测大量真实 spawn `git`（git-service / skill-cli / fixtures），Windows 上子进程
    // 启动受杀软与磁盘影响波动很大（实测一条过的用例能到 6s+，且慢点在用例间漂移），
    // 默认 5s 会造成与用例逻辑无关的超时失败；放宽到 30s，只影响慢机器，不改变断言。
    testTimeout: 30_000,
    hookTimeout: 30_000,
    // r111（用户已拍板）：默认并发在 32 逻辑 CPU / Windows Defender 下会把
    // migration-history、F-GIT-02 等真实 Git 用例推到 20–30s 边界；固定 8 个
    // worker 后同一套用例在 8 workers 下全绿（155.99s，默认约 140s 测试段）。
    // 这是测试并发上限，不改任何用例超时/断言/范围。
    maxWorkers: process.env.CI === 'true' ? 4 : 8,
    // `tests/perf/` 是 G-12 的测量脚本，会真构建一遍样本，只在人工跑
    // `pnpm perf:measure` 时执行（performance.md §3.4：不进 pnpm check）。
    exclude: ['node_modules/**', 'tests/.tmp/**', 'tests/e2e/**', 'tests/perf/**', '**/dist/**'],
  },
});
