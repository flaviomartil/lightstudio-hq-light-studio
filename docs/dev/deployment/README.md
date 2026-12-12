---
title: 多云部署指南索引（deployment）
summary: Light Studio 云部署配方索引：纯静态托管与自托管两赛道 11 篇平台指南的入口与实测状态口径
status: living
updated: 2026-12-12
sources:
  - docs/specs/build-output.md
  - docs/dev/hosting-exits.md
  - .github/skills/contrib-deploy-guide/SKILL.md
---

# 多云部署指南索引（deployment）

> 本目录沉淀已按固定模板编写的部署配方。背景口径以 [托管出口指引](../hosting-exits.md) 与 [构建产物与指纹](../../specs/build-output.md) 为准；模板与脱敏清单以 [contrib-deploy-guide 技能卡](../../../.github/skills/contrib-deploy-guide/SKILL.md) 为准。认领新平台或实测打勾的流程见 [贡献赛道指南](../../contributing/ways-to-contribute.md)。

## 双赛道一览

| 子赛道 | 适用产物 | 入口 |
| --- | --- | --- |
| 纯静态托管 | `dist/<locale>/` 静态产物，无服务端运行时 | 下表「纯静态」各篇 |
| 自托管 Web Studio | `PSB_RUNTIME_MODE=server`，Docker + Caddy/Nginx 反向代理 | 下表「自托管」各篇 |

## 平台指南清单

| 指南 | 赛道 | 实测状态 |
| --- | --- | --- |
| [Cloudflare Pages](cloudflare-pages.md) | 纯静态 | 待真实账号部署后逐项打勾（步骤已按仓库配置核对） |
| [GitHub Pages](github-pages.md) | 纯静态 | 待真实账号部署后逐项打勾（步骤已按仓库配置核对） |
| [腾讯云 COS / EdgeOne](tencent-cos-edgeone.md) | 纯静态 | 待真实账号部署后逐项打勾（步骤已按仓库配置核对） |
| [阿里云 OSS](alibaba-oss.md) | 纯静态 | 待真实账号部署后逐项打勾（步骤已按仓库配置核对） |
| [华为云 OBS](huawei-obs.md) | 纯静态 | 待真实账号部署后逐项打勾（步骤已按仓库配置核对） |
| [百度云 BOS](baidu-bos.md) | 纯静态 | 待真实账号部署后逐项打勾（步骤已按仓库配置核对） |
| [腾讯云轻量服务器 + Docker](tencent-lighthouse-docker.md) | 自托管 | 待真实账号部署后逐项打勾（步骤已按仓库配置核对） |
| [阿里云 ECS + Docker](alibaba-ecs-docker.md) | 自托管 | 待真实账号部署后逐项打勾（步骤已按仓库配置核对） |
| [华为云云耀 HECS + Docker](huawei-hecs-docker.md) | 自托管 | 待真实账号部署后逐项打勾（步骤已按仓库配置核对） |
| [个人 VPS / NAS + Docker + Caddy](caddy-docker-vps.md) | 自托管 | 待真实账号部署后逐项打勾（步骤已按仓库配置核对） |
| [个人 VPS / NAS + Docker + Nginx](nginx-docker-vps.md) | 自托管 | 待真实账号部署后逐项打勾（步骤已按仓库配置核对） |

说明：表中「待真实账号部署后逐项打勾」指每篇第 4 节 6 项验收须由部署者在真实平台执行后打勾，未打勾前不得宣称该平台已实测通过；私有与口令类配置一律用示例值（`203.0.113.10`、`photos.example.com`），禁止回填真实公网 IP、域名、AK/SK 或初始化码。

## 新增一篇指南

1. 从 [contrib-deploy-guide 技能卡](../../../.github/skills/contrib-deploy-guide/SKILL.md) 复制 6 节结构与 frontmatter（`title`、`summary`、`status: living`、`updated`、`sources`）。
2. 在真实平台部署并逐项打勾第 4 节；在第 6 节确认无真实 IP、个人域名、密钥、初始化码与含 GPS 照片。
3. 运行 `node scripts/check-agent-docs.mjs --write-index` 刷新 `docs/README.md`，再跑 `pnpm docs:check` 与 `pnpm format:check`。
4. 每篇 PR 只写一个平台。
