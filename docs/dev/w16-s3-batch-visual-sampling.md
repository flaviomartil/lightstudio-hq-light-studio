---
title: W16 S3 批量代表性视觉抽样 B2（有限样本）
summary: block-review 视觉命令 3/3 通过；101 块中仅 2 块完成真实像素配对（ratio 0），其余类别以只读结构扫描或结构化拒收证据登记，非 101 项视觉验收、非人工评审
status: living
updated: 2026-11-04
sources:
  - tests/visual/block-pairing.spec.ts
  - tests/visual/support/review-only-source.ts
  - tests/visual/support/adapter-runtime.ts
  - tests/configs/playwright.visual.config.ts
  - docs/dev/w16-s3-adaptation-a1.json
  - docs/dev/w16-s3-adaptation-a2.json
  - docs/dev/w16-s3-adaptation-a3.json
  - docs/dev/w16-s2-script-findings.json
  - docs/dev/w16-s2-font-inventory.json
  - docs/dev/w16-s3-evidence.md
---

# W16 S3 批量代表性视觉抽样 B2（有限样本）

## 1. 范围与结论

**本文件是有限代表性抽样，不是 101 项视觉验收。** 101 块中只有 2 块（`fp-new-25`、`wf-old-03`）
走完了「原稿 ↔ 适配稿」真实像素配对（`pixelDiffRatio = 0`）；其余板块只登记只读结构扫描或
`rejection.json` 结构化证据，视觉状态写为 `visually-pending` / `rejected-structural-evidence`。
自动像素配对不等于人工视觉验收，也不等于生产视觉通过。

执行基线：工作树 `E:\project\code\Photography\w16-s3-block-adaptation`，detached HEAD
`ef29e08`（`ef29e08581c124ae2ff48f40c2bfced289c624a0`）。本轮未改测试、未改基线、未改
`design-exports` / `block-drafts` / `block-adapted` / 分片 JSON / `family.json`，未执行
`script.mjs`，未联网，未下载字体，未提交。除本文件外未新增仓库文件（`test-results/` 为
Playwright 运行期产物，`.gitignore:32` 已忽略，本次通过的用例不落附件）。

规模：101 块 = 85 `adapted` + 16 `adaptation-rejected`；分片 a1 49（40/9）、a2 23（17/6）、
a3 29（28/1）。本文件实际抽样 15 块（9 适配 + 6 拒收），覆盖任务列出的 12 个类别。

## 2. 官方视觉命令与结果

命令（首轮按官方形式运行，不加参数）：

```bash
PSB_VISUAL_SCOPE=block-review pnpm test:visual
```

结果：**退出码 `0`**，`3 passed (5.4s)`，0 failed / 0 skipped / 0 flaky，1 worker。
`PSB_VISUAL_SCOPE=block-review` 只启用 `block-review` 项目（`playwright.visual.config.ts:117-128`），
不启动 Studio / 公开站 webServer，不分配端口。

| # | 用例（spec 行号） | 结果 | 耗时 | pixelDiffRatio | 门槛 | 附件 |
| --- | --- | --- | ---: | ---: | ---: | --- |
| 1 | `fp-new-25: 原稿与 AST 适配稿使用相同视口独立渲染`（`block-pairing.spec.ts:193`） | passed | 2515 ms | `0` | `0.002` | `fp-new-25-source-sha256.json` |
| 2 | `wf-old-03: 原稿与 AST 适配稿使用相同视口独立渲染`（`block-pairing.spec.ts:193`） | passed | 408 ms | `0` | `0.002` | `wf-old-03-source-sha256.json` |
| 3 | `双实例的 ID、绑定点、动画、变量和 computed style 不随调序或移除互扰`（`block-pairing.spec.ts:244`） | passed | 423 ms | 不适用（无截图） | — | — |

list reporter 不打印 diff 值，因此**未修改测试**，改用同一官方命令加 `--reporter=json` 把报告打到
stdout 再用 node 管道解析（退出码同为 `0`，`expected 3 / skipped 0 / unexpected 0 / flaky 0`，
duration 4093.694 ms；未落地任何报告文件）。附件内容（原文摘录）：

