# 观止东方 · Guanzhi Oriental

**东方文化深度体验产品研发与供应机构** — 品牌官网 + 双语 CMS

把东方文化，转化为可以进入的旅行体验。

[![CI](https://github.com/cvcingcvc-code/guanzhi-oriental-website/actions/workflows/ci.yml/badge.svg)](https://github.com/cvcingcvc-code/guanzhi-oriental-website/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

---

## 这是什么

一个可以直接落地的**完整网站**：React 多路由官网 + Fastify 后端 + PostgreSQL 数据库 + Docker 一键部署。

- **公共官网**：六个路由（首页/关于/能力/入江南/伙伴/联系），内容全部来自 CMS，支持中英双语
- **后台 CMS**：`/admin/homepage` 管理首页七个区块，媒体库上传，草稿/发布双阶段，版本乐观锁
- **合作线索**：公开询盘表单入库 + 后台管理 + CSV 导出 + 邮件通知
- **生产部署**：一台服务器 + Docker，一条命令上线（自动 TLS、自动建表、自动种子数据）

## 快速开始

### Netlify 双语官网

没有线上 API 时，可以直接发布中英文官网。中文从 `/` 进入，英文从 `/en/` 进入。每种语言各有 6 个独立页面，访客切换语言、刷新或分享内页时会保留当前栏目。咨询按钮通过 `mailto:` 打开写信窗口，访客需在邮件应用中确认发送。联系页也可以复制 `hello@guanzhidongfang.com`。请在对外推广前确认邮箱能收信。

- **从 GitHub 发布** 在 [Netlify](https://app.netlify.com/) 中导入此仓库，选择包含 `netlify.toml` 的分支。首次发布可选 `codex/netlify-website`。保持仓库根目录为构建目录，Netlify 会按配置使用 Node 24，执行 `npm run build:netlify` 并发布 `dist/netlify`。
- **手动发布** 在根目录用 Node 24 运行下方命令，随后将 `dist/netlify` 整个目录拖入 [Netlify Drop](https://app.netlify.com/drop)。若使用打包好的 ZIP，请先解压，再提交直接包含 `index.html` 和 `_headers` 的目录。

```bash
npm ci
npm run build:netlify
```

构建会检查所有页面的导航、语言链接、图片和咨询地址。Netlify 的 Git 构建使用站点 `URL` 来生成完整的分享链接、规范链接和站点地图。也可以在构建时设置 `PUBLIC_BASE_URL` 为实际的 HTTPS 站点根地址。未指定域名的手动包保持可移植性，使用相对站点根目录的链接，并省略规范链接和站点地图。

静态内容来自 [中文内容和联系方式](src/content/public-content.ts) 与 [英文公开内容快照](src/netlify/home.en.json)。内容变更后需重新构建发布。此版本不访问数据库、不提供后台和在线表单，也不保存咨询信息。构建无需任何密钥。请只发布 `dist/netlify`，保留 `_headers` 和 `404.html`，不要配置将所有路径重写到首页的规则。

以下两种方式适用于需要 CMS 和询盘入库的全栈版本。

### 方式一　使用 Docker 在服务器上部署

详见 [`docs/DEPLOY.md`](docs/DEPLOY.md)，核心三步：

```bash
git clone https://github.com/cvcingcvc-code/guanzhi-oriental-website.git
cd guanzhi-oriental-website
cp .env.production.example .env   # 填入域名、数据库密码、JWT_SECRET、管理员账号
docker compose -f compose.prod.yaml up --build -d
```

完成后 `https://你的域名` 即可访问（TLS 自动签发），`/api/v1/health` 返回 ok 表示后端就绪。
前端在容器内构建，**服务器不需要 Node**。首次启动自动执行数据库 migration 与 seed（创建管理员和首页内容）。

### 方式二　本地开发全栈联调

要求 Node.js 24、npm、Docker Engine 与 Docker Compose。

```bash
npm ci
cd backend && npm ci && cd ..
cp .env.docker.example .env
docker compose up --build -d        # 启动 PostgreSQL + Fastify
npm run dev                          # 前端 http://localhost:3000
```

- 前端：`http://localhost:3000`（Vite 将 `/api` 代理到 Fastify）
- 后端：`http://127.0.0.1:8080`，健康检查 `GET /api/v1/health`
- PostgreSQL：仅容器网络内可达

## 技术栈

| 层级 | 技术 |
|------|------|
| 前端框架 | React 18 + TypeScript + React Router 7 |
| 构建 | Vite 6 |
| 样式与动效 | 原生 CSS Custom Properties + 零内联样式过渡动效（严格 CSP 兼容） |
| 后端 | Node.js 24 + Fastify 5 + Zod 4 |
| 数据库 | PostgreSQL 17 + Drizzle ORM |
| 认证 | JWT（每次请求核对账号与会话版本）+ bcrypt |
| 部署 | Docker Compose + Caddy（自动 TLS） |
| CI | GitHub Actions（前后端类型检查 + 单测 + 构建 + 生产依赖审计门禁 + 容器部署验收） |

## 项目结构

```
├── index.html                 # Vite 入口 HTML（字体预载 + OG meta）
├── public/                    # 静态资源（构建时原样拷贝）
│   ├── images/                # 图片（optimized webp + client-design 章节图）
│   ├── videos/                # Hero 背景视频（hero-loop.mp4）
│   └── fonts/                 # 自托管中英文字体（woff2）
├── src/
│   ├── main.tsx               # React 入口
│   ├── App.tsx                # 公共多路由网站与共享导航外壳
│   ├── admin/                 # CMS 后台前端（/admin/homepage）
│   ├── content/               # API 客户端、fallback、DTO 解析
│   ├── public/                # 页面模型、CTA dispatcher、咨询 Dialog 与测试
│   ├── i18n/                  # 多语言 UI 文案
│   └── index.css              # 全局字体、色彩、导航与响应式样式入口
├── backend/
│   ├── src/
│   │   ├── app.ts             # Fastify 组装（helmet/CORS/限流/JWT/静态媒体）
│   │   ├── routes/            # 公共内容、admin 页面/媒体/线索/设置/账号、认证
│   │   ├── plugins/auth.ts    # authenticate / requireAdmin
│   │   ├── media/             # 上传服务（魔数检测、路径穿越防护、SVG 禁令）
│   │   ├── content/           # 内容协议验证与 Public DTO
│   │   ├── db/                # Drizzle schema、连接池
│   │   └── scripts/           # migrate.ts / seed.ts
│   ├── tests/                 # 后端路由、认证、媒体与内容测试
│   ├── integration/           # 隔离 PostgreSQL 集成测试
│   ├── drizzle/               # 数据库 migration
│   └── Dockerfile             # API 多阶段构建
├── Dockerfile.web             # 前端+Caddy 一体镜像（服务器无需 Node）
├── compose.yaml               # 本地：db + api
├── compose.prod.yaml          # 生产：caddy + db + api
├── deploy/
│   ├── Caddyfile              # TLS、静态托管、/api 与 /uploads 反代、SPA 回退、CSP
│   └── backup-db.sh           # 数据库每日备份
├── docs/
│   ├── DEPLOY.md              # 生产部署指南（3 步上线）
│   ├── backend/               # 后端架构、API、配置文档
│   ├── content-contract.md    # 内容协议
│   └── homepage-cms.md        # CMS 边界与 QA 清单
├── .github/workflows/ci.yml   # CI（5 个 job）
├── LICENSE                    # MIT（代码）+ 内容版权边界
└── CONTRIBUTING.md            # 协作开发指南
```

## 测试与质量

```bash
npm test                       # React 与客户端测试
node --test tests/*.test.js    # 页面结构、接口契约和备份脚本
npm run build
npm run build:netlify           # 预渲染并验证双语静态站
npm audit --omit=dev --audit-level=high

cd backend
npm run typecheck
npm test
npm run test:postgres          # 需要 Docker，使用独立临时库
npm run build
npm audit --omit=dev --audit-level=high
```

PR 与推送至 master 时会触发 CI，覆盖前后端构建、单元测试、生产依赖审计和容器验收。独立 PostgreSQL 集成测试目前需单独运行，覆盖会话撤销、并发管理员操作、草稿隔离、审计回滚与媒体引用。

升级已有环境时先验证备份，在启动新版本 API 前执行 `npm run db:migrate`。Compose 已在启动命令中包含迁移。历史登录令牌会失效，请重新登录。普通页面写入和发布需要携带版本号，详见 [API 说明](docs/backend/API.md) 和 [审查记录](docs/backend/REVIEW-2026-12.md)。

## 全栈版内容与 CMS 使用说明

### 公共官网

六个路由共用 `GET /api/v1/content/pages/home?locale=zh-CN|en` 的首页文档，品牌名、站点语言与联系邮箱来自 `GET /api/v1/content/settings`。关闭区块后前台会同步隐藏相应入口。语言切换失败时保留当前内容，首次加载失败时显示内置中文内容。

### 后台 CMS（/admin/homepage）

1. 用管理员账号登录（账号由部署时的 `ADMIN_EMAIL`/`ADMIN_PASSWORD` 种子创建）
2. 读取完整中英文首页，编辑七个 Typed Blocks（hero/about/capabilities/motifs/jiangnan/partners/contact）
3. 根据当前字段选择图片或 MP4 视频。上传图片支持 JPEG、PNG、WebP 和 AVIF。PDF 可通过媒体接口管理。
4. 保存双语草稿不会改动线上内容。由 `ADMIN` 确认版本并发布后，官网即可读取新内容。
5. 草稿以 revision 检测并发修改。如果其他人已先保存，旧编辑器会收到 409，请重新读取并处理冲突。

后台支持筛选和分页查看合作线索、变更状态、添加跟进备注和导出 CSV。部署时可选配置 Resend 邮件通知。

### 首次上线后必做

- [ ] 用 `/admin/homepage` 登录后，在“账号与设置”中立即修改种子管理员密码。修改后需重新登录。
- [ ] 验收清单见 [`docs/DEPLOY.md`](docs/DEPLOY.md)（首页/健康检查/CMS/询盘/HTTPS）

## 设计系统

首页以园林月洞门为取景框。未绑定自定义媒体时，通过按钮、方向键或水平滑动切换三处场景。已绑定的视频优先展示，只有自定义封面时可独立展示封面。选择减少动态效果时视频默认暂停。首页的五个入口、主导航及按钮随可见区块同步变化。

| 变量 | 色值 | 用途 |
| --- | --- | --- |
| `--paper` | `#f7f5ef` | 纸色背景 |
| `--ink` | `#172f29` | 主文字和操作按钮 |
| `--vermilion` | `#a53e2b` | 印章、强调行和当前导航 |
| `--faded` | `#52615b` | 次要文字 |
| `--line` | `#23382e35` | 分隔线 |

### 字体与图片维护

中文标题使用 Noto Serif CJK SC 的本地子集，英文字体使用 Source Serif 4。子集未包含的字符由系统字体补齐。字体[授权文件](public/fonts/garden-sc-LICENSE.txt)和图片各档尺寸均已随仓库提交，日常构建无需生成素材。

- 如更新内置中文文案，可用安装了 fontTools 和 Brotli 的 Python 运行 `python3 scripts/subset-serif.py /path/to/NotoSerifCJK-Regular.ttc`。
- 如更换 `public/images/client-design` 的 3840 像素宽章节原片，先在 `backend` 中执行 `npm ci`，再回到根目录运行 `node scripts/prepare-chapter-images.mjs`。脚本仅生成本地 WebP 尺寸变体。CMS 上传的图片保持服务端返回的地址。
- 样式入口为 `src/index.css`，页面布局与咨询面板分别在 `src/client-overrides.css` 和 `src/interaction-enhancements.css`。旧版 `scripts/extract-client-design.mjs` 会覆盖样式入口，更新照片时请使用上面的图片脚本。

### 本地验收记录

2026 年 12 月使用隔离的 Caddy、Fastify、PostgreSQL 17 和 Chromium 验证。测试数据和证书均为本地创建，外部邮件未启用。

| 检查范围 | 结果 |
| --- | --- |
| 官网中英文六条路由 | 每种语言从 320 到 1920 像素检查 16 种宽度，共 192 组。检查横向溢出、标题、活动导航、首屏图文位置和图片加载。 |
| 后台 | 登录、首页编辑器、七个区块、线索与设置共 11 个视图，每个检查 15 种宽度，含手机端详情焦点与返回。 |
| 无障碍 | axe-core 4.14.1 在 21 种页面和交互状态下未报告所选 WCAG A/AA 规则违规。另用键盘验证跳至正文、菜单、咨询表单和媒体选择器。自动检查不能替代读屏软件实测。 |
| 真实请求 | 通过 HTTPS 发送咨询，登录后筛选线索、检查详情、修改状态、添加备注、下载 CSV 并退出。上传 MP4 后在开启和关闭减少动态效果的情况下验证播放与暂停，最后还原内容。 |
| 首页照片 | 1440 像素桌面（1 倍像素密度）与 390 像素手机（2 倍像素密度）加载全部六张图的响应体合计 234,676 字节。相应六张原片共 2,430,618 字节。此数据仅统计图片，实际用量随屏幕和媒体配置而变化。 |

## 更多文档

| 文档 | 内容 |
|------|------|
| [`docs/DEPLOY.md`](docs/DEPLOY.md) | 生产部署（架构、3 步上线、运维、备份恢复、回滚） |
| [`docs/backend/README.md`](docs/backend/README.md) | 后端架构与项目结构 |
| [`docs/backend/API.md`](docs/backend/API.md) | API 接口说明 |
| [`docs/backend/CONFIGURATION.md`](docs/backend/CONFIGURATION.md) | 环境变量与配置 |
| [`docs/content-contract.md`](docs/content-contract.md) | 内容协议与接入方式 |
| [`docs/homepage-cms.md`](docs/homepage-cms.md) | CMS 边界、草稿/发布模型、QA 清单 |
| [`docs/DEVELOPER-HANDOFF.md`](docs/DEVELOPER-HANDOFF.md) | 新成员从 GitHub 加入到完整交付 |
| [`CONTRIBUTING.md`](CONTRIBUTING.md) | 分支、提交与协作约定 |

## 开源说明

- **代码**：基于 [MIT License](LICENSE) 开源，可自由使用、修改、分发
- **内容**：品牌名称、文案、图片、设计资产**不在 MIT 范围内**（详见 [LICENSE](LICENSE) 内容版权边界）——以本仓库为模板建站请替换全部品牌内容
- 欢迎通过 Issue 反馈问题、通过 PR 贡献改进（约定见 [CONTRIBUTING.md](CONTRIBUTING.md)）

## 待完成

| 优先级 | 任务 |
|--------|------|
| P0 | 真实产品摄影图片（替换部分占位图） |
| P0 | 微信二维码（替换 Contact 占位） |
| P1 | 甲方确认 About 之外六个英文首页 block 的 draft 文案 |
| P2 | UptimeRobot 等外部可用性监控接入 |

---

观止东方 Guanzhi Oriental｜运营主体：北京见山观止文化有限公司
