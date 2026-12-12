/**
 * 视觉回归夹具准备（S0）。
 *
 * 由 `tests/configs/playwright.visual.config.ts` 的第一个 webServer 命令调用，不放在配置顶层：
 * Playwright 会再次求值配置模块，顶层删除会和正在运行的服务抢 `.studio/session.json`。
 *
 * 复制 `tests/fixtures/typical` → `tests/.tmp/visual-studio`，`git init` 后做一次
 * 固定身份、固定时间的提交：总览页会显示最近提交的作者与时间，时间一变基线就抖。
 * 不修改夹具原文；`.tmp/` 已被 gitignore。
 */
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const PROJECT_DIR = join(REPO_ROOT, 'tests', '.tmp', 'visual-studio');
/** 固定提交时间（带时区偏移），让时间线文案与提交哈希都可重复。 */
const FIXED_DATE = '2026-01-01T08:00:00+08:00';

rmSync(PROJECT_DIR, { recursive: true, force: true });
mkdirSync(dirname(PROJECT_DIR), { recursive: true });
cpSync(join(REPO_ROOT, 'tests', 'fixtures', 'typical'), PROJECT_DIR, { recursive: true });

const env = { ...process.env, GIT_AUTHOR_DATE: FIXED_DATE, GIT_COMMITTER_DATE: FIXED_DATE };
const git = (args) => {
  execFileSync('git', args, { cwd: PROJECT_DIR, env, stdio: 'ignore' });
};
const identity = ['-c', 'user.name=visual', '-c', 'user.email=visual@example.invalid'];
git(['init', '-q']);
git([...identity, 'add', '-A']);
git([...identity, 'commit', '-q', '-m', 'fixture']);

process.stdout.write(`视觉夹具已就绪：${PROJECT_DIR}\n`);
