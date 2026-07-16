/* 台账匹配器 —— 关键业务逻辑,独立成模块以便单测(ledger-match.test.js;check.sh 与 CI 出版前必跑)。
   职责:①判定一条反馈/请求是否已被某条 ledger covered 记录收纳(决定右列"等待处理"是否显示)
        ②已收纳记录反查提出人(左列名字回填 + mine 标记)
   三道闸(2026-07-06 生产事故的教训:covered 文本嵌了 tag 原文「正是我想看的」,
   旧版互含匹配把所有后续同 tag 的 👍 全部误判为已收纳,从列表消失):
   1. 时间戳锚:covered 文本带 @ISO 时间(ln-evolve 记录单条反馈的格式)→ 只认时间戳秒级一致的那一条
   2. tag-only 反馈(没写文字)只能被时间戳锚收纳,绝不参与文本匹配
   3. 有文字反馈:全等直接收纳;互含要求较短一方 ≥ MIN_CONTAIN 个归一化字符,挡住短语误吞 */
(function (root, factory) {
  if (typeof module !== "undefined" && module.exports) module.exports = factory();
  else root.LedgerMatch = factory();
})(typeof self !== "undefined" ? self : this, function () {
  var MIN_CONTAIN = 12;

  function normTxt(s) { return (s || "").replace(/\s+/g, "").toLowerCase(); }

  /* covered 文本里的单条反馈时间锚,如 "… @2026-07-05T14:36:40Z";返回秒级 key,无锚返回 "" */
  function tsAnchor(text) {
    var m = /@(\d{4}-\d{2}-\d{2})[tT](\d{2}:\d{2}:\d{2})/.exec(text || "");
    return m ? m[1] + "T" + m[2] : "";
  }
  function tsKey(ts) { return (ts || "").slice(0, 19); }

  /* cov: {text, ts?}(ledger covered 条目;结构化 ts 字段优先于文本里的 @锚);item: {raw, ts, hasText} */
  function covers(cov, item) {
    var anchor = (cov && cov.ts) ? tsKey(cov.ts) : tsAnchor(cov && cov.text);
    if (anchor) return !!(item && item.ts) && tsKey(item.ts) === anchor;   // ① 带锚只认时间戳
    if (!item || !item.hasText) return false;                              // ② tag-only 不参与文本匹配
    var t = normTxt(item.raw), x = normTxt(cov && cov.text);
    if (!t || !x) return false;
    if (t === x) return true;                                              // ③ 全等
    if (Math.min(t.length, x.length) < MIN_CONTAIN) return false;         //    互含要够长
    return t.indexOf(x) > -1 || x.indexOf(t) > -1;
  }

  function isCovered(coveredList, item) {
    for (var i = 0; i < (coveredList || []).length; i++) if (covers(coveredList[i], item)) return true;
    return false;
  }

  /* v2 days 是新权威记录;cycles/rounds 是历史兼容。统一提取反馈锚,供待处理队列与提出人匹配共用。 */
  function coveredFromLedger(ledger) {
    ledger = ledger || {};
    var out = [];
    (ledger.days || []).forEach(function (day) {
      (day.changes || []).forEach(function (c) {
        if (c.source === "feedback" && (c.input || c.ts)) out.push({ text: c.input || "", ts: c.ts || "" });
      });
    });
    [ledger.cycles || [], ledger.rounds || []].forEach(function (group) {
      group.forEach(function (cycle) {
        (cycle.covered || []).forEach(function (c) {
          if (c.text || c.ts) out.push({ text: c.text || "", ts: c.ts || "" });
        });
      });
    });
    return out;
  }

  /* 左列反查:一条已收纳记录的提出人们(去重)+ 是否含我;与 covers 同一套判定,方向一致 */
  function matchProposers(cov, pool) {
    var users = [], mine = false;
    for (var i = 0; i < (pool || []).length; i++) {
      var it = pool[i];
      if (!covers(cov, it)) continue;
      if (it.mine) mine = true;
      if (it.user && users.indexOf(it.user) < 0) users.push(it.user);
    }
    return { users: users, mine: mine };
  }

  /* 待处理列表去重:同一个人对同一条新闻的同一种理由(kind+raw)只留最新一条。
     写入层已幂等(worker /feedback POST upsert),这里兜住历史重复数据;返回按 ts 倒序。 */
  function dedupePending(items) {
    var sorted = (items || []).slice().sort(function (a, b) { return (b.ts || "").localeCompare(a.ts || ""); });
    var seen = {}, out = [];
    for (var i = 0; i < sorted.length; i++) {
      var it = sorted[i];
      var key = [it.kind || "", it.item || "", normTxt(it.raw), it.user || ""].join("|");
      if (seen[key]) continue;
      seen[key] = 1; out.push(it);
    }
    return out;
  }

  return { MIN_CONTAIN: MIN_CONTAIN, normTxt: normTxt, tsAnchor: tsAnchor, tsKey: tsKey,
           covers: covers, isCovered: isCovered, coveredFromLedger: coveredFromLedger,
           matchProposers: matchProposers, dedupePending: dedupePending };
});