```json
{
  "sample": "fp-new-25",
  "sourceSha256": {
    "html": "9a6b6d069a007dbe5a4ce17199029a221656a9b5fcd1c59cb9b772b4838f7328",
    "css": "3972c806768138c376e19c327473de14f9fdfd720217b82fe02fdad4d85671d7",
    "script": "cc9c023f3b83fa5f849c5e2dc7cdf55e2b67456b5be16828bbd192268309db02"
  },
  "adaptedSha256": {
    "html": "7cffa5b39b2cd1d8fb82b64c248d5caf603055083ae70e35eb55ff8484128168",
    "css": "2f9f1abb27e62867d35a7c7098a8729a660922c8cd7cd2364b9da255b69b4c4d"
  },
  "viewport": { "width": 1366, "height": 900, "deviceScaleFactor": 1 },
  "fontStatus": "unknown",
  "scriptLoaded": false,
  "pixelDiffRatio": 0,
  "maxDiffPixelRatio": 0.002,
  "manualReview": "not performed in automation; source license/font evidence remains unknown"
}
```

`pixelDiffRatio` 的实现是逐像素严格相等计数（`block-pairing.spec.ts:172-189`，通道差 `> 0` 即算
不同），再除以视口总像素；`0` 表示 1366×900 视口内没有任何一个像素不同。第 3 例没有截图，只断言
三种场景（双实例正序 / 倒序 / 单实例 + 中性骨架）的 computed style 快照逐字相等、ID/ARIA/clip-path
绑定各 1、重复 `id` 为 0（`block-pairing.spec.ts:277-331`）。

## 3. 抽样覆盖表（12 类 → 代表板块）

| 类别 | 代表板块 | 证据类型 | 状态 | 只读统计依据 |
| --- | --- | --- | --- | --- |
| 新导出稿（`fp-new-*`） | `fp-new-25` | 视觉配对 | visually-sampled | `fp-new-*` 49 块（40 adapted / 9 rejected） |
| 旧导出稿（`fp-old-*` / `wf-old-*`） | `wf-old-03`（视觉）、`fp-old-17`（结构） | 视觉配对 + 结构扫描 | visually-sampled | `fp-old-*` 15 块（9/6）；`wf-old-*` 16 块（16/0） |
| waterfall 类 | `wf-old-03`（视觉）、`wf-old-10-mosaic`（结构） | 视觉配对 + 结构扫描 | visually-sampled | waterfall 16/16 adapted，0 拒收 |
| headline/feature 类（`hl-new-*`） | `hl-new-50`（结构）、`fp-new-25`（feature，视觉） | 结构扫描 + 视觉配对 | visually-pending（`hl-new-50`） | headline 21 块（20/1，唯一拒收 `hl-new-60`）；feature 64 块（49/15） |
| 含 Tailwind preflight 或 root/global selector | `fp-new-25`（适配成功）、`fp-new-15`（拒收） | 视觉配对 + 结构化拒收 | visually-sampled（`fp-new-25`） | 101/101 含 `html, :host`、`*`、`@layer`；`:root` 0/101；`position:fixed/sticky` 1/101（`fp-new-15`） |
| 含复杂 selector | `fp-new-06`、`fp-new-28` | 结构扫描 | visually-pending | 每块 8–20 个属性选择器、5 处 `:where()` / `:is()` / `:has()`、转义类名 23–207 个反斜杠、规则 91–283 条 |
| 含 ID/ARIA/SVG 引用 | `wf-old-03`（7 个 id，视觉）、`fp-new-25`（svg+id，视觉）、`wf-old-12`（aria，结构）、`fp-new-40`（svg，结构） | 视觉配对 + 结构扫描 | visually-sampled（前两者） | 17 块带 HTML `id`；`aria-*` 仅 `wf-old-12`（2 处 `aria-label`）；内联 `<svg>` 仅 3 块；`clipPath` / `url(#…)` 0/101 |
| 含动画或 CSS variable | `fp-new-25`（视觉）、`wf-old-10-mosaic`（结构） | 视觉配对 + 结构扫描 | visually-sampled（`fp-new-25`） | `@keyframes` 11/101（全部 adapted，全部改名前缀）；`var(--…)` 101/101；唯一自定义属性 54–60 个/块 |
| 含字体/icon | `fp-new-25`（视觉）、`wf-old-03`（视觉） | 视觉配对 + 字体清单 | visually-sampled | Space Grotesk 404 处 / 101 块；Material Symbols Outlined 87 处 / 67 块；`@font-face` 0、字体文件 0、许可 0 |
| 含脚本风险（12 块之一） | `fp-new-25`、`wf-old-03`（视觉）、`wf-old-12`（结构） | 视觉配对 + 脚本静态审计 | visually-sampled（前两者） | 12 块全部 adapted；`scriptLoaded=false`；0 网络 / 0 eval / 0 存储；12/12 全局 DOM 查询 |
| 适配成功项 | 85 块（明细表列 9 块） | 视觉配对 2 + 结构 7 | visually-sampled 2 / visually-pending 7 | 85/101 |
| 适配拒收项 | 16 块（明细表列 6 块） | 结构化拒收 | rejected-structural-evidence | 16/101（`html-reference` 15、`selector-global` 1） |

