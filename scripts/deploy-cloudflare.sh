#!/usr/bin/env bash
# 一键部署到 Cloudflare:静态站 → Pages;反馈 API → Worker;常用词 → R2。
# 前置(只需一次):见 CLOUDFLARE.md(wrangler login、创建 R2 桶、创建 Pages 项目、接自定义域)。
set -euo pipefail
cd "$(dirname "$0")/.."

# 内容根(data/config/state/prompts):经 LN_OPS_DIR 指定;未指定时优先并排的新闻仓 loop-news-ops
if [ -z "${LN_OPS_DIR:-}" ] && [ -d "$PWD/../loop-news-ops/data" ]; then
  LN_OPS_DIR="$PWD/../loop-news-ops"
fi
OPS="${LN_OPS_DIR:-$PWD}"
export LN_OPS_DIR="$OPS"

PAGES_PROJECT="${CF_PAGES_PROJECT:-loop-news}"
R2_BUCKET="${CF_R2_BUCKET:-loop-news}"

echo "[deploy] 1/6 编译静态站 → $OPS/docs/"
python3 web/compile.py

echo "[deploy] 2/6 部署 Pages(静态站;functions/ 取自平台仓根)"
npx wrangler pages deploy "$OPS/docs" --project-name="$PAGES_PROJECT"

echo "[deploy] 3/6 同步常用词到 R2(弹窗 chips 数据源)"
npx wrangler r2 object put "$R2_BUCKET/config/feedback_tags.json" --file "$OPS/config/feedback_tags.json" --content-type application/json --remote

echo "[deploy] 4/6 应用 D1 schema(幂等;账号体系:用户/活动/反馈/收藏/关注/已读/请求)"
npx wrangler d1 execute loop-news-db --remote --file worker/schema.sql
# 迁移:老库 users 表补 password_hash 列(列已存在会报 duplicate column,忽略即幂等)
npx wrangler d1 execute loop-news-db --remote --command \
  "ALTER TABLE users ADD COLUMN password_hash TEXT NOT NULL DEFAULT ''" >/dev/null 2>&1 || true

echo "[deploy] 5/6 部署 Worker(反馈 API + 账号体系 /auth /me)"
npx wrangler deploy

echo "[deploy] 6/6 部署 Worker(分享出图;依赖 workers-og,缺则先 npm install)"
[ -d node_modules/workers-og ] || npm install
npx wrangler deploy -c wrangler.share.toml

echo "[deploy] 完成。别忘了把 config/loop.yaml 的 feedback.api_url / share_api_url 设为 Worker 的公网地址;首次上线还需跑一次 scripts/setup-auth.sh(见 CLOUDFLARE.md「账号体系」)。"
