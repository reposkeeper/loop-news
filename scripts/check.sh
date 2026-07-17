#!/usr/bin/env bash
# Loop News 平台仓自检 —— 代码侧门禁(git pre-commit 已挂,不通过则拦住提交)。
# 内容/运营侧的自检在新闻仓 loop-news-ops 的 scripts/check.sh。
set -uo pipefail
cd "$(dirname "$0")/.."
fail=0

echo "▶ 1. 编译冒烟(tests/fixtures 冻结样例;真实内容在 loop-news-ops)"
TMP=$(mktemp -d)
if LN_OPS_DIR="$PWD/tests/fixtures" LN_DOCS_DIR="$TMP" python3 web/compile.py >/tmp/ln_compile.log 2>&1; then
  if grep -q '{{' "$TMP/index.html" 2>/dev/null; then
    echo "  ✗ 编译输出残留未替换 token"; fail=1
  elif ! grep -q 'id="ledger-day-2026-07-17"' "$TMP/index.html" \
    || ! grep -q '下次会有什么不同' "$TMP/index.html" \
    || ! grep -q 'class="ledger-answer-grid"' "$TMP/index.html"; then
    echo "  ✗ 每日进化台账未按 v2 日期页正确编译"; fail=1
  elif ! grep -q 'data-mode="news" href="#news">新闻</a>' "$TMP/index.html" \
    || ! grep -q 'data-mode="evolution" href="#evolution">进化</a>' "$TMP/index.html" \
    || ! grep -q 'id="newsNav"' "$TMP/index.html" \
    || ! grep -q 'id="evolutionNav"' "$TMP/index.html" \
    || ! grep -q 'href="#evolution/2026-07-17"' "$TMP/index.html" \
    || ! grep -q 'favicon.svg?v=5' "$TMP/index.html" \
    || grep -q 'ledger-date-nav' "$TMP/index.html"; then
    echo "  ✗ 新闻/进化双入口或左右日期布局未正确编译"; fail=1
  elif [ ! -f "$TMP/assets/icons.svg" ] \
    || ! grep -q 'assets/icons.svg#icon-menu' "$TMP/index.html" \
    || ! grep -q 'assets/icons.svg#icon-thumbs-up' "$TMP/index.html"; then
    echo "  ✗ 统一 SVG 图标未正确编译"; fail=1
  else
    echo "  ✓ compile 通过、无残留 token;新闻/进化均为左侧日期、右侧内容"
  fi
else
  echo "  ✗ web/compile.py 失败:$(tail -1 /tmp/ln_compile.log)"; fail=1
fi
rm -rf "$TMP"

echo "▶ 2. 语法自洽(shell / python / JSON)"
ok=1
for f in scripts/*.sh .githooks/pre-commit; do
  bash -n "$f" 2>/dev/null || { echo "  ✗ bash 语法: $f"; ok=0; fail=1; }
done
PYTHONPYCACHEPREFIX="${PYTHONPYCACHEPREFIX:-/tmp/loop-news-pycache}" python3 -m py_compile web/compile.py scripts/*.py 2>/dev/null || { echo "  ✗ python 语法错误"; ok=0; fail=1; }
python3 - <<'PY' || { ok=0; fail=1; }
import json, glob, re, sys
def _check(p):
    try: json.load(open(p, encoding="utf-8")); return None
    except Exception as e: return f"{p}: {e}"
errs = [m for m in (_check(p) for p in glob.glob("tests/fixtures/**/*.json", recursive=True)) if m]
for m in errs: print("  ✗ fixture JSON 损坏 " + m)
emoji = re.compile(r"[\U0001F000-\U0001FAFF\u2600-\u27BF\uFE0F\u200D]")
for p in ("web/compile.py", "web/templates/page.html", "web/assets/style.css", "web/assets/ledger-match.js"):
    if emoji.search(open(p, encoding="utf-8").read()):
        errs.append(f"{p}: 含 emoji")
        print("  ✗ 站点界面源码含 emoji " + p)
for p in ("functions/_middleware.js", "worker/share-worker.js"):
    src = open(p, encoding="utf-8").read()
    if ("rx='15' fill='%2317171A'" in src
            or "fill='%2317171A' stroke='%23F8F6F0'" in src
            or 'rx="15" fill="#17171A"' in src
            or 'fill="#17171A" stroke="#F8F6F0"' in src):
        errs.append(f"{p}: 内嵌 Logo 仍有黑色底或中心填充")
        print("  ✗ 内嵌 Logo 未保持透明 " + p)
sys.exit(1 if errs else 0)
PY
[ "$ok" = 1 ] && echo "  ✓ shell / python / fixture JSON 自洽"

echo "▶ 3. JS 单测(worker/lib + 台账匹配器等关键逻辑;vitest)"
if [ -d node_modules/vitest ]; then
  if npx vitest run --silent >/tmp/ln_vitest.log 2>&1; then
    echo "  ✓ vitest 通过($(grep -Eo '[0-9]+ passed' /tmp/ln_vitest.log | tail -1))"
  else
    echo "  ✗ vitest 失败:"; tail -20 /tmp/ln_vitest.log | sed 's/^/      /'; fail=1
  fi
else
  echo "  ⚠ 未安装 node 依赖(npm ci),跳过 JS 单测——CI 出版前仍会强制跑"
fi

echo "▶ 4. 落地提醒(代码改动别只改了工作区没纳入提交)"
UNSTAGED=$(git diff --name-only -- web worker functions scripts tests .github CLAUDE.md CLOUDFLARE.md 2>/dev/null)
UNTRACKED=$(git ls-files --others --exclude-standard -- web worker functions scripts tests .github 2>/dev/null)
if [ -n "$UNSTAGED$UNTRACKED" ]; then
  echo "  ⚠ 以下代码改动未纳入本次提交:"
  printf '%s\n%s\n' "$UNSTAGED" "$UNTRACKED" | grep . | sed 's/^/      /'
else
  echo "  ✓ 代码改动均已纳入提交"
fi

echo
if [ "$fail" -ne 0 ]; then echo "❌ 平台自检未通过"; exit 1; else echo "✅ 平台自检通过"; fi