补充口径：**隔离 computed-style 证据只来自第 3 例的合成 fixture**（spec 内联构造的 `#root` / ARIA /
`clipPath` / `@keyframes` / `var()` / 中性骨架），它不绑定任何真实板块，不能记为某个板块已抽样；
真实板块的 CSS `#id`、`url(#…)`、`:root`、`@property`、`@font-face`、`@import` 分支在本批 101 份
档案中命中数为 0（见 §6、§9），只有单元测试覆盖。

## 4. 抽样明细表

`adaptedHtmlSha256` 取**批量产物** `apps/site-runtime/block-adapted/<id>/adaptation.json`
（instanceId = `w16s3-<id>`，与分片 JSON 一致）；两个视觉样本的测试附件用的是
`visual-<sample>` 实例，摘要不同，见 §9.1。

| blockId | partition | adaptationStatus | sourceHtmlSha256 | adaptedHtmlSha256 | fontStatus | scriptLoaded | provenanceStatus | licenseStatus | visualStatus | 证据路径 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `fp-new-25` | a1 | adapted | `9a6b6d069a007dbe5a4ce17199029a221656a9b5fcd1c59cb9b772b4838f7328` | `b5153d22577bb726ee3a0c0009be4fee3c5b1f23c61c4254a0d2330f3ffa4f7c` | unknown | false | quarantined | unknown | visually-sampled | `tests/visual/block-pairing.spec.ts:193`；`block-adapted/fp-new-25/{adaptation.json,index.html,style.css}` |
| `wf-old-03` | a2 | adapted | `749a2e3fe9ff93491cd544332f9dfe38b66573cd4c7b06ee7da87e09eecd4158` | `bc0702ce05a6ec8d4048743953df7c94cbfb99fa9ab081467e19468eca985130` | unknown | false | quarantined | unknown | visually-sampled | 同上（`wf-old-03`） |
| `fp-old-17` | a2 | adapted | `edf126601cd60064cae6e93b99004f5098519c54ef38a61b049c91cfdce4271f` | `c3596cd14f11b180a19ee37e550c119ba4004002f670478f2c53f54ac41c2542` | unknown | false | quarantined | unknown | visually-pending | `block-adapted/fp-old-17/adaptation.json`；`docs/dev/w16-s3-adaptation-a2.json` |
| `hl-new-50` | a3 | adapted | `0b33e79e85296e69daa7718c4288140c4cb1fa4a2ba29cac6fc8f5199308b176` | `7ddd44bdd135d88a21960210dae96fd3ee29d4f530f7e230f1c19d24ffa6f968` | unknown | false | quarantined | unknown | visually-pending | `block-adapted/hl-new-50/adaptation.json`；`docs/dev/w16-s3-adaptation-a3.json` |
| `fp-new-06` | a1 | adapted | `c25c023ccac70d8277c3e10aab19d30252c0518f1d768102a6b10a04fde27eb0` | `0b599cc26852bd470788e7534086db742f6f8c32e412381f55104645223011a5` | unknown | false | quarantined | unknown | visually-pending | `block-adapted/fp-new-06/adaptation.json`；`docs/dev/w16-s3-adaptation-a1.json` |
| `fp-new-28` | a1 | adapted | `1e12615fb3f2b6bf750cf522da8b195905ab42c9224bd726d9b177a3f246a722` | `a2ee775c48ccdf715a8a84317c0c6e025e9de0abf195520d54b10a472da85f88` | unknown | false | quarantined | unknown | visually-pending | 同上（`fp-new-28`） |
| `wf-old-12` | a3 | adapted | `c2fe10ca844b4c18334af3726d5d6b5a43b51e0fe1affc363b4e5ad118a8392b` | `43b1ee140d86bf0a2e712d9ec2f134990cc067ef894ad05db4300343327f087b` | unknown | false | quarantined | unknown | visually-pending | `block-adapted/wf-old-12/adaptation.json`；`docs/dev/w16-s3-adaptation-a3.json` |
| `wf-old-10-mosaic` | a3 | adapted | `b8b18e217e1d626822290ef5a44124f420f35660da20056807f5a47e401cfd2e` | `f2e4a9672b889ddc26d9bbb08ec196a26669bd040798887b915e74c26707171b` | unknown | false | quarantined | unknown | visually-pending | 同上（`wf-old-10-mosaic`） |
| `fp-new-40` | a1 | adapted | `e287c3f203c3ed9885807b48dd327a62b09d6560957d850a8c1143c4da95eb5a` | `b552b7c3f49e81d820cf8bda4e59a7574455269b399ddbe935205cf1bf34ebf3` | unknown | false | quarantined | unknown | visually-pending | `block-adapted/fp-new-40/adaptation.json`；`docs/dev/w16-s3-adaptation-a1.json` |
| `fp-new-15` | a1 | adaptation-rejected | `c1c37af63d5245725b99feef850d09f9dbbf443afc608f73c9cdc19e585d68dc` | —（无适配产物） | not-reached | false | quarantined | unknown | rejected-structural-evidence | `block-adapted/fp-new-15/rejection.json`；`docs/dev/w16-s3-adaptation-a1.json` |
| `fp-new-01` | a1 | adaptation-rejected | `7c5cccb9cd835273f58dff9758690f5a62b1bff6b40286aa9e68d4c23f48fc43` | — | not-reached | false | quarantined | unknown | rejected-structural-evidence | 同上（`fp-new-01`） |
| `fp-old-18` | a2 | adaptation-rejected | `27211716e35e1f0201c93d6a67b85367deeac8efb4197381318c44f1f123c24e` | — | not-reached | false | quarantined | unknown | rejected-structural-evidence | `block-adapted/fp-old-18/rejection.json`；`docs/dev/w16-s3-adaptation-a2.json` |
| `hl-new-60` | a3 | adaptation-rejected | `637f00bedbddad0428ab2ea45bbb5433432d81de69cef0913f7e13f89b6453aa` | — | not-reached | false | quarantined | unknown | rejected-structural-evidence | `block-adapted/hl-new-60/rejection.json`；`docs/dev/w16-s3-adaptation-a3.json` |
| `fp-old-22` | a2 | adaptation-rejected | `e78c8034248b01509ac8fa5d59ef1ecdd89f4c29c3201f5280e9db70b85d9e80` | — | not-reached | false | quarantined | unknown | rejected-structural-evidence | 同上（`fp-old-22`） |
| `fp-new-02` | a1 | adaptation-rejected | `8d4b11b73fb7004977518010d6343df502873ba011736c9962186def15b61c91` | — | not-reached | false | quarantined | unknown | rejected-structural-evidence | 同上（`fp-new-02`） |

