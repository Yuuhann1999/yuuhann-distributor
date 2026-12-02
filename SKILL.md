---
name: yuuhann-distributor
description: Yuuhann 自媒体系列双平台（抖音 + 小红书）视频内容分发 Skill。基于 Ego Lite（ego-browser）将已完成的视频、3:4/4:3 封面与双平台差异化文案自动上传并填写到抖音创作者中心与小红书创作服务平台，完成真实话题实体选择、合集挂载、原创声明与多维度截图验收；内置页面级防误触安全锁，严禁自动点击最终「发布 / 发布笔记」按钮，交由人工确认发布。
---

# Yuuhann Distributor — 抖音 × 小红书 双平台内容分发 Skill

衔接 [`yuuhann-video-studio`](https://github.com/Yuuhann1999/yuuhann-video-studio)（或任意视频剪辑流程），将成品视频与封面一键分发到 **抖音** 与 **小红书** 创作者后台，完成全部表单填写与截图核验，并在最终「发布」按钮前安全停驻。

---

## 一、铁律与安全边界（NEVER BREAK）

1. **绝对禁止自动发布**：脚本自动注入捕获级事件拦截器，屏蔽一切 `发布` / `发布笔记` / `立即发布` 点击；运行结束后**保持 Ego Lite 草稿标签页开启**（`keep: ["p1"]`），展示核验截图，必须由用户亲自点击发布或明确二次确认。
2. **仅上传本地无水印原片**：严禁下载带平台水印的视频二次搬运。
3. **双平台差异化文案（克制干净、零套话）**：
   - **严禁俗套互动尾句**：两个平台均**不要**在介绍结尾加「评论区聊聊」「评论区告诉我」「欢迎讨论」「记得点赞收藏」等模板化套话，讲完信息直接收尾。
   - **抖音**：标题 ≤ 30 字；**简介区不写多余正文（`body: ""`），只打 1–5 个真实 `#话题` 实体**；同时上传 `3:4` 竖封面与 `4:3` 横封面；按需挂载合集；确保选择 `不同时发布`。
   - **小红书**：标题 **严格 ≤ 20 字符（UTF-16 含 Emoji/英文）**；正文写 **80–160 字干练分点摘要**（服务搜索 SEO 与静音收藏，绝不留邮箱/微信/QQ 等引流词，也不写俗套评论引导）+ **5–8 个真实 `.tiptap-topic` 点击话题实体**；**统一使用 `3:4` 竖版封面**（哪怕 16:9 横屏视频，也必须在「设置封面」弹窗里点左侧「裁剪」→ 切「3:4」→「完成」）；自动开启 `原创声明`。

详细双平台规范见 [`references/platform-rules.md`](references/platform-rules.md)。

---

## 二、标准执行流程（4 步走完）

### 第 1 步：准备分发清单（`publish-manifest.json`）
参考 [`examples/manifest.example.json`](examples/manifest.example.json)，在当前视频项目目录生成 `publish-manifest.json`：

```json
{
  "video": "/abs/path/to/video.mp4",
  "cover3x4": "/abs/path/to/cover_3x4.png",
  "cover4x3": "/abs/path/to/cover_4x3.png",
  "verifyDir": "/tmp/yuuhann-distributor",
  "douyin": {
    "title": "抖音标题（严格<=30字）",
    "body": "",
    "topics": ["AI新星计划", "vibecoding大赏", "AI工具"],
    "collection": ""
  },
  "xhs": {
    "title": "小红书标题（严格<=20字）",
    "body": "80-160字干练分点摘要（无俗套评论区套话）",
    "topics": ["AI工具", "VibeCoding", "独立开发", "效率神器"],
    "original": true,
    "coverRatio": "3:4"
  }
}
```

### 第 2 步：运行本地预检（不启动浏览器）
```bash
node scripts/distribute.mjs publish-manifest.json --platform all --dry-run
```
零依赖自动校验：本地视频/封面存在性、MP4 时长（抖音硬限 ≤ 900.1s）、封面比例（3:4 / 4:3）、标题字数上限（小红书 ≤ 20、抖音 ≤ 30）、俗套尾句检测、抖音正文纯标签提醒与小红书敏感引流词预警。

### 第 3 步：驱动 Ego Lite 自动填写草稿
```bash
# 双平台依次填写
node scripts/distribute.mjs publish-manifest.json --platform all

# 或单平台填写
node scripts/distribute.mjs publish-manifest.json --platform xhs
node scripts/distribute.mjs publish-manifest.json --platform douyin
```

### 第 4 步：截图验收并交由人工发布
1. 逐张打开验收截图（`xhs_verify_top.png`、`xhs_verify_body.png`、`douyin_verify_top.png`、`douyin_verify_bottom.png`），确认封面无裁字、标题无截断、所有话题为蓝色/高亮真实实体、`原创声明` / 合集 / `不同时发布` 状态正确，且返回 JSON 满足 `finalPublishClicked: false` 与 `guard.armed === true, guard.blocked === 0`。
2. 展示验收截图并告知对应标签页已在 Ego Lite 保持开启，交由用户确认并手动点击「发布」。

---

## 三、实盘避坑备忘

- **小红书粘性底栏遮挡编辑器**：`<xhs-publish-btn>` 固定底栏会拦截底部指针点击；写入前先将 `.tiptap.ProseMirror` 滚动居中并激活前台焦点（`Page.bringToFront` + `Emulation.setFocusEmulationEnabled`），正文逐行 `Input.insertText + Enter` 写入后再折叠光标到末尾追加话题实体。
- **小红书话题实体校验作用域**：右侧手机预览会镜像复制 DOM，校验话题实体必须限定在 `.tiptap.ProseMirror` 内部（`ed.querySelectorAll('a.tiptap-topic')`）。
- **小红书 3:4 封面防裁切铁律**：上传 16:9 横屏视频时，小红书封面编辑器默认选中 4:3 裁剪框，直接传 `3:4` 竖图会被裁切上下标题；脚本在上传 `cover3x4` 后会自动点击弹窗左侧 **`裁剪`** → 点击比例 **`3:4`** → 点击 **`完成`**，确保横屏视频在小红书瀑布流里依然完美展示完整 3:4 竖版封面。
- **抖音双封面槽位**：依次通过 `选择封面`（3:4 竖封面）与 `设置横封面`（4:3 横封面）上传。
