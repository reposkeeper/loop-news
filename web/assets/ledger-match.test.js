import { describe, it, expect } from "vitest";
import LM from "./ledger-match.js";

/* 2026-07-06 生产事故原样回归:ln-evolve 把站长的 👍 收纳时,covered 文本嵌了 tag 原文,
   旧版互含匹配把所有后续同 tag 的 tag-only 👍 全部误判为已收纳(aoyin 三条 👍 从列表消失)。 */
const INCIDENT_COV = { text: "Ronacher harness 文 👍 tags=[正是我想看的] @2026-07-05T14:36:40Z" };
const OWNER_UP = { raw: "正是我想看的", ts: "2026-07-05T14:36:40.502Z", hasText: false, user: "站长", mine: false };
const AOYIN_UPS = ["2026-07-06T08:24:23.035Z", "2026-07-06T09:27:34.505Z", "2026-07-06T10:07:22.392Z"]
  .map((ts) => ({ raw: "正是我想看的", ts, hasText: false, user: "aoyin", mine: false }));

describe("生产事故回归(带时间锚的 covered)", () => {
  it("锚定的那条(时间戳秒级一致,毫秒忽略)被收纳", () => {
    expect(LM.covers(INCIDENT_COV, OWNER_UP)).toBe(true);
  });
  it("其他同 tag 的 tag-only 👍 一条都不能被吞", () => {
    for (const up of AOYIN_UPS) expect(LM.covers(INCIDENT_COV, up)).toBe(false);
  });
  it("左列反查:提出人只有锚定那条的作者,不会错挂旁人", () => {
    const r = LM.matchProposers(INCIDENT_COV, [OWNER_UP, ...AOYIN_UPS]);
    expect(r.users).toEqual(["站长"]);
  });
});

describe("tag-only 反馈(没写文字)", () => {
  it("绝不参与文本匹配,即使 covered 文本包含 tag 原文", () => {
    const cov = { text: "某轮收纳说明,原话提到了正是我想看的这几个字但没有时间锚" };
    expect(LM.covers(cov, { raw: "正是我想看的", ts: "2026-07-06T01:00:00Z", hasText: false })).toBe(false);
  });
});

describe("有文字反馈的文本匹配", () => {
  const covLong = { text: "收集的新闻内容太少了。远低于正常新闻需求" };
  it("全等收纳(长度不限:关注类短标题也靠全等)", () => {
    expect(LM.covers(covLong, { raw: "收集的新闻内容太少了。远低于正常新闻需求", ts: "", hasText: true })).toBe(true);
    expect(LM.covers({ text: "AI 安全 / 前沿模型" }, { raw: "AI 安全 / 前沿模型", ts: "", hasText: true })).toBe(true);
  });
  it("短文本不被长 covered 吞掉(互含下限)", () => {
    expect(LM.covers(covLong, { raw: "太少了", ts: "", hasText: true })).toBe(false);
  });
  it("双方都够长时互含仍然成立(ln-evolve 缩写场景)", () => {
    const cov = { text: "AI在企业中的应用。尤其是 harness engerning" };
    expect(LM.covers(cov, { raw: "关于AI在企业中的应用。尤其是 harness engerning,补充一句", ts: "", hasText: true })).toBe(true);
  });
  it("空文本/空 covered 不匹配", () => {
    expect(LM.covers({ text: "" }, { raw: "任意", ts: "", hasText: true })).toBe(false);
    expect(LM.covers(covLong, { raw: "", ts: "", hasText: true })).toBe(false);
  });
});

describe("结构化 ts 字段(ops 侧 ln-evolve 写入后的精确匹配)", () => {
  const cov = { text: "Ronacher harness 文 👍(正是我想看的)", ts: "2026-07-05T14:36:40Z" };
  it("结构化 ts 锚定:只吞秒级一致那条,同 tag 其他条不吞", () => {
    expect(LM.covers(cov, OWNER_UP)).toBe(true);
    for (const up of AOYIN_UPS) expect(LM.covers(cov, up)).toBe(false);
  });
  it("结构化 ts 优先于文本 @锚", () => {
    const both = { text: "旧文本里嵌了别的锚 @2020-01-01T00:00:00Z", ts: "2026-07-05T14:36:40Z" };
    expect(LM.covers(both, OWNER_UP)).toBe(true);
  });
  it("有结构化 ts 时不再做文本匹配(即使文本全等)", () => {
    const c = { text: "正是我想看的", ts: "2020-01-01T00:00:00Z" };
    expect(LM.covers(c, { raw: "正是我想看的", ts: "2026-07-06T08:24:23Z", hasText: true })).toBe(false);
  });
});

