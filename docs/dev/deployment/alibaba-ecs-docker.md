---
title: 阿里云 ECS + Docker 部署指南（alibaba-ecs-docker）
summary: 自托管赛道：阿里云 ECS 上以 Docker Compose + Nginx 运行 server 模式单人后台，含安全组放通
status: living
updated: 2026-12-12
sources:
  - docs/specs/build-output.md
  - docs/dev/hosting-exits.md
  - deploy/docker-compose.yml
  - deploy/docker-compose.caddy.yml
  - deploy/.env.example
  - .github/skills/contrib-deploy-guide/SKILL.md
---

# 阿里云 ECS + Docker 部署指南（alibaba-ecs-docker）

> 本指南按 [contrib-deploy-guide 技能卡](../../../.github/skills/contrib-deploy-guide/SKILL.md) 的固定 6 节结构编写。所有 IP 与域名均为示例（`203.0.113.10`、`photos.example.com`），不得替换为真实值后提交。服务编排以仓库 [deploy/](../../../deploy/README.md) 目录为准，本文只写平台差异步。

## 1. 适用赛道与定位（Track & Scope）

自托管 Web Studio（Self-Hosted Web Studio，`PSB_RUNTIME_MODE=server`）：单人站长后台与公开站同域部署，Docker Compose 编排 `psb-studio` 容器与 Nginx 反向代理（`deploy/docker-compose.yml` / `deploy/docker-compose.caddy.yml`）。公开站 `/` 由代理只读托管原子发布目录 `PSB_WEB_ROOT/current`，管理台在 `/admin/`，接口在 `/api/`，实时事件流为 `/api/events`。目标系统为装有 Docker 的 Linux 主机（示例以 Ubuntu LTS 命令为准）；内存下限参考见第 2 节。

## 2. 前置准备与预估成本（Prerequisites & Estimated Cost）

- 一台阿里云 ECS，入门规格约 2 vCPU、2~4 GiB 内存、40 GiB 起云盘即够单人站长使用（原片总量大时加大数据盘），按量或包年包月均可。
- 安全组入方向放通 TCP `80/443`，其余端口不对外开放；`4318` 只走本机回环。
- 域名解析权与备案注意：实例在中国内地地域且要以域名对外提供网站服务时，域名需先完成 ICP 备案；境外地域实例无此要求，访问延迟按地域特性自选。

- 一台已装 Docker 与 Docker Compose v2 的云服务器或个人 VPS/NAS；服务端至少预留 2 GiB 系统安全余量（仓库 `.env.example` 对存储配额未填时的兜底检查），照片库较大时按原片总量预留磁盘。
- 一个已把 A 记录指向服务器的域名（示例 `photos.example.com` 指向文档 IP `203.0.113.10`）；HTTPS 证书由所选代理方案签发或挂载（见第 3 节）。
- 成本口径：入门规格（约 2 vCPU、2~4 GiB 内存、40 GiB 起磁盘）通常为按月数十元量级，各云厂商与续费价以控制台当日公布为准，本文不写死金额。流量为单人后台 + 公开摄影站，按服务器带宽或流量包计。

## 3. 分步实操配置（Step-by-Step Setup）

1. 开机与网络：选 Ubuntu LTS 镜像开机，在ECS 安全组入方向放通 TCP `80`、`443`（仅预留数据卷快照权限按需保留，其余端口不对公网开放；`4318` 服务只监听本机回环，见 `deploy/docker-compose.yml` 的 `127.0.0.1:4318` 映射）。
2. 装 Docker：

   ```bash
   curl -fsSL https://get.docker.com | sh
   docker compose version
   ```

3. 域名解析：把 `photos.example.com` 的 A 记录指向服务器公网 IP（示例用文档 IP `203.0.113.10`，填真实解析时只在 DNS 控制台操作，禁止把真实 IP 写回仓库）。

平台差异步：ECS 创建向导选 Ubuntu LTS 公共镜像；若走 Nginx 方案（自带证书），在 ECS 上用 Certbot 按 `deploy/nginx.conf` 的 ACME 路径签发证书并映射到 `deploy/certs/`。

代码与配置部分（各平台相同，直接复用仓库 `deploy/`）：

1. 拉代码并准备环境变量：

   ```bash
   cp deploy/.env.example deploy/.env
   ```

   把 `PSB_ADMIN_ORIGIN` 改为你的实际 HTTPS 源（如 `https://photos.example.com`，与代理绑定的域名逐字一致），`PSB_SETUP_CODE` 换成自创随机码（只写本机 `.env`，禁止提交入库）；其余默认项保持（`PSB_KEEP_RELEASES=3` 保留最近 3 版、`PSB_MAX_UPLOAD_FILE_BYTES=104857600` 单图 100 MiB 上限）。

2. 自带证书方案：把域名 `photos.example.com` 换成你的实际域名（`deploy/nginx.conf` 共两处 server_name 与证书路径），证书放到 `deploy/certs/`（路径须与 `ssl_certificate` 一致）；示例已设 `client_max_body_size 16m`、`proxy_buffering off`（SSE）与 `/assets/*` 强缓存（`deploy/docker-compose.yml`）。HTTP 到 HTTPS 的跳转与 ACME 路径已在示例 server 块内写好，证书可用 Certbot 按该路径签发

