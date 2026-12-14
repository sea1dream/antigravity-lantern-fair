<div align="center">

<img src="assets/logo.svg" alt="上元灯市 Logo" width="76" height="76" />

# 上元灯市 · Antigravity Lantern Fair

**把一条会呼吸的元宵灯街，点亮在 Antigravity 输入框与整个界面上。**

[![Version](https://img.shields.io/badge/Version-0.1.0-c2410c?style=flat-square)](package.json)
[![Scope](https://img.shields.io/badge/Scope-Full%20UI%20%2B%20Composer-b45309?style=flat-square)](#深浅色适配)
[![Architecture](https://img.shields.io/badge/Antigravity-Plugin%20%2B%20Sidecar-9a3412?style=flat-square)](#快速开始)
[![Dependencies](https://img.shields.io/badge/Dependencies-Zero-339933?style=flat-square)](#安全与边界)
[![Theme](https://img.shields.io/badge/Theme-Dark%20%26%20Light-7c3aed?style=flat-square)](#深浅色适配)
[![License](https://img.shields.io/badge/License-MIT-2563eb?style=flat-square)](LICENSE)

<br />

<a href="https://cdn.jsdelivr.net/gh/sea1dream/antigravity-lantern-fair@main/film/lantern-fair-share.mp4">
  <img src="film/cover.jpg" alt="鲤鱼灯特写，点击播放《上元灯市》3D 宣传片" width="100%" />
</a>

**[▶ 播放《上元灯市》](https://cdn.jsdelivr.net/gh/sea1dream/antigravity-lantern-fair@main/film/lantern-fair-share.mp4)** · 40 秒 · 原创配乐《桥上月》 · [MP4 文件](film/lantern-fair-share.mp4)

</div>

---

## ✨ 特色

- **微缩灯市街景** — 沿输入框上沿展开牌楼（按北京时间自动倒数春节，支持 2027–2031 跨年滚动：正月初一显示「新春大吉」，初二至元宵显示「喜气洋洋」，元宵后自动倒数下一年）、花灯摊、包子铺、糖葫芦车、花摊、鲤鱼灯石板街、红梅小羊、石桥与茶楼，随窗口宽度自适应排布。
- **全界面灯市延展** — 通过覆盖 Antigravity 自身的语义色板，将宣纸暖金 / 上元夜墨延续到标题栏、侧边栏、主画布、普通卡片、代码块、菜单、滚动条与文本选区；主画布另有屋脊水印、檐线、角花和只出现在留白处的远灯。装饰全部点击穿透、不改动宿主布局，打开 Customizations 等无输入框页面时仍保留同一套配色，并可通过 `fullUiEnabled: false` 一键退回原版“仅输入框”模式。
- **随状态演绎的夜市故事** — 闲时游人逛摊、蒸笼冒热气、小羊低头轻嗅；**思考时**红衣游人提灯穿街过桥，摊主举灯、小羊凑近看灯、行人拱手让路，推开茶楼格扇入内；**完成时**绽放打铁花，高缓存命中时宫灯短暂提亮。
- **檐角鞭炮上下文指示** — 茶楼檐角垂挂红纸鞭炮，每消耗 `5%` 上下文接长一枚（最多 20 枚），高占用时流苏泛起暖光，上下文压缩时自下而上逐节燃放；右侧空间不足时自动隐藏。原生兼容 [Antigravity Dashboard](https://github.com/wycocoyu/agy-context-dashboard)（`#ag-pulse-status-bar` 上下文联动与实时汉化免扫描保护）。
- **无侵入避让与轻量化渲染** — 不改变输入框原有尺寸与控件交互，鼠标点击完全穿透；消息文字、媒体、控件或弹窗靠近上沿时灯街自动淡出，长文本覆盖时框内夜景自动淡化。预渲染光晕精灵、静态街景缓存与轻量化配置热同步（修改配置不再重载整包贴图），支持最高 `120 FPS` 及系统「减少动态效果」。
- **标准 Plugin + Sidecar，全平台卸载无残留** — 零第三方依赖、完全离线内联；安装后进入 Antigravity 插件面板直接可见、可开关；提供 macOS / Linux (`install.sh`) 与 Windows (`install.ps1`) 原生安装脚本，禁用或卸载时由守护进程清理 + 页面端心跳租约自毁双重兜底，秒级恢复原生界面。

---

## 🌓 深浅色适配

自动跟随 Antigravity 宿主深浅色主题切换（包括有输入框与无输入框的页面），保留原生工具栏与按钮可读性。

### 全界面灯市效果（上元夜墨 / 宣纸暖金）

<p align="center">
  <img src="docs/preview-full-dark.png" alt="上元灯市全界面深色模式预览" width="100%" />
  <img src="docs/preview-full-light.png" alt="上元灯市全界面浅色模式预览" width="100%" />
</p>

### 输入框微缩灯街动效细节

<p align="center">
  <img src="docs/preview-dark.gif" alt="上元灯市深色模式动态预览" width="100%" />
  <img src="docs/preview-light.gif" alt="上元灯市浅色模式动态预览" width="100%" />
</p>

---

## 🚀 快速开始

> 零第三方依赖，**无需 `npm install`**。需要 **Node.js >= 22.13**（macOS / Linux 下的 `install.sh` 与 Windows 下的 `install.ps1` 均会自动兜底探测 Antigravity 内置的 `agy-node`）。

### ⚡ 终端一键安装（推荐）

需要 Antigravity 已开启 CDP 调试端口（默认自动读取 `DevToolsActivePort`，也可通过 `AG_CDP_PORT` 指定）。直接打开系统终端运行：

**macOS / Linux**

```sh
# 远程一键安装（无需提前 clone）
curl -fsSL https://raw.githubusercontent.com/sea1dream/antigravity-lantern-fair/main/install.sh | sh

# 或先 clone 查看源码再安装
git clone https://github.com/sea1dream/antigravity-lantern-fair.git
cd antigravity-lantern-fair
sh ./install.sh                            # 安装至 ~/.gemini/config/plugins/antigravity-lantern-fair 并立即生效
sh ./install.sh --status                   # 查看插件、CDP 端口、守护进程与遥测状态
sh ./install.sh --uninstall                # 彻底卸载插件并恢复原生输入框
sh ./install.sh --uninstall --purge-data   # 卸载并一并清除日志与用户配置
```

**Windows (PowerShell)**

```powershell
git clone https://github.com/sea1dream/antigravity-lantern-fair.git
cd antigravity-lantern-fair
powershell -ExecutionPolicy Bypass -File .\install.ps1              # 安装为 Antigravity Plugin + Sidecar 并立即生效
powershell -ExecutionPolicy Bypass -File .\install.ps1 -Status      # 查看运行状态
powershell -ExecutionPolicy Bypass -File .\install.ps1 -Uninstall   # 彻底卸载插件并恢复原生界面
# 也可使用等价命令：npm run install:plugin / npm run status / npm run uninstall:plugin
```

安装完成后，源码目录可随时删掉；后续既可以在 Antigravity 的 **Plugins / Customizations** 面板里直接禁用或卸载，也可以在任意位置执行：

```sh
# macOS / Linux
sh ~/.gemini/config/plugins/antigravity-lantern-fair/install.sh --uninstall
```

```powershell
# Windows (PowerShell)
powershell -ExecutionPolicy Bypass -File "$HOME\.gemini\config\plugins\antigravity-lantern-fair\install.ps1" -Uninstall
```

> 仅需临时试用或前台调试时，也可在仓库目录直接运行 `npm run inject`（单次注入）、`npm start`（前台守护）或 `npm run remove`（移除当前注入）。

### 👀 本地浏览器预览

无需连接 Antigravity，可先在浏览器里切换「原生 / 灯市」、体验深浅色、模拟思考、打铁花与上下文压缩燃放：

```sh
npm run preview
```

打开 <http://127.0.0.1:4277/> 即可体验输入框灯市；打开 <http://127.0.0.1:4277/full-ui.html> 可在「原生 / 仅输入框 / 全界面灯市」之间切换，并验证深浅色、欢迎页与窗口宽度变化。

### 🤖 使用 AI Agent 辅助安装

仓库内置了面向 AI Agent 的安装指南 [docs/AGENT_INSTALL.md](docs/AGENT_INSTALL.md)，可交给 **Claude Code / Codex / Cursor** 等外部终端 Agent 自动完成检查、安装与验证：

```text
请参考 https://github.com/sea1dream/antigravity-lantern-fair 的 docs/AGENT_INSTALL.md，帮我安装并启用上元灯市插件，完成后确认运行状态。
```

> **提示**：Antigravity 内置 Agent 出于宿主安全策略，通常会拒绝连接并注入自身运行的宿主进程；如果你是在 Antigravity 里直接提问，建议先让它帮忙审查代码，再自己把上方的一行安装命令粘贴到系统终端执行。

---

## ⚙️ 配置项

用户配置位于宿主交给插件的插件数据目录，通常为 `~/.gemini/antigravity/plugin_data/antigravity-lantern-fair/config.json`（同时兼容旧版 `~/.gemini/antigravity/sidecar_data/antigravity-lantern-fair/config.json`；本地开发也可直接放在仓库根目录 `config.json`）。复制 [config.example.json](config.example.json) 修改即可，守护进程会在下一轮询自动热生效：

| 配置项 | 默认值 | 说明 |
| --- | :---: | --- |
| `enabled` | `true` | 启用或暂停皮肤 |
| `fullUiEnabled` | `true` | 把灯市配色与装饰延展到整个 Antigravity 界面；关闭后只保留输入框灯市 |
| `fullUiAmbientLanterns` | `true` | 在输入框两侧的空白留白处显示缓缓上升的远灯；空间不足时自动隐藏 |
| `friezeAlwaysVisible` | `false` | 即使消息或控件靠近上沿也强制显示输入框上沿灯街；弹出菜单仍会避让 |
| `sparksEnabled` | `true` | 火星、天灯及鞭炮燃放时的红纸金星 |
| `fireworksEnabled` | `true` | 生成完成打铁花与上下文压缩燃放效果 |
| `contextMeterEnabled` | `true` | 茶楼檐角鞭炮（右侧空间不足或有控件时自动隐藏） |
| `cacheGlowEnabled` | `true` | 高缓存命中（≥ 70%）时灯市宫灯短暂增亮 |
| `targetFps` | `30` | Canvas 动画帧率上限（`15`–`120`） |
| `pollIntervalMs` | `2000` | 守护进程轮询间隔（毫秒，`800`–`15000`） |

---

## 🔒 安全与边界

- **纯视觉皮肤**：零 MCP Server、零 `hooks.json`、零 `rules/`，不注入任何提示词或 Agent 工具。
- **不修改宿主文件**：不改动 Antigravity 应用包（`app.asar`）、`state.vscdb` 或宿主 `config.json`；本地 CDP 仅允许连接本机回环地址（`127.0.0.1` / `localhost` / `[::1]`）且校验端口一致。
- **严格只读遥测**：上下文优先读取当前输入框内 Dashboard 的 `Context window` 读数；未检测到时，仅以 `{ readOnly: true }` + `PRAGMA query_only = ON` 读取当前会话数据库。
- **进程安全与自动回收**：PID 锁记录进程令牌并全平台校验完整命令行（含 Windows `Win32_Process.CommandLine`），避免误杀无关进程；页面端启用心跳租约，守护进程异常退出或被强杀后仍会自动恢复原生界面（即使处于 `enabled: false` 暂停状态同样生效）。

> [!NOTE]
> **非官方社区项目说明**：本项目为独立开源的纯前端视觉美化插件，与 Google / Antigravity 官方无关。它**不接触任何账号凭证或 OAuth Token，不拦截、代理或修改任何模型 API 请求，也不改写宿主安装文件**；但因 Antigravity 尚未开放原生输入框主题 API，皮肤需借助本机回环 CDP 注入样式，请根据个人环境与 [Antigravity 服务条款](https://antigravity.google/terms) 自行评估使用。

---

<details>
<summary><strong>🛠️ 开发、测试与离线重渲染说明</strong></summary>

### 文件与数据路径

- **插件安装目录（只读）**：`~/.gemini/config/plugins/antigravity-lantern-fair/`
- **运行时数据目录（锁文件、日志与用户配置）**：宿主提供的 `~/.gemini/antigravity/plugin_data/antigravity-lantern-fair/`（旧版兼容回退路径为 `~/.gemini/antigravity/sidecar_data/antigravity-lantern-fair/`）

### 状态与压缩判定

- **思考与完成状态**：仅监听当前输入框内的停止生成控件，不串扰其他面板。
- **压缩检测**：同一已知会话中，上下文用量下降 ≥ 15 个百分点且在 350ms 间隔内读数稳定时触发鞭炮燃放动画；切换会话、模型、数据来源或上下文容量时直接更新长度。

### 运行测试与插件校验

```sh
npm test                                    # 运行打包、卫生门禁、隔离数据库及卸载/心跳/锁生命周期测试
agy plugin validate --strict .              # 校验 Antigravity Plugin + Sidecar 清单
node test/browser.mjs                       # 可选：需本机已安装 Playwright 与 Chrome，运行端到端集成测试
```

### 重新渲染上沿 3D 贴图

`art/` 目录包含完整的 Blender Cycles 程序化建模脚本，修改模型后可在项目根目录重新渲染透明 WebP 图集：

```sh
uv run --no-project --python 3.11 --with bpy==4.5.3 python -B art/market.py --samples 40 --blend upper-market.blend
uv run --no-project --python 3.11 --with bpy==4.5.3 python -B art/lane.py
uv run --no-project --python 3.11 --with bpy==4.5.3 python -B art/stalls.py
uv run --no-project --python 3.11 --with bpy==4.5.3 python -B art/vendors.py --blend stallkeepers.blend
uv run --no-project --python 3.11 --with bpy==4.5.3 python -B art/shoppers.py
uv run --no-project --python 3.11 --with bpy==4.5.3 python -B art/walkers.py --blend lantern-walkers.blend
uv run --no-project --python 3.11 --with bpy==4.5.3 python -B art/neighbors.py --blend neighbors.blend
uv run --no-project --python 3.11 --with bpy==4.5.3 python -B art/ram_poses.py
uv run --no-project --python 3.11 --with bpy==4.5.3 python -B art/garland.py --blend eaves-garland.blend
```

</details>

---

## 📄 License & Attribution

[MIT](LICENSE)

> **Fork 说明与致谢**：本仓库基于原作者 [Games55k/antigravity-lantern-fair](https://github.com/Games55k/antigravity-lantern-fair)（MIT 协议）Fork 并持续完善，完整保留原版权、3D 美术资产与宣传片。相比上游主要扩展了：
> - **全界面上元灯市延展**（语义色板统一、主画布屋脊水印/角花/檐线/留白远灯、无输入框页面主题保持、`full-ui.html` 全界面预览页）
> - **轻量化配置热更新**（拆分 `runtimeHash` 与配置同步，避免修改配置时重复注入整包脚本；修复暂停态心跳回收与 `120 FPS` 上限）
> - **跨年春节牌楼倒计时**（2027–2031 自动滚动）
> - **Windows 体验加固**（新增 `install.ps1`、`Win32_Process.CommandLine` 防误杀校验、原子写锁容错与首次安装自动同步本地 `config.json`）
> - **与 [Antigravity Dashboard](https://github.com/wycocoyu/agy-context-dashboard) 无冲突并存**（跳过 `#ag-pulse-*` / Shadow DOM 容器并标记 `data-ag-i18n-ignore`）
