# BOOM · 综合兴趣社区智能检索、个性化推荐与 AI 共读平台（前端）

BOOM 毕业设计项目的 PC Web 前端工程，基于 **Vue 3 + Vite + Pinia + Vue Router + Element Plus + Lucide** 构建，提供日夜双主题统一的阅读发现流、站内 AI 伙伴流式共读、四策略检索与全站 AI 问答、社区周报、透明兴趣画像与管理端实验中心。

- 配套后端仓库：[Wkey999/big-event](https://github.com/Wkey999/big-event)（默认分支 `master`）
- 本仓默认分支：`main`
- 目标终端：PC Web 桌面端（日夜双主题、可折叠侧栏；移动端适配不在当前范围）

---

## 目录

- [页面功能全景](#页面功能全景)
- [前端技术栈](#前端技术栈)
- [核心工程亮点](#核心工程亮点)
- [路由一览表](#路由一览表)
- [项目目录结构](#项目目录结构)
- [本地开发与测试验收](#本地开发与测试验收)
- [部署与静态资源注意事项](#部署与静态资源注意事项)

---

## 页面功能全景

| 页面 / 入口 | 路由 | 核心功能与交互特性 |
|---|---|---|
| **首页发现流** | `/` | **236px 可折叠左侧栏** + 日夜双主题切换；发现 / 热门 / 关注 / 收藏 / 历史五模式切换与全站频道导航；**1+2 精选卡片区** + 语音简报与偏好工具条（`AiBriefingCard`）；推荐卡片克制展示单枚**可解释推荐信号轻标签**（`recommendationSignal`）与中文推荐理由；支持原地「少推荐此频道」即时反馈与撤销。 |
| **文章阅读与站内伙伴共读** | `/read/:id` | DOMPurify 富文本安全渲染；右侧**非模态 AI 伙伴抽屉**（`ReadingPartner.vue`）接入 Spring AI SSE 逐字流式共读、多轮短历史、停止生成、快捷提问芯片（`总结核心要点` / `对比文中观点` / `这类少推荐`）与模式轻徽标（`AI 深度共读` vs `本地证据摘录（降级）`）；点击引用卡片在正文执行**跨节点 `<mark>` 段落级高亮定位**；伙伴展开时作者/点赞/收藏转为正文上方紧凑工具条，全程可见可点；支持评论互动与语音朗读。 |
| **搜索社区** | `/search` | 支持关键词、频道、时间范围与完整**四策略切换**（`混合检索` / `BM25` / `向量语义` / `MySQL LIKE`，兼容 `最新发布` / `最受欢迎`）；内置**按账号隔离的本地搜索历史**（`searchHistory.js`，最多 12 条去重胶囊，支持一键回填、单删与清空）；URL 同步筛选条件，结果栏明示当前执行策略、命中字段与服务端耗时。 |
| **全站 AI 检索** | `/ask` | 面向全站已发布内容的流式 AI 问答与真实引用卡片；支持平台限额免费体验与个人自带 API Key（仅存当前标签页内存，不落盘、不回退平台密钥）；内置**按账号隔离的会话本地持久化**（`askSession.js`，最多 10 轮 / 48 KB 自动裁剪 / 15 分钟上下文 TTL）及「开启新对话」。 |
| **社区周报** | `/digest` | 展示每日机器人定时采集生成的「每日精选」与「每周周报」归档；纯安全结构化 Markdown 渲染（零 `v-html`）；支持 **`useVoice` 语音朗读联动**、**分频道胶囊筛选**与**一键导出结构化 `.md` 文件**；管理员登录可见「立即生成今日日报 / 本周周报」一键触发按钮。 |
| **个人中心** | `/profile` | 默认展示**「兴趣与足迹」工作台**：包含动态兴趣频道权重进度条、一键重算同步推荐、「已减少推荐的频道」长期增删管理（与首页推荐缓存实时同步），以及已浏览 / 点赞 / 收藏 / 评论 / 关注 5 项 KPI 与近期浏览/点赞收藏足迹；另提供个人资料编辑（9 款预设头像 + 自定义上传）与账号安全。 |
| **创作工作台** | `/creator` | 创作者个人文章管理（草稿 / 已发布筛选）；写作弹窗按需异步加载 WangEditor 富文本编辑器；独立编辑接口预填完整正文，不误增阅读量。 |
| **AI 模型评测榜** | `/leaderboard` | 展示对话、编程建站、搜索、视觉、Agent 五个维度的公开评测快照、排名变化与来源外链；无有效快照时展示空态，不填充虚构分数。 |
| **管理端实验中心与后台** | `/admin/lab`<br>`/admin/feeds`<br>`/admin/articles`<br>`/admin/categories`<br>`/admin/settings` | 独立 `AdminLayout` 与路由/接口双重管理员守卫（`role=1`）：<br>· **`/admin/lab` 三 Tab 工作台**：① 检索日志统计（7/30/90 天窗口、策略分布、日趋势、热门词与零结果词 Top 10）；② 四策略实时检索对照（2×2 Top 5 命中字段与摘录）；③ P4 千篇与 MIND-small 冻结实验总览 + 现场三路推荐对照；<br>· **`/admin/feeds`**：白名单自动发布与人工审核采编管理；<br>· 另含全站内容管理、频道启停管理和系统功能开关。 |
| **文档助手与休闲小游戏** | `/documents`<br>`/games` | `/documents` 依据后端功能开关动态开放，对接本地长文档解析与多策略检索；`/games` 按需加载同源游戏 iframe，支持暂停/继续/退出，离开频道自动销毁不占首页主包。 |

---

## 前端技术栈

| 类别 | 技术选型 | 版本 |
|---|---|---|
| 核心框架 | Vue 3 · Vite · Pinia · Vue Router | Vue `3.5.40` · Vite `8.1.5` · Pinia `4.0.2` · Vue Router `5.2.0` |
| UI 与图标 | Element Plus（按需自动引入）· `@lucide/vue` | Element Plus `2.14.5` · Lucide `1.94.0` |
| 富文本与安全 | WangEditor · DOMPurify | `@wangeditor/editor` `5.1.23` · `dompurify` `3.4.16` |
| 请求与构建 | Axios · `unplugin-auto-import` · `unplugin-vue-components` | Axios `1.20.0` |
| 自动化测试 | Node 内置测试运行器 (`node --test`) + 构建分包守卫脚本 | Node `^22.18.0 \|\| >=24.12.0` |

---

## 核心工程亮点

1. **单一语义主题令牌表（`src/styles/desktop-theme.css`）**
   - 统一维护浅色（Editorial Paper）与暗色（`:root.boom-dark` Deep Midnight Slate）全站表面层级、文字对比度、主按钮变量（`--btn-primary`）与 Element Plus 覆盖变量，收口重复暗色定义，保障日夜双主题全页面视觉一致。
2. **路由与重型模块懒加载分包守卫（91 chunks，最大 224.86 kB）**
   - 全路由动态 `import()`；Element Plus 通过 `unplugin-vue-components` 按需引入；WangEditor 经 `defineAsyncComponent` 延迟至写作弹窗打开加载，并由 `build/editor-entry.js` 基于上游 MIT source map 拆分单体包。
   - 构建门禁 `npm run check:build`（`scripts/check-build.mjs`）强制校验所有 JS 分包 `< 500 kB` 且首页/创作列表不提前拉取编辑器与游戏资源（实测 **91 个 JS chunks，最大 224.86 kB**）。
3. **本地 98 张 Chinese-CLIP 语义封面去重匹配（`src/utils/covers.js`）**
   - `public/editorial/` 内置 **98 张** 本地编辑配图，离线由 Chinese-CLIP ViT-B/16（int8）预计算图文候选排序与近重复相似度矩阵写入 `src/data/coverIndex.json`（覆盖 1,015 篇索引与 481 对近重复关系）。
   - 运行时纯前端零模型推理即可完成主题匹配、流内去重与邻近防重，并带有关键词规则兜底；绝不覆盖作者原图。
4. **跨节点原文引用高亮（`src/utils/citation.js`）**
   - 基于 `document.createTreeWalker` 与 UTF-16 文本节点偏移映射，在 DOMPurify 净化后的文本节点上精准计算唯一匹配区间并包裹 `<mark>`，支持跨内联标签高亮且永不重新解析 HTML。
5. **语音交互与朗读队列（`src/composables/useVoice.js`）**
   - 结合 `AudioWorklet`（16 kHz 单声道 PCM 采集 -> `POST /article/voice/transcribe`）与浏览器 `SpeechSynthesis` 顺序朗读队列（`speechQueue`），复用于首页语音简报、站内伙伴问答及社区周报整期朗读。

---

## 路由一览表

| 路径 | 视图组件 | 布局 / 访问守卫 | 说明 |
|---|---|---|---|
| `/login` | `LoginView.vue` | 独立页（已登录自动跳 `/`） | 账号登录 |
| `/register` | `RegisterView.vue` | 独立页 | 新用户注册 |
| `/` | `HomeView.vue` | `CommunityLayout` · 需登录 | 首页发现流（`mode=recommend\|popular\|following\|saved\|history`） |
| `/search` | `SearchView.vue` | `CommunityLayout` · 需登录 | 社区检索（四策略 + 搜索历史） |
| `/ask` | `AskView.vue` | `CommunityLayout` · 需登录 | 全站 AI 检索（会话持久化） |
| `/digest` | `DigestView.vue` | `CommunityLayout` · 需登录 | 社区日报 / 周报（朗读 + 筛选 + 导出） |
| `/read/:id` | `ArticleReadView.vue` | `CommunityLayout` · 需登录 | 文章阅读详情与站内 AI 伙伴 SSE 共读 |
| `/creator` | `article/ArticleManageView.vue` | `CommunityLayout` · 需登录 | 创作者个人文章管理与富文本写作 |
| `/profile` | `profile/ProfileView.vue` | `CommunityLayout` · 需登录 | 个人中心（透明画像 + 少推荐管理 + 足迹 + 资料安全） |
| `/leaderboard` | `LeaderboardView.vue` | `CommunityLayout` · 需登录 | AI 模型评测榜 |
| `/documents` | `DocumentAssistantView.vue` | `CommunityLayout` · 需登录 + 后端功能开关 | 本地长文档解析与 RAG 助手 |
| `/games` | `GamesView.vue` | `CommunityLayout` · 需登录 | 小游戏频道（按需加载同源 iframe） |
| `/admin/articles` | `article/ArticleManageView.vue` | `AdminLayout` · 需管理员 (`role=1`) | 全站文章内容管理 |
| `/admin/categories` | `category/CategoryManageView.vue` | `AdminLayout` · 需管理员 (`role=1`) | 全站频道管理 |
| `/admin/feeds` | `FeedManageView.vue` | `AdminLayout` · 需管理员 (`role=1`) | 资讯采编、白名单与人工审核 |
| `/admin/lab` | `admin/LabView.vue` | `AdminLayout` · 需管理员 (`role=1`) | 实验中心与检索日志分析（三 Tab） |
| `/admin/settings` | `admin/SettingsView.vue` | `AdminLayout` · 需管理员 (`role=1`) | 系统功能开关 |
| `/:pathMatch(.*)*` | `NotFoundView.vue` | 独立页 | 404 兜底页（`/article`、`/category` 自动重定向） |

---

## 项目目录结构

```text
big-event-web/
├── public/
│   ├── editorial/              # 98 张本地语义封面图库
│   ├── avatars/                # 预设头像资源
│   ├── games/orbipom/          # 同源小游戏静态资源（构建原样复制，不进主包）
│   └── boom-mic.js             # AudioWorklet 16kHz 麦克风采集处理器
├── build/
│   └── editor-entry.js         # WangEditor 5.1.23 模块化拆包入口脚本
├── scripts/
│   ├── check-build.mjs         # 生产构建体积与懒加载门禁脚本
│   └── *.test.mjs              # 37 项 Node 单元测试（流式问答、伙伴 SSE、引用高亮、封面、语音、P6 润色等）
├── src/
│   ├── api/                    # 后端 REST / SSE 接口封装（article / partner / digest / lab / profile / feed 等）
│   ├── components/             # ReadingPartner、AiBriefingCard、AiSettingsDialog、InterestOverview 等
│   ├── composables/            # useFeed、useVoice、useCovers、useGlass
│   ├── data/
│   │   └── coverIndex.json     # Chinese-CLIP 离线预计算语义配图索引
│   ├── router/index.js         # 路由表与登录 / 管理员 / 功能开关守卫
│   ├── stores/                 # Pinia 状态（user / features）
│   ├── styles/
│   │   └── desktop-theme.css   # 日夜双主题唯一语义令牌源
│   ├── utils/                  # covers.js、citation.js、digestTools.js、searchHistory.js、askSession.js、recommendationSignal.js 等
│   └── views/                  # 社区页面与管理端视图（layout / admin / article / category / profile）
├── vite.config.js              # Vite 构建、分包与 /api 代理配置
└── package.json
```

---

## 本地开发与测试验收

### 1. 安装依赖与启动开发服务器

确保配套后端 [Wkey999/big-event](https://github.com/Wkey999/big-event) 已运行（标准开发模式默认监听 `http://127.0.0.1:8080`；隔离桌面模式运行于 `18086`）：

```powershell
# 安装依赖（已有 node_modules 可跳过）
npm install

# 启动本地开发服务（默认 http://127.0.0.1:5173，/api 自动代理至后端 8080）
npm run dev

# 如需指向其他本地后端端口（如隔离演示后端 18086），可通过环境变量覆盖代理目标：
$env:API_PROXY_TARGET = "http://127.0.0.1:18086"
npm run dev -- --host 127.0.0.1 --port 15179 --strictPort
```

### 2. 自动化测试与生产构建门禁

```powershell
# 运行全量前端单元测试（37/37 通过）
node --test scripts/*.test.mjs

# 生产构建（输出至 dist/）
npm run build

# 构建产物分包与懒加载守卫检查（校验 91 chunks 均 < 500 kB，编辑器与游戏不进入首页主包）
npm run check:build
```

---

## 部署与静态资源注意事项

1. **反向代理与 History 路由**：生产环境由 Nginx 托管 `dist/` 静态文件，将 `/api/` 反向代理至后端并剥离 `/api` 前缀；社区路由使用 Vue Router History 模式，刷新回退至 `index.html`，但缺失的静态资源路径应返回 `404`。
2. **小游戏静态目录**：`/games/orbipom/` 应直接走静态文件服务，保留 JS / CSS / 音频 / 字体的正确 MIME 类型，不存在的文件返回 `404` 而非回退至 `index.html`；资源版权声明见 `public/games/orbipom/NOTICE.md`。
3. **WangEditor 版本固定**：`build/editor-entry.js` 严格校验 `@wangeditor/editor` `5.1.23` 源文件结构，`npm ci` 后构建时自动恢复模块化入口至 `node_modules/.cache/big-event-editor`，无需手工初始化。
4. **隐私与凭据安全**：前端不保存任何数据库密码或后端密钥；用户填写的个人模型 API Key 仅驻留当前页面内存，刷新或退出即清除。