两个视觉样本的测试附件摘要（instanceId `visual-<sample>`）：

| blockId | 附件 adapted html | 附件 adapted css |
| --- | --- | --- |
| `fp-new-25` | `7cffa5b39b2cd1d8fb82b64c248d5caf603055083ae70e35eb55ff8484128168` | `2f9f1abb27e62867d35a7c7098a8729a660922c8cd7cd2364b9da255b69b4c4d` |
| `wf-old-03` | `c1e702385078b0d9b495d765016a5bb3ff80c8157146846cf7be905586d8c12f` | `cec446221cf39f18b0e8127a843dff4179f5b6ab1f484ad5cdd01be1944ec848` |

## 5. 拒收项结构化证据

16 份 `rejection.json` 的 `diagnostics[0]` 全部是 `block.adaptation_unsupported`（severity `error`），
`params` 只有 `{ blockId, resource, reason }`，`target.kind = artifact`：

| `params.reason` | resource | 数量 | 板块 |
| --- | --- | ---: | --- |
| `html-reference` | `index.html` | 15 | `fp-new-01,02,14,16,21,42,43,46`；`fp-old-18,19,22,23,27,29`；`hl-new-60` |
| `selector-global` | `style.css` | 1 | `fp-new-15` |
| 合计 | | 16 | |

