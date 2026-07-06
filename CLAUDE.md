# CLAUDE.md · Loop News 平台仓(代码)

给在本仓库工作的 Claude 的操作说明。本仓是 Loop News 的**平台代码仓**("印刷厂"):网站呈现、编译器、认证、反馈 API、分享图、部署与 CI。

> **内容与运营在另一个仓库 [`loop-news-ops`](https://github.com/reposkeeper/loop-news-ops)("报社")**:每日循环 skills、`prompts/`、`config/`、`data/`、`state/` 都在那边;新闻采集/汇总/自进化也在那边跑。**本仓不含新闻内容,也不承载自进化**——ln-evolve 物理上碰不到这里。

## 两仓契约(改代码前先记住)
- **内容根 = `LN_OPS_DIR`**:`web/compile.py`、`scripts/deploy-cloudflare.sh`、`scripts/warm-share.py` 的内容输入(data/config/state/prompts)全部经它推导;本地未设时默认用并排的 `../loop-news-ops`。改代码时**不得**把内容路径写死回本仓。
- **出版链**:新闻仓 `handoff.sh` 上传内容快照到 R2 `loop-news/handoff/latest.tar.gz`(manifest 带 commit SHA)→ 本仓部署(过渡期:新闻仓直接调本地本仓脚本;CI:`.github/workflows/deploy.yml`,`repository_dispatch: news-updated` 或 push main 触发,secrets 配好后自动生效)。
- **编译是确定性脚本**:`web/compile.py` 零第三方依赖、无 LLM、同输入必同输出——改动后用 fixtures 冒烟(`bash scripts/check.sh`),别引入网络/环境依赖。

## 文件职责
- 呈现:`web/templates/page.html` + `web/assets/style.css` + `web/static/`(favicon 等);编译逻辑 `web/compile.py`
- 登录门:`functions/_middleware.js`(Pages Functions;邮箱验证码 → KV `SESSIONS` 会话,cookie `lns`)
- 反馈/账号 API:`worker/feedback-worker.js` + `worker/schema.sql`(D1 `loop-news-db`;用户/反馈/收藏/关注/已读/活动)
- 分享出图:`wrangler.share.toml` 对应的 share Worker(workers-og)
- 部署:`scripts/deploy-cloudflare.sh`(compile → Pages → R2 chips → D1 schema → Worker×2);`scripts/warm-share.py`(分享图预热);`scripts/setup-auth.sh`(一次性 owner 引导)
- CI:`.github/workflows/deploy.yml`(secrets 未配置时绿色跳过)
- 冒烟数据:`tests/fixtures/`(冻结的内容样例,仅供 compile 自检,**不是真实内容**,不要更新它来"改内容")
- 托管细节:[CLOUDFLARE.md](CLOUDFLARE.md)(历史设计文档 `specs/`、`plans/` 已清理,需要时查 git 历史)

## 开发工作流(强制)
所有开发一律:**新开分支在 git worktree 里工作 → push → 提交 PR → 用户审核后合入 main**。不直接向 main 提交,不自行合并 PR(push main 会触发 CI 部署,main 即发布通道)。

## 自检与提交
提交前 `bash scripts/check.sh`(pre-commit 已挂):fixtures 编译冒烟 + shell/python 语法 + **vitest 单测**(worker/lib 与 `web/assets/ledger-match.js` 等关键逻辑;CI 出版前也强制跑,不过不发布)+ 改动纳入提交提醒。新克隆启用钩子:`git config core.hooksPath .githooks`。
- **台账收纳判定/提出人匹配是关键逻辑**:一律改 `web/assets/ledger-match.js` 并同步补 `ledger-match.test.js` 回归用例,不要在 page.html 里另写匹配。

## 边界
- 想改"抓什么/怎么分析/常用词"(`prompts/*`、`config/*.yaml`、`feedback_tags.json`)→ 去新闻仓,那是内容。
- 数据 schema(corpus/analysis/threads)的权威定义在新闻仓 skills 里;本仓 compile 消费它——改 schema 属人工大版本,两仓同步改。
- 部署是公开操作;Cloudflare 是唯一发布通道(GitHub Pages 路径已退役)。
