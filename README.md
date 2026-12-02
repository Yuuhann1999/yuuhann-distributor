<div align="center">

<img src="docs/assets/hero-banner.png" alt="Yuuhann Distributor · 抖音 × 小红书 双平台视频自动分发引擎" width="100%">

<h1>Yuuhann Distributor</h1>

<p><b>视频、封面和文案做好之后，用 Ego Lite 一键填好抖音与小红书发布草稿。自动上传无水印原片、适配双比例封面、点选真实话题实体、挂载合集与原创声明，并挂上页面级防误触锁，把最终「发布」按钮留给你亲自确认。</b><br>
<i>Dual-platform video distribution skill (Douyin &amp; Xiaohongshu) for Codex, Claude Code &amp; Antigravity powered by Ego Lite. Preflight-validated, cover-ratio aware, real topic entities, and human-confirmed publish safety.</i></p>

<p>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-MIT-059669.svg" alt="MIT License"></a>
  <img src="https://img.shields.io/badge/Agent_Skill-SKILL.md-2563EB" alt="Agent Skill">
  <img src="https://img.shields.io/badge/Platforms-Douyin_%7C_Xiaohongshu-FF2442" alt="Douyin & Xiaohongshu">
  <img src="https://img.shields.io/badge/Browser-Ego_Lite-0EA5E9" alt="Ego Lite Powered">
  <img src="https://img.shields.io/badge/Publish_Safety-Human_Confirmed-10B981" alt="Human Confirmed Publish">
</p>

<p>
  <a href="#-为什么做这个-skill">设计初衷</a> ·
  <a href="#-双平台差异化策略">双平台规范</a> ·
  <a href="#-安全底线永不自动发布">安全锁机制</a> ·
  <a href="#-核心能力与脚本套件">脚本套件</a> ·
  <a href="#-快速开始">快速开始</a> ·
  <a href="#-yuuhann-自媒体-skill-系列">系列生态</a>
</p>

</div>

---

## 💡 为什么做这个 Skill

剪完一条高清成片、做好 `3:4` 和 `4:3` 封面后，最消耗精力的往往是“临门一脚”的机械重复操作：

1. **多平台后台来回切**：传完抖音再传小红书，反复传视频、传封面、选话题弹窗、点原创声明、挂合集；
2. **不同平台规则完全不同**：小红书标题上限 20 字且吃干练摘要 SEO，抖音上限 30 字且更适合极简纯 `#话题`；横屏视频在小红书默认 4:3 封面框，上传 3:4 竖图后必须去左侧「裁剪」切回 `3:4` 才不会被裁掉顶部标题；
3. **担心自动化误发事故**：没人想让脚本在自己没看过成品草稿前，偷偷点下「发布」。

`yuuhann-distributor` 聚焦自媒体创作者最常用的 **抖音 + 小红书** 双平台，基于 **Ego Lite（`ego-browser`）** 直接复用你的真实登录态，把从本地预检到草稿就绪的脏活累活全自动跑完，同时用**页面级捕获拦截器**死守最后一道防线——**只填草稿、截图验收、绝不自动点发布**。

---

## 🎯 双平台差异化策略

本 Skill 拒绝一套文案全网机械复制，也不写油腻的“评论区聊聊 / 告诉我 / 一键三连”模板尾句：

| 维度 | 抖音（`creator.douyin.com`） | 小红书（`creator.xiaohongshu.com`） |
| :--- | :--- | :--- |
| **标题上限** | **≤ 30 字**（本地预检硬拦截） | **≤ 20 字符**（按 UTF-16 严控，含 Emoji / 英文） |
| **简介 / 正文** | **极简纯 `#话题` 模式**（`body: ""`，不堆砌多余文字） | **80–160 字干练分点摘要**（服务搜索 SEO 与静音收藏，无俗套尾句） |
| **话题实体** | 1–5 个真实点击选中的 `#话题` 实体 | 5–8 个真实 `.tiptap-topic` 可点击话题实体（零纯文本 `#` 残留） |
| **封面上传** | 同时上传 **3:4 竖封面 + 4:3 横封面** 双槽位 | **统一 3:4 竖版封面**：上传后自动点左侧 `裁剪` → 切 `3:4` → `完成`（横屏视频同样无裁切） |
| **附加配置** | 可选自动挂载指定合集 · 默认选 `不同时发布` | 原创视频自动勾选并确认 `原创声明` · 敏感站外引流词预警 |

完整规范见 [`references/platform-rules.md`](./references/platform-rules.md)。

---

## 🛡️ 安全底线：永不自动发布