> **要求缺口（如实登记）**：登记表共 6 个 reason 值（`packages/templates/src/adaptation-utils.ts:5-11`），
> 但本批 101 块只触发 **2 个**（`html-reference`、`selector-global`）。因此「至少 5 个不同
> diagnostic reason」在本批次**无法字面满足**，下面是 6 个样例（2 个 reason × 3 种触发构造：
> 悬空命名锚点 / 空片段锚点 / 固定定位），不把同一 reason 的不同板块写成不同 reason。其余 4 个 reason
> 在本批 0 次：
> `css-parse`、`at-rule-unsupported`、`namespace-collision` 只有单元测试覆盖
> （`tests/unit/templates/scope-css.test.ts:138,163`、`tests/unit/templates/adapt-block.test.ts:58`、
> `tests/unit/templates/localize-fonts.test.ts:37`）；`selector-parse` 在代码里**没有调用点**。

| # | blockId | rejection.json | code | resource | reason | 静态触发构造（只读核对） |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | `fp-new-01` | `apps/site-runtime/block-adapted/fp-new-01/rejection.json` | `block.adaptation_unsupported` | `index.html` | `html-reference` | 内联 CTA `<a href="#explore-curation">`，文档内无该 `id`（悬空锚点） |
| 2 | `fp-new-02` | `apps/site-runtime/block-adapted/fp-new-02/rejection.json` | 同上 | `index.html` | `html-reference` | 与 #1 同构造的另一份导出（同一悬空目标） |
| 3 | `fp-old-18` | `apps/site-runtime/block-adapted/fp-old-18/rejection.json` | 同上 | `index.html` | `html-reference` | `<a href="#">` 空片段（文档内另有 `id="main-photograph"`） |
| 4 | `fp-old-22` | `apps/site-runtime/block-adapted/fp-old-22/rejection.json` | 同上 | `index.html` | `html-reference` | `<a href="#explore">`，无目标 `id` |
| 5 | `hl-new-60` | `apps/site-runtime/block-adapted/hl-new-60/rejection.json` | 同上 | `index.html` | `html-reference` | headline 块 `<a href="#view-plate">`，无目标 `id` |
| 6 | `fp-new-15` | `apps/site-runtime/block-adapted/fp-new-15/rejection.json` | 同上 | `style.css` | `selector-global` | `.fixed { position: fixed }`——101 块中唯一的 `fixed/sticky` 声明 |

逐份 `rejection.json` 与分片记录的 `runId` 一致；`adaptedHtmlSha256` / `adaptedCssSha256` 为 `null`，
`fontStatus = not-reached`，`stage = adapt`，`nextStage = S3-adapter-followup`，`retryable = false`。

