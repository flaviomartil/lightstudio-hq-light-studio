/**
 * 公开站视觉基线的多预设清单与夹具（B2 T1；B2 T2 增 editorial-mono；B2 U1 增
 * editorial-cascade；B2 U2 增 editorial-archival；B2 柱廊批 U1 增
 * editorial-colonnade；B2 格窗批 U2 增 editorial-lattice）。
 *
 * 工具链按预设参数化的单一真相：`tests/configs/playwright.visual.config.ts` 从这里读清单生成
 * 「每预设一个 webServer + 一个 Playwright 项目」（端口/项目名唯一），spec 从这里
 * 拿扩展后的 `test`（自定义夹具 `sitePreset`）按项目读到自己那一套端口。
 * 新增预设 = 在 `SITE_PRESETS` 加一行 + 在 spec 的基线清单里给该 id 配页面表。
 *
 * 端口台账（ADR-0049 / D-188 起）：预设端口随所在检出的端口段取值，不再全局写死。
 * - 主检出（含 CI 克隆）：沿用历史台账 4326-4333——4317 开发 / 4319·4320 e2e /
 *   4321·4322 Studio 视觉 / 4323·4324·4325 被 photography-site-builder 主检出的
 *   另一会话占用（S0 实测，不杀别人进程）；editorial-black 用 S0 落定的 4326，
 *   ivory 4327、mono 4328（T2）、cascade 4329（U1）、archival 4330（U2）、
 *   cimaise-portfolio 4331（迁移 M3）、colonnade 4332（柱廊批 U1）、lattice
 *   4333（格窗批 U2）顺延。
 * - 链接工作树：`tests/ports.ts` 按 `git worktree list` 名次派生段（4520 起 12 口
 *   一块），预设占段内 +4…+11，与 e2e / 视觉端口同段错开；单块容 8 套预设，
 *   超出在配置加载时快速失败。历史「任务书给的端口被前批占用就顺延」的台账
 *   争议自此消失——段内槽位由数组序唯一决定。
 */

import { test as base } from '@playwright/test';

import { TEST_PORTS } from '../ports.js';

/** 单个预设的运行面：id（= apps/site-runtime/templates 目录名）+ 静态服务端口。 */
export interface SitePresetConfig {
  readonly id: string;
  readonly port: number;
}

/** 公开站视觉覆盖的预设（顺序无关，webServer/项目按数组逐个生成；端口=段内槽位序）。 */
export const SITE_PRESETS: readonly SitePresetConfig[] = [
  { id: 'editorial-black', port: TEST_PORTS.presetPort(0) },
  { id: 'editorial-ivory', port: TEST_PORTS.presetPort(1) },
  { id: 'editorial-mono', port: TEST_PORTS.presetPort(2) },
  { id: 'editorial-cascade', port: TEST_PORTS.presetPort(3) },
  { id: 'editorial-archival', port: TEST_PORTS.presetPort(4) },
  { id: 'cimaise-portfolio', port: TEST_PORTS.presetPort(5) },
  { id: 'editorial-colonnade', port: TEST_PORTS.presetPort(6) },
  { id: 'editorial-lattice', port: TEST_PORTS.presetPort(7) },
];

if (SITE_PRESETS.length > TEST_PORTS.presetCapacity) {
  throw new Error(
    `公开站预设 ${String(SITE_PRESETS.length)} 套超出端口段容量 ${String(TEST_PORTS.presetCapacity)}` +
      `（${TEST_PORTS.segment}）；扩容先改 tests/ports.ts 的 SEGMENT_SIZE（ADR-0049 §2.3）。`,
  );
}

/** 项目自述夹具：`{ option: true }` 强制每个 site 项目显式声明自己测哪套预设。 */
export type SitePresetFixtures = { sitePreset: SitePresetConfig };

export const test = base.extend<SitePresetFixtures>({
  // 占位默认值：option 标记要求项目必须覆写；漏配时 id 为空串，
  // spec 侧的预设清单校验会给出明确报错，不会误截别家端口。
  sitePreset: [{ id: '', port: 0 }, { option: true }],
});

export const expect = base.expect;
