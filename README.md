# Loop News · 平台仓(代码)

Loop News 是一个**自循环、可自我进化**的新闻情报系统。本仓是它的**平台代码**("印刷厂"):单页编译器、网站模板样式、登录门、反馈/账号 API、分享出图、部署脚本与 CI。

> **内容与运营在 [`loop-news-ops`](https://github.com/reposkeeper/loop-news-ops)("报社")**:每日采集/汇总/自进化的 skills、提示词、配置和全部新闻数据。系统整体说明见那边的 README。

🌐 站点:https://news.xdzq.org(邮箱验证码登录)

## 目录
```
web/        compile.py 单页编译器(确定性、零依赖)/ templates / assets / static
functions/  _middleware.js —— Pages 登录门(KV SESSIONS 会话)
worker/     feedback-worker.js + schema.sql —— 反馈/账号 API(D1)
scripts/    deploy-cloudflare.sh 部署 / warm-share.py 分享图预热
            setup-auth.sh owner 引导 / check.sh 平台自检
tests/      fixtures/ —— 冻结内容样例,仅供 compile 冒烟
.github/    workflows/deploy.yml —— CI 出版(R2 快照 → compile → CF 全量部署)
CLOUDFLARE.md  托管细节(Cloudflare 资源与一次性设置)
```

## 两仓协作
1. 新闻仓每日产出内容(git 为唯一事实源),出版时 `handoff.sh` 把内容快照(带 commit SHA 的 manifest)上传 R2。
2. 本仓部署:过渡期由新闻仓直接调本地脚本(`LN_OPS_DIR` 指内容根);CI secrets(`CLOUDFLARE_API_TOKEN`/`CLOUDFLARE_ACCOUNT_ID`)配好后,`repository_dispatch(news-updated)` 或 push main 自动走 `.github/workflows/deploy.yml`。
3. 编译输出 `docs/` 是构建产物,不入库。
4. 新闻仓 `data/feedback_ledger.json.days` 是每日进化台账;平台按日期渲染,把用户反馈和系统主动优化统一写成「问题、处理、结果、下次影响」,旧 `cycles/rounds` 继续兼容。

## 本地开发
```bash
LN_OPS_DIR=../loop-news-ops python3 web/compile.py   # 用真实内容编译(默认即找并排新闻仓)
bash scripts/check.sh                                 # fixtures 冒烟 + 语法自检(pre-commit 已挂)
bash scripts/deploy-cloudflare.sh                     # 手动全量部署(需 wrangler 认证)
```
