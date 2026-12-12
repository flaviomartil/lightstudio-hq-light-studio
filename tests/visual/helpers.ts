/**
 * 视觉回归的公共工具：令牌注入、等待可截图、壳层尺寸读数。
 *
 * 等待只用可观察状态（内容出现、字体就绪、图片 decode、抽屉属性），不用
 * `waitForTimeout` 当同步原语；截图参数在 `tests/configs/playwright.visual.config.ts` 统一。
 */
import { expect, type Page } from '@playwright/test';

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const PROJECT_DIR = join(process.cwd(), 'tests', '.tmp', 'visual-studio');

/**
 * 把夹具退回准备脚本的根提交：导入用例会真实落盘并提交，不重置的话同一轮里
 * 后面跑的壳层截图会带上新增素材与作品。`.studio/` 放的是运行期令牌，不能清。
 */
export function resetVisualProject(): void {
  const git = (args: readonly string[]): string =>
    execFileSync('git', args, { cwd: PROJECT_DIR, encoding: 'utf8', stdio: 'pipe' });
  const root = git(['rev-list', '--max-parents=0', 'HEAD']).trim();
  git(['reset', '-q', '--hard', root]);
  // 防御层（性能批 2026-10-26，根因见 w11 手记 §13）：sharp 句柄滞留已在
  // media/render.ts 修掉；这里的有界重试防外部（杀软/索引器）瞬时占用。
  const clean = ['-q', '-fd', '-e', '.studio', '-e', '.lock'];
  for (let attempt = 0; ; attempt += 1) {
    try {
      git(['clean', ...clean]);
      return;
    } catch (error) {
      if (attempt >= 20) {
        throw error;
      }
      execFileSync('node', [
        '-e',
        'Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 250);',
      ]);
    }
  }
}

export function readToken(): string {
  const raw = readFileSync(join(PROJECT_DIR, '.studio', 'session.json'), 'utf8');
  const parsed: unknown = JSON.parse(raw);
  if (
    typeof parsed !== 'object' ||
    parsed === null ||
    typeof (parsed as { token?: unknown }).token !== 'string'
  ) {
    throw new Error(`session.json 形状不对：${raw}`);
  }
  return (parsed as { token: string }).token;
}

/** 注入令牌并打开指定 hash 路由；页面级等待由调用方负责。 */
export async function openStudioRoute(page: Page, route: string): Promise<void> {
  await page.addInitScript((token: string) => {
    window.sessionStorage.setItem('psb.studio.token', token);
  }, readToken());
  await page.goto(`/#/${route}`);
}

/** 打开工作台默认入口（项目总览），等状态与时间线都读出来。 */
export async function openStudio(page: Page): Promise<void> {
  await openStudioRoute(page, 'project');
  await expect(page.getByRole('heading', { name: '内容计数' })).toBeVisible();
  await expect(page.getByText('正在读取提交…')).toHaveCount(0);
}

/** 截图前等字体与所有 `<img>` 解码完成；失败图不阻塞截图。 */
export async function waitForStablePixels(page: Page): Promise<void> {
  await page.evaluate(async () => {
    // 先逐屏滚到底再回顶：loading="lazy" 的图停在浏览器懒加载距离阈值之外时
    // 永远不会触发加载，`decode()` 会一直 pending（U1 实测：home 在 390 视口
    // 页高 5024px，最后两张图 y≈3886/4400 出阈值，本函数挂死 120s）。滚动一遍
    // 把全页图片都拉进加载，回顶后截图；对短页是惰性无操作，像素不变。
    const step = window.innerHeight;
    for (let y = 0; y <= document.documentElement.scrollHeight; y += step) {
      window.scrollTo(0, y);
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    window.scrollTo(0, 0);
    await document.fonts.ready;
    await Promise.all(
      Array.from(document.images, (image) => image.decode().catch(() => undefined)),
    );
  });
}

/**
 * 固定视口截图。iframe 内容随公开站版式变化（B2），统一遮罩；本片没有 iframe，
 * 空 locator 也安全。
 */
export async function expectScreenshot(page: Page, name: string): Promise<void> {
  await waitForStablePixels(page);
  await expect(page).toHaveScreenshot(name, {
    mask: [page.locator('iframe')],
  });
}

export interface ShellMetrics {
  readonly htmlOverflow: string;
  readonly bodyOverflow: string;
  readonly mainOverflow: string;
  readonly sidebarOverflow: string;
  readonly drawerOverflow: string;
  readonly sidebarWidth: number;
  readonly drawerWidth: number;
  readonly drawerPosition: string;
  readonly mainWidth: number;
}

export async function readShellMetrics(page: Page): Promise<ShellMetrics> {
  return page.evaluate(() => {
    const element = (selector: string): HTMLElement => {
      const found = document.querySelector(selector);
      if (!(found instanceof HTMLElement)) {
        throw new Error(`找不到壳层元素：${selector}`);
      }
      return found;
    };
    const rectWidth = (selector: string): number =>
      Math.round(element(selector).getBoundingClientRect().width);
    return {
      htmlOverflow: getComputedStyle(document.documentElement).overflow,
      bodyOverflow: getComputedStyle(document.body).overflow,
      mainOverflow: getComputedStyle(element('.psb-main')).overflowY,
      sidebarOverflow: getComputedStyle(element('.psb-sidebar-nav')).overflowY,
      drawerOverflow: getComputedStyle(element('.psb-drawer-body')).overflowY,
      sidebarWidth: rectWidth('.psb-sidebar'),
      drawerWidth: rectWidth('.psb-drawer'),
      drawerPosition: getComputedStyle(element('.psb-drawer')).position,
      mainWidth: rectWidth('.psb-workspace'),
    };
  });
}

/** 状态条是抽屉的唯一开关；用鼠标点它开合（鼠标点击不产生焦点环）。 */
export async function openDrawerWithTrigger(page: Page): Promise<void> {
  await page.locator('[data-psb="drawer-trigger"]').click();
  await expect(page.locator('[data-psb="drawer"]')).toHaveAttribute('data-open', 'true');
}

export async function closeDrawerWithTrigger(page: Page): Promise<void> {
  await page.locator('[data-psb="drawer-trigger"]').click();
  await expect(page.locator('[data-psb="drawer"]')).toHaveAttribute('data-open', 'false');
}

/** 等抽屉的 visibility 过渡走完，避免截图抓到半透明 / 半位移的中间帧。 */
export async function expectDrawerHidden(page: Page): Promise<void> {
  await expect
    .poll(() =>
      page
        .locator('[data-psb="drawer"]')
        .evaluate((element) => getComputedStyle(element).visibility),
    )
    .toBe('hidden');
}

export async function expectDrawerVisible(page: Page): Promise<void> {
  await expect
    .poll(() =>
      page
        .locator('[data-psb="drawer"]')
        .evaluate((element) => getComputedStyle(element).visibility),
    )
    .toBe('visible');
}
