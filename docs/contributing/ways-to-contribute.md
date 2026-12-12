---
title: 开源贡献赛道指南（Ways to Contribute）
summary: 面向所有外部贡献者的三大低门槛高价值贡献赛道、GitHub Issues 认领规则与自动化 Skill 协作入口
status: living
updated: 2026-12-12
sources:
  - CONTRIBUTING.md
  - GOVERNANCE.md
---

[English](#english) | [简体中文](#简体中文)

---

<a id="english"></a>

# Ways to Contribute to Light Studio

Beyond core TypeScript packages, compiler checks, and Electron packaging, **Light Studio（光影工坊）** welcomes community contributions across three focused, approachable tracks. Every track ships with automated verification gates and dedicated AI workflow skills under `.github/skills/`.

## 1. Quick Sandbox First (30 Seconds)

Before picking a track, spin up a real v2 demo site preloaded with 8 sample photographs:

```bash
pnpm demo:prepare --reset
pnpm studio --project tests/.tmp/demo-site
```

## 2. Three High-Value Contribution Tracks

### Track A: Official Style-Family Block Polishing (`contrib-block-polish`)

Improve typography rhythm, spacing, contrast, mobile responsiveness, or dark/light tone balance on existing official blocks under `apps/site-runtime/style-families/<swiss-editorial|soft-minimal>/blocks/<blockId>/<version>/`.

- **Scope & boundaries**: Preserve `block.json` required input slots and capabilities, keep zero external network/font URLs and zero `'unsafe-inline'`, respect original photo aspect ratios, and verify both `1440×900` and `390×844` viewports with zero horizontal overflow.
- **Automated workflow**: Load `.github/skills/contrib-block-polish/SKILL.md` to guide edits, re-capture dark/light `.webp` thumbnails (`node scripts/capture-block-thumbs.mjs`), refresh 3-tier SHA-256 digests (`node scripts/refresh-block-digests.mjs --family all`), and pass `pnpm check`.

### Track B: Cloud & Self-Hosted Deployment Guides (`contrib-deploy-guide`)

Document verified, reproducible deployment recipes for static hosting or single-admin self-hosted servers (`PSB_RUNTIME_MODE=server`) under `docs/dev/deployment/<platform-slug>.md`.

Two deployment sub-tracks:

| Sub-Track | Target Platforms | Core Focus |
| --- | --- | --- |
| **Pure Static Hosting** (`dist/<locale>/`) | Cloudflare Pages, GitHub Pages, Tencent Cloud COS/EdgeOne, Alibaba Cloud OSS, Huawei Cloud OBS, Baidu Cloud BOS | Clean URL routing, immutable caching for `/assets/*`, `no-cache` for HTML, zero-404 sub-routes |
| **Self-Hosted Server** (`PSB_RUNTIME_MODE=server`) | Docker + Caddy/Nginx on Tencent Cloud Lighthouse, Alibaba Cloud ECS, Huawei Cloud HECS, personal VPS/NAS | HTTPS TLS, SSE `/api/events`, 4 MiB chunked uploads (`client_max_body_size` / `max_size`), `PSB_WEB_ROOT` atomic publishing, `.tar.gz` backup & restore |

- **Automated workflow**: Load `.github/skills/contrib-deploy-guide/SKILL.md` to follow the 6-section template, complete the 6-item functional verification checklist and strict secret/IP/GPS sanitization check, and sync `docs/README.md` via `node scripts/check-agent-docs.mjs --write-index` + `pnpm docs:check`.

### Track C: Official Showcase Sites (`contrib-showcase-site`)

Build and submit real photography portfolio showcase sites created authentically with Light Studio.

- **Quality & privacy bar**: Must be built and exported directly via `psb build` + `psb check --level publish` (zero blocking diagnostics; never hand-edit generated HTML to fake compliance). All photographs must be original works owned by the contributor or clearly licensed CC0 with no portrait-privacy disputes, `location: null` (zero EXIF GPS coordinates), and zero external network requests. Capture desktop (`1440x900`) and mobile (`390x844`) screenshots from the real exported `dist/` output.
- **Automated workflow**: Load `.github/skills/contrib-showcase-site/SKILL.md` before packaging and submitting your PR.
- **How to propose / claim (Track C)**: Open a **Showcase Proposal** issue from the issue form (or comment on an existing showcase discussion thread) with your proposed theme/genre and official style family (`swiss-editorial` or `soft-minimal`). Before submitting your PR, include the `psb check --level publish` output and desktop/mobile screenshots as described in the skill.

## 3. Claiming Tasks via GitHub Issues

To avoid duplicated effort across contributors:

1. Browse open issues tagged `good first issue` or `help wanted`, or open a proposal issue (use the **Showcase Proposal** template for Track C, or a short proposal for other tracks if none fits).
2. Leave a brief comment on the issue before starting work (for example, `"I'd like to take this — targeting <platform/block/showcase theme>"`).
3. Keep each PR focused on one block, one deployment guide, or one showcase entry, and follow [CONTRIBUTING.md](../../CONTRIBUTING.md) and [`.github/pull_request_template.md`](../../.github/pull_request_template.md).

---

<a id="简体中文"></a>

# Light Studio（光影工坊）开源贡献赛道指南

除了核心包与桌面壳开发外，**Light Studio（光影工坊）** 欢迎来自世界各地的开源贡献者参与以下三大低门槛、高价值贡献赛道。每条赛道都配备了自动化校验脚本与 `.github/skills/` 协作者技能卡，方便你或你的 AI 编程助手快速上手。

## 1. 30 秒本地沙盒体验

认领任何任务前，建议先用仓库内置的 8 张真实样片一键拉起体验站点：

```bash
pnpm demo:prepare --reset
pnpm studio --project tests/.tmp/demo-site
```

## 2. 三大贡献赛道

### 赛道一：官方风格板块视觉与交互精修（`contrib-block-polish`）

精修 `apps/site-runtime/style-families/<swiss-editorial|soft-minimal>/blocks/<blockId>/<version>/` 既有官方板块的排版节奏、间距、对比度、深浅双底色适配与移动端响应式表现。

- **硬约束**：不破坏 `block.json` 既有必填插槽与能力契约、不引入远程字体或 CDN、保持零 `'unsafe-inline'`、尊重照片原比例、确保 `1440×900` 与 `390×844` 双视口零横向溢出。
- **自动化技能卡**：加载 `.github/skills/contrib-block-polish/SKILL.md`，改完后按三步曲重截深浅 `.webp` 缩略图、刷新三级指纹（`node scripts/refresh-block-digests.mjs --family all`）并跑通 `pnpm check`。

### 赛道二：多云平台静态托管与自托管实测指南（`contrib-deploy-guide`）

基于真实环境实测，将各云厂商或托管平台的上线步骤沉淀为 `docs/dev/deployment/<platform-slug>.md` 标准文档。

双子赛道核对重点：

| 子赛道 | 常见平台 | 实测关注点 |
| --- | --- | --- |
| **纯静态托管**（导出 `dist/<locale>/`） | 腾讯云 COS/EdgeOne、阿里云 OSS、华为云 OBS、百度云 BOS、Cloudflare Pages、GitHub Pages | 默认索引页与子路由刷新不 404、`/assets/*` 长期缓存、HTML 协商缓存 |
| **服务器自托管**（`PSB_RUNTIME_MODE=server`） | Docker + Caddy/Nginx（腾讯云轻量云、阿里云 ECS、华为云云耀、个人 VPS/NAS） | HTTPS 证书、SSE `/api/events` 零缓冲、分片上传体积上限、`.tar.gz` 备份与恢复 |

- **自动化技能卡**：加载 `.github/skills/contrib-deploy-guide/SKILL.md`，按固定 6 节模板、6 项必测验收表及隐私脱敏自检清单（严禁残留真实公网 IP、AK/SK、密码或含 GPS 照片）完成编写，并运行 `node scripts/check-agent-docs.mjs --write-index` 与 `pnpm docs:check`。

### 赛道三：官方示例摄影站投稿（`contrib-showcase-site`）

使用 Light Studio 真实编排、校验并导出完整的示例摄影作品站，展示不同风格族与搭配组合在实际作品集中的呈现效果。

- **真实性与版权底线**：必须通过真实构建与 `psb check --level publish` 零阻塞导出（严禁手改导出 HTML 假冒）；照片须为贡献者原创授权或明确 CC0 免版权且无肖像隐私争议；强校验 `location: null`（零 GPS 残留）与零外网请求；请从真实导出的 `dist/` 产物截取桌面端（`1440x900`）与移动端（`390x844`）截图。
- **自动化技能卡**：加载 `.github/skills/contrib-showcase-site/SKILL.md` 完成自检与提交流程。
- **如何提案/认领（赛道三）**：请使用 Issue 表单中新建 **Showcase Proposal / 示例站投稿提案**（或在既有讨论串下留言），写清拟投稿的题材/主题与官方风格族（`swiss-editorial` 或 `soft-minimal`）。提交 PR 前请按技能卡要求附上 `psb check --level publish` 输出以及桌面端/移动端截图。

## 3. 通过 GitHub Issues 认领任务

为避免不同贡献者重复劳动：

1. 先查看带有 `good first issue` 或 `help wanted` 标签的 Issue（若没有合适 Issue，可新建提案 Issue：赛道三请使用 **Showcase Proposal** 模板，其余赛道可先发简短提案）。
2. 在对应 Issue 下留一条简短认领留言后即可开分支开发（例如：“I'd like to take this — targeting <platform/block/showcase theme>”）。
3. 每次 PR 专注一个板块、一篇部署指南或一个示例站，并按 [CONTRIBUTING.zh-CN.md](../../CONTRIBUTING.zh-CN.md) 与 [`.github/pull_request_template.md`](../../.github/pull_request_template.md) 完成门禁验证。