- **页面级捕获拦截锁（Capture-Phase Guard）**：脚本进入创作者页面后第一时间注入捕获期事件监听，拦截一切对 `发布`、`发布笔记`、`立即发布` 按钮的程序化点击；
- **保留现场 + 截图验收**：填写与独立校验完成后，脚本自动截取顶部封面区、正文/话题区与底部设置区截图，并在 Ego Lite 中**保留草稿标签页打开（`keep: ["p1"]`）**；
- **人工确认兜底**：最终由创作者亲眼确认截图或切换到 Ego Lite 页面，手动按下「发布」。

---

## 🧰 核心能力与脚本套件

全部脚本基于 **纯 Node.js（零第三方 npm 依赖）+ Ego Lite CLI** 实现，开箱即用：

| 文件 | 职责 |
| :--- | :--- |
| [`scripts/distribute.mjs`](./scripts/distribute.mjs) | 统一总入口：先跑预检，再按 `--platform all\|douyin\|xhs` 依次驱动平台填表并输出结构化验收报告 |
| [`scripts/validate-manifest.mjs`](./scripts/validate-manifest.mjs) | 纯 Node 零依赖预检：直接解析 MP4/MOV `mvhd` 校验抖音 ≤ 900s 时长红线、校验 PNG/JPEG 封面比例、20/30 字标题上限、俗套尾句检测与小红书引流词预警 |
| [`scripts/publish-xhs.mjs`](./scripts/publish-xhs.mjs) | 小红书自动填表器：上传等待 → 前台激活防节流 → 居中防粘性底栏遮挡 → 逐行正文 + 真实话题点选 → 上传 3:4 封面并自动切 `裁剪 → 3:4` → `原创声明` 确认 → 截图留页 |
| [`scripts/publish-douyin.mjs`](./scripts/publish-douyin.mjs) | 抖音自动填表器：旧草稿清理 → 上传等待 → 标题写入 → 1–5 真实 `#话题` 点选 → 3:4 & 4:3 双封面上传 → 可选合集挂载 → `不同时发布` → 截图留页 |
| [`examples/manifest.example.json`](./examples/manifest.example.json) | 标准化双平台分发清单模板 |

---

## 🚀 快速开始

### 前置依赖
- Node.js `>= 18`
- 已安装并登录好抖音与小红书创作者中心的 [Ego Lite（`ego-browser`）](https://github.com/ego-browser)

### 1. 安装 Skill
克隆到你的本地 Agent Skills 目录（Codex / Claude Code / Antigravity 均可直接加载 `SKILL.md`）：

```bash
git clone https://github.com/Yuuhann1999/yuuhann-distributor.git ~/.agents/skills/yuuhann-distributor

# 按需软链到你使用的 Agent 工具目录
ln -sfn ~/.agents/skills/yuuhann-distributor ~/.claude/skills/yuuhann-distributor
ln -sfn ~/.agents/skills/yuuhann-distributor ~/.codex/skills/yuuhann-distributor
ln -sfn ~/.agents/skills/yuuhann-distributor ~/.gemini/config/skills/yuuhann-distributor
```

### 2. 命令行直接调用（或直接让 Agent 调用 `$yuuhann-distributor`）

```bash
# 第一步：仅做本地预检（不打开浏览器）
node ~/.agents/skills/yuuhann-distributor/scripts/distribute.mjs publish-manifest.json --platform all --dry-run

# 第二步：自动填好双平台草稿并截图留页验收
node ~/.agents/skills/yuuhann-distributor/scripts/distribute.mjs publish-manifest.json --platform all

# 也可只跑单个平台
node ~/.agents/skills/yuuhann-distributor/scripts/distribute.mjs publish-manifest.json --platform xhs
node ~/.agents/skills/yuuhann-distributor/scripts/distribute.mjs publish-manifest.json --platform douyin
```

---

## 🐱 Yuuhann 自媒体 Skill 系列

| Skill | 职责 | 仓库 |
| :--- | :--- | :--- |
| **Yuuhann Video Studio** | 内容驱动的 AI 视频导演、双轨剪辑、配音时间轴与双比例 IP 封面生产 | [`Yuuhann1999/yuuhann-video-studio`](https://github.com/Yuuhann1999/yuuhann-video-studio) |
| **Yuuhann Distributor** | 抖音 × 小红书 双平台差异化文案适配、自动草稿填写与人工确认安全分发 | [`Yuuhann1999/yuuhann-distributor`](https://github.com/Yuuhann1999/yuuhann-distributor) |

---

## 🙏 致谢与灵感来源

本 Skill 的安全拦截与状态机验证思路受到 [`oil-oil/video-publisher-skill`](https://github.com/oil-oil/video-publisher-skill) 的启发，并结合 **抖音 + 小红书** 创作者后台 2026 实盘交互做了精简重写与差异化适配。

## 📄 License

[MIT License](./LICENSE) © 2026 Yuuhann