**精确性交叉核对**（只读扫描，非新测试）：15 个带 `href="#…"` 的板块 **100% 被拒收**（无漏判）；
其余 86 个无悬空片段，其中 85 个适配成功、1 个因 `position: fixed` 被拒收（`fp-new-15`），
没有因悬空片段被误拒的板块；1 个带 `position:fixed/sticky` 的板块被拒收，其余 100 个无该声明。
85 份适配产物中：`<script>` 0、`href="#…"` 0、重复 `id` 0、
未加 `w16s3-<id>--` 前缀的 `id` 0、`@import` 0、残留 `position:fixed` 0；`data-psb-instance` 与
`data-psb-root` 各 85/85。可见 `html-reference` 并非「所有链接」被拒，而是悬空片段链接被 fail closed。

## 6. 字体 / 脚本 / 许可状态

**字体（全部 unknown，未闭环）**

- `fontStatus`：85 份适配产物一律 `unknown`，16 份拒收一律 `not-reached`；适配产物都带
  `missingFontEvidence = ["source","license","font-file","glyph-coverage"]`，拒收记录该项为 `[]`。
- 清单（`docs/dev/w16-s2-font-inventory.json`）：Space Grotesk 404 处 / 101 块，字重 300–700 + italic，
  variable `unknown`；Material Symbols Outlined 87 处 / 67 块，字重 400/700；ui-monospace 90 块；
  ui-sans-serif 87 块。**0 个 woff/woff2/ttf/otf、0 个 `@font-face`、0 个 `@import`、0 个外链、
  0 份字体许可**（W14 的 AGPL-3.0 只覆盖代码，不是字体或设计稿许可）。
- 视觉配对在**没有字体文件**的条件下完成：两侧都回退到同一系统字体栈，`ratio = 0` 只说明两侧当前
  回退渲染一致，不证明设计稿字形、字宽或行高能在闭包后保持一致。图标同样以字形名文本/系统回退呈现。

**脚本（12 块全部静态审计，未执行；适配产物 0 脚本）**

- `docs/dev/w16-s2-script-findings.json`：`script.mjs` 共 12 份 / 21,477 B，`countOnDisk = countRequested = 12`；
  `fp-new-25`、`fp-old-30` 与 10 个 `wf-old-*`。12/12 使用全局 `document.getElementById/querySelectorAll`
  （风险等级 high），但 **0** fetch/XHR/WebSocket/beacon、**0** eval/new Function/dynamic import/字符串定时器、
  **0** localStorage/sessionStorage/cookie/indexedDB。每块都有 Ported 注释但无作者/许可/原始路径。
- 分片与 `rejection.json` 一律 `scriptLoaded = false`、`scriptStatus = excluded-static-audit-only`；
  85 份适配 HTML 中 `<script>` 为 0。源 HTML 本身也 0 个 `<script>` 引用，档案无法复现增强行为。
- 唯一带内联事件处理器的板块是 `fp-new-17`（源稿 2 个 `onclick`，引用
  `document.getElementById('plate-telemetry')`）；适配产物把 `on*` 属性整体删除
  （`packages/templates/src/namespace-html.ts:137-143`），同时把 `plate-telemetry` 前缀化为
  `w16s3-fp-new-17--plate-telemetry`。静态视觉不受影响，但**交互行为被丢弃**，属于语义变化，
  视觉配对测不出。

**许可与准入**

- 101/101 `provenanceStatus = quarantined`、`licenseStatus = unknown`、
  `productionStatus = production-quarantined`；产物目录不在生产 registry 扫描根内，
  本轮没有任何 `approved` 变更或生产清单写入。

## 7. 环境与复现命令

