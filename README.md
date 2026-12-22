# 模型用量（ZCode 插件）

一个 ZCode 桌面端插件：按模型查看缓存命中率、速度、平均速度与 token 用量，支持按天明细和使用统计图表，并在输入框状态栏显示最近一次生成速度。

![version](https://img.shields.io/badge/version-0.4.0-blue)

## 功能

- **左侧栏入口**：在「新建任务 / 自动化 / 插件市场」同一列下面增加「模型用量」，点击打开面板
- **模型用量面板**（顶部可切换时间范围：今日 / 近 7 天 / 近 30 天 / 全部）：
  - **概览**：每个模型一张卡，显示用量占比、输入/输出/缓存读明细、缓存命中率、平均速度 + 最近一次速度、平均首字耗时、错误率
  - **按天**：按本地日期分组，每天列出各模型的 token 用量、缓存命中率、平均速度与请求数，并给出当天合计
  - **统计**：
    - 顶部累计指标：累计 Token 数、峰值 Token 数、最长聊天时长、当前连续天数、最长连续天数
    - **Token 活动热力图**：近 365 天日历格子，支持「每日 / 每周 / 累计」切换，悬停看当天 token 与请求数
    - **每日 Token 趋势图**：按模型分色的多折线图，支持「近 7 日 / 近 30 日」切换，带模型图例
    - **模型用量**：环形占比图 + 模型列表（占比与 token 数）
  - 汇总：总 tokens、请求数、整体缓存命中率、平均速度
  - 深/浅色跟随 ZCode 主题，10 秒自动刷新（页面隐藏时暂停）
- **状态栏速度徽标**：输入框右下角显示最近一次已完成请求的生成速度（如 `224.2 tok/s`），每 5 秒刷新；悬停可看模型、24 小时平均速度、首字耗时与时间，点击立即刷新
- **只读**：只读取本地 `~/.zcode/cli/db/db.sqlite` 的 `model_usage` / `turn_usage` 表，不写数据库，不联网

## 安装

前提：Windows 桌面版 ZCode（开发与验证环境为 ZCode 4.2.0）。插件通过 ZCode 自带的宿主运行时启动 MCP 服务，不需要单独安装 Node。

1. 克隆仓库：

   ```bash
   git clone https://github.com/xiebrooooo/zcode-model-usage.git
   cd zcode-model-usage
   ```

2. 写入本机 ZCode 路径（二选一）：

   - 自动：`node scripts/configure.mjs`（会查找 `%LOCALAPPDATA%\Programs\ZCode\ZCode.exe` 和 `C:\Program Files\ZCode\ZCode.exe`）
   - 手动：编辑 `plugins/zcode-model-usage/.zcode-plugin/plugin.json`，把 `__ZCODE_EXE__` 换成 `ZCode.exe` 完整路径，把 `__ZCODE_CJS__` 换成 `resources/glm/zcode.cjs` 完整路径

3. 打开 ZCode 的 **插件市场 → 添加 → 添加插件市场**，粘贴仓库里的 `plugins` 文件夹路径。

4. 切到 **个人（Personal）**，打开 `dev-zcode-model-usage`，安装并启用 `zcode-model-usage`。

5. 左侧栏出现「模型用量」。

## 更新

1. 插件市场 → 右上角「市场源」→ 对 `dev-zcode-model-usage` 点刷新
2. 右上角「插件管理」→ 模型用量 → 更新
3. 安装的是副本，改源码后必须走这两步；状态栏徽标需要重新加载窗口或重启 ZCode

## 数据口径

- 只读 `%USERPROFILE%\.zcode\cli\db\db.sqlite` 的 `model_usage` / `turn_usage` 表。
- 缓存命中率 = `cache_read / input`（`input` 已包含缓存读写，与 ZCode 官方口径一致；`input` 为 0 时回退到 `cache_read / (cache_write + cache_read)`）。
- 速度 = `output_tokens × 1000 / (duration_ms − time_to_first_token_ms)`；窗口平均值为合计相除。
- 用量 = `computed_total_tokens`（input + output）；数据库没有费用字段，所以只显示 token。
- provider 显示名读 `~/.zcode/v2/provider_config.json`，读不到时显示短 id。
- 「按天」「统计」视图用本地时区日期分组（`date(started_at / 1000, 'unixepoch', 'localtime')`）。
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
├─ build/                                # 构建脚本与源码
│  ├─ build.mjs
│  ├─ test-server.mjs
│  └─ src/
│     ├─ db.mjs                          # 只读聚合查询（按天 + 统计）
│     ├─ server.mjs                      # MCP server
│     ├─ extension.mjs                   # 扩展进程：速度徽标
│     └─ ui/                             # 面板前端（原生 DOM + SVG 图表，无框架）
├─ plugins/
│  ├─ marketplace.json                   # 本地测试市场清单
│  └─ zcode-model-usage/
│     ├─ .zcode-plugin/plugin.json       # 插件清单
│     └─ dist/                           # 构建产物（可直接安装）
└─ scripts/configure.mjs                 # 写入本机 ZCode 路径
```

## 注意与已知限制

- 左侧栏入口使用宿主未公开的 `slots["nav.primary"]` 字段；ZCode 升级后若失效，面板仍可从插件市场打开。
- 状态栏徽标使用 `slots["composer.status"]` 槽位。该槽位文字颜色由宿主统一设为次级灰，扩展额外注入一条只匹配 `data-extension-item$="/model-usage-speed"` 的 CSS 将它提亮并加粗；ZCode 改 DOM 后可能失效，失效只会回到宿主灰字，不影响其他界面。
- 徽标位于输入框内部右侧（模型选择器左边），不在「处理中 / 文件变更 / 已结束」那一排；那一排是宿主自己的活动状态，插件槽位进不去。
- 数据库只在请求完成后落库，所以徽标不是逐 token 实时速度，长回复会在每次请求结束时更新。
- 插件依赖 ZCode 的 Electron/Node 宿主（`node:sqlite`）和 Windows 安装路径，目前仅支持 Windows 桌面端；Web 远程会话不支持插件界面。
- 未公开的 slot 与扩展 API 依赖 ZCode 4.2.0（扩展 API `^1.4.0`）；升级 ZCode 后可能需要调整。
