# 模型用量（ZCode 插件）

一个 ZCode 桌面端插件：按模型查看缓存命中率、速度、平均速度与 token 用量，支持点击热力图查看每天明细和使用统计图表，并在输入框状态栏显示最近一次生成速度。

![version](https://img.shields.io/badge/version-0.6.0-blue)

## 功能

- **左侧栏入口**：在「新建任务 / 自动化 / 插件市场」同一列下面增加「模型用量」，点击打开面板
- **模型用量面板**（顶部可切换时间范围：今日 / 近 7 天 / 近 30 天 / 全部）：
  - **概览**：每个模型一张卡，显示用量占比、输入/输出/缓存读明细、缓存命中率、平均速度 + 最近一次速度、平均首字耗时、错误率
  - **统计**：
    - 顶部累计指标：累计 Token 数、峰值 Token 数、最长聊天时长、当前连续天数、最长连续天数
    - **Token 活动热力图**：近 365 天日历格子，支持「每日 / 每周 / 累计」切换；**点击任意格子**，下方显示当天明细（环形占比 + 每个模型的 token 用量、缓存命中率、平均速度、请求数、占比）
    - **每日 Token 趋势图**：按模型分色的多折线图，支持「近 7 日 / 近 30 日」切换，带模型图例
  - 汇总：总 tokens、请求数、整体缓存命中率、平均速度
  - 深/浅色跟随 ZCode 主题，10 秒自动刷新（页面隐藏时暂停）
- **状态栏速度徽标**：输入框右下角显示最近一次已完成请求的生成速度（如 `224.2 tok/s`），每 5 秒刷新；悬停可看模型、24 小时平均速度、首字耗时与时间，点击立即刷新
- **只读**：只读取本地 `~/.zcode/cli/db/db.sqlite` 的 `model_usage` / `turn_usage` 表，不写数据库，不联网

## 安装（从 GitHub 市场）

前提：Windows 桌面版 ZCode（开发与验证环境为 ZCode 4.2.0，扩展 API `^1.4.0`）。插件通过 ZCode 自带的宿主运行时启动 MCP 服务，不需要单独安装 Node。

1. 打开 ZCode 的 **插件市场 → 添加 → 添加插件市场**，粘贴仓库地址：

   ```text
   https://github.com/xiebrooooo/zcode-model-usage
   ```

2. 切到 **个人（Personal）**，找到 `zcode-model-usage`（显示名「模型用量」），点击安装并启用。

3. 左侧栏出现「模型用量」。

插件启动器 `plugins/zcode-model-usage/launch.cmd` 会自动查找 `ZCode.exe`（`%LOCALAPPDATA%\Programs\ZCode`、`C:\Program Files\ZCode`、`%ProgramFiles(x86)%\ZCode`）。如果 ZCode 装在自定义位置，设置环境变量 `ZCODE_EXE` 为 `ZCode.exe` 的完整路径，或直接修改 `launch.cmd`。

## 更新

1. 插件市场 → 右上角「市场源」→ 对 `zcode-model-usage` 点刷新
2. 右上角「插件管理」→ 模型用量 → 更新
3. 状态栏徽标需要重新加载窗口或重启 ZCode

## 数据口径

- 只读 `%USERPROFILE%\.zcode\cli\db\db.sqlite` 的 `model_usage` / `turn_usage` 表。
- 缓存命中率 = `cache_read / input`（`input` 已包含缓存读写；`input` 为 0 时回退到 `cache_read / (cache_write + cache_read)`）。
- **速度** = `(output_tokens − reasoning_tokens) × 1000 / max(duration_ms − time_to_first_token_ms, 1000)`；平均值为窗口内合计。
  - `output_tokens` 包含 `reasoning_tokens`，而 `time_to_first_token_ms` 记到首个可见 token；reasoning 在首个可见 token 之前生成，直接拿总 output 算会把速度放大到几千甚至几万 tok/s，所以分子只算可见输出。
  - `duration_ms − ttft` 不足 1 秒时按 1 秒算，避免整包返回/突发 chunk 时窗口只有几十毫秒导致速度飙高。
- 用量 = `computed_total_tokens`（input + output）；数据库没有费用字段，所以只显示 token。
- provider 显示名读 `~/.zcode/v2/provider_config.json`，读不到时显示短 id。
- 「统计」视图用本地时区日期分组；热力图点击的当日明细按本地当天 0 点到次日 0 点的区间查询。
- 统计视图的累计 Token 数为全表合计；峰值 Token 数为单日最高合计；最长聊天时长为单个会话的 `turn_usage.duration_ms` 之和的最大值；连续天数按当天有调用记录计算。
- 状态栏徽标取全应用最近一条已完成请求（不区分会话）。

## 重新构建

需要 Node.js 22+ 和 npm。

```bash
cd build
npm install
node build.mjs
```

产物写入 `plugins/zcode-model-usage/dist/`：

- `server.mjs`：MCP 服务端（查询数据库、提供面板资源）
- `extension.mjs`：ZCode 扩展进程（更新状态栏速度徽标）
- `ui/panel.html`：内联 CSS/JS 的面板页面

## 自测

```bash
node plugins/zcode-model-usage/dist/server.mjs --selftest 7d   # 直接打印真实聚合结果
cd build && node test-server.mjs node                          # MCP 握手 + 工具 + 资源（直接起 node）
cd build && node test-server.mjs zcode-host                    # 用 ZCode 宿主方式启动（Windows）
```

## 目录结构

```
.
├─ marketplace.json                      # GitHub 市场清单（仓库根目录）
├─ .claude-plugin/marketplace.json       # 兼容清单（与根目录相同）
├─ build/                                # 构建脚本与源码
│  ├─ build.mjs
│  ├─ test-server.mjs
│  └─ src/
│     ├─ db.mjs                          # 只读聚合查询（概览 / 统计 / 单日）
│     ├─ server.mjs                      # MCP server
│     ├─ extension.mjs                   # 扩展进程：速度徽标
│     └─ ui/                             # 面板前端（原生 DOM + SVG 图表，无框架）
└─ plugins/zcode-model-usage/
   ├─ .zcode-plugin/plugin.json          # 插件清单
   ├─ launch.cmd                         # 自动查找 ZCode.exe 并启动 MCP 服务
   └─ dist/                              # 构建产物（可直接安装）
```

## 注意与已知限制

- 左侧栏入口使用宿主未公开的 `slots["nav.primary"]` 字段；ZCode 升级后若失效，面板仍可从插件市场打开。
- 状态栏徽标使用 `slots["composer.status"]` 槽位。该槽位文字颜色由宿主统一设为次级灰，扩展额外注入一条只匹配 `data-extension-item$="/model-usage-speed"` 的 CSS 将它提亮并加粗；ZCode 改 DOM 后可能失效，失效只会回到宿主灰字，不影响其他界面。
- 徽标位于输入框内部右侧（模型选择器左边），不在「处理中 / 文件变更 / 已结束」那一排；那一排是宿主自己的活动状态，插件槽位进不去。
- 数据库只在请求完成后落库，所以徽标不是逐 token 实时速度，长回复会在每次请求结束时更新。
- 插件依赖 ZCode 的 Electron/Node 宿主（`node:sqlite`）和 Windows 启动器，目前仅支持 Windows 桌面端；Web 远程会话不支持插件界面。
- 未公开的 slot 与扩展 API 依赖 ZCode 4.2.0（扩展 API `^1.4.0`）；升级 ZCode 后可能需要调整。