3. 启动与首次设密：

   ```bash
   docker compose -f deploy/docker-compose.yml up -d --build
   ```

   浏览器打开 `https://photos.example.com/admin/`，输入 `.env` 中的 `PSB_SETUP_CODE` 与站长密码完成首次初始化（`PSB_SETUP_CODE` 留空时服务端会在启动日志打印一次性随机码）；初始化成功后 `/api/auth/setup` 永久关闭，密码哈希与签名密钥保存在项目卷 `.studio/`，备份恢复时不得覆盖该目录。

4. 日常入口：发布经 `staging -> verify -> atomic symlink swap` 更新 `PSB_WEB_ROOT/current`，可在发布面板回退上一版；「设置」页可下载完整项目 `.tar.gz` 备份，或在空实例登录引导页上传备份包恢复（流程见 [deploy/README](../../../deploy/README.md)）。

验收用命令（替换域名后执行）：

```bash
curl -I https://photos.example.com/zh-CN/
curl -I https://photos.example.com/api/health
```

## 4. 6 项必测验收打勾表（6-Point Verification Checklist）

下表须在真实服务器部署后逐项执行并打勾；未打勾前本指南视为「步骤已按仓库配置核对、待真实服务器验收」，不得宣称已实测通过。

- [ ] 首页与子路由直达刷新不返回 `404`（公开站根路径由反向代理只读托管 `PSB_WEB_ROOT/current`，直开 `/about/` 后按 F5 仍正常）
- [ ] 4 个站点语言（`zh-CN` / `en` 等实际启用语言）逐个切换无破图、无相对资源 404
- [ ] 高清 WebP/AVIF 派生图加载正常且缓存头符合预期（`/assets/*` 为 `public, max-age=31536000, immutable`，HTML 为 `no-cache`，以 `curl -I` 实测为准）
- [ ] HTTPS 全程可用，管理台登录 Cookie（`HttpOnly`、`SameSite=Lax`、`Secure`）刷新后持久（保持浏览器登录态重进 `/admin/` 不被踢回登录页）
- [ ] 大文件分片上传成功：RAW/HEIC 以 `4 MiB` 分片上传、单文件最大 `100 MiB` 不触发 `413` / `client_max_body_size` / 代理请求体上限
- [ ] 完整项目 `.tar.gz` 备份下载与 3 步恢复往返成功（备份包在新空实例或同实例覆盖恢复后项目可打开）

## 5. 常见报错与排障（Troubleshooting）

- **`413 Request Entity Too Large` / 上传中断**：分片大小为 `4 MiB`，代理单分片上限必须高于该值。仓库默认 Nginx 为 `client_max_body_size 16m`（`deploy/nginx.conf`）、Caddy 为 `request_body max_size 16MB`（`deploy/Caddyfile.example`），不要改小；若在代理外还套了云厂商 WAF/负载均衡，其请求体上限也要一并核对。
- **SSE 进度长时间不更新**：`/api/events` 必须关响应缓冲。仓库 Nginx 用 `proxy_buffering off`、Caddy 用 `flush_interval -1`，自改代理配置时这两处不得删改；中间层 CDN/WAF 不要缓存该路径。
- **子路由 `/zh/about/` 刷新 `404`**：公开站只读根是 `PSB_WEB_ROOT/current`；检查发布面板是否已成功发布、代理 `root` 是否指向该目录、语言目录是否已进当前发布。不要把代理根指到项目工作区或 `.preview/`。
- **登录后反复跳回登录页**：管理台必须走 HTTPS 且 `PSB_ADMIN_ORIGIN` 与浏览器实际源逐字一致（协议、域名、端口）；Cookie 带 `Secure` 时纯 HTTP 访问必然不持久，先修证书与 Origin 再排查账号。
- **`PSB_SETUP_CODE` 校验失败**：确认编辑的是本次启动所用的 `deploy/.env` 且已重启容器；初始化完成后该接口永久关闭，忘记密码走 `server-password.mjs reset-password`（会吊销全部会话，见 [deploy/README](../../../deploy/README.md)），不要反复猜码。

## 6. 隐私与安全脱敏核对（Sanitization Confirmation）

- [x] 无真实公网 IP：示例一律使用 RFC 5737 文档 IP `203.0.113.10`
- [x] 无真实个人域名：示例一律使用 `photos.example.com`
- [x] 无 `AccessKey` / `SecretKey` / API Token / SSH 私钥
- [x] 无真实 `PSB_SETUP_CODE`、管理员密码、`PSB_INIT_PASSWORD_HASH` 或会话 Cookie
- [x] 无未脱敏照片与 EXIF GPS 坐标（本文无截图；如后续补截图，须先确认照片 `location: null` 且无定位元数据）

- `.env`、TLS 私钥、密码哈希只留服务器本机；任何截图若露控制台，都不得包含公网 IP、用户名、实例 ID 与项目路径。
- 备份包 `.tar.gz` 含原片与 `.git` 历史，只存自有加密介质，外发前先确认不含未公开作品。
