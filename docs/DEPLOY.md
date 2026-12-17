# 观止东方 · 硬件环境声明与生产部署指南

> 目标形态：一台云服务器（2核 4G 起步）+ Docker，公网仅暴露 80 / 443 端口。
> 服务器**只需要安装 Docker，不需要安装 Node.js 或 PostgreSQL**——前端在容器内自动构建并注入真实域名。
> 本指南对应 `compose.prod.yaml` + `deploy/Caddyfile` + `Dockerfile.web`，约 5 分钟即可从空白服务器完成 HTTPS 上线。

---

## 一、服务器硬件与云资源环境声明（可直接用于采购立项 / 甲方交付说明）

### 1. 分阶段硬件配置标准

| 部署阶段 | 适用业务量级 | CPU | 内存 (RAM) | 系统与数据盘 (SSD) | 公网带宽 | 备注说明 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **起步版（最低要求）** | 初期品牌展示（日均访问 PV < 5,000） | **2 vCPU** | **4 GB** | **40 GB ESSD/SSD** | 3 ~ 5 Mbps（或按流量计费） | **注意**：首次容器内构建前端 TypeScript/Vite 峰值需约 1.5 GB 内存，**不建议使用 1G/2G 内存机器**（若仅 2G 需提前挂载 2G Swap 虚拟内存） |
| **标准商业版（推荐采购）** | 正式商用期 + 首屏背景视频流畅加载（日均 PV 5,000 ~ 50,000） | **2 ~ 4 vCPU** | **4 ~ 8 GB** | **80 ~ 100 GB ESSD** | **5 ~ 10 Mbps**（或峰值 50 Mbps 按使用流量计费） | 预留充足磁盘存放每日 PostgreSQL 备份（默认保留 14 天）及 CMS 后台上传的高清图片/MP4 视频 |
| **未来扩容版（高并发期）** | 全球多区域推广 / 大规模媒体分发（日均 PV > 50,000） | **4+ vCPU** | **8 ~ 16 GB** | 60 GB 系统盘 + **对象存储 OSS/S3 + CDN** | CDN 边缘加速分担带宽 | 将 `/images`、`/videos`、`/uploads` 接入云厂商 CDN，数据库可平滑迁出至云托管 RDS PostgreSQL 17 |

### 2. 运行时组件资源占用拆解（单机稳态）
- **Caddy 2（HTTPS 网关 + 静态网页托管）**：约 `30 ~ 60 MB` 内存，CPU 占用极低（内置 HTTP/3 与 zstd/gzip 压缩）。
- **Fastify 5 API（Node.js 24 后端 + Sharp 图片校验）**：常态约 `90 ~ 180 MB` 内存，上传校验大图时瞬时峰值约 `350 MB`。
- **PostgreSQL 17（数据库）**：常态约 `120 ~ 300 MB` 内存。
- **Docker 守护进程与 Linux 系统预留**：约 `500 MB`；其余空闲内存自动作为 Linux 页缓存加速静态文件读取。

### 3. 操作系统、网络与合规要求声明
- **操作系统**：Ubuntu Server **24.04 LTS**（首选）或 Ubuntu 22.04 LTS / Debian 12（64 位 x86_64 架构）。
- **机房地域与备案选择**：
  - **面向国内访客为主**：选购阿里云 / 腾讯云 / 华为云中国内地节点（北京、上海、杭州），上线前须完成**域名实名认证 + ICP 网站备案 + 公安联网备案**（周期约 7 ~ 15 个工作日），80/443 端口方可在国内机房放通。
  - **面向海外入境游 B2B 伙伴为主（或急需免备案快速上线）**：选购中国香港、新加坡或东京节点（推荐带 CN2 GIA / 精品网线路），**免 ICP 备案**，域名解析生效后当场即可签发 HTTPS 上线。
- **防火墙 / 安全组入站规则**：
  - `TCP 80`：允许 `0.0.0.0/0`（HTTP 自动跳转 HTTPS 及 Let's Encrypt 证书自动签发验证必须放通）
  - `TCP 443` / `UDP 443`：允许 `0.0.0.0/0`（HTTPS / HTTP3 正式访问）
  - `TCP 22`：仅允许运维人员管理 IP（SSH 远程登录）
  - **严禁公网放行** `5432`（数据库）与 `8080`（后端内网端口）。

---

## 二、部署架构概览

```text
Internet ── 80/443 ── Caddy（自动签发续期 TLS 证书，托管构建好的前端静态产物）
                        ├── 静态文件  /srv/www（官网 6 路由 + /admin/homepage + robots/sitemap）
                        ├── /api/* ──── Fastify（容器内网 api:8080）
                        └── /uploads/* ─ Fastify（CMS 上传媒体持久化卷）
                                        └── PostgreSQL 17（容器内网 db:5432，不对宿主机暴露）
```

---

## 三、正式上线操作步骤（共 4 步）

### 第 1 步：域名解析与安装 Docker
1. 在域名服务商后台添加一条 `A` 记录，将你的域名（如 `guanzhi-dongfang.com`）指向云服务器公网 IP。
2. SSH 登录云服务器，安装官方 Docker Engine 与 Compose 插件：

```bash
curl -fsSL https://get.docker.com | sh
docker --version && docker compose version
```