| 项 | 值 |
| --- | --- |
| 平台 / 终端 | Windows（win32），Git Bash |
| Node / pnpm | `v24.11.1` / `12.14.0` |
| Playwright | `1.64.1`（`@playwright/test` 同版本） |
| 浏览器 | Chromium `156.0.8078.4`（Playwright build `1248`，headless shell） |
| 配置 | `playwright.visual.config.ts`：`workers: 1`、`fullyParallel: false`、`retries: 0`、`timeout: 120000`、`expect.timeout: 15000`；`PSB_VISUAL_SCOPE=block-review` 时只启用 `block-review` 项目 |
| 视口 | `1366 × 900`，`deviceScaleFactor: 1`（项目 use 与 spec 内 `browser.newContext()` 写的是同值；实际比对用后者手动建的上下文） |
| 上下文 | `javaScriptEnabled: false`、`offline: true`、`serviceWorkers: 'block'`、`context.route('**/*') → abort()`（`block-pairing.spec.ts:66-76`） |
| 未生效的配置项 | 配置里的 `locale: 'zh-CN'`、`colorScheme: 'dark'`、`reducedMotion: 'reduce'` 只作用于 fixture 上下文，不作用于 spec 里手动 `newContext()` 的上下文；101 份源 CSS 中 `prefers-color-scheme` / `prefers-reduced-motion` 命中 0，故不影响本次结果 |
| 内容 | 两侧都用 `design-exports/<id>/index.html|style.css` 原文；仅替换 `{{item.0.image}}`、`{{item.image}}`、`{{item.alt}}`、`{{item.0.alt}}` 为 `tests/fixtures/typical/assets/originals/f3a0cb80ad6350d7feadec922bd910b306c2695fb6787de92431b90e578d892b.png` 的 data URI / `review image`；公共宿主样式 `html,body{margin:0;padding:0}` |
| 等待 | `page.setContent(..., waitUntil:'load')` → `await document.fonts.ready` → 每个 `<img>` `load` + `decode()`（`block-pairing.spec.ts:20-39`） |
| 截图 | `page.screenshot({ animations: 'disabled' })`，**默认只截视口**（非全页）；无 baseline 文件，A/B 两张内存截图直接比 |
| 网络 / 脚本 / 字体 | 无网络（offline + 全路由 abort）、源 `script.mjs` 不加载不执行、不下载字体、不更新或新增视觉基线 |

复现：

```bash
PSB_VISUAL_SCOPE=block-review pnpm test:visual
# 如需读出附件里的 pixelDiffRatio（不落地文件）：
PSB_VISUAL_SCOPE=block-review pnpm test:visual --reporter=json 2>/dev/null | node -e "…解析 suites/results/attachments…"
```

结构统计复现方式（只读，不新增 fixture）：node 直接读 `design-exports/<id>/{index.html,style.css}`
与 `block-adapted/<id>/{adaptation.json,rejection.json,index.html,style.css}`；CSS 用
`packages/templates` 依赖的 `postcss@8.5.30` 解析规则/at-rule，`postcss-selector-parser@7.1.7` 统计选择器；
HTML 用正则统计 `id` / `aria-*` / `<svg>` / `href="#…"` / 绑定 token。本轮未把扫描脚本落盘。

## 8. 明确限制

1. **人工评审：未执行。** 自动像素配对不等于人工视觉验收，也不等于生产视觉通过；`manualReview`
   字段在附件里写明 `not performed in automation; source license/font evidence remains unknown`。
2. **抽样极有限。** 101 块中只有 2 块有真实像素配对（约 1.98%），且只覆盖 `1366×900` 视口的首屏；
   `page.screenshot()` 非全页，长于 900px 的板块下半部分未被比对。
3. **字体许可与闭包 unknown。** 没有字体文件/`@font-face`/许可，`ratio = 0` 只反映同一系统回退字体；
   Material Symbols 的字形呈现未知；不得据此推定 OFL 或可再分发。
4. **无脚本执行、无网络。** 12 份脚本只做摘要与静态审计；交互行为、懒加载、滚动劫持、错误路径
   均不在证据内。`fp-new-17` 的 `onclick` 被移除是已知语义变化。
5. **模板未完整装配。** 视觉页只水合图片/alt token；`{{#items}}`、`{{/items}}`、`{{item.counter}}`
   等循环/计数 token 原样保留在两侧（渲染为字面文本），因此 `ratio = 0` 也不代表「装配后真实内容」一致。
