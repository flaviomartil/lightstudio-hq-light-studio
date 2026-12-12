---
title: 华为云 OBS 部署指南（huawei-obs）
summary: 静态赛道：OBS 静态网站托管承载 dist/<locale>/，含并行上传与缓存元数据
status: living
updated: 2026-12-12
sources:
  - docs/specs/build-output.md
  - docs/dev/hosting-exits.md
  - .github/skills/contrib-deploy-guide/SKILL.md
---

# 华为云 OBS 部署指南（huawei-obs）

> 本指南按 [contrib-deploy-guide 技能卡](../../../.github/skills/contrib-deploy-guide/SKILL.md) 的固定 6 节结构编写。所有 IP 与域名均为示例（`203.0.113.10`、`photos.example.com`），不得替换为真实值后提交。

## 1. 适用赛道与定位（Track & Scope）

纯静态托管（Pure Static Hosting，`dist/<locale>/`）：只上传 Light Studio 导出的静态产物，平台无服务端运行时、无数据库、无登录接口。页面一律为 `<slug>/index.html` 形态（见 [构建产物与指纹](../../specs/build-output.md) §2），站内链接默认相对路径，或按 `project.json` 的 `site.basePath` 生成；因此托管在根域名或子路径均可，但子路径必须在构建前写好 `basePath`（见第 3 节）。每种启用语言是一份独立的 `<locale>/` 目录（如 `dist/zh-CN/`、`dist/en/`），逐语言上传。

## 2. 前置准备与预估成本（Prerequisites & Estimated Cost）

- 一个华为云账号并完成实名认证；OBS 桶地域按目标访客就近选择，大陆地域绑定域名对外访问需先完成 ICP 备案。
- 本机可用 OBS Browser+ 或控制台批量上传，二者产物相同。

- 本机已能构建出 `dist/`（`psb build` 成功，`dist/<locale>/site-manifest.json` 存在）；`.preview/`、`.staging/`、`.trash/` 不上传。
- 一个示例域名 `photos.example.com` 的 DNS 解析权（如需绑自定义域名）；仅用平台默认域名时可跳过。
- 成本口径：静态文件量级通常为几十到几百 MB，优先用平台免费层或按量计费的存储与流量，具体单价以各平台控制台当日公布为准，本文不写死金额。

## 3. 分步实操配置（Step-by-Step Setup）

1. `psb build` 后在 OBS 控制台建桶：区域就近选，访问策略对静态网站场景设为公共读；在「桶属性 -> 静态网站托管」中启用，默认首页设为 `index.html`，错误文档可留空或指向已有语言首页（多语言时不建议用错误文档回落首页，以免掩盖真实 404）。
2. 上传 `dist/` 内容：用并行上传整文件夹同步到桶根，桶根应直接看到 `<locale>/` 目录；不要上传 `.preview/` 等点目录。
3. 缓存元数据：对 `/assets/` 前缀对象设置 `Cache-Control: public, max-age=31536000, immutable`，HTML 对象设 `no-cache`（对象详情的元数据编辑可批量处理）；若 OBS 前套 CDN，CDN 缓存规则按同样口径收窄到 `/assets/*` 路径。
4. 绑定域名与 HTTPS：在 OBS 控制台把自定义域名 `photos.example.com` 绑到桶并完成 DNS 解析验证，在域名管理处配置 HTTPS 证书；大陆地域先完成备案再对外发布。
5. 按上方验收命令核对。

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

- 网站端点访问返回 `403`：多为桶策略非公共读或误用普通访问端点；静态网站必须走网站端点。
- 子路由 `404`：默认首页没设 `index.html`、或整目录上传时多套一层；桶根应直接出现 `<locale>/`。
- 大量小文件上传后零星破图：并行上传中途失败漏传了部分 `assets/` 对象，按文件夹重新同步一遍并抽查 manifest 清单内文件齐全。
- 改版后旧 HTML 被缓存：确认 HTML 对象 `Cache-Control` 是 `no-cache` 而非被 CDN 默认规则长缓存。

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