### 第 2 步：拉取仓库代码

```bash
mkdir -p /opt && cd /opt
git clone https://github.com/cvcingcvc-code/guanzhi-oriental-website.git
cd guanzhi-oriental-website
```

### 第 3 步：填写 `.env` 生产配置

```bash
cp .env.production.example .env
```

先用以下命令生成 4 组高强度随机密钥，准备填入 `.env`：

```bash
openssl rand -hex 32     # 复制用于 JWT_SECRET
openssl rand -hex 32     # 复制用于 IP_HASH_SALT
openssl rand -base64 24  # 复制用于 POSTGRES_PASSWORD
openssl rand -base64 24  # 复制用于 ADMIN_PASSWORD（不少于 12 位）
```

编辑 `.env`（`nano .env` 或 `vi .env`），填入真实配置：
- `CORS_ORIGINS=https://你的正式域名`
- `PUBLIC_BASE_URL=https://你的正式域名`（构建时会自动将该域名同步进 `robots.txt` 和 `sitemap.xml`）
- `POSTGRES_PASSWORD`、`JWT_SECRET`、`IP_HASH_SALT`：填入上方生成的随机串
- `ADMIN_EMAIL`、`ADMIN_PASSWORD`：后台初始管理员邮箱与密码
- *(可选邮件提醒)* 如需新客户提交合作咨询时自动发邮件通知，填写 `RESEND_API_KEY`、`NOTIFICATION_FROM`、`NOTIFICATION_TO`

> 提示：后端启动时内置强安全门禁，若检测到仍保留示例密码或弱密钥会直接拒绝启动。

### 第 4 步：一键构建并启动全栈服务

```bash
docker compose -f compose.prod.yaml up --build -d
docker compose -f compose.prod.yaml ps
curl -fsS https://你的正式域名/api/v1/health
```

首次启动会自动完成：
1. 在临时容器内编译前端并把真实域名写入 `robots.txt` / `sitemap.xml`，打包进 Caddy 镜像；
2. 自动执行 PostgreSQL 建表迁移（9 张表）与种子数据写入（初始管理员与中英双语内容）；
3. Caddy 自动向 Let's Encrypt 申请并配置免费 HTTPS 证书（后续自动续期）。

---

## 四、上线后验收与必做清单

- [ ] 访问 `https://你的域名`，6 个导航页面与中英双语切换正常，浏览器地址栏带安全锁标识
- [ ] 访问 `https://你的域名/robots.txt` 与 `/sitemap.xml`，确认显示为你配置的正式域名
- [ ] 访问 `https://你的域名/admin/homepage` 登录后台：
  - [ ] **【必做】点击顶部「账号与设置」，立即修改初始管理员密码并核对对外联系邮箱**
  - [ ] 在「首页内容」替换真实摄影图与审定后的英文文案，保存草稿并点「发布到官网」
- [ ] 在官网点击「发起合作咨询」提交一条测试线索，回到后台「合作线索」确认可见并可导出 CSV
- [ ] 配置每日凌晨 3 点数据库自动备份（保留最近 14 天，自动清理过期备份）：

```bash
(crontab -l 2>/dev/null; echo "0 3 * * * /opt/guanzhi-oriental-website/deploy/backup-db.sh >> /var/log/guanzhi-backup.log 2>&1") | crontab -
```

---

## 五、日常运维速查

### 更新代码并平滑重新部署

```bash
cd /opt/guanzhi-oriental-website
git pull origin master
docker compose -f compose.prod.yaml up --build -d
```

### 手动备份后台上传的媒体文件

```bash
mkdir -p /opt/guanzhi-backups
docker run --rm -v guanzhi-prod_backend_uploads:/data -v /opt/guanzhi-backups:/backup alpine \
  tar czf "/backup/uploads-$(date +%F).tgz" -C /data .
```

### 数据库备份与恢复验证

运行 `deploy/backup-db.sh` 可随时备份数据库。Compose 读取项目环境配置，脚本直接使用数据库容器内的用户和库名。脚本完成导出并通过 gzip 校验后才会在 `BACKUP_DIR` 中生成可见的 `guanzhi-db-日期-时间-随机后缀.sql.gz` 文件。默认目录为 `/opt/guanzhi-backups`，备份文件权限为 0600。同一分钟内的多次备份分别保留。失败时不清理旧备份。

请将备份复制到受限的异地存储，并单独备份上传卷。校验压缩包后，在隔离的 PostgreSQL 17 实例中准备同名角色和空数据库。以下命令只用于恢复验证，先把 `RESTORE_DB_CONTAINER` 设置为新建的空库容器名，把 `BACKUP_FILE` 设置为要校验的备份路径。

```bash
set -euo pipefail
gzip -t "${BACKUP_FILE:?}"
gzip -dc "$BACKUP_FILE" | docker exec -i "${RESTORE_DB_CONTAINER:?}" \
  sh -ec 'exec psql -X -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
```

核对账号、内容版本、线索、审计记录和迁移历史。跨时区比较时将两个查询会话的时区统一为 UTC。确认媒体可读、应用可登录后再按实际恢复方案切换服务。

### 版本回滚

```bash
git checkout <上一个稳定 commit>
docker compose -f compose.prod.yaml up --build -d
```