6. **无基线、无更新。** 本 spec 不做基线回归；`tests/visual/baselines` 中没有 block 基线，本轮
   未新增或更新任何基线，也没改 `tests/visual/block-pairing.spec.ts`、断言或阈值（0.002 不变）。
7. **仓库门禁：B2 当时未跑，S3 集成后已补齐。** B2 子任务当时只跑视觉命令，未跑 `pnpm check` /
   `pnpm docs:check`；当时 `docs/README.md` 索引（`docs:check` 规则 4）也未重新生成，
   `w16-s3-cost-execution-plan.md`（既有缺口）与本文件均处于未登记状态。该缺口已在 S3 集成阶段关闭：
   `docs/README.md` 索引已机械再生成，上述两份文档均已登记；主执行随后运行 `pnpm docs:check`，
   并通过 10/10 条规则（2026-11-04）。以上前半段保留 B2 时点状态作为历史事实，不再是待办。

## 9. 已知差异与待确认项（只登记，不修改）

1. **两套适配摘要不同（非漂移）。** 视觉附件（instanceId `visual-<sample>`）与批量产物
   `adaptation.json`（instanceId `w16s3-<id>`）摘要不同：`fp-new-25` 为
   `7cffa5b3…28168` vs `b5153d22…fa4f7c`，`wf-old-03` 为 `c1e70238…c12f` vs `bc0702ce…85130`。
   两侧源稿 sha256 一致（`9a6b6d06…`、`749a2e3f…`），适配器把实例 id 写进 `data-psb-instance` /
   `data-psb-root` / id 前缀 / 自定义属性 / keyframe 名，实例名不同则字节必然不同——**推断原因**，
   本轮未重算同一实例做对照，故按「两套记录并列」上报，不宣称相等。
2. **`docs/dev/w16-s3-evidence.md` 有一处摘要笔误。** §2 表里 `wf-old-03` 源 CSS 写作
   `70fc5f3fcf3df306…`，实际文件与视觉附件均为 `70fc5f3fc2dfd306…`（两串不一致）。
   该文已在脚注说「以视觉测试附件为准」，但值仍未对齐；本文件不改它，留给文档维护者。
3. **批量证据的覆盖面缺口。** 101 份档案中 `:root` 0、`#id` 选择器 0、`@font-face` 0、`@property` 0、
   `@import` 0、`clipPath`/`url(#…)` 0，因此适配器这些分支在批量层面**没有被任何真实板块验证**，
   只有单元测试与合成 fixture；`selector-parse` reason 甚至没有调用点。若后续要宣称「复杂 selector
   已覆盖」，需要新的代表性导出稿，而不是抬样本数。
4. **重复源稿。** 9 组 `fp-new-*` 与 `fp-old-*` 的 HTML/CSS 字节完全相同（含 `fp-new-25 = fp-old-30`），
   组内适配状态一致（0 处分歧）。本文件为避免重复计数，旧导出稿的结构样本改用 `fp-old-17`，
   并在 §3 统计里按板块计、不按唯一设计计。
5. **`fp-new-28` 的选择器里残留字面 `--tw-gradient-stops`。** 它出现在 Tailwind 任意值类名
   `.bg-\[radial-gradient\(ellipse_at_center\2c _var\(--tw-gradient-stops\)\)\]` 的转义选择器文本中，
   声明值已被改写为 `var(--w16s3-fp-new-28-tw-gradient-stops)`；选择器受
   `:where([data-psb-instance=…])` 限域，**不是**自定义属性泄漏，但这是全批唯一一处未加前缀的
   `--tw-` 字面量，建议后续人工确认它是否只是类名字面量。
6. **`fp-new-15` 的拒收边界。** 它同时含 Tailwind preflight 与 `.fixed { position: fixed }`，
   被 `unsafeFixed` 拒收（`packages/templates/src/scope-css.ts:470`）。如果后续希望「固定定位」
   板块可用，需要站长先定视觉补丁/降级策略，本轮不做。