describe("每日台账 v2 与旧台账兼容", () => {
  const ledger = {
    days: [{ date: "2026-07-17", changes: [
      { source: "feedback", type: "request", input: "想看更多企业 AI 应用", ts: "2026-07-17T01:02:03.456Z" },
      { source: "news_run", type: "system", input: "重复来源降权" }
    ] }],
    cycles: [{ date: "2026-07-13", covered: [
      { type: "up", text: "Claude Cowork 的真实使用数据值得持续收集", ts: "2026-07-13T05:30:04.513Z" }
    ] }]
  };
  it("只把 v2 的用户反馈和旧 covered 放进匹配池,自动优化不冒充用户反馈", () => {
    expect(LM.coveredFromLedger(ledger)).toEqual([
      { text: "想看更多企业 AI 应用", ts: "2026-07-17T01:02:03.456Z" },
      { text: "Claude Cowork 的真实使用数据值得持续收集", ts: "2026-07-13T05:30:04.513Z" }
    ]);
  });
  it("v2 request 能按精确时间从待处理队列移除", () => {
    const covered = LM.coveredFromLedger(ledger);
    expect(LM.isCovered(covered, { raw: "同文案也不能越过时间锚", ts: "2026-07-17T01:02:03.999Z", hasText: true })).toBe(true);
    expect(LM.isCovered(covered, { raw: "想看更多企业 AI 应用", ts: "2026-07-17T02:00:00Z", hasText: true })).toBe(false);
  });
});

describe("待处理去重(同人同新闻同理由只留一条)", () => {
  const mk = (over) => ({ kind: "赞", item: "it-qwen", raw: "正是我想看的", user: "aoyin", ts: "2026-07-06T08:24:23Z", ...over });
  it("生产场景回归:同一人同一新闻同一 tag 点三次 👍 → 只留最新一条", () => {
    const out = LM.dedupePending([mk({ ts: "2026-07-06T08:24:23Z" }), mk({ ts: "2026-07-06T09:27:34Z" }), mk({ ts: "2026-07-06T10:07:22Z" })]);
    expect(out.length).toBe(1);
    expect(out[0].ts).toBe("2026-07-06T10:07:22Z");
  });
  it("不同人 / 不同新闻 / 不同理由 都不合并", () => {
    const out = LM.dedupePending([mk(), mk({ user: "站长" }), mk({ item: "it-other" }), mk({ raw: "有洞察" }), mk({ kind: "踩" })]);
    expect(out.length).toBe(5);
  });
  it("理由比较做空白归一化;结果按 ts 倒序", () => {
    const out = LM.dedupePending([mk({ raw: "正是 我想看的", ts: "2026-07-06T01:00:00Z" }), mk({ ts: "2026-07-06T02:00:00Z" }), mk({ raw: "有洞察", ts: "2026-07-06T03:00:00Z" })]);
    expect(out.length).toBe(2);
    expect(out[0].raw).toBe("有洞察");
    expect(out[1].ts).toBe("2026-07-06T02:00:00Z");
  });
});

describe("时间锚解析", () => {
  it("标准格式/小写 t/无锚", () => {
    expect(LM.tsAnchor("… @2026-07-05T14:36:40Z")).toBe("2026-07-05T14:36:40");
    expect(LM.tsAnchor("… @2026-07-05t14:36:40z")).toBe("2026-07-05T14:36:40");
    expect(LM.tsAnchor("没有锚的普通文本")).toBe("");
  });
  it("isCovered:锚 miss 后仍会查其余 covered 条目", () => {
    const list = [INCIDENT_COV, { text: "机器人/具身智能创业公司融资" }];
    expect(LM.isCovered(list, { raw: "机器人/具身智能创业公司融资", ts: "2026-07-01T00:00:00Z", hasText: true })).toBe(true);
  });
});
