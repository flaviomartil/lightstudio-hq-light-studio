---
title: Cloudflare Pages 部署指南（cloudflare-pages）
summary: 静态赛道：把 dist/<locale>/ 产物直传 Cloudflare Pages，用 _headers 落实 /assets/* immutable 与 HTML no-cache
status: living
updated: 2026-12-12
sources:
  - docs/specs/build-output.md
  - docs/dev/hosting-exits.md
  - .github/skills/contrib-deploy-guide/SKILL.md
---

# Cloudflare Pages 部署指南（cloudflare-pages）

> 本指南按 [contrib-deploy-guide 技能卡](../../../.github/skills/contrib-deploy-guide/SKILL.md) 的固定 6 节结构编写。所有 IP 与域名均为示例（`203.0.113.10`、`photos.example.com`），不得替换为真实值后提交。

## 1. 适用赛道与定位（Track & Scope）

纯静态托管（Pure Static Hosting，`dist/<locale>/`）：只上传 Light Studio 导出的静态产物，平台无服务端运行时、无数据库、无登录接口。页面一律为 `<slug>/index.html` 形态（见 [构建产物与指纹](../../specs/build-output.md) §2），站内链接默认相对路径，或按 `project.json` 的 `site.basePath` 生成；因此托管在根域名或子路径均可，但子路径必须在构建前写好 `basePath`（见第 3 节）。每种启用语言是一份独立的 `<locale>/` 目录（如 `dist/zh-CN/`、`dist/en/`），逐语言上传。

## 2. 前置准备与预估成本（Prerequisites & Estimated Cost）

- 一个托管在 Cloudflare 的域名（示例 `photos.example.com` 绑到 Pages 项目）或仅用 `*.pages.dev` 默认域名；账号开启 Pages 权限即可，绑自定义域名时按控制台向导添加 DNS 记录。
- 本机可用 Dashboard 直传或 `wrangler` CLI 部署；两种方式产物相同，CLI 仅为把直传动作脚本化。

- 本机已能构建出 `dist/`（`psb build` 成功，`dist/<locale>/site-manifest.json` 存在）；`.preview/`、`.staging/`、`.trash/` 不上传。
- 一个示例域名 `photos.example.com` 的 DNS 解析权（如需绑自定义域名）；仅用平台默认域名时可跳过。
- 成本口径：静态文件量级通常为几十到几百 MB，优先用平台免费层或按量计费的存储与流量，具体单价以各平台控制台当日公布为准，本文不写死金额。

## 3. 分步实操配置（Step-by-Step Setup）

1. 在项目目录构建：`psb build` 后确认 `dist/<locale>/` 齐全。
2. 准备缓存头文件：在上传根目录（与 `<locale>/` 同级）放 `_headers`，内容为：

   ```text
   /assets/*
     Cache-Control: public, max-age=31536000, immutable
   /*
     Cache-Control: no-cache
   ```

3. 创建 Pages 项目：Cloudflare Dashboard 进入 Workers & Pages，选「Upload assets」直传 `dist/` 内容压缩包（或在本机执行 `npx wrangler pages deploy dist` 并按提示选项目）；框架预设选「无框架 / Static」，不要让平台再构建，产物已在本地构建完成。
4. 绑域名与 HTTPS：Custom domains 添加 `photos.example.com` 并按向导完成 DNS 验证，HTTPS 由平台签发；仅用默认域名时分享给访客的地址为 `https://<项目名>.pages.dev/<locale>/`。
5. 按上方验收用 `curl -I` 核对 `/assets/*` 与 HTML 两类响应头，再去第 4 节打勾。

通用上传纪律（各平台相同，先读再操作）：

1. 上传的是 `dist/` 的**内容**（桶根或站点根下直接能看到 `<locale>/` 目录），不是把 `dist` 这层文件夹本身再套一层。
2. 缓存策略与仓库自托管配置同口径：`/assets/*`（内容寻址的 WebP/AVIF 派生图）长缓存 `public, max-age=31536000, immutable`；HTML 页 `no-cache`，保证改版后访客立即看到新版。各平台的写法见下方平台步骤。
3. 在本机先跑发布检查再上传：`psb check --level publish` 无阻塞后构建；不要手工改导出 HTML 冒充构建产物。

验收用命令（替换为你的实际域名后在本机执行，前提是已完成下方平台配置）：

```bash
curl -I https://photos.example.com/zh-CN/
curl -I https://photos.example.com/zh-CN/about/
curl -I https://photos.example.com/zh-CN/assets/<sha12>-1440.webp
```

## 4. 6 项必测验收打勾表（6-Point Verification Checklist）

下表须在真实平台部署后逐项执行并打勾；未打勾前本指南视为「步骤已按平台控制台核对、待真实账号验收」，不得宣称已实测通过。

- [ ] 首页与子路由直达刷新不返回 `404`（浏览器直开 `https://photos.example.com/<locale>/about/` 后按 F5 仍正常）
- [ ] 4 个站点语言（`zh-CN` / `en` 等实际启用语言）逐个切换无破图、无相对资源 404
- [ ] 高清 WebP/AVIF 派生图加载正常且缓存头符合预期（`/assets/*` 为 `public, max-age=31536000, immutable`，HTML 为 `no-cache`，以 `curl -I` 实测为准）
- [ ] 纯静态赛道不适用：无登录 Cookie 持久化项（self-hosted only）
- [ ] 纯静态赛道不适用：无分片上传项（self-hosted only）
- [ ] 纯静态赛道不适用：无 `.tar.gz` 备份恢复项（self-hosted only）

## 5. 常见报错与排障（Troubleshooting）

- 子路由直达后 Cloudflare 返回 404 页：先确认直达路径在产物内真实存在 `<slug>/index.html`；不要加全局 SPA 回落规则把所有路径都指回语言首页，那会掩盖真实的移动旧地址页。
- 缓存头未生效：`_headers` 必须位于上传根且与 `<locale>/` 同级，生效也要先用 `curl -I` 实测；若 `/assets/*` 命中 `/*` 的 `no-cache` 而非强缓存，收窄 `/*` 规则为 HTML 路径并重新部署。
- 部署后图片 404：多为上传时多套一层 `dist/`，站点根应直接看到 `<locale>/` 与 `_headers` 两项。
- 国内访问慢或不稳：Cloudflare 默认节点对中国大陆的连通性属平台特性，介意时改用国内对象存储静态托管或自托管赛道，本文不承诺加速效果。

- **子路由刷新 `404`**：多为默认首页没设为 `index.html`、上传多套了一层目录、或子路径部署时漏设 `site.basePath`。依次核对：桶根/站点根能直接看到 `<locale>/`；直达 URL 拼写与产物内 `<slug>/index.html` 一致；子路径部署必须在构建前设 `basePath` 并重新构建，只改配置不重构建不生效（[托管出口指引](../hosting-exits.md) ③）。
- **HTML 被强缓存、改版不更新**：HTML 响应头应为 `no-cache`；若平台 CDN/缓存规则把 HTML 也设成长缓存，按第 3 节平台步骤把规则收窄到 `/assets/*`。
- **图片 404 或破图**：优先检查是否只传了 `index.html` 单文件；页面依赖整棵 `<locale>/assets/`，且文件名是内容寻址的 `<sha12>-<w>.webp|avif`，本地改名即全站破图。
- **根路径打开是目录列表或 404**：`dist/` 根没有总首页，入口是 `/<locale>/`；若平台支持默认文档重定向，可把根路径导向默认语言目录，但不得因此改动语言目录内部相对链接结构。

## 6. 隐私与安全脱敏核对（Sanitization Confirmation）

- [x] 无真实公网 IP：示例一律使用 RFC 5737 文档 IP `203.0.113.10`
- [x] 无真实个人域名：示例一律使用 `photos.example.com`
- [x] 无 `AccessKey` / `SecretKey` / API Token / SSH 私钥
- [x] 无真实 `PSB_SETUP_CODE`、管理员密码、`PSB_INIT_PASSWORD_HASH` 或会话 Cookie
- [x] 无未脱敏照片与 EXIF GPS 坐标（本文无截图；如后续补截图，须先确认照片 `location: null` 且无定位元数据）

- 本指南仅描述上传与配置步骤，不含账号凭证；平台 API 密钥如需在本机使用，一律走本机环境变量或密钥管理工具，禁止写入仓库、截图或聊天记录。
